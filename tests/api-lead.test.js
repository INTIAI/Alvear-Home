// ============================================================
// tests/api-lead.test.js — endurecimiento de /api/lead
// Hermético: Request/Response de Node, sin red, sin servicios
// externos. Verifica que el endpoint no filtre tecnología ni
// detalle interno y que limite intentos siempre.
// node --test tests/api-lead.test.js
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { onRequest } from '../functions/api/lead.js';
import {
    hoyEnNegocio,
    sumarDias,
    resetearRateLimitMemoria,
} from '../lib/lead-core.js';

// URL inválida a propósito: el adapter la rechaza SIN tocar la red.
const ENV = {
    MAKE_WEBHOOK_URL: 'no-es-una-url',
    MAKE_WEBHOOK_TOKEN: 'token-de-prueba',
    RATE_KV: undefined, // fuerza el rate limit en memoria local
};

const pedir = (body, ip, method = 'POST') =>
    new Request('https://example.test/api/lead', {
        method,
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
        body: method === 'POST'
            ? (typeof body === 'string' ? body : JSON.stringify(body))
            : undefined,
    });

const invocar = (body, ip = '10.0.0.1', method = 'POST') =>
    onRequest({ request: pedir(body, ip, method), env: ENV });

const payloadValido = () => {
    const checkin = sumarDias(hoyEnNegocio(), 30);
    return {
        nombre: 'Vanesa Larroza',
        correo: 'vanesa@ejemplo.com',
        checkin,
        checkout: sumarDias(checkin, 4),
        personas: 2,
        consent: true,
    };
};

// Nada de esto puede aparecer jamás en una respuesta al cliente.
const TECHOLOGIA = /cloudflare|wrangler|workers|d1\b|rate_kv|make_webhook|webhook|hook\.|make\.com|typeerror|referenceerror|stack|at\s+\w+\s*\(/i;

test('las respuestas jamás exponen tecnología ni detalle interno', async () => {
    resetearRateLimitMemoria();
    const casos = [
        ['basura que no es JSON', 'esto no es json', '91.1.1.1'],
        ['payload vacío', {}, '91.1.1.2'],
        ['payload inválido', { nombre: '123', correo: 'x' }, '91.1.1.3'],
        ['honeypot', { ...payloadValido(), empresa: 'Bots S.A.' }, '91.1.1.4'],
        ['hacia el servicio externo caído', payloadValido(), '91.1.1.5'],
    ];
    for (const [descripcion, body, ip] of casos) {
        const r = await invocar(body, ip);
        const texto = await r.text();
        assert.ok(
            !TECHOLOGIA.test(texto),
            `${descripcion}: la respuesta filtra tecnología o detalle interno → ${texto}`,
        );
        assert.ok(r.headers.get('Cache-Control') === 'no-store', `${descripcion}: sin no-store`);
    }
});

test('método no permitido: 405 con mensaje genérico', async () => {
    resetearRateLimitMemoria();
    const r = await invocar(null, '91.2.1.1', 'GET');
    assert.equal(r.status, 405);
    assert.equal(r.headers.get('Allow'), 'POST');
    const cuerpo = await r.json();
    assert.equal(cuerpo.ok, false);
    assert.ok(typeof cuerpo.error === 'string' && cuerpo.error.length > 10);
    // Genérico: no revela qué método se esperaba ni implementación.
    assert.ok(!/método|method|POST/i.test(cuerpo.error), 'el 405 delata el contrato del endpoint');
});

test('límite de intentos: el 6º request del mismo IP recibe 429 + Retry-After', async () => {
    resetearRateLimitMemoria();
    const ip = '91.3.1.1';
    for (let i = 0; i < 5; i += 1) {
        const r = await invocar('basura-json', ip);
        assert.notEqual(r.status, 429, `intento ${i + 1} no debería estar bloqueado`);
    }
    const bloqueado = await invocar('basura-json', ip);
    assert.equal(bloqueado.status, 429);
    assert.equal(bloqueado.headers.get('Retry-After'), '600');
    const cuerpo = await bloqueado.json();
    assert.equal(cuerpo.ok, false);
    assert.ok(typeof cuerpo.error === 'string');
});

test('JSON inválido: 400 con respuesta opaca (no dice qué falló)', async () => {
    resetearRateLimitMemoria();
    const r = await invocar('{corrupto', '91.4.1.1');
    assert.equal(r.status, 400);
    const cuerpo = await r.json();
    assert.ok(!/json|parse|syntax/i.test(cuerpo.error), 'el 400 delata el formato esperado');
});

test('honeypot: falso éxito sin tocar la red', async () => {
    resetearRateLimitMemoria();
    const r = await invocar({ ...payloadValido(), empresa: 'Bot malicioso' }, '91.5.1.1');
    assert.equal(r.status, 200);
    const cuerpo = await r.json();
    assert.equal(cuerpo.ok, true);
});

test('servicio externo caído: 502 genérico (fallback a WhatsApp)', async () => {
    resetearRateLimitMemoria();
    const r = await invocar(payloadValido(), '91.6.1.1');
    assert.equal(r.status, 502);
    const cuerpo = await r.json();
    assert.equal(cuerpo.ok, false);
    assert.ok(/WhatsApp/i.test(cuerpo.error), 'debe ofrecer el canal de fallback');
    assert.ok(!TECHOLOGIA.test(cuerpo.error));
});

test('validación estricta server-side: 422 con errores de campo', async () => {
    resetearRateLimitMemoria();
    const r = await invocar({ ...payloadValido(), nombre: 'Vanesa123', personas: 99 }, '91.7.1.1');
    assert.equal(r.status, 422);
    const cuerpo = await r.json();
    assert.equal(cuerpo.ok, false);
    assert.ok(Array.isArray(cuerpo.errores) && cuerpo.errores.length >= 2);
    assert.ok(cuerpo.errores.every((e) => typeof e === 'string'));
});

test('rechaza Origin ajeno (CSRF) sin consumir el envío', async () => {
    resetearRateLimitMemoria();
    const r = await onRequest({
        request: new Request('https://example.test/api/lead', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'cf-connecting-ip': '91.8.1.1',
                Origin: 'https://evil.example',
            },
            body: JSON.stringify(payloadValido()),
        }),
        env: ENV,
    });
    assert.equal(r.status, 403);
});

test('exige Content-Type application/json', async () => {
    resetearRateLimitMemoria();
    const r = await onRequest({
        request: new Request('https://example.test/api/lead', {
            method: 'POST',
            headers: { 'cf-connecting-ip': '91.8.2.1', 'Content-Type': 'text/plain' },
            body: JSON.stringify(payloadValido()),
        }),
        env: ENV,
    });
    assert.equal(r.status, 415);
});

test('corta por Content-Length antes de leer el cuerpo', async () => {
    resetearRateLimitMemoria();
    const cuerpo = JSON.stringify(payloadValido());
    const r = await onRequest({
        request: new Request('https://example.test/api/lead', {
            method: 'POST',
            headers: {
                'cf-connecting-ip': '91.8.3.1',
                'Content-Type': 'application/json',
                'Content-Length': String(cuerpo.length + 9000),
            },
            body: cuerpo,
        }),
        env: ENV,
    });
    assert.equal(r.status, 413);
});
