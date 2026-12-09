// ============================================================
// tests/lead-core.test.js — validación estricta del lead (server-side)
// node --test tests/lead-core.test.js
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    validarLead,
    hoyEnNegocio,
    esFechaValida,
    nochesEntre,
    sumarDias,
    sanitizarCampo,
    chequearRateLimit,
    claveRateLimit,
    resetearRateLimitMemoria,
    MAX_NOCHES,
} from '../lib/lead-core.js';
import { asuntoParaGrupo, cuerpoParaGrupo } from '../lib/email-grupos.js';

const HOY = '2026-11-13';

const base = (sobrescribir = {}) => ({
    nombre: 'Vanesa Larroza',
    correo: 'vanesa@ejemplo.com',
    checkin: '2026-12-01',
    checkout: '2026-12-05',
    personas: 2,
    consent: true,
    ...sobrescribir,
});

test('payload válido pasa y devuelve valor saneado', () => {
    const r = validarLead(base(), { hoy: HOY });
    assert.equal(r.ok, true);
    assert.equal(r.valor.noches, 4);
    assert.equal(r.valor.consent, true);
    assert.equal(r.valor.origen, 'Presupuesto Web Alvear');
    assert.equal(r.valor.personas_texto, '2', 'espejo texto para filtros de Make');
    assert.equal(r.valor.grupo, 'estandar');
});

test('nombre inválido (números) rechaza', () => {
    const r = validarLead(base({ nombre: 'Juan123' }), { hoy: HOY });
    assert.equal(r.ok, false);
    assert.ok(r.errores.some((e) => e.includes('Nombre')));
});

test('correo inválido rechaza', () => {
    const r = validarLead(base({ correo: 'no-es-correo' }), { hoy: HOY });
    assert.equal(r.ok, false);
});

test('checkout anterior al checkin rechaza', () => {
    const r = validarLead(base({ checkin: '2026-12-05', checkout: '2026-12-01' }), { hoy: HOY });
    assert.equal(r.ok, false);
    assert.ok(r.errores.some((e) => e.includes('egreso')));
});

test('mismo día checkin/checkout rechaza (0 noches)', () => {
    const r = validarLead(base({ checkout: '2026-12-01' }), { hoy: HOY });
    assert.equal(r.ok, false);
});

test('checkin en el pasado rechaza', () => {
    const r = validarLead(base({ checkin: '2026-11-01', checkout: '2026-11-05' }), { hoy: HOY });
    assert.equal(r.ok, false);
    assert.ok(r.errores.some((e) => e.includes('pasada')));
});

test('hoy mismo como checkin está permitido', () => {
    const r = validarLead(base({ checkin: HOY, checkout: sumarDias(HOY, 2) }), { hoy: HOY });
    assert.equal(r.ok, true);
});

test('estadía mayor a MAX_NOCHES rechaza', () => {
    const r = validarLead(
        base({ checkin: HOY, checkout: sumarDias(HOY, MAX_NOCHES + 1) }),
        { hoy: HOY },
    );
    assert.equal(r.ok, false);
});

test('reserva con más de un año de anticipación rechaza', () => {
    const r = validarLead(
        base({ checkin: sumarDias(HOY, 400), checkout: sumarDias(HOY, 403) }),
        { hoy: HOY },
    );
    assert.equal(r.ok, false);
});

test('personas fuera de rango rechaza', () => {
    assert.equal(validarLead(base({ personas: 0 }), { hoy: HOY }).ok, false);
    assert.equal(validarLead(base({ personas: 11 }), { hoy: HOY }).ok, false);
    assert.equal(validarLead(base({ personas: '2' }), { hoy: HOY }).ok, true);
    assert.equal(validarLead(base({ personas: 'abc' }), { hoy: HOY }).ok, false);
});

test('sin consentimiento rechaza', () => {
    const r = validarLead(base({ consent: false }), { hoy: HOY });
    assert.equal(r.ok, false);
    assert.ok(r.errores.some((e) => e.includes('consentimiento')));
});

test('honeypot disparado → ok:true + honeypot:true y sin valor (no se reenvía)', () => {
    const r = validarLead(base({ empresa: 'BotSpam SRL' }), { hoy: HOY });
    assert.equal(r.ok, true);
    assert.equal(r.honeypot, true);
    assert.equal(r.valor, null);
});

test('idempotency_key: UUID válido aceptado, basura rechazada', () => {
    const uuid = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    assert.equal(validarLead(base({ idempotency_key: uuid }), { hoy: HOY }).ok, true);
    assert.equal(validarLead(base({ idempotency_key: 'DROP TABLE' }), { hoy: HOY }).ok, false);
});

test('utm sucio se descarta, limpio se conserva', () => {
    const r = validarLead(base({ utm_source: 'instagram', utm_medium: 'paid <script>' }), { hoy: HOY });
    assert.equal(r.ok, true);
    assert.equal(r.valor.utm.source, 'instagram');
    assert.equal(r.valor.utm.medium, undefined);
});

test('payload no-objeto rechaza', () => {
    assert.equal(validarLead(null, { hoy: HOY }).ok, false);
    assert.equal(validarLead('hola', { hoy: HOY }).ok, false);
    assert.equal(validarLead([], { hoy: HOY }).ok, false);
});

