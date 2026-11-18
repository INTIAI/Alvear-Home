











import { chequearRateLimit, esFechaValida, nochesEntre } from '../../lib/lead-core.js';
import { json, MSG_INVALIDA, MSG_LIMITE, MSG_FALLA, ipDe } from '../../lib/api-http.js';
import { verificarDisponibilidad, fechasOcupadasEnRango, initEsquema } from '../../lib/reservas-store.js';

const LIMITE_IP = 60;
const VENTANA_IP_SEG = 600;


function rangoMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    const desde = `${a}-${String(m).padStart(2, '0')}-01`;
    const hasta = m === 12
        ? `${a + 1}-01-01`
        : `${a}-${String(m + 1).padStart(2, '0')}-01`;
    return { desde, hasta };
}

export async function onRequest(context) {
    try {
        const { request, env } = context;

        if (request.method !== 'GET') {
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'GET' });
        }


        const ip = ipDe(request);
        const rl = await chequearRateLimit(env.RATE_KV, `disp:${ip}`, LIMITE_IP, VENTANA_IP_SEG);
        if (!rl.permitido) {
            return json(429, { ok: false, error: MSG_LIMITE }, {
                'Retry-After': String(VENTANA_IP_SEG),
            });
        }


        if (!env.D1) {
            return json(200, { ok: true, verificado: false, disponible: true, fechas: [] });
        }

        await initEsquema(env.D1);
        const ahoraISO = new Date().toISOString();
        const params = new URL(request.url).searchParams;


        const mes = params.get('mes');
        if (mes !== null) {
            if (!/^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(mes)) {
                return json(400, { ok: false, error: MSG_INVALIDA });
            }
            const { desde, hasta } = rangoMes(mes);
            const fechas = await fechasOcupadasEnRango(env.D1, { desde, hasta, ahoraISO });
            return json(200, { ok: true, verificado: true, fechas });
        }


        const checkin = params.get('checkin');
        const checkout = params.get('checkout');
        if (!esFechaValida(checkin) || !esFechaValida(checkout)
            || nochesEntre(checkin, checkout) <= 0) {
            return json(400, { ok: false, error: MSG_INVALIDA });
        }

        const { disponible } = await verificarDisponibilidad(
            env.D1, { checkin, checkout, ahoraISO },
        );
        return json(200, { ok: true, verificado: true, disponible });
    } catch (e) {
        console.error('availability: error interno', e && e.message);
        return json(500, { ok: false, error: MSG_FALLA });
    }
}
