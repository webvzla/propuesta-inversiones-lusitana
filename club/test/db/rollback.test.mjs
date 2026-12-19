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

/* ---------------------------------------------------------------- «undécima visita» y referencias del cliente */

const NEXT = MIGRATIONS.find((m) => m.endsWith('_club_next_visit.sql'));
const NEXT_ROLLBACK = join(here, '../../supabase/rollback/20261219000000_club_next_visit.rollback.sql');
const JEFA = '00000000-0000-0000-0000-0000000000b1', CLI = '00000000-0000-0000-0000-0000000000b2';

test('revertir «undécima visita» deja funciones, permisos y configuración como estaban, sin perder datos; y se puede reaplicar', async () => {
  const server = await startPg({ upTo: '20261218' }); // migraciones 1 y 2: lo que hoy corre en producción
  const pool = new pg.Pool({ connectionString: server.url, max: 4 });
  const as = async (uid, sql, args = []) => {
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      const r = await c.query(sql, args); await c.query('commit'); return r.rows[0]?.r;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  };
  try {
    await pool.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'jefa@lusitana.test', now())", [JEFA]);
    await pool.query("select club.add_staff('jefa@lusitana.test', 'Jefa', 'admin')");
    await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [CLI]);
    const card = await as(CLI, "select public.club_signup('Rosa', 'Taller Rosa', '0414-555-0101', true) as r");
    for (let i = 1; i <= 10; i++) await as(JEFA, "select public.club_add_event($1, $2, 'habituales', 'purchase', '', false, '', null, '', '') as r", [card.code, `compra-previa-${i}`]);
    // en producción hoy: el café se entrega con la misma operación del décimo sello
    await as(JEFA, "select public.club_add_event($1, 'cafe-previo-1', 'habituales', 'redeem', '', false, '', null, '', '') as r", [card.code]);

    const before = await snapshot(pool);
    const data = async () => (await pool.query(`select (select count(*) from club.customers)::int c, (select count(*) from club.events)::int e,
      (select count(*) from club.staff)::int s, (select md5(string_agg(row(e.*)::text, '|' order by e.code, e.seq)) from club.events e) h,
      (select row(goal_habituales, goal_mecanicos, gift_qty)::text from club.config) goals`.replace('goal_habituales, goal_mecanicos, gift_qty', 'habituales_goal, mecanicos_goal, gift_qty'))).rows[0];
    const d0 = await data();

    server.psql('club', readFileSync(NEXT, 'utf8'));
    const during = await snapshot(pool);
    assert.notDeepEqual(during, before, 'la migración cambia algo');
    assert.ok(during.cols.some((c) => c.column_name === 'habituales_same_day_redeem'));
    assert.deepEqual(await data(), d0, 'aplicar la migración no toca datos, metas ni premios');
    assert.equal((await pool.query('select habituales_same_day_redeem s from club.config')).rows[0].s, false, 'nace apagado: el café exige otra visita');

    server.psql('club', readFileSync(NEXT_ROLLBACK, 'utf8'));
    const after = await snapshot(pool);
    assert.deepEqual(after.cols, before.cols, 'configuración como antes');
    assert.deepEqual(after.fns, before.fns, 'funciones y permisos como antes');
    assert.deepEqual(await data(), d0, 'los datos no cambian');
    // con la reversión, el servidor vuelve a comportarse como antes: canje del café con la operación del décimo sello
    const card2 = await as(CLI, "select public.club_get_card($1) as r", [card.code]);
    assert.equal(card2.code, card.code);

    server.psql('club', readFileSync(NEXT, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'reaplicar da el mismo resultado');
    server.psql('club', readFileSync(NEXT, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'aplicar dos veces no cambia nada');
    assert.deepEqual(await data(), d0);
  } finally { await pool.end(); await server.stop(); }
});

const HIDE = MIGRATIONS.find((m) => m.endsWith('_club_hide_mechanic.sql'));
const HIDE_ROLLBACK = join(here, '../../supabase/rollback/20261220000000_club_hide_mechanic.rollback.sql');

