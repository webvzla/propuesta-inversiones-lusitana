// Compila la web: src/ + public/  ->  dist/  (la carpeta que se despliega en Cloudflare).
//
//   npm install && npm run build
//
// Qué hace:
//  1. Copia public/ (fotos, tipografías, supabase.js, robots, _headers...) a dist/.
//  2. Empaqueta y minifica el 3D (Three.js solo con lo que se usa) en assets/js/*.js con hash en el nombre.
//     Con el hash en el nombre se pueden cachear un año sin riesgo de servir una versión vieja.
//  3. Minifica el script del catálogo y el CSS en línea de cada página.
//  4. Escribe las precargas del 3D y los nombres con hash en el HTML.
//  5. Calcula el hash (SHA-256) de cada script en línea y lo pone en la Content-Security-Policy de _headers,
//     para poder prohibir scripts en línea que no sean los nuestros (sin 'unsafe-inline' en script-src).
import { build, transform } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const p = (...a) => path.join(ROOT, ...a);
const DIST = p('dist');
const sha = (buf, enc = 'hex', len) => { const h = crypto.createHash('sha256').update(buf).digest(enc); return len ? h.slice(0, len) : h; };
const read = f => fs.readFileSync(f, 'utf8');

// 1) dist/ limpio + archivos estáticos
fs.rmSync(DIST, { recursive: true, force: true });
fs.cpSync(p('public'), DIST, { recursive: true });
fs.mkdirSync(p('dist/assets/js'), { recursive: true });

// 2) 3D: dos entradas (portada y molino) que comparten un trozo común con Three.js y los modelos
const r = await build({
  entryPoints: { inicio: p('src/js/inicio.js'), molino: p('src/js/molino.js') },
  bundle: true, splitting: true, format: 'esm', minify: true, legalComments: 'none',
  target: ['es2020', 'safari14', 'chrome90', 'firefox90'],
  outdir: p('dist/assets/js'), entryNames: '[name]-[hash]', chunkNames: 'c-[hash]',
  metafile: true, logLevel: 'warning',
});
const rel = f => path.relative(DIST, p(f)).split(path.sep).join('/');
const entries = {};
for (const [out, meta] of Object.entries(r.metafile.outputs)) {
  if (!meta.entryPoint) continue;
  const name = path.basename(meta.entryPoint, '.js');
  const chunks = meta.imports.filter(i => i.kind === 'import-statement').map(i => rel(i.path));
  entries[name] = { file: rel(out), preload: [rel(out), ...chunks] };
}

// 3) script clásico del catálogo (sin módulos: conserva sus nombres globales, que usa el 3D)
const cat = await transform(read(p('src/js/catalogo.js')), { minify: true, target: 'es2018', legalComments: 'none' });
const catName = `assets/js/catalogo-${sha(cat.code, 'hex', 8)}.js`;
fs.writeFileSync(p('dist', catName), cat.code);

// 4) HTML
const css = async s => (await transform(s, { loader: 'css', minify: true })).code.trim();
const inlineScripts = [];
for (const f of ['index.html', 'molino.html', 'admin.html', 'folleto.html']) {
  let html = read(p('src', f));
  // hojas de estilo en línea, minificadas
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)];
  for (const m of styles) html = html.replace(m[0], `<style>${await css(m[1])}</style>`);
  html = html.replace(/assets\/js\/catalogo\.js/g, catName);
  // cargador del 3D (solo si el aparato tiene WebGL) y precargas
  for (const page of ['inicio', 'molino']) {
    const e = entries[page];
    const msg = page === 'inicio' ? 'No se pudo cargar el 3D; se muestra la foto.' : 'No se pudo cargar el 3D; se muestra la versión sin animación.';
    const loader = `<script type="module">if(!document.documentElement.classList.contains('sin-webgl'))import('./${e.file}').catch(function(e){console.warn('${msg}',e);document.documentElement.classList.add('sin-webgl')})</script>`;
    html = html.replace(`<!--build:loader-${page}-->`, loader);
    if (f === `${page === 'inicio' ? 'index' : page}.html`) html = html.replace('/*build:preload*/[]', JSON.stringify(e.preload));
  }
  if (html.includes('<!--build:') || html.includes('/*build:')) throw new Error(`${f}: quedó un marcador sin sustituir`);
  fs.writeFileSync(p('dist', f), html);
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/type="application\/ld\+json"/.test(m[1])) continue;   // datos, no se ejecutan
    inlineScripts.push(`'sha256-${sha(m[2], 'base64')}'`);
  }
}

// 5) _headers: scripts en línea solo los nuestros (por hash) y caché larga para los archivos con hash
let headers = read(p('dist/_headers'));
const unique = [...new Set(inlineScripts)];
headers = headers.replace(/script-src [^;]*;/, `script-src 'self' ${unique.join(' ')};`);
if (!/\/assets\/js\/\*/.test(headers)) headers = headers.replace('/assets/vendor/*', '/assets/js/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/assets/vendor/*');
fs.writeFileSync(p('dist/_headers'), headers);

const size = f => fs.statSync(p('dist', f)).size;
console.log('Compilado en dist/');
for (const [n, e] of Object.entries(entries)) console.log(`  ${n}: ${e.preload.map(f => `${f} (${(size(f) / 1024).toFixed(0)} KB)`).join(' + ')}`);
console.log(`  catálogo: ${catName} (${(size(catName) / 1024).toFixed(0)} KB)`);
console.log(`  scripts en línea con hash en la CSP: ${unique.length}`);
