// Revisión móvil automática (iPhone y Android simulados): desbordes, tamaño de los toques, tamaño de letra de
// los campos (iOS hace zoom por debajo de 16 px), etiquetas, teclado adecuado y capturas.
//   PGRST_BIN=/ruta/postgrest SHOTS=/carpeta node test/mobile-audit.cjs
const { chromium, devices } = require('playwright');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');

const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const DEVICES = ['iPhone SE', 'iPhone 13', 'Pixel 7', 'Galaxy S9+', 'iPhone 13 landscape'];
const MIN_TAP = 44;   // Apple HIG; Android pide 48 dp, aquí se avisa por debajo de 44
const findings = [];
const add = (dev, screen, kind, msg) => findings.push({ dev, screen, kind, msg });

async function audit(page, dev, screen) {
  const r = await page.evaluate((MIN) => {
    const out = { overflow: null, small: [], fonts: [], unlabeled: [], keyboards: [], tiny: [] };
    const de = document.documentElement;
    if (de.scrollWidth > innerWidth + 1) out.overflow = `${de.scrollWidth}px de ancho en una pantalla de ${innerWidth}px`;
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const name = (el) => (el.id ? `#${el.id}` : el.getAttribute('data-act') || el.getAttribute('data-tab') || el.className || el.tagName).toString().slice(0, 40) + (el.textContent ? ` «${el.textContent.trim().slice(0, 24)}»` : '');
    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]):not([hidden]), select, textarea, [role=tab], summary')) {
      if (!vis(el) || el.closest('[hidden]')) continue;
      let r = el.getBoundingClientRect();
      // una casilla se toca por su fila o su etiqueta: lo que cuenta es el área completa
      if (el.matches('input[type=checkbox], input[type=radio]')) { const row = el.closest('.check-row, .check') ?? el.labels?.[0]; if (row) { const rr = row.getBoundingClientRect(); const lr = el.labels?.[0]?.getBoundingClientRect(); r = { width: Math.max(r.width, rr.width), height: Math.max(r.height, rr.height, lr?.height ?? 0) }; } }
      if (el.matches('a') && el.closest('p, small, li') && !el.matches('.btn')) continue;   // enlaces dentro de un párrafo
      if (r.width < MIN - 1 || r.height < MIN - 1) out.small.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (el.matches('input, select, textarea')) {
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 16 && !/checkbox|radio/.test(el.type)) out.fonts.push(`${name(el)} ${fs}px`);
        if (!el.labels?.length && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) out.unlabeled.push(name(el));
        if (el.type === 'tel' || /phone|tel/.test(el.name) ) { if (el.inputMode !== 'tel' && el.type !== 'tel') out.keyboards.push(`${name(el)}: teléfono sin teclado numérico`); }
      }
    }
    for (const el of document.querySelectorAll('p, li, label, small, span, td, h1, h2, h3')) {
      if (!vis(el) || !el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 12) out.tiny.push(`${name(el)} ${fs}px`);
    }
    return out;
  }, MIN_TAP);
  if (r.overflow) add(dev, screen, 'DESBORDE', r.overflow);
  for (const x of [...new Set(r.small)]) add(dev, screen, 'TOQUE PEQUEÑO', x);
  for (const x of [...new Set(r.fonts)]) add(dev, screen, 'LETRA <16px (zoom en iOS)', x);
  for (const x of r.unlabeled) add(dev, screen, 'SIN ETIQUETA', x);
  for (const x of r.keyboards) add(dev, screen, 'TECLADO', x);
  for (const x of [...new Set(r.tiny)]) add(dev, screen, 'TEXTO MUY PEQUEÑO', x);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${dev.replace(/\W+/g, '_')}-${screen}.png`), fullPage: true });
}

(async () => {
  const { startStack, ACCOUNTS, MFA_CODE } = await import('./db/stack.mjs');
  const stack = await startStack();
  const browser = await chromium.launch();
  let n = 0;
  try {
    for (const dev of DEVICES) {
      const ctxC = await browser.newContext({ ...devices[dev], locale: 'es-VE' });
      const ctxS = await browser.newContext({ ...devices[dev], locale: 'es-VE' });
      const C = await ctxC.newPage(), S = await ctxS.newPage();
      const errs = [];
      for (const p of [C, S]) { p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); }); }
      // meta de la página
      await C.goto(stack.origin + '/'); await C.waitForSelector('#signup');
      const meta = await C.evaluate(() => ({ vp: document.querySelector('meta[name=viewport]')?.content ?? '', lang: document.documentElement.lang, theme: !!document.querySelector('meta[name=theme-color]'), manifest: !!document.querySelector('link[rel=manifest]'), apple: !!document.querySelector('link[rel=apple-touch-icon]') }));
      if (!/viewport-fit=cover/.test(meta.vp)) add(dev, 'meta', 'VIEWPORT', `falta viewport-fit=cover (${meta.vp})`);
      if (/user-scalable=no|maximum-scale=1\b/.test(meta.vp)) add(dev, 'meta', 'ACCESIBILIDAD', 'bloquea el zoom del usuario');
      if (meta.lang !== 'es') add(dev, 'meta', 'IDIOMA', `lang=${meta.lang}`);
      if (!meta.theme) add(dev, 'meta', 'META', 'falta theme-color');
      if (!meta.apple) add(dev, 'meta', 'META', 'falta apple-touch-icon (icono al añadir a inicio en iPhone)');
      await audit(C, dev, '1-alta');
      const phone = `0414 ${String(7000000 + ++n * 13)}`;
      await C.fill('#f-name', 'María de los Ángeles Fernández-Rodríguez'); await C.fill('#f-business', 'Taller Mecánico y Cafetería Los Hermanos Asociados C.A.'); await C.fill('#f-phone', phone); await C.check('#f-consent');
      await C.click('button[type=submit]'); await C.waitForSelector('.placa');
      await audit(C, dev, '2-tarjeta');
      // personal: entrar, buscar y sumar
      await S.goto(stack.origin + '/#personal'); await S.waitForSelector('#login'); await audit(S, dev, '3-acceso-personal');
      await S.fill('#f-email', ACCOUNTS.admin.email); await S.fill('#f-pass', ACCOUNTS.admin.password); await S.click('#login button[type=submit]'); await S.waitForSelector('#lookup');
      await audit(S, dev, '4-panel-registrar');
      const code = (await C.textContent('#code')).trim();
      await S.fill('#f-code', code); await S.click('#lookup button[type=submit]'); await S.waitForSelector('.client');
      await audit(S, dev, '5-tarjeta-en-caja');
      await S.click('[data-tab=clientes]'); await S.waitForSelector('#tabbody *'); await audit(S, dev, '6-clientes');
      await S.click('[data-tab=ajustes]'); await S.waitForSelector('#tabbody form, #tabbody .card-form'); await audit(S, dev, '7-ajustes');
      await S.click('[data-tab=seguridad]'); await S.waitForSelector('#mfa-start'); await audit(S, dev, '8-seguridad');
      await S.click('#mfa-start'); await S.waitForSelector('#mfa-qr svg'); await audit(S, dev, '9-mfa-inscribir');
      await C.reload(); await C.waitForSelector('.placa');
      if (errs.length) add(dev, 'consola', 'ERROR', [...new Set(errs)].join(' | '));
      await ctxC.close(); await ctxS.close();
    }
  } finally { await browser.close(); await stack.stop(); }
  const by = {};
  for (const f of findings) (by[`${f.kind}`] ??= []).push(f);
  if (!findings.length) console.log('Revisión móvil: sin hallazgos.');
  for (const [k, list] of Object.entries(by)) {
    console.log(`\n## ${k} (${list.length})`);
    const grouped = {};
    for (const f of list) (grouped[`${f.screen}: ${f.msg}`] ??= []).push(f.dev);
    for (const [m, devs] of Object.entries(grouped)) console.log(`- ${m}   [${devs.join(', ')}]`);
  }
  process.exit(findings.length ? 2 : 0);
})().catch((e) => { console.error('FALLÓ', e); process.exit(1); });
