










import { validarLead, nochesEntre } from './lead-core.js';


export const ESTADOS = Object.freeze({
    PENDIENTE: 'pendiente',
    PAGADA: 'pagada',
    EXPIRADA: 'expirada',
    CANCELADA: 'cancelada',
});


export const MINUTOS_BLOQUEO_PENDIENTE = 30;


export const HORAS_BLOQUEO_PAGO_PENDIENTE = 48;


// Seña (porcentaje del total). La tarifa vigente define el porcentaje
// real (30% baja/media, 50% alta/fechas especiales). Esta constante es el
// fallback si la tarifa no trae pct_sena. Se conserva NOCHES_SENA por
// retrocompatibilidad de la lógica pura (tests del núcleo).
export const NOCHES_SENA = 1;


export const PCT_SENA_POR_DEFECTO = 30;


export const PCT_SENA_ALTA_ESPECIAL = 50;









// La casa se ofrece para 2 personas. El formulario permite hasta 10
// para derivar grupos a una consulta manual (lead/WhatsApp), pero el
// cobro online solo acepta reservas de hasta 2 personas.
export const MAX_PERSONAS_RESERVA = 2;

export function validarReserva(payload, opciones) {
    const resultado = validarLead(payload, opciones);
    if (!resultado.ok || !resultado.valor) return resultado;
    if (resultado.valor.personas <= MAX_PERSONAS_RESERVA) return resultado;
    return {
        ok: false,
        valor: null,
        codigo: 'grupo',
        derivar: 'lead',
        errores: [
            'El refugio es para 2 personas. Si son más, escribinos por WhatsApp y evaluamos tu caso.',
        ],
    };
}









export function rangosSolapan(aIn, aOut, bIn, bOut) {
    return aIn < bOut && bIn < aOut;
}








export function filtrarBloqueantes(filas, ahoraISO) {
    return (filas || []).filter((f) => {
        if (f.estado === ESTADOS.PAGADA) return true;
        if (f.estado === ESTADOS.PENDIENTE) {
            return typeof f.bloqueado_hasta === 'string'
                && f.bloqueado_hasta > ahoraISO;
        }
        return false;
    });
}





export function hayDisponibilidad(ocupadas, checkin, checkout) {
    return !ocupadas.some((o) => rangosSolapan(checkin, checkout, o.checkin, o.checkout));
}






export function fechasOcupadas(ocupadas, desde, hasta, tope = 400) {
    const salidas = new Set();
    let d = desde;
    let iteraciones = 0;
    while (d < hasta && iteraciones < tope) {
        iteraciones += 1;
        if (ocupadas.some((o) => o.checkin <= d && d < o.checkout)) {
            salidas.add(d);
        }
        d = sumarUnDia(d);
    }
    return [...salidas].sort();
}


export function sumarUnDia(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    const fecha = new Date(Date.UTC(a, m - 1, d + 1));
    const p2 = (n) => String(n).padStart(2, '0');
    return `${fecha.getUTCFullYear()}-${p2(fecha.getUTCMonth() + 1)}-${p2(fecha.getUTCDate())}`;
}









export function resolverTarifa(tarifas, checkin, checkout) {
    return (tarifas || [])
        .filter((t) => (
            Number(t.activa) === 1
            && t.fecha_desde <= checkin
            && t.fecha_hasta >= checkout
        ))
        .sort((a, b) => (Number(b.prioridad) - Number(a.prioridad))
            || String(a.fecha_desde).localeCompare(String(b.fecha_desde)))[0] || null;
}


