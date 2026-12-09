








import {
    ESTADOS,
    rangosSolapan,
    hayDisponibilidad,
    fechasOcupadas,
} from './reservas-core.js';

const ESQUEMA = [
    `CREATE TABLE IF NOT EXISTS reservas (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT,
        estado TEXT NOT NULL,
        bloqueado_hasta TEXT,
        checkin TEXT NOT NULL,
        checkout TEXT NOT NULL,
        noches INTEGER NOT NULL,
        personas INTEGER NOT NULL,
        nombre TEXT NOT NULL,
        correo TEXT NOT NULL,
        telefono TEXT NOT NULL DEFAULT '',
        precio_noche INTEGER NOT NULL,
        importe_total INTEGER NOT NULL,
        sena INTEGER NOT NULL,
        moneda TEXT NOT NULL DEFAULT 'ARS',
        mp_preference_id TEXT,
        mp_init_point TEXT,
        mp_payment_id TEXT,
        utm_source TEXT,
        utm_medium TEXT,
        utm_campaign TEXT,
        creado_en TEXT NOT NULL,
        actualizado_en TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_reservas_idem
        ON reservas (idempotency_key)
        WHERE idempotency_key IS NOT NULL AND idempotency_key != ''`,
    `CREATE INDEX IF NOT EXISTS idx_reservas_rango
        ON reservas (checkin, checkout, estado)`,
    `CREATE INDEX IF NOT EXISTS idx_reservas_pref
        ON reservas (mp_preference_id)`,
    `CREATE TABLE IF NOT EXISTS bloqueos (
        id TEXT PRIMARY KEY,
        fecha_desde TEXT NOT NULL,
        fecha_hasta TEXT NOT NULL,
        motivo TEXT,
        creado_en TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS tarifas (
        id TEXT PRIMARY KEY,
        fecha_desde TEXT NOT NULL,
        fecha_hasta TEXT NOT NULL,
        precio_noche INTEGER NOT NULL,
        noches_minimas INTEGER NOT NULL DEFAULT 1,
        pct_sena INTEGER NOT NULL DEFAULT 30,
        prioridad INTEGER NOT NULL DEFAULT 0,
        activa INTEGER NOT NULL DEFAULT 1,
        creado_en TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS rate_limits (
        clave TEXT PRIMARY KEY,
        inicio INTEGER NOT NULL,
        conteo INTEGER NOT NULL
    )`,
];


let esquemaListo = false;


export async function initEsquema(db, forzar = false) {
    if (esquemaListo && !forzar) return;
    await db.batch(ESQUEMA.map((sql) => db.prepare(sql)));
    esquemaListo = true;
}


export function resetearEsquema() {
    esquemaListo = false;
}













export async function buscarOcupadas(db, { checkin, checkout, ahoraISO, exceptoId = '' }) {
    const reservas = await db.prepare(
        `SELECT checkin, checkout, estado, bloqueado_hasta
           FROM reservas
          WHERE checkin < ? AND checkout > ?
            AND id != ?
            AND (estado = ? OR (estado = ? AND bloqueado_hasta > ?))`,
    ).bind(checkout, checkin, exceptoId, ESTADOS.PAGADA, ESTADOS.PENDIENTE, ahoraISO).all();

    const bloqueos = await db.prepare(
        `SELECT fecha_desde AS checkin, fecha_hasta AS checkout
           FROM bloqueos
          WHERE fecha_desde < ? AND fecha_hasta > ?`,
    ).bind(checkout, checkin).all();

    return [...(reservas.results || []), ...(bloqueos.results || [])];
}


export async function verificarDisponibilidad(db, params) {
    const ocupadas = await buscarOcupadas(db, params);
    return {
        disponible: hayDisponibilidad(ocupadas, params.checkin, params.checkout),
        ocupadas,
    };
}





export async function fechasOcupadasEnRango(db, { desde, hasta, ahoraISO }) {
    const [r, b] = await Promise.all([
        db.prepare(
            `SELECT checkin, checkout, estado, bloqueado_hasta
               FROM reservas
              WHERE checkin < ? AND checkout > ?
                AND (estado = ? OR (estado = ? AND bloqueado_hasta > ?))`,
        ).bind(hasta, desde, ESTADOS.PAGADA, ESTADOS.PENDIENTE, ahoraISO).all(),
        db.prepare(
            `SELECT fecha_desde AS checkin, fecha_hasta AS checkout
               FROM bloqueos
              WHERE fecha_desde < ? AND fecha_hasta > ?`,
        ).bind(hasta, desde).all(),
    ]);
    const ocupadas = [...(r.results || []), ...(b.results || [])];
    return fechasOcupadas(ocupadas, desde, hasta);
}





