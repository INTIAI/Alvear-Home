import { pbkdf2Sync, randomBytes } from 'node:crypto';

const clave = process.argv.slice(2).join(' ').trim();
if (!clave) {
    console.error('Uso: npm run admin:hash -- "tu clave larga"');
    process.exit(1);
}
const salt = randomBytes(16);
const hash = pbkdf2Sync(clave, salt, 210000, 32, 'sha256');
console.log(`pbkdf2$210000$${salt.toString('hex')}$${hash.toString('hex')}`);
