// Pruebas funcionales. Uso: node func.cjs <carpeta|https://host> <etiqueta>
// Con una carpeta: servidor local y Supabase simulado. Con una URL https: sitio desplegado y Supabase REAL (solo lecturas del catálogo).
const { chromium } = require('playwright'); const { spawn } = require('child_process'); const fs = require('fs'), path = require('path');
const REMOTO = /^https:\/\//.test(process.argv[2]), SITE = REMOTO ? process.argv[2].replace(/\/$/, '') : path.resolve(process.argv[2]), LABEL = process.argv[3];
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy;
const respaldo = JSON.parse(fs.readFileSync(path.join(REMOTO ? path.resolve(__dirname, '..', '..', 'dist') : SITE, 'assets/catalogo-respaldo.json'), 'utf8'));
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const LANZAR = (args) => ({ args, ...(REMOTO && PROXY ? { proxy: { server: PROXY } } : {}) });
const results = []; const ok = (n, c, d = '') => { results.push({ n, ok: !!c, d: String(d) }); console.log(c ? '  ✓' : '  ✗', n, c ? '' : '— ' + d); };
(async () => {
  let srv = null, base = SITE;
  if (!REMOTO) { srv = spawn('node', [path.join(__dirname, 'serve.cjs'), SITE], { stdio: ['ignore', 'pipe', 'inherit'] });
    const port = await new Promise(r => srv.stdout.on('data', d => { const m = /PORT=(\d+)/.exec(d); if (m) r(+m[1]); })); base = `http://127.0.0.1:${port}`; }
  const browser = await chromium.launch(LANZAR(ARGS));
  async function abrir(url, { vp = { width: 1440, height: 900 }, mobile = false, supabase = 'ok', webgl = true } = {}) {
    const b = webgl ? browser : await chromium.launch(LANZAR(['--disable-3d-apis', '--disable-gpu', '--disable-webgl', '--disable-webgl2']));
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage(); const errs = [], bad = [], ext = new Set(), localFails = [], sup = [];
    page.on('response', r => { if (/supabase\.co/.test(r.url())) sup.push({ m: r.request().method(), u: r.url(), st: r.status() }); });
    page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|ERR_TUNNEL|Failed to load resource.*(supabase|ERR_FAILED)|GPU stall|swiftshader/i.test(m.text())) errs.push(m.text().slice(0, 180)); });
    page.on('pageerror', e => errs.push('pageerror: ' + e.message.slice(0, 180)));
    page.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) bad.push(r.status() + ' ' + r.url().replace(base, '')); });
    await page.route('**/*', route => {
      const u = route.request().url(); if (u.startsWith(base)) return route.continue(); ext.add(new URL(u).host);
      if (REMOTO) { const m = route.request().method(); if (/supabase\.co/.test(u)) { if (supabase !== 'ok') return route.abort(); if (!['GET', 'HEAD', 'OPTIONS'].includes(m) && !/\/auth\/v1\/token/.test(u)) { bad.push('BLOQUEADA escritura ' + m + ' ' + u); return route.abort(); } return route.continue(); } return route.abort(); }
      if (/supabase\.co\/rest\/v1\/catalogo_categorias/.test(u)) return supabase === 'ok' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respaldo.categorias) }) : route.abort();
      if (/supabase\.co\/rest\/v1\/catalogo_productos/.test(u)) return supabase === 'ok' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respaldo.productos) }) : route.abort();
      return route.abort();
    });
    await page.goto(base + url, { waitUntil: 'load' });
    return { page, ctx, errs, bad, ext, sup, close: async () => { await ctx.close(); if (!webgl) await b.close(); } };
  }
  const ready = p => p.waitForFunction(() => document.getElementById('scene')?.classList.contains('ready'), null, { timeout: 120000 });
  let nProd = respaldo.productos.length;

  console.log('Portada (escritorio)');
  { const s = await abrir('/'); const { page } = s; await ready(page);
    ok('la escena 3D arranca', true);
    ok('sin errores de consola', s.errs.length === 0, s.errs.join(' | '));
    ok('sin recursos locales rotos (404)', s.bad.length === 0, s.bad.join(', '));
    ok('solo se pide a Supabase fuera de la web', [...s.ext].every(h => /supabase\.co$/.test(h)), [...s.ext].join(','));
    if (REMOTO) ok('ninguna escritura a Supabase durante la portada', s.sup.every(x => x.m === 'GET' || x.m === 'OPTIONS'), JSON.stringify(s.sup.filter(x => x.m !== 'GET')));
    await page.evaluate(() => window.__cafetera.setT(.3)); await page.waitForTimeout(500);
    const vis = () => page.$$eval('.hs', e => e.filter(x => +getComputedStyle(x).opacity > .4).length);
    await page.waitForFunction(() => [...document.querySelectorAll('.hs')].filter(x => +getComputedStyle(x).opacity > .4).length >= 4, null, { timeout: 8000 }).catch(() => {});
    const hs = await vis(); ok('hay etiquetas de piezas visibles con la máquina abierta', hs >= 4, hs);
    await page.evaluate(() => window.__cafetera.setT(.95)); await page.waitForTimeout(500);
    const hs2 = await page.$$eval('.hs.on', e => e.length); ok('hay etiquetas con el grupo despiezado', hs2 >= 2, hs2);
    await page.locator('[data-catalog]').filter({ visible: true }).first().click(); await page.waitForSelector('#catalogo:not([hidden])');
    await page.waitForSelector('#grid article.prod');
    if (REMOTO) { await page.waitForTimeout(1500); const real = await page.$$eval('#grid article.prod', e => e.length);
      ok('el catálogo viene de Supabase (GET 200 a catalogo_productos)', s.sup.some(x => x.m === 'GET' && /catalogo_productos/.test(x.u) && x.st === 200), JSON.stringify(s.sup.slice(0, 3)));
      ok(`catálogo real cargado (${real} productos; el respaldo tiene ${nProd})`, real >= 1); nProd = real; }
    const n = await page.$$eval('#grid article.prod', e => e.length); ok(`catálogo muestra los ${nProd} productos`, n === nProd, n);
    ok('el contador coincide', (await page.textContent('#count')).trim() === `${nProd} de ${nProd}`, await page.textContent('#count'));
    const imgs = await page.$$eval('#grid img', e => e.length); ok('cada producto tiene su foto', imgs === nProd, imgs);
    await page.fill('#q', 'junta'); await page.waitForTimeout(250);
    const nq = await page.$$eval('#grid article.prod', e => e.length); ok('la búsqueda filtra', nq > 0 && nq < nProd, nq);
    await page.fill('#q', 'zzzzzz'); await page.waitForTimeout(250); ok('búsqueda sin resultados muestra aviso', (await page.$$eval('#grid .empty', e => e.length)) === 1);
    await page.fill('#q', ''); await page.waitForTimeout(250);
    const chips = await page.$$('#fbrand .chip'); await chips[1].click(); await page.waitForTimeout(250);
    ok('filtro por marca', (await page.$$eval('#grid article.prod', e => e.length)) < nProd && (await chips[1].getAttribute('aria-pressed')) === 'true');
    await chips[0].click(); await page.waitForTimeout(200);
    const wa = await page.$$eval('#grid .pill-wa', e => e.map(x => x.getAttribute('href') || x.dataset.quote)); ok('botones de WhatsApp con enlace o cotización', wa.length === nProd && wa.every(Boolean), wa.length);
    const m0 = await page.evaluate(() => document.documentElement.dataset.modo || ''); await page.click('#modo'); await page.waitForTimeout(200);
    const m1 = await page.evaluate(() => document.documentElement.dataset.modo || ''); ok('cambia entre modo claro y oscuro', m0 !== m1, `${m0}→${m1}`);
    await s.close(); }

  console.log('Portada (iPhone 390×844)');
  { const s = await abrir('/', { vp: { width: 390, height: 844 }, mobile: true }); const { page } = s; await ready(page);
    ok('sin errores de consola', s.errs.length === 0, s.errs.join(' | '));
    ok('sin desbordamiento horizontal', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth));
    ok('el logo grande NO se descarga al abrir la portada', (await page.evaluate(() => performance.getEntriesByType('resource').filter(r => /\/logo\.webp/.test(r.name)).length)) === 0);
    await page.evaluate(() => document.getElementById('contacto').scrollIntoView()); await page.waitForTimeout(1200);
    ok('el logo grande se carga al llegar a contacto', await page.evaluate(() => { const i = document.querySelector('#contacto .disco img'); return i.complete && i.naturalWidth === 400 && !i.dataset.src; }));
    await page.tap('#menu, button.burger, .nav-toggle').catch(() => {});
    await page.locator('[data-catalog]').filter({ visible: true }).first().tap(); await page.waitForSelector('#catalogo:not([hidden])'); await page.waitForSelector('#grid article.prod');
    ok('catálogo en móvil muestra todos', (await page.$$eval('#grid article.prod', e => e.length)) === nProd);
    ok('sin desbordamiento horizontal en el catálogo', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.selectOption('#fcatSel', { index: 1 }); await page.waitForTimeout(250);
    ok('el desplegable de piezas filtra', (await page.$$eval('#grid article.prod', e => e.length)) < nProd);
    await s.close(); }

  console.log('Molino 3D');
  { const s = await abrir('/molino'); const { page } = s; await ready(page);
    ok('la escena arranca', true); ok('sin errores de consola', s.errs.length === 0, s.errs.join(' | ')); ok('sin recursos rotos', s.bad.length === 0, s.bad.join(', '));
    await page.evaluate(() => window.__molino.setT(.9)); await page.waitForTimeout(500);
    await page.waitForFunction(() => [...document.querySelectorAll('.hs')].filter(x => +getComputedStyle(x).opacity > .4).length >= 3, null, { timeout: 12000 }).catch(() => {});
    const hs = await page.$$eval('.hs', e => e.filter(x => +getComputedStyle(x).opacity > .4).length); ok('etiquetas visibles al abrir el molino', hs >= 3, hs);
    const links = await page.$$eval('a[href*="index.html#"], a[href^="/#"], a[href^="#"]', e => e.length); ok('enlaces de vuelta al catálogo', links >= 1, links);
    await s.close(); }
  { const s = await abrir('/molino', { vp: { width: 390, height: 844 }, mobile: true }); await ready(s.page);
    ok('molino móvil sin errores ni desbordamiento', s.errs.length === 0 && await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), s.errs.join('|')); await s.close(); }

  console.log('Panel de administración');
  { const s = await abrir('/admin'); const { page } = s; await page.waitForSelector('#login', { state: 'visible' });
    ok('aparece la pantalla de entrada', true); ok('sin errores de consola (CSP incluida)', s.errs.length === 0, s.errs.join(' | ')); ok('sin recursos rotos', s.bad.length === 0, s.bad.join(', '));
    const campos = await page.$$eval('#login input', e => e.map(x => x.type)); ok('formulario con correo y contraseña', campos.includes('email') && campos.includes('password'), campos.join(','));
    const t0 = await page.textContent('#lOlvide'); await page.click('#lOlvide'); await page.waitForTimeout(200);
    ok('el enlace «Olvidé mi contraseña» cambia el modo', (await page.$$eval('#login input[type=password]', e => e.filter(x => x.offsetParent).length)) === 0 || (await page.textContent('#lOlvide')) !== t0);
    if (REMOTO) { await page.click('#lOlvide'); await page.waitForSelector('#lPass', { state: 'visible' }); await page.fill('#lEmail', 'validacion-pruebas@invalid.test'); await page.fill('#lPass', 'clave-incorrecta-123'); await page.click('#lBtn');
      await page.waitForSelector('#lMsg .msg.err', { timeout: 15000 }).catch(() => {});
      ok('login con credenciales falsas: muestra error y no entra (sin modificar datos)', (await page.$$('#lMsg .msg.err')).length === 1 && await page.isVisible('#login'), await page.textContent('#lMsg'));
      ok('la autenticación llega a Supabase (POST /auth/v1/token → 400)', s.sup.some(x => x.m === 'POST' && /auth\/v1\/token/.test(x.u) && x.st === 400), JSON.stringify(s.sup.filter(x => x.m !== 'GET').slice(0, 3))); }
    ok('el panel envía noindex', (await page.getAttribute('meta[name=robots]', 'content')).includes('noindex'));
    await s.close(); }

  console.log('Sin WebGL / ahorro de datos');
  { const s = await abrir('/', { webgl: false }); const { page } = s; await page.waitForTimeout(1500);
    ok('la web activa el modo sin 3D', await page.evaluate(() => document.documentElement.classList.contains('sin-webgl')));
    await page.evaluate(() => document.querySelector('[data-catalog]').click()); await page.waitForSelector('#catalogo:not([hidden])'); await page.waitForSelector('#grid article.prod');
    ok('el catálogo funciona igual', (await page.$$eval('#grid article.prod', e => e.length)) === nProd);
    ok('sin errores de JavaScript', s.errs.filter(e => !/WebGL|webgl|context/i.test(e)).length === 0, s.errs.join(' | ')); await s.close(); }
  { const s = await abrir('/molino', { webgl: false }); await s.page.waitForTimeout(1500);
    ok('el molino también cae a modo sin 3D', await s.page.evaluate(() => document.documentElement.classList.contains('sin-webgl')), s.errs.join('|')); await s.close(); }

  console.log('Supabase caído → catálogo de respaldo');
  { const s = await abrir('/', { supabase: 'caido' }); const { page } = s; await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('[data-catalog]').click()); await page.waitForSelector('#grid article.prod', { timeout: 20000 });
    ok('se muestra el catálogo de respaldo', (await page.$$eval('#grid article.prod', e => e.length)) === nProd);
    ok('sin errores de JavaScript', s.errs.length === 0, s.errs.join(' | ')); await s.close(); }

  const fail = results.filter(r => !r.ok); console.log(`\n${LABEL}: ${results.length - fail.length}/${results.length} pruebas correctas`);
  fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true }); fs.writeFileSync(path.join(__dirname, 'results', `func-${LABEL}.json`), JSON.stringify(results, null, 1));
  await browser.close(); if (srv) srv.kill();
})().catch(e => { console.error('ERROR', e); process.exit(2); });
