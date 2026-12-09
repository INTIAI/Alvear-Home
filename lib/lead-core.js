






export const MAX_BODY_BYTES = 8192;


export const MAX_NOCHES = 60;
export const MAX_DIAS_ADELANTE = 365;


export const BUSINESS_TZ = 'America/Argentina/Buenos_Aires';


const RE_NOMBRE = /^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ\s'.-]{2,50}$/;
const RE_CORREO = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_UTM = /^[a-zA-Z0-9_\-.%]{1,120}$/;




export function hoyEnNegocio(tz = BUSINESS_TZ, now = new Date()) {

    return new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now);
}


export function esFechaValida(str) {
    if (typeof str !== 'string' || !RE_FECHA.test(str)) return false;
    const [y, m, d] = str.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}


export function nochesEntre(checkin, checkout) {
    const [ay, am, ad] = checkin.split('-').map(Number);
    const [by, bm, bd] = checkout.split('-').map(Number);
    return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}


export function sumarDias(fecha, dias) {
    const [y, m, d] = fecha.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + dias));
    return dt.toISOString().slice(0, 10);
}


export function sanitizarCampo(valor, maxLen = 120) {
    if (typeof valor !== 'string') return '';
    const limpio = valor.trim().slice(0, maxLen);
    return RE_UTM.test(limpio) ? limpio : '';
}






export function validarLead(payload, { hoy = hoyEnNegocio() } = {}) {
    const errores = [];
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { ok: false, errores: ['Payload inválido.'], valor: null };
    }


    const honeypot = typeof payload.empresa === 'string' ? payload.empresa.trim() : '';
    if (honeypot !== '') {

        return { ok: true, honeypot: true, errores: [], valor: null };
    }


    const consent = payload.consent === true || payload.consent === 'true' || payload.consent === '1';
    if (!consent) errores.push('Falta el consentimiento de datos personales.');


    const nombre = typeof payload.nombre === 'string' ? payload.nombre.trim() : '';
    if (!RE_NOMBRE.test(nombre)) {
        errores.push('Nombre inválido (solo letras, 2 a 50 caracteres).');
    }


    const correo = typeof payload.correo === 'string' ? payload.correo.trim().toLowerCase() : '';
    if (!RE_CORREO.test(correo) || correo.length > 254) {
        errores.push('Correo electrónico inválido.');
    }


    const { checkin, checkout } = payload;
    if (!esFechaValida(checkin)) {
        errores.push('Fecha de ingreso inválida.');
    }
    if (!esFechaValida(checkout)) {
        errores.push('Fecha de egreso inválida.');
    }
    if (esFechaValida(checkin) && esFechaValida(checkout)) {
        const noches = nochesEntre(checkin, checkout);
        if (noches <= 0) {
            errores.push('El egreso debe ser posterior al ingreso.');
        } else if (noches > MAX_NOCHES) {
            errores.push(`La estadía no puede superar ${MAX_NOCHES} noches.`);
        }
        if (checkin < hoy) {
            errores.push('La fecha de ingreso no puede ser pasada.');
        }
        if (checkin > sumarDias(hoy, MAX_DIAS_ADELANTE)) {
            errores.push('Solo aceptamos reservas con hasta un año de anticipación.');
        }
    }


    const personasNum = Number(payload.personas);
    if (!Number.isInteger(personasNum) || personasNum < 1 || personasNum > 10) {
        errores.push('Cantidad de personas inválida (1 a 10).');
    }


    let idempotencyKey = '';
    if (payload.idempotency_key !== undefined && payload.idempotency_key !== '') {
        if (typeof payload.idempotency_key !== 'string' || !RE_UUID.test(payload.idempotency_key)) {
            errores.push('Clave de idempotencia inválida.');
        } else {
            idempotencyKey = payload.idempotency_key.toLowerCase();
        }
    }

    if (errores.length > 0) {
        return { ok: false, errores, valor: null };
    }

    const valor = {
        origen: 'Presupuesto Web Alvear',
        nombre,
        correo,
        checkin,
        checkout,
        noches: nochesEntre(checkin, checkout),
        personas: personasNum,
        personas_texto: String(personasNum),
        grupo: personasNum === 3 ? '3' : (personasNum > 3 ? 'mayor3' : 'estandar'),
        consent: true,
        idempotency_key: idempotencyKey,
        utm: {
            source: sanitizarCampo(payload.utm_source),
            medium: sanitizarCampo(payload.utm_medium),
            campaign: sanitizarCampo(payload.utm_campaign),
        },

        fecha_solicitud: new Date().toISOString(),
        fecha_solicitud_local: hoyEnNegocio(),
    };
    if (!valor.utm.source) delete valor.utm.source;
    if (!valor.utm.medium) delete valor.utm.medium;
    if (!valor.utm.campaign) delete valor.utm.campaign;

    return { ok: true, errores: [], valor };
}








const memoriaRL = new Map();
const MAX_CLAVES_RL = 5000;


export function resetearRateLimitMemoria() {
    memoriaRL.clear();
}


// Nunca persistimos la IP en claro como clave del rate limit.
// Si falta RATE_SALT usamos un prefijo fijo (la clave sigue siendo un
// hash, no la IP) para no degradar el límite a un bucket único.
export async function claveRateLimit(salt, valor) {
    const semilla = (typeof salt === 'string' && salt.trim()) ? salt.trim() : 'alvear-home';
    const bytes = new TextEncoder().encode(`${semilla}:${String(valor ?? '')}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}


function guardarEnMemoria(claveInterna, registro) {
    if (memoriaRL.size >= MAX_CLAVES_RL && !memoriaRL.has(claveInterna)) {
        for (const k of memoriaRL.keys()) {
            memoriaRL.delete(k);
            if (memoriaRL.size < MAX_CLAVES_RL - 1) break;
        }
    }
    memoriaRL.set(claveInterna, registro);
}

export async function chequearRateLimit(kv, clave, limite = 5, ventanaSeg = 600) {
    const ahora = Math.floor(Date.now() / 1000);
    const claveInterna = `rl:${clave}`;

    let registro = null;
    let usarMemoria = !kv;

    if (kv) {
        try {
            registro = JSON.parse((await kv.get(claveInterna)) || 'null');
        } catch (e) {
            console.warn('rate-limit: KV no disponible, uso memoria local', e && e.message);
            usarMemoria = true;
        }
    }
    if (usarMemoria) {
        registro = memoriaRL.get(claveInterna) || null;
    }

    if (!registro || ahora - registro.inicio >= ventanaSeg) {
        registro = { inicio: ahora, conteo: 0 };
    }
    registro.conteo += 1;

    // La memoria local siempre se actualiza: si KV falla en cualquier
    // punto, el límite sigue vigente dentro del isolate.
    guardarEnMemoria(claveInterna, registro);

    if (kv && !usarMemoria) {
        try {
            await kv.put(claveInterna, JSON.stringify(registro), { expirationTtl: ventanaSeg });
        } catch (e) {
            console.warn('rate-limit: KV no disponible al escribir', e && e.message);
        }
    }

    const permitido = registro.conteo <= limite;
    return { permitido, restantes: Math.max(0, limite - registro.conteo) };
}
