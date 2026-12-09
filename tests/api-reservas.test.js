// ============================================================
// tests/api-reservas.test.js — endpoints del motor de reservas
// Hermético: Request/Response de Node + D1 sobre node:sqlite +
// fetch mockeado (sin red, sin servicios externos). Nunca se
// filtra tecnología ni detalle interno al cliente.
// node --test tests/api-reservas.test.js
// ============================================================
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import { onRequest as disponibilidad } from '../functions/api/availability.js';
import { onRequest as reservar } from '../functions/api/reserve.js';
import { onRequest as webhook } from '../functions/api/mp-webhook.js';
import { onRequest as admin } from '../functions/api/admin/[[path]].js';
import { onRequest as tarifasPublicas } from '../functions/api/tarifas.js';
import * as store from '../lib/reservas-store.js';
import { ESTADOS } from '../lib/reservas-core.js';
import {
    hoyEnNegocio,
    sumarDias,
    resetearRateLimitMemoria,
} from '../lib/lead-core.js';
import { crearD1 } from './helpers/sqlite-d1.js';

const fetchOriginal = globalThis.fetch;

// ------------------------------------------------------------
// Fetch mockeado: Mercado Pago + Make, con captura de llamadas.
// ------------------------------------------------------------
let fetches = [];
let pagoMP = null;        // null → la API de MP responde 404
let preferenciaOK = true; // false → la API de MP responde 500

