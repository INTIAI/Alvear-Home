// ============================================================
// tests/reservas-core.test.js — núcleo puro del motor de reservas
// Sin red, sin servicios externos: solo lógica.
// node --test tests/reservas-core.test.js
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import {
    ESTADOS,
    MINUTOS_BLOQUEO_PENDIENTE,
    HORAS_BLOQUEO_PAGO_PENDIENTE,
    NOCHES_SENA,
    rangosSolapan,
    filtrarBloqueantes,
    hayDisponibilidad,
    fechasOcupadas,
    sumarUnDia,
    resolverTarifa,
    cotizarEstadia,
    calcularImporte,
    estadoDesdePagoMP,
    bloqueoPendiente,
    bloqueoPagoPendiente,
    bloqueoVigente,
    manifestFirma,
    parsearFirma,
    verificarFirmaMP,
    nuevoId,
} from '../lib/reservas-core.js';

// ------------------------------------------------------------
// Solapamiento
// ------------------------------------------------------------

test('rangosSolapan: [a, b) semabierto — el checkout no ocupa', () => {
    assert.equal(rangosSolapan('2026-12-10', '2026-12-15', '2026-12-14', '2026-12-20'), true);
    assert.equal(rangosSolapan('2026-12-10', '2026-12-15', '2026-12-15', '2026-12-20'), false, 'adyacentes no solapan');
    assert.equal(rangosSolapan('2026-12-10', '2026-12-15', '2026-12-01', '2026-12-10'), false, 'adyacente anterior no solapa');
    assert.equal(rangosSolapan('2026-12-10', '2026-12-20', '2026-12-12', '2026-12-14'), true, 'contenido solapa');
    assert.equal(rangosSolapan('2026-12-10', '2026-12-12', '2026-12-05', '2026-12-30'), true, 'contenedor solapa');
});

test('hayDisponibilidad ignora el checkout como noche ocupada', () => {
    const ocupadas = [{ checkin: '2026-12-10', checkout: '2026-12-15' }];
    assert.equal(hayDisponibilidad(ocupadas, '2026-12-15', '2026-12-18'), true, 'entra justo cuando sale la otra');
    assert.equal(hayDisponibilidad(ocupadas, '2026-12-14', '2026-12-16'), false, 'solape real');
    assert.equal(hayDisponibilidad([], '2026-12-10', '2026-12-15'), true, 'sin ocupaciones');
});

// ------------------------------------------------------------
// Filtro de bloqueos
// ------------------------------------------------------------

test('filtrarBloqueantes: pagada siempre; pendiente solo si el bloqueo vive', () => {
    const ahora = '2026-11-13T12:00:00.000Z';
    const filas = [
        { estado: ESTADOS.PAGADA, bloqueado_hasta: null },
        { estado: ESTADOS.PENDIENTE, bloqueado_hasta: '2026-11-13T12:30:00.000Z' }, // vigente
        { estado: ESTADOS.PENDIENTE, bloqueado_hasta: '2026-11-13T11:00:00.000Z' }, // vencida
        { estado: ESTADOS.EXPIRADA, bloqueado_hasta: '2026-11-13T12:30:00.000Z' },
        { estado: ESTADOS.CANCELADA, bloqueado_hasta: null },
    ];
    const activas = filtrarBloqueantes(filas, ahora);
    assert.equal(activas.length, 2);
    assert.equal(activas[0].estado, ESTADOS.PAGADA);
    assert.equal(activas[1].estado, ESTADOS.PENDIENTE);
});

test('bloqueoVigente: solo pagada o pendiente dentro de ventana', () => {
    const ahora = '2026-11-13T12:00:00.000Z';
    assert.equal(bloqueoVigente({ estado: ESTADOS.PAGADA, bloqueado_hasta: null }, ahora), true);
    assert.equal(bloqueoVigente({ estado: ESTADOS.PENDIENTE, bloqueado_hasta: '2026-11-13T12:01:00.000Z' }, ahora), true);
    assert.equal(bloqueoVigente({ estado: ESTADOS.PENDIENTE, bloqueado_hasta: '2026-11-13T11:59:00.000Z' }, ahora), false);
    assert.equal(bloqueoVigente({ estado: ESTADOS.EXPIRADA, bloqueado_hasta: '2026-11-13T12:30:00.000Z' }, ahora), false);
    assert.equal(bloqueoVigente({ estado: ESTADOS.CANCELADA, bloqueado_hasta: null }, ahora), false);
});

test('constantes del modelo: 30 min / 48 h / seña de 1 noche', () => {
    assert.equal(MINUTOS_BLOQUEO_PENDIENTE, 30);
    assert.equal(HORAS_BLOQUEO_PAGO_PENDIENTE, 48);
    assert.equal(NOCHES_SENA, 1);
});