// Cotización por noche: cada noche toma la tarifa activa de mayor prioridad
// que la cubre. Así una estadía puede cruzar temporadas (ej.: fin de la alta
// + inicio de la baja) sin quedar fuera de cobertura. Devuelve null si
// alguna noche no tiene tarifa activa (la reserva online no se abre).
// Reglas de la estadía mixta:
//   - total: suma del precio de cada noche según su temporada;
//   - noches mínimas: la más exigente de las tarifas usadas;
//   - seña: porcentaje de la tarifa dominante (mayor prioridad; a igualdad,
//     mayor precio por noche).
export function cotizarEstadia(tarifas, checkin, checkout) {
    const lista = (tarifas || []).filter((t) => t && Number(t.activa) === 1);
    if (!lista.length) return null;
    const patronISO = /^\d{4}-\d{2}-\d{2}$/;
    if (typeof checkin !== 'string' || typeof checkout !== 'string'
        || !patronISO.test(checkin) || !patronISO.test(checkout)
        || checkout <= checkin) {
        return null;
    }

    const tramos = new Map();
    let d = checkin;
    let iteraciones = 0;
    while (d < checkout && iteraciones < 400) {
        iteraciones += 1;
        // fecha_hasta es el checkout máximo de la tarifa: para cubrir la
        // noche [d, d+1) debe llegar hasta d+1, no hasta d.
        const nocheFin = sumarUnDia(d);
        const candidatas = lista
            .filter((t) => t.fecha_desde <= d && t.fecha_hasta >= nocheFin)
            .sort((a, b) => (Number(b.prioridad) - Number(a.prioridad))
                || (Number(b.precio_noche) - Number(a.precio_noche))
                || String(a.fecha_desde).localeCompare(String(b.fecha_desde)));
        if (!candidatas.length) return null;
        const elegida = candidatas[0];
        tramos.set(elegida, (tramos.get(elegida) || 0) + 1);
        d = sumarUnDia(d);
    }
    if (d < checkout) return null;

    const usadas = [...tramos.entries()].map(([tarifa, noches]) => ({ tarifa, noches }));
    const noches = usadas.reduce((acc, t) => acc + t.noches, 0);
    const total = usadas.reduce(
        (acc, t) => acc + Number(t.tarifa.precio_noche) * t.noches,
        0,
    );
    if (!Number.isInteger(total) || total <= 0) return null;

    const nochesMinimas = Math.max(
        ...usadas.map((t) => Number(t.tarifa.noches_minimas) || 1),
    );
    const dominante = usadas.map((t) => t.tarifa).sort((a, b) =>
        (Number(b.prioridad) - Number(a.prioridad))
        || (Number(b.precio_noche) - Number(a.precio_noche))
        || String(a.fecha_desde).localeCompare(String(b.fecha_desde)))[0];
    const pctSena = Number(dominante.pct_sena) || PCT_SENA_POR_DEFECTO;

    return {
        noches,
        total,
        pctSena,
        sena: Math.round(total * pctSena / 100),
        nochesMinimas,
        tramos: usadas
            .map((t) => ({
                id: t.tarifa.id,
                noches: t.noches,
                precio_noche: Number(t.tarifa.precio_noche),
            }))
            .sort((a, b) => a.precio_noche - b.precio_noche),
    };
}








export function calcularImporte(precioNoche, noches) {
    if (typeof precioNoche !== 'number' || !Number.isInteger(precioNoche) || precioNoche <= 0) {
        return null;
    }
    if (typeof noches !== 'number' || !Number.isInteger(noches) || noches <= 0) {
        return null;
    }
    const sena = precioNoche * Math.min(NOCHES_SENA, noches);
    return { precioNoche, noches, total: precioNoche * noches, sena };
}









export function estadoDesdePagoMP(status) {
    switch (status) {
        case 'approved':
            return ESTADOS.PAGADA;
        case 'pending':
        case 'in_process':
        case 'authorized':
            return ESTADOS.PENDIENTE;
        case 'rejected':
        case 'cancelled':
        case 'expired':
            return ESTADOS.EXPIRADA;
        case 'refunded':
        case 'charged_back':
            return ESTADOS.CANCELADA;
        default:
            return null;
    }
}


export function bloqueoPendiente(ahoraISO) {
    return new Date(
        Date.parse(ahoraISO) + MINUTOS_BLOQUEO_PENDIENTE * 60_000,
    ).toISOString();
}


export function bloqueoPagoPendiente(ahoraISO) {
    return new Date(
        Date.parse(ahoraISO) + HORAS_BLOQUEO_PAGO_PENDIENTE * 3_600_000,
    ).toISOString();
}


export function bloqueoVigente(reserva, ahoraISO) {
    if (reserva.estado === ESTADOS.PAGADA) return true;
    if (reserva.estado === ESTADOS.PENDIENTE) {
        return typeof reserva.bloqueado_hasta === 'string'
            && reserva.bloqueado_hasta > ahoraISO;
    }
    return false;
}














export function manifestFirma({ dataId, requestId = '', ts }) {
    return `id:${dataId};request-id:${requestId};ts:${ts};`;
}


export function parsearFirma(header) {
    if (typeof header !== 'string') return null;
    const ts = /(?:^|,)\s*ts=(\d+)/.exec(header);
    const v1 = /(?:^|,)\s*v1=([0-9a-f]+)/i.exec(header);
    if (!ts || !v1) return null;
    return { ts: ts[1], v1: v1[1].toLowerCase() };
}


function igualesHex(a, b) {
    if (a.length !== b.length) return false;
    let dif = 0;
    for (let i = 0; i < a.length; i += 1) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return dif === 0;
}





export async function verificarFirmaMP({
    secreto,
    header,
    dataId,
    requestId,
    ahoraSeg = Math.floor(Date.now() / 1000),
    toleranciaSeg = 300,
}) {
    if (!secreto || !header) return false;
    const firma = parsearFirma(header);
    if (!firma) return false;

    const ts = Number(firma.ts);
    if (!Number.isFinite(ts) || Math.abs(ahoraSeg - ts) > toleranciaSeg) return false;

    const clave = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secreto),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    );
    const manifiesto = manifestFirma({ dataId, requestId, ts: firma.ts });
    const bytes = await crypto.subtle.sign(
        'HMAC',
        clave,
        new TextEncoder().encode(manifiesto),
    );
    const esperado = [...new Uint8Array(bytes)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    return igualesHex(esperado, firma.v1);
}






export function nuevoId() {
    return crypto.randomUUID();
}


export { nochesEntre };
