import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import { onRequest as admin } from '../functions/api/admin/[[path]].js';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { PBKDF2_ITERACIONES } from '../lib/admin-auth.js';
import { crearD1 } from './helpers/sqlite-d1.js';
import { resetearRateLimitMemoria } from '../lib/lead-core.js';

function envCon() {
    const env = { RATE_KV: undefined, D1: crearD1() };
    env.ADMIN_TOKEN = 'tok-admin-test';
    env.SESSION_SECRET = 'secreto-de-prueba-123';
    return env;
}

function hashDe(clave) {
    const salt = randomBytes(16);
    const hash = pbkdf2Sync(clave, salt, PBKDF2_ITERACIONES, 32, 'sha256');
    return `pbkdf2$${PBKDF2_ITERACIONES}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function get(ruta, ip, headers = {}) {
    return new Request(`https://alvear.test${ruta}`, {
        headers: { 'cf-connecting-ip': ip, ...headers },
    });
}

function post(ruta, body, ip, headers = {}) {
    return new Request(`https://alvear.test${ruta}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': ip,
            Origin: 'https://alvear.test',
            ...headers,
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
}

test('admin auth: login correcto devuelve cookie de sesión', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    env.ADMIN_PASSWORD_HASH = hashDe('clave-super-segura');
    const r = await admin({ request: post('/api/admin/login', { clave: 'clave-super-segura' }, '10.1.0.1'), env });
    assert.equal(r.status, 200);
    const setCookie = r.headers.get('Set-Cookie');
    assert.ok(setCookie && setCookie.includes('alvear_admin='));
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Strict'));
});

test('admin auth: login incorrecto devuelve 401 sin cookie', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    env.ADMIN_PASSWORD_HASH = hashDe('clave-super-segura');
    const r = await admin({ request: post('/api/admin/login', { clave: 'mala' }, '10.1.0.2'), env });
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('Set-Cookie'), null);
});

test('admin auth: la cookie de sesión da acceso a /tarifas', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    env.ADMIN_PASSWORD_HASH = hashDe('clave-super-segura');
    const login = await admin({ request: post('/api/admin/login', { clave: 'clave-super-segura' }, '10.1.0.3'), env });
    const setCookie = login.headers.get('Set-Cookie');
    const cookie = setCookie.split(';')[0];
    const r = await admin({ request: get('/api/admin/tarifas', '10.1.0.3', { Cookie: cookie }), env });
    assert.equal(r.status, 200);
    const cuerpo = await r.json();
    assert.equal(cuerpo.ok, true);
});

test('admin auth: cookie falsificada devuelve 403', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const r = await admin({ request: get('/api/admin/tarifas', '10.1.0.4', { Cookie: 'alvear_admin=v1.aaaa.bbbb' }), env });
    assert.equal(r.status, 403);
});

test('admin auth: cookie vencida devuelve 403', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const { firmarSesion } = await import('../lib/admin-auth.js');
    const token = await firmarSesion({ sub: 'admin', iat: 1, exp: 1 }, env.SESSION_SECRET);
    const r = await admin({ request: get('/api/admin/tarifas', '10.1.0.5', { Cookie: `alvear_admin=${token}` }), env });
    assert.equal(r.status, 403);
});

test('admin auth: Origin distinto devuelve 403 en mutaciones', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const r = await admin({
        request: post('/api/admin/tarifas', { id: 'x', fecha_desde: '2026-12-01', fecha_hasta: '2026-12-02', precio_noche: 10 }, '10.1.0.6', {
            Authorization: 'Bearer tok-admin-test',
            Origin: 'https://evil.example',
        }),
        env,
    });
    assert.equal(r.status, 403);
});

test('admin auth: mutación sin Origin ni Bearer devuelve 403', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const sinOrigin = new Request('https://alvear.test/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.1.0.11' },
        body: JSON.stringify({ clave: 'cualquiera' }),
    });
    const r = await admin({ request: sinOrigin, env });
    assert.equal(r.status, 403);
});

test('admin auth: mutación con Bearer y sin Origin se permite (server-to-server)', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const conBearer = new Request('https://alvear.test/api/admin/tarifas', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'cf-connecting-ip': '10.1.0.12',
            Authorization: 'Bearer tok-admin-test',
        },
        body: JSON.stringify({ id: 'sin-origin', fecha_desde: '2026-12-01', fecha_hasta: '2026-12-02', precio_noche: 10 }),
    });
    const r = await admin({ request: conBearer, env });
    assert.notEqual(r.status, 403);
});

test('admin auth: falla cerrado sin ninguna clave configurada', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    delete env.SESSION_SECRET;
    delete env.ADMIN_TOKEN;
    delete env.ADMIN_PASSWORD;
    delete env.ADMIN_PASSWORD_HASH;
    const r = await admin({ request: post('/api/admin/login', { clave: 'cualquiera' }, '10.1.0.7'), env });
    assert.equal(r.status, 401);
});

test('admin auth: hash PBKDF2 funciona como clave', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const salt = randomBytes(16);
    const hash = pbkdf2Sync('clave-hash', salt, PBKDF2_ITERACIONES, 32, 'sha256');
    env.ADMIN_PASSWORD_HASH = `pbkdf2$${PBKDF2_ITERACIONES}$${salt.toString('hex')}$${hash.toString('hex')}`;
    const ok = await admin({ request: post('/api/admin/login', { clave: 'clave-hash' }, '10.1.0.8'), env });
    assert.equal(ok.status, 200);
    const mal = await admin({ request: post('/api/admin/login', { clave: 'otra' }, '10.1.0.9'), env });
    assert.equal(mal.status, 401);
});

test('admin auth: hash con más iteraciones que el límite de Workers devuelve 401, no 500', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const salt = randomBytes(16);
    // 210.000 es el valor que usábamos antes; Workers lo rechaza al derivar.
    const hash = pbkdf2Sync('clave-vieja', salt, 210000, 32, 'sha256');
    env.ADMIN_PASSWORD_HASH = `pbkdf2$210000$${salt.toString('hex')}$${hash.toString('hex')}`;
    const r = await admin({ request: post('/api/admin/login', { clave: 'clave-vieja' }, '10.1.0.13'), env });
    assert.equal(r.status, 401);
});

test('admin auth: generarHashClave respeta el límite de PBKDF2 de Workers', async () => {
    const { generarHashClave } = await import('../lib/admin-auth.js');
    const almacenado = await generarHashClave('clave-de-prueba');
    assert.ok(almacenado.startsWith(`pbkdf2$${PBKDF2_ITERACIONES}$`));
    assert.equal(almacenado.split('$').length, 4);
});

test('admin auth: logout borra la cookie', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    const r = await admin({ request: post('/api/admin/logout', {}, '10.1.0.10'), env });
    assert.equal(r.status, 200);
    const setCookie = r.headers.get('Set-Cookie');
    assert.ok(setCookie && setCookie.includes('Max-Age=0'));
});

test('admin auth: rate limit del login bloquea tras 5 intentos', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    env.ADMIN_PASSWORD_HASH = hashDe('clave-super-segura');
    for (let i = 0; i < 5; i += 1) {
        await admin({ request: post('/api/admin/login', { clave: 'mala' }, '10.1.0.20'), env });
    }
    const r = await admin({ request: post('/api/admin/login', { clave: 'mala' }, '10.1.0.20'), env });
    assert.equal(r.status, 429);
});

test('admin auth: el header de Cloudflare Access ya no abre el panel', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    env.ADMIN_EMAILS = 'duena@alvear.test, equipo@alvear.test';
    const r = await admin({
        request: get('/api/admin/reservas', '10.1.0.30', {
            'cf-access-authenticated-user-email': 'duena@alvear.test',
        }),
        env,
    });
    assert.equal(r.status, 403, 'un header manipulable no puede autenticar');
});

test('admin auth: ADMIN_PASSWORD en texto plano ya no autentica', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    env.ADMIN_PASSWORD = 'clave-vieja-en-texto';
    const r = await admin({
        request: post('/api/admin/login', { clave: 'clave-vieja-en-texto' }, '10.1.0.31'),
        env,
    });
    assert.equal(r.status, 401);
});

test('admin auth: sin SESSION_SECRET no se emite cookie ni se aceptan sesiones', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    delete env.SESSION_SECRET;
    env.ADMIN_PASSWORD_HASH = hashDe('clave-super-segura');

    const login = await admin({
        request: post('/api/admin/login', { clave: 'clave-super-segura' }, '10.1.0.32'),
        env,
    });
    assert.equal(login.status, 503);
    assert.equal(login.headers.get('Set-Cookie'), null);

    const { firmarSesion } = await import('../lib/admin-auth.js');
    const token = await firmarSesion(
        { sub: 'admin', iat: 1, exp: Math.floor(Date.now() / 1000) + 3600 },
        env.ADMIN_TOKEN,
    );
    const acceso = await admin({
        request: get('/api/admin/tarifas', '10.1.0.33', { Cookie: `alvear_admin=${token}` }),
        env,
    });
    assert.equal(acceso.status, 403, 'ADMIN_TOKEN no puede firmar sesiones');
});

test('admin auth: si KV falla, el rate limit cae a memoria y sigue bloqueando', async () => {
    resetearRateLimitMemoria();
    const env = envCon();
    env.RATE_KV = {
        get: async () => { throw new Error('KV caída'); },
        put: async () => { throw new Error('KV caída'); },
    };
    env.ADMIN_PASSWORD_HASH = hashDe('clave-super-segura');
    for (let i = 0; i < 5; i += 1) {
        await admin({ request: post('/api/admin/login', { clave: 'mala' }, '10.1.0.40'), env });
    }
    const r = await admin({ request: post('/api/admin/login', { clave: 'mala' }, '10.1.0.40'), env });
    assert.equal(r.status, 429, 'KV caída no debe dejar el login ilimitado');
});
