// ============================================================
// tests/static.test.js — invariantes del repo (seguridad + front)
// node --test tests/static.test.js
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

const leer = (f) => readFile(join(raiz, f), 'utf8');
const existe = (f) => access(join(raiz, f)).then(() => true, () => false);

test('el webhook de Make NUNCA aparece en archivos de cliente', async () => {
    const clientes = [
        'index.html', 'admin.html',
        'js/script.js', 'js/admin.js',
        'css/style.css', 'css/admin.css',
        'privacidad.html', 'terminos.html',
    ];
    for (const archivo of clientes) {
        const contenido = await leer(archivo);
        assert.ok(
            !contenido.includes('hook.eu1.make.com') && !/make\.com\/[a-z0-9]{20,}/i.test(contenido),
            `${archivo} expone el webhook de Make`,
        );
    }
});

test('js/script.js usa el proxy /api/lead (no el webhook directo)', async () => {
    const js = await leer('js/script.js');
    assert.ok(js.includes('/api/lead'));
    assert.ok(!js.includes('webhookMake'));
});

test('_headers existe con las cabeceras de seguridad', async () => {
    const h = await leer('_headers');
    assert.ok(h.includes('Content-Security-Policy:'));
    assert.ok(h.includes("frame-ancestors 'none'"));
    assert.ok(h.includes('X-Frame-Options: DENY'));
    assert.ok(h.includes('Strict-Transport-Security'));
    assert.ok(h.includes('X-Content-Type-Options: nosniff'));
    // Sin fallbacks inseguros
    assert.ok(!h.includes("script-src 'self' 'unsafe-inline'"));
    assert.ok(!h.includes("default-src *"));
});

test('index.html: consentimiento + honeypot + links legales presentes', async () => {
    const html = await leer('index.html');
    assert.ok(html.includes('id="consent-datos"'), 'falta checkbox de consentimiento');
    assert.ok(html.includes('required'), 'consentimiento debe ser obligatorio');
    assert.ok(html.includes('id="empresa"'), 'falta campo honeypot');
    assert.ok(html.includes('href="privacidad.html"'), 'falta link a privacidad');
    assert.ok(html.includes('href="terminos.html"'), 'falta link a términos');
});

test('index.html: sin barra de scroll en el hero y footer manual intacto', async () => {
    const html = await leer('index.html');
    assert.ok(!html.includes('hero-scroll'), 'la barra gris del hero volvió a aparecer');
    assert.ok(
        html.includes('<p class="pie-datos">Colón, Entre Ríos, Argentina · Refugio privado</p>'),
        'se modificó la línea de datos del footer',
    );
});

test('sin manejadores de eventos inline (onclick= etc.)', async () => {
    for (const archivo of ['index.html', 'admin.html', 'privacidad.html', 'terminos.html']) {
        const html = await leer(archivo);
        assert.ok(!/\son(click|load|error|submit|mouseover)\s*=/i.test(html), `${archivo} tiene handler inline`);
    }
});

test('sin atributos style="" en el HTML (CSP estricto)', async () => {
    for (const archivo of ['index.html', 'admin.html', 'privacidad.html', 'terminos.html']) {
        const html = await leer(archivo);
        assert.ok(!html.includes('style="'), `${archivo} tiene estilos inline`);
    }
});

test('admin.html: sin <style> ni <script> inline; usa assets externos', async () => {
    const html = await leer('admin.html');
    assert.ok(!/<style[\s>]/i.test(html), 'admin.html tiene bloque <style> inline (lo bloquea el CSP)');
    const scriptsInline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/gi)];
    assert.ok(scriptsInline.length === 0, 'admin.html tiene <script> inline (lo bloquea el CSP)');
    assert.ok(html.includes('href="css/admin.css"'), 'admin.html no referencia css/admin.css');
    assert.ok(html.includes('src="js/admin.js"'), 'admin.html no referencia js/admin.js');
    assert.ok(await existe('css/admin.css'), 'falta css/admin.css');
    assert.ok(await existe('js/admin.js'), 'falta js/admin.js');
    assert.ok(html.includes('id="acceso"'), 'falta el bloque de acceso');
    assert.ok(html.includes('id="panel"'), 'falta el contenedor del panel');
});

