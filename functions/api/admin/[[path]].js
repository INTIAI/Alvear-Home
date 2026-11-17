import { chequearRateLimit } from '../../../lib/lead-core.js';
import { json, MSG_INVALIDA, MSG_LIMITE, MSG_FALLA, ipDe } from '../../../lib/api-http.js';
import * as store from '../../../lib/reservas-store.js';
import { ESTADOS } from '../../../lib/reservas-core.js';

const LIMITE_IP = 30;
const VENTANA_IP_SEG = 600;

const ESTADOS_VALIDOS = Object.values(ESTADOS);


// Comparación en tiempo constante: no corta ante la primera diferencia,
// así no se infiere el token correcto midiendo el tiempo de respuesta.
const cifrador = new TextEncoder();

function igualdadSegura(a, b) {
    const va = cifrador.encode(String(a ?? ''));
    const vb = cifrador.encode(String(b ?? ''));
    let dif = va.length ^ vb.length;
    const n = Math.max(va.length, vb.length);
    for (let i = 0; i < n; i += 1) {
        dif |= (va[i] || 0) ^ (vb[i] || 0);
    }
    return dif === 0;
}


// Falla cerrado: si no hay lista cargada, nadie entra por sesión automática.
function correoAutorizado(env, correo) {
    if (!correo) return false;
    const lista = (typeof env.ADMIN_EMAILS === 'string' && env.ADMIN_EMAILS.trim())
        ? env.ADMIN_EMAILS.split(',').map((c) => c.trim().toLowerCase()).filter(Boolean)
        : [];
    return lista.length > 0 && lista.includes(correo.toLowerCase());
}


function quien(env, request) {
    // Cloudflare Access inyecta este header cuando la ruta está protegida.
    const acceso = (request.headers.get('cf-access-authenticated-user-email') || '').trim();
    if (acceso && correoAutorizado(env, acceso)) return acceso;
    // Fallback simple: Bearer token (también falla cerrado si no está configurado).
    const auth = (request.headers.get('authorization') || '').trim();
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const esperado = (typeof env.ADMIN_TOKEN === 'string') ? env.ADMIN_TOKEN.trim() : '';
    if (token && esperado && igualdadSegura(token, esperado)) return 'token';
    return null;
}


function leerCuerpo(request) {
    return request.json().catch(() => null);
}


