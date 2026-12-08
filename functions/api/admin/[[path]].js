import { chequearRateLimit, claveRateLimit } from '../../../lib/lead-core.js';
import { json, MSG_INVALIDA, MSG_LIMITE, MSG_FALLA, ipDe } from '../../../lib/api-http.js';
import * as store from '../../../lib/reservas-store.js';
import { ESTADOS } from '../../../lib/reservas-core.js';
import {
    verificarClave,
    firmarSesion,
    verificarSesion,
    leerCookies,
    armarCookieSesion,
    armarCookieBorrado,
} from '../../../lib/admin-auth.js';
import { logEvento } from '../../../lib/observabilidad.js';

const LIMITE_MUTACION = 30;
const LIMITE_LECTURA = 120;
const VENTANA_IP_SEG = 600;
const MAX_SESION = 43200;

const ESTADOS_VALIDOS = Object.values(ESTADOS);

// La sesión se firma SOLO con SESSION_SECRET. Sin ese secreto no se
// emiten cookies (falla cerrado); nunca se reutiliza la clave del panel.
function secretoSesion(env) {
    if (typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.trim()) {
        return env.SESSION_SECRET.trim();
    }
    return '';
}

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

function bearerValido(env, request) {
    const auth = (request.headers.get('authorization') || '').trim();
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const esperado = (typeof env.ADMIN_TOKEN === 'string') ? env.ADMIN_TOKEN.trim() : '';
    return !!(token && esperado && igualdadSegura(token, esperado));
}

function quien(env, request) {
    // No se confía en headers tipo `cf-access-authenticated-user-email`:
    // Cloudflare Access ya no está delante del panel y cualquiera puede
    // enviar ese header. La única vía es Bearer ADMIN_TOKEN o la cookie
    // de sesión firmada con SESSION_SECRET.
    const auth = (request.headers.get('authorization') || '').trim();
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const esperado = (typeof env.ADMIN_TOKEN === 'string') ? env.ADMIN_TOKEN.trim() : '';
    if (token && esperado && igualdadSegura(token, esperado)) return 'token';
    const cookies = leerCookies(request);
    const sesion = cookies['alvear_admin'];
    const secreto = secretoSesion(env);
    if (sesion && secreto) {
        return verificarSesion(sesion, secreto).then((carga) => (carga ? 'sesion' : null));
    }
    return null;
}

function leerCuerpo(request) {
    return request.json().catch(() => null);
}

function rangoMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    const desde = `${a}-${String(m).padStart(2, '0')}-01`;
    const hasta = m === 12
        ? `${a + 1}-01-01`
        : `${a}-${String(m + 1).padStart(2, '0')}-01`;
    return { desde, hasta };
}

function esFechaISO(valor) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
    const [y, m, d] = valor.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function enteroEnRango(valor, min, max) {
    return Number.isInteger(valor) && valor >= min && valor <= max;
}

// Devuelve un mensaje de error o null. `parcial` permite editar campos
// sueltos, pero si se toca una fecha se exige el rango completo para
// no guardar combinaciones inválidas.
function validarTarifa(cuerpo, { parcial = false } = {}) {
    if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) {
        return 'Datos de tarifa inválidos.';
    }
    const tieneDesde = cuerpo.fecha_desde !== undefined;
    const tieneHasta = cuerpo.fecha_hasta !== undefined;
    if ((!parcial && (!tieneDesde || !tieneHasta)) || (tieneDesde !== tieneHasta)) {
        return 'Indicá la fecha de inicio y la de fin.';
    }
    if (tieneDesde && !esFechaISO(cuerpo.fecha_desde)) return 'La fecha de inicio no es válida.';
    if (tieneHasta && !esFechaISO(cuerpo.fecha_hasta)) return 'La fecha de fin no es válida.';
    if (tieneDesde && tieneHasta && cuerpo.fecha_desde >= cuerpo.fecha_hasta) {
        return 'La fecha de fin debe ser posterior a la de inicio.';
    }
    if (!parcial || cuerpo.precio_noche !== undefined) {
        if (!enteroEnRango(cuerpo.precio_noche, 1, 100_000_000)) {
            return 'El precio por noche debe ser un entero positivo.';
        }
    }
    if (!parcial || cuerpo.noches_minimas !== undefined) {
        if (!enteroEnRango(Number(cuerpo.noches_minimas ?? 1), 1, 60)) {
            return 'Las noches mínimas deben ser un entero entre 1 y 60.';
        }
    }
    if (!parcial || cuerpo.pct_sena !== undefined) {
        if (!enteroEnRango(Number(cuerpo.pct_sena ?? 30), 1, 100)) {
            return 'El porcentaje de seña debe estar entre 1 y 100.';
        }
    }
    if (!parcial || cuerpo.prioridad !== undefined) {
        if (!enteroEnRango(Number(cuerpo.prioridad ?? 0), 0, 10)) {
            return 'La prioridad debe ser un entero entre 0 y 10.';
        }
    }
    if (cuerpo.activa !== undefined && ![0, 1].includes(Number(cuerpo.activa))) {
        return 'El campo activa debe ser 0 o 1.';
    }
    return null;
}

