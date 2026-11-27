import { Request, Response } from "express";
import { unlink, readdir, rm } from "fs/promises";
import SftpClient from 'ssh2-sftp-client'
import fs from "fs";
import path from 'path';
import zlib from "zlib";
import { pipeline } from "stream";
import { promisify } from "util";

const pipe = promisify(pipeline);
const formatosFecha = (fecha: string): string[] => {
    const conGuiones = fecha.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    return [...new Set([conGuiones, conGuiones.replace(/-/g, '')])];
};
const fechasDelRango = (inicio?: string, fin?: string): string[] => {
    if (!inicio) return [];
    const fechas: string[] = [];
    const fechaFin = fin || inicio;
    for (let dia = Date.parse(`${inicio}T00:00:00Z`); dia <= Date.parse(`${fechaFin}T00:00:00Z`); dia += 86400000) {
        fechas.push(new Date(dia).toISOString().slice(0, 10));
    }
    return fechas;
};
const fechaModificacion = (timestamp: number): string => {
    const partes = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date(timestamp));
    const valor = (tipo: string) => partes.find(parte => parte.type === tipo)?.value;
    return `${valor('year')}-${valor('month')}-${valor('day')}`;
};
const coincideArchivo = (nombre: string, archivo: string): boolean =>
    nombre === `${archivo}.log` || nombre === `${archivo}.log.gz` ||
    (nombre.startsWith(`${archivo}-`) && (nombre.endsWith('.log') || nombre.endsWith('.log.gz')));
// Función para asegurar que el directorio local exista 
const ensureDirExists = (dir: string) => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        //console.log("Directorio creado:", dir);
    }
};

// Función para eliminar archivos y carpetas anteriores sin borrar el directorio base.
export async function clearDirectory(dir: string): Promise<void> {
    let elementos: string[];

    try {
        elementos = await readdir(dir);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return;
        }
        throw error;
    }

    await Promise.all(elementos.map((elemento) =>
        rm(path.join(dir, elemento), { recursive: true, force: true })
    ));
};

export async function eliminarComprimidos(dir: string): Promise<void> {
    let archivos: string[];

    try {
        archivos = await readdir(dir);
    } catch {
        return;
    }

    await Promise.all(archivos
        .filter((archivo) => archivo.endsWith(".gz"))
        .map(async (archivo) => {
            try {
                await unlink(path.join(dir, archivo));
            } catch {
                return;
            }
        }));
};

export async function testSftp(parameter: any) {
    const sftp = new SftpClient();
    try {
        await sftp.connect(parameter);
        //console.log('✅ Conexión SFTP exitosa');
        //debugger;
        //console.log('🔌 Conexión cerrada');
        return true;
    } catch (err) {
        throw err;
    } finally {
        try {
            await sftp.end();
        } catch {
            // La conexión ya puede estar cerrada o no haberse establecido.
        }
    }
}

