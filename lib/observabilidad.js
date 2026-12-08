// ============================================================
// lib/observabilidad.js — logs estructurados sin PII
// Zero-dependency. Cada línea es JSON con ts, nivel y evento.
// Las claves sensibles se redactan antes de serializar: nunca se
// escriben nombres, correos, teléfonos, IPs ni credenciales.
// ============================================================

const CLAVES_SENSIBLES = /(nombre|correo|email|telefono|tel[eé]fono|ip|token|secreto|secret|password|clave|autoriz[aá]cion|cookie|session|consent)/i;

const NIVELES = new Set(['debug', 'info', 'warn', 'error']);

export function redactar(valor, profundidad = 0) {
    if (valor === null || valor === undefined) return valor;
    if (profundidad > 4) return '[truncado]';
    if (Array.isArray(valor)) {
        return valor.slice(0, 20).map((v) => redactar(v, profundidad + 1));
    }
    if (typeof valor === 'object') {
        const salida = {};
        for (const [k, v] of Object.entries(valor)) {
            salida[k] = CLAVES_SENSIBLES.test(k) ? '[redactado]' : redactar(v, profundidad + 1);
        }
        return salida;
    }
    if (typeof valor === 'string' && valor.length > 300) {
        return `${valor.slice(0, 300)}…`;
    }
    return valor;
}

export function logEvento(nivel, evento, datos = {}) {
    const nivelSeguro = NIVELES.has(nivel) ? nivel : 'info';
    const linea = {
        ts: new Date().toISOString(),
        nivel: nivelSeguro,
        evento: String(evento || 'sin_evento').slice(0, 80),
        ...redactar(datos),
    };
    try {
        console[nivelSeguro](JSON.stringify(linea));
    } catch {
        // Un fallo de logging jamás debe romper la request.
    }
}
