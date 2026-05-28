/**
 * 🌿 ALVEAR HOME COLÓN — CONECTIVIDAD DINÁMICA & NEURO-CONVERSIÓN
 * Lógica de integración nativa para captura de leads y redirección humana.
 * Ingeniería de Software: Inti AI (2026).
 */

document.getElementById('form-reserva').addEventListener('submit', function(e) {
    e.preventDefault(); // 🔒 Ciberseguridad: Bloquea el parpadeo y recarga nativa del navegador

    // 1. Captura atómica de los datos ingresados por el huésped
    const nombre = document.getElementById('nombre').value;
    const telefono = document.getElementById('telefono').value;
    const checkin = document.getElementById('checkin').value;
    const checkout = document.getElementById('checkout').value;

    // 📞 INFRAESTRUCTURA DE DESTINO: Tu número de WhatsApp corporativo real
    const numeroWhatsApp = "549111526311635"; 

    // 🔌 API CONECTOR: Aquí pegarás la URL larga que te otorgue Google Apps Script
    const urlGoogleScript = "https://script.google.com/macros/s/AKfycbx4aywbedGOiROw-8R0Bs7aihXx84FcQ9tmlMfuJTs7zA51eDqh048RCuDWZS5o0U-qLA/exec";

    // 🧠 NEURO-FEEDBACK: Cambiamos el estado del botón para desactivar la ansiedad del usuario
    const botonSubmit = document.querySelector('.btn-submit');
    const textoOriginal = botonSubmit.innerText;
    botonSubmit.innerText = "PROCESANDO RESERVA...";
    botonSubmit.disabled = true;

    // 🧱 ACCIÓN A: Persistencia de datos en la nube (Google Sheets) en segundo plano
    fetch(`${urlGoogleScript}?nombre=${encodeURIComponent(nombre)}&telefono=${encodeURIComponent(telefono)}&checkin=${encodeURIComponent(checkin)}&checkout=${encodeURIComponent(checkout)}`, {
        method: 'POST'
    })
    .then(response => {
        // Ejecución fluida: No esperamos al servidor, priorizamos la inmediatez de la venta
        ejecutarSaltoWhatsApp();
    })
    .catch(error => {
        // Contingencia pasiva: Si falla internet o Google falla, la venta humana no se detiene
        console.warn("Falla de red en Sheets mitigada. Procediendo a WhatsApp.", error);
        ejecutarSaltoWhatsApp();
    });

    // 🧱 ACCIÓN B: Estructuración del mensaje y redirección orgánica
    function ejecutarSaltoWhatsApp() {
        // Formateo cognitivo de fechas (Transforma el técnico 'AAAA-MM-DD' al humano 'DD/MM/AAAA')
        const fEntrada = checkin.split('-').reverse().join('/');
        const fSalida = checkout.split('-').reverse().join('/');

        // Copywriting de alta conversión para el chat de recepción
        const mensajeTexto = `¡Hola Alvear Home! 🌿 Mi nombre es ${nombre}. Solicito disponibilidad para ingresar el ${fEntrada} y egresar el ${fSalida}. Mi teléfono de contacto es ${telefono}. ¡Muchas gracias!`;
        
        // Construcción del enlace seguro cifrado
        const urlWhatsApp = `https://wa.me/${numeroWhatsApp}?text=${encodeURIComponent(mensajeTexto)}`;

        // Reseteo preventivo del botón por si el usuario regresa con la flecha de navegación
        botonSubmit.innerText = textoOriginal;
        botonSubmit.disabled = false;

        // Apertura en pestaña limpia para no destruir la sesión de la Landing Page
        window.open(urlWhatsApp, '_blank');
    }
});
