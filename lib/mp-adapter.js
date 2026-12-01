






const API = 'https://api.mercadopago.com';


export function baseUrlValida(url) {
    return typeof url === 'string' && /^https?:\/\/[^/]+/i.test(url.trim());
}


function esHttps(url) {
    return /^https:\/\//i.test(url);
}














export async function crearPreferencia({
    accessToken, baseUrl, reserva, sena, descripcion, modoPrueba = false, fetchImpl = fetch,
}) {
    if (!accessToken || typeof accessToken !== 'string') {
        console.error('mp-adapter: MP_ACCESS_TOKEN ausente.');
        return { ok: false, motivo: 'sin_token' };
    }
    if (!baseUrlValida(baseUrl)) {
        console.error('mp-adapter: baseUrl inválida para back_urls.');
        return { ok: false, motivo: 'sin_base' };
    }

    const cuerpo = {
        items: [{
            title: descripcion,
            quantity: 1,
            unit_price: sena,
            currency_id: 'ARS',
        }],
        external_reference: String(reserva.id),
        notification_url: `${baseUrl}/api/mp-webhook`,
        back_urls: {
            success: `${baseUrl}/?pago=aprobado`,
            failure: `${baseUrl}/?pago=rechazado`,
            pending: `${baseUrl}/?pago=pendiente`,
        },
        metadata: { reserva_id: String(reserva.id) },
        payer: { name: reserva.nombre, email: reserva.correo },
    };

    if (esHttps(baseUrl)) cuerpo.auto_return = 'approved';

    try {
        const res = await fetchImpl(`${API}/checkout/preferences`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'X-Idempotency-Key': String(reserva.id),
            },
            body: JSON.stringify(cuerpo),
            signal: AbortSignal.timeout(10_000),
        });

        if (!res.ok) {



            console.error(`mp-adapter: preferencia rechazada (${res.status}).`);
            return { ok: false, motivo: 'api', status: res.status };
        }

        const datos = await res.json();
        // En pruebas forzamos el checkout sandbox cuando MP lo devuelve.
        // En producción usamos el init_point normal.
        const initPoint = (modoPrueba && datos.sandbox_init_point)
            ? datos.sandbox_init_point
            : (datos.init_point || datos.sandbox_init_point);
        if (!datos.id || !initPoint) {
            console.error('mp-adapter: respuesta de MP sin init_point.');
            return { ok: false, motivo: 'respuesta' };
        }
        return { ok: true, preferenceId: String(datos.id), initPoint };
    } catch (err) {
        console.error('mp-adapter: sin conexión con MP', err && err.name);
        return { ok: false, motivo: 'red' };
    }
}







export async function obtenerPago({ accessToken, paymentId, fetchImpl = fetch }) {
    if (!accessToken || typeof accessToken !== 'string') {
        return { ok: false, motivo: 'sin_token' };
    }
    if (!paymentId || !/^\d+$/.test(String(paymentId))) {
        return { ok: false, motivo: 'id_invalido' };
    }
    try {
        const res = await fetchImpl(`${API}/v1/payments/${paymentId}`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) {
            console.error(`mp-adapter: pago consultado falló (${res.status}).`);
            return { ok: false, motivo: 'api', status: res.status };
        }
        const datos = await res.json();
        return {
            ok: true,
            pago: {
                status: String(datos.status || ''),
                external_reference: datos.external_reference == null
                    ? null : String(datos.external_reference),
                preference_id: datos.preference_id == null
                    ? null : String(datos.preference_id),
                transaction_amount: Number(datos.transaction_amount) || 0,
                currency_id: String(datos.currency_id || ''),
            },
        };
    } catch (err) {
        console.error('mp-adapter: sin conexión con MP', err && err.name);
        return { ok: false, motivo: 'red' };
    }
}
