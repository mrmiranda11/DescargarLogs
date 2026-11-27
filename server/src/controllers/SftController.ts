import { Request, Response } from "express";
import { connectSftpDemo, testSftp, clearDirectory, eliminarComprimidos } from '../services/SftpService'
import { setConfig, getConfig, getUsername, getPassword } from "../util/config";
import * as path from 'path';

import dotenv from 'dotenv'

dotenv.config();

interface Parameter { port: number; username?: string; password?: string; dirRemoto?: string; instancias: string[]; platform?: string; files: string[]; fecha?: string; fechaFin?: string; modoFecha?: 'nombre' | 'modificacion' }

async function clearInstancias(baseDir: string, instancias: any) {
    //debugger;
    for (const instance of instancias) {
        const dir = path.join(
            "" + process.env['dir.path.local'],
            baseDir,
            instance
        );
        await clearDirectory(dir);
    }
}

async function clearAwsProdDirectory(baseDir: string) {
    const localRoot = process.env['dir.path.local'];
    if (!localRoot || !baseDir) {
        throw new Error('No está configurada la ruta local de logs AWS PROD');
    }

    const relativeDir = baseDir.replace(/^[\\/]+/, '');
    const targetDir = path.resolve(localRoot, relativeDir);
    const expectedDir = path.resolve(localRoot, 'LogsDecisor', 'PROD', '31');

    if (targetDir !== expectedDir) {
        throw new Error(`Se canceló la limpieza: la ruta AWS PROD no corresponde a ${expectedDir}`);
    }

    await clearDirectory(targetDir);
}

async function deleteComprimidos(baseDir: string, instancias: any) {
    for (const instance of instancias) {
        const dir = path.join(
            "" + process.env['dir.path.local'],
            baseDir,
            instance
        );
        await eliminarComprimidos(dir);
    }
}

export class SftpController {

    testSftp = async (req: Request, res: Response) => {
        const { usuario, contrasena } = req.body;
        var parameter: Parameter = {
            port: Number(process.env['sftp.server.port']),
            username: usuario,
            password: contrasena,
            dirRemoto: process.env['sftp.server.remote'],
            instancias: [],
            platform: "JBOSS",
            files: []
        };

        try {
            debugger;
            await testSftp({ ...parameter, host: process.env['sftp.server1.host'], dirLocal: process.env['sftp.local.dir1'] });
            setConfig({ username: usuario, password: contrasena });
            return res.status(200).json({ code: 200, message: "Conexion Exitosa" })
        } catch (error) {
            const err = error as Error;
            return res.status(500).json({ code: 500, error: err.message });

        }
    }

