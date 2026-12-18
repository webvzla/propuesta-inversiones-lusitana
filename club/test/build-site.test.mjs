import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const tool = join(dirname(fileURLToPath(import.meta.url)), '../tools/build-site.mjs');
const run = (args) => { const cwd = mkdtempSync(join(tmpdir(), 'lus-site-')); return { cwd, ...spawnSync('node', [tool, ...args], { cwd, encoding: 'utf8' }) }; };

test('genera la carpeta pública en modo servidor y sin archivos de desarrollo', () => {
  const r = run(['--url', 'https://abcdefgh.supabase.co/', '--key', 'sb_publishable_abc123_XYZ']);
  assert.equal(r.status, 0, r.stderr);
  const cfg = readFileSync(join(r.cwd, 'club-dist/js/config.js'), 'utf8');
  assert.match(cfg, /demo: false,/); assert.match(cfg, /storage: 'api',/);
  assert.match(cfg, /supabase: \{ url: "https:\/\/abcdefgh\.supabase\.co", key: "sb_publishable_abc123_XYZ" \}/);
  for (const f of ['index.html', 'js/store-api.js', 'vendor/supabase.js', 'assets']) assert.ok(existsSync(join(r.cwd, 'club-dist', f)), f);
  const headers = readFileSync(join(r.cwd, 'club-dist/_headers'), 'utf8');
  assert.match(headers, /connect-src 'self' https:\/\/abcdefgh\.supabase\.co wss:\/\/abcdefgh\.supabase\.co/);
  assert.match(headers, /Permissions-Policy: camera=\(self\)/);
  assert.doesNotMatch(headers, /unsafe-eval|script-src[^;]*unsafe-inline/);
  for (const f of ['test', 'supabase', 'docs', 'qr', 'node_modules', 'tools']) assert.equal(existsSync(join(r.cwd, 'club-dist', f)), false, `no debe incluir ${f}`);
});

test('rechaza claves secretas, claves service_role y direcciones que no son HTTPS de Supabase', () => {
  assert.notEqual(run(['--url', 'https://abcdefgh.supabase.co', '--key', 'sb_secret_abc']).status, 0);
  const svc = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
  const r = run(['--url', 'https://abcdefgh.supabase.co', '--key', svc]);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /service_role/);
  assert.notEqual(run(['--url', 'http://abcdefgh.supabase.co', '--key', 'sb_publishable_abc']).status, 0);
  assert.notEqual(run(['--url', 'https://abcdefgh.supabase.co']).status, 0);
});

test('CAPTCHA: sin clave queda apagado y la política no abre nada a Cloudflare; con clave se abre solo lo necesario', () => {
  const off = run(['--url', 'https://abcdefgh.supabase.co', '--key', 'sb_publishable_abc123_XYZ']);
  assert.match(readFileSync(join(off.cwd, 'club-dist/js/config.js'), 'utf8'), /captcha: \{ siteKey: '' \}/);
  assert.doesNotMatch(readFileSync(join(off.cwd, 'club-dist/_headers'), 'utf8'), /challenges\.cloudflare\.com/);

  const on = run(['--url', 'https://abcdefgh.supabase.co', '--key', 'sb_publishable_abc123_XYZ', '--captcha-site-key', '0x4AAAAAAAabcdefghijklmnop']);
  assert.equal(on.status, 0, on.stderr);
  assert.match(readFileSync(join(on.cwd, 'club-dist/js/config.js'), 'utf8'), /captcha: \{ siteKey: "0x4AAAAAAAabcdefghijklmnop" \}/);
  const h = readFileSync(join(on.cwd, 'club-dist/_headers'), 'utf8');
  assert.match(h, /script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
  assert.match(h, /frame-src https:\/\/challenges\.cloudflare\.com;/);
  assert.match(h, /connect-src 'self' https:\/\/abcdefgh\.supabase\.co wss:\/\/abcdefgh\.supabase\.co https:\/\/challenges\.cloudflare\.com;/);
  assert.doesNotMatch(h, /unsafe-eval|script-src[^;]*unsafe-inline/);

  const bad = run(['--url', 'https://abcdefgh.supabase.co', '--key', 'sb_publishable_abc123_XYZ', '--captcha-site-key', 'cualquier-cosa']);
  assert.notEqual(bad.status, 0); assert.match(bad.stderr, /clave de SITIO/);
});

test('el aviso de privacidad: el documento sale de js/privacidad.js y la construcción avisa de los campos sin completar', () => {
  const doc = spawnSync('node', [join(dirname(tool), 'privacy-doc.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(doc.status, 0, doc.stderr);
  const r = run(['--url', 'https://abcdefgh.supabase.co', '--key', 'sb_publishable_abc123_XYZ']);
  assert.equal(r.status, 0);
  assert.match(r.stderr, /aviso de privacidad .* sin completar/i, 'avisa pero no frena');
});
