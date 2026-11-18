// ============================================================
// scripts/gen-favicon.mjs — favicon de Alvear Home (zero-dep)
// Monograma "A" champagne sobre obsidiana, estilo de la marca.
// Genera PNGs con codificación PNG a mano (zlib nativo) y el
// SVG vectorial. Ejecutar: node scripts/gen-favicon.mjs
// Salidas: assets/favicon.svg · favicon-64/180/192.png
// ============================================================

import { deflateSync } from 'node:zlib';
import { writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'assets');

const FONDO = [0x16, 0x14, 0x12];   // obsidiana #161412
const CHAMPAGNE = [0xd4, 0xa3, 0x73]; // acento #D4A373

// ------------------------------------------------------------
// Codificador PNG mínimo (RGBA8, filtro None, deflate)
// ------------------------------------------------------------
const TABLA_CRC = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c;
    }
    return t;
})();

function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = TABLA_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
}

function chunk(tipo, datos) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(datos.length, 0);
    const t = Buffer.from(tipo, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, datos])), 0);
    return Buffer.concat([len, t, datos, crc]);
}

function png(ancho, alto, rgba) {
    const firma = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(ancho, 0);
    ihdr.writeUInt32BE(alto, 4);
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 6;  // color RGBA
    const filas = Buffer.alloc((ancho * 4 + 1) * alto);
    for (let y = 0; y < alto; y++) {
        filas[y * (ancho * 4 + 1)] = 0; // filtro: None
        rgba.copy(filas, y * (ancho * 4 + 1) + 1, y * ancho * 4, (y + 1) * ancho * 4);
    }
    const idat = deflateSync(filas, { level: 9 });
    return Buffer.concat([
        firma,
        chunk('IHDR', ihdr),
        chunk('IDAT', idat),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

// ------------------------------------------------------------
// Render del monograma con antialiasing analítico
// ------------------------------------------------------------
const U = 512; // lienzo de diseño

// Trozos del monograma "A": [x1, y1, x2, y2, grosor]
const TRAZOS = [
    [140, 400, 256, 120, 44], // pierna izquierda
    [256, 120, 372, 400, 44], // pierna derecha
    [172, 322, 340, 322, 36], // travesaño
    [106, 400, 174, 400, 30], // pie izquierdo (serifa)
    [338, 400, 406, 400, 30], // pie derecho (serifa)
];

function distSegmento(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    let t = l2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    const cx = x1 + t * dx;
    const cy = y1 + t * dy;
    return Math.hypot(px - cx, py - cy);
}

function render(tam) {
    const rgba = Buffer.alloc(tam * tam * 4);
    const escala = U / tam;
    for (let y = 0; y < tam; y++) {
        for (let x = 0; x < tam; x++) {
            const u = (x + 0.5) * escala;
            const v = (y + 0.5) * escala;

            // Cubierta del trazo (antialiasing por distancia)
            let cubierta = 0;
            for (const [x1, y1, x2, y2, grosor] of TRAZOS) {
                const d = distSegmento(u, v, x1, y1, x2, y2);
                const c = Math.max(0, Math.min(1, grosor / 2 + 0.75 - d));
                cubierta = Math.max(cubierta, c);
            }

            // Mezcla fondo ↔ champagne
            const r = Math.round(FONDO[0] + (CHAMPAGNE[0] - FONDO[0]) * cubierta);
            const g = Math.round(FONDO[1] + (CHAMPAGNE[1] - FONDO[1]) * cubierta);
            const b = Math.round(FONDO[2] + (CHAMPAGNE[2] - FONDO[2]) * cubierta);

            const i = (y * tam + x) * 4;
            rgba[i] = r;
            rgba[i + 1] = g;
            rgba[i + 2] = b;
            rgba[i + 3] = 255; // opaco: apple-touch no tolera transparencia
        }
    }
    return rgba;
}

// ------------------------------------------------------------
// SVG vectorial (el navegador lo nítido a cualquier tamaño)
// ------------------------------------------------------------
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Alvear Home">
  <rect width="512" height="512" rx="88" fill="#161412"/>
  <g fill="none" stroke="#D4A373" stroke-linecap="round">
    <path d="M140 400 256 120 372 400" stroke-width="44"/>
    <path d="M172 322H340" stroke-width="36"/>
    <path d="M106 400h68M338 400h68" stroke-width="30"/>
  </g>
</svg>
`;

// ------------------------------------------------------------
await mkdir(destino, { recursive: true });

for (const tam of [192, 180, 64]) {
    const archivo = `favicon-${tam}.png`;
    await writeFile(join(destino, archivo), png(tam, tam, render(tam)));
    console.log(`✓ assets/${archivo} (${tam}×${tam})`);
}
await writeFile(join(destino, 'favicon.svg'), svg, 'utf8');
console.log('✓ assets/favicon.svg');