    downloadSftp = async (req: Request, res: Response) => {
        const inicio = process.hrtime();
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive'
        });

        var parameter: Parameter = {
            port: Number(process.env['sftp.server.port']),
            username: getUsername(),
            password: getPassword(),
            dirRemoto: process.env['sftp.server.remote'],
            //instancias:[process.env['sftp.server.instance1'],process.env['sftp.server.instance2'],process.env['sftp.server.instance3']],
            instancias: [],
            files: process.env['sftp.server.files']?.split(',') || []
        };
        try {
            const { selectedOption, checkboxesFile, checkboxesInstance, selectedPlatformOption, selectedDate, startDate, endDate, downloadByDate, dateMode } = req.body;

            if (!checkboxesFile.seo) {
                parameter.files = parameter.files.filter(f => f !== "SEO_DICTUM");
            }
            if (!checkboxesFile.decisorws) {
                parameter.files = parameter.files.filter(f => f !== "DecisorWS" && f !== "DecisorWS2");
            }
            if (!checkboxesFile.karws) {
                parameter.files = parameter.files.filter(f => f !== "KARWS" && f !== "KARWS2");
            }
            if (!checkboxesFile.hc) {
                parameter.files = parameter.files.filter(f => f !== "HC" );
            } else if (!parameter.files.includes("HC")) {
                // HC-PL usa un nombre de log que puede no estar en sftp.server.files.
                parameter.files.push("HC");
            }
            if (downloadByDate) {
                const inicio = startDate || selectedDate;
                const fin = endDate || inicio;
                const fechaValida = (valor: string) => /^\d{4}-\d{2}-\d{2}$/.test(valor) && !Number.isNaN(Date.parse(`${valor}T00:00:00Z`)) && new Date(`${valor}T00:00:00Z`).toISOString().slice(0, 10) === valor;
                if (!fechaValida(inicio) || !fechaValida(fin) || fin < inicio) {
                    throw new Error('El rango de fechas no es válido');
                }
                parameter.fecha = inicio;
                parameter.fechaFin = fin;
                parameter.modoFecha = dateMode === 'modificacion' ? 'modificacion' : 'nombre';
            }
            //debugger;    
            if (selectedPlatformOption == "AWS") {

                parameter.platform = "AWS";
                // Recorres las propiedades y agregas las que sean true
                // Inicializas instancias como array vacío
                if (checkboxesFile.seo && process.env['sftp.aws.server.instance1']) {
                    parameter.instancias.push(process.env['sftp.aws.server.instance1']);
                }
                if (checkboxesFile.karws && process.env['sftp.aws.server.instance2']) {
                    parameter.instancias.push(process.env['sftp.aws.server.instance2']);
                }
                if (checkboxesFile.karws && process.env['sftp.aws.server.instance3']) {
                    parameter.instancias.push(process.env['sftp.aws.server.instance3']);
                }
                if (checkboxesFile.decisorws) {
                    const instances = [
                        process.env['sftp.aws.server.instance4'],
                        process.env['sftp.aws.server.instance5'],
                        process.env['sftp.aws.server.instance6'],
                        process.env['sftp.aws.server.instance7'],
                        process.env['sftp.aws.server.instance8'],
                        process.env['sftp.aws.server.instance9'],
                    ].filter((instance): instance is string => Boolean(instance));

                    parameter.instancias.push(...instances);
                }
                if (checkboxesFile.hc && process.env['sftp.aws.server.instance9']) {
                    const hcInstance = process.env['sftp.aws.server.instance9'];
                    if (!parameter.instancias.includes(hcInstance)) {
                        parameter.instancias.push(hcInstance);
                    }
                }
                if (selectedOption == "DEMO") {
                    parameter.dirRemoto = process.env["sftp.aws.server.remote"];
                    await clearInstancias("" + process.env['sftp.aws.local.dir1'], parameter.instancias);
                    await connectSftpDemo({ ...parameter, host: process.env['sftp.aws.server1.host'], dirLocal: process.env['sftp.aws.local.dir1'] }, req, res);
                    await deleteComprimidos("" + process.env['sftp.aws.local.dir1'], parameter.instancias);
                } else {
                    parameter.dirRemoto = process.env["sftp.aws.server.remote.prod"];
                    const awsProdLocalDir = process.env['sftp.aws.local.dir3'];
                    if (!awsProdLocalDir) {
                        throw new Error('No está configurada sftp.aws.local.dir3');
                    }
                    await clearAwsProdDirectory(awsProdLocalDir);
                    await connectSftpDemo({ ...parameter, host: process.env['sftp.aws.server3.host'], dirLocal: awsProdLocalDir }, req, res);
                    await deleteComprimidos(awsProdLocalDir, parameter.instancias);
                }
            } else {
                // Recorres las propiedades y agregas las que sean true
                // Inicializas instancias como array vacío
                if (checkboxesInstance.instanceF && process.env['sftp.server.instance1']) {
                    parameter.instancias.push(process.env['sftp.server.instance1']);
                }
                if (checkboxesInstance.instanceG && process.env['sftp.server.instance2']) {
                    parameter.instancias.push(process.env['sftp.server.instance2']);
                }
                if (checkboxesInstance.instanceH && process.env['sftp.server.instance3']) {
                    parameter.instancias.push(process.env['sftp.server.instance3']);
                }
                if (selectedOption == "DEMO") {
                    //debugger;

                    await clearInstancias("" + process.env['sftp.local.dir1'], parameter.instancias);
                    await connectSftpDemo({ ...parameter, host: process.env['sftp.server1.host'], dirLocal: process.env['sftp.local.dir1'] }, req, res);
                    await deleteComprimidos("" + process.env['sftp.local.dir1'], parameter.instancias);
                    await clearInstancias("" + process.env['sftp.local.dir2'], parameter.instancias);
                    await connectSftpDemo({ ...parameter, host: process.env['sftp.server2.host'], dirLocal: process.env['sftp.local.dir2'] }, req, res);
                    await deleteComprimidos("" + process.env['sftp.local.dir2'], parameter.instancias);
                } else {
                    await clearInstancias("" + process.env['sftp.local.dir3'], parameter.instancias);
                    await connectSftpDemo({ ...parameter, host: process.env['sftp.server3.host'], dirLocal: process.env['sftp.local.dir3'] }, req, res);
                    await deleteComprimidos("" + process.env['sftp.local.dir3'], parameter.instancias);
                    await clearInstancias("" + process.env['sftp.local.dir4'], parameter.instancias);
                    await connectSftpDemo({ ...parameter, host: process.env['sftp.server4.host'], dirLocal: process.env['sftp.local.dir4'] }, req, res);
                    await deleteComprimidos("" + process.env['sftp.local.dir4'], parameter.instancias);
                }

            }

            //return res.status(200).json({message:"Proceso programado"})
            const fin = process.hrtime(inicio);
            const segundos = fin[0] + fin[1] / 1e9;

            if (segundos > 60) {
                const minutos = (segundos / 60).toFixed(2);
                //console.log(`Tiempo total: ${minutos} minutos`);
                res.write(`data: ${JSON.stringify({ type: 'progress', message: `Tiempo total de ejecucion: ${minutos} minutos` })}\n\n`);
            } else {
                //console.log(`Tiempo total: ${segundos.toFixed(2)} segundos`);
                res.write(`data: ${JSON.stringify({ type: 'progress', message: `Tiempo total de ejecucion: ${segundos.toFixed(2)} segundos` })}\n\n`);
            }
            return res.end();
        } catch (error) {

            const err = error as Error;
            /*if (err.message.includes("Authentication failed") ||
                err.message.includes("All configured authentication methods failed")
            ) {
                return res.status(200).json({ code: 255, message: err.message });
            } else {
                return res.status(500).json({ code: 500, error: err.message });
            }*/
            res.write(`Error interno: ${err.message}`);
            res.end();

        }
    }
}
