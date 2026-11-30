import { chequearRateLimit } from '../../lib/lead-core.js';
import { json, MSG_INVALIDA, MSG_LIMITE, MSG_FALLA, ipDe } from '../../lib/api-http.js';
import { initEsquema } from '../../lib/reservas-store.js';

const LIMITE_IP = 30;
const VENTANA_IP_SEG = 600;


export async function onRequest(context) {
    try {
        const { request, env } = context;

        if (request.method !== 'GET') {
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET' });
        }

        const ip = ipDe(request);
        const rl = await chequearRateLimit(env.RATE_KV, `tarifas:${ip}`, LIMITE_IP, VENTANA_IP_SEG);
        if (!rl.permitido) {
            return json(429, { ok: false, error: MSG_LIMITE }, {
                'Retry-After': String(VENTANA_IP_SEG),
            });
        }

        if (!env.D1) {
            return json(503, { ok: false, error: MSG_FALLA });
        }
        await initEsquema(env.D1);

        const { results } = await env.D1.prepare(
            `SELECT id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa
               FROM tarifas
              WHERE activa = 1
              ORDER BY prioridad DESC, datetime(fecha_desde)`,
        ).all();

        return json(200, { ok: true, tarifas: results || [] });
    } catch (e) {
        console.error('tarifas: error interno', e && e.message);
        return json(500, { ok: false, error: MSG_FALLA });
    }
}
