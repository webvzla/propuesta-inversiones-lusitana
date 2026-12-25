// Solapamiento de etiquetas. Uso: node labels.cjs <sitio>
const { chromium } = require('playwright'); const { spawn } = require('child_process'); const path = require('path');
const VIEWS = [[360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [768, 1024], [1024, 768], [1366, 768], [1440, 900], [1920, 1080]];
const TS = [0.30, 0.36, 0.42, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
(async () => {
  const srv = spawn('node', ['serve.cjs', process.argv[2]], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise(r => srv.stdout.on('data', d => { const m = /PORT=(\d+)/.exec(d); if (m) r(+m[1]); }));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const total = { inicio: { casos: 0, conSolape: 0, fuera: 0, ejemplos: [] }, molino: { casos: 0, conSolape: 0, fuera: 0, ejemplos: [] } };
  for (const [w, h] of VIEWS) for (const [pg, url, api] of [['inicio', '/', '__cafetera'], ['molino', '/molino', '__molino']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 800, hasTouch: w < 800 });
    const page = await ctx.newPage(); await page.route('**/*', r => r.request().url().startsWith(`http://127.0.0.1:${port}`) ? r.continue() : r.abort());
    await page.goto(`http://127.0.0.1:${port}${url}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('scene')?.classList.contains('ready'), null, { timeout: 120000 });
    for (const t of TS) {
      await page.evaluate(([a, t]) => { window[a].setT(t); }, [api, t]); await page.waitForTimeout(350);
      const r = await page.evaluate(() => {
        const els = [...document.querySelectorAll('.hs')].filter(e => { const s = getComputedStyle(e); return +s.opacity > .4 && s.visibility !== 'hidden' && s.display !== 'none'; });
        const boxes = els.map(e => { const q = e.getBoundingClientRect(); return { n: (e.textContent || '').trim().slice(0, 18), l: q.left, t: q.top, r: q.right, b: q.bottom }; });
        let sol = 0; const ej = [];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const a = boxes[i], c = boxes[j]; if (a.l < c.r - 2 && c.l < a.r - 2 && a.t < c.b - 2 && c.t < a.b - 2) { sol++; ej.push(a.n + '×' + c.n); } }
        const fuera = boxes.filter(q => q.l < -2 || q.r > innerWidth + 2 || q.t < -2 || q.b > innerHeight + 2).length;
        return { n: boxes.length, sol, fuera, ej };
      });
      if (r.n < 2) continue;
      const T = total[pg]; T.casos++; if (r.sol) { T.conSolape++; if (T.ejemplos.length < 6) T.ejemplos.push(`${w}x${h} t=${t}: ${r.ej.slice(0, 3).join(', ')}`); } if (r.fuera) T.fuera++;
    }
    await ctx.close();
  }
  console.log(JSON.stringify(total, null, 1)); await b.close(); srv.kill();
})();
