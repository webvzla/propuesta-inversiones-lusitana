// Comprobación de un sitio YA desplegado: cabeceras, caché, compresión, revalidación y tiempos.
// Uso: NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=<ca> node remoto.cjs <https://host> [etiqueta] [--pruebas]
//   --pruebas: además exige noindex por cabecera en todas las rutas.
// Solo hace peticiones GET/HEAD de lectura. Escribe docs/medicion/remoto-<etiqueta>.json
const fs = require('fs'), path = require('path');
const BASE = (process.argv[2] || '').replace(/\/$/, ''), LABEL = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : 'sitio';
const PRUEBAS = process.argv.includes('--pruebas');
if (!/^https:\/\//.test(BASE)) { console.error('Uso: node remoto.cjs https://host [etiqueta] [--pruebas]'); process.exit(1); }
const RUNS = 5, med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const ok = (c) => c ? '✓' : '✗';
const fallos = [];
const comprobar = (n, c, d = '') => { console.log('  ' + ok(c), n, c ? '' : '— ' + d); if (!c) fallos.push(n + (d ? ' — ' + d : '')); };

async function pedir(ruta, { enc = 'br, gzip', inm, metodo = 'GET' } = {}) {
  const t0 = performance.now();
  const r = await fetch(BASE + ruta, { method: metodo, redirect: 'manual', headers: { 'accept-encoding': enc, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', ...(inm ? { 'if-none-match': inm } : {}) } });
  const ttfb = performance.now() - t0; const buf = metodo === 'HEAD' ? Buffer.alloc(0) : Buffer.from(await r.arrayBuffer()); const total = performance.now() - t0;
  const h = Object.fromEntries(r.headers.entries());
  return { status: r.status, h, ttfb, total, bytes: buf.length, texto: /text|json|javascript|xml/.test(h['content-type'] || '') ? buf.toString('utf8', 0, 200000) : '' };
}

(async () => {
  console.log(`Sitio: ${BASE}\n`);
  const res = { sitio: BASE, fecha: new Date().toISOString(), paginas: {}, activos: {} };
  const CSP_ESPERADA = ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", 'https://asnzoseboxzazxsutrad.supabase.co'];
  const PAGINAS = ['/', '/molino', '/admin', '/folleto'];
  console.log('1. Páginas: estado, cabeceras de seguridad, compresión');
  for (const p of PAGINAS) {
    const r = await pedir(p); const h = r.h; res.paginas[p] = { status: r.status, h };
    console.log(` ${p}  [${r.status}]`);
    comprobar('responde 200', r.status === 200, r.status);
    comprobar('Content-Security-Policy completa', CSP_ESPERADA.every(x => (h['content-security-policy'] || '').includes(x)), (h['content-security-policy'] || 'falta').slice(0, 80));
    comprobar("CSP sin 'unsafe-inline' en script-src", !/script-src[^;]*'unsafe-inline'/.test(h['content-security-policy'] || ''), 'script-src permite unsafe-inline (¿versión antigua?)');
    comprobar('Strict-Transport-Security', /max-age=\d{7,}/.test(h['strict-transport-security'] || ''), h['strict-transport-security']);
    comprobar('X-Content-Type-Options: nosniff', h['x-content-type-options'] === 'nosniff', h['x-content-type-options']);
    comprobar('X-Frame-Options: DENY', h['x-frame-options'] === 'DENY', h['x-frame-options']);
    comprobar('Referrer-Policy', !!h['referrer-policy'], '');
    comprobar('Permissions-Policy', !!h['permissions-policy'], '');
    comprobar('Cross-Origin-Opener-Policy', h['cross-origin-opener-policy'] === 'same-origin', h['cross-origin-opener-policy']);
    comprobar('compresión Brotli/gzip', /^(br|gzip|zstd)$/.test(h['content-encoding'] || ''), h['content-encoding'] || 'sin compresión');
    if (p === '/admin') comprobar('admin: no-store y noindex', /no-store/.test(h['cache-control'] || '') && /noindex/.test(h['x-robots-tag'] || ''), `${h['cache-control']} | ${h['x-robots-tag']}`);
    if (PRUEBAS) comprobar('noindex por cabecera (X-Robots-Tag)', /noindex/.test(h['x-robots-tag'] || ''), h['x-robots-tag'] || 'falta');
    if (p === '/' || p === '/molino') comprobar('meta robots noindex en el HTML', /<meta[^>]+robots[^>]+noindex/i.test(r.texto), 'falta');
    res.paginas[p].cache = h['cache-control']; res.paginas[p].etag = h.etag;
  }

  console.log('\n2. Activos: caché y compresión');
  const home = await pedir('/'); const html = home.texto;
  const rutas = new Set(); for (const m of html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)) rutas.add('/' + m[1]);
  for (const m of html.matchAll(/import\('\.\/(assets\/js\/[^']+)'\)/g)) rutas.add('/' + m[1]);
  const mol = await pedir('/molino'); for (const m of mol.texto.matchAll(/import\('\.\/(assets\/js\/[^']+)'\)/g)) rutas.add('/' + m[1]);
  const js = [...rutas].find(r => /assets\/js\/inicio/.test(r)); if (js) { const e = await pedir(js); for (const m of e.texto.matchAll(/["'`]\.\/(c-[A-Za-z0-9_-]+\.js)["'`]/g)) rutas.add('/assets/js/' + m[1]); }
  const PIEZA = '/assets/piezas/bomba-foto.webp';
  rutas.add(PIEZA); rutas.add('/assets/catalogo-respaldo.json');
  const reglas = [[/^\/assets\/(js|fonts|vendor)\//, /max-age=31536000.*immutable/, 'inmutable 1 año'], [/^\/assets\/piezas\//, /max-age=604800/, '7 días'], [/\.(webp|png|jpg)$/, /max-age=604800/, '7 días']];
  for (const ruta of [...rutas].sort()) {
    const r = await pedir(ruta); const h = r.h; const regla = reglas.find(x => x[0].test(ruta));
    res.activos[ruta] = { status: r.status, tipo: h['content-type'], cache: h['cache-control'], enc: h['content-encoding'] || null, bytes: r.bytes };
    const comp = /javascript|json|xml|html|text|svg/.test(h['content-type'] || '') && r.bytes > 1024;
    let bien = r.status === 200 && (!regla || regla[1].test(h['cache-control'] || '')) && (!comp || /^(br|gzip|zstd)$/.test(h['content-encoding'] || ''));
    comprobar(`${ruta}  [${r.status}] ${h['content-type']?.split(';')[0]} · ${h['cache-control'] || 'sin cache-control'} · ${h['content-encoding'] || 'sin compresión'} · ${(r.bytes / 1024).toFixed(1)} KB`, bien, regla ? 'esperado: ' + regla[2] + (comp ? ' + compresión' : '') : '');
  }

  console.log('\n3. Revalidación (ETag → 304) y HTTP/redirecciones');
  { const a = await pedir('/assets/js/' + ([...rutas].find(r => /inicio/.test(r)) || '').split('/').pop()); const b = a.h.etag ? await pedir('/assets/js/' + ([...rutas].find(r => /inicio/.test(r)) || '').split('/').pop(), { inm: a.h.etag }) : null;
    comprobar('ETag presente y la petición condicional devuelve 304', !!b && b.status === 304, b ? b.status : 'sin ETag'); }
  { const r = await pedir('/molino.html'); comprobar('URL limpia: /molino.html redirige a /molino', [301, 302, 307, 308].includes(r.status) && /\/molino$/.test(r.h.location || ''), `${r.status} ${r.h.location || ''}`); }
  { const r = await pedir('/no-existe-' + Date.now()); comprobar('ruta inexistente → 404 (no devuelve la portada como 200)', r.status === 404, r.status); }
  { const r = await pedir('/', { metodo: 'HEAD' }); comprobar('HEAD funciona', r.status === 200, r.status); }

  console.log(`\n4. Tiempos (${RUNS} peticiones por URL, desde este equipo; mediana en ms)`);
  const T = {};
  for (const ruta of ['/', '/molino', '/assets/js/' + ([...rutas].find(r => /\/c-/.test(r)) || '').split('/').pop(), PIEZA]) {
    const tt = [], tot = []; let kb = 0; for (let i = 0; i < RUNS; i++) { const r = await pedir(ruta); tt.push(r.ttfb); tot.push(r.total); kb = r.bytes; }
    T[ruta] = { ttfb: Math.round(med(tt)), total: Math.round(med(tot)), kb_descargados_descomprimidos: +(kb / 1024).toFixed(1) };
    console.log(`  ${ruta.padEnd(36)} TTFB ${String(Math.round(med(tt))).padStart(4)} ms   total ${String(Math.round(med(tot))).padStart(4)} ms   ${(kb / 1024).toFixed(1)} KB (sin comprimir en el cuerpo leído)`);
  }
  res.tiempos = T; res.fallos = fallos;
  const d = path.resolve(__dirname, '..', '..', 'docs', 'medicion'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `remoto-${LABEL}.json`), JSON.stringify(res, null, 1));
  console.log(fallos.length ? `\n${fallos.length} comprobación(es) fallida(s):\n - ` + fallos.join('\n - ') : '\nTodas las comprobaciones correctas');
})().catch(e => { console.error('ERROR', e.message); process.exit(2); });