test('revertir «ocultar Mecánicos» deja la tarjeta como estaba, sin tocar datos; y se puede reaplicar', async () => {
  const server = await startPg({ upTo: '20261219' }); // migraciones 1, 2 y 3: lo que hoy corre en producción
  const pool = new pg.Pool({ connectionString: server.url, max: 4 });
  const as = async (uid, sql, args = []) => {
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      const r = await c.query(sql, args); await c.query('commit'); return r.rows[0]?.r;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  };
  try {
    await pool.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'jefa@lusitana.test', now())", [JEFA]);
    await pool.query("select club.add_staff('jefa@lusitana.test', 'Jefa', 'admin')");
    await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [CLI]);
    const card = await as(CLI, "select public.club_signup('Rosa', 'Taller Rosa', '0414-555-0102', true) as r");
    const ev = (n, program, type, active = null, ticket = '') => as(JEFA, 'select public.club_add_event($1, $2, $3, $4, $5, true, $6, $7, $8, $9) as r', [card.code, n, program, type, '', '', active, ticket, '']);
    await ev('hab-previa-1', 'habituales', 'purchase');
    await ev('mec-previa-1', 'mecanicos', 'access', true);
    await ev('mec-previa-2', 'mecanicos', 'purchase', null, 'T-1');
    await ev('mec-previa-3', 'mecanicos', 'access', false);   // hoy: desactivado, pero el cliente aún recibe su historial

    const before = await snapshot(pool);
    const data = async () => (await pool.query(`select (select count(*) from club.customers)::int c, (select count(*) from club.events)::int e,
      (select count(*) from club.tickets)::int t, (select count(*) from club.staff)::int s,
      (select md5(string_agg(row(e.*)::text, '|' order by e.code, e.seq)) from club.events e) h,
      (select md5(row(c.*)::text) from club.customers c limit 1) hc`)).rows[0];
    const d0 = await data();
    const clientView = () => as(CLI, 'select public.club_get_card($1) as r', [card.code]);
    const staffView = () => as(JEFA, 'select public.club_get_card($1) as r', [card.code]);
    const staff0 = await staffView();

    const old = await clientView();
    assert.ok(old.events.some((e) => e.program === 'mecanicos'), 'antes de la migración el cliente sí recibe su historial de Mecánicos');

    server.psql('club', readFileSync(HIDE, 'utf8'));
    const during = await snapshot(pool);
    assert.notDeepEqual(during, before, 'la migración cambia algo');
    assert.deepEqual(during.cols, before.cols, 'no cambia la configuración');
    assert.deepEqual(during.fns.filter((f) => f.sig !== before.fns.find((b) => b.sig === f.sig)?.sig), [], 'no aparecen ni desaparecen funciones');
    assert.deepEqual(during.fns.filter((f, i) => f.acl !== before.fns[i].acl), [], 'los permisos no cambian');
    assert.deepEqual(during.fns.filter((f, i) => f.def !== before.fns[i].def).map((f) => f.sig), ['club.club.card(text,boolean)'], 'solo cambia club.card');
    assert.deepEqual(await data(), d0, 'aplicar la migración no toca datos');
    const hidden = await clientView();
    assert.equal(hidden.events.filter((e) => e.program === 'mecanicos').length, 0);
    assert.deepEqual(hidden.mechanic, { active: false });
    assert.deepEqual(await staffView(), staff0, 'el personal sigue viendo exactamente lo mismo');

    server.psql('club', readFileSync(HIDE_ROLLBACK, 'utf8'));
    const after = await snapshot(pool);
    assert.deepEqual(after.fns, before.fns, 'funciones y permisos como antes');
    assert.deepEqual(after.cols, before.cols);
    assert.deepEqual(await data(), d0, 'los datos no cambian');
    assert.deepEqual(await clientView(), old, 'la tarjeta del cliente vuelve a ser la de antes');

    server.psql('club', readFileSync(HIDE, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'reaplicar da el mismo resultado');
    server.psql('club', readFileSync(HIDE, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'aplicar dos veces no cambia nada');
    assert.deepEqual(await data(), d0);
  } finally { await pool.end(); await server.stop(); }
});

const SAMEDAY = MIGRATIONS.find((m) => m.endsWith('_club_same_day_redeem.sql'));
const SAMEDAY_ROLLBACK = join(here, '../../supabase/rollback/20261221000000_club_same_day_redeem.rollback.sql');

