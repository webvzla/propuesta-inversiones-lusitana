// La reversión de la migración de MFA devuelve la base exactamente al estado anterior, sin perder datos,
// y la migración se puede volver a aplicar después.
//   node --test test/db/rollback.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { startPg, MIGRATIONS } from './pg-local.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const MFA = MIGRATIONS.find((m) => m.endsWith('_club_mfa.sql'));
const ROLLBACK = join(here, '../../supabase/rollback/20261218000000_club_mfa.rollback.sql');

/** Huella del estado afectado: definición y permisos de cada función, columnas de config y permisos por defecto. */
async function snapshot(pool) {
  const { rows: fns } = await pool.query(`select n.nspname || '.' || p.oid::regprocedure::text as sig, md5(pg_get_functiondef(p.oid)) as def,
      (select array_agg(x::text order by x::text) from unnest(coalesce(p.proacl, acldefault('f', p.proowner))) x)::text as acl /* permisos efectivos, sin importar el orden */
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'club' or (n.nspname = 'public' and p.proname like 'club\\_%') order by 1`);
  const { rows: cols } = await pool.query(`select column_name, data_type, column_default from information_schema.columns where table_schema = 'club' and table_name = 'config' order by ordinal_position`);
  return { fns, cols };
}

test('revertir MFA deja funciones, permisos y configuración como estaban, sin tocar datos; y se puede reaplicar', async () => {
  const server = await startPg({ upTo: '20261213' }); // solo la primera migración
  const pool = new pg.Pool({ connectionString: server.url, max: 4 });
  try {
    // datos de ejemplo
    await pool.query("insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000a1', 'jefa@lusitana.test', now())");
    await pool.query("select club.add_staff('jefa@lusitana.test', 'Jefa', 'admin')");
    await pool.query("insert into auth.users (id, is_anonymous) values ('00000000-0000-0000-0000-0000000000c1', true)");
    const before = await snapshot(pool);
    const data = async () => (await pool.query('select (select count(*) from club.customers)::int c, (select count(*) from club.staff)::int s, (select count(*) from club.config)::int g')).rows[0];
    const d0 = await data();

    server.psql('club', readFileSync(MFA, 'utf8'));
    const during = await snapshot(pool);
    assert.notDeepEqual(during, before, 'la migración cambia algo');
    assert.ok(during.cols.some((c) => c.column_name === 'mfa_required'));

    server.psql('club', readFileSync(ROLLBACK, 'utf8'));
    const after = await snapshot(pool);
    assert.deepEqual(after.cols, before.cols, 'configuración como antes');
    assert.deepEqual(after.fns, before.fns, 'funciones y permisos como antes');
    assert.deepEqual(await data(), d0, 'los datos no cambian');

    // el servidor vuelve a aceptar al personal solo con contraseña (aal1)
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: '00000000-0000-0000-0000-0000000000a1', role: 'authenticated', aal: 'aal1' })]);
      assert.deepEqual((await c.query('select public.club_whoami() as r')).rows[0].r, { staff: true, admin: true, name: 'Jefa' });
    } finally { await c.query('rollback'); c.release(); }

    // reversible y repetible: reaplicar la migración tras revertir deja el mismo estado que la primera vez
    server.psql('club', readFileSync(MFA, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'reaplicar da el mismo resultado');
    // aplicar la migración dos veces seguidas también es seguro
    server.psql('club', readFileSync(MFA, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'aplicar dos veces no cambia nada');
  } finally { await pool.end(); await server.stop(); }
});

test('el interruptor mfa_required nace apagado y una cuenta sin MFA entra igual que antes tras aplicar la migración', async () => {
  const server = await startPg({ upTo: '20261213' });
  const pool = new pg.Pool({ connectionString: server.url, max: 2 });
  try {
    await pool.query("insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000a2', 'caja@lusitana.test', now())");
    await pool.query("select club.add_staff('caja@lusitana.test', 'Caja', 'staff')");
    server.psql('club', readFileSync(MFA, 'utf8'));
    assert.equal((await pool.query('select mfa_required from club.config')).rows[0].mfa_required, false);
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local role authenticated');
      // un token ANTIGUO, sin la claim «aal», sigue funcionando mientras nadie tenga MFA
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: '00000000-0000-0000-0000-0000000000a2', role: 'authenticated' })]);
      const who = (await c.query('select public.club_whoami() as r')).rows[0].r;
      assert.deepEqual([who.staff, who.admin, who.name, who.mfa], [true, false, 'Caja', 'off']);
      assert.ok(Array.isArray((await c.query("select public.club_find_customers('x') as r")).rows[0].r));
    } finally { await c.query('rollback'); c.release(); }
  } finally { await pool.end(); await server.stop(); }
});