function instalarFetch() {
    fetches = [];
    globalThis.fetch = async (url, init = {}) => {
        const u = String(url);
        fetches.push({ url: u, init });
        if (u.includes('api.mercadopago.com/v1/payments/')) {
            if (!pagoMP) return new Response('{}', { status: 404 });
            return new Response(JSON.stringify(pagoMP), { status: 200 });
        }
        if (u.includes('api.mercadopago.com/checkout/preferences')) {
            if (!preferenciaOK) return new Response('{}', { status: 500 });
            return new Response(JSON.stringify({
                id: 'pref_123',
                init_point: 'https://mp.test/checkout/pref_123',
            }), { status: 200 });
        }
        if (u.includes('make.example')) return new Response('{"ok":true}', { status: 200 });
        return new Response('{}', { status: 200 });
    };
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------
const SECRETO_WEBHOOK = 'secreto-webhook-test';

function envCon({ d1 = true, mp = true, make = true, secreto = SECRETO_WEBHOOK } = {}) {
    const env = { RATE_KV: undefined };
    if (d1) env.D1 = crearD1();
    if (mp) env.MP_ACCESS_TOKEN = 'token-test';
    if (make) {
        env.MAKE_RESERVA_URL = 'https://make.example/hook-reserva';
        env.MAKE_RESERVA_TOKEN = 'mk-token';
    }
    env.PUBLIC_BASE_URL = 'https://alvear.test';
    if (secreto) env.MP_WEBHOOK_SECRET = secreto;
    return env;
}

const get = (ruta, ip, headers = {}) =>
    new Request(`https://alvear.test${ruta}`, {
        headers: { 'cf-connecting-ip': ip, ...headers },
    });

const post = (ruta, body, ip, headers = {}) =>
    new Request(`https://alvear.test${ruta}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });

const put = (ruta, body, ip, headers = {}) =>
    new Request(`https://alvear.test${ruta}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });

function getFirmado(ruta, ip, { secreto = SECRETO_WEBHOOK, requestId = 'req-test', ts } = {}) {
    const dataId = new URL(`https://alvear.test${ruta}`).searchParams.get('data.id') || '';
    const marca = ts || String(Math.floor(Date.now() / 1000));
    const hmac = createHmac('sha256', secreto)
        .update(`id:${dataId};request-id:${requestId};ts:${marca};`)
        .digest('hex');
    return get(ruta, ip, {
        'x-signature': `ts=${marca},v1=${hmac}`,
        'x-request-id': requestId,
    });
}

const payload = (extra = {}) => {
    const checkin = sumarDias(hoyEnNegocio(), 30);
    return {
        origen: 'test',
        nombre: 'Vanesa Larroza',
        correo: 'vanesa@ejemplo.com',
        checkin,
        checkout: sumarDias(checkin, 4),
        personas: 2,
        consent: true,
        idempotency_key: crypto.randomUUID(),
        ...extra,
    };
};

const reservaEjemplo = (extra = {}) => ({
    id: 'res-1',
    idempotency_key: 'key-1',
    estado: ESTADOS.PENDIENTE,
    bloqueado_hasta: new Date(Date.now() + 30 * 60_000).toISOString(),
    checkin: '2026-12-10',
    checkout: '2026-12-15',
    noches: 5,
    personas: 2,
    nombre: 'Vanesa Larroza',
    correo: 'vanesa@ejemplo.com',
    precio_noche: 100000,
    importe_total: 500000,
    sena: 100000,
    creado_en: new Date().toISOString(),
    actualizado_en: new Date().toISOString(),
    ...extra,
});

async function cargarTarifa(env, { nochesMinimas = 1, precio = 100000 } = {}) {
    await store.initEsquema(env.D1);
    await env.D1.prepare(
        `INSERT INTO tarifas (id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, activa, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind('t1', '2025-01-01', '2030-12-31', precio, nochesMinimas, 1, new Date().toISOString()).run();
}

// Nada de esto puede aparecer jamás en una respuesta al cliente.
const TECHOLOGIA = /cloudflare|wrangler|workers|d1\b|rate_kv|make_webhook|webhook|hook\.|make\.com|sqlite|node:|typeerror|referenceerror|stack|at\s+\w+\s*\(/i;

beforeEach(() => {
    resetearRateLimitMemoria();
    store.resetearEsquema();
    pagoMP = null;
    preferenciaOK = true;
    instalarFetch();
});

afterEach(() => {
    globalThis.fetch = fetchOriginal;
});

// ============================================================
// GET /api/availability
// ============================================================

test('availability: 405 en método no permitido y 400 con fechas inválidas', async () => {
    const env = envCon();
    const r405 = await disponibilidad({ request: post('/api/availability', {}, 'disp-405'), env });
    assert.equal(r405.status, 405);
    assert.equal(r405.headers.get('Allow'), 'GET');

    const r400a = await disponibilidad({
        request: get('/api/availability?checkin=nope&checkout=tampoco', 'disp-400a'), env,
    });
    assert.equal(r400a.status, 400);

    const r400b = await disponibilidad({
        request: get('/api/availability?checkin=2026-12-10&checkout=2026-12-10', 'disp-400b'), env,
    });
    assert.equal(r400b.status, 400, 'sin noches = inválido');
});

test('availability sin D1: degrada con verificado:false (no bloquea al usuario)', async () => {
    const env = envCon({ d1: false });
    const r = await disponibilidad({
        request: get('/api/availability?checkin=2026-12-10&checkout=2026-12-15', 'disp-sin'), env,
    });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.ok, true);
    assert.equal(d.verificado, false);
    assert.equal(d.disponible, true);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

test('availability: fechas libres vs ocupadas (reserva pagada bloquea)', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({
        id: 'ocu-1', idempotency_key: 'ok-1', estado: ESTADOS.PAGADA, bloqueado_hasta: null,
    }));

    const libre = await disponibilidad({
        request: get('/api/availability?checkin=2027-05-01&checkout=2027-05-05', 'disp-libre'), env,
    });
    assert.deepEqual(await libre.json(), { ok: true, verificado: true, disponible: true });

    const ocupada = await disponibilidad({
        request: get('/api/availability?checkin=2026-12-12&checkout=2026-12-14', 'disp-ocup'), env,
    });
    const d = await ocupada.json();
    assert.equal(d.ok, true);
    assert.equal(d.verificado, true);
    assert.equal(d.disponible, false);
});

test('availability: pendiente vencida NO ocupa (su bloqueo expiró)', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({
        id: 'venc-1', idempotency_key: 'vk-1',
        bloqueado_hasta: new Date(Date.now() - 60_000).toISOString(),
    }));
    const r = await disponibilidad({
        request: get('/api/availability?checkin=2026-12-12&checkout=2026-12-14', 'disp-venc'), env,
    });
    assert.equal((await r.json()).disponible, true, 'el bloqueo vencido no retiene fechas');
});

test('availability modo mes: lista exacta de fechas ocupadas', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({
        id: 'mes-1', idempotency_key: 'mk-1', estado: ESTADOS.PAGADA, bloqueado_hasta: null,
    }));
    const r = await disponibilidad({
        request: get('/api/availability?mes=2026-12', 'disp-mes'), env,
    });
    const d = await r.json();
    assert.equal(d.verificado, true);
    assert.equal(r.headers.get('Cache-Control'), 'public, max-age=60, s-maxage=60');
    assert.deepEqual(
        d.fechas,
        ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'],
        'checkout (15) queda fuera del rango',
    );
});

test('availability: 429 al superar la cuota por IP', async () => {
    const env = envCon({ d1: false });
    const ip = 'disp-rl';
    let bloqueadoEn = -1;
    for (let i = 0; i < 61; i += 1) {
        const r = await disponibilidad({
            request: get('/api/availability?checkin=2026-12-10&checkout=2026-12-15', ip), env,
        });
        if (r.status === 429) {
            bloqueadoEn = i;
            assert.equal(r.headers.get('Retry-After'), '600');
            break;
        }
    }
    assert.equal(bloqueadoEn, 60, 'el request n.º 61 debe recibir 429');
});

// ============================================================
// POST /api/reserve
// ============================================================

test('reserve: 405 / 400 / 422 con errores de campo', async () => {
    const env = envCon();
    const r405 = await reservar({ request: get('/api/reserve', 'res-405'), env });
    assert.equal(r405.status, 405);

    const r400 = await reservar({ request: post('/api/reserve', 'no-es-json', 'res-400'), env });
    assert.equal(r400.status, 400);

    const r422 = await reservar({
        request: post('/api/reserve', { nombre: '123', correo: 'x' }, 'res-422'), env,
    });
    assert.equal(r422.status, 422);
    const d = await r422.json();
    assert.ok(Array.isArray(d.errores) && d.errores.length > 0);
});

test('reserve: más de 2 personas se deriva a lead sin tocar la base ni MP', async () => {
    const env = envCon();
    await cargarTarifa(env);
    const r = await reservar({
        request: post('/api/reserve', payload({ personas: 3 }), 'res-grupo'), env,
    });
    assert.equal(r.status, 422);
    const d = await r.json();
    assert.equal(d.ok, false);
    assert.equal(d.codigo, 'grupo');
    assert.equal(d.fallback, 'lead');
    assert.ok(d.errores.some((e) => /2 personas/i.test(e)), 'mensaje claro para grupos');
    assert.equal(fetches.length, 0, 'un grupo no inicia pago');
});

test('reserve: rechaza Origin ajeno (CSRF)', async () => {
    const env = envCon();
    const r = await reservar({
        request: post('/api/reserve', payload(), 'res-origin', { Origin: 'https://evil.example' }),
        env,
    });
    assert.equal(r.status, 403);
    assert.equal(fetches.length, 0);
});

test('reserve: exige Content-Type application/json', async () => {
    const env = envCon();
    const sinTipo = new Request('https://alvear.test/api/reserve', {
        method: 'POST',
        headers: { 'cf-connecting-ip': 'res-ct', 'Content-Type': 'text/plain' },
        body: JSON.stringify(payload()),
    });
    const r = await reservar({ request: sinTipo, env });
    assert.equal(r.status, 415);
});

test('reserve: corta por Content-Length antes de leer el cuerpo', async () => {
    const env = envCon();
    const cuerpo = JSON.stringify(payload());
    const gigante = new Request('https://alvear.test/api/reserve', {
        method: 'POST',
        headers: {
            'cf-connecting-ip': 'res-largo',
            'Content-Type': 'application/json',
            'Content-Length': String(cuerpo.length + 9000),
        },
        body: cuerpo,
    });
    const r = await reservar({ request: gigante, env });
    assert.equal(r.status, 413);
});

test('reserve honeypot: falso éxito, sin tocar la base ni MP', async () => {
    const env = envCon({ d1: false });
    const r = await reservar({
        request: post('/api/reserve', { ...payload(), empresa: 'Bots S.A.' }, 'res-hp'), env,
    });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal(fetches.length, 0, 'nada de red en honeypot');
});

test('reserve sin D1: 503 con fallback a lead', async () => {
    const env = envCon({ d1: false });
    const r = await reservar({ request: post('/api/reserve', payload(), 'res-sin'), env });
    assert.equal(r.status, 503);
    const d = await r.json();
    assert.equal(d.ok, false);
    assert.equal(d.fallback, 'lead');
    assert.ok(!TECHOLOGIA.test(JSON.stringify(d)), 'la respuesta filtra tecnología');
});

test('reserve sin tarifa: 503 con fallback a lead (precios aún sin cargar)', async () => {
    const env = envCon();
    const r = await reservar({ request: post('/api/reserve', payload(), 'res-star'), env });
    assert.equal(r.status, 503);
    const d = await r.json();
    assert.equal(d.codigo, 'sin_tarifa');
    assert.equal(d.fallback, 'lead');
    assert.ok(fetches.length === 0, 'sin token no se toca MP');
});

test('reserve sin token de MP: 503 con fallback a lead', async () => {
    const env = envCon({ mp: false });
    await cargarTarifa(env);
    const r = await reservar({ request: post('/api/reserve', payload(), 'res-stok'), env });
    assert.equal(r.status, 503);
    assert.equal((await r.json()).codigo, 'sin_pago');
});

test('reserve completo: reserva pendiente + init_point con los datos correctos', async () => {
    const env = envCon();
    await cargarTarifa(env, { precio: 100000 });
    const p = payload();
    const r = await reservar({ request: post('/api/reserve', p, 'res-ok'), env });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.ok, true);
    assert.equal(d.init_point, 'https://mp.test/checkout/pref_123');
    assert.equal(r.headers.get('Cache-Control'), 'no-store');

    // La fila quedó pendiente y bloqueando ~30 min
    const fila = await store.obtenerPorIdempotencia(env.D1, p.idempotency_key);
    assert.equal(fila.estado, ESTADOS.PENDIENTE);
    assert.ok(fila.bloqueado_hasta > new Date().toISOString(), 'bloqueo vigente');
    assert.equal(fila.noches, 4);
    assert.equal(fila.sena, 120000, 'seña = 30% del total');
    assert.equal(fila.importe_total, 400000, '4 noches × 100.000');

    // Preferencia creada con token, referencia y back_urls correctos
    const pref = fetches.find((f) => f.url.includes('/checkout/preferences'));
    assert.ok(pref, 'se llamó a la API de MP');
    assert.equal(pref.init.headers.Authorization, 'Bearer token-test');
    const cuerpo = JSON.parse(pref.init.body);
    assert.equal(cuerpo.external_reference, fila.id);
    assert.equal(cuerpo.items[0].unit_price, 120000);
    assert.equal(cuerpo.items[0].currency_id, 'ARS');
    assert.ok(cuerpo.back_urls.success.includes('?pago=aprobado'));
    assert.ok(cuerpo.back_urls.failure.includes('?pago=rechazado'));
    assert.ok(cuerpo.back_urls.pending.includes('?pago=pendiente'));
    assert.equal(cuerpo.notification_url, 'https://alvear.test/api/mp-webhook');
});

test('reserve: estadía que cruza temporadas cotiza noche por noche', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    const ahora = new Date().toISOString();
    const insertar = (id, desde, hasta, precio, min, pct, prio) => env.D1.prepare(
        `INSERT INTO tarifas (id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).bind(id, desde, hasta, precio, min, pct, prio, ahora).run();
    await insertar('baja', '2025-01-01', '2027-03-31', 55000, 2, 30, 0);
    await insertar('alta', '2026-12-20', '2027-02-28', 99000, 3, 50, 1);

    // Noches 25, 26 y 27/feb en alta; 28/feb y 1/mar en baja.
    const p = payload({ checkin: '2027-02-25', checkout: '2027-03-02' });
    const r = await reservar({ request: post('/api/reserve', p, 'res-cruce'), env });
    assert.equal(r.status, 200);

    const fila = await store.obtenerPorIdempotencia(env.D1, p.idempotency_key);
    assert.equal(fila.noches, 5);
    assert.equal(fila.importe_total, 99000 * 3 + 55000 * 2, 'total exacto por temporada');
    assert.equal(fila.sena, Math.round(fila.importe_total * 0.5), 'seña de la tarifa dominante');
    assert.equal(fila.precio_noche, Math.round(fila.importe_total / 5), 'promedio por noche');

    const pref = fetches.find((f) => f.url.includes('/checkout/preferences'));
    assert.equal(JSON.parse(pref.init.body).items[0].unit_price, fila.sena, 'MP cobra la seña calculada');
});

test('reserve: fecha_hasta es checkout máximo (noche siguiente sin cobertura → 503)', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await env.D1.prepare(
        `INSERT INTO tarifas (id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).bind('alta', '2026-12-20', '2027-02-28', 99000, 1, 50, 1, new Date().toISOString()).run();

    // La alta termina el 28/feb: la noche del 28 (28/feb → 1/mar) ya no está cubierta.
    const p = payload({ checkin: '2027-02-28', checkout: '2027-03-01' });
    const r = await reservar({ request: post('/api/reserve', p, 'res-borde'), env });
    assert.equal(r.status, 503);
    assert.equal((await r.json()).codigo, 'sin_tarifa');
    assert.equal(fetches.filter((f) => f.url.includes('/checkout/preferences')).length, 0);
});

test('reserve: replay con la misma idempotency_key devuelve el mismo init_point', async () => {
    const env = envCon();
    await cargarTarifa(env);
    const p = payload();
    const d1 = await (await reservar({ request: post('/api/reserve', p, 'res-rep'), env })).json();
    const d2 = await (await reservar({ request: post('/api/reserve', p, 'res-rep'), env })).json();
    assert.equal(d2.init_point, d1.init_point);
    assert.equal(
        fetches.filter((f) => f.url.includes('/checkout/preferences')).length,
        1,
        'una sola preferencia creada',
    );
});

test('reserve con clave ya pagada: éxito sin init_point (no duplica)', async () => {
    const env = envCon();
    await cargarTarifa(env);
    const p = payload();
    await store.crearReserva(env.D1, reservaEjemplo({
        idempotency_key: p.idempotency_key, estado: ESTADOS.PAGADA, bloqueado_hasta: null,
    }));
    const r = await reservar({ request: post('/api/reserve', p, 'res-pag'), env });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.ok, true);
    assert.equal(d.init_point, undefined);
    assert.equal(fetches.filter((f) => f.url.includes('/checkout/preferences')).length, 0);
});

test('reserve con fechas ocupadas: 422 con error de campo', async () => {
    const env = envCon();
    await cargarTarifa(env);
    await store.crearReserva(env.D1, reservaEjemplo({
        id: 'ocup-res', idempotency_key: 'ok-res', estado: ESTADOS.PAGADA, bloqueado_hasta: null,
    }));
    const r = await reservar({
        request: post('/api/reserve', payload({ checkin: '2026-12-12', checkout: '2026-12-16' }), 'res-occ'), env,
    });
    assert.equal(r.status, 422);
    const d = await r.json();
    assert.match(d.errores[0], /no están disponibles/i);
    assert.equal(fetches.length, 0, 'sin preferencia si no hay fecha');
});

test('reserve respeta la noches mínimas de la tarifa', async () => {
    const env = envCon();
    await cargarTarifa(env, { nochesMinimas: 10 }); // la estadía del payload es de 4
    const r = await reservar({ request: post('/api/reserve', payload(), 'res-min'), env });
    assert.equal(r.status, 422);
    assert.match((await r.json()).errores[0], /mínima/i);
});

test('reserve si la API de MP falla: 502 y las fechas quedan liberadas', async () => {
    const env = envCon();
    await cargarTarifa(env);
    preferenciaOK = false;
    const p = payload();
    const r = await reservar({ request: post('/api/reserve', p, 'res-502'), env });
    assert.equal(r.status, 502);
    const d = await r.json();
    assert.ok(!TECHOLOGIA.test(JSON.stringify(d)));
    assert.equal(
        await store.obtenerPorIdempotencia(env.D1, p.idempotency_key),
        null,
        'la reserva fallida se borró (fechas liberadas)',
    );
});

test('reserve: el 6.º intento del mismo IP recibe 429 + Retry-After', async () => {
    const env = envCon({ d1: false });
    const ip = 'res-rl';
    for (let i = 0; i < 5; i += 1) {
        const r = await reservar({ request: post('/api/reserve', 'basura', ip), env });
        assert.notEqual(r.status, 429, `intento ${i + 1} no bloqueado`);
    }
    const r6 = await reservar({ request: post('/api/reserve', 'basura', ip), env });
    assert.equal(r6.status, 429);
    assert.equal(r6.headers.get('Retry-After'), '600');
});

// ============================================================
// /api/mp-webhook
// ============================================================

test('webhook: 405 en método raro; no-op sin id de pago o sin topic de pago', async () => {
    const env = envCon();
    const r405 = await webhook({
        request: new Request('https://alvear.test/api/mp-webhook', {
            method: 'DELETE', headers: { 'cf-connecting-ip': 'w-405' },
        }),
        env,
    });
    assert.equal(r405.status, 405);

    const sinId = await webhook({ request: getFirmado('/api/mp-webhook?type=payment', 'w-sin'), env });
    assert.equal(sinId.status, 200);
    assert.deepEqual(await sinId.json(), { ok: true });

    const otroTopic = await webhook({
        request: getFirmado('/api/mp-webhook?type=merchant_order&data.id=55', 'w-otro'), env,
    });
    assert.equal(otroTopic.status, 200);
    assert.equal(fetches.length, 0, 'sin consultas');
});

test('webhook sin configuración de pagos: no-op inocuo', async () => {
    const env = envCon({ mp: false });
    const r = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=999', 'w-sinmp'), env });
    assert.equal(r.status, 200);
    assert.equal(fetches.length, 0);
});

test('webhook con id inexistente en MP: no-op (id inventado)', async () => {
    const env = envCon(); // pagoMP = null → 404
    const r = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=404404', 'w-404'), env });
    assert.equal(r.status, 200);
    assert.equal(fetches.filter((f) => f.url.includes('/v1/payments/')).length, 1, 'sí se re-consultó a MP');
});

test('webhook aprobado: pasa a pagada, dispara UN email y es idempotente', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-aprob', idempotency_key: 'kw-1' }));
    pagoMP = {
        status: 'approved',
        external_reference: 'res-aprob',
        preference_id: 'pref_9',
        transaction_amount: 100000,
        currency_id: 'ARS',
    };

    const r = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=987654', 'w-apr'), env });
    assert.equal(r.status, 200);
    const fila = await store.obtenerPorId(env.D1, 'res-aprob');
    assert.equal(fila.estado, ESTADOS.PAGADA);
    assert.equal(fila.mp_payment_id, '987654');

    const mails = fetches.filter((f) => f.url.includes('make.example'));
    assert.equal(mails.length, 1, 'exactamente un email de confirmación');
    const cuerpoMail = JSON.parse(mails[0].init.body);
    assert.equal(cuerpoMail.evento, 'reserva_confirmada');
    assert.equal(cuerpoMail.reserva.correo, 'vanesa@ejemplo.com');
    assert.equal(cuerpoMail.reserva.checkin, '2026-12-10');
    const fFecha = new Intl.DateTimeFormat('es-AR', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    });
    const fPesos = new Intl.NumberFormat('es-AR', {
        style: 'currency', currency: 'ARS', maximumFractionDigits: 0,
    });
    assert.equal(cuerpoMail.reserva.checkin_fmt, fFecha.format(new Date(Date.UTC(2026, 11, 10))));
    assert.equal(cuerpoMail.reserva.checkout_fmt, fFecha.format(new Date(Date.UTC(2026, 11, 15))));
    assert.match(cuerpoMail.reserva.checkin_fmt, /10 de diciembre de\s?2026/);
    assert.equal(cuerpoMail.reserva.sena_fmt, fPesos.format(100000));
    assert.equal(cuerpoMail.reserva.importe_total_fmt, fPesos.format(500000));
    assert.equal(cuerpoMail.reserva.saldo, 400000, 'saldo = total - seña');
    assert.equal(cuerpoMail.reserva.saldo_fmt, fPesos.format(400000));
    assert.equal(cuerpoMail.reserva.telefono, '');
    assert.match(cuerpoMail.reserva.sena_fmt, /100[.\s]?000/);
    assert.match(cuerpoMail.reserva.importe_total_fmt, /500[.\s]?000/);

    // MP reintenta la notificación: no se duplica el email
    const r2 = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=987654', 'w-apr2'), env });
    assert.equal(r2.status, 200);
    assert.equal(fetches.filter((f) => f.url.includes('make.example')).length, 1, 'email único');
});

test('webhook pendiente: extiende el bloqueo 48 h y guarda el payment id', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-pend', idempotency_key: 'kw-2' }));
    pagoMP = { status: 'pending', external_reference: 'res-pend', preference_id: 'pref_p', transaction_amount: 100000, currency_id: 'ARS' };

    const r = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=111222', 'w-pen'), env });
    assert.equal(r.status, 200);
    const fila = await store.obtenerPorId(env.D1, 'res-pend');
    assert.equal(fila.estado, ESTADOS.PENDIENTE, 'sigue esperando');
    assert.equal(fila.mp_payment_id, '111222');
    const minimo = new Date(Date.now() + 47 * 3_600_000).toISOString();
    assert.ok(fila.bloqueado_hasta >= minimo, 'bloqueo extendido ~48 h');
    assert.equal(fetches.filter((f) => f.url.includes('make.example')).length, 0, 'sin email si no pagó');
});

test('webhook rechazado: libera las fechas (expirada)', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-rech', idempotency_key: 'kw-3' }));
    pagoMP = { status: 'rejected', external_reference: 'res-rech', preference_id: 'pref_r', transaction_amount: 100000, currency_id: 'ARS' };

    const r = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=333444', 'w-rech'), env });
    assert.equal(r.status, 200);
    const fila = await store.obtenerPorId(env.D1, 'res-rech');
    assert.equal(fila.estado, ESTADOS.EXPIRADA);
    const ocupadas = await store.buscarOcupadas(env.D1, {
        checkin: '2026-12-10', checkout: '2026-12-15', ahoraISO: new Date().toISOString(),
    });
    assert.equal(ocupadas.length, 0, 'las fechas quedaron libres');
});

test('webhook devuelto (refunded): cancela la reserva pagada', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({
        id: 'res-dev', idempotency_key: 'kw-4', estado: ESTADOS.PAGADA, bloqueado_hasta: null,
    }));
    pagoMP = { status: 'refunded', external_reference: 'res-dev', preference_id: 'pref_d', transaction_amount: 100000, currency_id: 'ARS' };

    const r = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=555666', 'w-dev'), env });
    assert.equal(r.status, 200);
    assert.equal((await store.obtenerPorId(env.D1, 'res-dev')).estado, ESTADOS.CANCELADA);
});

test('webhook con conflicto de disponibilidad: NO pasa a pagada (resolución manual)', async () => {
    const env = envCon();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-c1', idempotency_key: 'kw-5' }));
    await store.crearReserva(env.D1, reservaEjemplo({
        id: 'res-c2', idempotency_key: 'kw-6', estado: ESTADOS.PAGADA, bloqueado_hasta: null,
    }));
    pagoMP = { status: 'approved', external_reference: 'res-c1', preference_id: 'pref_c', transaction_amount: 100000, currency_id: 'ARS' };

    const r = await webhook({ request: getFirmado('/api/mp-webhook?type=payment&data.id=777888', 'w-conf'), env });
    assert.equal(r.status, 200);
    const fila = await store.obtenerPorId(env.D1, 'res-c1');
    assert.equal(fila.estado, ESTADOS.PENDIENTE, 'no se puebla encima de la otra pagada');
    const minimo = new Date(Date.now() + 47 * 3_600_000).toISOString();
    assert.ok(fila.bloqueado_hasta >= minimo, 'bloqueo extendido para revisión manual');
    assert.equal(fetches.filter((f) => f.url.includes('make.example')).length, 0, 'sin email en conflicto');
});

test('webhook con secreto: exige firma válida (403 si no coincide)', async () => {
    const secreto = 'secreto-mp-de-prueba';
    const env = envCon({ secreto });
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-firm', idempotency_key: 'kw-7' }));
    pagoMP = { status: 'approved', external_reference: 'res-firm', preference_id: 'pref_f', transaction_amount: 100000, currency_id: 'ARS' };

    const ts = String(Math.floor(Date.now() / 1000));
    const dataId = '777001';
    const requestId = 'req-9';
    const ruta = `/api/mp-webhook?type=payment&data.id=${dataId}`;

    // Sin firma → 403 y nada procesado
    const sinFirma = await webhook({ request: get(ruta, 'w-f0'), env });
    assert.equal(sinFirma.status, 403);
    assert.equal((await store.obtenerPorId(env.D1, 'res-firm')).estado, ESTADOS.PENDIENTE);

    // Firma inválida → 403
    const mala = await webhook({
        request: get(ruta, 'w-f1', {
            'x-signature': `ts=${ts},v1=${'0'.repeat(64)}`,
            'x-request-id': requestId,
        }),
        env,
    });
    assert.equal(mala.status, 403);
    assert.equal((await store.obtenerPorId(env.D1, 'res-firm')).estado, ESTADOS.PENDIENTE);

    // Firma válida (HMAC sobre el manifest documentado) → procesa
    const hmac = createHmac('sha256', secreto)
        .update(`id:${dataId};request-id:${requestId};ts:${ts};`)
        .digest('hex');
    const buena = await webhook({
        request: get(ruta, 'w-f2', {
            'x-signature': `ts=${ts},v1=${hmac}`,
            'x-request-id': requestId,
        }),
        env,
    });
    assert.equal(buena.status, 200);
    assert.equal((await store.obtenerPorId(env.D1, 'res-firm')).estado, ESTADOS.PAGADA);
});

test('webhook sin secreto configurado: rechaza (fail-closed) y no procesa', async () => {
    const env = envCon({ secreto: null });
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-sf', idempotency_key: 'kw-8' }));
    pagoMP = { status: 'approved', external_reference: 'res-sf', preference_id: 'pref_sf', transaction_amount: 100000, currency_id: 'ARS' };

    const r = await webhook({ request: get('/api/mp-webhook?type=payment&data.id=990011', 'w-sf'), env });
    assert.equal(r.status, 503);
    assert.equal((await store.obtenerPorId(env.D1, 'res-sf')).estado, ESTADOS.PENDIENTE, 'no se marca como pagada');
    assert.equal(fetches.filter((f) => f.url.includes('/v1/payments/')).length, 0, 'no consulta a MP');
});

test('las respuestas de los endpoints de reservas jamás exponen tecnología', async () => {
    const env = envCon({ d1: false });
    const casos = [
        ['availability sin base', await disponibilidad({ request: get('/api/availability?checkin=2026-12-10&checkout=2026-12-15', 'tec-1'), env })],
        ['reserve sin base', await reservar({ request: post('/api/reserve', payload(), 'tec-2'), env })],
        ['reserve inválido', await reservar({ request: post('/api/reserve', { nombre: '123' }, 'tec-3'), env })],
        ['webhook no-op', await webhook({ request: getFirmado('/api/mp-webhook?type=payment', 'tec-4'), env })],
    ];
    for (const [descripcion, r] of casos) {
        const texto = await r.text();
        assert.ok(!TECHOLOGIA.test(texto), `${descripcion}: filtra tecnología → ${texto}`);
        assert.equal(r.headers.get('Cache-Control'), 'no-store', `${descripcion}: sin no-store`);
    }
});

// ------------------------------------------------------------
// Panel admin: acceso + CRUD de tarifas
// ------------------------------------------------------------

const adminEnv = () => {
    const env = envCon();
    env.ADMIN_TOKEN = 'tok-admin-test';
    return env;
};

test('POST /api/admin/tarifas crea la tarifa con prioridad (regresión del INSERT)', async () => {
    const env = adminEnv();
    const r = await admin({
        request: post('/api/admin/tarifas', {
            id: 't-api',
            fecha_desde: '2026-12-20',
            fecha_hasta: '2027-02-28',
            precio_noche: 99000,
            noches_minimas: 3,
            pct_sena: 50,
            prioridad: 1,
            activa: 1,
        }, '10.0.0.1', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(r.status, 200, 'el alta de tarifa no debe fallar');
    const cuerpo = await r.json();
    assert.equal(cuerpo.ok, true);
    assert.equal(cuerpo.tarifa.prioridad, 1);

    const filas = await store.listarTarifas(env.D1);
    assert.equal(filas.length, 1, 'quedó persistida');
    assert.equal(filas[0].prioridad, 1, 'prioridad se guardó en la fila');

    const baja = await admin({
        request: new Request('https://alvear.test/api/admin/tarifas/t-api', {
            method: 'DELETE',
            headers: { 'cf-connecting-ip': '10.0.0.1', Authorization: 'Bearer tok-admin-test' },
        }),
        env,
    });
    assert.equal(baja.status, 200);
    assert.equal((await store.listarTarifas(env.D1)).length, 0);
});

test('panel admin: sin credenciales responde 403 (nunca 200)', async () => {
    const env = adminEnv();
    for (const ruta of ['/api/admin/reservas', '/api/admin/tarifas', '/api/admin/bloqueos']) {
        const r = await admin({ request: get(ruta, '10.0.0.2'), env });
        assert.equal(r.status, 403, `${ruta} sin clave debe ser 403`);
    }
});

test('panel admin: token correcto lista reservas (200)', async () => {
    const env = adminEnv();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-adm', idempotency_key: 'ka-1' }));
    const r = await admin({
        request: get('/api/admin/reservas', '10.0.0.3', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(r.status, 200);
    const cuerpo = await r.json();
    assert.equal(cuerpo.ok, true);
    assert.equal(cuerpo.reservas.length, 1);
    assert.equal(cuerpo.reservas[0].id, 'res-adm');
});

test('panel admin: token equivocado responde 403', async () => {
    const env = adminEnv();
    const r = await admin({
        request: get('/api/admin/reservas', '10.0.0.4', { Authorization: 'Bearer token-malo' }),
        env,
    });
    assert.equal(r.status, 403);
});

test('panel admin: cambia estado pendiente → pagada y rechaza estados inválidos', async () => {
    const env = adminEnv();
    await store.initEsquema(env.D1);
    await store.crearReserva(env.D1, reservaEjemplo({ id: 'res-est', idempotency_key: 'ke-1' }));

    const mala = await admin({
        request: post('/api/admin/reservas/res-est/estado', { estado: 'inventado' }, '10.0.0.5', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(mala.status, 422, 'estado inválido → 422');

    const r = await admin({
        request: post('/api/admin/reservas/res-est/estado', { estado: 'pagada' }, '10.0.0.5', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(r.status, 200);
    assert.equal((await store.obtenerPorId(env.D1, 'res-est')).estado, ESTADOS.PAGADA);
});

test('panel admin: cambiar estado de una reserva inexistente → 404', async () => {
    const env = adminEnv();
    await store.initEsquema(env.D1);
    const r = await admin({
        request: post('/api/admin/reservas/no-existe/estado', { estado: 'pagada' }, '10.0.0.6', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(r.status, 404);
});

test('panel admin: el header de Cloudflare Access se ignora aunque el correo esté en ADMIN_EMAILS', async () => {
    const env = adminEnv();
    env.ADMIN_EMAILS = 'duena@alvear.test,  equipo@alvear.test';
    for (const [i, correo] of ['equipo@alvear.test', 'intruso@ejemplo.com'].entries()) {
        const r = await admin({
            request: get('/api/admin/reservas', `10.0.0.${7 + i}`, {
                'cf-access-authenticated-user-email': correo,
            }),
            env,
        });
        assert.equal(r.status, 403, `el header manipulable no autentica (${correo})`);
    }
});

test('panel admin: el token se compara completo (prefijos y longitudes distintas no valen)', async () => {
    const env = adminEnv();
    const variantes = [
        'tok-admin-tes',
        'tok-admin-testX',
        'tok_admin_test',
        'TOK-ADMIN-TEST',
    ];
    for (const [i, token] of variantes.entries()) {
        const r = await admin({
            request: get('/api/admin/reservas', `10.0.1.${i}`, { Authorization: `Bearer ${token}` }),
            env,
        });
        assert.equal(r.status, 403, `"${token}" no debe abrir el panel`);
    }

    const buena = await admin({
        request: get('/api/admin/reservas', '10.0.1.9', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(buena.status, 200, 'el token exacto sigue entrando');
});

test('panel admin: sin ADMIN_TOKEN configurado el Bearer no abre nada (falla cerrado)', async () => {
    const env = envCon();
    const r = await admin({
        request: get('/api/admin/reservas', '10.0.1.20', { Authorization: 'Bearer cualquiera' }),
        env,
    });
    assert.equal(r.status, 403);
});

test('GET /api/tarifas: solo activas, con prioridad y ordenadas por prioridad', async () => {
    const env = envCon();
    await cargarTarifa(env); // t1 (prioridad 0 por defecto)
    const alta = new Date().toISOString();
    await env.D1.prepare(
        `INSERT INTO tarifas (id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind('t2', '2026-12-01', '2026-12-31', 120000, 3, 50, 2, 1, alta).run();
    await env.D1.prepare(
        `INSERT INTO tarifas (id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind('t3-inactiva', '2026-12-01', '2026-12-31', 999999, 1, 100, 9, 0, alta).run();

    const r = await tarifasPublicas({ request: get('/api/tarifas', '10.9.0.1'), env });
    assert.equal(r.status, 200);
    const { tarifas } = await r.json();
    assert.deepEqual(tarifas.map((t) => t.id), ['t2', 't1']);
    assert.equal(tarifas[0].prioridad, 2);
    assert.ok(tarifas.every((t) => t.activa === 1), 'no se exponen tarifas inactivas');
});

test('panel admin: PUT actualiza la prioridad de una tarifa', async () => {
    const env = adminEnv();
    const creada = await admin({
        request: post('/api/admin/tarifas', {
            id: 't-pri',
            fecha_desde: '2027-01-01',
            fecha_hasta: '2027-01-31',
            precio_noche: 80000,
            noches_minimas: 2,
            pct_sena: 30,
            prioridad: 0,
            activa: 1,
        }, '10.0.2.1', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(creada.status, 200);

    const r = await admin({
        request: put('/api/admin/tarifas/t-pri', { prioridad: 3 }, '10.0.2.2', {
            Authorization: 'Bearer tok-admin-test',
        }),
        env,
    });
    assert.equal(r.status, 200);
    const filas = await store.listarTarifas(env.D1);
    assert.equal(filas.find((t) => t.id === 't-pri').prioridad, 3);
});

test('panel admin: rechaza tarifas con rango invertido o precio inválido (422)', async () => {
    const env = adminEnv();
    const invertida = await admin({
        request: post('/api/admin/tarifas', {
            id: 't-mala',
            fecha_desde: '2027-02-01',
            fecha_hasta: '2027-01-01',
            precio_noche: 80000,
        }, '10.0.3.1', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(invertida.status, 422);

    const precioCero = await admin({
        request: post('/api/admin/tarifas', {
            id: 't-mala-2',
            fecha_desde: '2027-01-01',
            fecha_hasta: '2027-02-01',
            precio_noche: 0,
        }, '10.0.3.2', { Authorization: 'Bearer tok-admin-test' }),
        env,
    });
    assert.equal(precioCero.status, 422);
});
