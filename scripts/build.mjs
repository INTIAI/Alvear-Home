// ============================================================
// scripts/build.mjs — copia el allowlist de archivos a dist/
// Cloudflare Pages sirve dist/; los secrets y el código de
// servidor (functions/, lib/) NO se suben como assets.
// Falla fuerte si falta un archivo requerido (evita deploys incompletos).
// ============================================================

import { cp, rm, mkdir, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(raiz, 'dist');

const requeridos = [
    'index.html',
    'admin.html',
    'privacidad.html',
    'terminos.html',
    '_headers',
    'css',
    'js',
    'assets',
];

const opcionales = ['sitemap.xml', 'robots.txt'];

async function existe(p) {
    try {
        await access(p);
        return true;
    } catch {
        return false;
    }
}

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

for (const archivo of requeridos) {
    const origen = join(raiz, archivo);
    if (!(await existe(origen))) {
        console.error(`\x1b[31mbuild: falta el archivo requerido "${archivo}"\x1b[0m`);
        process.exit(1);
    }
    await cp(origen, join(dist, archivo), { recursive: true });
}

for (const archivo of opcionales) {
    const origen = join(raiz, archivo);
    if (await existe(origen)) {
        await cp(origen, join(dist, archivo));
    }
}

console.log(`\x1b[32mbuild OK → dist/ (${requeridos.join(', ')})\x1b[0m`);
