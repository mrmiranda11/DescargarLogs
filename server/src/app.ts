import express from 'express';
import SftpRoutes from './routes/SftpRoutes';
import cors from 'cors';

import { connectSftpDemo } from './services/SftpService';

const allowedOrigins = [
    'http://localhost:4010',
    'http://127.0.0.1:4010'
];

function isAllowedLanOrigin(origin: string): boolean {
    try {
        const url = new URL(origin);
        if (url.protocol !== 'http:' || url.port !== '4010') return false;

        const host = url.hostname;
        return host === 'localhost' ||
            host === '127.0.0.1' ||
            /^10\.(?:\d{1,3}\.){2}\d{1,3}$/.test(host) ||
            /^192\.168\.(?:\d{1,3}\.)\d{1,3}$/.test(host) ||
            /^172\.(?:1[6-9]|2\d|3[0-1])\.(?:\d{1,3}\.)\d{1,3}$/.test(host);
    } catch {
        return false;
    }
}

//import dotenv from 'dotenv'

//dotenv.config();



/*var parameter = {
    host: process.env['sftp.server1.host'],
    port: Number(process.env['sftp.server.port']),
    username: process.env['sftp.server.user'],
    password: process.env['sftp.server.password'],
    dirRemoto: process.env['sftp.server.remote'],
    dirLocal: process.env['sftp.local.dir1'],
};

connectSftpDemo(parameter);

var parameter = {
    host: process.env['sftp.server2.host'],
    port: Number(process.env['sftp.server.port']),
    username: process.env['sftp.server.user'],
    password: process.env['sftp.server.password'],
    dirRemoto: process.env['sftp.server.remote'],
    dirLocal: process.env['sftp.local.dir2'],
};

connectSftpDemo(parameter);*/

/*console.log("HOST:::>"+config.host);



config = {
    host: process.env['sftp.server2.host'],
    port: Number(process.env['sftp.server.port']),
    username: process.env['sftp.server.user'],
    password: process.env['sftp.server.password'], // o usa privateKey si es por clave SSH
    // privateKey: require('fs').readFileSync('/ruta/a/tu/clave.pem')
};

connectSftpDemo(config);*/
const app = express();

app.use(express.json({limit:'10mb'}));
app.use(express.urlencoded({ extended: true }));

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || isAllowedLanOrigin(origin)) {
            callback(null, true);
        } else {
            callback(new Error('Origen no permitido por CORS'));
        }
    },
    credentials: true
}));
app.use('/',SftpRoutes);


const PORT = 3001;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor escuchando en el puerto ${PORT}`);
});
