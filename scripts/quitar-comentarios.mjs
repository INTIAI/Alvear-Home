import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

const archivosHTML = ['index.html', 'privacidad.html', 'terminos.html'];
const archivosCSS = ['css/style.css', 'css/inmersiva.css', 'css/experiencia.css'];
const archivosJS = [
    'js/script.js',
    'js/inmersiva.js',
    'js/experiencia.js',
    'functions/api/lead.js',
    'functions/api/availability.js',
    'functions/api/reserve.js',
    'functions/api/mp-webhook.js',
    'lib/lead-core.js',
    'lib/make-adapter.js',
    'lib/api-http.js',
    'lib/reservas-core.js',
    'lib/reservas-store.js',
    'lib/mp-adapter.js',
];

function quitarHTML(texto, nombre) {
    let salida = '';
    let i = 0;
    while (i < texto.length) {
        if (texto.startsWith('<!--', i)) {
            const fin = texto.indexOf('-->', i + 4);
            if (fin === -1) throw new Error(`${nombre}: comentario HTML sin cerrar`);
            const saltos = texto.slice(i, fin + 3).match(/\n/g);
            if (saltos) salida += saltos.join('');
            i = fin + 3;
        } else {
            salida += texto[i];
            i += 1;
        }
    }
    return salida;
}

function quitarCSS(texto, nombre) {
    let salida = '';
    let i = 0;
    let comilla = '';
    while (i < texto.length) {
        const c = texto[i];
        if (comilla) {
            salida += c;
            if (c === '\\' && i + 1 < texto.length) {
                salida += texto[i + 1];
                i += 2;
                continue;
            }
            if (c === comilla) comilla = '';
            i += 1;
            continue;
        }
        if (c === '"' || c === "'") {
            comilla = c;
            salida += c;
            i += 1;
            continue;
        }
        if (c === '/' && texto[i + 1] === '*') {
            const fin = texto.indexOf('*/', i + 2);
            if (fin === -1) throw new Error(`${nombre}: comentario CSS sin cerrar en ${i}`);
            const trozo = texto.slice(i, fin + 2);
            const saltos = trozo.match(/\n/g);
            salida += ' ' + (saltos ? saltos.join('') : '');
            i = fin + 2;
            continue;
        }
        salida += c;
        i += 1;
    }
    return salida;
}

const OPS_REGEX = '(,=:[!&|?{};+-*%~^<>\n';
const PALABRAS_REGEX = new Set([
    'return', 'typeof', 'case', 'new', 'delete', 'void', 'in', 'of',
    'instanceof', 'else', 'yield', 'await', 'throw', 'do',
]);

