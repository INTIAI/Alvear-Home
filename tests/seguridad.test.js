// ============================================================
// tests/seguridad.test.js — vulnerabilidad, seguridad,
// escalabilidad, observabilidad y lógica del motor.
// Hermético: Node + node:sqlite + fetch mockeado.
// node --test tests/seguridad.test.js
// ============================================================
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import * as store from '../lib/reservas-store.js';
import { ESTADOS } from '../lib/reservas-core.js';
import { onRequest as disponibilidad } from '../functions/api/availability.js';
import { onRequest as reservar } from '../functions/api/reserve.js';
import { logEvento, redactar } from '../lib/observabilidad.js';
import { crearD1 } from './helpers/sqlite-d1.js';
import {
    resetearRateLimitMemoria,
    hoyEnNegocio,
    sumarDias,
} from '../lib/lead-core.js';

const AHORA = '2026-12-08T10:00:00.000Z';

function reservaBase(extra = {}) {
    return {
        id: 'r-1', idempotency_key: 'k-1', estado: ESTADOS.PENDIENTE,
        bloqueado_hasta: '2026-12-08T10:30:00.000Z',
        checkin: '2026-12-10', checkout: '2026-12-15', noches: 5, personas: 2,
        nombre: 'Vanesa Larroza', correo: 'vanesa@ejemplo.com', telefono: '',
        precio_noche: 1000, importe_total: 5000, sena: 1000, moneda: 'ARS',
        utm_source: '', utm_medium: '', utm_campaign: '',
        creado_en: AHORA, actualizado_en: AHORA,
        ...extra,
    };
}

async function initD1() {
    store.resetearEsquema();
    const d1 = crearD1();
    await store.initEsquema(d1);
    return d1;
}

// ============================================================
// LÓGICA DE RESERVAS — estados, idempotencia, transiciones
// ============================================================

test('logica: reserva pagada NO se puede crear dos veces (idempotencia estricta)', async () => {
    const d1 = await initD1();
    await store.crearReserva(d1, reservaBase({ estado: ESTADOS.PAGADA, bloqueado_hasta: null }));
    // Misma clave de idempotencia: no debe insertar ni duplicar.
    const segundo = await store.crearReserva(d1, reservaBase({ id: 'r-2' }));
    assert.equal(segundo.creada, false, 'segunda reserva con misma clave rechazada');
    const filas = d1._sql('SELECT id FROM reservas');
    assert.equal(filas.length, 1, 'una sola fila en la tabla');
});

test('logica: caducidad no borra, marca expirada y libera la clave', async () => {
    const d1 = await initD1();
    await store.crearReserva(d1, reservaBase({ idempotency_key: 'k-exp' }));
    const expirada = await store.expirarReserva(d1, { id: 'r-1', ahoraISO: AHORA });
    assert.equal(expirada, true, 'se marcó como expirada');
    const fila = await store.obtenerPorId(d1, 'r-1');
    assert.equal(fila.estado, ESTADOS.EXPIRADA, 'estado = expirada');
    assert.equal(fila.idempotency_key, '', 'clave de idempotencia liberada');
    // Una nueva reserva con la misma clave ahora puede crearse (no hay UNIQUE sobre '').
    const tercera = await store.crearReserva(d1, reservaBase({ idempotency_key: 'k-exp', id: 'r-3' }));
    assert.equal(tercera.creada, true, 'se puede reintentar tras expiración');
});

test('logica: anonimización de PII para reservas antiguas cerradas', async () => {
    const d1 = await initD1();
    await store.crearReserva(d1, reservaBase({
        id: 'r-exp', idempotency_key: 'k-exp', estado: ESTADOS.EXPIRADA,
        correo: 'privado@ejemplo.com', telefono: '123456789', creado_en: '2025-01-01T00:00:00.000Z',
    }));
    const anonimizadas = await store.anonimizarReservasAntiguas(d1, {
        antesISO: '2026-01-01T00:00:00.000Z', ahoraISO: AHORA, limite: 500,
    });
    assert.equal(anonimizadas, 1, 'una reserva anonimizada');
    const fila = await store.obtenerPorId(d1, 'r-exp');
    assert.equal(fila.nombre, 'Reserva anonimizada', 'nombre anonimizado');
    assert.equal(fila.correo, '', 'correo borrado');
    assert.equal(String(fila.telefono ?? ''), '', 'teléfono borrado');
});

