



















import { MAX_BODY_BYTES, chequearRateLimit, claveRateLimit } from '../../lib/lead-core.js';
import {
    json, MSG_INVALIDA, MSG_LIMITE, MSG_FALLA, MSG_PROXIMAMENTE, MSG_ESPERA, modoEspera, ipDe,
    validarPedidoPublico,
} from '../../lib/api-http.js';
import {
    validarReserva, ESTADOS, cotizarEstadia, bloqueoPendiente, nuevoId,
} from '../../lib/reservas-core.js';
import * as store from '../../lib/reservas-store.js';
import { crearPreferencia } from '../../lib/mp-adapter.js';
import { logEvento } from '../../lib/observabilidad.js';

const LIMITE_IP = 5;
const VENTANA_IP_SEG = 600;


function corta(iso) {
    const [, m, d] = iso.split('-');
    return `${d}/${m}`;
}

export async function onRequest(context) {
    try {
        const { request, env } = context;

        if (request.method !== 'POST') {
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'POST' });
        }


        const rechazo = validarPedidoPublico(request, MAX_BODY_BYTES);
        if (rechazo) return rechazo;

        const ip = ipDe(request);
        const ipClave = await claveRateLimit(env.RATE_SALT, ip);
        const rl = await chequearRateLimit(env.RATE_KV, `reserva:${ipClave}`, LIMITE_IP, VENTANA_IP_SEG);
        if (!rl.permitido) {
            return json(429, { ok: false, error: MSG_LIMITE }, {
                'Retry-After': String(VENTANA_IP_SEG),
            });
        }


        const texto = await request.text();
        if (texto.length > MAX_BODY_BYTES) {
            return json(413, { ok: false, error: MSG_INVALIDA });
        }
        let payload;
        try {
            payload = JSON.parse(texto);
        } catch {
            return json(400, { ok: false, error: MSG_INVALIDA });
        }


        const resultado = validarReserva(payload);
        if (resultado.honeypot) {
            console.warn('reserve: honeypot disparado (bot detectado).');
            return json(200, { ok: true });
        }
        if (!resultado.ok) {
            return json(422, {
                ok: false,
                codigo: resultado.codigo,
                fallback: resultado.derivar,
                errores: resultado.errores,
            });
        }
        const v = resultado.valor;


        const telefono = typeof v.telefono === 'string' ? v.telefono.trim() : '';
        if (telefono && !/^\+?\d[\d\s\-()]{6,20}$/.test(telefono)) {
            return json(422, {
                ok: false,
                errores: ['El teléfono no tiene un formato válido.'],
            });
        }

        if (modoEspera(env)) {
            return json(503, {
                ok: false, codigo: 'pausa', error: MSG_ESPERA, fallback: 'lead',
            });
        }

        if (!env.D1) {
            return json(503, {
                ok: false, codigo: 'sin_base', error: MSG_PROXIMAMENTE, fallback: 'lead',
            });
        }
        await store.initEsquema(env.D1);
        const ahoraISO = new Date().toISOString();


        const previa = await store.obtenerPorIdempotencia(env.D1, v.idempotency_key);
        if (previa) {
            if (previa.estado === ESTADOS.PAGADA) {
                return json(200, { ok: true });
            }
            if (previa.estado === ESTADOS.PENDIENTE
                && previa.mp_init_point && previa.bloqueado_hasta > ahoraISO) {
                return json(200, { ok: true, init_point: previa.mp_init_point });
            }

            await store.expirarReserva(env.D1, { id: previa.id, ahoraISO });
        }


        const tarifasRango = await store.obtenerTarifasSolapadas(env.D1, {
            checkin: v.checkin, checkout: v.checkout,
        });
        const cotizacion = cotizarEstadia(tarifasRango, v.checkin, v.checkout);
        if (!cotizacion) {
            return json(503, {
                ok: false, codigo: 'sin_tarifa', error: MSG_PROXIMAMENTE, fallback: 'lead',
            });
        }
        if (cotizacion.nochesMinimas > v.noches) {
            return json(422, {
                ok: false,
                errores: [`La estadía mínima para esas fechas es de ${cotizacion.nochesMinimas} noches.`],
            });
        }
        // precio_noche guarda el promedio por noche cuando la estadía cruza
        // temporadas; el importe real por temporada quedó en el desglose de
        // la cotización y el total es exacto.
        const importe = {
            precioNoche: Math.round(cotizacion.total / cotizacion.noches),
            total: cotizacion.total,
        };
        const sena = cotizacion.sena;


        const { disponible } = await store.verificarDisponibilidad(env.D1, {
            checkin: v.checkin, checkout: v.checkout, ahoraISO,
        });
        if (!disponible) {
            return json(422, {
                ok: false, errores: ['Esas fechas no están disponibles. Elegí otras.'],
            });
        }


        if (!env.MP_ACCESS_TOKEN) {
            return json(503, {
                ok: false, codigo: 'sin_pago', error: MSG_PROXIMAMENTE, fallback: 'lead',
            });
        }
        const baseUrl = (typeof env.PUBLIC_BASE_URL === 'string' && env.PUBLIC_BASE_URL)
            ? env.PUBLIC_BASE_URL.replace(/\/+$/, '')
            : new URL(request.url).origin;


        const id = nuevoId();
        const reserva = {
            id,
            idempotency_key: v.idempotency_key || '',
            estado: ESTADOS.PENDIENTE,
            bloqueado_hasta: bloqueoPendiente(ahoraISO),
            checkin: v.checkin,
            checkout: v.checkout,
            noches: v.noches,
            personas: v.personas,
            nombre: v.nombre,
            correo: v.correo,
            telefono,
            precio_noche: importe.precioNoche,
            importe_total: importe.total,
            sena,
            moneda: 'ARS',
            utm_source: (v.utm && v.utm.source) || '',
            utm_medium: (v.utm && v.utm.medium) || '',
            utm_campaign: (v.utm && v.utm.campaign) || '',
            creado_en: ahoraISO,
            actualizado_en: ahoraISO,
        };
        const { creada, reserva: existente, conflicto } = await store.crearReserva(env.D1, reserva);
        if (!creada) {



            if (existente && existente.mp_init_point) {
                return json(200, { ok: true, init_point: existente.mp_init_point });
            }
            if (conflicto) {
                logEvento('warn', 'reserva_conflicto', { reserva_id: id });
                return json(422, {
                    ok: false, errores: ['Esas fechas no están disponibles. Elegí otras.'],
                });
            }
            return json(502, { ok: false, error: MSG_FALLA });
        }
        logEvento('info', 'reserva_creada', {
            reserva_id: id, noches: v.noches, personas: v.personas,
        });


        const descripcion = `Alvear Home Colón — estadía del ${corta(v.checkin)} al ${corta(v.checkout)} (seña)`;
        const pref = await crearPreferencia({
            accessToken: env.MP_ACCESS_TOKEN,
            baseUrl,
            reserva,
            sena,
            descripcion,
            modoPrueba: env.MP_MODO_PRUEBA === '1' || env.MP_MODO_PRUEBA === 'true',
        });
        if (!pref.ok) {
            await store.expirarReserva(env.D1, { id, ahoraISO });
            logEvento('warn', 'preferencia_fallida', { reserva_id: id, motivo: pref.motivo });
            if (pref.motivo === 'sin_token' || pref.motivo === 'sin_base') {
                return json(503, {
                    ok: false, codigo: 'sin_pago', error: MSG_PROXIMAMENTE, fallback: 'lead',
                });
            }
            return json(502, { ok: false, error: MSG_FALLA });
        }

        await store.guardarPreferencia(env.D1, {
            id,
            preferenceId: pref.preferenceId,
            initPoint: pref.initPoint,
            ahoraISO,
        });
        return json(200, { ok: true, init_point: pref.initPoint });
    } catch (e) {
        console.error('reserve: error interno', e && e.message);
        return json(500, { ok: false, error: MSG_FALLA });
    }
}
