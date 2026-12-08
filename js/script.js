"use strict";




const AppConfig = {
    nombreNegocio: "Alvear Home",
    capacidadBase: 2,


    endpointLead: "/api/lead",
    endpointReserve: "/api/reserve",
    endpointAvailability: "/api/availability",
    timeoutMs: 10000
};


const idempotencyKey = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`;


const utmParams = (() => {
    const p = new URLSearchParams(window.location.search);
    const guardar = (k) => {
        const v = p.get(k);
        if (v) { try { sessionStorage.setItem(k, v); } catch {   } }
        return v;
    };
    const leer = (k) => {
        const v = guardar(k) || (() => { try { return sessionStorage.getItem(k); } catch { return null; } })();
        return v || '';
    };
    return { source: leer('utm_source'), medium: leer('utm_medium'), campaign: leer('utm_campaign') };
})();






const fechaLocalISO = (fecha = new Date()) => {
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');
    return `${anio}-${mes}-${dia}`;
};


const parseFechaLocalISO = (iso) => {
    const [anio, mes, dia] = iso.split('-').map(Number);
    return new Date(anio, mes - 1, dia);
};

document.addEventListener('DOMContentLoaded', () => {




    const form = document.getElementById('form-reserva-inteligente');
    const inputCheckin = document.getElementById('checkin');
    const inputCheckout = document.getElementById('checkout');
    const contadorNoches = document.getElementById('contador-noches');
    

    const seccionPresupuesto = document.getElementById('seccion-presupuesto');
    const btnAbrirPresupuesto = document.getElementById('btn-abrir-presupuesto');
    const btnEnviarPresupuesto = document.getElementById('btn-enviar-presupuesto');
    

    const inputPersonas = document.getElementById('personas');
    const inputNombre = document.getElementById('nombre'); 
    const inputCorreo = document.getElementById('correo');
    const inputTelefono = document.getElementById('telefono');
    const mensajeExclusividad = document.getElementById('mensaje-exclusividad');
    const mensajeExito = document.getElementById('mensaje-exito');
    const avisoDisponible = document.getElementById('aviso-disponible');
    const accionesReserva = document.getElementById('acciones-reserva');
    const btnEnviarConsulta = document.getElementById('btn-enviar-consulta');


    const errorFechas = document.getElementById('error-fechas');
    const errorFormulario = document.getElementById('error-formulario');

    const mostrarError = (elemento, mensaje) => {
        if (!elemento) return;
        elemento.textContent = mensaje;
        elemento.classList.remove('oculto');
        elemento.classList.add('visible');
    };
    const ocultarError = (elemento) => {
        if (!elemento) return;
        elemento.classList.add('oculto');
        elemento.classList.remove('visible');
    };







    const avisoPago = document.getElementById('aviso-pago');
    if (avisoPago) {
        const estadoPago = new URLSearchParams(window.location.search).get('pago');
        const textosPago = {
            aprobado: '¡Listo! Recibimos tu pago. A la brevedad te escribimos a tu correo con la confirmación de la reserva.',
            pendiente: 'Tu pago está en proceso. En cuanto se confirme te escribimos a tu correo con la reserva.',
            rechazado: 'El pago no se completó. Podés intentarlo de nuevo desde el formulario o escribirnos por WhatsApp.'
        };
        if (estadoPago && textosPago[estadoPago]) {
            avisoPago.textContent = textosPago[estadoPago];
            if (estadoPago === 'aprobado') avisoPago.classList.add('aviso-ok');
            if (estadoPago === 'rechazado') avisoPago.classList.add('aviso-error');
            avisoPago.classList.remove('oculto');
            avisoPago.classList.add('visible');
            window.history.replaceState({}, '', window.location.pathname + window.location.hash);
            setTimeout(() => {
                document.getElementById('contacto')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 150);
        }
    }

    // Disponibilidad real: contadores calculados desde D1 vía
    // /api/availability?mes=YYYY-MM. Si la API no puede verificar (sin base,
    // error o límite) no se muestra nada: nunca inventamos escasez.
    const disponibilidadViva = document.getElementById('disponibilidad-viva');
    if (disponibilidadViva) {
        const mesISO = (anio, mes) => `${anio}-${String(mes).padStart(2, '0')}`;
        const diasDelMes = (anio, mes) => new Date(anio, mes, 0).getDate();
        const nombreMes = (mes) => new Intl.DateTimeFormat('es-AR', { month: 'long' })
            .format(new Date(2000, mes - 1, 1));
        const fechaCorta = (iso) => {
            const [a, m, d] = iso.split('-').map(Number);
            return new Intl.DateTimeFormat('es-AR', {
                weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
            }).format(new Date(Date.UTC(a, m - 1, d))).replace(/\./g, '').replace(/,\s*/g, ' ');
        };
        const pedirMes = async (anio, mes) => {
            const respuesta = await fetch(
                `${AppConfig.endpointAvailability}?mes=${mesISO(anio, mes)}`,
                { headers: { Accept: 'application/json' } },
            );
            if (!respuesta.ok) return null;
            const datos = await respuesta.json();
            if (!datos || datos.verificado !== true || !Array.isArray(datos.fechas)) return null;
            return new Set(datos.fechas);
        };

        const actualizarDisponibilidadViva = async () => {
            try {
                const hoy = fechaLocalISO();
                const [anio, mes] = hoy.slice(0, 7).split('-').map(Number);
                const diaHoy = Number(hoy.slice(8, 10));
                const ocupadas = await pedirMes(anio, mes);
                if (!ocupadas) return;

                const libres = [];
                for (let d = diaHoy; d <= diasDelMes(anio, mes); d += 1) {
                    const iso = `${mesISO(anio, mes)}-${String(d).padStart(2, '0')}`;
                    if (!ocupadas.has(iso)) libres.push(iso);
                }

                let proxima = libres[0] || null;
                for (let salto = 1; !proxima && salto <= 3; salto += 1) {
                    const f = new Date(anio, mes - 1 + salto, 1);
                    const a = f.getFullYear();
                    const m = f.getMonth() + 1;
                    const ocupadasSig = await pedirMes(a, m);
                    if (!ocupadasSig) break;
                    for (let d = 1; d <= diasDelMes(a, m); d += 1) {
                        const iso = `${mesISO(a, m)}-${String(d).padStart(2, '0')}`;
                        if (!ocupadasSig.has(iso)) { proxima = iso; break; }
                    }
                }

                const partes = [];
                if (libres.length > 0) {
                    partes.push(`Quedan ${libres.length} ${libres.length === 1
                        ? 'noche libre' : 'noches libres'} en ${nombreMes(mes)}`);
                } else {
                    partes.push(`Sin noches libres en ${nombreMes(mes)}`);
                }
                partes.push(proxima
                    ? `próxima noche libre: ${fechaCorta(proxima)}`
                    : 'consultá por WhatsApp para otras fechas');

                disponibilidadViva.textContent = partes.join(' · ');
                disponibilidadViva.classList.remove('oculto');
            } catch {
                // Sin datos verificados no se publica ningún contador.
            }
        };

        actualizarDisponibilidadViva();
    }

    if (form) {

        const hoy = fechaLocalISO();
        inputCheckin.min = hoy;


        const validarFechas = () => {
            const checkin = inputCheckin.value;
            const checkout = inputCheckout.value;
            if (!checkin) {
                return { ok: false, campo: inputCheckin, mensaje: 'Elegí la fecha de ingreso.' };
            }
            if (!checkout) {
                return { ok: false, campo: inputCheckout, mensaje: 'Elegí la fecha de egreso.' };
            }
            if (checkin < hoy) {
                return { ok: false, campo: inputCheckin, mensaje: 'La fecha de ingreso no puede ser pasada.' };
            }
            if (checkout <= checkin) {
                return { ok: false, campo: inputCheckout, mensaje: 'El egreso debe ser posterior al ingreso.' };
            }
            return { ok: true };
        };

        // Resumen orientativo antes de pagar: noches, temporada, total y seña.
        // Usa /api/tarifas y cotiza por noche (espejo de cotizarEstadia en
        // lib/reservas-core.js: mantener sincronizados). El importe final
        // siempre lo confirma /api/reserve.
        let tarifasPublicas = [];

        const moneda = (monto) => '$' + Number(monto).toLocaleString('es-AR');

        const sumarDia = (iso) => {
            const [a, m, d] = iso.split('-').map(Number);
            const f = new Date(Date.UTC(a, m - 1, d + 1));
            const p2 = (n) => String(n).padStart(2, '0');
            return `${f.getUTCFullYear()}-${p2(f.getUTCMonth() + 1)}-${p2(f.getUTCDate())}`;
        };

        const temporadaLabel = (id) => {
            const raw = String(id || '');
            if (/^especial/i.test(raw)) return 'temporada especial';
            if (/^alta/i.test(raw)) return 'temporada alta';
            if (/^media/i.test(raw)) return 'temporada media';
            if (/^baja/i.test(raw)) return 'temporada baja';
            return 'tarifa';
        };

        // Cotiza noche por noche: cada noche toma la tarifa activa de mayor
        // prioridad que la cubre; null si alguna noche queda sin tarifa.
        const cotizarEstadiaLocal = (desde, hasta) => {
            const activas = tarifasPublicas.filter((t) => Number(t.activa) !== 0);
            if (!activas.length) return null;
            const tramos = new Map();
            let d = desde;
            let iteraciones = 0;
            while (d < hasta && iteraciones < 400) {
                iteraciones += 1;
                // fecha_hasta es checkout máximo: la noche [d, d+1) necesita
                // que la tarifa llegue hasta d+1 (misma semántica que el server).
                const nocheFin = sumarDia(d);
                const candidatas = activas
                    .filter((t) => t.fecha_desde <= d && t.fecha_hasta >= nocheFin)
                    .sort((a, b) => (Number(b.prioridad) - Number(a.prioridad))
                        || (Number(b.precio_noche) - Number(a.precio_noche))
                        || String(a.fecha_desde).localeCompare(String(b.fecha_desde)));
                if (!candidatas.length) return null;
                const elegida = candidatas[0];
                tramos.set(elegida, (tramos.get(elegida) || 0) + 1);
                d = sumarDia(d);
            }
            if (d < hasta) return null;
            const usadas = [...tramos.entries()].map(([tarifa, noches]) => ({ tarifa, noches }));
            const total = usadas.reduce(
                (acc, t) => acc + Number(t.tarifa.precio_noche) * t.noches,
                0,
            );
            const dominante = usadas.map((t) => t.tarifa).sort((a, b) =>
                (Number(b.prioridad) - Number(a.prioridad))
                || (Number(b.precio_noche) - Number(a.precio_noche))
                || String(a.fecha_desde).localeCompare(String(b.fecha_desde)))[0];
            return {
                noches: usadas.reduce((acc, t) => acc + t.noches, 0),
                total,
                pctSena: Number(dominante.pct_sena) || 30,
                nochesMinimas: Math.max(...usadas.map((t) => Number(t.tarifa.noches_minimas) || 1)),
                tramos: usadas
                    .map((t) => ({ id: t.tarifa.id, noches: t.noches }))
                    .sort((a, b) => b.noches - a.noches),
            };
        };

        const pintarResumen = (noches, texto) => {
            if (!contadorNoches) return;
            contadorNoches.textContent = '';
            const strong = document.createElement('strong');
            strong.textContent = String(noches);
            contadorNoches.appendChild(strong);
            contadorNoches.appendChild(document.createTextNode(' ' + texto));
            contadorNoches.classList.remove('oculto');
            contadorNoches.classList.add('visible');
        };

        const ocultarResumen = () => {
            if (!contadorNoches) return;
            contadorNoches.classList.add('oculto');
            contadorNoches.classList.remove('visible');
            contadorNoches.textContent = '';
        };

        const actualizarResumen = () => {
            const desde = inputCheckin.value;
            const hasta = inputCheckout.value;
            if (!desde || !hasta || hasta <= desde) {
                ocultarResumen();
                return;
            }
            const noches = Math.round(
                (Date.parse(hasta + 'T00:00:00') - Date.parse(desde + 'T00:00:00')) / 86400000,
            );
            if (noches <= 0) {
                ocultarResumen();
                return;
            }

            const cotizacion = cotizarEstadiaLocal(desde, hasta);

            if (!cotizacion) {
                const cruza = tarifasPublicas.some(
                    (t) => t.fecha_desde < hasta && t.fecha_hasta > desde,
                );
                pintarResumen(noches, cruza
                    ? 'noches · el rango cruza temporadas: te cotizamos a mano por WhatsApp.'
                    : 'noches · sin tarifa online para estas fechas: consultanos por WhatsApp.');
                return;
            }

            if (cotizacion.nochesMinimas > noches) {
                pintarResumen(noches,
                    `noches · ${temporadaLabel(cotizacion.tramos[0].id)} · mínimo `
                    + `${cotizacion.nochesMinimas} noches.`);
                return;
            }

            const sena = Math.round(cotizacion.total * cotizacion.pctSena / 100);
            const multi = cotizacion.tramos.length > 1;
            const detalle = cotizacion.tramos
                .map((t) => `${temporadaLabel(t.id)}${multi && t.noches > 1 ? ' ×' + t.noches : ''}`)
                .join(' + ');
            pintarResumen(noches,
                `noches · ${detalle} · total estimado ${moneda(cotizacion.total)} · `
                + `seña ${cotizacion.pctSena}% (${moneda(sena)})`);
        };

        const cargarTarifasPublicas = async () => {
            try {
                const respuesta = await fetch('/api/tarifas', {
                    headers: { Accept: 'application/json' },
                });
                if (!respuesta.ok) return;
                const datos = await respuesta.json();
                if (Array.isArray(datos.tarifas)) {
                    tarifasPublicas = datos.tarifas;
                    actualizarResumen();
                }
            } catch {
                // Sin tarifas públicas el flujo de consulta/reserva sigue igual.
            }
        };

        inputCheckin.addEventListener('change', actualizarResumen);
        inputCheckout.addEventListener('change', actualizarResumen);
        cargarTarifasPublicas();

        inputCheckin.addEventListener('change', () => {
            ocultarError(errorFechas);
            ocultarError(errorFormulario);
            if (inputCheckin.value) {
                const fechaIngreso = parseFechaLocalISO(inputCheckin.value);
                fechaIngreso.setDate(fechaIngreso.getDate() + 1);
                const minCheckout = fechaLocalISO(fechaIngreso);
                inputCheckout.min = minCheckout;


                if (inputCheckout.value && inputCheckout.value < minCheckout) {
                    inputCheckout.value = '';
                }
            }
        });

        inputCheckout.addEventListener('change', () => ocultarError(errorFechas));

        const ocultarAvisoDisponible = () => {
            if (!avisoDisponible) return;
            avisoDisponible.classList.add('oculto');
            avisoDisponible.classList.remove('visible');
        };
        inputCheckin.addEventListener('change', ocultarAvisoDisponible);
        inputCheckout.addEventListener('change', ocultarAvisoDisponible);




        btnAbrirPresupuesto.addEventListener('click', async () => {
            ocultarError(errorFechas);




            const validacion = validarFechas();
            if (!validacion.ok) {
                mostrarError(errorFechas, validacion.mensaje);
                validacion.campo.focus();
                return;
            }





            btnAbrirPresupuesto.disabled = true;
            btnAbrirPresupuesto.innerText = "VERIFICANDO...";
            let disponibleConfirmado = false;
            try {
                const control = new AbortController();
                const reloj = setTimeout(() => control.abort(), AppConfig.timeoutMs);
                const respuesta = await fetch(
                    `${AppConfig.endpointAvailability}?checkin=${encodeURIComponent(inputCheckin.value)}&checkout=${encodeURIComponent(inputCheckout.value)}`,
                    { signal: control.signal }
                );
                clearTimeout(reloj);
                const datos = await respuesta.json().catch(() => ({}));
                if (respuesta.ok && datos && datos.disponible === false) {
                    mostrarError(errorFechas, 'Esas fechas ya están reservadas. Elegí otras.');
                    inputCheckin.focus();
                    return;
                }
                if (respuesta.ok && datos && datos.disponible !== false) disponibleConfirmado = true;
            } catch {

            } finally {
                btnAbrirPresupuesto.disabled = false;
                btnAbrirPresupuesto.innerText = "Ver Disponibilidad";
            }

            seccionPresupuesto.classList.remove('oculto');
            seccionPresupuesto.classList.add('visible');
            accionesReserva?.classList.remove('oculto');
            accionesReserva?.classList.add('visible');

            btnAbrirPresupuesto.classList.add('oculto');

            inputPersonas.required = true;
            inputNombre.required = true;
            inputCorreo.required = true;

            if (disponibleConfirmado && avisoDisponible) {
                const noches = Math.round(
                    (Date.parse(`${inputCheckout.value}T00:00:00`) - Date.parse(`${inputCheckin.value}T00:00:00`)) / 86400000
                );
                const textoNoches = noches === 1 ? '1 noche' : `${noches} noches`;
                avisoDisponible.textContent = `✓ Fechas disponibles · ${textoNoches}`;
                avisoDisponible.classList.remove('oculto');
                avisoDisponible.classList.add('visible');
            }

            inputNombre.focus();
        });




        inputPersonas.addEventListener('input', () => {
            const cantidad = parseInt(inputPersonas.value) || 0;
            if (cantidad > AppConfig.capacidadBase) {
                mensajeExclusividad.classList.remove('oculto');
                mensajeExclusividad.classList.add('visible');
            } else {
                mensajeExclusividad.classList.add('oculto');
                mensajeExclusividad.classList.remove('visible');
            }
        });




        const postJSON = async (endpoint, payload) => {
            const control = new AbortController();
            const reloj = setTimeout(() => control.abort(), AppConfig.timeoutMs);
            try {
                const respuesta = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                    signal: control.signal
                });
                const datos = await respuesta.json().catch(() => ({}));
                return { ok: respuesta.ok, status: respuesta.status, datos };
            } finally {
                clearTimeout(reloj);
            }
        };

        const detalleDe = (res) => (
            Array.isArray(res.datos.errores) && res.datos.errores.length
                ? res.datos.errores[0]
                : (res.datos.error || "Error en la respuesta del servidor")
        );

        const mensajeDeRed = (error) => (
            error && error.name === "AbortError"
                ? "Tardamos demasiado en responder. Revisá tu conexión e intentá de nuevo."
                : (error && error.message) || "No pudimos completar la operación. Intentá de nuevo."
        );

        const construirPayload = (nombre, correo) => ({
            origen: "Presupuesto Web Alvear",
            checkin: inputCheckin.value,
            checkout: inputCheckout.value,
            personas: inputPersonas.value,
            nombre,
            correo,
            telefono: inputTelefono.value.trim(),
            consent: document.getElementById('consent-datos')?.checked === true,
            empresa: document.getElementById('empresa')?.value || "",
            idempotency_key: idempotencyKey,
            utm_source: utmParams.source,
            utm_medium: utmParams.medium,
            utm_campaign: utmParams.campaign,
            fecha_solicitud: new Date().toISOString()
        });

        const validarFormulario = () => {
            const nombre = inputNombre.value.trim();
            const correo = inputCorreo.value.trim();
            const regexNombre = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]{2,50}$/;
            if (!regexNombre.test(nombre)) {
                return { ok: false, campo: inputNombre, mensaje: 'Ingresá un nombre válido (solo letras, de 2 a 50 caracteres).' };
            }
            const regexCorreo = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}$/;
            if (!regexCorreo.test(correo)) {
                return { ok: false, campo: inputCorreo, mensaje: 'Ingresá un correo electrónico válido.' };
            }
            const fechas = validarFechas();
            if (!fechas.ok) {
                return { ok: false, campo: fechas.campo, mensaje: fechas.mensaje };
            }
            const personas = Number(inputPersonas.value);
            if (!Number.isInteger(personas) || personas < 1 || personas > 10) {
                return { ok: false, campo: inputPersonas, mensaje: 'Indicá una cantidad de personas entre 1 y 10.' };
            }
            const consent = document.getElementById('consent-datos');
            if (!consent || !consent.checked) {
                return { ok: false, campo: consent, mensaje: 'Necesitamos tu consentimiento para guardar los datos.' };
            }
            return { ok: true, nombre, correo };
        };

        const mostrarExito = (texto) => {
            seccionPresupuesto.classList.remove('visible');
            seccionPresupuesto.classList.add('oculto');
            accionesReserva?.classList.remove('visible');
            accionesReserva?.classList.add('oculto');
            document.querySelector('.consentimiento')?.classList.add('oculto');
            ocultarAvisoDisponible();
            if (texto) mensajeExito.textContent = texto;
            mensajeExito.classList.remove('oculto');
            mensajeExito.classList.add('visible');
            form.reset();
        };

        const prepararBoton = (boton, texto) => {
            const original = boton.textContent;
            boton.disabled = true;
            boton.innerText = texto;
            return () => {
                boton.disabled = false;
                boton.textContent = original;
            };
        };

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            ocultarError(errorFormulario);

            const validacion = validarFormulario();
            if (!validacion.ok) {
                mostrarError(errorFormulario, validacion.mensaje);
                validacion.campo?.focus?.();
                return;
            }

            const contenidoOriginal = btnEnviarPresupuesto.textContent;
            let redirigiendo = false;
            btnEnviarPresupuesto.disabled = true;
            btnEnviarPresupuesto.innerText = "GENERANDO PAGO...";

            const payload = construirPayload(validacion.nombre, validacion.correo);
            const esGrupo = Number(inputPersonas.value) > AppConfig.capacidadBase;

            try {
                // Para más de 2 personas no se cobra online: la solicitud
                // se deriva como consulta (lead) y se evalúa a mano.
                const res = await postJSON(
                    esGrupo ? AppConfig.endpointLead : AppConfig.endpointReserve,
                    payload
                );

                if (res.ok && esGrupo) {
                    redirigiendo = true;
                    mostrarExito('Recibimos tu consulta para el grupo. Como el refugio es para 2 personas, te escribimos por WhatsApp para evaluar tu caso.');
                    return;
                }

                if (!res.ok && res.datos && res.datos.codigo === 'grupo') {
                    const consulta = await postJSON(AppConfig.endpointLead, payload);
                    if (consulta.ok) {
                        redirigiendo = true;
                        mostrarExito('Recibimos tu consulta para el grupo. Como el refugio es para 2 personas, te escribimos por WhatsApp para evaluar tu caso.');
                        return;
                    }
                }

                if (res.status === 503 && res.datos && res.datos.fallback === 'lead') {
                    mostrarError(errorFormulario,
                        'El pago online todavía no está habilitado. Tocá “Enviar Consulta” y te escribimos para coordinar tu estadía.');
                    btnEnviarPresupuesto.innerText = "PAGO NO DISPONIBLE";
                    return;
                }

                if (!res.ok) throw new Error(detalleDe(res));

                if (res.datos && res.datos.init_point) {
                    redirigiendo = true;
                    btnEnviarPresupuesto.innerText = "REDIRIGIENDO AL PAGO...";
                    window.location.assign(res.datos.init_point);
                    return;
                }

                mostrarExito('¡Reserva iniciada! A la brevedad te escribimos con los detalles de tu estadía.');
            } catch (error) {
                console.error("Error al procesar el pago:", error);
                mostrarError(errorFormulario, mensajeDeRed(error));
                btnEnviarPresupuesto.innerText = "ERROR AL PAGAR. INTENTÁ DE NUEVO.";
            } finally {
                if (!redirigiendo) {
                    setTimeout(() => {
                        btnEnviarPresupuesto.disabled = false;
                        btnEnviarPresupuesto.textContent = contenidoOriginal;
                    }, 3000);
                }
            }
        });

        btnEnviarConsulta?.addEventListener('click', async () => {
            ocultarError(errorFormulario);

            const validacion = validarFormulario();
            if (!validacion.ok) {
                mostrarError(errorFormulario, validacion.mensaje);
                validacion.campo?.focus?.();
                return;
            }

            const restaurar = prepararBoton(btnEnviarConsulta, "ENVIANDO CONSULTA...");
            const payload = construirPayload(validacion.nombre, validacion.correo);

            try {
                const res = await postJSON(AppConfig.endpointLead, payload);
                if (!res.ok) throw new Error(detalleDe(res));
                mostrarExito('¡Consulta enviada! Te vamos a escribir a tu correo para coordinar tu estadía.');
            } catch (error) {
                console.error("Error al enviar la consulta:", error);
                mostrarError(errorFormulario, mensajeDeRed(error));
                btnEnviarConsulta.textContent = "ERROR AL ENVIAR. INTENTÁ DE NUEVO.";
                setTimeout(restaurar, 3000);
            }
        });
    }




    const tarjetasGaleria = document.querySelectorAll('.space-card');

    tarjetasGaleria.forEach(tarjeta => {
        const imagenElemento = tarjeta.querySelector('.card-img');
        const dataImagenes = tarjeta.getAttribute('data-images');

        if (dataImagenes && imagenElemento) {

            let arrayImagenes;
            try {
                arrayImagenes = JSON.parse(dataImagenes);
            } catch {
                console.warn('data-images inválido en una tarjeta de la galería.');
                return;
            }
            if (!Array.isArray(arrayImagenes) || arrayImagenes.length === 0) return;

            let intervaloId;
            let indiceActual = 0;


            const movimientoReducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

            if (arrayImagenes.length > 1 && !movimientoReducido) {
                tarjeta.addEventListener('mouseenter', () => {
                    arrayImagenes.forEach(src => {
                        const imgTemp = new Image();
                        imgTemp.src = src;
                    });

                    intervaloId = setInterval(() => {
                        indiceActual = (indiceActual + 1) % arrayImagenes.length;
                        imagenElemento.style.opacity = 0.8;
                        setTimeout(() => {
                            imagenElemento.src = arrayImagenes[indiceActual];
                            imagenElemento.style.opacity = 1;
                        }, 100);
                    }, 1200); 
                });

                tarjeta.addEventListener('mouseleave', () => {
                    clearInterval(intervaloId);
                    indiceActual = 0;
                    imagenElemento.src = arrayImagenes[0];
                });
            }
        }
    });
});