"use strict";

// ==========================================================
// ⚙️ CONFIGURACIÓN GLOBAL (Alvear Home)
// ==========================================================
const AppConfig = {
    nombreNegocio: "Alvear Home",
    capacidadBase: 2, 
    webhookMake: "https://hook.eu1.make.com/REEMPLAZAR_CON_EL_NUEVO_TOKEN_ROTADO"
};

document.addEventListener('DOMContentLoaded', () => {

    // ----------------------------------------------------------
    // 1. MOTOR DE RESERVAS Y FORMULARIO DINÁMICO
    // ----------------------------------------------------------
    const form = document.getElementById('form-reserva-inteligente');
    const inputCheckin = document.getElementById('checkin');
    const inputCheckout = document.getElementById('checkout');
    
    // Controladores de UI (Interfaz)
    const seccionPresupuesto = document.getElementById('seccion-presupuesto');
    const btnAbrirPresupuesto = document.getElementById('btn-abrir-presupuesto');
    const btnEnviarPresupuesto = document.getElementById('btn-enviar-presupuesto');
    
    // Inputs extra y mensajes
    const inputPersonas = document.getElementById('personas');
    const inputNombre = document.getElementById('nombre'); 
    const inputCorreo = document.getElementById('correo');
    const mensajeExclusividad = document.getElementById('mensaje-exclusividad');
    const mensajeExito = document.getElementById('mensaje-exito');

    if (form) {
        // Bloqueo cronológico básico
        const hoy = new Date().toISOString().split('T')[0];
        inputCheckin.min = hoy;

        inputCheckin.addEventListener('change', () => {
            if (inputCheckin.value) {
                const fechaIngreso = new Date(inputCheckin.value);
                fechaIngreso.setDate(fechaIngreso.getDate() + 1); 
                inputCheckout.min = fechaIngreso.toISOString().split('T')[0];
            }
        });

        // ----------------------------------------------------------
        // BOTONES
        // ----------------------------------------------------------
        btnAbrirPresupuesto.addEventListener('click', () => {
            seccionPresupuesto.classList.remove('oculto');
            seccionPresupuesto.classList.add('visible');
            btnEnviarPresupuesto.classList.remove('oculto');
            btnEnviarPresupuesto.classList.add('visible');
            
            btnAbrirPresupuesto.classList.add('oculto');
            
            inputPersonas.required = true;
            inputNombre.required = true; 
            inputCorreo.required = true;
        });

        // ----------------------------------------------------------
        // LÓGICA DE NEUROVENTAS - TIEMPO REAL
        // ----------------------------------------------------------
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

        // ----------------------------------------------------------
        // CONEXIÓN BACKEND Y VALIDACIÓN.
        // ----------------------------------------------------------
        form.addEventListener('submit', async (e) => {
            e.preventDefault(); 

            // --- INICIO BLOQUE DE VALIDACIÓN ESTRICTA ---
            const valorNombre = inputNombre.value.trim();
            const valorCorreo = inputCorreo.value.trim();

            const regexNombre = /^[a-zA-ZáéíóúÁÉÍÓÚñÑ\s]{2,50}$/;
            if (!regexNombre.test(valorNombre)) {
                alert("⚠️ Por favor, ingresa un nombre válido (solo letras, sin números ni símbolos).");
                inputNombre.focus();
                return; 
            }

            const regexCorreo = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}$/;
            if (!regexCorreo.test(valorCorreo)) {
                alert("⚠️ Por favor, ingresa un correo electrónico válido.");
                inputCorreo.focus();
                return; 
            }
            // --- FIN BLOQUE DE VALIDACIÓN ---

            const contenidoOriginal = btnEnviarPresupuesto.innerHTML;
            btnEnviarPresupuesto.disabled = true;
            btnEnviarPresupuesto.innerText = "ENVIANDO SOLICITUD...";

            const payload = {
                origen: "Presupuesto Web Alvear",
                checkin: inputCheckin.value,
                checkout: inputCheckout.value,
                personas: inputPersonas.value,
                nombre: valorNombre, 
                correo: valorCorreo,
                fecha_solicitud: new Date().toISOString()
            };

            try {
                const response = await fetch(AppConfig.webhookMake, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (!response.ok) throw new Error("Error en la respuesta del servidor");

                seccionPresupuesto.classList.remove('visible');
                seccionPresupuesto.classList.add('oculto');
                btnEnviarPresupuesto.classList.remove('visible');
                btnEnviarPresupuesto.classList.add('oculto');
                
                mensajeExito.classList.remove('oculto');
                mensajeExito.classList.add('visible');

            } catch (error) {
                console.error("Error en la conexión con Make:", error);
                btnEnviarPresupuesto.innerText = "ERROR AL ENVIAR. INTENTA DE NUEVO.";
            } finally {
                setTimeout(() => {
                    btnEnviarPresupuesto.disabled = false;
                    if(btnEnviarPresupuesto.innerText.includes("ERROR")) {
                        btnEnviarPresupuesto.innerHTML = contenidoOriginal;
                    }
                }, 3000);
            }
        });
    }

    // ----------------------------------------------------------
    // 2. MOTOR DE CARRUSEL EN HOVER PARA GALERÍA
    // ----------------------------------------------------------
    const tarjetasGaleria = document.querySelectorAll('.space-card');

    tarjetasGaleria.forEach(tarjeta => {
        const imagenElemento = tarjeta.querySelector('.card-img');
        const dataImagenes = tarjeta.getAttribute('data-images');

        if (dataImagenes && imagenElemento) {
            const arrayImagenes = JSON.parse(dataImagenes);
            let intervaloId;
            let indiceActual = 0;

            if (arrayImagenes.length > 1) {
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