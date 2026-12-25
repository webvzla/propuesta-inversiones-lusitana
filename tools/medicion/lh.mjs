// Lighthouse sobre las 3 páginas. Uso: node lh.mjs <sitio> <etiqueta>
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
import { spawn } from 'child_process';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(process.argv[2]), LABEL = process.argv[3];
const srv = spawn('node', [path.join(__dirname, 'serve.cjs'), SITE], { stdio: ['ignore', 'pipe', 'inherit'] });
const port = await new Promise(r => srv.stdout.on('data', d => { const m = /PORT=(\d+)/.exec(d); if (m) r(+m[1]); }));
const chrome = await chromeLauncher.launch({ chromePath: '/opt/pw-browsers/chromium', chromeFlags: ['--headless=new', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const out = {};
const runs = [['movil/inicio', '/', 'mobile'], ['movil/molino', '/molino', 'mobile'], ['movil/admin', '/admin', 'mobile'], ['escritorio/inicio', '/', 'desktop'], ['escritorio/molino', '/molino', 'desktop']];
for (const [name, url, form] of runs) {
  const flags = { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] };
  const config = form === 'desktop' ? { extends: 'lighthouse:default', settings: { formFactor: 'desktop', screenEmulation: { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false }, throttling: { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1 } } } : undefined;
  const r = await lighthouse(`http://127.0.0.1:${port}${url}`, flags, config);
  const L = r.lhr, A = L.audits, c = L.categories;
  const fails = Object.values(A).filter(a => a.score !== null && a.score < 0.9 && a.scoreDisplayMode !== 'informative' && a.scoreDisplayMode !== 'notApplicable' && a.scoreDisplayMode !== 'manual').map(a => `${a.id} (${a.score})`);
  out[name] = { puntuacion: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v.score * 100)])), fcp: Math.round(A['first-contentful-paint'].numericValue), lcp: Math.round(A['largest-contentful-paint'].numericValue), tbt: Math.round(A['total-blocking-time'].numericValue), cls: +A['cumulative-layout-shift'].numericValue.toFixed(3), si: Math.round(A['speed-index'].numericValue), tti: Math.round(A['interactive'].numericValue), kb: Math.round((A['total-byte-weight'].numericValue || 0) / 1024), fallos: fails };
  console.log(name, JSON.stringify(out[name].puntuacion), 'LCP', out[name].lcp, 'TBT', out[name].tbt, 'KB', out[name].kb);
}
fs.writeFileSync(path.join(__dirname, 'results', `lh-${LABEL}.json`), JSON.stringify(out, null, 1));
await chrome.kill(); srv.kill();