export async function onRequest(context) {
    try {
        const { request, env } = context;

        const ip = ipDe(request);
        const rl = await chequearRateLimit(env.RATE_KV, `admin:${ip}`, LIMITE_IP, VENTANA_IP_SEG);
        if (!rl.permitido) {
            return json(429, { ok: false, error: MSG_LIMITE }, {
                'Retry-After': String(VENTANA_IP_SEG),
            });
        }

        const quienHace = quien(env, request);
        if (!quienHace) {
            return json(403, { ok: false, error: MSG_INVALIDA });
        }

        if (!env.D1) {
            return json(503, { ok: false, error: MSG_FALLA });
        }
        await store.initEsquema(env.D1);

        const pathname = new URL(request.url).pathname;
        const partes = pathname.split('/').filter(Boolean);
        // partes: ['api', 'admin', ...resto]
        const resto = partes.slice(2);
        const seccion = resto[0];
        const id = resto[1];
        const accion = resto[2];

        const ahoraISO = new Date().toISOString();

        // ------------------------------------------------------------
        // Reservas
        // ------------------------------------------------------------
        if (seccion === 'reservas') {
            if (request.method === 'GET' && !id) {
                const params = new URL(request.url).searchParams;
                const lista = await store.listarReservas(env.D1, {
                    desde: params.get('desde') || undefined,
                    hasta: params.get('hasta') || undefined,
                    estado: params.get('estado') || undefined,
                });
                return json(200, { ok: true, reservas: lista });
            }
            if (request.method === 'GET' && id) {
                const fila = await store.obtenerPorId(env.D1, id);
                if (!fila) return json(404, { ok: false, error: 'Reserva no encontrada.' });
                return json(200, { ok: true, reserva: fila });
            }
            if (request.method === 'POST' && id && accion === 'estado') {
                const cuerpo = await leerCuerpo(request);
                if (!cuerpo || !ESTADOS_VALIDOS.includes(cuerpo.estado)) {
                    return json(422, { ok: false, error: 'Estado inválido.' });
                }
                const aplico = await store.actualizarEstadoReserva(env.D1, {
                    id, estado: cuerpo.estado, ahoraISO,
                });
                if (!aplico) return json(404, { ok: false, error: 'Reserva no encontrada.' });
                return json(200, { ok: true });
            }
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET, POST' });
        }

        // ------------------------------------------------------------
        // Tarifas
        // ------------------------------------------------------------
        if (seccion === 'tarifas') {
            if (request.method === 'GET' && !id) {
                const lista = await store.listarTarifas(env.D1);
                return json(200, { ok: true, tarifas: lista });
            }
            if (request.method === 'POST' && !id) {
                const cuerpo = await leerCuerpo(request);
                if (!cuerpo || !cuerpo.fecha_desde || !cuerpo.fecha_hasta
                    || typeof cuerpo.precio_noche !== 'number') {
                    return json(422, { ok: false, error: 'Datos de tarifa incompletos.' });
                }
                const tarifa = {
                    id: cuerpo.id || `t-${Date.now()}`,
                    fecha_desde: cuerpo.fecha_desde,
                    fecha_hasta: cuerpo.fecha_hasta,
                    precio_noche: cuerpo.precio_noche,
                    noches_minimas: Number(cuerpo.noches_minimas) || 1,
                    pct_sena: Number(cuerpo.pct_sena) || 30,
                    prioridad: Number(cuerpo.prioridad) || 0,
                    activa: cuerpo.activa !== undefined ? Number(cuerpo.activa) : 1,
                    creado_en: ahoraISO,
                };
                try {
                    await store.crearTarifa(env.D1, tarifa);
                } catch (e) {
                    const msg = String((e && e.message) || e);
                    if (/UNIQUE/i.test(msg)) {
                        return json(409, { ok: false, error: 'Ya existe una tarifa con ese id.' });
                    }
                    throw e;
                }
                return json(200, { ok: true, tarifa });
            }
            if (id && request.method === 'PUT') {
                const cuerpo = await leerCuerpo(request);
                const cambios = {};
                if (cuerpo.precio_noche !== undefined) cambios.precio_noche = cuerpo.precio_noche;
                if (cuerpo.noches_minimas !== undefined) cambios.noches_minimas = cuerpo.noches_minimas;
                if (cuerpo.pct_sena !== undefined) cambios.pct_sena = cuerpo.pct_sena;
                if (cuerpo.activa !== undefined) cambios.activa = cuerpo.activa;
                if (cuerpo.fecha_desde !== undefined) cambios.fecha_desde = cuerpo.fecha_desde;
                if (cuerpo.fecha_hasta !== undefined) cambios.fecha_hasta = cuerpo.fecha_hasta;
                const cambios_ = await store.actualizarTarifa(env.D1, { id, cambios, ahoraISO });
                if (!cambios_) return json(404, { ok: false, error: 'Tarifa no encontrada.' });
                return json(200, { ok: true });
            }
            if (id && request.method === 'DELETE') {
                const cambios_ = await store.eliminarTarifa(env.D1, id);
                if (!cambios_) return json(404, { ok: false, error: 'Tarifa no encontrada.' });
                return json(200, { ok: true });
            }
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET, POST, PUT, DELETE' });
        }

        // ------------------------------------------------------------
        // Bloqueos de fechas
        // ------------------------------------------------------------
        if (seccion === 'bloqueos') {
            if (request.method === 'GET' && !id) {
                const lista = await store.listarBloqueos(env.D1);
                return json(200, { ok: true, bloqueos: lista });
            }
            if (request.method === 'POST' && !id) {
                const cuerpo = await leerCuerpo(request);
                if (!cuerpo || !cuerpo.fecha_desde || !cuerpo.fecha_hasta) {
                    return json(422, { ok: false, error: 'Fechas de bloqueo incompletas.' });
                }
                const bloqueo = {
                    id: cuerpo.id || `b-${Date.now()}`,
                    fecha_desde: cuerpo.fecha_desde,
                    fecha_hasta: cuerpo.fecha_hasta,
                    motivo: cuerpo.motivo || '',
                    creado_en: ahoraISO,
                };
                try {
                    await store.crearBloqueo(env.D1, bloqueo);
                } catch (e) {
                    const msg = String((e && e.message) || e);
                    if (/UNIQUE/i.test(msg)) {
                        return json(409, { ok: false, error: 'Ya existe un bloqueo con ese id.' });
                    }
                    throw e;
                }
                return json(200, { ok: true, bloqueo });
            }
            if (id && request.method === 'DELETE') {
                const cambios_ = await store.eliminarBloqueo(env.D1, id);
                if (!cambios_) return json(404, { ok: false, error: 'Bloqueo no encontrado.' });
                return json(200, { ok: true });
            }
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET, POST, DELETE' });
        }

        return json(404, { ok: false, error: MSG_INVALIDA });
    } catch (e) {
        console.error('admin: error interno', e && e.message);
        return json(500, { ok: false, error: MSG_FALLA });
    }
}
