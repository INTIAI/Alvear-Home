// ============================================================
// lib/email-grupos.js — correos para grupos de 3+ personas
// El servidor arma el HTML completo (asunto + cuerpo) según el
// grupo calculado en lead-core; Make solo envía lo que recibe
// en el payload (campos asunto_email y cuerpo_html). Así el
// enrutamiento no depende de filtros frágiles en Make.
// Las copias de diseño aprobadas viven en emails/grupo-*.html.
// ============================================================

function esc(valor) {
    return String(valor ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

const ESTILO = {
    tabla: "background-color:#0E0D0C;padding:32px 12px;",
    tarjeta: "max-width:600px;background-color:#161412;border:1px solid #2E2924;border-radius:16px;overflow:hidden;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;",
    marca: "font-family:Georgia,'Times New Roman',serif;font-size:22px;letter-spacing:6px;color:#F4EFE6;text-transform:uppercase;",
    sub: "margin-top:8px;font-size:11px;letter-spacing:3px;color:#D4A373;text-transform:uppercase;",
    eyebrow: "font-size:12px;letter-spacing:3px;color:#D4A373;text-transform:uppercase;",
    h1: "margin:10px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1.25;font-weight:normal;color:#F4EFE6;",
    p: "font-size:15px;line-height:1.65;color:#B9B2A8;",
    label: "font-size:14px;color:#B9B2A8;",
    valor: "font-size:15px;color:#F4EFE6;font-weight:bold;",
    cta: "display:inline-block;background-color:#E85D38;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:bold;letter-spacing:0.5px;padding:14px 30px;border-radius:999px;",
    pie: "font-size:12px;line-height:1.6;color:#6F6961;",
};

function fila(etiqueta, valor, dorada = false) {
    const borde = dorada ? '' : 'border-bottom:1px solid #2E2924;';
    const color = dorada ? '#D4A373' : '#F4EFE6';
    return `<tr><td width="180" style="padding:16px 20px;${borde}${ESTILO.label}">${etiqueta}</td>`
        + `<td width="356" align="right" style="padding:16px 20px;${borde}font-size:15px;color:${color};font-weight:bold;">${valor}</td></tr>`;
}

function detalle(v) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#1C1917" style="background-color:#1C1917;border:1px solid #2E2924;border-radius:12px;">`
        + fila('Fecha de ingreso', esc(v.checkin))
        + fila('Fecha de salida', esc(v.checkout))
        + fila('Cantidad de personas', esc(v.personas), true)
        + '</table>';
}

function plantilla({ titulo, preheader, eyebrow, h1, intro, cuerpo, cta, firma }) {
    return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark only"><meta name="supported-color-schemes" content="dark only"><title>${titulo}</title></head>`
        + `<body bgcolor="#0E0D0C" style="margin:0;padding:0;background-color:#0E0D0C;">`
        + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preheader}</div>`
        + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0E0D0C" style="${ESTILO.tabla}"><tr><td align="center">`
        + `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#161412" style="${ESTILO.tarjeta}">`
        + `<tr><td align="center" style="padding:36px 32px 8px;border-bottom:1px solid #2E2924;"><div style="${ESTILO.marca}">Alvear Home</div><div style="${ESTILO.sub}">Colón · Entre Ríos</div></td></tr>`
        + `<tr><td style="padding:36px 32px 8px;text-align:center;"><div style="${ESTILO.eyebrow}">${eyebrow}</div><h1 style="${ESTILO.h1}">${h1}</h1></td></tr>`
        + `<tr><td style="padding:18px 32px 0;">${intro}</td></tr>`
        + `<tr><td style="padding:28px 32px 4px;"><div style="font-size:11px;letter-spacing:3px;color:#D4A373;text-transform:uppercase;margin-bottom:12px;">Detalles de tu solicitud</div>${detalle(cuerpo.datos)}</td></tr>`
        + `<tr><td style="padding:20px 32px 0;">${cuerpo.parrafos}</td></tr>`
        + `<tr><td align="center" style="padding:28px 32px 8px;"><a href="https://wa.me/5491126311635" style="${ESTILO.cta}">${cta}</a></td></tr>`
        + `<tr><td style="padding:12px 32px 0;">${firma}</td></tr>`
        + `<tr><td align="center" style="padding:24px 32px 32px;border-top:1px solid #2E2924;"><p style="margin:0;${ESTILO.pie}">Colón, Entre Ríos · Refugio privado entre el río y las termas</p></td></tr>`
        + '</table></td></tr></table></body></html>';
}

const P = (texto, primero = false) =>
    `<p style="margin:${primero ? '0' : '12px 0 0'};${ESTILO.p}">${texto}</p>`;
const FUERTE = (texto) => `<strong style="color:#F4EFE6;">${texto}</strong>`;

