#!/usr/bin/env node
// Prepara la carpeta que se publica (solo lo que el navegador necesita) con los datos del servidor real.
//
//   node club/tools/build-site.mjs --url https://<proyecto>.supabase.co --key <clave publishable> [--out club-dist]
//                                  [--captcha-site-key <clave de SITIO de Cloudflare Turnstile>]
//
// - Pone storage: 'api' y demo: false en config.js (sin PIN, sin datos de prueba, sin atajos de la demo).
// - Rechaza claves secretas: en la web solo va la clave pública (publishable / anon).
// - No copia pruebas, documentación, migraciones, node_modules ni los carteles de prueba.

import { cpSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
const die = (m) => { console.error(`Error: ${m}`); process.exit(1); };

const url = String(args.url ?? '').replace(/\/+$/, '');
const key = String(args.key ?? '');
if (!/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)$/i.test(url) && !(process.env.CLUB_ALLOW_ANY_URL === '1' && /^https:\/\//.test(url))) {
  die('--url debe ser la dirección HTTPS del proyecto, p. ej. https://abcdefgh.supabase.co');
}
if (!key) die('Falta --key (la clave «publishable» del proyecto).');
if (/^sb_secret_/.test(key)) die('Esa es una clave SECRETA. En la web solo va la clave publishable.');
if (key.split('.').length === 3) {
  try {
    const role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role;
    if (role !== 'anon') die(`Esa clave tiene el rol «${role}». En la web solo va la clave pública (rol anon).`);
  } catch { die('La clave no se puede leer.'); }
} else if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
  die('La clave debe empezar por sb_publishable_ (o ser la clave anon antigua).');
}

const captcha = String(args['captcha-site-key'] ?? '');
if (captcha && !/^[0-3]x[A-Za-z0-9_-]{20,}$/.test(captcha)) die('--captcha-site-key no parece una clave de SITIO de Turnstile (empieza por 0x…). La clave secreta no va en la web: se pone solo en Supabase.');

const out = join(process.cwd(), args.out ?? 'club-dist');
if (existsSync(out)) rmSync(out, { recursive: true });
mkdirSync(out, { recursive: true });
for (const item of ['index.html', 'club.css', 'manifest.webmanifest', 'assets', 'js', 'vendor']) cpSync(join(root, item), join(out, item), { recursive: true });

let cfg = readFileSync(join(out, 'js/config.js'), 'utf8');
const swap = (from, to) => { if (!cfg.includes(from)) die(`config.js ya no contiene «${from}»: revisa tools/build-site.mjs.`); cfg = cfg.replace(from, to); };
swap('demo: true,', 'demo: false,');
swap("storage: 'local',", "storage: 'api',");
swap("supabase: { url: '', key: '' },", `supabase: { url: ${JSON.stringify(url)}, key: ${JSON.stringify(key)} },`);
if (captcha) swap("captcha: { siteKey: '' },", `captcha: { siteKey: ${JSON.stringify(captcha)} },`);
writeFileSync(join(out, 'js/config.js'), cfg);

// Cabeceras para Cloudflare Pages (también las entiende Netlify). Solo se permite hablar con este servidor y las tipografías.
// La cámara queda permitida únicamente para esta página (lector de QR del panel).
const host = new URL(url).host;
const ts = 'https://challenges.cloudflare.com';
const csp = [
  "default-src 'self'", captcha ? `script-src 'self' ${ts}` : "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com',
  "img-src 'self' data: blob:", "media-src 'self' blob:",
  `connect-src 'self' ${url} wss://${host}${captcha ? ` ${ts}` : ''}`,
  ...(captcha ? [`frame-src ${ts}`] : []),
  "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
].join('; ');
writeFileSync(join(out, '_headers'), `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: camera=(self), microphone=(), geolocation=()
/
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/js/*
  Cache-Control: no-cache
/club.css
  Cache-Control: no-cache
`);
{ // aviso de privacidad: avisa (no frena) si aún tiene campos entre corchetes
  const { pendingFields, PRIVACY } = await import(new URL('../js/privacidad.js', import.meta.url).href).catch(() => ({}));
  const pend = pendingFields ? pendingFields(PRIVACY) : [];
  if (pend.length) console.warn(`AVISO: el aviso de privacidad (js/privacidad.js) tiene ${pend.length} campo(s) sin completar: ${pend.join(', ')}.\nCompleta y revisa el texto antes de abrir el Club al público.`);
}
console.log(`Listo: ${out}\nPublica esa carpeta en la dirección estable de Lusitana (HTTPS).`);