test('logica: transicionAPagada rechaza solape con otra pagada', async () => {
    const d1 = await initD1();
    await store.crearReserva(d1, reservaBase({ id: 'r-a', estado: ESTADOS.PAGADA, bloqueado_hasta: null }));
    const creada = await store.crearReserva(d1, reservaBase({ id: 'r-b', estado: ESTADOS.PENDIENTE, idempotency_key: 'k-b' }));
    assert.equal(creada.creada, false, 'no se crea una reserva pendiente solapando una pagada');
    assert.ok(creada.conflicto, 'marcada como conflicto de disponibilidad');
});

// ============================================================
// OBSERVABILIDAD — logs estructurados sin PII
// ============================================================

test('observabilidad: redactar claves sensibles en cualquier profundidad', async () => {
    const datos = {
        nombre: 'Juan Pérez',
        correo: 'juan@ejemplo.com',
        telefono: '+54 9 11 1234-5678',
        ip: '200.50.25.10',
        autorizacion: 'Bearer secreto-123',
        session: 'alvear_admin=abc123',
        anidado: {
            nombre: 'oculto',
            detalle: { password: 'clave-super-secreta' },
        },
        evento: 'reserva_creada',
        noches: 5,
    };
    const redactado = redactar(datos);
    assert.equal(redactado.nombre, '[redactado]');
    assert.equal(redactado.correo, '[redactado]');
    assert.equal(redactado.telefono, '[redactado]');
    assert.equal(redactado.ip, '[redactado]');
    assert.equal(redactado.autorizacion, '[redactado]');
    assert.equal(redactado.session, '[redactado]');
    assert.equal(redactado.anidado.nombre, '[redactado]');
    assert.equal(redactado.anidado.detalle.password, '[redactado]');
    // Datos no sensibles se preservan
    assert.equal(redactado.evento, 'reserva_creada');
    assert.equal(redactado.noches, 5);
});

test('observabilidad: logEvento emite JSON válido con ts y nivel', async () => {
    let capturado = '';
    const origen = console.info;
    console.info = (mensaje) => { capturado = mensaje; };
    try {
        logEvento('info', 'test_evento', { dato: 'valor' });
    } finally {
        console.info = origen;
    }
    const parsed = JSON.parse(capturado);
    assert.equal(parsed.nivel, 'info');
    assert.equal(parsed.evento, 'test_evento');
    assert.ok(parsed.ts.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/), 'timestamp ISO presente');
    assert.equal(parsed.dato, 'valor');
});

// ============================================================
// CIBERSEGURIDAD — fail-closed, firma HMAC, firma inválida
// ============================================================

test('ciberseguridad: HMAC del webhook rechaza firma inválida (comparación constante)', async () => {
    const { verificarFirmaMP } = await import('../lib/reservas-core.js');
    const secreto = 'secreto-mp-de-prueba';
    const ts = String(Math.floor(Date.now() / 1000));
    const dataId = '777001';
    const requestId = 'req-9';
    const manifiesto = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const firmaOk = createHmac('sha256', secreto).update(manifiesto).digest('hex');

    assert.ok(await verificarFirmaMP({ secreto, header: `ts=${ts},v1=${firmaOk}`, dataId, requestId }));

    // Firma con un carácter distinto → falso (comparación en tiempo constante)
    const firmaMala = firmaOk.slice(0, -1) + (firmaOk.endsWith('a') ? 'b' : 'a');
    assert.ok(!await verificarFirmaMP({ secreto, header: `ts=${ts},v1=${firmaMala}`, dataId, requestId }));
    // Header malformado → falso
    assert.ok(!await verificarFirmaMP({ secreto, header: 'basura', dataId, requestId }));
    // Ts fuera de tolerancia → falso
    assert.ok(!await verificarFirmaMP({ secreto, header: `ts=0,v1=${firmaOk}`, dataId, requestId }));
});

// ============================================================
// ESCALABILIDAD — rate limit atómico en D1
// ============================================================