const COLUMNAS_RESERVA = `id, idempotency_key, estado, bloqueado_hasta,
    checkin, checkout, noches, personas, nombre, correo, telefono,
    precio_noche, importe_total, sena, moneda,
    mp_preference_id, mp_init_point, mp_payment_id,
    utm_source, utm_medium, utm_campaign, creado_en, actualizado_en`;






export async function crearReserva(db, r) {
    // El alta online es atómica: el INSERT solo se ejecuta si NO hay
    // solape con una reserva pagada, una pendiente con bloqueo vigente
    // o un bloqueo manual. Así se cierra la carrera entre el chequeo de
    // disponibilidad y la inserción (no hay ventana check-then-insert).
    // Las filas creadas por administración (estado distinto de pendiente)
    // se insertan sin guarda para poder registrar pagos/manuales.
    const stmt = db.prepare(
        `INSERT INTO reservas (
            id, idempotency_key, estado, bloqueado_hasta,
            checkin, checkout, noches, personas, nombre, correo, telefono,
            precio_noche, importe_total, sena, moneda,
            utm_source, utm_medium, utm_campaign, creado_en, actualizado_en
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (
            ? != ?
            OR (
                NOT EXISTS (
                    SELECT 1 FROM reservas
                     WHERE id != ?
                       AND checkin < ? AND checkout > ?
                       AND (estado = ? OR (estado = ? AND bloqueado_hasta > ?))
                )
                AND NOT EXISTS (
                    SELECT 1 FROM bloqueos
                     WHERE fecha_desde < ? AND fecha_hasta > ?
                )
            )
        )`,
    ).bind(
        r.id, r.idempotency_key || '', r.estado, r.bloqueado_hasta,
        r.checkin, r.checkout, r.noches, r.personas, r.nombre, r.correo, r.telefono || '',
        r.precio_noche, r.importe_total, r.sena, r.moneda || 'ARS',
        r.utm_source || '', r.utm_medium || '', r.utm_campaign || '',
        r.creado_en, r.actualizado_en,
        r.estado, ESTADOS.PENDIENTE,
        r.id, r.checkout, r.checkin, ESTADOS.PAGADA, ESTADOS.PENDIENTE, r.creado_en,
        r.checkout, r.checkin,
    );
    try {
        const resultado = await stmt.run();
        if (Number(resultado?.meta?.changes || 0) > 0) return { creada: true };
        // No insertó: o la clave ya existía o las fechas están tomadas.
        const existente = r.idempotency_key
            ? await obtenerPorIdempotencia(db, r.idempotency_key)
            : null;
        if (existente) return { creada: false, reserva: existente };
        return { creada: false, conflicto: true };
    } catch (e) {
        const msg = String((e && e.message) || e);
        if (/UNIQUE/i.test(msg) && r.idempotency_key) {
            const existente = await obtenerPorIdempotencia(db, r.idempotency_key);
            if (existente) return { creada: false, reserva: existente };
        }
        throw e;
    }
}

export async function obtenerPorIdempotencia(db, key) {
    if (!key) return null;
    return db.prepare(
        `SELECT ${COLUMNAS_RESERVA} FROM reservas WHERE idempotency_key = ?`,
    ).bind(key).first();
}

export async function obtenerPorId(db, id) {
    if (!id) return null;
    return db.prepare(
        `SELECT ${COLUMNAS_RESERVA} FROM reservas WHERE id = ?`,
    ).bind(id).first();
}

export async function obtenerPorPreferencia(db, prefId) {
    if (!prefId) return null;
    return db.prepare(
        `SELECT ${COLUMNAS_RESERVA} FROM reservas WHERE mp_preference_id = ?`,
    ).bind(prefId).first();
}


export async function guardarPreferencia(db, { id, preferenceId, initPoint, ahoraISO }) {
    await db.prepare(
        `UPDATE reservas
            SET mp_preference_id = ?, mp_init_point = ?, actualizado_en = ?
          WHERE id = ?`,
    ).bind(preferenceId, initPoint, ahoraISO, id).run();
}






export async function transicionEstado(db, {
    id, desde, a, ahoraISO, bloqueadoHasta, paymentId,
}) {
    const placeholders = desde.map(() => '?').join(', ');
    const result = await db.prepare(
        `UPDATE reservas
            SET estado = ?, actualizado_en = ?,
                bloqueado_hasta = COALESCE(?, bloqueado_hasta),
                mp_payment_id = COALESCE(?, mp_payment_id)
          WHERE id = ? AND estado IN (${placeholders})`,
    ).bind(a, ahoraISO, bloqueadoHasta || null, paymentId || null, id, ...desde).run();
    return !!result?.meta?.changes;
}


