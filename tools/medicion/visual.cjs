// Capturas para comparar. Uso: node visual.cjs <sitio> <etiqueta>
const { chromium } = require('playwright'); const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path');
const SITE = process.argv[2], LABEL = process.argv[3], OUT = path.join(__dirname, 'shots', LABEL); fs.mkdirSync(OUT, { recursive: true });
const PERF = [['movil', { width: 390, height: 844 }, 2, true, 4, 4], ['movil-pequeno', { width: 360, height: 640 }, 2, true, 4, 4], ['escritorio', { width: 1440, height: 900 }, 1, false, 8, 8]];
(async () => {
  const srv = spawn('node', ['serve.cjs', SITE], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise(r => srv.stdout.on('data', d => { const m = /PORT=(\d+)/.exec(d); if (m) r(+m[1]); }));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const [vn, vp, dpr, mobile, cores, mem] of PERF) for (const [pg, url, api] of [['inicio', '/', '__cafetera'], ['molino', '/molino', '__molino']]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    await page.addInitScript(([c, m]) => { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => c }); Object.defineProperty(navigator, 'deviceMemory', { get: () => m }); }, [cores, mem]);
    await page.route('**/*', r => r.request().url().startsWith(`http://127.0.0.1:${port}`) ? r.continue() : r.abort());
    await page.goto(`http://127.0.0.1:${port}${url}`, { waitUntil: 'load' });
    await page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });
    await page.waitForFunction(() => document.getElementById('scene')?.classList.contains('ready'), null, { timeout: 120000 });
    for (const t of [0, .15, .3, .45, .6, .8, 1]) {
      await page.evaluate(([a, t]) => window[a].setT(t), [api, t]); await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, `${vn}-${pg}-t${Math.round(t * 100)}.png`) });
    }
    await ctx.close();
  }
  await b.close(); srv.kill();
})();