test('hoyEnNegocio usa timezone de Argentina (bug 21:00–24:00 UTC)', () => {
    // 2026-11-14 02:00 ART = 2026-11-14 05:00 UTC → sigue siendo el 14;
    // 2026-11-14 23:00 ART = 2026-11-15 02:00 UTC → en ART sigue siendo el 14.
    const madrugada = new Date('2026-11-14T05:00:00Z');
    assert.equal(hoyEnNegocio('America/Argentina/Buenos_Aires', madrugada), '2026-11-14');
    const noche = new Date('2026-11-15T02:00:00Z');
    assert.equal(hoyEnNegocio('America/Argentina/Buenos_Aires', noche), '2026-11-14');
    // UTC diría '2026-11-15' → ese es el bug que estamos cerrando.
    assert.equal(noche.toISOString().slice(0, 10), '2026-11-15');
});

test('esFechaValida rechaza fechas imposibles', () => {
    assert.equal(esFechaValida('2026-02-31'), false);
    assert.equal(esFechaValida('2026-13-01'), false);
    assert.equal(esFechaValida('2026-12-01'), true);
    assert.equal(esFechaValida('01-12-2026'), false);
});

test('nochesEntre y sumarDias son consistentes', () => {
    assert.equal(nochesEntre('2026-12-31', '2027-01-01'), 1);
    assert.equal(sumarDias('2026-12-31', 1), '2027-01-01');
    assert.equal(sumarDias('2026-02-28', 1), '2026-03-01');
});

test('sanitizarCampo recorta y filtra', () => {
    assert.equal(sanitizarCampo('  ok  '), 'ok');
    assert.equal(sanitizarCampo(123), '');
    assert.equal(sanitizarCampo('x'.repeat(500)).length, 120);
});

test('rate limit: permite hasta el límite y después bloquea (KV simulada)', async () => {
    const store = new Map();
    const kv = {
        get: async (k) => store.get(k) ?? null,
        put: async (k, v) => store.set(k, v),
    };
    for (let i = 0; i < 3; i += 1) {
        const r = await chequearRateLimit(kv, 'ip-test', 3, 600);
        assert.equal(r.permitido, true);
    }
    const bloqueado = await chequearRateLimit(kv, 'ip-test', 3, 600);
    assert.equal(bloqueado.permitido, false);
});

test('rate limit sin binding KV usa memoria local: nunca queda ilimitado', async () => {
    resetearRateLimitMemoria();
    const r1 = await chequearRateLimit(undefined, 'sin-kv', 2, 600);
    const r2 = await chequearRateLimit(undefined, 'sin-kv', 2, 600);
    const r3 = await chequearRateLimit(undefined, 'sin-kv', 2, 600);
    assert.equal(r1.permitido, true);
    assert.equal(r2.permitido, true);
    assert.equal(r3.permitido, false, 'sin KV debe limitar igual (memoria local)');

    // Claves distintas no se pisan entre sí.
    const otra = await chequearRateLimit(undefined, 'otra-ip', 2, 600);
    assert.equal(otra.permitido, true);
    resetearRateLimitMemoria();
});

test('rate limit: si KV falla no queda ilimitado (usa memoria local)', async () => {
    resetearRateLimitMemoria();
    const kvRota = {
        get: async () => { throw new Error('KV caída'); },
        put: async () => { throw new Error('KV caída'); },
    };
    for (let i = 0; i < 2; i += 1) {
        const r = await chequearRateLimit(kvRota, 'kv-rota', 2, 600);
        assert.equal(r.permitido, true);
    }
    const bloqueado = await chequearRateLimit(kvRota, 'kv-rota', 2, 600);
    assert.equal(bloqueado.permitido, false, 'la caída de KV no puede abrir el límite');
    resetearRateLimitMemoria();
});

test('rate limit: la clave deriva un hash con sal y nunca contiene la IP', async () => {
    const ip = '203.0.113.9';
    const clave = await claveRateLimit('sal-de-prueba', ip);
    assert.match(clave, /^[0-9a-f]{64}$/, 'debe ser SHA-256 hexadecimal');
    assert.ok(!clave.includes(ip), 'no debe exponer la IP en claro');
    const conOtraSal = await claveRateLimit('otra-sal', ip);
    assert.notEqual(clave, conOtraSal, 'la sal cambia el hash');
    const sinSal = await claveRateLimit(undefined, ip);
    assert.match(sinSal, /^[0-9a-f]{64}$/, 'sin RATE_SALT igual hashea');
});

test('email de grupo: asunto y cuerpo según grupo, con datos dinámicos', () => {
    const base = { nombre: 'Juana', checkin: '2027-11-18', checkout: '2027-11-24', personas: 6, grupo: 'mayor3' };
    assert.equal(asuntoParaGrupo('mayor3'), 'Sobre tu solicitud · Alvear Home');
    assert.equal(asuntoParaGrupo('3'), 'Tu solicitud para 3 personas · Alvear Home');
    assert.equal(asuntoParaGrupo('estandar'), '');

    const mayor = cuerpoParaGrupo(base);
    assert.ok(mayor.includes('Juana') && mayor.includes('2027-11-18') && mayor.includes('>6<'), 'dinámicos presentes');
    assert.ok(mayor.includes('mensaje honesto') || mayor.includes('Mensaje honesto'));
    assert.ok(!mayor.includes('{{'), 'sin variables sin resolver');

    const tres = cuerpoParaGrupo({ ...base, personas: 3, grupo: '3' });
    assert.ok(tres.includes('colch') && tres.includes('wa.me/5491126311635'));
    assert.equal(cuerpoParaGrupo({ ...base, grupo: 'estandar' }), '');
});
