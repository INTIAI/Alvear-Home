const BASE = '/api/admin';

const avisoEl = document.getElementById('aviso');
const accesoEl = document.getElementById('acceso');
const panelEl = document.getElementById('panel');
const claveInput = document.getElementById('acceso-clave');
const sesionEl = document.getElementById('sesion-estado');
const salirEl = document.getElementById('btn-salir');
let tarifasCargadas = [];
let tarifaEnEdicion = '';

const pintarSesion = (dentro) => {
    sesionEl.textContent = dentro ? 'Sesión iniciada' : 'Sin sesión';
    sesionEl.dataset.estado = dentro ? 'adentro' : 'fuera';
    salirEl.hidden = !dentro;
};

const aviso = (texto, tipo = 'ok') => {
    avisoEl.textContent = texto;
    avisoEl.className = 'aviso ' + (tipo === 'ok' ? 'ok' : 'err');
    avisoEl.classList.remove('oculto');
    setTimeout(() => avisoEl.classList.add('oculto'), 4000);
};

const pedir = async (ruta, opciones = {}) => {
    const cabeceras = Object.assign({}, opciones.headers || {});
    try {
        const respuesta = await fetch(BASE + ruta, Object.assign(
            { credentials: 'same-origin' }, opciones, { headers: cabeceras },
        ));
        const texto = await respuesta.text();
        let datos = { ok: false };
        try { datos = JSON.parse(texto); } catch { datos = { ok: false }; }
        return { status: respuesta.status, datos };
    } catch (e) {
        return { status: 0, datos: { ok: false, error: 'Sin conexión con el servidor.' } };
    }
};

const pedirJSON = (ruta, cuerpo, metodo = 'POST') => pedir(ruta, {
    method: metodo,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
});

const formatear = (monto) => '$' + Number(monto).toLocaleString('es-AR');

const clsEstado = (estado) => {
    if (estado === 'pagada') return 'pagada';
    if (estado === 'pendiente') return 'pendiente';
    if (estado === 'cancelada') return 'cancelada';
    return 'expirada';
};

const celda = (texto) => {
    const td = document.createElement('td');
    td.textContent = (texto === null || texto === undefined || texto === '') ? '—' : String(texto);
    return td;
};

const celdaId = (valor) => {
    const td = document.createElement('td');
    const code = document.createElement('code');
    code.textContent = valor || '—';
    td.appendChild(code);
    return td;
};

const boton = (texto, tipo, id, accion) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn sm' + (tipo ? ' ' + tipo : '');
    b.textContent = texto;
    b.dataset.accion = accion;
    b.dataset.id = id;
    return b;
};

const conEspacio = (contenedor, elemento) => {
    if (contenedor.childNodes.length) contenedor.appendChild(document.createTextNode(' '));
    contenedor.appendChild(elemento);
};

const columnasDe = (tabla) => document.querySelectorAll('#' + tabla + ' thead th').length;

const filaVacia = (tabla, texto) => {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = columnasDe(tabla);
    td.className = 'vacio';
    td.textContent = texto;
    tr.appendChild(td);
    return tr;
};

const verificarAcceso = async () => {
    const { status } = await pedir('/tarifas');
    const sinAcceso = status === 401 || status === 403 || status === 0;
    if (sinAcceso) {
        accesoEl.classList.remove('oculto');
        panelEl.classList.add('oculto');
        pintarSesion(false);
        return false;
    }
    accesoEl.classList.add('oculto');
    panelEl.classList.remove('oculto');
    pintarSesion(true);
    return true;
};

