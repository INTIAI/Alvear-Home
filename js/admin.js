const BASE = '/api/admin';
const CLAVE_SESION = 'alvear_admin_token';

const avisoEl = document.getElementById('aviso');
const accesoEl = document.getElementById('acceso');
const panelEl = document.getElementById('panel');
const claveInput = document.getElementById('acceso-clave');
const sesionEl = document.getElementById('sesion-estado');
const salirEl = document.getElementById('btn-salir');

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

const leerClave = () => {
    try { return sessionStorage.getItem(CLAVE_SESION) || ''; } catch { return ''; }
};

const guardarClave = (valor) => {
    try {
        if (valor) sessionStorage.setItem(CLAVE_SESION, valor);
        else sessionStorage.removeItem(CLAVE_SESION);
    } catch {   }
};

const pedir = async (ruta, opciones = {}) => {
    const cabeceras = Object.assign({}, opciones.headers || {});
    const clave = leerClave();
    if (clave) cabeceras.Authorization = 'Bearer ' + clave;
    const respuesta = await fetch(BASE + ruta, Object.assign(
        { credentials: 'same-origin' }, opciones, { headers: cabeceras },
    ));
    const datos = await respuesta.json().catch(() => ({ ok: false }));
    return { status: respuesta.status, datos };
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
    const sinAcceso = status === 401 || status === 403;
    if (sinAcceso) {
        if (leerClave()) guardarClave('');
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
};

const cargarTarifas = async () => {
    const { status, datos } = await pedir('/tarifas');
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudieron cargar las tarifas.', 'err'); return; }

    const lista = datos.tarifas || [];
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
        tr.appendChild(celda(Number(t.activa) ? 'Sí' : 'No'));
        const td = document.createElement('td');
        td.appendChild(boton('Eliminar', 'eliminar', t.id, 'eliminar-tarifa'));
        tr.appendChild(td);
        cuerpo.appendChild(tr);
    }
    if (!lista.length) cuerpo.appendChild(filaVacia('tabla-tarifas', 'Sin tarifas cargadas.'));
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
};

const eliminarBloqueo = async (id) => {
    if (!confirm('¿Liberar el bloqueo ' + id + '?')) return;
    const { status, datos } = await pedir('/bloqueos/' + encodeURIComponent(id), { method: 'DELETE' });
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso('No se pudo liberar.', 'err'); return; }
    aviso('Bloqueo eliminado.');
    await cargarBloqueos();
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

const cargarTodo = () => Promise.all([
    cargarReservas(), cargarTarifas(), cargarBloqueos(),
]).catch((e) => aviso('Error cargando el panel: ' + e.message, 'err'));

document.getElementById('btn-guardar-tarifa').addEventListener('click', async () => {
    const cuerpo = {
        id: document.getElementById('tf-id').value.trim(),
        fecha_desde: document.getElementById('tf-desde').value,
        fecha_hasta: document.getElementById('tf-hasta').value,
        precio_noche: Number(document.getElementById('tf-precio').value),
        noches_minimas: Number(document.getElementById('tf-min').value) || 1,
        pct_sena: Number(document.getElementById('tf-pct').value) || 30,
        activa: Number(document.getElementById('tf-activa').value),
    };
    if (!cuerpo.id || !cuerpo.fecha_desde || !cuerpo.fecha_hasta || !cuerpo.precio_noche) {
        aviso('Completá id, fechas y precio.', 'err');
        return;
    }
    const { status, datos } = await pedirJSON('/tarifas', cuerpo);
    if (status === 401 || status === 403) { await verificarAcceso(); return; }
    if (!datos.ok) { aviso(datos.error || 'No se pudo guardar la tarifa.', 'err'); return; }
    aviso('Tarifa guardada.');
    ['tf-id', 'tf-desde', 'tf-hasta', 'tf-precio'].forEach((k) => {
        document.getElementById(k).value = '';
    });
    await cargarTarifas();
});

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
});

document.getElementById('btn-refrescar').addEventListener('click', cargarReservas);

salirEl.addEventListener('click', () => {
    guardarClave('');
    claveInput.value = '';
    accesoEl.classList.remove('oculto');
    panelEl.classList.add('oculto');
    pintarSesion(false);
    claveInput.focus();
});document.getElementById('filtro-estado').addEventListener('change', cargarReservas);
document.getElementById('filtro-desde').addEventListener('change', cargarReservas);
document.getElementById('filtro-hasta').addEventListener('change', cargarReservas);

delegado('cuerpo-reservas', {
    pagar: (id) => cambiarEstado(id, 'pagada'),
    cancelar: (id) => cambiarEstado(id, 'cancelada'),
    reabrir: (id) => cambiarEstado(id, 'pendiente'),
});
delegado('cuerpo-tarifas', { 'eliminar-tarifa': eliminarTarifa });
delegado('cuerpo-bloqueos', { 'eliminar-bloqueo': eliminarBloqueo });

document.getElementById('acceso-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const clave = claveInput.value.trim();
    if (!clave) return;
    guardarClave(clave);
    const ok = await verificarAcceso();
    if (!ok) {
        aviso('Clave incorrecta o sin permiso para entrar.', 'err');
        return;
    }
    claveInput.value = '';
    aviso('Sesión iniciada.');
    await cargarTodo();
});

const arrancar = async () => {
    const ok = await verificarAcceso();
    if (ok) await cargarTodo();
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arrancar);
} else {
    arrancar();
}
