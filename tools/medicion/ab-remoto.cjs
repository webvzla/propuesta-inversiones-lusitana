// A/B alternado entre dos sitios DESPLEGADOS (misma red, mismo momento, Supabase real).
// Uso: node ab-remoto.cjs <https://actual> <https://nuevo> [repeticiones]
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const [A, B] = [process.argv[2], process.argv[3]].map(u => u.replace(/\/$/, '')), RUNS = +process.argv[4] || 6, PROXY = process.env.HTTPS_PROXY || process.env.https_proxy;
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const PERF = [['escritorio', { width: 1440, height: 900 }, 1, 1, false], ['iphone (CPU ×4)', { width: 390, height: 844 }, 3, 4, true]];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], ...(PROXY ? { proxy: { server: PROXY } } : {}) });
  const out = {};
  for (const [pn, vp, dpr, cpu, mob] of PERF) for (const [pg, url] of [['inicio', '/'], ['molino', '/molino']]) {
    const t = { actual: { listo: [], fcp: [], lcp: [], tbt: [], kb: [], req: [] }, nuevo: { listo: [], fcp: [], lcp: [], tbt: [], kb: [], req: [] } };
    for (let i = 0; i < RUNS; i++) for (const [k, base] of [['actual', A], ['nuevo', B]]) {
      const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: dpr, isMobile: mob, hasTouch: mob }); const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page); await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }); if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      let kb = 0, req = 0; const ids = new Set();
      cdp.on('Network.requestWillBeSent', e => { if (e.request.url.startsWith(base)) { req++; ids.add(e.requestId); } });
      cdp.on('Network.loadingFinished', e => { if (ids.has(e.requestId)) kb += e.encodedDataLength; });
      await page.addInitScript(() => { window.__m = { fcp: 0, lcp: 0, tbt: 0 }; new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') window.__m.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
        new PerformanceObserver(l => { for (const e of l.getEntries()) window.__m.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.duration > 50) window.__m.tbt += e.duration - 50; }).observe({ type: 'longtask', buffered: true }); });
      await page.goto(base + url, { waitUntil: 'commit' });
      await page.waitForFunction(() => document.getElementById('scene')?.classList.contains('ready'), null, { timeout: 120000, polling: 50 });
      const listo = await page.evaluate(() => Math.round(performance.now())); await page.waitForTimeout(800);
      const m = await page.evaluate(() => window.__m);
      Object.entries({ listo, fcp: Math.round(m.fcp), lcp: Math.round(m.lcp), tbt: Math.round(m.tbt), kb: Math.round(kb / 1024), req }).forEach(([n, v]) => t[k][n].push(v));
      await ctx.close();
    }
    const r = {}; for (const n of ['listo', 'fcp', 'lcp', 'tbt', 'kb', 'req']) r[n] = { actual: med(t.actual[n]), nuevo: med(t.nuevo[n]) };
    out[`${pn}/${pg}`] = { ...r, crudo: t };
    const f = (n, u) => `${n} ${r[n].actual}→${r[n].nuevo}${u} (${Math.round(100 * (r[n].nuevo - r[n].actual) / Math.max(1, r[n].actual))}%)`;
    console.log(`${pn}/${pg}: ${f('kb', ' KB')} · ${f('req', '')} · ${f('fcp', ' ms')} · ${f('lcp', ' ms')} · ${f('listo', ' ms')} · ${f('tbt', ' ms')}`);
  }
  fs.mkdirSync(path.resolve(__dirname, '..', '..', 'docs', 'medicion'), { recursive: true });
  fs.writeFileSync(path.resolve(__dirname, '..', '..', 'docs', 'medicion', 'ab-remoto.json'), JSON.stringify({ actual: A, nuevo: B, fecha: new Date().toISOString(), runs: RUNS, resultados: out }, null, 1));
  await b.close();
})().catch(e => { console.error('ERROR', e.message); process.exit(2); });