export async function extenderBloqueo(db, { id, hastaISO, ahoraISO }) {
    await db.prepare(
        `UPDATE reservas
            SET bloqueado_hasta = ?, actualizado_en = ?
          WHERE id = ? AND estado = ?`,
    ).bind(hastaISO, ahoraISO, id, ESTADOS.PENDIENTE).run();
}


// Confirmación atómica del pago: solo pasa a `pagada` si, al momento de
// escribir, no hay otra reserva pagada ni un bloqueo que se solape.
// Evita el check-then-update que podía confirmar dos reservas iguales.
export async function transicionAPagada(db, {
    id, checkin, checkout, ahoraISO, paymentId,
}) {
    const result = await db.prepare(
        `UPDATE reservas
            SET estado = ?, actualizado_en = ?,
                mp_payment_id = COALESCE(?, mp_payment_id)
          WHERE id = ? AND estado IN (?, ?)
            AND NOT EXISTS (
                SELECT 1 FROM reservas r2
                 WHERE r2.id != ? AND r2.estado = ?
                   AND r2.checkin < ? AND r2.checkout > ?
            )
            AND NOT EXISTS (
                SELECT 1 FROM bloqueos b
                 WHERE b.fecha_desde < ? AND b.fecha_hasta > ?
            )`,
    ).bind(
        ESTADOS.PAGADA, ahoraISO, paymentId || null,
        id, ESTADOS.PENDIENTE, ESTADOS.EXPIRADA,
        id, ESTADOS.PAGADA, checkout, checkin,
        checkout, checkin,
    ).run();
    return !!result?.meta?.changes;
}


// Una reserva que no llegó a pagarse no se borra: se marca expirada y se
// libera la clave de idempotencia (el índice único ignora ''), para que el
// usuario pueda reintentar sin perder la trazabilidad del intento.
export async function expirarReserva(db, { id, ahoraISO }) {
    const result = await db.prepare(
        `UPDATE reservas
            SET estado = ?, idempotency_key = '', actualizado_en = ?
          WHERE id = ? AND estado != ?`,
    ).bind(ESTADOS.EXPIRADA, ahoraISO, id, ESTADOS.PAGADA).run();
    return !!result?.meta?.changes;
}


// Retención de datos: anonimiza reservas cerradas (expiradas/canceladas)
// anteriores al corte sin borrar la fila contable.
export async function anonimizarReservasAntiguas(db, { antesISO, ahoraISO, limite = 500 }) {
    const result = await db.prepare(
        `UPDATE reservas
            SET nombre = 'Reserva anonimizada', correo = '', telefono = '',
                actualizado_en = ?
          WHERE id IN (
              SELECT id FROM reservas
               WHERE estado IN (?, ?) AND creado_en < ? AND correo != ''
               LIMIT ?
          )`,
    ).bind(ahoraISO, ESTADOS.EXPIRADA, ESTADOS.CANCELADA, antesISO, limite).run();
    return Number(result?.meta?.changes || 0);
}


// Contador atómico en D1 para endpoints sensibles (login). KV no es
// atómico: dos lecturas concurrentes ven el mismo valor y el límite se
// evade. El UPSERT resuelve lectura + escritura en una sola sentencia.
export async function consumirRateLimit(db, {
    clave, limite, ventanaSeg, ahoraSeg = Math.floor(Date.now() / 1000),
}) {
    const fila = await db.prepare(
        `INSERT INTO rate_limits (clave, inicio, conteo) VALUES (?, ?, 1)
         ON CONFLICT(clave) DO UPDATE SET
             conteo = CASE
                 WHEN ? - rate_limits.inicio >= ? THEN 1
                 ELSE rate_limits.conteo + 1
             END,
             inicio = CASE
                 WHEN ? - rate_limits.inicio >= ? THEN ?
                 ELSE rate_limits.inicio
             END
         RETURNING conteo`,
    ).bind(clave, ahoraSeg, ahoraSeg, ventanaSeg, ahoraSeg, ventanaSeg, ahoraSeg).first();
    const conteo = Number(fila?.conteo ?? 1);
    return {
        permitido: conteo <= limite,
        conteo,
        restantes: Math.max(0, limite - conteo),
    };
}


export async function eliminarReserva(db, id) {
    await db.prepare('DELETE FROM reservas WHERE id = ?').bind(id).run();
}









export async function obtenerTarifa(db, { checkin, checkout }) {
    return db.prepare(
        `SELECT id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa
           FROM tarifas
          WHERE activa = 1 AND fecha_desde <= ? AND fecha_hasta >= ?
          ORDER BY prioridad DESC, datetime(fecha_desde)
          LIMIT 1`,
    ).bind(checkin, checkout).first();
}