test('bloqueoPendiente / bloqueoPagoPendiente suman lo esperado', () => {
    const ahora = '2026-11-13T12:00:00.000Z';
    assert.equal(bloqueoPendiente(ahora), '2026-11-13T12:30:00.000Z');
    assert.equal(bloqueoPagoPendiente(ahora), '2026-11-15T12:00:00.000Z');
});

// ------------------------------------------------------------
// Fechas
// ------------------------------------------------------------

test('sumarUnDia cruza meses y años (sin tocar zonas horarias)', () => {
    assert.equal(sumarUnDia('2026-12-31'), '2027-01-01');
    assert.equal(sumarUnDia('2026-02-28'), '2026-03-01', '2026 no es bisiesto');
    assert.equal(sumarUnDia('2024-02-28'), '2024-02-29', '2024 sí es bisiesto');
    assert.equal(sumarUnDia('2026-01-01'), '2026-01-02');
});

test('fechasOcupadas expande rangos y respeta el tope de iteraciones', () => {
    const ocupadas = [{ checkin: '2026-12-10', checkout: '2026-12-13' }];
    assert.deepEqual(
        fechasOcupadas(ocupadas, '2026-12-01', '2026-12-20'),
        ['2026-12-10', '2026-12-11', '2026-12-12'],
        'checkout (13) queda fuera',
    );
    assert.deepEqual(fechasOcupadas([], '2026-12-01', '2026-12-20'), []);
    const conTope = fechasOcupadas(
        [{ checkin: '2026-01-01', checkout: '2026-01-10' }],
        '2026-01-01', '2030-01-01', 3,
    );
    assert.equal(conTope.length, 3, 'el tope corta la expansión');
});

// ------------------------------------------------------------
// Tarifas e importes
// ------------------------------------------------------------

test('resolverTarifa: activa + cubre TODA la estadía', () => {
    const tarifas = [
        { id: 't1', activa: 1, fecha_desde: '2026-12-01', fecha_hasta: '2026-12-20', precio_noche: 100, noches_minimas: 2 },
        { id: 't2', activa: 0, fecha_desde: '2026-12-01', fecha_hasta: '2026-12-31', precio_noche: 50, noches_minimas: 1 },
    ];
    assert.equal(resolverTarifa(tarifas, '2026-12-10', '2026-12-15')?.id, 't1');
    assert.equal(resolverTarifa(tarifas, '2026-12-10', '2026-12-25'), null, 't1 no llega; t2 inactiva no sirve');
    assert.equal(resolverTarifa(tarifas, '2027-01-01', '2027-01-05'), null, 'fuera de rango');
    assert.equal(resolverTarifa([], '2026-12-10', '2026-12-15'), null, 'sin tarifas');
});

test('resolverTarifa: si dos tarifas cubren el rango gana la de mayor prioridad', () => {
    const tarifas = [
        { id: 'baja', activa: 1, fecha_desde: '2026-01-01', fecha_hasta: '2027-03-31', precio_noche: 55000, prioridad: 0 },
        { id: 'alta', activa: 1, fecha_desde: '2026-12-20', fecha_hasta: '2027-02-28', precio_noche: 99000, prioridad: 1 },
        { id: 'especial', activa: 1, fecha_desde: '2026-12-24', fecha_hasta: '2027-01-02', precio_noche: 115000, prioridad: 2 },
    ];
    assert.equal(resolverTarifa(tarifas, '2026-12-26', '2026-12-30')?.id, 'especial');
    assert.equal(resolverTarifa(tarifas, '2027-01-10', '2027-01-15')?.id, 'alta');
    assert.equal(resolverTarifa(tarifas, '2027-03-10', '2027-03-15')?.id, 'baja');
});

// ------------------------------------------------------------
// Cotización por noche (motor de reservas)
// ------------------------------------------------------------

const TARIFAS_PROD = [
    { id: 'baja', activa: 1, fecha_desde: '2026-01-01', fecha_hasta: '2027-03-31', precio_noche: 55000, noches_minimas: 2, pct_sena: 30, prioridad: 0 },
    { id: 'media', activa: 1, fecha_desde: '2026-07-01', fecha_hasta: '2026-08-31', precio_noche: 79000, noches_minimas: 2, pct_sena: 30, prioridad: 1 },
    { id: 'alta', activa: 1, fecha_desde: '2026-12-20', fecha_hasta: '2027-02-28', precio_noche: 99000, noches_minimas: 3, pct_sena: 50, prioridad: 1 },
    { id: 'especiales-navidad', activa: 1, fecha_desde: '2027-12-24', fecha_hasta: '2028-01-02', precio_noche: 115000, noches_minimas: 3, pct_sena: 50, prioridad: 2 },
];

