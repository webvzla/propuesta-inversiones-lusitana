// Empaqueta la portada 3D (src/hero3d.js + src/cafetera.js + Three.js) en assets/hero3d.min.js.
// Así la web no depende de ningún CDN y descarga un solo archivo.
// Uso: npm install && npm run build   (el resultado se versiona; la web no necesita compilar para servirse)
import { build } from 'esbuild';
import { statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const out = 'assets/hero3d.min.js';
await build({
  entryPoints: ['src/hero3d.js'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2020',
  legalComments: 'none',
  outfile: out,
  logLevel: 'warning',
});
const raw = statSync(out).size, gz = gzipSync(readFileSync(out), { level: 9 }).length;
console.log(`${out}: ${(raw / 1024).toFixed(0)} KB, ${(gz / 1024).toFixed(0)} KB comprimido`);
