// ============================================================
// tests/reservas-store.test.js — SQL real del motor de reservas
// Usa node:sqlite en memoria con un adaptador al contrato D1:
// se prueban las consultas de verdad (sin servicios externos).
// node --test tests/reservas-store.test.js
// ============================================================
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import * as store from '../lib/reservas-store.js';
import { ESTADOS } from '../lib/reservas-core.js';
import { crearD1 } from './helpers/sqlite-d1.js';

const AHORA = '2026-11-13T12:00:00.000Z';

let d1;

beforeEach(async () => {
    store.resetearEsquema();
    d1 = crearD1();
    await store.initEsquema(d1);
});

const reservaBase = (extra = {}) => ({
    id: 'r-1',
    idempotency_key: 'k-1',
    estado: ESTADOS.PENDIENTE,
    bloqueado_hasta: '2026-11-13T12:30:00.000Z',
    checkin: '2026-12-10',
    checkout: '2026-12-15',
    noches: 5,
    personas: 2,
    nombre: 'Vanesa Larroza',
    correo: 'vanesa@ejemplo.com',
    precio_noche: 1000,
    importe_total: 5000,
    sena: 1000,
    moneda: 'ARS',
    utm_source: '', utm_medium: '', utm_campaign: '',
    creado_en: AHORA,
    actualizado_en: AHORA,
    ...extra,
});

// ------------------------------------------------------------
// Esquema
// ------------------------------------------------------------

