// Banco de medición. Uso: node bench.cjs <carpeta-del-sitio> <etiqueta> [repeticiones]
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const SITE = path.resolve(process.argv[2]), LABEL = process.argv[3], RUNS = +process.argv[4] || 3;
const OUT = path.join(__dirname, 'results'); fs.mkdirSync(OUT, { recursive: true });
const respaldo = JSON.parse(fs.readFileSync(path.join(SITE, 'assets/catalogo-respaldo.json'), 'utf8'));
const PROFILES = {
  iphone: { ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }, cpu: 4, net: { down: 1.6e6 / 8, up: 0.75e6 / 8, rtt: 150 } },
  pixel: { ctx: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.6, isMobile: true, hasTouch: true }, cpu: 4, net: { down: 1.6e6 / 8, up: 0.75e6 / 8, rtt: 150 } },
  escritorio: { ctx: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, cpu: 1, net: null },
};
const PAGES = { inicio: { url: '/', ready: () => !!document.getElementById('scene') && document.getElementById('scene').classList.contains('ready') }, molino: { url: '/molino', ready: () => !!document.getElementById('scene') && document.getElementById('scene').classList.contains('ready') }, admin: { url: '/admin', ready: () => true } };
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
(async () => {
  const srv = spawn('node', [path.join(__dirname, 'serve.cjs'), SITE], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise(r => srv.stdout.on('data', d => { const m = /PORT=(\d+)/.exec(d); if (m) r(+m[1]); }));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const all = {};
  for (const [pn, prof] of Object.entries(PROFILES)) for (const [gn, pg] of Object.entries(PAGES)) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const ctx = await browser.newContext(prof.ctx); const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      if (prof.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu });
      if (prof.net) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: prof.net.rtt, downloadThroughput: prof.net.down, uploadThroughput: prof.net.up });
      const reqs = new Map(), errors = [], failed = [], bad = [], ext = new Set();
      cdp.on('Network.requestWillBeSent', e => reqs.set(e.requestId, { url: e.request.url, t0: e.timestamp, type: e.type }));
      cdp.on('Network.responseReceived', e => { const r = reqs.get(e.requestId); if (r) { r.status = e.response.status; r.mime = e.response.mimeType; } });
      cdp.on('Network.loadingFinished', e => { const r = reqs.get(e.requestId); if (r) r.bytes = e.encodedDataLength; });
      page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|ERR_TUNNEL_CONNECTION_FAILED/.test(m.text())) errors.push(m.type() + ': ' + m.text().slice(0, 200)); });
      page.on('pageerror', e => errors.push('pageerror: ' + e.message.slice(0, 200)));
      await page.route('**/*', route => {
        const u = route.request().url();
        if (u.startsWith(`http://127.0.0.1:${port}`)) return route.continue();
        ext.add(new URL(u).host);
        if (/supabase\.co\/rest\/v1\/catalogo_categorias/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respaldo.categorias) });
        if (/supabase\.co\/rest\/v1\/catalogo_productos/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respaldo.productos) });
        return route.abort();
      });
      await page.addInitScript(() => {
        window.__m = { lcp: 0, cls: 0, tbt: 0, long: 0 };
        new PerformanceObserver(l => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__m.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
        new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__m.long++; if (e.duration > 50) window.__m.tbt += e.duration - 50; } }).observe({ type: 'longtask', buffered: true });
      });
      const t0 = Date.now();
      await page.goto(`http://127.0.0.1:${port}${pg.url}`, { waitUntil: 'load', timeout: 180000 });
      const tLoad = Date.now() - t0;
      let ready = null;
      try { await page.waitForFunction(pg.ready, null, { timeout: 120000, polling: 50 }); ready = Date.now() - t0; } catch (e) { console.log('ESPERA FALLIDA', e.message.slice(0, 160)); }
      await page.waitForTimeout(1500);
      const m = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const fcp = performance.getEntriesByName('first-contentful-paint')[0]; return { ...window.__m, fcp: fcp ? fcp.startTime : null, dcl: n.domContentLoadedEventEnd }; });
      const list = [...reqs.values()].filter(r => r.url.startsWith(`http://127.0.0.1:${port}`));
      const bytes = list.reduce((s, r) => s + (r.bytes || 0), 0);
      for (const r of list) if (r.status >= 400) bad.push(r.status + ' ' + r.url.replace(`http://127.0.0.1:${port}`, ''));
      const byType = {}; for (const r of list) { const k = /javascript/.test(r.mime || '') ? 'js' : /image/.test(r.mime || '') ? 'img' : /font/.test(r.mime || '') ? 'font' : /html/.test(r.mime || '') ? 'html' : /json/.test(r.mime || '') ? 'json' : 'otro'; byType[k] = (byType[k] || 0) + (r.bytes || 0); }
      const top = list.sort((a, b) => (b.bytes || 0) - (a.bytes || 0)).slice(0, 6).map(r => r.url.replace(`http://127.0.0.1:${port}`, '') + ' ' + Math.round((r.bytes || 0) / 1024) + 'KB');
      runs.push({ cargaMs: tLoad, listoMs: ready, fcp: m.fcp, lcp: m.lcp, cls: +m.cls.toFixed(4), tbt: Math.round(m.tbt), tareasLargas: m.long, peticiones: list.length, kb: Math.round(bytes / 1024), porTipoKB: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, Math.round(v / 1024)])), externas: [...ext], errores: [...new Set(errors)], fallos404: bad, top });
      await ctx.close();
    }
    const k = (f) => median(runs.map(r => r[f]).filter(v => v != null));
    all[`${pn}/${gn}`] = { n: runs.length, mediana: { cargaMs: k('cargaMs'), listoMs: k('listoMs'), fcp: Math.round(k('fcp')), lcp: Math.round(k('lcp')), cls: k('cls'), tbt: k('tbt'), peticiones: k('peticiones'), kb: k('kb') }, porTipoKB: runs[0].porTipoKB, externas: runs[0].externas, errores: [...new Set(runs.flatMap(r => r.errores))], fallos404: [...new Set(runs.flatMap(r => r.fallos404))], top: runs[0].top };
    console.log(`${pn}/${gn}`, JSON.stringify(all[`${pn}/${gn}`].mediana), 'err:', all[`${pn}/${gn}`].errores.length);
  }
  fs.writeFileSync(path.join(OUT, LABEL + '.json'), JSON.stringify(all, null, 1));
  await browser.close(); srv.kill();
})();