function validarRangoFechas(cuerpo) {
    if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) {
        return 'Datos inválidos.';
    }
    if (!esFechaISO(cuerpo.fecha_desde) || !esFechaISO(cuerpo.fecha_hasta)) {
        return 'Las fechas no son válidas.';
    }
    if (cuerpo.fecha_desde >= cuerpo.fecha_hasta) {
        return 'La fecha de fin debe ser posterior a la de inicio.';
    }
    return null;
}

export async function onRequest(context) {
    try {
        const { request, env } = context;
        const ip = ipDe(request);
        const url = new URL(request.url);
        const pathname = url.pathname;
        const partes = pathname.split('/').filter(Boolean);
        const seccion = partes[2];
        const id = partes[3];
        const accion = partes[4];

        const ipClave = await claveRateLimit(env.RATE_SALT, ip);
        if (seccion === 'login' && request.method === 'POST') {
            let permitido;
            if (env.D1) {
                // Contador atómico en D1: KV puede perder incrementos
                // concurrentes y el brute force se evade.
                await store.initEsquema(env.D1, true);
                const rl = await store.consumirRateLimit(env.D1, {
                    clave: `login:${ipClave}`,
                    limite: 5,
                    ventanaSeg: 900,
                });
                permitido = rl.permitido;
            } else {
                const rl = await chequearRateLimit(env.RATE_KV, `admin-login:${ipClave}`, 5, 900);
                permitido = rl.permitido;
            }
            if (!permitido) {
                logEvento('warn', 'admin_login_limite', { ip_hash: ipClave });
                return json(429, { ok: false, error: MSG_LIMITE }, { 'Retry-After': '900' });
            }
        } else {
            const limite = request.method === 'GET' ? LIMITE_LECTURA : LIMITE_MUTACION;
            const rl = await chequearRateLimit(env.RATE_KV, `admin:${ipClave}`, limite, VENTANA_IP_SEG);
            if (!rl.permitido) {
                return json(429, { ok: false, error: MSG_LIMITE }, {
                    'Retry-After': String(VENTANA_IP_SEG),
                });
            }
        }

        if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method)) {
            const origin = request.headers.get('origin');
            if (origin && origin !== url.origin) {
                return json(403, { ok: false, error: MSG_INVALIDA });
            }
            if (!origin && !bearerValido(env, request)) {
                // Sin Origin solo se acepta server-to-server con el token
                // real: un Bearer inventado no alcanza para saltear CSRF.
                return json(403, { ok: false, error: MSG_INVALIDA });
            }
        }

        if (seccion === 'login' && request.method === 'POST') {
            const cuerpo = await leerCuerpo(request);
            const clave = (cuerpo && typeof cuerpo.clave === 'string') ? cuerpo.clave : '';
            let ok = false;
            if (typeof env.ADMIN_PASSWORD_HASH === 'string' && env.ADMIN_PASSWORD_HASH.trim()) {
                ok = await verificarClave(clave, env.ADMIN_PASSWORD_HASH.trim());
            } else if (typeof env.ADMIN_TOKEN === 'string' && env.ADMIN_TOKEN.trim()) {
                ok = igualdadSegura(clave, env.ADMIN_TOKEN.trim());
            }
            if (!ok) {
                logEvento('warn', 'admin_login_fallido', { ip_hash: ipClave });
                return json(401, { ok: false, error: 'Clave incorrecta.' });
            }
            const secreto = secretoSesion(env);
            if (!secreto) {
                return json(503, { ok: false, error: MSG_FALLA });
            }
            const ahora = Math.floor(Date.now() / 1000);
            const token = await firmarSesion(
                { sub: 'admin', iat: ahora, exp: ahora + MAX_SESION },
                secreto,
            );
            return json(200, { ok: true }, {
                'Set-Cookie': armarCookieSesion(token, MAX_SESION, {
                    secure: url.protocol === 'https:',
                }),
            });
        }

        if (seccion === 'logout' && request.method === 'POST') {
            return json(200, { ok: true }, {
                'Set-Cookie': armarCookieBorrado({ secure: url.protocol === 'https:' }),
            });
        }

        const quienHace = await quien(env, request);
        if (!quienHace) {
            return json(403, { ok: false, error: MSG_INVALIDA });
        }

        if (!env.D1) {
            return json(503, { ok: false, error: MSG_FALLA });
        }
        await store.initEsquema(env.D1);

        const ahoraISO = new Date().toISOString();

        if (seccion === 'reservas') {
            if (request.method === 'GET' && !id) {
                const params = url.searchParams;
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
                logEvento('info', 'admin_reserva_estado', { reserva_id: id, estado: cuerpo.estado });
                return json(200, { ok: true });
            }
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET, POST' });
        }

        if (seccion === 'tarifas') {
            if (request.method === 'GET' && !id) {
                const lista = await store.listarTarifas(env.D1);
                return json(200, { ok: true, tarifas: lista });
            }
            if (request.method === 'POST' && !id) {
                const cuerpo = await leerCuerpo(request);
                const error = validarTarifa(cuerpo);
                if (error) return json(422, { ok: false, error });
                const tarifa = {
                    id: cuerpo.id || `t-${Date.now()}`,
                    fecha_desde: cuerpo.fecha_desde,
                    fecha_hasta: cuerpo.fecha_hasta,
                    precio_noche: cuerpo.precio_noche,
                    noches_minimas: Number(cuerpo.noches_minimas ?? 1),
                    pct_sena: Number(cuerpo.pct_sena ?? 30),
                    prioridad: Number(cuerpo.prioridad ?? 0),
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
                logEvento('info', 'admin_tarifa_creada', { tarifa_id: tarifa.id });
                return json(200, { ok: true, tarifa });
            }
            if (id && request.method === 'PUT') {
                const cuerpo = await leerCuerpo(request);
                const error = validarTarifa(cuerpo, { parcial: true });
                if (error) return json(422, { ok: false, error });
                const cambios = {};
                if (cuerpo.precio_noche !== undefined) cambios.precio_noche = Number(cuerpo.precio_noche);
                if (cuerpo.noches_minimas !== undefined) cambios.noches_minimas = Number(cuerpo.noches_minimas);
                if (cuerpo.pct_sena !== undefined) cambios.pct_sena = Number(cuerpo.pct_sena);
                if (cuerpo.prioridad !== undefined) cambios.prioridad = Number(cuerpo.prioridad);
                if (cuerpo.activa !== undefined) cambios.activa = Number(cuerpo.activa);
                if (cuerpo.fecha_desde !== undefined) cambios.fecha_desde = cuerpo.fecha_desde;
                if (cuerpo.fecha_hasta !== undefined) cambios.fecha_hasta = cuerpo.fecha_hasta;
                const cambios_ = await store.actualizarTarifa(env.D1, { id, cambios, ahoraISO });
                if (!cambios_) return json(404, { ok: false, error: 'Tarifa no encontrada.' });
                logEvento('info', 'admin_tarifa_actualizada', { tarifa_id: id });
                return json(200, { ok: true });
            }
            if (id && request.method === 'DELETE') {
                const cambios_ = await store.eliminarTarifa(env.D1, id);
                if (!cambios_) return json(404, { ok: false, error: 'Tarifa no encontrada.' });
                logEvento('info', 'admin_tarifa_eliminada', { tarifa_id: id });
                return json(200, { ok: true });
            }
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET, POST, PUT, DELETE' });
        }

        if (seccion === 'bloqueos') {
            if (request.method === 'GET' && !id) {
                const lista = await store.listarBloqueos(env.D1);
                return json(200, { ok: true, bloqueos: lista });
            }
            if (request.method === 'POST' && !id) {
                const cuerpo = await leerCuerpo(request);
                const error = validarRangoFechas(cuerpo);
                if (error) return json(422, { ok: false, error });
                const bloqueo = {
                    id: cuerpo.id || `b-${Date.now()}`,
                    fecha_desde: cuerpo.fecha_desde,
                    fecha_hasta: cuerpo.fecha_hasta,
                    motivo: typeof cuerpo.motivo === 'string' ? cuerpo.motivo.trim().slice(0, 120) : '',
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
                logEvento('info', 'admin_bloqueo_creado', { bloqueo_id: bloqueo.id });
                return json(200, { ok: true, bloqueo });
            }
            if (id && request.method === 'DELETE') {
                const cambios_ = await store.eliminarBloqueo(env.D1, id);
                if (!cambios_) return json(404, { ok: false, error: 'Bloqueo no encontrado.' });
                logEvento('info', 'admin_bloqueo_eliminado', { bloqueo_id: id });
                return json(200, { ok: true });
            }
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET, POST, DELETE' });
        }

        if (seccion === 'mantenimiento' && id === 'purgar') {
            if (request.method !== 'POST') {
                return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'POST' });
            }
            const cuerpo = await leerCuerpo(request);
            const dias = enteroEnRango(Number(cuerpo?.dias ?? 365), 30, 3650)
                ? Number(cuerpo?.dias ?? 365)
                : 365;
            const antesISO = new Date(Date.now() - dias * 86_400_000).toISOString();
            const anonimizadas = await store.anonimizarReservasAntiguas(env.D1, {
                antesISO, ahoraISO, limite: 500,
            });
            logEvento('info', 'admin_purga_pii', { anonimizadas, dias });
            return json(200, { ok: true, anonimizadas });
        }

        if (seccion === 'calendario' && request.method === 'GET') {
            const mes = url.searchParams.get('mes');
            if (!mes || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
                return json(400, { ok: false, error: MSG_INVALIDA });
            }
            const { desde, hasta } = rangoMes(mes);
            const reservas = await store.listarReservas(env.D1, { desde, hasta });
            const todosBloqueos = await store.listarBloqueos(env.D1);
            const bloqueos = todosBloqueos.filter((b) => b.fecha_desde < hasta && b.fecha_hasta >= desde);
            return json(200, { ok: true, mes, reservas, bloqueos });
        }

        return json(404, { ok: false, error: MSG_INVALIDA });
    } catch (e) {
        console.error('admin: error interno', e && e.message);
        return json(500, { ok: false, error: MSG_FALLA });
    }
}
