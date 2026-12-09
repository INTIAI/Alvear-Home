# AGENTS.md — Alvear Home

Landing + motor de reservas + panel admin. Vanilla HTML/CSS/JS (zero-dep), Cloudflare Pages Functions, D1, KV, Mercado Pago y Make.
Copy, mensajes de error y asserts en **español rioplatense**: preservarlo.

## Estado actual (09/12/2026)

- Producción (`alvear-home.pages.dev`): hardening deployado; **modo espera activo** (`RESERVAS_MODO_ESPERA=1`): la disponibilidad pública se muestra ocupada con mensaje de marketing y `/api/reserve` deriva a consulta. El panel admin funciona normalmente.
- Detalle vivo (reservas, bloqueantes, backups): `pendientes/OPERATIVA.md` § Estado. **Al retomar una sesión, leer eso primero.**
- Repo público: `INTIAI/Alvear-Home-Landing` (renombrado; el remoto `origin` ya apunta ahí). Única rama: `main`.

## Comandos (únicos oficiales)

- `npm test` — `node --test` con **lista explícita**. Un test nuevo NO corre hasta agregarlo al script.
- `npm run check` — `node --check` sobre la lista completa de JS (ver script `check` en `package.json`). **No hay linter, formatter ni typecheck.**
- `npm run dev` — build + `wrangler pages dev` en :8788.
- `npm run deploy` — build + deploy a Cloudflare Pages.
- `npm run admin:hash -- "clave"` — hash PBKDF2 del panel.

Verificación completa: `npm run check && npm test`.

## Reglas duras

- Zero-dep runtime: no instalar frameworks ni dependencias.
- CSP sin `unsafe-inline`: prohibido `<style>`, `style=""`, `onclick` y `<script>` inline.
- Lógica de negocio solo en `lib/`. El cliente no valida nada crítico.
- No precios, testimonios ni escasez sin aprobación de la titular.
- Secretos solo en Secrets/.dev.vars. Nunca en HTML, JS, CSS ni docs.
- No deploy, no D1 productiva, no mails reales sin pedido explícito.
- Modo espera: no tocar `RESERVAS_MODO_ESPERA` ni el copy de disponibilidad (`MSG_ESPERA`) sin pedido explícito. Hoy está activo en producción hasta implementar con la cliente.

## Mapa de contexto

Los detalles viven en `pendientes/contexto/` (interno, gitignored, no se deploya). **Leer solo el archivo que la tarea necesita.**

| Si la tarea es… | Leer |
|---|---|
| Producto, alcance, prioridades | `pendientes/contexto/PRODUCTO.md` |
| UI, copy, tono, email | `pendientes/contexto/IDENTIDAD.md` |
| Reservas, precios, pagos, reglas comerciales | `pendientes/contexto/NEGOCIO.md` |
| Backend, endpoints, D1, límites de acción | `pendientes/contexto/ARQUITECTURA.md` |
| Deploy, Make, backups, incidentes | `pendientes/contexto/OPERACION.md` |
| Antes de dar algo por terminado | `pendientes/contexto/ACEPTACION.md` |
| Método de trabajo con IA (4D) | `pendientes/contexto/APRENDIZAJE.md` |
| Vocabulario del dominio | `pendientes/contexto/GLOSARIO.md` |

Si un archivo no existe (clon público del repo), el código y los tests son la fuente de verdad.

## Bootstrap del contexto

`pendientes/contexto/` es un **repo Git privado** montado en esa ruta (el repo público lo ignora). Si no existe en esta máquina: pedir acceso y clonarlo ahí. Sin él, el proyecto se trabaja igual contra el código y los tests; **no inventar el contenido faltante**.

## Criterio de entrega

1. Diagnóstico breve.
2. Diff `antes → después`.
3. Verificación: `npm run check && npm test` + el comando específico del cambio.

Toda afirmación necesita comando reproducible o ruta + línea. Prohibido "ya está" sin evidencia.
Definición de terminado: `pendientes/contexto/ACEPTACION.md`.

## Gotchas que rompen el deploy o los tests

- `scripts/build.mjs` copia una **allowlist** y falla si falta un archivo: todo asset, página o script nuevo debe agregarse ahí.
- Los tests leen fuentes del repo, **no** `dist/`: no hace falta build para testear.
- `.assetsignore` excluye `pendientes/`, `*.md`, `tests/`, `lib/`, `functions/` (un test lo fija).
- `dist/` es generado y gitignored: nunca editarlo.
- `index.html`, `admin.html` y legales: nada inline (los tests lo verifican).
- El webhook de Make no debe aparecer en archivos de cliente (hay test que lo escanea).
- `js/script.js` duplica la cotización de `lib/reservas-core.js` para el resumen previo: si cambia una regla, sincronizar a mano.
- `pendientes/` está gitignored: no se commitea ni se sirve.
- Wrangler: usar el global instalado (`wrangler`), no `npx wrangler` (reinstala y cuelga). La sesión OAuth vive en `%APPDATA%\xdg.config\.wrangler\`, no en `~/.wrangler`.
- Push a GitHub puede dar HTTP 408 en esta red: reintentar; el pack es chico (~14 MiB).
- La UI de Make puede quedar en blanco (esqueleto): la API `/api/v2` con la sesión del navegador funciona igual. Técnica completa en `pendientes/contexto/OPERACION.md` § Make.
- `RESERVAS_MODO_ESPERA=1` (solo producción): availability muestra todo ocupado y reserve deriva a consulta. Sin la variable, comportamiento normal (así corren los tests).

## Al cerrar una sesión (anti-compactación)

El chat se puede compactar o perder: el estado vive en archivos, no en la conversación.

1. Actualizar `pendientes/OPERATIVA.md` § Estado (qué cambió, qué quedó pendiente, próximos pasos).
2. Si hubo una decisión o un aprendizaje, agregarlo a la bitácora de `pendientes/contexto/APRENDIZAJE.md`.
3. Commitear repo público y repo de contexto (cuando aplique) y verificar: `npm run check && npm test` + probes del cambio.

Al retomar una sesión: leer este archivo + `pendientes/contexto/OPERACION.md` solo si la tarea lo necesita + `pendientes/OPERATIVA.md` § Estado siempre.

## Notas

- `README.md` es la doc de producto. `emails/README.md` documenta payload y plantilla.
- Existe un JSON-LD pendiente de agregar (H-08). Hoy **no** hay bloque JSON-LD ni hash en `_headers`; si se agrega, incluir su hash en la CSP.
