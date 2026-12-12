#!/usr/bin/env node
// Genera el QR fijo del mostrador y el cartel «Escanea y únete al Club de Talleres Lusitana».
//
//   node tools/make-qr.mjs --url https://club.ejemplo.com/ [--out qr/definitivo] [--prueba]
//
// Escribe en la carpeta --out:
//   qr-club.svg      el QR solo, vectorial (para imprentas o rotulistas)
//   cartel.html      el cartel (se puede abrir en Chrome e imprimir a PDF)
//   cartel-A4.pdf, cartel-A5.pdf, cartel.png   si hay Playwright instalado
//
// --prueba pone la marca «PRUEBA · NO IMPRIMIR». Sin --prueba se genera el definitivo:
// úsalo solo cuando la URL sea la estable (el QR impreso no se puede cambiar).

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes(`--${name}`);

const url = opt('url');
if (!url) { console.error('Falta --url. Ejemplo: node tools/make-qr.mjs --url https://club.ejemplo.com/'); process.exit(1); }
let parsed;
try { parsed = new URL(url); } catch { console.error(`La URL no es válida: ${url}`); process.exit(1); }
if (parsed.protocol !== 'https:') { console.error('La URL debe empezar por https:// (la cámara del panel y los teléfonos lo exigen).'); process.exit(1); }
const prueba = flag('prueba');
if (!prueba && /claude\.ai|localhost|127\.0\.0\.1|github\.io\/.*\/pull/i.test(url)) {
  console.error('Esa URL parece provisional. Para un QR de prueba usa --prueba; el definitivo necesita la dirección estable.');
  process.exit(1);
}
const out = resolve(opt('out', join(root, 'qr', prueba ? 'prueba' : 'definitivo')));
mkdirSync(out, { recursive: true });

// --- QR (librería incluida en vendor/, MIT). Nivel Q: aguanta rozaduras de impresión.
const qrcode = vm.runInNewContext(`${readFileSync(join(root, 'vendor/qrcode.js'), 'utf8')};qrcode`);
const qr = qrcode(0, 'Q');
qr.addData(url);
qr.make();
const svg = qr.createSvgTag({ cellSize: 8, margin: 32, scalable: true, alt: 'Código QR del Club de Talleres Lusitana' });
writeFileSync(join(out, 'qr-club.svg'), svg);

