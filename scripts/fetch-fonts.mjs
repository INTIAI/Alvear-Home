// scripts/fetch-fonts.mjs — descarga y auto-hostea Playfair Display + Inter
// (subset latino, woff2). Ejecutar una vez: node scripts/fetch-fonts.mjs
// Las fuentes quedan en assets/fonts/ → sin CDNs externos, CSP intacta.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'assets', 'fonts');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const API = 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&family=Inter:wght@400;500;600&display=swap';

await mkdir(destino, { recursive: true });

const css = await (await fetch(API, { headers: { 'User-Agent': UA } })).text();
const bloques = css.split('@font-face').slice(1);
let bajadas = 0;

for (const b of bloques) {
    // Solo el subset latino (U+0000-00FF) para no cargar pesos muertos.
    if (!/unicode-range:\s*U\+0000-00FF/.test(b)) continue;
    const familia = b.match(/font-family:\s*'([^']+)'/)?.[1];
    const peso = b.match(/font-weight:\s*(\d+)/)?.[1];
    const url = b.match(/src:\s*url\((https:[^)]+)\)/)?.[1];
    if (!familia || !peso || !url) continue;
    const archivo = `${familia.replace(/\s+/g, '')}-${peso}.woff2`;
    const buf = Buffer.from(await (await fetch(url)).arrayBuffer());
    await writeFile(join(destino, archivo), buf);
    console.log(`✓ ${archivo} (${(buf.length / 1024).toFixed(1)} KB)`);
    bajadas += 1;
}

console.log(bajadas > 0 ? `Listo: ${bajadas} fuentes en assets/fonts/` : 'Ninguna fuente descargada');
