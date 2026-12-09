# Alvear Home Colón — Landing, reservas y panel admin

**Sitio en producción:** https://alvear-home.pages.dev

Landing + motor de reservas + panel de administración para Alvear Home
(Colón, Entre Ríos). JavaScript vanilla **zero-dependency**: sin frameworks
ni dependencias de runtime. Todo el código crítico vive del lado servidor.

## Arquitectura

- **Front:** HTML/CSS/JS estático (`index.html`, `admin.html`, `css/`, `js/`).
  CSP estricta sin `unsafe-inline` (ver `_headers`). Sin `<style>`,
  `style=""`, `onclick` ni `<script>` inline.
- **Backend:** Cloudflare Pages Functions (`functions/api/`):
  - `lead` — consultas derivadas a Make.
  - `availability` — disponibilidad verificada contra D1.
  - `tarifas` — tarifas públicas activas.
  - `reserve` — valida, cotiza en servidor, crea reserva pendiente
    (bloqueo de fechas) y preferencia de Mercado Pago (Checkout Pro, seña).
  - `mp-webhook` — confirma pagos: firma HMAC fail-closed, monto y moneda
    validados, transiciones de estado guardadas e idempotentes.
  - `admin/*` — panel `/admin`: login PBKDF2 + cookie de sesión firmada
    HMAC; CRUD de reservas (estado), tarifas y bloqueos.
- **Datos:** D1 (reservas, tarifas, bloqueos, rate límites atómicos) y KV
  (rate limit de endpoints públicos). Esquema en `lib/reservas-store.js`.
- **Integraciones:** Mercado Pago (cobro de seña) y Make (leads + email de
  reserva confirmada). Las URLs de webhook y todos los secretos viven
  **solo** en Cloudflare Pages Secrets (producción) o `.dev.vars` (local,
  gitignored; ver `.dev.vars.example`). Nunca en el repo.
- **Lógica de negocio:** solo en `lib/` (`reservas-core`, `lead-core`,
  `reservas-store`, adapters de MP/Make, `admin-auth`, `api-http`).
  `js/script.js` incluye un espejo cliente de la cotización para el resumen
  previo; el importe final siempre lo confirma `/api/reserve`.
- **Observabilidad:** `lib/observabilidad.js` emite logs JSON sin datos
  personales (redacción de claves sensibles) y audita las mutaciones del panel.

## Modo espera (hasta implementar con la cliente)

Con `RESERVAS_MODO_ESPERA=1` en los Secrets de producción:

- `/api/availability` muestra todas las fechas ocupadas con mensaje de
  marketing (`MSG_ESPERA` en `lib/api-http.js`).
- `/api/reserve` responde `503` con `codigo: 'pausa'` y derivación a
  consulta/WhatsApp, sin crear reservas ni preferencias.
- El panel `/admin` funciona normalmente.

Para reactivar las reservas online: borrar ese secret en Cloudflare Pages
y volver a deployar. El modo espera está **activo en producción desde el
09/12/2026**.

## Comandos oficiales

```bash
npm run check && npm test   # verificación completa (obligatoria)
npm run dev                 # build + wrangler pages dev en :8788
npm run deploy              # build + deploy a Cloudflare Pages
npm run admin:hash -- "clave"   # hash PBKDF2 para ADMIN_PASSWORD_HASH
```

- `npm test` usa **lista explícita** de archivos en `package.json`: un test
  nuevo no corre hasta agregarlo al script.
- `npm run check` pasa `node --check` sobre todos los JS. No hay linter,
  formatter ni typecheck.
- El deploy es **siempre por Cloudflare Pages con Wrangler**
  (`npm run deploy`); no hay GitHub Actions. `scripts/build.mjs` copia una
  allowlist a `dist/` (nunca editar `dist/`, es generado): todo asset o
  página nuevo debe agregarse ahí.

## Estructura

```
index.html, admin.html, privacidad.html, terminos.html   páginas
css/ · js/ · assets/                                     front (sin dependencias)
functions/api/                                           endpoints Pages Functions
lib/                                                     lógica pura + store D1 + adapters
emails/                                                  plantilla del email de confirmación
scripts/                                                 build y utilidades (hash, secretos, fuentes)
tests/                                                   suite hermética (node --test + node:sqlite)
pendientes/                                              interno, gitignored, no se deploya
```

## Seguridad (resumen)

- CSP sin `unsafe-inline`/`unsafe-eval`; cabeceras completas en `_headers`.
- Validación y cotización autoritativas en servidor; el cliente no valida
  nada crítico.
- SQL siempre parametrizado; disponibilidad y confirmación de pago con
  guardas atómicas en D1 (sin check-then-insert).
- Webhook de Mercado Pago con HMAC y tolerancia de timestamp; sin secreto
  configurado rechaza (fail-closed).
- Secretos solo en Cloudflare Secrets / `.dev.vars`. Ningún secreto, token
  ni URL de webhook en archivos del repo (el historial fue purgado).

## Tests

Suite hermética sin red ni servicios externos: `npm test`
(186 tests al 09/12/2026, incluidos `tests/seguridad.test.js` de
vulnerabilidad, escalabilidad, observabilidad y lógica, y los estáticos de
`tests/static.test.js` que fijan CSP, cero `innerHTML` y ausencia de
secretos en archivos de cliente).