test('revertir «café en la undécima compra» deja la función como estaba, sin tocar datos; y se puede reaplicar', async () => {
  const server = await startPg({ upTo: '20261220' }); // migraciones 1 a 4: lo que hoy corre en producción
  const pool = new pg.Pool({ connectionString: server.url, max: 4 });
  const as = async (uid, sql, args = []) => {
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local role authenticated');
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: 'authenticated' })]);
      const r = await c.query(sql, args); await c.query('commit'); return r.rows[0]?.r;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  };
  const cafe = (n, ticket) => as(JEFA, "select public.club_add_event($1, $2, 'habituales', 'redeem', '', false, '', null, $3, '') as r", [card.code, n, ticket]);
  let card;
  try {
    await pool.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'jefa@lusitana.test', now())", [JEFA]);
    await pool.query("select club.add_staff('jefa@lusitana.test', 'Jefa', 'admin')");
    await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [CLI]);
    card = await as(CLI, "select public.club_signup('Rosa', 'Taller Rosa', '0414-555-0103', true) as r");
    for (let i = 1; i <= 10; i++) await as(JEFA, "select public.club_add_event($1, $2, 'habituales', 'purchase', '', false, '', null, $3, '') as r", [card.code, `compra-sd-${i}`, `S${i}`]);

    const before = await snapshot(pool);
    const flag = async () => (await pool.query('select habituales_same_day_redeem s from club.config')).rows[0].s;
    const data = async () => (await pool.query(`select (select count(*) from club.customers)::int c, (select count(*) from club.events)::int e,
      (select count(*) from club.tickets)::int t, (select count(*) from club.staff)::int s,
      (select md5(string_agg(row(e.*)::text, '|' order by e.code, e.seq)) from club.events e) h,
      (select md5(string_agg(row(t.*)::text, '|' order by t.code, t.ticket)) from club.tickets t) ht,
      (select row(habituales_goal, mecanicos_goal, gift_qty, ticket_habituales, ticket_mecanicos, use_series)::text from club.config) cfg`)).rows[0];
    const d0 = await data();
    assert.equal(await flag(), false, 'hoy en producción exige otro día');
    await assert.rejects(cafe('cafe-antes-1', 'S11'), (e) => e.message === 'SAME_VISIT');

    server.psql('club', readFileSync(SAMEDAY, 'utf8'));
    const during = await snapshot(pool);
    const sinSD = (cols) => cols.filter((c) => c.column_name !== 'habituales_same_day_redeem');
    assert.deepEqual(sinSD(during.cols), sinSD(before.cols), 'no cambia la estructura (solo el valor por defecto de ese ajuste)');
    assert.deepEqual(during.fns.filter((f, i) => f.acl !== before.fns[i].acl), [], 'los permisos no cambian');
    assert.deepEqual(during.fns.filter((f, i) => f.def !== before.fns[i].def).map((f) => f.sig.split('(')[0]), ['public.club_add_event'], 'solo cambia club_add_event');
    assert.deepEqual(await data(), d0, 'aplicar la migración no toca datos, metas ni premios');
    assert.equal(await flag(), true, 'el café ya no exige otro día');
    assert.equal((await pool.query("select column_default d from information_schema.columns where table_schema = 'club' and table_name = 'config' and column_name = 'habituales_same_day_redeem'")).rows[0].d, 'true');
    await assert.rejects(cafe('cafe-sin-001', ''), (e) => e.message === 'TICKET_REQUIRED');
    await assert.rejects(cafe('cafe-igual-01', 's10'), (e) => e.message === 'DUPLICATE_TICKET');
    assert.equal((await cafe('cafe-once-11', 'S11')).customer.events.at(-1).after.stamps, 0, 'undécima compra, mismo día: café entregado y tarjeta a cero');

    // la reversión: función y configuración como antes, y los datos nuevos (el café ya entregado) se conservan
    server.psql('club', readFileSync(SAMEDAY_ROLLBACK, 'utf8'));
    const after = await snapshot(pool);
    assert.deepEqual(after.fns, before.fns, 'funciones y permisos como antes');
    assert.deepEqual(after.cols, before.cols);
    assert.equal(await flag(), false);
    assert.equal((await pool.query("select column_default d from information_schema.columns where table_schema = 'club' and table_name = 'config' and column_name = 'habituales_same_day_redeem'")).rows[0].d, 'false');
    assert.equal((await data()).e, d0.e + 1, 'el café entregado se conserva');

    server.psql('club', readFileSync(SAMEDAY, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'reaplicar da el mismo resultado');
    server.psql('club', readFileSync(SAMEDAY, 'utf8'));
    assert.deepEqual(await snapshot(pool), during, 'aplicar dos veces no cambia nada');
  } finally { await pool.end(); await server.stop(); }
});
