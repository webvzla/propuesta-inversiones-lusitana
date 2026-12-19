#!/usr/bin/env node
// Cambia la dirección de la web en un solo paso y deja la página lista para Google.
// Uso:  node tools/set-dominio.mjs https://www.ejemplo.com [--indexar]
//   Sin --indexar: solo cambia canonical, imágenes para compartir, datos estructurados, sitemap y robots.
//   Con  --indexar: además quita el "noindex" de index.html y molino.html (hazlo cuando el dominio ya cargue por HTTPS).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const raíz = join(dirname(fileURLToPath(import.meta.url)), '..');
const nuevo = (process.argv[2] || '').replace(/\/+$/, '');
const indexar = process.argv.includes('--indexar');
if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(nuevo)) { console.error('Indica la dirección con https://, sin barra final. Ej.: node tools/set-dominio.mjs https://www.ejemplo.com'); process.exit(1); }
// La dirección vigente es la del canonical de index.html: se cambia por la nueva en todos los archivos
const actual = (readFileSync(join(raíz, 'index.html'), 'utf8').match(/<link rel="canonical" href="(https:\/\/[^\/"]+)/) || [])[1];
if (!actual) { console.error('No encuentro el canonical en index.html.'); process.exit(1); }
let cambios = 0;
for (const f of ['index.html', 'molino.html', 'sitemap.xml', 'robots.txt']) {
  const ruta = join(raíz, f); let s = readFileSync(ruta, 'utf8'); const antes = s;
  s = s.split(actual).join(nuevo);
  if (indexar && f.endsWith('.html')) s = s.replace('<meta name="robots" content="noindex, nofollow">', '<meta name="robots" content="index, follow, max-image-preview:large">');
  if (s !== antes) { writeFileSync(ruta, s); cambios++; console.log('actualizado', f); }
}
console.log(cambios ? 'Listo.' : 'No hubo nada que cambiar.', indexar ? 'Indexación ACTIVADA.' : 'Indexación sin cambios (sigue noindex).');