test('cotizarEstadia: una sola temporada usa su precio, mínimo y seña', () => {
    const c = cotizarEstadia(TARIFAS_PROD, '2027-01-10', '2027-01-13');
    assert.equal(c.noches, 3);
    assert.equal(c.total, 99000 * 3);
    assert.equal(c.nochesMinimas, 3);
    assert.equal(c.pctSena, 50);
    assert.equal(c.sena, Math.round(99000 * 3 * 0.5));
    assert.deepEqual(c.tramos, [{ id: 'alta', noches: 3, precio_noche: 99000 }]);
});

test('cotizarEstadia: cruce alta → baja suma cada noche y usa la tarifa dominante', () => {
    // Noches: 25, 26 y 27/feb en alta; 28/feb y 1/mar en baja.
    const c = cotizarEstadia(TARIFAS_PROD, '2027-02-25', '2027-03-02');
    assert.equal(c.noches, 5);
    assert.equal(c.total, 99000 * 3 + 55000 * 2, 'cada noche a su temporada');
    assert.equal(c.nochesMinimas, 3, 'gana el mínimo más exigente');
    assert.equal(c.pctSena, 50, 'seña de la tarifa dominante (alta)');
    assert.equal(c.sena, Math.round(c.total * 0.5));
    assert.deepEqual(c.tramos, [
        { id: 'baja', noches: 2, precio_noche: 55000 },
        { id: 'alta', noches: 3, precio_noche: 99000 },
    ]);
});

test('cotizarEstadia: fecha_hasta es checkout máximo (sin off-by-one)', () => {
    // La tarifa alta termina el 28/feb: la noche del 28 va del 28 al 1/mar,
    // así que ya no la cubre y le corresponde la baja.
    const unaNoche = cotizarEstadia(TARIFAS_PROD, '2027-02-28', '2027-03-01');
    assert.equal(unaNoche.total, 55000, 'la noche del 28 es de baja');
    assert.deepEqual(unaNoche.tramos, [{ id: 'baja', noches: 1, precio_noche: 55000 }]);

    // Si el checkout coincide con fecha_hasta, la última noche sí está cubierta.
    const dosNoches = cotizarEstadia(TARIFAS_PROD, '2027-02-26', '2027-02-28');
    assert.equal(dosNoches.total, 99000 * 2, 'noches 26 y 27 de alta');
    assert.deepEqual(dosNoches.tramos, [{ id: 'alta', noches: 2, precio_noche: 99000 }]);
});

test('cotizarEstadia: fechas especiales pisan a la alta por prioridad', () => {
    const c = cotizarEstadia(TARIFAS_PROD, '2027-12-26', '2028-01-02');
    assert.equal(c.noches, 7);
    assert.equal(c.total, 115000 * 7);
    assert.equal(c.pctSena, 50);
    assert.deepEqual(c.tramos, [
        { id: 'especiales-navidad', noches: 7, precio_noche: 115000 },
    ]);
});

test('cotizarEstadia: hueco sin cobertura devuelve null', () => {
    // La baja termina el 31/mar/2027; abril queda sin tarifa.
    assert.equal(cotizarEstadia(TARIFAS_PROD, '2027-03-30', '2027-04-02'), null);
    assert.equal(cotizarEstadia(TARIFAS_PROD, '2027-06-01', '2027-06-03'), null);
});

test('cotizarEstadia: ignora inactivas y ante empate de prioridad elige la más cara', () => {
    const tarifas = [
        { id: 'barata', activa: 1, fecha_desde: '2027-05-01', fecha_hasta: '2027-05-31', precio_noche: 50000, noches_minimas: 1, pct_sena: 30, prioridad: 1 },
        { id: 'cara', activa: 1, fecha_desde: '2027-05-01', fecha_hasta: '2027-05-31', precio_noche: 80000, noches_minimas: 2, pct_sena: 40, prioridad: 1 },
        { id: 'inactiva', activa: 0, fecha_desde: '2027-05-01', fecha_hasta: '2027-05-31', precio_noche: 999999, noches_minimas: 1, pct_sena: 100, prioridad: 9 },
    ];
    const c = cotizarEstadia(tarifas, '2027-05-10', '2027-05-12');
    assert.equal(c.total, 80000 * 2);
    assert.equal(c.pctSena, 40);
    assert.deepEqual(c.tramos, [{ id: 'cara', noches: 2, precio_noche: 80000 }]);
});

test('cotizarEstadia: entradas inválidas devuelven null', () => {
    assert.equal(cotizarEstadia([], '2027-01-01', '2027-01-03'), null);
    assert.equal(cotizarEstadia(TARIFAS_PROD, '2027-01-03', '2027-01-01'), null, 'rango invertido');
    assert.equal(cotizarEstadia(TARIFAS_PROD, '2027-01-01', '2027-01-01'), null, 'sin noches');
    assert.equal(cotizarEstadia(TARIFAS_PROD, 'nope', '2027-01-03'), null);
    assert.equal(cotizarEstadia(TARIFAS_PROD, '2027-01-01', 'nope'), null);
});