export async function connectSftpDemo(parameter: any, req: Request, res: Response) {

    const sftp = new SftpClient();
    var pathRemoto = "";
    var pathLocal = "";
    var fileLocal = "";
    var pathGzIn = "";
    var pathGzOut = "";

    const ahora = Date.now();
    const horas = .5;
    const haceUnaHora = ahora - horas * 60 * 60 * 1000;
    const fechas = fechasDelRango(parameter.fecha, parameter.fechaFin);

    try {
        res.write(`data: ${JSON.stringify({ type: 'server', message: 'Conectando al servidor: ' + parameter.host })}\n\n`);
        await sftp.connect(parameter);


        //descargar archivo
        for (const instance of parameter.instancias) {
            pathLocal = path.join(
                process.env['dir.path.local'] || "",
                parameter.dirLocal || "",
                instance
            ) + path.sep;
            ensureDirExists(pathLocal);
            res.write(`data: ${JSON.stringify({ type: 'info', message: `Instancia:  ${instance}` })}\n\n`);
            if (parameter.fecha && parameter.modoFecha === 'modificacion') {
                let descargados = 0;
                const directorios = parameter.platform === 'AWS'
                    ? [parameter.dirRemoto + instance, parameter.dirRemoto + instance + 'old/']
                    : [parameter.dirRemoto + instance];
                for (const directorio of directorios) {
                    let archivos;
                    try {
                        archivos = await sftp.list(directorio);
                    } catch (err: any) {
                        if (err.code === 2 || err.code === 'ENOENT') continue;
                        throw err;
                    }
                    for (const item of archivos) {
                        if (item.type !== '-' || fechaModificacion(item.modifyTime) < parameter.fecha || fechaModificacion(item.modifyTime) > parameter.fechaFin) continue;
                        if (parameter.platform === 'AWS') {
                            if (['excepciones', 'health', 'tiempos', 'splunk', 'catalogaciones'].some(excluido => item.name.includes(excluido))) continue;
                        } else if (!parameter.files.some((file: string) => coincideArchivo(item.name, file))) continue;
                        res.write(`data: ${JSON.stringify({ type: 'progress', message: `Inicio la descarga de ${item.name}` })}\n\n`);
                        const destino = pathLocal + item.name;
                        await sftp.fastGet(directorio + item.name, destino, { concurrency: 64, chunkSize: 32768 });
                        descargados++;
                        if (item.name.endsWith('.gz')) {
                            await pipe(fs.createReadStream(destino), zlib.createGunzip(), fs.createWriteStream(destino.slice(0, -3)));
                        }
                    }
                }
                res.write(`data: ${JSON.stringify({ type: 'info', message: `${descargados} archivos modificados entre ${parameter.fecha} y ${parameter.fechaFin} en ${instance}` })}\n\n`);
                continue;
            }
            if (parameter.platform === "AWS") {
                if (parameter.fecha) {
                    pathRemoto = parameter.dirRemoto + instance+"old/";
                    //pathRemoto = parameter.dirRemoto + instance;
                } else {
                    pathRemoto = parameter.dirRemoto + instance;
                }
                const files = await sftp.list(pathRemoto);
                for (const item of files) {
                    if (item.type !== "-") {
                        continue;
                    }
                    // Ignorar archivos modificados hace más de una hora
                    if (!parameter.fecha) { 
                        if (item.modifyTime < haceUnaHora) {
                            continue;
                        }
                    }

                    if (item.name.includes("excepciones") || item.name.includes("health") || item.name.includes("tiempos") || item.name.includes("splunk") || item.name.includes("catalogaciones")) {
                        continue;
                    }
                    if (parameter.fecha) { 
                        if (!fechas.some(dia => formatosFecha(dia).some(fecha => item.name.includes(fecha)))) {
                            continue;
                        }
                    }
                    res.write(`data: ${JSON.stringify({ type: 'progress', message: `Inicio la descarga de ${item.name}` })}\n\n`);
                    await sftp.fastGet(pathRemoto + item.name, pathLocal + item.name, {
                        concurrency: 64, // número de bloques simultáneos 
                        chunkSize: 32768 // tamaño de cada bloque en bytes 
                    });
                    pathGzIn = pathLocal + item.name;
                    pathGzOut = pathLocal + item.name.substring(0, item.name.length - 3);
                    //console.log("pathRemoto >> " , pathRemoto + item.name , pathLocal + item.name);
                    // Descomprimir usando pipeline
                    if (pathGzIn.includes(".gz")) {
                        await pipe(
                            fs.createReadStream(pathGzIn),
                            zlib.createGunzip(),
                            fs.createWriteStream(pathGzOut)
                        ); 
                    }

                }

            } else {
                for (const file of parameter.files) {
                    if (parameter.fecha) {
                      for (const dia of fechas) {
                        let nombreEncontrado = "";
                        for (const extension of [".log.gz", ".log"]) {
                            for (const fecha of formatosFecha(dia)) {
                                const nombre = `${file}-${fecha}${extension}`;
                                const remoto = parameter.dirRemoto + instance + nombre;
                                try {
                                    await sftp.stat(remoto);
                                    pathRemoto = remoto;
                                    nombreEncontrado = nombre;
                                    break;
                                } catch (err: any) {
                                    if (err.code !== 2 && err.code !== 'ENOENT') {
                                        throw err;
                                    }
                                }
                            }
                            if (nombreEncontrado) break;
                        }
                        if (!nombreEncontrado) {
                            res.write(`data: ${JSON.stringify({ type: 'info', message: `Archivo no encontrado: ${file} para ${dia}` })}\n\n`);
                            continue;
                        }
                        fileLocal = pathLocal + nombreEncontrado;
                        pathGzIn = fileLocal;
                        pathGzOut = nombreEncontrado.endsWith('.gz') ? fileLocal.slice(0, -3) : fileLocal;
                        res.write(`data: ${JSON.stringify({ type: 'progress', message: `Inicio la descarga de ${nombreEncontrado}` })}\n\n`);
                        await sftp.fastGet(pathRemoto, fileLocal, {
                            concurrency: 64, // número de bloques simultáneos 
                            chunkSize: 32768 // tamaño de cada bloque en bytes 
                        });

                        // Descomprimir usando pipeline
                        if (nombreEncontrado.endsWith(".gz")) {
                            await pipe(
                                fs.createReadStream(pathGzIn),
                                zlib.createGunzip(),
                                fs.createWriteStream(pathGzOut)
                            );
                        }
                      }
                    } else {
                        pathRemoto = parameter.dirRemoto + instance + file + ".log";
                        res.write(`data: ${JSON.stringify({ type: 'progress', message: `Inicio la descarga de ${file}.log` })}\n\n`);
                        await sftp.fastGet(pathRemoto, pathLocal + file + ".log", {
                            concurrency: 64, // número de bloques simultáneos 
                            chunkSize: 32768 // tamaño de cada bloque en bytes 
                        });
                        //console.log("pathRemoto" , parameter.dirRemoto+instance+file+".log");
                    }
                    //res.write(`data: ${JSON.stringify({type: 'progress',message: `Descarga completa`})}\n\n`);
                }

            }



        }
        res.write(`data: ${JSON.stringify({ type: 'progress', message: 'Conexion cerrada...' })}\n\n`);
        //console.log('🔌 Conexión cerrada');
        return true;
    } catch (err) {
        //console.error('Error en conexión SFTP:', err);
        throw err;
    } finally {
        try {
            await sftp.end();
        } catch {
            // La conexión ya puede estar cerrada o no haberse establecido.
        }
    }
}
