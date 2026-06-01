/**
 * 🌿 ALVEAR HOME COLÓN — CONECTIVIDAD DINÁMICA & NEURO-CONVERSIÓN (V2)
 * Validación de consistencia cronológica e inclusión de canal email.
 * Ingeniería de Software: Inti AI (2026).
 */

// 🔒 CONTROL DE CONSISTENCIA CRONOLÓGICA (Mitigación del Bug de Fechas)
const inputCheckin = document.getElementById('checkin');
const inputCheckout = document.getElementById('checkout');

// Escuchamos cuando el usuario cambia la fecha de entrada
inputCheckin.addEventListener('change', function() {
    if (inputCheckin.value) {
        // La fecha mínima de salida debe ser el día posterior al check-in
        const fechaSeleccionada = new Date(inputCheckin.value);
        fechaSeleccionada.setDate(fechaSeleccionada.getDate() + 1);
        
        // Formateamos de vuelta a YYYY-MM-DD para el atributo 'min' del HTML
        const anio = fechaSeleccionada.getFullYear();
        const mes = String(fechaSeleccionada.getMonth() + 1).padStart(2, '0');
        const dia = String(fechaSeleccionada.getDate()).padStart(2, '0');
        
        const fechaMinima = `${anio}-${mes}-${dia}`;
        inputCheckout.min = fechaMinima;

        // Si la fecha actual de checkout es menor o igual a la nueva fecha mínima, la limpiamos
        if (inputCheckout.value && inputCheckout.value < fechaMinima) {
            inputCheckout.value = '';
        }
    }
});

// 🚀 PROCESAMIENTO DEL FORMULARIO
document.getElementById('form-reserva').addEventListener('submit', function(e) {
    e.preventDefault(); // Bloquea la recarga de página

    // 1. Captura atómica de datos (Incluyendo el nuevo canal Email)
    const nombre = document.getElementById('nombre').value;
    const telefono = document.getElementById('telefono').value;
    const email = document.getElementById('email').value; // <-- Captura nueva
    const checkin = document.getElementById('checkin').value;
    const checkout = document.getElementById('checkout').value;

    const numeroWhatsApp = "549111526311635"; 
    const urlGoogleScript = "https://script.google.com/macros/s/AKfycbx4aywbedGOiROw-8R0Bs7aihXx84FcQ9tmlMfuJTs7zA51eDqh048RCuDWZS5o0U-qLA/exec";

    // Neuro-feedback de procesamiento
    const botonSubmit = document.querySelector('.btn-submit');
    const textoOriginal = botonSubmit.innerText;
    botonSubmit.innerText = "PROCESANDO RESERVA...";
    botonSubmit.disabled = true;

    // Accion A: Persistencia asincrónica incorporando la nueva columna 'email'
    fetch(`${urlGoogleScript}?nombre=${encodeURIComponent(nombre)}&telefono=${encodeURIComponent(telefono)}&email=${encodeURIComponent(email)}&checkin=${encodeURIComponent(checkin)}&checkout=${encodeURIComponent(checkout)}`, {
        method: 'POST'
    })
    .then(response => {
        ejecutarSaltoWhatsApp();
    })
    .catch(error => {
        console.warn("Falla de red mitigada. Procediendo a WhatsApp.", error);
        ejecutarSaltoWhatsApp();
    });

    function ejecutarSaltoWhatsApp() {
        const fEntrada = checkin.split('-').reverse().join('/');
        const fSalida = checkout.split('-').reverse().join('/');

        // Copywriting de alta conversión optimizado para recepción humana
        const mensajeTexto = `¡Hola Alvear Home! 🌿 Mi nombre es ${nombre}. Solicito disponibilidad para ingresar el ${fEntrada} y egresar el ${fSalida}.\n\nMis datos de contacto:\n📞 Teléfono: ${telefono}\n✉️ Email: ${email}\n\n¡Muchas gracias!`;
        
        const urlWhatsApp = `https://wa.me/${numeroWhatsApp}?text=${encodeURIComponent(mensajeTexto)}`;

        botonSubmit.innerText = textoOriginal;
        botonSubmit.disabled = false;

        window.open(urlWhatsApp, '_blank');
    }
});

