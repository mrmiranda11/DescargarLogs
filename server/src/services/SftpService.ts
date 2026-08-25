import { Request, Response } from "express";
import { unlink, readdir } from "fs/promises";
import SftpClient from 'ssh2-sftp-client'
import fs from "fs";
import path from 'path';
import zlib from "zlib";
import { pipeline } from "stream";
import { promisify } from "util";

const pipe = promisify(pipeline);
// Función para asegurar que el directorio local exista 
const ensureDirExists = (dir: string) => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        //console.log("Directorio creado:", dir);
    }
};

//Funcion para eliminar el archivos anteriores
export async function clearDirectory(dir: string): Promise<void> {
    let archivos: string[];

    try {
        archivos = await readdir(dir);
    } catch {
        return;
    }

    await Promise.all(archivos.map(async (archivo) => {
        try {
            await unlink(path.join(dir, archivo));
        } catch {
            return;
        }
    }));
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
    const horas = 0.5;
    const haceUnaHora = ahora - horas * 60 * 60 * 1000;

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
                        if (!item.name.includes(parameter.fecha)) {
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
                        pathRemoto = parameter.dirRemoto + instance + file + "-" + parameter.fecha + ".log.gz";
                        res.write(`data: ${JSON.stringify({ type: 'progress', message: `Inicio la descarga de ${file}-${parameter.fecha}.log` })}\n\n`);
                        try {
                            const stats = await sftp.stat(pathRemoto);
                            fileLocal = pathLocal + file + "-" + parameter.fecha + ".log.gz";
                            pathGzIn = pathLocal + file + "-" + parameter.fecha + ".log.gz";
                            pathGzOut = pathGzIn.substring(0, pathGzIn.length - 3);
                        } catch (err: any) {
                            if (err.code === 2 || err.code === 'ENOENT') { // código 2 = No such file 
                                pathRemoto = pathRemoto.substring(0, pathRemoto.length - 3)
                                fileLocal = pathLocal + file + "-" + ".log";
                                pathGzIn = pathLocal + file + "-" + ".log";
                                pathGzOut = pathGzIn
                            } else { 
                                res.write(`data: ${JSON.stringify({ type: 'progress', message: err })}\n\n`);
                            }
                        }
                        await sftp.fastGet(pathRemoto, fileLocal, {
                            concurrency: 64, // número de bloques simultáneos 
                            chunkSize: 32768 // tamaño de cada bloque en bytes 
                        });

                        // Descomprimir usando pipeline
                        if (pathGzIn.includes(".gz")) {
                            await pipe(
                                fs.createReadStream(pathGzIn),
                                zlib.createGunzip(),
                                fs.createWriteStream(pathGzOut)
                            );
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
