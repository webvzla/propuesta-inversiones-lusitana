// A/B alternado: mismas condiciones para las dos versiones. Uso: node ab.cjs <runs>
const { chromium } = require('playwright'); const { spawn } = require('child_process');
const RUNS = +process.argv[2] || 8, SITES = { antes: 'base-site', despues: '/home/user/lusitana-opt/dist' };
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
(async () => {
  const ports = {}, srvs = [];
  for (const [k, v] of Object.entries(SITES)) { const s = spawn('node', ['serve.cjs', v], { stdio: ['ignore', 'pipe', 'inherit'] }); srvs.push(s); ports[k] = await new Promise(r => s.stdout.on('data', d => { const m = /PORT=(\d+)/.exec(d); if (m) r(+m[1]); })); }
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const out = {};
  for (const [pn, vp, dpr, cpu, mob] of [['escritorio', { width: 1440, height: 900 }, 1, 1, false], ['iphone x4', { width: 390, height: 844 }, 3, 4, true]]) for (const [pg, url] of [['inicio', '/'], ['molino', '/molino']]) {
    const t = { antes: [], despues: [] };
    for (let i = 0; i < RUNS; i++) for (const k of ['antes', 'despues']) {
      const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: dpr, isMobile: mob, hasTouch: mob }); const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page); await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }); if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      await page.route('**/*', r => r.request().url().startsWith(`http://127.0.0.1:${ports[k]}`) ? r.continue() : r.abort());
      await page.goto(`http://127.0.0.1:${ports[k]}${url}`, { waitUntil: 'commit' });
      await page.waitForFunction(() => document.getElementById('scene')?.classList.contains('ready'), null, { timeout: 120000, polling: 50 });
      t[k].push(await page.evaluate(() => Math.round(performance.now())));
      await ctx.close();
    }
    out[`${pn}/${pg}`] = t; const f = a => `mediana ${med(a)} ms  [min ${Math.min(...a)} – máx ${Math.max(...a)}]`;
    console.log(`${pn}/${pg}\n   antes:   ${f(t.antes)}\n   después: ${f(t.despues)}  (${Math.round(100 * (med(t.despues) - med(t.antes)) / med(t.antes))} %)`);
  }
  require('fs').writeFileSync('results/ab.json', JSON.stringify(out)); await b.close(); srvs.forEach(s => s.kill());
})();