test('js/admin.js: render con textContent (sin innerHTML con datos)', async () => {
    const js = await leer('js/admin.js');
    assert.ok(!js.includes('innerHTML'), 'js/admin.js usa innerHTML: riesgo de XSS en el panel');
    assert.ok(!js.includes('insertAdjacentHTML'), 'js/admin.js usa insertAdjacentHTML');
    assert.ok(js.includes('credentials'), 'js/admin.js debe enviar cookies de sesión (same-origin)');
});

test('links externos con rel="noopener noreferrer"', async () => {
    const html = await leer('index.html');
    const externos = html.match(/<a\s[^>]*target="_blank"[^>]*>/g) || [];
    assert.ok(externos.length > 0, 'debe haber al menos un link externo (WhatsApp/INTI AI)');
    for (const a of externos) {
        assert.ok(a.includes('noopener'), `link sin noopener: ${a}`);
        assert.ok(a.includes('noreferrer'), `link sin noreferrer: ${a}`);
    }
});

test('páginas legales existen y no son indexables', async () => {
    for (const archivo of ['privacidad.html', 'terminos.html']) {
        assert.ok(await existe(archivo), `falta ${archivo}`);
        const html = await leer(archivo);
        assert.ok(html.includes('noindex'), `${archivo} debe ser noindex`);
    }
});

