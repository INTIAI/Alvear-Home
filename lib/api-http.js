





export const MSG_INVALIDA = 'No pudimos procesar tu solicitud. Revisá los campos e intentá nuevamente.';
export const MSG_LIMITE = 'Demasiadas solicitudes. Esperá unos minutos y volvé a intentar.';
export const MSG_FALLA = 'No pudimos procesar tu solicitud. Probá de nuevo o escribinos por WhatsApp.';
export const MSG_PROXIMAMENTE = 'Las reservas online se activan muy pronto. Mientras tanto, escribinos por WhatsApp y te ayudamos directo.';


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