const cargarReservas = async () => {
    const desde = document.getElementById('filtro-desde').value;
    const hasta = document.getElementById('filtro-hasta').value;
    const estado = document.getElementById('filtro-estado').value;
    const qs = new URLSearchParams();
    if (desde) qs.set('desde', desde);
    if (hasta) qs.set('hasta', hasta);
    if (estado) qs.set('estado', estado);
    const { status, datos } = await pedir('/reservas?' + qs.toString());
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudieron cargar las reservas.', 'err'); return; }

    const lista = datos.reservas || [];
    document.getElementById('t-total').textContent = String(lista.length);
    document.getElementById('t-pagada').textContent = String(
        lista.filter((r) => r.estado === 'pagada').length,
    );
    document.getElementById('t-pendiente').textContent = String(
        lista.filter((r) => r.estado === 'pendiente').length,
    );
    document.getElementById('t-senas').textContent = formatear(
        lista.reduce((s, r) => s + (r.estado === 'pagada' ? Number(r.sena) : 0), 0),
    );

    const cuerpo = document.getElementById('cuerpo-reservas');
    cuerpo.textContent = '';
    for (const r of lista) {
        const tr = document.createElement('tr');
        tr.appendChild(celdaId(r.id));
        tr.appendChild(celda(r.nombre));
        tr.appendChild(celda(r.correo));
        tr.appendChild(celda(r.telefono));
        tr.appendChild(celda(r.checkin));
        tr.appendChild(celda(r.checkout));
        tr.appendChild(celda(r.noches));
        tr.appendChild(celda(r.personas));
        tr.appendChild(celda(formatear(r.importe_total)));
        tr.appendChild(celda(formatear(r.sena)));

        const tdEstado = document.createElement('td');
        tdEstado.className = 'cel-estado badge ' + clsEstado(r.estado);
        tdEstado.textContent = r.estado || '—';
        tr.appendChild(tdEstado);

        tr.appendChild(celda(r.mp_payment_id));

        const tdAcciones = document.createElement('td');
        if (r.estado === 'pendiente') {
            tdAcciones.appendChild(boton('Marcar pagada', 'pagar', r.id, 'pagar'));
            conEspacio(tdAcciones, boton('Cancelar', 'cancelar', r.id, 'cancelar'));
        } else if (r.estado === 'pagada') {
            tdAcciones.appendChild(boton('Cancelar/reembolsar', 'cancelar', r.id, 'cancelar'));
        } else {
            tdAcciones.appendChild(boton('Reabrir', '', r.id, 'reabrir'));
        }
        tr.appendChild(tdAcciones);
        cuerpo.appendChild(tr);
    }
    if (!lista.length) cuerpo.appendChild(filaVacia('tabla-reservas', 'Todavía no hay reservas.'));
};

const cambiarEstado = async (id, estado) => {
    if (!confirm('¿Marcar la reserva ' + id + ' como ' + estado + '?')) return;
    const { status, datos } = await pedirJSON(
        '/reservas/' + encodeURIComponent(id) + '/estado', { estado },
    );
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudo cambiar el estado.', 'err'); return; }
    aviso('Estado actualizado.');
    await cargarReservas();
    await cargarCalendario(mesActual);
};

const cargarTarifas = async () => {
    const { status, datos } = await pedir('/tarifas');
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudieron cargar las tarifas.', 'err'); return; }

    const lista = datos.tarifas || [];
    tarifasCargadas = lista;
    const cuerpo = document.getElementById('cuerpo-tarifas');
    cuerpo.textContent = '';
    for (const t of lista) {
        const tr = document.createElement('tr');
        tr.appendChild(celdaId(t.id));
        tr.appendChild(celda(t.fecha_desde));
        tr.appendChild(celda(t.fecha_hasta));
        tr.appendChild(celda(formatear(t.precio_noche)));
        tr.appendChild(celda(t.noches_minimas));
        tr.appendChild(celda(t.pct_sena + '%'));
        tr.appendChild(celda(t.prioridad));
        tr.appendChild(celda(Number(t.activa) ? 'Sí' : 'No'));
        const td = document.createElement('td');
        td.appendChild(boton('Editar', '', t.id, 'editar-tarifa'));
        conEspacio(td, boton('Eliminar', 'eliminar', t.id, 'eliminar-tarifa'));
        tr.appendChild(td);
        cuerpo.appendChild(tr);
    }
    if (!lista.length) cuerpo.appendChild(filaVacia('tabla-tarifas', 'Sin tarifas cargadas.'));
    actualizarPreviewTemporada();
};

