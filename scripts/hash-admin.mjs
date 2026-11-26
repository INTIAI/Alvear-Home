import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { PBKDF2_ITERACIONES } from '../lib/admin-auth.js';

const clave = process.argv.slice(2).join(' ').trim();
if (!clave) {
    console.error('Uso: npm run admin:hash -- "tu clave larga"');
    process.exit(1);
}
const salt = randomBytes(16);
const hash = pbkdf2Sync(clave, salt, PBKDF2_ITERACIONES, 32, 'sha256');
console.log(`pbkdf2$${PBKDF2_ITERACIONES}$${salt.toString('hex')}$${hash.toString('hex')}`);
