























import { MAX_BODY_BYTES, chequearRateLimit, claveRateLimit } from '../../lib/lead-core.js';
import {
    json, MSG_INVALIDA, MSG_FALLA, ipDe,
} from '../../lib/api-http.js';
import {
    ESTADOS, estadoDesdePagoMP, bloqueoPagoPendiente, verificarFirmaMP,
} from '../../lib/reservas-core.js';
import * as store from '../../lib/reservas-store.js';
import { obtenerPago } from '../../lib/mp-adapter.js';
import { reenviarAMake } from '../../lib/make-adapter.js';
import { logEvento } from '../../lib/observabilidad.js';

const LIMITE_IP = 120;
const VENTANA_IP_SEG = 600;


function fechaLarga(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const [a, m, d] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat('es-AR', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    }).format(new Date(Date.UTC(a, m - 1, d)));
}

function pesos(monto) {
    const n = Number(monto);
    if (!Number.isFinite(n)) return String(monto);
    return new Intl.NumberFormat('es-AR', {
        style: 'currency', currency: 'ARS', maximumFractionDigits: 0,
    }).format(n);
}


function extraerPago(searchParams, body) {
    const deQuery = searchParams.get('data.id') || searchParams.get('id');
    if (deQuery) return { tipo: searchParams.get('type') || searchParams.get('topic'), id: deQuery };
    if (body && typeof body === 'object') {
        const id = body.data && body.data.id != null ? String(body.data.id) : null;
        return { tipo: body.type || body.topic || null, id };
    }
    return { tipo: null, id: null };
}