test('initEsquema es idempotente (dos veces no falla)', async () => {
    await store.initEsquema(d1, true);
    await store.initEsquema(d1, true);
    const tablas = d1._sql("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
    assert.deepEqual(tablas.map((t) => t.name), ['bloqueos', 'rate_limits', 'reservas', 'tarifas']);
});

// ------------------------------------------------------------
// Tarifas (regresión: el INSERT debe listar las mismas columnas que ata)
// ------------------------------------------------------------

const tarifaBase = (extra = {}) => ({
    id: 't-1',
    fecha_desde: '2026-12-20',
    fecha_hasta: '2027-02-28',
    precio_noche: 99000,
    noches_minimas: 3,
    pct_sena: 50,
    prioridad: 1,
    activa: 1,
    creado_en: AHORA,
    ...extra,
});

test('crearTarifa inserta las 9 columnas (incluye prioridad)', async () => {
    await store.crearTarifa(d1, tarifaBase());
    const filas = await store.listarTarifas(d1);
    assert.equal(filas.length, 1, 'la tarifa quedó guardada');
    assert.equal(filas[0].prioridad, 1, 'prioridad se persistió');
    assert.equal(filas[0].pct_sena, 50);
    assert.equal(filas[0].noches_minimas, 3);
});

test('actualizarTarifa cambia precio, prioridad y activa', async () => {
    await store.crearTarifa(d1, tarifaBase());
    const n = await store.actualizarTarifa(d1, {
        id: 't-1',
        cambios: { precio_noche: 120000, prioridad: 2, activa: 0 },
        ahoraISO: AHORA,
    });
    assert.equal(n, 1, 'una fila afectada');
    const [fila] = await store.listarTarifas(d1);
    assert.equal(fila.precio_noche, 120000);
    assert.equal(fila.prioridad, 2);
    assert.equal(Number(fila.activa), 0);
});

// ------------------------------------------------------------
// Reservas + idempotencia
// ------------------------------------------------------------

test('crearReserva inserta y la clave única da replay (no duplica)', async () => {
    const { creada } = await store.crearReserva(d1, reservaBase());
    assert.equal(creada, true);

    const { creada: otra, reserva } = await store.crearReserva(d1, reservaBase({ id: 'r-2' }));
    assert.equal(otra, false, 'la segunda con la misma clave no inserta');
    assert.equal(reserva.id, 'r-1', 'devuelve la fila original');

    const filas = d1._sql('SELECT id FROM reservas');
    assert.equal(filas.length, 1, 'una sola fila en la tabla');
});

test('buscarOcupadas: pagada bloquea; pendiente solo dentro de ventana', async () => {
    await store.crearReserva(d1, reservaBase({ id: 'pagada', idempotency_key: '', estado: ESTADOS.PAGADA, bloqueado_hasta: null, checkout: '2026-12-12' }));
    await store.crearReserva(d1, reservaBase({ id: 'pend-activa', idempotency_key: 'k2', bloqueado_hasta: '2026-11-13T12:30:00.000Z', checkin: '2026-12-20', checkout: '2026-12-25' }));
    await store.crearReserva(d1, reservaBase({ id: 'pend-vencida', idempotency_key: 'k3', bloqueado_hasta: '2026-11-13T11:00:00.000Z', checkin: '2027-01-05', checkout: '2027-01-09' }));
    await store.crearReserva(d1, reservaBase({ id: 'expirada', idempotency_key: 'k4', estado: ESTADOS.EXPIRADA, bloqueado_hasta: null, checkin: '2027-02-05', checkout: '2027-02-09' }));
    await store.crearReserva(d1, reservaBase({ id: 'cancelada', idempotency_key: 'k5', estado: ESTADOS.CANCELADA, bloqueado_hasta: null, checkin: '2027-03-05', checkout: '2027-03-09' }));

    const ocupadas = await store.buscarOcupadas(d1, {
        checkin: '2026-12-01', checkout: '2027-04-01', ahoraISO: AHORA,
    });
    const ids = ocupadas.map((o) => `${o.checkin}`);
    assert.ok(ids.includes('2026-12-10'), 'pagada bloquea');
    assert.ok(ids.includes('2026-12-20'), 'pendiente vigente bloquea');
    assert.ok(!ids.includes('2027-01-05'), 'pendiente vencida NO bloquea');
    assert.ok(!ids.includes('2027-02-05'), 'expirada NO bloquea');
    assert.ok(!ids.includes('2027-03-05'), 'cancelada NO bloquea');
});

test('buscarOcupadas: exceptoId excluye la propia fila (re-check)', async () => {
    await store.crearReserva(d1, reservaBase());
    const conPropia = await store.buscarOcupadas(d1, { checkin: '2026-12-10', checkout: '2026-12-15', ahoraISO: AHORA });
    assert.equal(conPropia.length, 1);
    const sinPropia = await store.buscarOcupadas(d1, {
        checkin: '2026-12-10', checkout: '2026-12-15', ahoraISO: AHORA, exceptoId: 'r-1',
    });
    assert.equal(sinPropia.length, 0);
});

test('verificarDisponibilidad: solape real vs adyacencia', async () => {
    await store.crearReserva(d1, reservaBase()); // 10 → 15 dic
    assert.equal(
        (await store.verificarDisponibilidad(d1, { checkin: '2026-12-14', checkout: '2026-12-17', ahoraISO: AHORA })).disponible,
        false, 'solapa',
    );
    assert.equal(
        (await store.verificarDisponibilidad(d1, { checkin: '2026-12-15', checkout: '2026-12-18', ahoraISO: AHORA })).disponible,
        true, 'entra justo al salir la otra',
    );
});

test('bloqueos manuales también ocupan fechas', async () => {
    await store.crearBloqueo(d1, {
        id: 'b-1', fecha_desde: '2026-12-24', fecha_hasta: '2027-01-02', motivo: 'mantenimiento', creado_en: AHORA,
    });
    const ocupadas = await store.buscarOcupadas(d1, { checkin: '2026-12-28', checkout: '2027-01-05', ahoraISO: AHORA });
    assert.equal(ocupadas.length, 1);
    assert.equal(ocupadas[0].checkin, '2026-12-24');
});

test('fechasOcupadasEnRango devuelve solo fechas dentro de [desde, hasta)', async () => {
    await store.crearReserva(d1, reservaBase()); // 10 → 15 dic
    const fechas = await store.fechasOcupadasEnRango(d1, {
        desde: '2026-12-01', hasta: '2026-12-31', ahoraISO: AHORA,
    });
    assert.deepEqual(fechas, ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
    const fechasEnero = await store.fechasOcupadasEnRango(d1, {
        desde: '2027-01-01', hasta: '2027-02-01', ahoraISO: AHORA,
    });
    assert.deepEqual(fechasEnero, []);
});

// ------------------------------------------------------------
// Búsquedas y preferencias
// ------------------------------------------------------------

test('obtenerPorId / Idempotencia / Preferencia', async () => {
    await store.crearReserva(d1, reservaBase());
    await store.guardarPreferencia(d1, {
        id: 'r-1', preferenceId: 'pref_1', initPoint: 'https://mp.test/pref_1', ahoraISO: AHORA,
    });

    assert.equal((await store.obtenerPorId(d1, 'r-1')).nombre, 'Vanesa Larroza');
    assert.equal((await store.obtenerPorIdempotencia(d1, 'k-1')).id, 'r-1');
    assert.equal((await store.obtenerPorPreferencia(d1, 'pref_1')).id, 'r-1');
    assert.equal(await store.obtenerPorId(d1, 'no-existe'), null);
    assert.equal(await store.obtenerPorIdempotencia(d1, ''), null, 'clave vacía no busca');
    assert.equal(await store.obtenerPorPreferencia(d1, ''), null);

    const fila = await store.obtenerPorId(d1, 'r-1');
    assert.equal(fila.mp_init_point, 'https://mp.test/pref_1');
    assert.equal(fila.estado, ESTADOS.PENDIENTE);
});

test('eliminarReserva libera la fila', async () => {
    await store.crearReserva(d1, reservaBase());
    await store.eliminarReserva(d1, 'r-1');
    assert.equal(await store.obtenerPorId(d1, 'r-1'), null);
});

// ------------------------------------------------------------
// Transiciones con guarda
// ------------------------------------------------------------

test('transicionEstado solo avanza desde los estados permitidos', async () => {
    await store.crearReserva(d1, reservaBase());

    const aplico = await store.transicionEstado(d1, {
        id: 'r-1', desde: [ESTADOS.PENDIENTE], a: ESTADOS.PAGADA, ahoraISO: AHORA, paymentId: '987',
    });
    assert.equal(aplico, true);
    const fila = await store.obtenerPorId(d1, 'r-1');
    assert.equal(fila.estado, ESTADOS.PAGADA);
    assert.equal(fila.mp_payment_id, '987');

    // Repetir (idempotencia): ya no está en `desde` → no cambia nada.
    const otraVez = await store.transicionEstado(d1, {
        id: 'r-1', desde: [ESTADOS.PENDIENTE], a: ESTADOS.EXPIRADA, ahoraISO: AHORA,
    });
    assert.equal(otraVez, false, 'segunda transición no aplica');
    assert.equal((await store.obtenerPorId(d1, 'r-1')).estado, ESTADOS.PAGADA, 'sigue pagada');

    // Desde un estado que no corresponde → tampoco.
    const mala = await store.transicionEstado(d1, {
        id: 'r-1', desde: [ESTADOS.CANCELADA], a: ESTADOS.EXPIRADA, ahoraISO: AHORA,
    });
    assert.equal(mala, false);
});

test('transicionEstado con bloqueadoHasta extiende la ventana (pago en proceso)', async () => {
    await store.crearReserva(d1, reservaBase({ bloqueado_hasta: '2026-11-13T12:30:00.000Z' }));
    await store.transicionEstado(d1, {
        id: 'r-1',
        desde: [ESTADOS.PENDIENTE],
        a: ESTADOS.PENDIENTE,
        ahoraISO: AHORA,
        bloqueadoHasta: '2026-11-15T12:00:00.000Z',
        paymentId: '555',
    });
    const fila = await store.obtenerPorId(d1, 'r-1');
    assert.equal(fila.estado, ESTADOS.PENDIENTE);
    assert.equal(fila.bloqueado_hasta, '2026-11-15T12:00:00.000Z', 'ventana extendida 48 h');
    assert.equal(fila.mp_payment_id, '555');
});

test('extenderBloqueo solo toca reservas pendientes', async () => {
    await store.crearReserva(d1, reservaBase({ id: 'paga', idempotency_key: 'kp', estado: ESTADOS.PAGADA, bloqueado_hasta: null }));
    await store.extenderBloqueo(d1, { id: 'paga', hastaISO: '2026-11-15T12:00:00.000Z', ahoraISO: AHORA });
    assert.equal((await store.obtenerPorId(d1, 'paga')).bloqueado_hasta, null, 'pagada no se toca');

    await store.crearReserva(d1, reservaBase({
        id: 'pend', idempotency_key: 'kpend', checkin: '2027-01-10', checkout: '2027-01-12',
    }));
    await store.extenderBloqueo(d1, { id: 'pend', hastaISO: '2026-11-15T12:00:00.000Z', ahoraISO: AHORA });
    assert.equal((await store.obtenerPorId(d1, 'pend')).bloqueado_hasta, '2026-11-15T12:00:00.000Z');
});

// ------------------------------------------------------------
// Tarifas
// ------------------------------------------------------------

test('obtenerTarifa: activa que cubre toda la estadía; null si no hay', async () => {
    const insertar = (t) => d1.prepare(
        `INSERT INTO tarifas (id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, activa, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(t.id, t.desde, t.hasta, t.precio, t.min ?? 1, t.activa ?? 1, AHORA).run();

    await insertar({ id: 'verano', desde: '2026-12-01', hasta: '2027-03-31', precio: 120000, min: 3 });
    await insertar({ id: 'inactiva', desde: '2026-01-01', hasta: '2027-12-31', precio: 1, activa: 0 });

    const tarifa = await store.obtenerTarifa(d1, { checkin: '2026-12-28', checkout: '2027-01-03' });
    assert.equal(tarifa.id, 'verano');
    assert.equal(tarifa.precio_noche, 120000);
    assert.equal(tarifa.noches_minimas, 3);

    assert.equal(await store.obtenerTarifa(d1, { checkin: '2026-06-01', checkout: '2026-06-05' }), null, 'sin tarifa activa');
    assert.equal(await store.obtenerTarifa(d1, { checkin: '2026-12-28', checkout: '2027-04-05' }), null, 'no cubre toda la estadía');
});

test('obtenerTarifasSolapadas: trae todo lo que toca alguna noche (sin off-by-one)', async () => {
    await store.crearTarifa(d1, tarifaBase({
        id: 'baja',
        fecha_desde: '2026-01-01',
        fecha_hasta: '2027-03-31',
        precio_noche: 55000,
        noches_minimas: 2,
        pct_sena: 30,
        prioridad: 0,
    }));
    await store.crearTarifa(d1, tarifaBase({
        id: 'alta',
        fecha_desde: '2026-12-20',
        fecha_hasta: '2027-02-28',
        precio_noche: 99000,
        noches_minimas: 3,
        pct_sena: 50,
        prioridad: 1,
    }));
    await store.crearTarifa(d1, tarifaBase({
        id: 'inactiva',
        fecha_desde: '2026-01-01',
        fecha_hasta: '2027-12-31',
        activa: 0,
    }));

    const cruce = await store.obtenerTarifasSolapadas(d1, {
        checkin: '2027-02-27', checkout: '2027-03-02',
    });
    assert.deepEqual(cruce.map((t) => t.id).sort(), ['alta', 'baja'], 'ambas tocan el rango');

    const soloBaja = await store.obtenerTarifasSolapadas(d1, {
        checkin: '2027-03-01', checkout: '2027-03-03',
    });
    assert.deepEqual(soloBaja.map((t) => t.id), ['baja'], 'la alta terminó el 28/feb');

    // La noche del 31/mar va del 31 al 1/abr: la baja ya no la cubre.
    assert.deepEqual(
        await store.obtenerTarifasSolapadas(d1, { checkin: '2027-03-31', checkout: '2027-04-02' }),
        [],
        'fecha_hasta es checkout máximo',
    );
});