export function asuntoParaGrupo(grupo) {
    if (grupo === '3') return 'Tu solicitud para 3 personas · Alvear Home';
    if (grupo === 'mayor3') return 'Sobre tu solicitud · Alvear Home';
    return '';
}

export function cuerpoParaGrupo(valor) {
    const v = valor || {};
    if (v.grupo === '3') {
        return plantilla({
            titulo: 'Tu solicitud para 3 personas · Alvear Home',
            preheader: 'Recibimos tu solicitud para 3 personas. La estamos evaluando con transparencia.',
            eyebrow: 'Tu solicitud · En evaluación',
            h1: 'Gracias por elegirnos para desconectar',
            intro: P(`Hola, ${FUERTE(esc(v.nombre))}:`, true)
                + P('Es un placer darte la bienvenida. Confirmamos que recibimos correctamente tu solicitud de presupuesto para desconectar en Alvear Home. Ya está en manos de nuestro equipo.'),
            cuerpo: {
                datos: v,
                parrafos: ''
                    + P(`${FUERTE('Solicitud sujeta a evaluación de capacidad.')} Notamos que tu pedido es para ${esc(v.personas)} personas. Nuestro refugio fue diseñado como un espacio íntimo y exclusivo para 2 huéspedes, por lo que las reservas que superan esa capacidad base están sujetas a evaluación de nuestro equipo.`, true)
                    + P('En caso de aprobarse, la disposición del espacio implicaría agregar un colchón extra para la tercera persona. Nos gusta ser 100% transparentes desde el primer contacto, para que el descanso de ustedes sea exactamente como lo planearon.')
                    + P(`${FUERTE('Procesando tu propuesta personalizada.')} Ya estamos analizando la viabilidad de tu grupo y calculando la tarifa para tus fechas. En breve te contactamos con la resolución y el presupuesto detallado.`)
                    + P(`${FUERTE('¿Cómo congelar tu fecha?')} Si la disposición del colchón extra se adapta a lo que buscan y quieren asegurar el lugar mientras terminamos la evaluación, pueden congelar la fecha abonando el valor de 1 noche de estadía a modo de seña. Escribinos por WhatsApp y te pasamos el link de pago.`),
            },
            cta: 'Confirmar acuerdo por WhatsApp',
            firma: P(`Estamos trabajando en tu solicitud.<br><strong style="font-family:Georgia,'Times New Roman',serif;font-size:17px;color:#F4EFE6;">El equipo de Alvear Home</strong>`),
        });
    }
    if (v.grupo === 'mayor3') {
        return plantilla({
            titulo: 'Sobre tu solicitud · Alvear Home',
            preheader: 'Gracias por pensar en Alvear Home. Te contamos con honestidad sobre nuestro espacio.',
            eyebrow: 'Tu solicitud · Mensaje honesto',
            h1: 'Gracias por pensar en nosotros',
            intro: P(`Hola, ${FUERTE(esc(v.nombre))}:`, true)
                + P('Es un placer saludarte. Confirmamos que recibimos tu solicitud de presupuesto para desconectar en Alvear Home.'),
            cuerpo: {
                datos: v,
                parrafos: ''
                    + P(`${FUERTE('Un mensaje honesto sobre nuestro espacio.')} Notamos en tu solicitud que son un grupo de ${esc(v.personas)} personas. En Alvear Home nos regimos por una política de calidad y transparencia total: nuestro refugio fue diseñado como un espacio íntimo y exclusivo, optimizado para el descanso de 2 personas.`, true)
                    + P('Recibir a un grupo de tu tamaño comprometería significativamente la comodidad, la dinámica del espacio y el nivel de detalle que ofrecemos. Para nosotros, asegurar que vivan una experiencia premium es innegociable. Por respeto a su descanso, preferimos ser honestos y no avanzar con este presupuesto, antes que brindarles una estadía que no alcance nuestros estándares de excelencia.')
                    + P(`${FUERTE('¿Cómo podemos ayudarte ahora?')} Si dentro de tus planes existe la posibilidad de adaptar el viaje para venir solo o en pareja, o si tenés alguna consulta adicional sobre nuestras instalaciones, nos encantaría conversar contigo para buscar una alternativa.`),
            },
            cta: 'Chatear por WhatsApp con nosotros',
            firma: P('Agradecemos muchísimo que hayas pensado en nosotros para tus días de descanso. Esperamos poder recibirte en el futuro para brindarte la verdadera experiencia Alvear.')
                + P(`Un saludo cordial,<br><strong style="font-family:Georgia,'Times New Roman',serif;font-size:17px;color:#F4EFE6;">El equipo de Alvear Home</strong>`),
        });
    }
    return '';
}
