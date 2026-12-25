// Comprobaciones de dist/ antes de desplegar:  npm run build && npm run check
//  1. Todo lo que enlazan las páginas existe (scripts, estilos, imágenes, módulos importados, sitemap).
//  2. Ningún recurso externo salvo los permitidos (Supabase, WhatsApp y los espacios de nombres XML).
//  3. Cada script en línea tiene su hash en la CSP de dist/_headers, y la CSP no admite 'unsafe-inline' en scripts.
//  4. No hay claves privadas ni contraseñas en lo que se publica.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PERMITIDOS = [
  'asnzoseboxzazxsutrad.supabase.co',            // catálogo y panel (clave pública)
  'propuesta-inversiones-lusitana.franduartedesousa.workers.dev', // URL propia (canonical, og, sitemap)
  'wa.me', 'api.whatsapp.com',                   // enlaces de contacto
  'www.instagram.com',                           // enlace a la cuenta de la tienda (solo un <a>)
  'www.google.com',                              // enlace a Google Maps en los datos estructurados (hasMap)
  'www.w3.org', 'schema.org', 'www.sitemaps.org', // espacios de nombres XML / datos estructurados
];
let fallos = 0;
const mal = (m) => { fallos++; console.log('  ✗', m); };
const bien = (m) => console.log('  ✓', m);

const todos = (d, base = d) => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? todos(p, base) : [p.slice(base.length + 1)]; });
const archivos = todos(DIST);
const texto = (rel) => readFileSync(join(DIST, rel), 'utf8');
const paginas = archivos.filter(f => f.endsWith('.html'));

// 1. Referencias locales ------------------------------------------------------------------------
console.log('1. Referencias locales');
const existe = (desde, ref) => {
  const limpia = ref.split('#')[0].split('?')[0];
  if (!limpia) return true;
  const ruta = limpia.startsWith('/') ? limpia.slice(1) : posix.join(posix.dirname(desde), limpia);
  return existsSync(join(DIST, ruta)) || existsSync(join(DIST, ruta + '.html')) || ruta === '' || ruta.endsWith('/');
};
let nRef = 0;
for (const f of paginas) {
  const h = texto(f);
  for (const m of h.matchAll(/\b(?:src|href|poster|data-src)="([^"]+)"/g)) {
    const r = m[1]; if (/^(https?:|mailto:|tel:|data:|javascript:|#)/.test(r) || r.includes('${')) continue; nRef++;  // ${…}: plantillas que se rellenan en el navegador
    if (!existe(f, r)) mal(`${f} enlaza a ${r}, que no existe en dist/`);
  }
  for (const m of h.matchAll(/import\('(\.[^']+)'\)/g)) { nRef++; if (!existe(f, m[1])) mal(`${f} importa ${m[1]}, que no existe`); }
  for (const m of h.matchAll(/url\((?!['"]?(?:data:|https?:|#))['"]?([^)'"]+)['"]?\)/g)) { nRef++; if (!existe(f, m[1])) mal(`${f} usa url(${m[1]}) que no existe`); }
}
for (const f of archivos.filter(f => f.endsWith('.js'))) {
  const dir = posix.dirname(f);
  for (const m of texto(f).matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']+\.js)["']/g)) { nRef++; if (!existsSync(join(DIST, dir, m[1]))) mal(`${f} importa ${m[1]}, que no existe`); }
}
for (const f of archivos.filter(f => f.endsWith('.css'))) for (const m of texto(f).matchAll(/url\((?!['"]?(?:data:|https?:))['"]?([^)'"]+)['"]?\)/g)) { nRef++; if (!existsSync(join(DIST, posix.dirname(f), m[1].split('?')[0]))) mal(`${f}: url(${m[1]}) no existe`); }
const urls = [...texto('sitemap.xml').matchAll(/<loc>https?:\/\/[^/]+\/?([^<]*)<\/loc>/g)].map(m => m[1]);
for (const u of urls) { nRef++; if (u && !existe('x', '/' + u)) mal(`sitemap.xml lista /${u}, que no existe`); }
if (!fallos) bien(`${nRef} referencias comprobadas, todas existen`);

// 2. Hosts externos -----------------------------------------------------------------------------
console.log('2. Recursos externos');
const hosts = new Map();
// Los .json son datos (el catálogo de respaldo trae enlaces a fichas de proveedores): no se cargan solos, se listan aparte.
for (const f of archivos.filter(f => /\.(html|js|css|xml|webmanifest)$/.test(f) && !f.startsWith('assets/vendor/'))) {
  for (const m of texto(f).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) { const h = m[1].toLowerCase(); (hosts.get(h) ?? hosts.set(h, new Set()).get(h)).add(f); }
}
const antes = fallos;
for (const [h, fs] of hosts) if (!PERMITIDOS.some(p => h === p || h.endsWith('.' + p))) mal(`host no permitido ${h} en ${[...fs].slice(0, 3).join(', ')}`);
if (fallos === antes) bien(`solo hosts permitidos: ${[...hosts.keys()].sort().join(', ')}`);

// 3. CSP ----------------------------------------------------------------------------------------
console.log('3. Política de seguridad (CSP)');
const cab = texto('_headers');
const scriptSrc = (cab.match(/script-src([^;\n]*)/) || [])[1] || '';
const antes3 = fallos;
if (!scriptSrc) mal('no hay script-src en _headers');
if (/'unsafe-inline'|'unsafe-eval'/.test(scriptSrc)) mal(`script-src admite ${scriptSrc.match(/'unsafe-[a-z]+'/g)}`);
let nHash = 0;
for (const f of paginas) {
  for (const m of texto(f).matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/application\/ld\+json/.test(m[1])) continue;
    nHash++;
    const hash = "'sha256-" + createHash('sha256').update(m[2]).digest('base64') + "'";
    if (!scriptSrc.includes(hash)) mal(`${f}: un script en línea no está en la CSP (${hash.slice(0, 24)}…)`);
  }
}
if (fallos === antes3) bien(`${nHash} scripts en línea con hash válido; script-src sin 'unsafe-inline' ni 'unsafe-eval'`);

// 4. Secretos -----------------------------------------------------------------------------------
console.log('4. Secretos');
const antes4 = fallos;
const patrones = [
  [/sb_secret_[A-Za-z0-9_-]{20,}/, 'clave sb_secret_'],
  [/eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}/, 'JWT (posible service_role/anon)'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'clave privada'],
  [/service_role[\s"':=]+["'][A-Za-z0-9._-]{20,}/i, 'valor de service_role'],
  [/\b(?:password|contraseña|passwd|api[_-]?key|secret|token)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i, 'contraseña/token asignado'],
  [/\bsk-[A-Za-z0-9]{20,}/, 'clave tipo sk-'], [/\bghp_[A-Za-z0-9]{20,}/, 'token de GitHub'],
];
for (const f of archivos.filter(f => /\.(html|js|css|json|txt|xml|jsonc?)$/.test(f) || f === '_headers')) {
  const t = texto(f);
  for (const [re, nombre] of patrones) if (re.test(t)) mal(`${f}: ${nombre}`);
}
const pk = archivos.filter(f => /^(index\.html|assets\/js\/catalogo-.*\.js)$/.test(f)).flatMap(f => texto(f).match(/sb_publishable_[A-Za-z0-9_-]+/g) || []);
if (fallos === antes4) bien(`sin claves privadas (única clave: pública sb_publishable_…, ${new Set(pk).size ? 'presente' : 'no encontrada'})`);

console.log(fallos ? `\n${fallos} problema(s)` : `\nTodo en orden (${archivos.length} archivos en dist/)`);
process.exit(fallos ? 1 : 0);
