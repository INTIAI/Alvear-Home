





export const MSG_INVALIDA = 'No pudimos procesar tu solicitud. Revisá los campos e intentá nuevamente.';
export const MSG_LIMITE = 'Demasiadas solicitudes. Esperá unos minutos y volvé a intentar.';
export const MSG_FALLA = 'No pudimos procesar tu solicitud. Probá de nuevo o escribinos por WhatsApp.';
export const MSG_PROXIMAMENTE = 'Las reservas online se activan muy pronto. Mientras tanto, escribinos por WhatsApp y te ayudamos directo.';
export const MSG_ESPERA = 'Para estas fechas ya tenemos huéspedes descansando, pero no queremos que te quedes afuera de Colón. Dejanos un mensaje por WhatsApp y te avisamos en privado en cuanto se abra una fecha libre, antes de publicarla.';

// Modo espera (hasta implementar con la cliente): la disponibilidad
// pública se muestra ocupada y las reservas online derivan a consulta.
// Se activa con RESERVAS_MODO_ESPERA=1 en Cloudflare Pages.
export function modoEspera(env) {
    return !!env && (env.RESERVAS_MODO_ESPERA === '1' || env.RESERVAS_MODO_ESPERA === 'true');
}

// Rango [desde, hasta) de un mes YYYY-MM (hasta = día 1 del mes siguiente).
export function rangoDeMes(mes) {
    const [a, m] = mes.split('-').map(Number);
    const desde = `${a}-${String(m).padStart(2, '0')}-01`;
    const hasta = m === 12
        ? `${a + 1}-01-01`
        : `${a}-${String(m + 1).padStart(2, '0')}-01`;
    return { desde, hasta };
}


export const json = (status, cuerpo, extras = {}) =>
    new Response(JSON.stringify(cuerpo), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
            ...extras,
        },
    });


export function ipDe(request) {
    return request.headers.get('cf-connecting-ip') || 'desconocida';
}


// Defensa CSRF para endpoints públicos: un navegador que envía JSON
// desde otro sitio manda `Origin` distinto (o `Sec-Fetch-Site`
// cross-site) y se rechaza. Los clientes server-to-server que no
// mandan `Origin` siguen pasando, pero igual deben usar JSON.
export function validarOrigen(request) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const sitio = request.headers.get('sec-fetch-site');

    if (origin !== null) {
        if (origin !== url.origin) {
            return json(403, { ok: false, error: MSG_INVALIDA });
        }
        return null;
    }
    if (sitio && sitio !== 'same-origin' && sitio !== 'none') {
        return json(403, { ok: false, error: MSG_INVALIDA });
    }
    return null;
}


export function validarTipoJson(request) {
    const tipo = (request.headers.get('content-type') || '').toLowerCase();
    if (!/^application\/json\s*(;|$)/.test(tipo)) {
        return json(415, { ok: false, error: MSG_INVALIDA });
    }
    return null;
}


export function validarLargoDeclarado(request, maxBytes) {
    const declarado = request.headers.get('content-length');
    if (declarado === null) return null;
    const largo = Number(declarado);
    if (!Number.isFinite(largo) || largo < 0) {
        return json(400, { ok: false, error: MSG_INVALIDA });
    }
    if (largo > maxBytes) {
        return json(413, { ok: false, error: MSG_INVALIDA });
    }
    return null;
}


export function validarPedidoPublico(request, maxBytes) {
    return validarOrigen(request)
        || validarTipoJson(request)
        || validarLargoDeclarado(request, maxBytes);
}