// Todas las tarifas activas que tocan alguna noche del rango
// (las noches van de checkin inclusive a checkout exclusive).
export async function obtenerTarifasSolapadas(db, { checkin, checkout }) {
    const { results } = await db.prepare(
        `SELECT id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa
           FROM tarifas
          WHERE activa = 1 AND fecha_desde < ? AND fecha_hasta > ?`,
    ).bind(checkout, checkin).all();
    return results || [];
}





export async function crearBloqueo(db, b) {
    await db.prepare(
        `INSERT INTO bloqueos (id, fecha_desde, fecha_hasta, motivo, creado_en)
         VALUES (?, ?, ?, ?, ?)`,
    ).bind(b.id, b.fecha_desde, b.fecha_hasta, b.motivo || '', b.creado_en).run();
}


export async function listarReservas(db, { desde, hasta, estado, limite = 200 }) {
    let sql = `SELECT ${COLUMNAS_RESERVA} FROM reservas`;
    const params = [];
    const filtros = [];
    if (desde) { filtros.push(`checkout >= ?`); params.push(desde); }
    if (hasta) { filtros.push(`checkin <= ?`); params.push(hasta); }
    if (estado) { filtros.push(`estado = ?`); params.push(estado); }
    if (filtros.length) sql += ` WHERE ` + filtros.join(' AND ');
    sql += ` ORDER BY datetime(creado_en) DESC LIMIT ?`;
    params.push(limite);
    const { results } = await db.prepare(sql).bind(...params).all();
    return results || [];
}


export async function actualizarEstadoReserva(db, { id, estado, ahoraISO }) {
    const result = await db.prepare(
        `UPDATE reservas
            SET estado = ?, actualizado_en = ?
          WHERE id = ?`,
    ).bind(estado, ahoraISO, id).run();
    return !!result?.meta?.changes;
}


export async function listarTarifas(db) {
    const { results } = await db.prepare(
        `SELECT id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa, creado_en
           FROM tarifas
          ORDER BY datetime(fecha_desde)`,
    ).all();
    return results || [];
}


export async function crearTarifa(db, t) {
    await db.prepare(
        `INSERT INTO tarifas (id, fecha_desde, fecha_hasta, precio_noche, noches_minimas, pct_sena, prioridad, activa, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(t.id, t.fecha_desde, t.fecha_hasta, t.precio_noche, t.noches_minimas, t.pct_sena, t.prioridad ?? 0, t.activa ?? 1, t.creado_en).run();
}


export async function actualizarTarifa(db, { id, cambios, ahoraISO }) {
    const sets = [];
    const params = [];
    if (cambios.precio_noche !== undefined) { sets.push('precio_noche = ?'); params.push(cambios.precio_noche); }
    if (cambios.noches_minimas !== undefined) { sets.push('noches_minimas = ?'); params.push(cambios.noches_minimas); }
    if (cambios.pct_sena !== undefined) { sets.push('pct_sena = ?'); params.push(cambios.pct_sena); }
    if (cambios.prioridad !== undefined) { sets.push('prioridad = ?'); params.push(cambios.prioridad); }
    if (cambios.activa !== undefined) { sets.push('activa = ?'); params.push(cambios.activa); }
    if (cambios.fecha_desde !== undefined) { sets.push('fecha_desde = ?'); params.push(cambios.fecha_desde); }
    if (cambios.fecha_hasta !== undefined) { sets.push('fecha_hasta = ?'); params.push(cambios.fecha_hasta); }
    if (!sets.length) return 0;
    sets.push('creado_en = ?'); params.push(ahoraISO);
    params.push(id);
    const result = await db.prepare(
        `UPDATE tarifas SET ${sets.join(', ')} WHERE id = ?`,
    ).bind(...params).run();
    return result?.meta?.changes ?? 0;
}


export async function eliminarTarifa(db, id) {
    const result = await db.prepare('DELETE FROM tarifas WHERE id = ?').bind(id).run();
    return result?.meta?.changes ?? 0;
}


export async function listarBloqueos(db) {
    const { results } = await db.prepare(
        `SELECT id, fecha_desde, fecha_hasta, motivo, creado_en
           FROM bloqueos
          ORDER BY datetime(fecha_desde)`,
    ).all();
    return results || [];
}


export async function eliminarBloqueo(db, id) {
    const result = await db.prepare('DELETE FROM bloqueos WHERE id = ?').bind(id).run();
    return result?.meta?.changes ?? 0;
}