const cargarBloqueos = async () => {
    const { status, datos } = await pedir('/bloqueos');
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudieron cargar los bloqueos.', 'err'); return; }

    const lista = datos.bloqueos || [];
    const cuerpo = document.getElementById('cuerpo-bloqueos');
    cuerpo.textContent = '';
    for (const b of lista) {
        const tr = document.createElement('tr');
        tr.appendChild(celdaId(b.id));
        tr.appendChild(celda(b.fecha_desde));
        tr.appendChild(celda(b.fecha_hasta));
        tr.appendChild(celda(b.motivo));
        const td = document.createElement('td');
        td.appendChild(boton('Liberar', 'eliminar', b.id, 'eliminar-bloqueo'));
        tr.appendChild(td);
        cuerpo.appendChild(tr);
    }
    if (!lista.length) cuerpo.appendChild(filaVacia('tabla-bloqueos', 'Sin bloqueos de fechas.'));
};

const eliminarTarifa = async (id) => {
    if (!confirm('¿Eliminar la tarifa ' + id + '?')) return;
    const { status, datos } = await pedir('/tarifas/' + encodeURIComponent(id), { method: 'DELETE' });
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudo eliminar.', 'err'); return; }
    aviso('Tarifa eliminada.');
    await cargarTarifas();
    await cargarCalendario(mesActual);
};

const eliminarBloqueo = async (id) => {
    if (!confirm('¿Liberar el bloqueo ' + id + '?')) return;
    const { status, datos } = await pedir('/bloqueos/' + encodeURIComponent(id), { method: 'DELETE' });
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudo liberar.', 'err'); return; }
    aviso('Bloqueo eliminado.');
    await cargarBloqueos();
    await cargarCalendario(mesActual);
};

const delegado = (idTabla, mapa) => {
    const tabla = document.getElementById(idTabla);
    if (!tabla) return;
    tabla.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-accion]');
        if (!btn) return;
        const accion = mapa[btn.dataset.accion];
        if (accion) accion(btn.dataset.id);
    });
};