// --- Cartel
const seal = `data:image/webp;base64,${readFileSync(join(root, 'assets/sello.webp')).toString('base64')}`;
const shown = (parsed.host + parsed.pathname + parsed.search).replace(/\/$/, '');
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>Cartel · Club de Talleres Lusitana${prueba ? ' (PRUEBA)' : ''}</title>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..800&family=DM+Sans:opsz,wght@9..40,400;9..40,700&family=IBM+Plex+Mono:wght@500&display=swap" rel="stylesheet">
<style>
@page{size:210mm 297mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:210mm;height:297mm;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{position:relative;overflow:hidden;font-family:'DM Sans',sans-serif;color:#121316;display:flex;flex-direction:column}
.top{background:#121316;color:#eef0f2;height:58mm;display:flex;align-items:center;gap:8mm;padding:0 16mm;border-bottom:2.2mm solid #f4b928}
.top img{width:30mm;height:30mm;border-radius:50%;background:#fff;box-shadow:0 0 0 1mm rgba(244,185,40,.7)}
.top b{display:block;font:800 9mm/1 'Bricolage Grotesque';letter-spacing:-.01em}
.top span{display:block;margin-top:2.4mm;font-size:4.4mm;color:#b6bcc3}
main{flex:1;display:flex;flex-direction:column;align-items:center;padding:13mm 16mm 0;text-align:center}
h1{font:800 15.5mm/1.03 'Bricolage Grotesque';letter-spacing:-.02em;max-width:170mm;text-wrap:balance}
.plate{margin-top:10mm;padding:5mm;border-radius:6mm;position:relative;
  background:linear-gradient(112deg,rgba(255,255,255,.6),rgba(255,255,255,0) 32%,rgba(255,255,255,.3) 58%,rgba(255,255,255,0) 78%),linear-gradient(180deg,#dde2e6,#a9b1b8);
  box-shadow:inset 0 .4mm 0 rgba(255,255,255,.9),0 0 0 .35mm #3b4046}
.plate .r{position:absolute;width:3.2mm;height:3.2mm;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#9aa2a9 55%,#59616a)}
.plate .r:nth-child(1){left:2.2mm;top:2.2mm}.plate .r:nth-child(2){right:2.2mm;top:2.2mm}.plate .r:nth-child(3){left:2.2mm;bottom:2.2mm}.plate .r:nth-child(4){right:2.2mm;bottom:2.2mm}
.plate svg{display:block;width:104mm;height:104mm;border-radius:2mm}
.sub{margin-top:9mm;font:700 7mm/1.2 'DM Sans'}
.alt{margin-top:4mm;font-size:4.2mm;color:#4b5258}
.alt code{font:500 4.6mm 'IBM Plex Mono',monospace;color:#121316;word-break:break-all}
.foot{margin-top:auto}
.flag{height:4mm;background:linear-gradient(90deg,#0a7a3e 0 33%,#c8162e 33% 66%,#f4b928 66%)}
.contact{padding:5mm 16mm 6mm;font-size:4.2mm;color:#2c3036;display:flex;justify-content:space-between;gap:8mm;background:#f2f3f4}
${prueba ? `.wm{position:absolute;left:0;right:0;top:0;height:13mm;display:grid;place-items:center;background:#c8162e;color:#fff;font:800 6.5mm/1 'Bricolage Grotesque';letter-spacing:.04em}` : ''}
</style></head><body>
<div class="top"><img src="${seal}" alt=""><div><b>Inversiones Lusitana</b><span>Repuestos para máquinas de espresso · Caracas</span></div></div>
<main>
  <h1>Escanea y únete al Club de Talleres Lusitana</h1>
  <div class="plate"><i class="r"></i><i class="r"></i><i class="r"></i><i class="r"></i>${svg}</div>
  <p class="sub">Tu tarjeta digital, sin descargar nada.</p>
  <p class="alt">¿No puedes escanear? Entra a <code>${esc(shown)}</code></p>
</main>
<div class="foot"><div class="flag"></div>
<div class="contact"><span>C.C. Multiplaza El Paraíso, Nivel Caracas, local C-28<br>Lunes a sábado, 10:00 am a 7:00 pm</span><span style="text-align:right">WhatsApp<br><b>0424-289-13-38</b></span></div></div>
${prueba ? '<div class="wm">PRUEBA · NO IMPRIMIR</div>' : ''}
</body></html>
`;
writeFileSync(join(out, 'cartel.html'), html);
console.log(`QR (${qr.getModuleCount()}×${qr.getModuleCount()} módulos, nivel Q) → ${url}`);
console.log(`Escrito en ${out}: qr-club.svg, cartel.html`);

// --- PDF y PNG si hay Playwright (opcional)
let playwright;
for (const name of ['playwright', 'playwright-core']) {
  try { playwright = require(name); break; } catch { /* siguiente */ }
}
if (!playwright) {
  console.log('Sin Playwright: abre cartel.html en Chrome y usa Imprimir → Guardar como PDF (A4 o A5, sin márgenes, con gráficos de fondo).');
} else {
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
    await page.goto(`file://${join(out, 'cartel.html')}`);
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({ path: join(out, 'cartel-A4.pdf'), width: '210mm', height: '297mm', printBackground: true });
    await page.pdf({ path: join(out, 'cartel-A5.pdf'), width: '148mm', height: '209.5mm', scale: 0.7048, printBackground: true });
    await page.screenshot({ path: join(out, 'cartel.png') });
    console.log('Escrito también: cartel-A4.pdf, cartel-A5.pdf, cartel.png');
  } finally { await browser.close(); }
}
