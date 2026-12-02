# Emails transaccionales

Plantillas HTML para los correos que dispara Make. No se compilan ni se
sirven al público: viven acá como fuente de copiar y pegar.

## Estado

- Plantilla `reserva-confirmada.html` revisada y renderizada con los datos
  reales del webhook (600 px, Gmail/Outlook/Apple Mail).
- El circuito de pago de sandbox se probó completo: pago aprobado →
  webhook firmado → reserva `pagada` en D1 (`payment_id` guardado).
- **Pendiente:** pegar la plantilla en el escenario de Make y probar el
  envío real a `alvearhomecolon@gmail.com`. Sin acceso al escenario no se
  puede cerrar ese paso.

## `reserva-confirmada.html`

Correo que sale cuando el webhook de Mercado Pago confirma el pago de la seña.

### Cómo usarlo en Make

1. Abrí el escenario que recibe `MAKE_RESERVA_URL`.
2. En el módulo de email (Gmail / Email), cambiá el cuerpo a **HTML** y pegá
   todo el contenido de `reserva-confirmada.html`.
3. Reemplazá cada `{{1.reserva.*}}` por la variable mapeada del módulo
   Webhooks. Si escribís los `{{...}}` a mano y no coinciden exactamente con
   el nombre que Make le da a la colección, el correo sale con el texto
   literal (es lo que está pasando hoy).

### Payload que manda la app

`functions/api/mp-webhook.js` envía:

```json
{
  "evento": "reserva_confirmada",
  "reserva": {
    "id": "…",
    "nombre": "…",
    "correo": "…",
    "checkin": "2027-05-10",
    "checkout": "2027-05-13",
    "noches": 3,
    "personas": 1,
    "sena": 58500,
    "importe_total": 195000,
    "moneda": "ARS",
    "checkin_fmt": "10 de mayo de 2027",
    "checkout_fmt": "13 de mayo de 2027",
    "sena_fmt": "58.500",
    "importe_total_fmt": "195.000"
  }
}
```

Los `*_fmt` ya vienen formateados en es-AR: en el template no hace falta
concatenar moneda ni fechas.

### Variables usadas

| Variable | Contenido |
| --- | --- |
| `{{1.reserva.nombre}}` | Nombre del huésped |
| `{{1.reserva.checkin_fmt}}` | Check-in legible |
| `{{1.reserva.checkout_fmt}}` | Check-out legible |
| `{{1.reserva.noches}}` | Cantidad de noches |
| `{{1.reserva.personas}}` | Cantidad de personas |
| `{{1.reserva.sena_fmt}}` | Seña abonada |
| `{{1.reserva.importe_total_fmt}}` | Importe total |
| `{{1.reserva.id}}` | Id de la reserva |

### Diseño

- Paleta de la marca: fondo `#0E0D0C`, superficie `#161412`, dorado `#D4A373`,
  crema `#F4EFE6`, acción `#E85D38`.
- Tablas e inline styles: compatible con Gmail, Outlook y Apple Mail.
- Ancho máximo 600 px, responsive por tabla.
- Sin fuentes externas (Georgia para títulos, Helvetica/Arial para texto).
