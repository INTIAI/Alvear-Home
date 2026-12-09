// ============================================================
// tests/adapters.test.js — reenvío a Make con red simulada
// node --test tests/adapters.test.js
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { reenviarAMake } from '../lib/make-adapter.js';
import { crearPreferencia } from '../lib/mp-adapter.js';

const URL_OK = 'https://hook.eu1.make.com/test-token-xyz';
const PAYLOAD = { nombre: 'Test', correo: 't@e.com' };

test('éxito: 200 de Make → ok:true', async () => {
    const llamadas = [];
    const fetchMock = async (url, init) => {
        llamadas.push({ url, init });
        return new Response('ok', { status: 200 });
    };
    const r = await reenviarAMake({ url: URL_OK, token: 'tok', payload: PAYLOAD, fetchImpl: fetchMock });
    assert.equal(r.ok, true);
    assert.equal(r.status, 200);
    // El token viaja como header, nunca en la URL.
    assert.equal(llamadas[0].url, URL_OK);
    assert.equal(llamadas[0].init.headers['x-lead-token'], 'tok');
    assert.equal(llamadas[0].init.method, 'POST');
});

test('reintenta ante 500 y termina ok si el segundo intento funciona', async () => {
    let intentos = 0;
    const fetchMock = async () => {
        intentos += 1;
        return intentos === 1 ? new Response('err', { status: 500 }) : new Response('ok', { status: 200 });
    };
    const r = await reenviarAMake({ url: URL_OK, payload: PAYLOAD, fetchImpl: fetchMock, reintentos: 3 });
    assert.equal(r.ok, true);
    assert.equal(intentos, 2);
});

test('4xx (salvo 429) NO se reintenta: es rechazo del contenido', async () => {
    let intentos = 0;
    const fetchMock = async () => {
        intentos += 1;
        return new Response('bad', { status: 400 });
    };
    const r = await reenviarAMake({ url: URL_OK, payload: PAYLOAD, fetchImpl: fetchMock, reintentos: 3 });
    assert.equal(r.ok, false);
    assert.equal(intentos, 1);
});

test('red caída: no lanza excepción, devuelve ok:false tras agotar reintentos', async () => {
    const fetchMock = async () => {
        throw new TypeError('fetch failed');
    };
    const r = await reenviarAMake({ url: URL_OK, payload: PAYLOAD, fetchImpl: fetchMock, reintentos: 2 });
    assert.equal(r.ok, false);
    assert.equal(r.status, null);
});

test('timeout (AbortError) también se reintenta sin lanzar', async () => {
    let intentos = 0;
    const fetchMock = async () => {
        intentos += 1;
        if (intentos === 1) {
            const e = new Error('The operation was aborted');
            e.name = 'AbortError';
            throw e;
        }
        return new Response('ok', { status: 200 });
    };
    const r = await reenviarAMake({ url: URL_OK, payload: PAYLOAD, fetchImpl: fetchMock, reintentos: 3 });
    assert.equal(r.ok, true);
    assert.equal(intentos, 2);
});

test('sin URL válida: ok:false y jamás llama a la red', async () => {
    let llamado = false;
    const fetchMock = async () => {
        llamado = true;
        return new Response('ok', { status: 200 });
    };
    for (const url of ['', undefined, 'http://inseguro.example', 'ftp://x']) {
        const r = await reenviarAMake({ url, payload: PAYLOAD, fetchImpl: fetchMock });
        assert.equal(r.ok, false);
    }
    assert.equal(llamado, false);
});

// ------------------------------------------------------------
// Mercado Pago: preferencia de checkout
// ------------------------------------------------------------

const RESERVA_MP = {
    id: 'res-mp-1',
    nombre: 'Prueba Sandbox',
    correo: 'prueba@alvear.test',
    sena: 19500,
};
const PREFERENCIA_MP = {
    id: 'pref_1',
    init_point: 'https://www.mercadopago.com.ar/checkout/real',
    sandbox_init_point: 'https://sandbox.mercadopago.com.ar/checkout/prueba',
};

function fetchMP(datos = PREFERENCIA_MP) {
    const llamadas = [];
    const fetchImpl = async (url, init) => {
        llamadas.push({ url, init });
        return new Response(JSON.stringify(datos), { status: 200 });
    };
    return { llamadas, fetchImpl };
}

test('crearPreferencia (producción) usa init_point y no el sandbox', async () => {
    const { llamadas, fetchImpl } = fetchMP();
    const r = await crearPreferencia({
        accessToken: 'token-mp-de-prueba',
        baseUrl: 'https://alvear-home.pages.dev',
        reserva: RESERVA_MP,
        sena: RESERVA_MP.sena,
        descripcion: 'Seña de prueba',
        fetchImpl,
    });
    assert.equal(r.ok, true);
    assert.equal(r.initPoint, PREFERENCIA_MP.init_point);
    assert.equal(r.preferenceId, 'pref_1');

    const { url, init } = llamadas[0];
    assert.equal(url, 'https://api.mercadopago.com/checkout/preferences');
    assert.equal(init.headers.Authorization, 'Bearer token-mp-de-prueba');
    assert.equal(init.headers['X-Idempotency-Key'], 'res-mp-1');
    const cuerpo = JSON.parse(init.body);
    assert.equal(cuerpo.items[0].unit_price, 19500);
    assert.equal(cuerpo.external_reference, 'res-mp-1');
    assert.ok(cuerpo.notification_url.endsWith('/api/mp-webhook'));
});

test('crearPreferencia con modoPrueba usa sandbox_init_point', async () => {
    const { fetchImpl } = fetchMP();
    const r = await crearPreferencia({
        accessToken: 'TEST-token',
        baseUrl: 'https://mp-sandbox.alvear-home.pages.dev',
        reserva: RESERVA_MP,
        sena: RESERVA_MP.sena,
        descripcion: 'Seña de prueba',
        modoPrueba: true,
        fetchImpl,
    });
    assert.equal(r.ok, true);
    assert.equal(r.initPoint, PREFERENCIA_MP.sandbox_init_point);
});

test('crearPreferencia falla cerrado sin token o base inválida', async () => {
    let llamado = false;
    const fetchImpl = async () => { llamado = true; return new Response('{}'); };
    assert.deepEqual(
        await crearPreferencia({ accessToken: '', baseUrl: 'https://x.test', reserva: RESERVA_MP, sena: 1, descripcion: 'x', fetchImpl }),
        { ok: false, motivo: 'sin_token' },
    );
    assert.deepEqual(
        await crearPreferencia({ accessToken: 'tok', baseUrl: 'nope', reserva: RESERVA_MP, sena: 1, descripcion: 'x', fetchImpl }),
        { ok: false, motivo: 'sin_base' },
    );
    assert.equal(llamado, false);
});
