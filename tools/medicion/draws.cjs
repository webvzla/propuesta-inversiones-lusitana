// Llamadas de dibujo y triángulos por fotograma (sombras incluidas). Uso: node draws.cjs <sitio> <etiqueta>
const { chromium } = require('playwright'); const { spawn } = require('child_process'); const fs = require('fs');
const SITE = process.argv[2], LABEL = process.argv[3];
(async () => {
  const srv = spawn('node', ['serve.cjs', SITE], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise(r => srv.stdout.on('data', d => { const m = /PORT=(\d+)/.exec(d); if (m) r(+m[1]); }));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const out = {};
  for (const [vn, vp, mobile] of [['iphone', { width: 390, height: 844 }, true], ['escritorio', { width: 1440, height: 900 }, false]]) for (const [pg, url, api] of [['inicio', '/', '__cafetera'], ['molino', '/molino', '__molino']]) {
    const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: mobile ? 3 : 1, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage(); await page.route('**/*', r => r.request().url().startsWith(`http://127.0.0.1:${port}`) ? r.continue() : r.abort());
    await page.addInitScript(() => {
      window.__d = { calls: 0, tris: 0 };
      for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
        const de = C.prototype.drawElements, da = C.prototype.drawArrays, dei = C.prototype.drawElementsInstanced, dai = C.prototype.drawArraysInstanced;
        C.prototype.drawElements = function (m, c, ...r) { window.__d.calls++; window.__d.tris += c / 3; return de.call(this, m, c, ...r); };
        C.prototype.drawArrays = function (m, f, c) { window.__d.calls++; window.__d.tris += c / 3; return da.call(this, m, f, c); };
        if (dei) C.prototype.drawElementsInstanced = function (m, c, ...r) { window.__d.calls++; window.__d.tris += c / 3; return dei.call(this, m, c, ...r); };
        if (dai) C.prototype.drawArraysInstanced = function (m, f, c, n) { window.__d.calls++; window.__d.tris += c / 3; return dai.call(this, m, f, c, n); };
      }
    });
    await page.goto(`http://127.0.0.1:${port}${url}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('scene')?.classList.contains('ready'), null, { timeout: 120000 });
    const info = await page.evaluate(() => ({ cores: navigator.hardwareConcurrency, mem: navigator.deviceMemory }));
    const row = {};
    for (const t of [0, .3, .6, 1]) {
      await page.evaluate(([a, t]) => window[a].setT(t), [api, t]); await page.waitForTimeout(500);
      // Se cuenta exactamente un fotograma: el que se dibuja tras setT, leído en el siguiente requestAnimationFrame
      row['t' + t] = await page.evaluate(([a, t]) => new Promise(res => {
        window.__d.calls = 0; window.__d.tris = 0; window[a].setT(t + 1e-4);
        requestAnimationFrame(() => res({ llamadas: window.__d.calls, triangulos: Math.round(window.__d.tris) }));
      }), [api, t]);
    }
    out[`${vn}/${pg}`] = { ...info, ...row }; console.log(`${vn}/${pg}`, JSON.stringify(out[`${vn}/${pg}`]));
    await ctx.close();
  }
  fs.mkdirSync('results', { recursive: true }); fs.writeFileSync(`results/draws-${LABEL}.json`, JSON.stringify(out, null, 1));
  await b.close(); srv.kill();
})();