function quitarJS(texto, nombre) {
    let salida = '';
    let i = 0;
    let estado = 'codigo';
    let profExpresion = 0;
    let previo = '';
    let palabra = '';

    while (i < texto.length) {
        const c = texto[i];

        if (estado === 'linea') {
            if (c === '\n') {
                estado = 'codigo';
                salida += c;
            }
            i += 1;
            continue;
        }

        if (estado === 'bloque') {
            if (c === '*' && texto[i + 1] === '/') {
                estado = 'codigo';
                i += 2;
                continue;
            }
            if (c === '\n') salida += c;
            i += 1;
            continue;
        }

        if (estado === 'simple' || estado === 'doble' || estado === 'plantilla') {
            salida += c;
            if (c === '\\' && i + 1 < texto.length) {
                salida += texto[i + 1];
                i += 2;
                continue;
            }
            if ((estado === 'simple' && c === "'")
                || (estado === 'doble' && c === '"')
                || (estado === 'plantilla' && c === '`')) {
                estado = 'codigo';
                palabra = '';
            }
            i += 1;
            if (estado === 'codigo' && texto[i] === '$' && texto[i + 1] === '{') {
                salida += '${';
                i += 2;
                estado = 'codigo';
                profExpresion = 1;
            }
            continue;
        }

        if (estado === 'regex' || estado === 'claseRegex') {
            salida += c;
            if (c === '\\' && i + 1 < texto.length) {
                salida += texto[i + 1];
                i += 2;
                continue;
            }
            if (estado === 'claseRegex') {
                if (c === ']') estado = 'regex';
                i += 1;
                continue;
            }
            if (c === '[') {
                estado = 'claseRegex';
                i += 1;
                continue;
            }
            if (c === '/') {
                estado = 'codigo';
                palabra = '';
            }
            if (c === '\n') throw new Error(`${nombre}: regex multilineal no soportada cerca de ${i}`);
            i += 1;
            continue;
        }

        if (c === '/' && texto[i + 1] === '/') {
            estado = 'linea';
            i += 2;
            continue;
        }
        if (c === '/' && texto[i + 1] === '*') {
            const fin = texto.indexOf('*/', i + 2);
            if (fin === -1) throw new Error(`${nombre}: comentario JS sin cerrar en ${i}`);
            const trozo = texto.slice(i, fin + 2);
            const saltos = trozo.match(/\n/g);
            salida += ' ' + (saltos ? saltos.join('') : '');
            i = fin + 2;
            continue;
        }
        if (c === "'") {
            estado = 'simple';
            salida += c;
            i += 1;
            continue;
        }
        if (c === '"') {
            estado = 'doble';
            salida += c;
            i += 1;
            continue;
        }
        if (c === '`') {
            estado = 'plantilla';
            salida += c;
            i += 1;
            continue;
        }
        if (c === '/') {
            const esRegex = previo === ''
                || OPS_REGEX.includes(previo)
                || PALABRAS_REGEX.has(palabra);
            if (esRegex) estado = 'regex';
            salida += c;
            if (c !== '\n' && c !== ' ' && c !== '\t') previo = c;
            i += 1;
            continue;
        }

        salida += c;
        if (/[A-Za-z0-9_$]/.test(c)) {
            palabra += c;
        } else if (c === '\n' || c === ' ' || c === '\t' || c === '\r') {
            // espacio o salto: la palabra clave se conserva para detectar
            // un regex que viene después (return /x/)
        } else {
            palabra = '';
        }
        if (c !== '\n' && c !== ' ' && c !== '\t' && c !== '\r') previo = c;

        if (profExpresion > 0) {
            if (c === '{') profExpresion += 1;
            if (c === '}') {
                profExpresion -= 1;
                if (profExpresion === 0) {
                    estado = 'plantilla';
                    palabra = '';
                }
            }
        }
        i += 1;
    }

    if (estado === 'simple' || estado === 'doble' || estado === 'plantilla') {
        throw new Error(`${nombre}: cadena sin cerrar (estado ${estado})`);
    }
    if (estado === 'bloque') throw new Error(`${nombre}: comentario de bloque sin cerrar`);
    return salida;
}

function limpiar(texto) {
    return texto
        .split('\n')
        .map((l) => l.replace(/[ \t]+$/, ''))
        .join('\n');
}

let tocados = 0;

for (const archivo of archivosHTML) {
    const ruta = join(raiz, archivo);
    const original = await readFile(ruta, 'utf8');
    await writeFile(ruta, limpiar(quitarHTML(original, archivo)), 'utf8');
    tocados += 1;
}
for (const archivo of archivosCSS) {
    const ruta = join(raiz, archivo);
    const original = await readFile(ruta, 'utf8');
    await writeFile(ruta, limpiar(quitarCSS(original, archivo)), 'utf8');
    tocados += 1;
}
for (const archivo of archivosJS) {
    const ruta = join(raiz, archivo);
    const original = await readFile(ruta, 'utf8');
    await writeFile(ruta, limpiar(quitarJS(original, archivo)), 'utf8');
    tocados += 1;
}

process.stdout.write(`comentarios eliminados en ${tocados} archivos\n`);
