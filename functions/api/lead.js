














import {
    MAX_BODY_BYTES,
    validarLead,
    chequearRateLimit,
    claveRateLimit,
} from '../../lib/lead-core.js';
import { reenviarAMake } from '../../lib/make-adapter.js';
import { asuntoParaGrupo, cuerpoParaGrupo } from '../../lib/email-grupos.js';
import {
    json, MSG_INVALIDA, MSG_LIMITE, MSG_FALLA, validarPedidoPublico,
} from '../../lib/api-http.js';

const LIMITE_IP = 5;
const VENTANA_IP_SEG = 600;

export async function onRequest(context) {
    try {
        const { request, env } = context;

        if (request.method !== 'POST') {
            return json(405, { ok: false, error: MSG_INVALIDA }, { Allow: 'POST' });
        }

        const rechazo = validarPedidoPublico(request, MAX_BODY_BYTES);
        if (rechazo) return rechazo;

        const ip = request.headers.get('cf-connecting-ip') || 'desconocida';
        const ipClave = await claveRateLimit(env.RATE_SALT, ip);

        const rl = await chequearRateLimit(env.RATE_KV, `lead:${ipClave}`, LIMITE_IP, VENTANA_IP_SEG);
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


        const resultado = validarLead(payload);
        if (resultado.honeypot) {

            console.warn('lead: honeypot disparado (bot detectado).');
            return json(200, { ok: true });
        }
        if (!resultado.ok) {
            return json(422, { ok: false, errores: resultado.errores });
        }


        const forward = await reenviarAMake({
            url: env.MAKE_WEBHOOK_URL,
            token: env.MAKE_WEBHOOK_TOKEN,
            // Solo el hash con sal: Make nunca recibe la IP en claro.
            // asunto/cuerpo los arma el servidor según el grupo (3 o más
            // de 3); para el resto van vacíos y Make no envía nada.
            payload: {
                ...resultado.valor,
                ip_hash: ipClave,
                asunto_email: asuntoParaGrupo(resultado.valor.grupo),
                cuerpo_html: cuerpoParaGrupo(resultado.valor),
            },
        });

        if (!forward.ok) {


            return json(502, { ok: false, error: MSG_FALLA });
        }

        return json(200, { ok: true });
    } catch (e) {


        console.error('lead: error interno', e && e.message);
        return json(500, { ok: false, error: MSG_FALLA });
    }
}