test('infra: wrangler.toml, package.json y .assetsignore coherentes', async () => {
    const wrangler = await leer('wrangler.toml');
    assert.ok(wrangler.includes('pages_build_output_dir = "dist"'));
    assert.ok(wrangler.includes('name = "alvear-home"'));
    // Repo público: sin secretos reales en wrangler.toml
    assert.ok(!/MAKE_WEBHOOK_URL\s*=\s*"https:\/\/hook\./.test(wrangler), 'secret real en wrangler.toml');

    const pkg = JSON.parse(await leer('package.json'));
    assert.ok(pkg.scripts.test.includes('tests/lead-core.test.js'));
    assert.ok(pkg.scripts.test.includes('tests/static.test.js'));
    assert.ok(pkg.scripts.test.includes('tests/adapters.test.js'));

    const assetsignore = await leer('.assetsignore');
    assert.ok(assetsignore.includes('functions/'), 'functions/ debe excluirse de assets');
    assert.ok(assetsignore.includes('pendientes/'), 'pendientes/ debe excluirse de assets');
});

test('capa inmersiva: archivos presentes, zero-dep y con reduced-motion', async () => {
    const js = await leer('js/inmersiva.js');
    const css = await leer('css/inmersiva.css');
    // Referenciados desde la home
    const html = await leer('index.html');
    assert.ok(html.includes('css/inmersiva.css'), 'falta link a inmersiva.css');
    assert.ok(html.includes('js/inmersiva.js'), 'falta script de inmersiva.js');
    // Zero-dependencias: sin CDNs ni librerías externas
    assert.ok(!/https?:\/\//.test(js.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), 'URL externa en inmersiva.js');
    assert.ok(!/@import\s+url\(/.test(css), 'import externo en inmersiva.css');
    // Movimiento reducido respetado en JS y en CSS
    assert.ok(js.includes('prefers-reduced-motion'), 'inmersiva.js no respeta reduced-motion');
    assert.ok(css.includes('prefers-reduced-motion'), 'inmersiva.css no respeta reduced-motion');
});

test('interfaz v2: experiencia.css/js referenciados, zero-dep y reduced-motion', async () => {
    const html = await leer('index.html');
    const js = await leer('js/experiencia.js');
    const css = await leer('css/experiencia.css');

    // Referenciados desde la home
    assert.ok(html.includes('css/experiencia.css'), 'falta link a experiencia.css');
    assert.ok(html.includes('js/experiencia.js'), 'falta script de experiencia.js');

    // Zero-dependencias: sin CDNs ni librerías externas
    assert.ok(!/https?:\/\//.test(js), 'URL externa en experiencia.js');
    assert.ok(!/@import\s+url\(/.test(css), 'import externo en experiencia.css');

    // Movimiento reducido respetado en JS y en CSS
    assert.ok(js.includes('prefers-reduced-motion'), 'experiencia.js no respeta reduced-motion');
    assert.ok(css.includes('prefers-reduced-motion'), 'experiencia.css no respeta reduced-motion');

    // Tipografías auto-hosteadas (sin Google Fonts ni CDNs)
    assert.ok(css.includes('../assets/fonts/'), 'experiencia.css no referencia fuentes locales');
    for (const fuente of ['PlayfairDisplay-600.woff2', 'Inter-400.woff2']) {
        assert.ok(await existe(`assets/fonts/${fuente}`), `falta la fuente ${fuente}`);
    }
    assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(html + css), 'referencia a CDN de fuentes');
});

test('FAQ con máximo 5 preguntas y solapas con ARIA', async () => {
    const html = await leer('index.html');

    // Panel de FAQ: ≤5 <details>
    const panelFaq = html.match(/id="panel-faq"[\s\S]*?<\/div>/);
    assert.ok(panelFaq, 'falta el panel de preguntas frecuentes');
    const preguntas = (panelFaq[0].match(/<details/g) || []).length;
    assert.ok(preguntas > 0, 'el panel FAQ no tiene preguntas');
    assert.ok(preguntas <= 5, `la FAQ tiene ${preguntas} preguntas (máximo 5)`);

    // Solapas con patrón ARIA correcto
    assert.ok(html.includes('role="tablist"'), 'falta role="tablist"');
    const tabs = html.match(/role="tab"/g) || [];
    assert.ok(tabs.length >= 3, 'se esperaban al menos 3 solapas (FAQ, Políticas, Otras consultas)');
    assert.ok(html.includes('aria-selected'), 'los tabs no usan aria-selected');
});

test('sin fugas de tecnología en archivos de cliente (anti-reconocimiento)', async () => {
    // Todo lo que el navegador recibe: no debe revelar stack,
    // proveedores, bindings ni motor de datos (lo que un atacante
    // usaría para orientar un ataque tipo Burp Suite).
    const clientes = [
        'index.html', 'admin.html',
        'js/script.js', 'js/admin.js', 'js/inmersiva.js', 'js/experiencia.js',
        'css/style.css', 'css/admin.css', 'css/inmersiva.css', 'css/experiencia.css',
    ];
    const prohibidos = [
        ['proveedor cloud', /cloudflare/i],
        ['toolchain de deploy', /wrangler/i],
        ['webhook', /webhook/i],
        ['URL del flujo externo', /hook\.[a-z0-9]+\.make\.com/i],
        ['binding de rate limit', /rate_kv/i],
        ['secreto del flujo externo', /make_webhook/i],
        ['ruta de código de servidor', /functions\//i],
        ['runtime de servidor', /workers/i],
        ['motor de base de datos', /postgres|mysql|mongodb|firebase|supabase|sqlite/i],
        ['rutas de la máquina', /node_modules|appdata|npm-cache/i],
    ];
    for (const archivo of clientes) {
        const contenido = await leer(archivo);
        for (const [nombre, re] of prohibidos) {
            assert.ok(!re.test(contenido), `${archivo} expone "${nombre}" en el cliente`);
        }
    }
    // Páginas legales: sin detalle técnico. "Make.com" como encargado
    // del tratamiento sí está (transparencia de la Ley 25.326).
    for (const archivo of ['privacidad.html', 'terminos.html']) {
        const contenido = await leer(archivo);
        assert.ok(!/rate_kv|make_webhook|hook\.|functions\/|wrangler|cloudflare/i.test(contenido),
            `${archivo} expone detalle técnico interno`);
    }
});

test('_headers: cabeceras de seguridad completas y CSP estricta', async () => {
    const h = await leer('_headers');
    const requeridas = [
        "Content-Security-Policy: default-src 'self'",
        "frame-ancestors 'none'",
        'X-Frame-Options: DENY',
        'X-Content-Type-Options: nosniff',
        'Referrer-Policy: strict-origin-when-cross-origin',
        'Permissions-Policy: camera=()',
        'Strict-Transport-Security:',
        'Cross-Origin-Opener-Policy: same-origin',
        'Cross-Origin-Resource-Policy: same-origin',
        'X-Permitted-Cross-Domain-Policies: none',
    ];
    for (const cabecera of requeridas) {
        assert.ok(h.includes(cabecera), `falta cabecera: ${cabecera}`);
    }
    const csp = h.split('\n').find((l) => l.includes('Content-Security-Policy')) || '';
    assert.ok(!csp.includes('unsafe-inline'), 'CSP con unsafe-inline');
    assert.ok(!csp.includes('unsafe-eval'), 'CSP con unsafe-eval');
});

test('formulario: campos restringidos (letras o números según su uso)', async () => {
    const html = await leer('index.html');
    assert.ok(html.includes('pattern="[A-Za-zÁÉÍÓÚáéíóúñÑüÜ .\'\\-]{2,50}"'),
        'nombre sin patrón de solo letras (2 a 50)');
    assert.ok(html.includes('maxlength="50"'), 'nombre sin longitud máxima');
    assert.ok(html.includes('maxlength="254"'), 'correo sin longitud máxima');
    assert.ok(html.includes('inputmode="numeric"'), 'personas sin inputmode numérico');
    assert.ok(html.includes('step="1"'), 'personas sin step (solo enteros)');
    assert.ok(/min="1"\s+max="10"|max="10"\s+step="1"/.test(html), 'personas sin rango 1–10');
    // El servidor manda: la validación estricta vive en lead-core.
    const core = await leer('lib/lead-core.js');
    assert.ok(core.includes('RE_NOMBRE'), 'lead-core sin validación estricta de nombre');
    assert.ok(core.includes('RE_CORREO'), 'lead-core sin validación estricta de correo');
});

test('favicon nuevo referenciado y presente (los viejos, eliminados)', async () => {
    const index = await leer('index.html');
    assert.ok(index.includes('assets/favicon.svg'), 'falta icono SVG');
    assert.ok(index.includes('assets/favicon-64.png'), 'falta fallback PNG64');
    assert.ok(index.includes('assets/favicon-180.png'), 'falta apple-touch-icon');
    for (const archivo of [
        'assets/favicon.svg', 'assets/favicon-64.png',
        'assets/favicon-180.png', 'assets/favicon-192.png',
    ]) {
        assert.ok(await existe(archivo), `falta ${archivo}`);
    }
    assert.ok(!index.includes('(40 x 40 px)'), 'favicon viejo aún referenciado en index');
    const legales = (await leer('privacidad.html')) + (await leer('terminos.html'));
    assert.ok(!legales.includes('(40 x 40 px)'), 'favicon viejo aún referenciado en páginas legales');
});

test('fotos del entorno y reseña real presentes', async () => {
    const html = await leer('index.html');
    for (const foto of [
        'assets/rio-playa.jpg', 'assets/rio-playa-2.jpg',
        'assets/termas-1.jpg', 'assets/termas-2.jpg', 'assets/termas-3.jpg',
        'assets/islas.jpg', 'assets/atardecer.jpg', 'assets/atardecer-2.jpg',
    ]) {
        assert.ok(html.includes(foto), `index.html no referencia ${foto}`);
        assert.ok(await existe(foto), `falta el archivo ${foto}`);
    }
    // Testimonio real (Airbnb) — nunca inventado, siempre verificable.
    assert.ok(html.includes('Romina'), 'falta la reseña real de Romina');
    assert.ok(html.includes('Reseña verificada de Airbnb'), 'falta la fuente de la reseña');
});

test('los secretos reales no están en ningún archivo trackeable', async () => {
    const sospechosos = ['js/script.js', 'index.html', 'wrangler.toml', 'package.json', '_headers', 'README.md'];
    const patronWebhookMake = /hook\.(eu1|us[0-9]+)\.make\.com\/[a-z0-9]{15,}/i;
    for (const archivo of sospechosos) {
        if (!(await existe(archivo))) continue;
        const contenido = await leer(archivo);
        assert.ok(
            !patronWebhookMake.test(contenido),
            `${archivo} contiene un webhook real de Make (debe vivir solo en .dev.vars / dashboard)`,
        );
    }
});

// ------------------------------------------------------------
// Fase 2 — Motor de reservas
// ------------------------------------------------------------

test('el cliente habla con /api/reserve y /api/availability (nunca con MP directo)', async () => {
    const js = await leer('js/script.js');
    const html = await leer('index.html');
    assert.ok(js.includes('/api/reserve'), 'script.js no referencia /api/reserve');
    assert.ok(js.includes('/api/availability'), 'script.js no referencia /api/availability');
    assert.ok(js.includes('/api/lead'), 'script.js perdió el fallback a /api/lead');
    // El dominio de la API de MP solo puede venir del server (init_point).
    assert.ok(!js.includes('api.mercadopago.com'), 'script.js hardcodea la API de Mercado Pago');
    assert.ok(!html.includes('api.mercadopago.com'), 'index.html hardcodea la API de Mercado Pago');
    assert.ok(!js.includes('mercadopago.com'), 'script.js hardcodea el dominio de Mercado Pago');
});

test('los endpoints de reservas existen y el contrato del cliente está cableado', async () => {
    for (const archivo of [
        'functions/api/availability.js',
        'functions/api/reserve.js',
        'functions/api/mp-webhook.js',
        'lib/reservas-core.js',
        'lib/reservas-store.js',
        'lib/mp-adapter.js',
        'lib/api-http.js',
    ]) {
        assert.ok(await existe(archivo), `falta ${archivo}`);
    }
    const js = await leer('js/script.js');
    assert.ok(js.includes("fallback === 'lead'"), 'script.js sin fallback a lead en 503');
    assert.ok(js.includes('init_point'), 'script.js no redirige al init_point');
    const html = await leer('index.html');
    assert.ok(html.includes('id="aviso-pago"'), 'falta el aviso de retorno de pago (?pago=)');
});

test('contadores de disponibilidad: markup real y sin números fabricados', async () => {
    const html = await leer('index.html');
    const js = await leer('js/script.js');
    assert.ok(html.includes('id="disponibilidad-viva"'), 'falta el contador de disponibilidad');
    assert.ok(
        html.includes('class="disponibilidad-viva oculto"'),
        'el contador debe arrancar oculto hasta verificar datos',
    );
    assert.ok(js.includes('endpointAvailability') && js.includes('?mes='),
        'el contador no consulta /api/availability por mes');
    assert.ok(js.includes('datos.verificado !== true'),
        'el contador debe exigir datos verificados (nunca inventar escasez)');
});

test('wrangler.toml documenta el binding D1 con la base creada', async () => {
    const w = await leer('wrangler.toml');
    assert.ok(w.includes('[[d1_databases]]'), 'falta el bloque d1_databases');
    assert.ok(w.includes('database_name = "alvear-reservas"'), 'falta el nombre de la base');
    assert.match(
        w,
        /database_id = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"/,
        'el database_id debe ser el uuid real de la base creada (no un placeholder)',
    );
    assert.ok(w.includes('MP_ACCESS_TOKEN'), 'falta documentar MP_ACCESS_TOKEN');
    assert.ok(w.includes('MAKE_RESERVA_URL'), 'falta documentar MAKE_RESERVA_URL');
});

test('index.html: los div del documento están balanceados', async () => {
    const html = await leer('index.html');
    const abiertos = (html.match(/<div\b/g) || []).length;
    const cerrados = (html.match(/<\/div>/g) || []).length;
    assert.equal(abiertos, cerrados,
        `div abiertos (${abiertos}) distintos de cerrados (${cerrados}): HTML mal anidado`);
});

test('los tests nuevos de reservas están en la lista explícita de npm test', async () => {
    const pkg = JSON.parse(await leer('package.json'));
    assert.ok(pkg.scripts.test.includes('tests/reservas-core.test.js'));
    assert.ok(pkg.scripts.test.includes('tests/reservas-store.test.js'));
    assert.ok(pkg.scripts.test.includes('tests/api-reservas.test.js'));
    assert.ok(pkg.scripts.check.includes('lib/reservas-store.js'), 'check no cubre el store');
    assert.ok(pkg.scripts.check.includes('functions/api/reserve.js'), 'check no cubre reserve');
});

test('css/experiencia.css: los breakpoints van después de las reglas base', async () => {
    const css = await leer('css/experiencia.css');
    const baseBienvenida = css.indexOf('.bienvenida {');
    const baseComodidades = css.indexOf('.comodidades-grid {');
    const media950 = css.indexOf('@media (max-width: 950px)');
    const media650 = css.indexOf('@media (max-width: 650px)');

    assert.ok(baseBienvenida >= 0, 'no se encontró la regla base .bienvenida');
    assert.ok(media950 > baseBienvenida,
        'el breakpoint de 950px debe ir después de .bienvenida (si no, el layout de 2 columnas pisa al móvil)');
    assert.ok(media950 > baseComodidades,
        'el breakpoint de 950px debe ir después de .comodidades-grid');
    assert.ok(media650 > baseBienvenida,
        'el breakpoint de 650px debe ir después de .bienvenida');
});