test('calcularImporte: total = precio × noches; seña = 1 noche', () => {
    assert.deepEqual(
        calcularImporte(1000, 3),
        { precioNoche: 1000, noches: 3, total: 3000, sena: 1000 },
    );
    assert.equal(calcularImporte(800, 1).sena, 800, 'estadía de 1 noche: seña = total');
    assert.equal(calcularImporte(0, 3), null, 'precio inválido');
    assert.equal(calcularImporte(1000.5, 3), null, 'precio fraccionario inválido');
    assert.equal(calcularImporte(1000, 0), null, 'noches inválidas');
    assert.equal(calcularImporte('1000', 3), null, 'string no vale');
});

// ------------------------------------------------------------
// Transiciones de estado
// ------------------------------------------------------------

test('estadoDesdePagoMP mapea estados de MP (y ignora desconocidos)', () => {
    assert.equal(estadoDesdePagoMP('approved'), ESTADOS.PAGADA);
    assert.equal(estadoDesdePagoMP('pending'), ESTADOS.PENDIENTE);
    assert.equal(estadoDesdePagoMP('in_process'), ESTADOS.PENDIENTE);
    assert.equal(estadoDesdePagoMP('authorized'), ESTADOS.PENDIENTE);
    assert.equal(estadoDesdePagoMP('rejected'), ESTADOS.EXPIRADA);
    assert.equal(estadoDesdePagoMP('cancelled'), ESTADOS.EXPIRADA);
    assert.equal(estadoDesdePagoMP('expired'), ESTADOS.EXPIRADA);
    assert.equal(estadoDesdePagoMP('refunded'), ESTADOS.CANCELADA);
    assert.equal(estadoDesdePagoMP('charged_back'), ESTADOS.CANCELADA);
    assert.equal(estadoDesdePagoMP('invented_status'), null, 'desconocido = no tocar nada');
    assert.equal(estadoDesdePagoMP(undefined), null);
});

// ------------------------------------------------------------
// Firma de webhooks (MP)
// ------------------------------------------------------------

test('manifestFirma tiene el formato documentado por MP', () => {
    assert.equal(
        manifestFirma({ dataId: '12345', requestId: 'req-abc', ts: '1700000000' }),
        'id:12345;request-id:req-abc;ts:1700000000;',
    );
});

test('parsearFirma extrae ts y v1 del header x-signature', () => {
    assert.deepEqual(parsearFirma('ts=1700000000,v1=abcdef0123'), { ts: '1700000000', v1: 'abcdef0123' });
    assert.deepEqual(parsearFirma('v1=ABCDEF, ts=99'), { ts: '99', v1: 'abcdef' }, 'orden libre + minúsculas');
    assert.equal(parsearFirma('basura'), null);
    assert.equal(parsearFirma('ts=1'), null, 'falta v1');
    assert.equal(parsearFirma(null), null);
});

test('verificarFirmaMP: HMAC-SHA256 cruzado con node:crypto', async () => {
    const secreto = 'secreto-de-prueba';
    const dataId = '12345';
    const requestId = 'req-abc';
    const ts = '1700000000';
    const ahoraSeg = 1700000000;
    const esperado = createHmac('sha256', secreto)
        .update(manifestFirma({ dataId, requestId, ts }))
        .digest('hex');

    assert.equal(
        await verificarFirmaMP({ secreto, header: `ts=${ts},v1=${esperado}`, dataId, requestId, ahoraSeg }),
        true,
        'firma válida',
    );
    assert.equal(
        await verificarFirmaMP({ secreto, header: `ts=${ts},v1=${esperado}`, dataId, requestId, ahoraSeg: Number(ts) + 301 }),
        false,
        'firma vieja fuera de la ventana (anti-replay)',
    );
    assert.equal(
        await verificarFirmaMP({ secreto, header: `ts=${ts},v1=${'0'.repeat(64)}`, dataId, requestId, ahoraSeg }),
        false,
        'firma alterada',
    );
    assert.equal(
        await verificarFirmaMP({ secreto, header: `ts=${ts},v1=${esperado}`, dataId, requestId: 'otro', ahoraSeg }),
        false,
        'request-id distinto cambia el manifest',
    );
    assert.equal(await verificarFirmaMP({ secreto, header: '', dataId, requestId, ahoraSeg }), false, 'sin header');
    assert.equal(await verificarFirmaMP({ secreto: '', header: `ts=${ts},v1=${esperado}`, dataId, requestId, ahoraSeg }), false, 'sin secreto');
});

// ------------------------------------------------------------
// Utilidades
// ------------------------------------------------------------

test('nuevoId genera un UUID v4', () => {
    const id = nuevoId();
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.notEqual(nuevoId(), id, 'ids distintos');
});
