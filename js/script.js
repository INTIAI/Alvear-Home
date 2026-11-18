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
    

    const seccionPresupuesto = document.getElementById('seccion-presupuesto');
    const btnAbrirPresupuesto = document.getElementById('btn-abrir-presupuesto');
    const btnEnviarPresupuesto = document.getElementById('btn-enviar-presupuesto');
    

    const inputPersonas = document.getElementById('personas');
    const inputNombre = document.getElementById('nombre'); 
    const inputCorreo = document.getElementById('correo');
    const inputTelefono = document.getElementById('telefono');
    const mensajeExclusividad = document.getElementById('mensaje-exclusividad');
    const mensajeExito = document.getElementById('mensaje-exito');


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
            } catch {

            } finally {
                btnAbrirPresupuesto.disabled = false;
                btnAbrirPresupuesto.innerText = "Ver Disponibilidad";
            }

            seccionPresupuesto.classList.remove('oculto');
            seccionPresupuesto.classList.add('visible');
            btnEnviarPresupuesto.classList.remove('oculto');
            btnEnviarPresupuesto.classList.add('visible');
             
            btnAbrirPresupuesto.classList.add('oculto');
             
            inputPersonas.required = true;
            inputNombre.required = true; 
            inputCorreo.required = true;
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




        form.addEventListener('submit', async (e) => {
            e.preventDefault(); 
            ocultarError(errorFormulario);


            const valorNombre = inputNombre.value.trim();
            const valorCorreo = inputCorreo.value.trim();

            const regexNombre = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]{2,50}$/;
            if (!regexNombre.test(valorNombre)) {
                mostrarError(errorFormulario, 'Ingresá un nombre válido (solo letras, de 2 a 50 caracteres).');
                inputNombre.focus();
                return; 
            }

            const regexCorreo = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}$/;
            if (!regexCorreo.test(valorCorreo)) {
                mostrarError(errorFormulario, 'Ingresá un correo electrónico válido.');
                inputCorreo.focus();
                return; 
            }


            const validacionFechas = validarFechas();
            if (!validacionFechas.ok) {
                mostrarError(errorFormulario, validacionFechas.mensaje);
                validacionFechas.campo.focus();
                return;
            }


            const contenidoOriginal = btnEnviarPresupuesto.innerHTML;
            let redirigiendo = false;
            btnEnviarPresupuesto.disabled = true;
            btnEnviarPresupuesto.innerText = "VERIFICANDO DISPONIBILIDAD...";

            const payload = {
                origen: "Presupuesto Web Alvear",
                checkin: inputCheckin.value,
                checkout: inputCheckout.value,
                personas: inputPersonas.value,
                nombre: valorNombre,
                correo: valorCorreo,
                telefono: inputTelefono.value.trim(),
                consent: document.getElementById('consent-datos')?.checked === true,

                empresa: document.getElementById('empresa')?.value || "",
                idempotency_key: idempotencyKey,
                utm_source: utmParams.source,
                utm_medium: utmParams.medium,
                utm_campaign: utmParams.campaign,
                fecha_solicitud: new Date().toISOString()
            };


            const postJSON = async (endpoint) => {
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

            const mostrarExito = () => {
                seccionPresupuesto.classList.remove('visible');
                seccionPresupuesto.classList.add('oculto');
                btnEnviarPresupuesto.classList.remove('visible');
                btnEnviarPresupuesto.classList.add('oculto');
                mensajeExito.classList.remove('oculto');
                mensajeExito.classList.add('visible');
                form.reset();
            };

            try {

                let res = await postJSON(AppConfig.endpointReserve);



                if (res.status === 503 && res.datos && res.datos.fallback === 'lead') {
                    btnEnviarPresupuesto.innerText = "ENVIANDO SOLICITUD...";
                    res = await postJSON(AppConfig.endpointLead);
                    if (!res.ok) throw new Error(detalleDe(res));
                    mostrarExito();
                    return;
                }

                if (!res.ok) throw new Error(detalleDe(res));


                if (res.datos && res.datos.init_point) {
                    redirigiendo = true;
                    btnEnviarPresupuesto.innerText = "REDIRIGIENDO AL PAGO...";
                    window.location.assign(res.datos.init_point);
                    return;
                }


                mostrarExito();

            } catch (error) {
                console.error("Error al enviar la solicitud:", error);
                const mensajeServidor = (error.name === "AbortError")
                    ? "Tardamos demasiado en responder. Revisá tu conexión e intentá de nuevo."
                    : error.message;
                mostrarError(errorFormulario, mensajeServidor);
                btnEnviarPresupuesto.innerText = "ERROR AL ENVIAR. INTENTA DE NUEVO.";
            } finally {
                if (!redirigiendo) {
                    setTimeout(() => {
                        btnEnviarPresupuesto.disabled = false;

                        btnEnviarPresupuesto.innerHTML = contenidoOriginal;
                    }, 3000);
                }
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