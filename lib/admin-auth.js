// Cloudflare Workers (workerd) rechaza PBKDF2 con más de 100.000
// iteraciones al derivar. Usamos justo el máximo soportado; si algún
// hash viejo trae más, se rechaza con 401 en vez de romper con 500.
export const PBKDF2_ITERACIONES = 100000;

const encoder = new TextEncoder();

function aHex(buf) {
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function deHex(hex) {
    if (typeof hex !== 'string' || hex.length % 2 !== 0) throw new Error('hex');
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) {
        const v = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        if (Number.isNaN(v)) throw new Error('hex');
        out[i] = v;
    }
    return out;
}

function aBase64Url(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function deBase64Url(str) {
    const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
    return out;
}

function igualdadBytes(a, b) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
    if (a.length !== b.length) return false;
    let dif = 0;
    for (let i = 0; i < a.length; i += 1) dif |= a[i] ^ b[i];
    return dif === 0;
}

async function derivarBits(clave, salt, iteraciones) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(String(clave ?? '')), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: iteraciones, hash: 'SHA-256' },
        key,
        256,
    );
    return new Uint8Array(bits);
}

async function hmacSha256(secreto, datos) {
    const key = await crypto.subtle.importKey('raw', encoder.encode(String(secreto ?? '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(String(datos ?? '')));
    return new Uint8Array(sig);
}

export async function generarHashClave(clave) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const bits = await derivarBits(clave, salt, PBKDF2_ITERACIONES);
    return `pbkdf2$${PBKDF2_ITERACIONES}$${aHex(salt)}$${aHex(bits)}`;
}

export async function verificarClave(clave, almacenado) {
    if (typeof almacenado !== 'string' || !almacenado) return false;
    const partes = almacenado.split('$');
    if (partes.length !== 4 || partes[0] !== 'pbkdf2') return false;
    const iter = Number(partes[1]);
    if (!Number.isFinite(iter) || iter !== PBKDF2_ITERACIONES) return false;
    let salt;
    let hash;
    try {
        salt = deHex(partes[2]);
        hash = deHex(partes[3]);
    } catch {
        return false;
    }
    if (salt.length !== 16 || hash.length !== 32) return false;
    const derivado = await derivarBits(clave, salt, iter);
    return igualdadBytes(derivado, hash);
}

export async function firmarSesion(carga, secreto) {
    const payload = aBase64Url(encoder.encode(JSON.stringify(carga)));
    const sig = await hmacSha256(secreto, payload);
    return `v1.${payload}.${aBase64Url(sig)}`;
}

export async function verificarSesion(token, secreto) {
    if (typeof token !== 'string' || typeof secreto !== 'string' || !secreto) return null;
    const partes = token.split('.');
    if (partes.length !== 3 || partes[0] !== 'v1') return null;
    let firma;
    try {
        firma = deBase64Url(partes[2]);
    } catch {
        return null;
    }
    const esperada = await hmacSha256(secreto, partes[1]);
    if (!igualdadBytes(firma, esperada)) return null;
    let carga;
    try {
        carga = JSON.parse(new TextDecoder().decode(deBase64Url(partes[1])));
    } catch {
        return null;
    }
    if (!carga || typeof carga !== 'object' || carga.sub !== 'admin') return null;
    if (typeof carga.exp !== 'number' || Math.floor(Date.now() / 1000) > carga.exp) return null;
    return carga;
}

export function leerCookies(request) {
    const out = {};
    const h = request.headers.get('cookie') || '';
    for (const par of h.split(';')) {
        const i = par.indexOf('=');
        if (i < 0) continue;
        const k = par.slice(0, i).trim();
        const v = par.slice(i + 1).trim();
        if (!k) continue;
        try {
            out[k] = decodeURIComponent(v);
        } catch {
            out[k] = v;
        }
    }
    return out;
}

// `Secure` es obligatorio en producción (HTTPS). En `wrangler pages dev`
// (http://localhost) el navegador puede descartar la cookie; ahí se omite.
export function armarCookieSesion(token, maxAge, { secure = true } = {}) {
    const flag = secure ? '; Secure' : '';
    return `alvear_admin=${token}; HttpOnly${flag}; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

export function armarCookieBorrado({ secure = true } = {}) {
    const flag = secure ? '; Secure' : '';
    return `alvear_admin=; HttpOnly${flag}; SameSite=Strict; Path=/; Max-Age=0`;
}
