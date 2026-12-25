// Genera dist-pruebas/ a partir de dist/ para el Worker de pruebas «lusitana-web-pruebas».
// Es idéntico a dist/ salvo tres cosas, para que la versión de pruebas nunca se indexe:
//   - cabecera X-Robots-Tag: noindex, nofollow en todas las rutas (_headers),
//   - robots.txt con Disallow: /,
//   - sin la línea Sitemap en robots.txt.
// Los archivos publicados (HTML, JS, imágenes) son byte a byte los de dist/.
import { cpSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = resolve(RAIZ, 'dist'), OUT = resolve(RAIZ, 'dist-pruebas');
if (!existsSync(resolve(DIST, 'index.html'))) { console.error('Falta dist/: ejecuta antes `npm run build`.'); process.exit(1); }

rmSync(OUT, { recursive: true, force: true });
cpSync(DIST, OUT, { recursive: true });

const cab = readFileSync(resolve(OUT, '_headers'), 'utf8');
if (!/^\/\*\n/.test(cab)) { console.error('_headers no empieza por la regla /*'); process.exit(1); }
writeFileSync(resolve(OUT, '_headers'), cab.replace(/^\/\*\n/, '/*\n  X-Robots-Tag: noindex, nofollow\n'));
writeFileSync(resolve(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
console.log('dist-pruebas/ listo (noindex por cabecera, robots Disallow).');
