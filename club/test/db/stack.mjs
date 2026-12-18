// Pila local para pruebas de extremo a extremo: Postgres real + PostgREST (la misma capa de API que usa
// Supabase) + una pasarela que sirve la carpeta club/ y imita SOLO la parte de Auth que usa la interfaz
// (alta anónima, correo+contraseña, renovar sesión). Los permisos y las reglas son los del servidor real;
// lo único simulado es el servicio de cuentas (GoTrue), que aquí firma los JWT con el mismo secreto.
//
//   PGRST_BIN=/ruta/postgrest node test/db/stack.mjs      → la deja corriendo y muestra la URL

import http from 'node:http';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startPg } from './pg-local.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CLUB = process.env.CLUB_WEB_DIR || join(here, '../..'); // CLUB_WEB_DIR: sirve otra versión de la web contra esta base (p. ej. la ya desplegada)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const b64 = (x) => Buffer.from(x).toString('base64url');
const sign = (claims, secret) => {
  const body = `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
};
const json = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });

export const ACCOUNTS = {
  admin: { email: 'jefa@lusitana.test', password: 'clave-jefa-1234', name: 'Jefa', role: 'admin' },
  staff: { email: 'caja@lusitana.test', password: 'clave-caja-1234', name: 'Caja Uno', role: 'staff' },
  staff2: { email: 'caja2@lusitana.test', password: 'clave-caja2-1234', name: 'Caja Dos', role: 'staff' },
  retired: { email: 'ex@lusitana.test', password: 'clave-ex-1234', name: 'Ex Empleado', role: 'staff', retired: true },
  stranger: { email: 'intruso@ejemplo.test', password: 'clave-intruso-1234' }, // cuenta válida, pero no es personal
};

export const MFA_CODE = '123456';       // el código TOTP que acepta la pasarela de pruebas
export const CAPTCHA_TOKEN = 'token-captcha-ok'; // el token que acepta cuando captcha: true

export async function startStack({ postgrestBin = process.env.PGRST_BIN, port = 0, captcha = false } = {}) {
  if (!postgrestBin || !existsSync(postgrestBin)) throw new Error('Falta PGRST_BIN (binario de PostgREST).');
  const pgs = await startPg();
  const secret = randomBytes(32).toString('hex');
  const admin = new pg.Pool({ connectionString: pgs.url, max: 4 });
  const passwords = new Map(); // correo → { id, password }
  for (const a of Object.values(ACCOUNTS)) {
    const { rows } = await admin.query('insert into auth.users (email, email_confirmed_at) values ($1, now()) returning id', [a.email]);
    passwords.set(a.email, { id: rows[0].id, password: a.password });
    if (a.role) await admin.query('select club.add_staff($1, $2, $3)', [a.email, a.name, a.role]);
    if (a.retired) await admin.query('select club.deactivate_staff($1)', [a.email]);
  }

  // PostgREST
  const restPort = await new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const rest = spawn(postgrestBin, [], {
    env: {
      PGRST_DB_URI: `postgres://authenticator:test@127.0.0.1:${pgs.port}/club`, PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon',
      PGRST_JWT_SECRET: secret, PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: String(restPort), PGRST_DB_POOL: '10', PGRST_LOG_LEVEL: 'warn',
    }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let restLog = ''; rest.stdout.on('data', (d) => { restLog += d; }); rest.stderr.on('data', (d) => { restLog += d; });
  for (let i = 0; ; i++) {
    try { const r = await fetch(`http://127.0.0.1:${restPort}/rpc/club_get_config`); if (r.ok) break; } catch { /* aún no */ }
    if (i > 100) throw new Error('PostgREST no arrancó:\n' + restLog);
    await new Promise((r) => setTimeout(r, 100));
  }

  const anonKey = sign({ role: 'anon', iss: 'prueba', exp: 4102444800 }, secret);
  const refresh = new Map(); // refresh_token → { uid, aal }
  const challenges = new Set();
  const session = async (uid, aal = 'aal1') => {
    const { rows } = await admin.query('select id, email, is_anonymous from auth.users where id = $1', [uid]);
    const u = rows[0];
    const now = Math.floor(Date.now() / 1000);
    const claims = { aud: 'authenticated', role: 'authenticated', sub: u.id, email: u.email ?? undefined, is_anonymous: u.is_anonymous, iat: now, exp: now + 3600, session_id: randomUUID(), aal, amr: [{ method: aal === 'aal2' ? 'totp' : 'password', timestamp: now }] };
    const rt = randomBytes(12).toString('hex'); refresh.set(rt, { uid: u.id, aal });
    return { access_token: sign(claims, secret), token_type: 'bearer', expires_in: 3600, expires_at: claims.exp, refresh_token: rt,
      user: { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email ?? '', is_anonymous: u.is_anonymous, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(), factors: (await admin.query("select id, factor_type, status, 'Lusitana' as friendly_name from auth.mfa_factors where user_id = $1", [u.id])).rows } };
  };
  const bearerUid = (req) => JSON.parse(Buffer.from((req.headers.authorization ?? '').split('.')[1] ?? 'e30', 'base64url').toString()).sub;
  const captchaFailed = (body) => captcha && body?.gotrue_meta_security?.captcha_token !== CAPTCHA_TOKEN;

  const log = []; // llamadas a la API, para comprobar qué viaja por la red
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/rest/v1/')) {
        const body = await readBody(req);
        const headers = { ...req.headers, host: `127.0.0.1:${restPort}` }; delete headers['content-length'];
        const r = await fetch(`http://127.0.0.1:${restPort}/${url.pathname.slice('/rest/v1/'.length)}${url.search}`, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
        const text = await r.text();
        log.push({ fn: url.pathname.split('/').pop(), status: r.status, req: body.toString() });
        res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' }); return res.end(text);
      }
      if (url.pathname.startsWith('/auth/v1/')) {
        const op = url.pathname.slice('/auth/v1/'.length);
        const body = JSON.parse((await readBody(req)).toString() || '{}');
        if (op === 'signup' && !body.email && !body.phone) { // alta anónima
          if (captchaFailed(body)) return json(res, 400, { code: 400, error_code: 'captcha_failed', msg: 'captcha verification process failed' });
          const { rows } = await admin.query('insert into auth.users (is_anonymous) values (true) returning id');
          return json(res, 200, await session(rows[0].id));
        }
        if (op === 'token' && url.searchParams.get('grant_type') === 'password') {
          if (captchaFailed(body)) return json(res, 400, { code: 400, error_code: 'captcha_failed', msg: 'captcha verification process failed' });
          const rec = passwords.get(String(body.email).toLowerCase());
          if (!rec || rec.password !== body.password) return json(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
          return json(res, 200, await session(rec.id));
        }
        if (op === 'token' && url.searchParams.get('grant_type') === 'refresh_token') {
          const prev = refresh.get(body.refresh_token);
          if (!prev) return json(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
          refresh.delete(body.refresh_token); return json(res, 200, await session(prev.uid, prev.aal));
        }
        // Segundo factor (TOTP) simulado: inscribir, retar y verificar (el código bueno es MFA_CODE)
        if (op === 'factors' && req.method === 'POST') {
          const uid = bearerUid(req);
          const { rows } = await admin.query("insert into auth.mfa_factors (user_id, factor_type, status) values ($1, 'totp', 'unverified') returning id", [uid]);
          return json(res, 200, { id: rows[0].id, type: 'totp', friendly_name: body.friendly_name ?? '', totp: { qr_code: '', secret: 'JBSWY3DPEHPK3PXP', uri: `otpauth://totp/Lusitana:prueba?secret=JBSWY3DPEHPK3PXP&issuer=Lusitana` } });
        }
        let m = op.match(/^factors\/([0-9a-f-]{36})\/challenge$/);
        if (m) { const id = randomUUID(); challenges.add(id); return json(res, 200, { id, type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 }); }
        m = op.match(/^factors\/([0-9a-f-]{36})\/verify$/);
        if (m) {
          if (!challenges.has(body.challenge_id) || body.code !== MFA_CODE) return json(res, 400, { code: 400, error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' });
          const uid = bearerUid(req);
          await admin.query("update auth.mfa_factors set status = 'verified' where id = $1 and user_id = $2", [m[1], uid]);
          return json(res, 200, await session(uid, 'aal2'));
        }
        m = op.match(/^factors\/([0-9a-f-]{36})$/);
        if (m && req.method === 'DELETE') { await admin.query('delete from auth.mfa_factors where id = $1 and user_id = $2', [m[1], bearerUid(req)]); return json(res, 200, { id: m[1] }); }
        if (op === 'logout') { res.writeHead(204); return res.end(); }
        if (op === 'user') {
          const uid = bearerUid(req);
          const s = await session(uid); return json(res, 200, s.user);
        }
        return json(res, 404, { msg: 'no soportado en la pasarela de pruebas: ' + op });
      }
      // Archivos de la carpeta club/. config.js se reescribe para apuntar a esta pasarela.
      let rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
      if (rel.endsWith('/')) rel += 'index.html';
      const file = join(CLUB, rel);
      if (!file.startsWith(CLUB) || rel.includes('node_modules') || rel.startsWith('/test') || rel.startsWith('/supabase')) { res.writeHead(404); return res.end('no'); }
      let data = await readFile(file);
      if (rel === '/js/config.js') {
        const origin = `http://${req.headers.host}`;
        data = Buffer.from(`${data}\nCONFIG.demo = false; CONFIG.storage = 'api'; CONFIG.supabase = { url: ${JSON.stringify(origin)}, key: ${JSON.stringify(anonKey)} };${captcha ? "\nCONFIG.captcha = { siteKey: '1x00000000000000000000AA' };" : ''}\n`);
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); res.end(data);
    } catch (e) {
      if (e.code === 'ENOENT') { res.writeHead(404); return res.end('no'); }
      json(res, 500, { error: String(e) });
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin, log, pool: admin, pg: pgs, anonKey, secret,
    async stop() { server.close(); rest.kill('SIGTERM'); await admin.end(); await pgs.stop(); },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await startStack({ port: Number(process.env.PORT ?? 0) });
  console.log(`Pila de pruebas lista: ${s.origin}/  (panel: ${s.origin}/#personal)`);
  console.log('Cuentas:', JSON.stringify(ACCOUNTS, null, 1));
  process.on('SIGINT', async () => { await s.stop(); process.exit(0); });
}
