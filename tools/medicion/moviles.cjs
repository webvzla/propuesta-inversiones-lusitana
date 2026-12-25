// Compatibilidad móvil sobre un sitio desplegado: desbordamiento, errores, zonas táctiles y etiquetas en 9 tamaños.
// Uso: node moviles.cjs <https://host> <etiqueta>
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const BASE = process.argv[2].replace(/\/$/, ''), LABEL = process.argv[3] || 'sitio', PROXY = process.env.HTTPS_PROXY;
const VISTAS = [['iPhone SE 1.ª gen', 320, 568, 2, 1], ['Android pequeño', 360, 640, 3, 1], ['iPhone SE / 8', 375, 667, 2, 1], ['iPhone 14/15', 390, 844, 3, 1], ['iPhone 15 Pro Max', 430, 932, 3, 1], ['Pixel 7', 412, 915, 2.6, 1], ['iPhone horizontal', 844, 390, 3, 1], ['iPad vertical', 768, 1024, 2, 1], ['iPad horizontal', 1024, 768, 2, 1]];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...(PROXY ? { proxy: { server: PROXY } } : {}) });
  const filas = [], problemas = [];
  for (const [nombre, w, h, dpr] of VISTAS) for (const [pg, url, api] of [['inicio', '/', '__cafetera'], ['molino', '/molino', '__molino'], ['admin', '/admin', null], ['folleto', '/folleto', null]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: w < 800 || h < 500, hasTouch: true }); const page = await ctx.newPage(); const errs = [];
    page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GL Driver|GPU stall|swiftshader/i.test(m.text())) errs.push(m.text().slice(0, 140)); }); page.on('pageerror', e => errs.push('pageerror ' + e.message.slice(0, 140)));
    await page.goto(BASE + url, { waitUntil: 'load' }); if (api) await page.waitForFunction(() => document.getElementById('scene')?.classList.contains('ready'), null, { timeout: 120000 }); else await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const W = innerWidth; const sw = document.documentElement.scrollWidth;
      const peq = [...document.querySelectorAll('a[href],button,input,select,summary,[role=button]')].filter(e => { const s = getComputedStyle(e), q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && (q.height < 32 || q.width < 32) && !e.closest('[hidden]') && !(e.classList.contains('skip')) && e.type !== 'hidden' && !(e.matches('a') && getComputedStyle(e.parentElement).display === 'inline' && q.height < 32 && q.width > 60); }).length;
      return { sw, W, peq };
    });
    let sol = 0, fuera = 0;
    if (api) for (const t of [0.3, 0.9]) { await page.evaluate(([a, t]) => window[a].setT(t), [api, t]); await page.waitForTimeout(1200);
      const q = await page.evaluate(() => { const bx = [...document.querySelectorAll('.hs')].filter(e => +getComputedStyle(e).opacity > .4).map(e => e.getBoundingClientRect()); let so = 0; for (let i = 0; i < bx.length; i++) for (let j = i + 1; j < bx.length; j++) { const a = bx[i], c = bx[j]; if (a.left < c.right - 2 && c.left < a.right - 2 && a.top < c.bottom - 2 && c.top < a.bottom - 2) so++; } return { so, fu: bx.filter(q => q.left < -2 || q.right > innerWidth + 2 || q.top < -2 || q.bottom > innerHeight + 2).length }; });
      sol += q.so; fuera += q.fu; }
    const f = { vista: `${nombre} ${w}×${h}`, pagina: pg, desborda: r.sw > r.W + 1, errores: errs.length, zonasPequenas: r.peq, solapes: sol, fueraDePantalla: fuera };
    filas.push(f); if (f.desborda || f.errores || f.solapes || f.fueraDePantalla) problemas.push(f);
    await ctx.close();
  }
  console.log('vista'.padEnd(26), 'pág'.padEnd(8), 'desborda  errores  solapes  fuera  zonas<32px');
  for (const f of filas) console.log(f.vista.padEnd(26), f.pagina.padEnd(8), String(f.desborda).padEnd(9), String(f.errores).padEnd(7), String(f.solapes).padEnd(8), String(f.fueraDePantalla).padEnd(6), f.zonasPequenas);
  console.log(problemas.length ? `\n${problemas.length} combinación(es) con problemas` : '\nSin desbordamientos, errores, solapes ni etiquetas fuera de pantalla');
  fs.writeFileSync(path.resolve(__dirname, '..', '..', 'docs', 'medicion', `moviles-${LABEL}.json`), JSON.stringify({ sitio: BASE, filas }, null, 1));
  await b.close();
})().catch(e => { console.error('ERROR', e.message); process.exit(2); });