let mesActual = (() => { const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0'); })();

const cargarCalendario = async (mes) => {
    mesActual = mes;
    const titulo = document.getElementById('cal-titulo');
    if (titulo) titulo.textContent = mes;
    const { status, datos } = await pedir('/calendario?mes=' + encodeURIComponent(mes));
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudo cargar el calendario.', 'err'); return; }
    renderCalendario(mes, datos.reservas || [], datos.bloqueos || []);
};

const renderCalendario = (mes, reservas, bloqueos) => {
    const grid = document.getElementById('cal-grid');
    if (!grid) return;
    grid.textContent = '';
    const [a, m] = mes.split('-').map(Number);
    const primerDia = new Date(Date.UTC(a, m - 1, 1));
    const diasMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
    const offset = primerDia.getUTCDay();
    const ocupadoPor = new Map();
    for (const r of reservas) {
        if (r.estado === 'cancelada' || r.estado === 'expirada') continue;
        let cur = r.checkin;
        while (cur < r.checkout) {
            ocupadoPor.set(cur, r);
            const [y, mo, d] = cur.split('-').map(Number);
            const nd = new Date(Date.UTC(y, mo - 1, d + 1));
            cur = nd.toISOString().slice(0, 10);
        }
    }
    const bloqueadoPor = new Map();
    for (const b of bloqueos) {
        let cur = b.fecha_desde;
        while (cur < b.fecha_hasta) {
            bloqueadoPor.set(cur, b);
            const [y, mo, d] = cur.split('-').map(Number);
            const nd = new Date(Date.UTC(y, mo - 1, d + 1));
            cur = nd.toISOString().slice(0, 10);
        }
    }

    const diasSemana = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    for (const ds of diasSemana) {
        const h = document.createElement('div');
        h.className = 'cal-cab';
        h.textContent = ds;
        grid.appendChild(h);
    }
    for (let i = 0; i < offset; i += 1) {
        const v = document.createElement('div');
        v.className = 'cal-vacio';
        grid.appendChild(v);
    }
    for (let d = 1; d <= diasMes; d += 1) {
        const fecha = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const celda = document.createElement('div');
        celda.className = 'cal-dia';
        const num = document.createElement('span');
        num.className = 'cal-num';
        num.textContent = String(d);
        celda.appendChild(num);
        const r = ocupadoPor.get(fecha);
        const b = bloqueadoPor.get(fecha);
        if (r) {
            celda.classList.add('ocupada');
            const tag = document.createElement('span');
            tag.className = 'cal-tag';
            tag.textContent = (r.nombre || '').split(' ')[0] || 'Reserva';
            celda.appendChild(tag);
            celda.addEventListener('click', () => {
                const det = document.getElementById('cal-detalle');
                if (!det) return;
                det.textContent = '';
                const p = document.createElement('p');
                p.textContent = `${r.id} · ${r.nombre} · ${r.checkin} → ${r.checkout} · ${r.estado} · ${formatear(r.importe_total)}`;
                det.appendChild(p);
            });
        } else if (b) {
            celda.classList.add('bloqueada');
            const tag = document.createElement('span');
            tag.className = 'cal-tag';
            tag.textContent = b.motivo || 'Bloqueo';
            celda.appendChild(tag);
        } else {
            celda.classList.add('disponible');
        }
        grid.appendChild(celda);
    }
};

const cargarTodo = () => Promise.all([
    cargarReservas(), cargarTarifas(), cargarBloqueos(), cargarCalendario(mesActual),
]).catch((e) => aviso('Error cargando el panel: ' + e.message, 'err'));

const limpiarFormularioTarifa = () => {
    tarifaEnEdicion = '';
    ['tf-id', 'tf-desde', 'tf-hasta', 'tf-precio', 'tf-prioridad'].forEach((k) => {
        const el = document.getElementById(k);
        if (el) el.value = '';
    });
    const idEl = document.getElementById('tf-id');
    if (idEl) idEl.readOnly = false;
    const guardar = document.getElementById('btn-guardar-tarifa');
    if (guardar) guardar.textContent = 'Guardar tarifa';
    const cancelar = document.getElementById('btn-cancelar-edicion');
    if (cancelar) cancelar.classList.add('oculto');
    actualizarPreviewTemporada();
};

const editarTarifa = (id) => {
    const t = tarifasCargadas.find((x) => x.id === id);
    if (!t) return;
    tarifaEnEdicion = id;
    document.getElementById('tf-id').value = t.id;
    document.getElementById('tf-id').readOnly = true;
    document.getElementById('tf-desde').value = t.fecha_desde;
    document.getElementById('tf-hasta').value = t.fecha_hasta;
    document.getElementById('tf-precio').value = String(t.precio_noche);
    document.getElementById('tf-min').value = String(t.noches_minimas);
    document.getElementById('tf-pct').value = String(t.pct_sena);
    document.getElementById('tf-prioridad').value = String(t.prioridad);
    document.getElementById('tf-activa').value = String(Number(t.activa) ? 1 : 0);
    const guardar = document.getElementById('btn-guardar-tarifa');
    if (guardar) guardar.textContent = 'Actualizar tarifa';
    const cancelar = document.getElementById('btn-cancelar-edicion');
    if (cancelar) cancelar.classList.remove('oculto');
    actualizarPreviewTemporada();
    document.getElementById('tf-desde').focus();
};

document.getElementById('btn-guardar-tarifa').addEventListener('click', async () => {
    const id = document.getElementById('tf-id').value.trim();
    const cuerpo = {
        id,
        fecha_desde: document.getElementById('tf-desde').value,
        fecha_hasta: document.getElementById('tf-hasta').value,
        precio_noche: Number(document.getElementById('tf-precio').value),
        noches_minimas: Number(document.getElementById('tf-min').value) || 1,
        pct_sena: Number(document.getElementById('tf-pct').value) || 30,
        prioridad: Number(document.getElementById('tf-prioridad').value) || 0,
        activa: Number(document.getElementById('tf-activa').value),
    };
    if (!cuerpo.id || !cuerpo.fecha_desde || !cuerpo.fecha_hasta || !cuerpo.precio_noche) {
        aviso('Completá id, fechas y precio.', 'err');
        return;
    }
    const enEdicion = Boolean(tarifaEnEdicion);
    const ruta = enEdicion ? '/tarifas/' + encodeURIComponent(tarifaEnEdicion) : '/tarifas';
    const metodo = enEdicion ? 'PUT' : 'POST';
    const { status, datos } = await pedirJSON(ruta, cuerpo, metodo);
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso(datos.error || 'No se pudo guardar la tarifa.', 'err'); return; }
    aviso(enEdicion ? 'Tarifa actualizada.' : 'Tarifa guardada.');
    limpiarFormularioTarifa();
    await cargarTarifas();
    await cargarCalendario(mesActual);
});

const btnCancelarEdicion = document.getElementById('btn-cancelar-edicion');
if (btnCancelarEdicion) btnCancelarEdicion.addEventListener('click', limpiarFormularioTarifa);

const nochesEntreISO = (desde, hasta) => {
    if (!desde || !hasta || desde >= hasta) return 0;
    const a = Date.parse(desde + 'T00:00:00Z');
    const b = Date.parse(hasta + 'T00:00:00Z');
    return Math.round((b - a) / 86400000);
};

const sumarDiaISO = (iso) => {
    const [a, m, d] = iso.split('-').map(Number);
    const f = new Date(Date.UTC(a, m - 1, d + 1));
    const p2 = (n) => String(n).padStart(2, '0');
    return `${f.getUTCFullYear()}-${p2(f.getUTCMonth() + 1)}-${p2(f.getUTCDate())}`;
};

const etiquetaTemporada = (id) => {
    const raw = String(id || '');
    if (/^especial/i.test(raw)) return 'Temporada especial';
    if (/^alta/i.test(raw)) return 'Temporada alta';
    if (/^media/i.test(raw)) return 'Temporada media';
    if (/^baja/i.test(raw)) return 'Temporada baja';
    return raw || 'Tarifa';
};

// Previsualización de temporada según fechas ingresadas. Cotiza noche por
// noche con la misma prioridad que el motor real (espejo de cotizarEstadia
// en lib/reservas-core.js: mantener sincronizados) para no mostrar un
// precio que después no se va a aplicar.
function actualizarPreviewTemporada() {
    const desde = document.getElementById('tf-desde').value;
    const hasta = document.getElementById('tf-hasta').value;
    const el = document.getElementById('preview-temporada');
    if (!el) return;
    if (!desde || !hasta || desde >= hasta) {
        el.textContent = 'Elegí un rango válido para ver qué temporada se aplica.';
        el.dataset.estado = 'neutro';
        return;
    }

    const activas = tarifasCargadas.filter((t) => Number(t.activa) === 1);
    const tramos = new Map();
    let d = desde;
    let sinTarifa = false;
    while (d < hasta) {
        // fecha_hasta es checkout máximo: la noche [d, d+1) necesita que la
        // tarifa llegue hasta d+1 (misma semántica que el motor del server).
        const nocheFin = sumarDiaISO(d);
        const candidatas = activas
            .filter((t) => t.fecha_desde <= d && t.fecha_hasta >= nocheFin)
            .sort((a, b) => (Number(b.prioridad) - Number(a.prioridad))
                || (Number(b.precio_noche) - Number(a.precio_noche))
                || String(a.fecha_desde).localeCompare(String(b.fecha_desde)));
        if (!candidatas.length) { sinTarifa = true; break; }
        const elegida = candidatas[0];
        tramos.set(elegida, (tramos.get(elegida) || 0) + 1);
        d = sumarDiaISO(d);
    }

    if (sinTarifa) {
        const solapadas = activas.filter((t) => t.fecha_desde < hasta && t.fecha_hasta > desde);
        el.textContent = solapadas.length
            ? 'El rango cruza temporadas o tiene noches sin cobertura. '
                + 'Cargá tarifas que cubran todas las noches para habilitar la reserva online.'
            : 'No hay tarifa activa que cubra ese rango. Cargá una tarifa antes de abrir esas fechas.';
        el.dataset.estado = 'err';
        return;
    }

    const lista = [...tramos.entries()];
    const noches = nochesEntreISO(desde, hasta);
    const total = lista.reduce((acc, [t, n]) => acc + Number(t.precio_noche) * n, 0);
    const nochesMinimas = Math.max(...lista.map(([t]) => Number(t.noches_minimas) || 1));
    const dominante = lista.map(([t]) => t)
        .sort((a, b) => (Number(b.prioridad) - Number(a.prioridad))
            || (Number(b.precio_noche) - Number(a.precio_noche)))[0];
    const pctSena = Number(dominante.pct_sena) || 30;
    const sena = Math.round(total * pctSena / 100);

    if (lista.length === 1) {
        const t = lista[0][0];
        el.textContent = `${etiquetaTemporada(t.id)} · ${formatear(t.precio_noche)}/noche · `
            + `mín. ${t.noches_minimas} noches · seña ${t.pct_sena}% (${formatear(sena)})`;
    } else {
        const detalle = lista
            .map(([t, n]) => `${etiquetaTemporada(t.id)} ×${n}`)
            .join(' + ');
        el.textContent = `${detalle} · total ${formatear(total)} · `
            + `mín. ${nochesMinimas} noches · seña ${pctSena}% (${formatear(sena)})`;
    }
    el.dataset.estado = 'ok';
}

document.getElementById('tf-desde').addEventListener('change', actualizarPreviewTemporada);
document.getElementById('tf-hasta').addEventListener('change', actualizarPreviewTemporada);

document.getElementById('btn-guardar-bloqueo').addEventListener('click', async () => {
    const cuerpo = {
        id: document.getElementById('bl-id').value.trim(),
        fecha_desde: document.getElementById('bl-desde').value,
        fecha_hasta: document.getElementById('bl-hasta').value,
        motivo: document.getElementById('bl-motivo').value.trim(),
    };
    if (!cuerpo.id || !cuerpo.fecha_desde || !cuerpo.fecha_hasta) {
        aviso('Completá id y fechas.', 'err');
        return;
    }
    const { status, datos } = await pedirJSON('/bloqueos', cuerpo);
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso(datos.error || 'No se pudo crear el bloqueo.', 'err'); return; }
    aviso('Fechas bloqueadas.');
    ['bl-id', 'bl-desde', 'bl-hasta', 'bl-motivo'].forEach((k) => {
        document.getElementById(k).value = '';
    });
    await cargarBloqueos();
    await cargarCalendario(mesActual);
});

