





const ESPERA_BASE_MS = 400;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));












export async function reenviarAMake({ url, token, payload, fetchImpl = fetch, reintentos = 3 }) {
    if (!url || typeof url !== 'string' || !/^https:\/\//.test(url)) {
        console.error('make-adapter: MAKE_WEBHOOK_URL ausente o inválida.');
        return { ok: false, status: null };
    }

    let ultimoStatus = null;
    for (let intento = 0; intento < reintentos; intento += 1) {
        try {
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers['x-lead-token'] = token;

            const res = await fetchImpl(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(10_000),
            });
            ultimoStatus = res.status;

            if (res.ok) return { ok: true, status: res.status };

            if (res.status >= 400 && res.status < 500 && res.status !== 429) {
                console.error(`make-adapter: rechazo ${res.status}.`);
                return { ok: false, status: res.status };
            }
        } catch (err) {

            console.warn(`make-adapter: intento ${intento + 1} falló (${err && err.name}).`);
        }
        if (intento < reintentos - 1) await dormir(ESPERA_BASE_MS * 2 ** intento);
    }
    console.error('make-adapter: sin conexión con Make tras reintentos.');
    return { ok: false, status: ultimoStatus };
}