export async function onRequest(context) {
    try {
        const { request, env } = context;

        if (request.method !== 'GET' && request.method !== 'POST') {
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET, POST' });
        }


        const ip = ipDe(request);
        const ipClave = await claveRateLimit(env.RATE_SALT, ip);
        const rl = await chequearRateLimit(env.RATE_KV, `mp:${ipClave}`, LIMITE_IP, VENTANA_IP_SEG);
        if (!rl.permitido) {
            return json(429, { ok: false, error: MSG_INVALIDA }, {
                'Retry-After': String(VENTANA_IP_SEG),
            });
        }


        const url = new URL(request.url);
        let body = null;
        if (request.method === 'POST') {
            const texto = await request.text();
            if (texto.length > MAX_BODY_BYTES) {
                return json(413, { ok: false, error: MSG_INVALIDA });
            }
            if (texto) {
                try { body = JSON.parse(texto); } catch { body = null; }
            }
        }


        const { id: paymentId, tipo } = extraerPago(url.searchParams, body);
        if (!env.MP_WEBHOOK_SECRET) {
            console.error('mp-webhook: MP_WEBHOOK_SECRET ausente; notificación rechazada (fail-closed).');
            return json(503, { ok: false, error: MSG_FALLA });
        }
        const firmado = await verificarFirmaMP({
            secreto: env.MP_WEBHOOK_SECRET,
            header: request.headers.get('x-signature'),
            dataId: paymentId || '',
            requestId: request.headers.get('x-request-id') || '',
        });
        if (!firmado) {
            console.warn('mp-webhook: firma inválida rechazada.');
            return json(403, { ok: false, error: MSG_INVALIDA });
        }


        const esPago = !tipo || String(tipo).toLowerCase() === 'payment';
        if (!paymentId || !esPago) {
            return json(200, { ok: true });
        }


        if (!env.MP_ACCESS_TOKEN || !env.D1) {
            console.warn('mp-webhook: sin configuración de pagos; notificación ignorada.');
            return json(200, { ok: true });
        }
        await store.initEsquema(env.D1);


        const consultado = await obtenerPago({
            accessToken: env.MP_ACCESS_TOKEN,
            paymentId,
        });
        if (!consultado.ok) {
            if (consultado.motivo === 'api' && consultado.status === 404) {
                return json(200, { ok: true });
            }
            if (consultado.motivo === 'api' && [401, 403, 429].includes(consultado.status)) {
                // Credenciales/limite: es un problema nuestro, no del pago.
                // 5xx para que Mercado Pago reintente la notificación.
                logEvento('error', 'mp_credencial_rechazada', { status: consultado.status });
                return json(503, { ok: false, error: MSG_FALLA });
            }
            if (consultado.motivo === 'api' && consultado.status < 500) {
                logEvento('warn', 'mp_consulta_rechazada', { status: consultado.status });
                return json(200, { ok: true });
            }
            return json(503, { ok: false, error: MSG_FALLA });
        }

        const { pago } = consultado;
        const ahoraISO = new Date().toISOString();


        let reserva = pago.external_reference
            ? await store.obtenerPorId(env.D1, pago.external_reference)
            : null;
        if (!reserva && pago.preference_id) {
            reserva = await store.obtenerPorPreferencia(env.D1, pago.preference_id);
        }
        if (!reserva) {
            console.warn('mp-webhook: pago sin reserva asociada (ignorado).');
            return json(200, { ok: true });
        }

        const nuevo = estadoDesdePagoMP(pago.status);
        if (!nuevo) {
            return json(200, { ok: true });
        }


        if (nuevo === ESTADOS.PAGADA) {
            const monedaOk = !pago.currency_id || pago.currency_id === 'ARS';
            const montoOk = pago.transaction_amount >= reserva.sena;
            if (!monedaOk || !montoOk) {
                logEvento('error', 'mp_monto_invalido', {
                    reserva_id: reserva.id, pago_id: String(paymentId),
                    moneda: pago.currency_id, monto: pago.transaction_amount, sena: reserva.sena,
                });
                await store.extenderBloqueo(env.D1, {
                    id: reserva.id,
                    hastaISO: bloqueoPagoPendiente(ahoraISO),
                    ahoraISO,
                });
                return json(200, { ok: true });
            }

            const aplico = await store.transicionAPagada(env.D1, {
                id: reserva.id,
                checkin: reserva.checkin,
                checkout: reserva.checkout,
                ahoraISO,
                paymentId: String(paymentId),
            });

            if (!aplico) {
                // Puede ser un reintento de MP (ya estaba pagada) o un
                // conflicto real de fechas. Distinguimos por estado actual.
                const actual = await store.obtenerPorId(env.D1, reserva.id);
                if (actual && actual.estado === ESTADOS.PAGADA) {
                    return json(200, { ok: true });
                }
                logEvento('error', 'mp_conflicto_reserva', {
                    reserva_id: reserva.id, pago_id: String(paymentId),
                });
                await store.extenderBloqueo(env.D1, {
                    id: reserva.id,
                    hastaISO: bloqueoPagoPendiente(ahoraISO),
                    ahoraISO,
                });
                return json(200, { ok: true });
            }

            logEvento('info', 'reserva_pagada', {
                reserva_id: reserva.id, pago_id: String(paymentId),
            });
            if (env.MAKE_RESERVA_URL) {
                const envio = await reenviarAMake({
                    url: env.MAKE_RESERVA_URL,
                    token: env.MAKE_RESERVA_TOKEN,
                    payload: {
                        evento: 'reserva_confirmada',
                        reserva: {
                            id: reserva.id,
                            nombre: reserva.nombre,
                            correo: reserva.correo,
                            telefono: reserva.telefono || '',
                            checkin: reserva.checkin,
                            checkout: reserva.checkout,
                            noches: reserva.noches,
                            personas: reserva.personas,
                            sena: reserva.sena,
                            saldo: reserva.importe_total - reserva.sena,
                            importe_total: reserva.importe_total,
                            moneda: reserva.moneda,
                            checkin_fmt: fechaLarga(reserva.checkin),
                            checkout_fmt: fechaLarga(reserva.checkout),
                            sena_fmt: pesos(reserva.sena),
                            saldo_fmt: pesos(reserva.importe_total - reserva.sena),
                            importe_total_fmt: pesos(reserva.importe_total),
                        },
                    },
                });
                if (!envio.ok) {
                    // La reserva ya quedó pagada en D1/panel: si Make no
                    // acepta el aviso, queda rastro en los logs del Worker
                    // para reenviar/revisar (ver OPERACION § contingencia).
                    logEvento('error', 'make_reserva_fallida', {
                        reserva_id: reserva.id, status: envio.status,
                    });
                }
            } else {
                logEvento('warn', 'make_reserva_ausente', { reserva_id: reserva.id });
            }
            return json(200, { ok: true });
        }


        if (nuevo === ESTADOS.PENDIENTE) {
            const ocupadas = await store.buscarOcupadas(env.D1, {
                checkin: reserva.checkin,
                checkout: reserva.checkout,
                ahoraISO,
                exceptoId: reserva.id,
            });
            if (ocupadas.length > 0) {
                logEvento('warn', 'mp_pendiente_conflicto', {
                    reserva_id: reserva.id, pago_id: String(paymentId),
                });
                return json(200, { ok: true });
            }
            await store.transicionEstado(env.D1, {
                id: reserva.id,
                desde: [ESTADOS.PENDIENTE, ESTADOS.EXPIRADA],
                a: ESTADOS.PENDIENTE,
                ahoraISO,
                bloqueadoHasta: bloqueoPagoPendiente(ahoraISO),
                paymentId: String(paymentId),
            });
            return json(200, { ok: true });
        }


        if (nuevo === ESTADOS.EXPIRADA) {
            await store.transicionEstado(env.D1, {
                id: reserva.id,
                desde: [ESTADOS.PENDIENTE],
                a: ESTADOS.EXPIRADA,
                ahoraISO,
                paymentId: String(paymentId),
            });
            return json(200, { ok: true });
        }


        if (nuevo === ESTADOS.CANCELADA) {
            await store.transicionEstado(env.D1, {
                id: reserva.id,
                desde: [ESTADOS.PAGADA, ESTADOS.PENDIENTE, ESTADOS.EXPIRADA],
                a: ESTADOS.CANCELADA,
                ahoraISO,
                paymentId: String(paymentId),
            });
            return json(200, { ok: true });
        }

        return json(200, { ok: true });
    } catch (e) {

        console.error('mp-webhook: error interno', e && e.message);
        return json(500, { ok: false, error: MSG_FALLA });
    }
}