document.getElementById('btn-refrescar').addEventListener('click', cargarReservas);

salirEl.addEventListener('click', async () => {
    await pedirJSON('/logout', {}, 'POST');
    accesoEl.classList.remove('oculto');
    panelEl.classList.add('oculto');
    pintarSesion(false);
    claveInput.value = '';
    claveInput.focus();
});

document.getElementById('filtro-estado').addEventListener('change', cargarReservas);
document.getElementById('filtro-desde').addEventListener('change', cargarReservas);
document.getElementById('filtro-hasta').addEventListener('change', cargarReservas);

const calPrev = document.getElementById('cal-prev');
if (calPrev) calPrev.addEventListener('click', () => {
    const [a, m] = mesActual.split('-').map(Number);
    const d = new Date(Date.UTC(a, m - 2, 1));
    cargarCalendario(d.toISOString().slice(0, 7));
});
const calNext = document.getElementById('cal-next');
if (calNext) calNext.addEventListener('click', () => {
    const [a, m] = mesActual.split('-').map(Number);
    const d = new Date(Date.UTC(a, m, 1));
    cargarCalendario(d.toISOString().slice(0, 7));
});

delegado('cuerpo-reservas', {
    pagar: (id) => cambiarEstado(id, 'pagada'),
    cancelar: (id) => cambiarEstado(id, 'cancelada'),
    reabrir: (id) => cambiarEstado(id, 'pendiente'),
});
delegado('cuerpo-tarifas', {
    'eliminar-tarifa': eliminarTarifa,
    'editar-tarifa': editarTarifa,
});
delegado('cuerpo-bloqueos', { 'eliminar-bloqueo': eliminarBloqueo });

document.getElementById('acceso-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const clave = claveInput.value.trim();
    if (!clave) return;
    const { status, datos } = await pedirJSON('/login', { clave });
    if (status !== 200 || !datos.ok) {
        aviso('Clave incorrecta o sin permiso para entrar.', 'err');
        return;
    }
    claveInput.value = '';
    aviso('Sesión iniciada.');
    const ok = await verificarAcceso();
    if (ok) await cargarTodo();
});

const arrancar = async () => {
    try {
        const ok = await verificarAcceso();
        if (ok) await cargarTodo();
    } catch (e) {
        aviso('No se pudo conectar con el panel.', 'err');
        accesoEl.classList.remove('oculto');
    }
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arrancar);
} else {
    arrancar();
}
