# AGENTS.md

## What this is

Static landing page (vanilla HTML/CSS/JS, **zero npm dependencies**) + Cloudflare Pages Functions backend that captures leads and forwards them to a Make.com webhook. Copy, error messages, and many test assertions are in Spanish (rioplatense) — preserve that when editing user-facing text.

## Commands (Node >= 20; no lockfile, no deps to install)

- `npm test` — `node --test` with an **explicit file list** (`tests/lead-core.test.js`, `tests/static.test.js`, `tests/adapters.test.js`). A new test file will NOT run until you add it to this script.
- `npm run check` — `node --check` syntax check on 3 files only (`js/script.js`, `lib/lead-core.js`, `functions/api/lead.js`). **There is no linter, formatter, or typecheck.** Full verification: `npm run check && npm test`.
- `npm run dev` — builds, then serves `dist/` with `wrangler pages dev` on port 8788. wrangler@4.156.2 is fetched by `npx` (no local install; first run downloads it).
- `npm run deploy` — builds, then `wrangler pages deploy dist --project-name=alvear-home`.
- Tests read repo sources, **not** `dist/` — no build needed before `npm test`.

## Architecture / data flow

```text
js/script.js  --POST /api/lead (same-origin)-->  functions/api/lead.js (onRequest)
    --> lib/lead-core.js processLead(): validation, honeypot, IP rate limit,
        origin allowlist, 8 KB body cap
    --> Make.com webhook from env MAKE_WEBHOOK_URL (+ MAKE_WEBHOOK_TOKEN, RATE_SALT)
```

- `lib/lead-core.js` is the shared zero-dep core, used server-side (imported by the Pages Function) and by tests. Client-side validation lives separately inside `js/script.js` — it is **not** an import of lead-core; keep the two in sync manually if validation rules change.
- `dist/` is generated and gitignored; `wrangler.toml` sets `pages_build_output_dir = "dist"`.

## Build gotchas (`scripts/build-pages.mjs`)

- Copies an explicit `files` **allowlist** into `dist/` (wiping it first) and **throws if any listed file is missing**. Any new page, asset, script, or function file must be added to that array or it silently won't deploy.
- Relative paths are preserved: `functions/api/lead.js` imports `../../lib/lead-core.js`, which only resolves in production because both are copied to the same structure inside `dist/`.
- Never edit `dist/` directly — it is rebuilt (and deleted) on every `dev`/`deploy`.
- `.assetsignore` controls what Cloudflare uploads as static assets (a test pins its contents).

## Tests assert repo content (`tests/static.test.js`)

These fail in non-obvious ways when you edit markup:

- JSON-LD block in `index.html` must be unique, and its SHA-256 hash must appear in the CSP in `_headers`. **Edit the JSON-LD ⇒ regenerate the hash in `_headers`.**
- No inline event handlers (`onclick=` etc.), no `<style>` blocks, no `style=""` attributes in `index.html`, `privacidad.html`, `terminos.html`.
- The Make.com webhook URL / `hook.eu1.make.com` must never appear in client files (HTML, `js/`, `css/`) — webhook stays env-only.
- Exact strings are asserted: CTA copy ("Agendar mi auditoría IA gratis", "Agendar mi auditoría gratis"), WhatsApp float URL, consent checkbox, canonical/OG tags, `wrangler.toml` name and output dir, and absence of `vercel.json` / `api/lead.js` (old Vercel stack must stay gone).
- Tests are hermetic: fake `env` objects, no network or external services.

## Secrets

- `.dev.vars` (gitignored) sostiene los secretos para el dev local; en producción van como Secrets del dashboard de Cloudflare Pages. `wrangler.toml` NO contiene secretos (solo placeholders comentados). Never copy them into client code or HTML — tests scan for leaks.
- Panel `/admin`: se autentica con `ADMIN_PASSWORD_HASH` (PBKDF2, generar con `npm run admin:hash -- "clave"`) y `SESSION_SECRET` (firmar cookies, generar con `node scripts/gen-secret.mjs`). `ADMIN_TOKEN` queda solo para automatizaciones Bearer. El header `cf-access-authenticated-user-email` se ignora a propósito: Cloudflare Access ya no está delante del panel.

## Other notes

- `agent.md` is a marketing/roadmap document, **not** agent instructions — don't treat it as guidance and don't overwrite it. `README.md` is the product doc.
- No CI workflows, pre-commit hooks, lint config, or `opencode.json` exist in this repo; deploy is via `npm run deploy` (or the Cloudflare Pages Git integration).