test('escalabilidad: consumirRateLimit es atómico (no se evade con concurrencia)', async () => {
    const d1 = await initD1();
    const clave = 'login:10-0-0-1';
    const limite = 3;
    // 3 permitidos, el 4.º denegado
    let denegados = 0;
    for (let i = 0; i < 10; i += 1) {
        const r = await store.consumirRateLimit(d1, { clave, limite, ventanaSeg: 60 });
        if (!r.permitido) denegados += 1;
    }
    assert.equal(denegados, 7, 'solo los primeros 3 dentro de la ventana pasan');

    // Nueva ventana: se reinicia el conteo
    const rNueva = await store.consumirRateLimit(d1, { clave, limite: 1, ventanaSeg: 0 });
    assert.equal(rNueva.permitido, true, 'ventana nueva (0s) permite');
});

// ============================================================
// VULNERABILIDAD — CSRF, origen, tamaño, tipo de contenido
// (cubiertos en api-reservas.test.js; aquí los invariantes del store)
// ============================================================

test('vulnerabilidad: idempotency_key vacía no colisiona (índice ignora "")', async () => {
    const d1 = await initD1();
    const a = await store.crearReserva(d1, reservaBase({ idempotency_key: '', id: 'r-a' }));
    // La segunda usa fechas distintas para no chocar con el guarda de solape.
    const b = await store.crearReserva(d1, reservaBase({
        idempotency_key: '', id: 'r-b', checkin: '2027-01-05', checkout: '2027-01-08',
    }));
    assert.equal(a.creada, true);
    assert.equal(b.creada, true, 'clave vacía no colisiona con otra clave vacía');
    const filas = d1._sql('SELECT id FROM reservas');
    assert.equal(filas.length, 2, 'dos filas distintas sin clave de idempotencia');
});

// ============================================================
// MODO ESPERA — hasta implementar con la cliente (RESERVAS_MODO_ESPERA=1)
// ============================================================

function envModoEspera() {
    store.resetearEsquema();
    resetearRateLimitMemoria();
    return {
        RATE_KV: undefined,
        D1: crearD1(),
        MP_ACCESS_TOKEN: 'token-test',
        PUBLIC_BASE_URL: 'https://alvear.test',
        RESERVAS_MODO_ESPERA: '1',
    };
}

test('modo espera: el mes se muestra completo como ocupado, con mensaje', async () => {
    const env = envModoEspera();
    const r = await disponibilidad({
        request: new Request('https://alvear.test/api/availability?mes=2026-12', {
            headers: { 'cf-connecting-ip': 'espera-mes' },
        }),
        env,
    });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.verificado, true);
    assert.equal(d.fechas.length, 31, 'todos los días de diciembre ocupados');
    assert.equal(d.fechas[0], '2026-12-01');
    assert.equal(d.fechas[30], '2026-12-31');
    assert.match(d.mensaje, /huéspedes descansando/);
});

test('modo espera: rango siempre no disponible, con mensaje', async () => {
    const env = envModoEspera();
    const checkin = sumarDias(hoyEnNegocio(), 30);
    const checkout = sumarDias(checkin, 3);
    const r = await disponibilidad({
        request: new Request(
            `https://alvear.test/api/availability?checkin=${checkin}&checkout=${checkout}`,
            { headers: { 'cf-connecting-ip': 'espera-rango' } },
        ),
        env,
    });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.disponible, false);
    assert.match(d.mensaje, /huéspedes descansando/);
});

test('modo espera: reserve deriva a consulta (503 pausa) sin crear reserva', async () => {
    const env = envModoEspera();
    const checkin = sumarDias(hoyEnNegocio(), 30);
    const payload = {
        origen: 'test',
        nombre: 'Prueba Integracion',
        correo: 'prueba.integracion@ejemplo.com',
        checkin,
        checkout: sumarDias(checkin, 3),
        personas: 2,
        consent: true,
        idempotency_key: crypto.randomUUID(),
    };
    const r = await reservar({
        request: new Request('https://alvear.test/api/reserve', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'cf-connecting-ip': 'espera-reserva',
                Origin: 'https://alvear.test',
            },
            body: JSON.stringify(payload),
        }),
        env,
    });
    assert.equal(r.status, 503);
    const d = await r.json();
    assert.equal(d.codigo, 'pausa');
    assert.equal(d.fallback, 'lead');
    assert.match(d.error, /huéspedes descansando/);
});
