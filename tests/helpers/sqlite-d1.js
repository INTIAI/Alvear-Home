// ============================================================
// tests/helpers/sqlite-d1.js — Adaptador D1 sobre node:sqlite
// Permite correr el SQL REAL de lib/reservas-store.js en tests
// herméticos (en memoria, cero servicios externos). Reproduce el
// contrato mínimo que usa el store:
//   db.prepare(sql).bind(...).first() | .all() | .run()
//   db.batch([stmt, ...])
// ============================================================
import { DatabaseSync } from 'node:sqlite';

/**
 * Crea una "base D1" en memoria con esquema recién creado.
 * @param {() => void} [antesDeInit] hook para resetear el flag de
 *   esquema del store antes de init (el flag es por módulo).
 */
export function crearD1() {
    const sqlite = new DatabaseSync(':memory:');
    return {
        prepare(sql) {
            return {
                _args: [],
                bind(...args) {
                    this._args = args;
                    return this;
                },
                async first() {
                    const fila = sqlite.prepare(sql).get(...this._args);
                    return fila === undefined ? null : fila;
                },
                async all() {
                    return { results: sqlite.prepare(sql).all(...this._args) };
                },
                async run() {
                    const info = sqlite.prepare(sql).run(...this._args);
                    return { success: true, meta: { changes: Number(info.changes) } };
                },
            };
        },
        async batch(stmts) {
            const salidas = [];
            for (const stmt of stmts) {
                salidas.push(await stmt.run());
            }
            return salidas;
        },
        /** Extra: consultar filas crudas desde los tests. */
        _sql(sql, ...args) {
            return sqlite.prepare(sql).all(...args);
        },
    };
}
