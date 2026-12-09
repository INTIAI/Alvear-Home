# Emails transaccionales

Plantillas HTML para los correos que dispara Make. No se compilan ni se
sirven al público: viven acá como fuente de copiar y pegar.

## Estado

- Plantilla `reserva-confirmada.html` revisada y renderizada con los datos
  reales del webhook (600 px, Gmail/Outlook/Apple Mail).
- El circuito de pago de sandbox se probó completo: pago aprobado →
  webhook firmado → reserva `pagada` en D1 (`payment_id` guardado).
- **Aplicada en Make el 09/12/2026** (escenario `8611242`): módulo Gmail al
  huésped con esta plantilla + módulo interno de aviso a la titular
  inmediatamente antes (mismo escenario, corre aunque el correo al huésped
  falle después). Entrega real verificada el 09/12 con POST sintético al
  hook de reservas (`200 Accepted`, correo recibido).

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

El escenario tiene además un **módulo interno de aviso** (Gmail, solo para la titular) inmediatamente antes del correo al huésped: asunto “Nueva reserva confirmada · {id}” y resumen con huésped, fechas, teléfono, seña, saldo y total. Si el correo al huésped falla después, el aviso interno ya salió. El correo al huésped mantiene además a la titular en copia (`cc`). Fuente de la plantilla interna: `emails/aviso-interno.html`. Ambas plantillas van blindadas para clientes de correo (600 px con `width` fijo, `bgcolor` además de CSS, `color-scheme: dark only`, anchos de columna explícitos en el detalle).

**Grupos de 3+ personas (leads):** el cuerpo y el asunto los arma el servidor según `grupo` (`lib/email-grupos.js`: 3 personas = evaluación con colchón extra y seña de 1 noche vía WhatsApp; más de 3 = mensaje honesto de capacidad). Los HTML en `emails/grupo-3-personas.html` y `emails/grupo-mas-de-3.html` son la referencia de diseño aprobada de esos textos. En Make corre un solo módulo de grupo (filtro por `grupo` del servidor) antes del email propio de INTI AI, que solo corre con token válido.

### Payload que manda la app

`functions/api/mp-webhook.js` envía:

```json
{
  "evento": "reserva_confirmada",
  "reserva": {
    "id": "…",
    "nombre": "…",
    "correo": "…",
    "telefono": "…",
    "checkin": "2027-05-10",
    "checkout": "2027-05-13",
    "noches": 3,
    "personas": 1,
    "sena": 58500,
    "saldo": 136500,
    "importe_total": 195000,
    "moneda": "ARS",
    "checkin_fmt": "10 de mayo de 2027",
    "checkout_fmt": "13 de mayo de 2027",
    "sena_fmt": "$ 58.500",
    "saldo_fmt": "$ 136.500",
    "importe_total_fmt": "$ 195.000"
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
| `{{1.reserva.saldo_fmt}}` | Saldo restante (total − seña) |
| `{{1.reserva.telefono}}` | Teléfono del huésped (solo lo usa el aviso interno) |
| `{{1.reserva.importe_total_fmt}}` | Importe total |
| `{{1.reserva.id}}` | Id de la reserva |

### Diseño

- Paleta de la marca: fondo `#0E0D0C`, superficie `#161412`, dorado `#D4A373`,
  crema `#F4EFE6`, acción `#E85D38`.
- Tablas e inline styles: compatible con Gmail, Outlook y Apple Mail.
- Ancho máximo 600 px, responsive por tabla.
- Sin fuentes externas (Georgia para títulos, Helvetica/Arial para texto).
