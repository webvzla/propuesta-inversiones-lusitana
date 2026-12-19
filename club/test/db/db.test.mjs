// Pruebas de la base de datos (Postgres real + las mismas funciones que subirá Supabase).
//   cd club && npm i && node --test test/db/db.test.mjs
// Cada llamada se hace como la haría PostgREST: una transacción, con el rol `anon` o
// `authenticated` y los datos de la sesión (JWT) en `request.jwt.claims`.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { startPg } from './pg-local.mjs';
import { applyEvent, makeCustomer, summarize, canonPhone, DEFAULT_CONFIG, ticketHolder } from '../../js/core.js';

let server; let pool;
const admin = randomUUID(), staff1 = randomUUID(), staff2 = randomUUID(), retired = randomUUID();
const phone1 = randomUUID(), phone2 = randomUUID(), phone3 = randomUUID(), phone4 = randomUUID();

before(async () => {
  server = await startPg();
  pool = new pg.Pool({ connectionString: server.url, max: 20 });
  const { rows } = { rows: [] };
  void rows;
  for (const [id, email] of [[admin, 'jefe@lusitana.test'], [staff1, 'caja1@lusitana.test'], [staff2, 'caja2@lusitana.test'], [retired, 'ex@lusitana.test']]) {
    await pool.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email]);
  }
  for (const id of [phone1, phone2, phone3, phone4]) await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  await pool.query("select club.add_staff('jefe@lusitana.test', 'Jefa', 'admin')");
  await pool.query("select club.add_staff('caja1@lusitana.test', 'Caja Uno', 'staff')");
  await pool.query("select club.add_staff('caja2@lusitana.test', 'Caja Dos', 'staff')");
  await pool.query("select club.add_staff('ex@lusitana.test', 'Ex Empleado', 'staff')");
  await pool.query("select club.deactivate_staff('ex@lusitana.test')");
  // Casi todas las pruebas ocurren en un solo día: allí se permite entregar el café el mismo día.
  // La regla «en una visita posterior» se prueba aparte, apagando este ajuste.
  await pool.query('update club.config set habituales_same_day_redeem = true');
});
after(async () => { await pool?.end(); await server?.stop(); });

/** Llama a una función pública como un rol y una sesión dados. uid = null → sin sesión. */
async function call(role, uid, fn, args = []) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: 'authenticated' }) : '']);
    const { rows } = await c.query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
    await c.query('commit');
    return rows[0].r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally { c.release(); }
}
const as = (uid) => (fn, ...args) => call('authenticated', uid, fn, args);
const A = as(admin), S1 = as(staff1), S2 = as(staff2);
const rejects = (p, msg, code) => assert.rejects(p, (e) => (msg ? e.message === msg : true) && (code ? e.code === code : true), `debía fallar con ${msg ?? code}`);

let n = 0;
const op = () => `op${String(++n).padStart(6, '0')}${randomUUID().slice(0, 8)}`;
let phoneSeq = 1000000;
const newPhone = () => `0414${++phoneSeq}`;
async function signup(uid, name = 'Cliente Prueba', business = 'Taller Prueba', phone = newPhone()) {
  return as(uid)('club_signup', name, business, phone, true);
}
let autoTicket = 0;
// Mecánicos pide comprobante en cada compra y el café de Habituales también: si la prueba no indica uno, se le pone uno nuevo cada vez.
const add = (who, code, program, type, extra = {}) => {
  const usesPurchase = (program === 'mecanicos' && (type === 'purchase' || type === 'redeem')) || (program === 'habituales' && type === 'redeem'); // el café siempre pide comprobante
  const ticket = extra.ticket !== undefined ? extra.ticket : usesPurchase ? `AUTO-${++autoTicket}` : '';
  return who('club_add_event', code, extra.op ?? op(), program, type, extra.note ?? '', extra.valid ?? false, extra.giftRef ?? '', extra.active ?? null, ticket, extra.series ?? '');
};
const stampsOf = (card, program) => summarize(card, program, DEFAULT_CONFIG_FOR_TESTS).stamps;
const DEFAULT_CONFIG_FOR_TESTS = { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [] }, tickets: { habituales: 'optional', mecanicos: 'required', series: false } };

/* ------------------------------------------------------------------ permisos */

test('sin sesión solo se puede leer la configuración pública', async () => {
  const cfg = await call('anon', null, 'club_get_config');
  assert.equal(cfg.habituales.goal, 10);
  assert.deepEqual(cfg.mecanicos.refs, [], 'un visitante no ve las referencias autorizadas');
  for (const fn of ['club_whoami', 'club_my_cards', 'club_find_customers', 'club_recent_events', 'club_signup']) {
    await rejects(call('anon', null, fn, fn === 'club_find_customers' ? [''] : fn === 'club_signup' ? ['A', 'B', '04141234567', true] : []), null, '42501');
  }
});

test('permisos de ejecución: sin sesión solo la configuración; el resto, solo con sesión', async () => {
  const { rows } = await pool.query(`select p.oid::regprocedure::text as sig, p.proname,
      has_function_privilege('anon', p.oid, 'execute') as anon,
      has_function_privilege('authenticated', p.oid, 'execute') as auth,
      has_function_privilege('public', p.oid, 'execute') as pub
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'club\\_%'`);
  assert.equal(rows.length, 13, 'están las 13 funciones de la API');
  for (const r of rows) {
    assert.equal(r.pub, false, `${r.sig}: no debe ser ejecutable por PUBLIC`);
    assert.equal(r.anon, r.proname === 'club_get_config', `${r.sig}: anon`);
    assert.equal(r.auth, true, `${r.sig}: authenticated`);
  }
  // Las funciones internas del esquema club no son ejecutables por los roles de la API
  const { rows: internal } = await pool.query(`select p.oid::regprocedure::text as sig,
      has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'club' and p.proname in ('add_staff', 'deactivate_staff')`);
  for (const r of internal) assert.deepEqual([r.anon, r.auth], [false, false], r.sig);
});

test('las tablas no se pueden leer ni escribir directamente', async () => {
  for (const role of ['anon', 'authenticated']) {
    for (const sql of ['select * from club.customers', 'select * from club.events', 'insert into club.staff (uid, name) values (gen_random_uuid(), \'x\')', 'select * from club.staff']) {
      const c = await pool.connect();
      try {
        await c.query('begin'); await c.query(`set local role ${role}`);
        await assert.rejects(c.query(sql), (e) => e.code === '42501', `${role}: ${sql}`);
      } finally { await c.query('rollback').catch(() => {}); c.release(); }
    }
  }
});

test('una sesión de cliente (anónima) no puede hacer nada del personal', async () => {
  const code = (await signup(phone1)).code;
  await rejects(add(as(phone1), code, 'habituales', 'purchase'), 'NOT_STAFF', 'PT403');
  await rejects(as(phone1)('club_find_customers', ''), 'NOT_STAFF');
  await rejects(as(phone1)('club_recent_events', 5), 'NOT_STAFF');
  await rejects(as(phone1)('club_issue_recovery', code, false), 'NOT_STAFF');
  await rejects(as(phone1)('club_save_config', {}), 'NOT_ADMIN');
  await rejects(as(phone1)('club_admin_delete_customer', code), 'NOT_ADMIN');
  assert.deepEqual(await as(phone1)('club_whoami'), { staff: false, admin: false, mfa: 'off' });
});

test('el personal dado de baja pierde el acceso de inmediato', async () => {
  const code = (await signup(phone1)).code;
  await rejects(add(as(retired), code, 'habituales', 'purchase'), 'NOT_STAFF');
  assert.equal((await as(retired)('club_whoami')).staff, false);
});

test('solo el administrador cambia los ajustes; el personal normal no', async () => {
  await rejects(S1('club_save_config', { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [] } }), 'NOT_ADMIN', 'PT403');
  assert.deepEqual(await S1('club_whoami'), { staff: true, admin: false, name: 'Caja Uno', mfa: 'off' });
  assert.deepEqual(await A('club_whoami'), { staff: true, admin: true, name: 'Jefa', mfa: 'off' });
});

/* ------------------------------------------------------------ alta y acceso */

test('alta: crea la tarjeta, exige permiso y teléfono único; el código no da acceso', async () => {
  await rejects(call('authenticated', null, 'club_signup', ['Ana', 'Café Ana', '04141110000', true]), 'NO_SESSION', 'PT401');
  const card = await signup(phone2, '  Ana   Gómez ', 'Café  Ana', '0414-111-2222');
  assert.match(card.code, /^LUS-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(card.name, 'Ana Gómez');
  assert.equal(card.phone, '04141112222');
  assert.deepEqual(card.mechanic, { active: false });
  assert.deepEqual(card.events, []);

  await assert.rejects(as(phone3)('club_signup', 'Otra', 'Otro', '+58 414 111 2222', true), (e) => e.message === 'PHONE_EXISTS', 'el mismo teléfono con otro formato es el mismo teléfono');
  await assert.rejects(as(phone3)('club_signup', 'A', '', '12', false), (e) => {
    const d = JSON.parse(e.detail); return e.message === 'INVALID' && Boolean(d.name && d.business && d.phone && d.consent);
  });

  // Conocer el código no basta: otra sesión no ve la tarjeta, el personal sí
  assert.equal(await as(phone3)('club_get_card', card.code), null);
  assert.equal((await S1('club_get_card', card.code)).name, 'Ana Gómez');
  assert.equal((await as(phone2)('club_get_card', card.code)).code, card.code);
  assert.equal((await as(phone2)('club_my_cards')).length >= 1, true);
  assert.equal(await as(phone3)('club_get_card', 'LUS-ZZZZ-ZZZZ'), null);
});

test('alta: una sesión no puede crear tarjetas en masa', async () => {
  const mass = randomUUID();
  await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [mass]);
  for (let i = 0; i < 3; i++) await signup(mass);
  await rejects(signup(mass), 'TOO_MANY');
});

test('el cliente no ve el nombre del personal; el personal sí', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const code = (await signup(uid)).code;
  await add(S1, code, 'habituales', 'purchase');
  assert.equal((await as(uid)('club_get_card', code)).events[0].staff, '');
  assert.equal((await S2('club_get_card', code)).events[0].staff, 'Caja Uno');
});

/* ------------------------------------------------------- Habituales (10) */

test('Habituales: 10 compras, café disponible en la décima, no suma más, canje a cero', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  let last;
  for (let i = 1; i <= 10; i++) {
    last = (await add(S1, code, 'habituales', 'purchase')).customer;
    assert.equal(stampsOf(last, 'habituales'), i);
  }
  assert.equal(summarize(last, 'habituales', DEFAULT_CONFIG_FOR_TESTS).ready, true);
  await rejects(add(S1, code, 'habituales', 'purchase'), 'REWARD_READY');
  assert.equal(stampsOf((await as(uid)('club_get_card', code)), 'habituales'), 10, 'el cliente ve el café disponible');
  const done = (await add(S2, code, 'habituales', 'redeem')).customer;
  assert.equal(stampsOf(done, 'habituales'), 0);
  assert.equal(done.events.at(-1).staff, 'Caja Dos');
  await rejects(add(S1, code, 'habituales', 'redeem'), 'NOT_READY');
  assert.equal(stampsOf((await add(S1, code, 'habituales', 'purchase')).customer, 'habituales'), 1);
});

test('Habituales no necesita activación ni compra "válida"', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  await rejects(add(S1, code, 'habituales', 'access', { active: true }), 'BAD_TYPE');
  assert.equal(stampsOf((await add(S1, code, 'habituales', 'purchase', { valid: false })).customer, 'habituales'), 1);
});

/* ------------------------------------------------------- Mecánicos (5+1) */

test('Mecánicos: activar, 5 sellos válidos, canje en la sexta compra, ciclo nuevo en cero', async () => {
  await A('club_save_config', { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [
    { ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }, { ref: 'emp-gr-02', label: 'Empacadura portafiltro 58 mm' }] } });
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);

  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true }), 'NO_ACCESS');
  let c = (await add(S1, code, 'mecanicos', 'access', { active: true })).customer;
  assert.equal(c.mechanic.active, true);
  assert.equal((await add(S1, code, 'mecanicos', 'access', { active: true })).duplicate, true, 'activar dos veces no hace nada');

  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: false }), 'INVALID_PURCHASE');
  for (let i = 1; i <= 5; i++) {
    c = (await add(S1, code, 'mecanicos', 'purchase', { valid: true })).customer;
    assert.equal(stampsOf(c, 'mecanicos'), i);
  }
  assert.equal(summarize(c, 'mecanicos', DEFAULT_CONFIG_FOR_TESTS).ready, true);
  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true }), 'REWARD_READY', 'P0001');

  // La sexta compra es el canje: necesita compra válida y una referencia autorizada
  await rejects(add(S1, code, 'mecanicos', 'redeem', { valid: false, giftRef: 'EMP-GR-01' }), 'INVALID_PURCHASE');
  await rejects(add(S1, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'OTRA' }), 'BAD_REF');
  await rejects(add(S1, code, 'mecanicos', 'redeem', { valid: true, giftRef: '' }), 'BAD_REF');
  c = (await add(S2, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-02' })).customer;
  const ev = c.events.at(-1);
  assert.equal(stampsOf(c, 'mecanicos'), 0);
  assert.deepEqual([ev.type, ev.giftQty, ev.giftRef, ev.consumedPurchase, ev.valid], ['redeem', 5, 'emp-gr-02'.toUpperCase() === 'EMP-GR-02' ? 'emp-gr-02' : '', true, true]);
  assert.equal(summarize(c, 'mecanicos', DEFAULT_CONFIG_FOR_TESTS).totalPurchases, 6, 'la sexta compra cuenta como compra, pero se gasta en el canje');

  // La sexta compra no suma al ciclo nuevo: la siguiente compra es el sello 1
  assert.equal(stampsOf((await add(S1, code, 'mecanicos', 'purchase', { valid: true })).customer, 'mecanicos'), 1);
  await rejects(add(S1, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01' }), 'NOT_READY');
});

test('Mecánicos: desactivar conserva los sellos y bloquea nuevas compras', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  await add(S1, code, 'mecanicos', 'access', { active: true });
  await add(S1, code, 'mecanicos', 'purchase', { valid: true });
  const off = (await add(S1, code, 'mecanicos', 'access', { active: false })).customer;
  assert.equal(off.mechanic.active, false);
  assert.equal(stampsOf(off, 'mecanicos'), 1);
  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true }), 'NO_ACCESS');
});

test('sin acceso de Mecánicos el cliente no recibe nada de ese club; el personal lo ve todo; al reactivar vuelve igual', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const me = as(uid);
  const signed = await signup(uid);
  const code = signed.code;
  const mecEvents = (card) => card.events.filter((e) => e.program === 'mecanicos');
  const rowsInDb = async () => (await pool.query("select count(*)::int n from club.events where code = $1 and program = 'mecanicos'", [code])).rows[0].n;
  const everyCardOfClient = async () => [signed, await me('club_get_card', code), (await me('club_my_cards')).find((c) => c.code === code)];

  // nunca autorizado: ninguna respuesta lleva datos de Mecánicos
  await add(S1, code, 'habituales', 'purchase');
  for (const c of await everyCardOfClient()) { assert.deepEqual(c.mechanic, { active: false }); assert.equal(mecEvents(c).length, 0); }

  // activado, con compras: el cliente ve su progreso y su historial de Mecánicos
  await add(S1, code, 'mecanicos', 'access', { active: true });
  for (let i = 0; i < 3; i++) await add(S1, code, 'mecanicos', 'purchase', { valid: true });
  const withAccess = await me('club_get_card', code);
  assert.equal(withAccess.mechanic.active, true);
  assert.ok(withAccess.mechanic.ts, 'con acceso se ve desde cuándo');
  assert.equal(stampsOf(withAccess, 'mecanicos'), 3);
  const before = await rowsInDb();
  assert.equal(before, 4, 'activación + 3 compras');

  // retirado: el servidor ya no envía historial, sellos ni fecha de activación
  await add(S1, code, 'mecanicos', 'access', { active: false });
  const bodies = [await me('club_get_card', code), (await me('club_my_cards')).find((c) => c.code === code)];
  for (const c of bodies) {
    assert.deepEqual(c.mechanic, { active: false }, 'solo el indicador, sin fecha');
    assert.equal(mecEvents(c).length, 0, 'ni un movimiento de Mecánicos');
    assert.equal(stampsOf(c, 'mecanicos'), 0);
    assert.doesNotMatch(JSON.stringify(c), /mecanicos/, 'ni la palabra Mecánicos aparece en el JSON del cliente');
    assert.equal(stampsOf(c, 'habituales'), 1, 'Habituales sigue intacto');
  }
  // recuperar la tarjeta en otro teléfono tampoco los trae
  const { token } = await S1('club_issue_recovery', code, false);
  const fresh = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [fresh]);
  const rec = await as(fresh)('club_recover', signed.phone, token);
  assert.equal(rec.ok, true);
  assert.equal(mecEvents(rec.customer).length, 0);
  assert.deepEqual(rec.customer.mechanic, { active: false });

  // la base conserva todo y el personal lo ve completo
  assert.equal(await rowsInDb(), before + 1, 'solo se añade el aviso de desactivación; nada se borra');
  const staffView = await S1('club_get_card', code);
  assert.equal(staffView.mechanic.active, false);
  assert.equal(mecEvents(staffView).filter((e) => e.type === 'purchase').length, 3);
  assert.equal(stampsOf(staffView, 'mecanicos'), 3);
  assert.ok(staffView.mechanic.ts, 'el personal conserva la fecha de activación');
  assert.equal((await S1('club_find_customers', code)).find((c) => c.code === code).events.filter((e) => e.program === 'mecanicos').length, before + 1);
  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true }), 'NO_ACCESS');

  // devuelto: reaparece idéntico
  await add(S1, code, 'mecanicos', 'access', { active: true });
  const back = await me('club_get_card', code);
  assert.equal(back.mechanic.active, true);
  assert.equal(stampsOf(back, 'mecanicos'), 3, 'mismos sellos');
  assert.equal(mecEvents(back).filter((e) => e.type === 'purchase').length, 3);
});

test('el cliente nunca recibe la referencia interna de empacadura; el personal sí', async () => {
  await A('club_save_config', { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [
    { ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }, { ref: 'emp-gr-02', label: 'Empacadura portafiltro 58 mm' }] } });
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  await add(S1, code, 'mecanicos', 'access', { active: true });
  for (let i = 0; i < 5; i++) await add(S1, code, 'mecanicos', 'purchase', { valid: true });
  await add(S1, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01' });
  const mine = [await as(uid)('club_get_card', code), ...(await as(uid)('club_my_cards'))];
  for (const c of mine) assert.doesNotMatch(JSON.stringify(c), /EMP-GR|giftRef|giftLabel|Empacadura portafiltro/);
  const redeem = mine[0].events.find((e) => e.type === 'redeem');
  assert.equal(redeem.giftQty, 5, 'el cliente sí ve cuántas empacaduras recibió');
  assert.match(JSON.stringify(await S1('club_get_card', code)), /EMP-GR-01/, 'el personal sí ve la referencia');
});

test('anular: deshace el último movimiento de ese club, también un canje', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  await rejects(add(S1, code, 'habituales', 'void'), 'NOTHING_TO_VOID');
  for (let i = 0; i < 10; i++) await add(S1, code, 'habituales', 'purchase');
  await add(S1, code, 'habituales', 'redeem');
  const back = (await add(S1, code, 'habituales', 'void')).customer;
  assert.equal(stampsOf(back, 'habituales'), 10, 'anular el canje devuelve el premio');
  assert.equal(stampsOf((await add(S1, code, 'habituales', 'void')).customer, 'habituales'), 9);
});

/* ------------------------------------------------- doble pulsación / reintento */

test('un reintento con el mismo identificador no duplica sellos ni canjes', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  const same = op();
  const first = await add(S1, code, 'habituales', 'purchase', { op: same });
  const again = await add(S1, code, 'habituales', 'purchase', { op: same });
  assert.equal(first.duplicate, false); assert.equal(again.duplicate, true);
  assert.equal(stampsOf(again.customer, 'habituales'), 1);
  for (let i = 0; i < 9; i++) await add(S1, code, 'habituales', 'purchase');
  const redeemOp = op();
  const r1 = await add(S1, code, 'habituales', 'redeem', { op: redeemOp });
  const r2 = await add(S2, code, 'habituales', 'redeem', { op: redeemOp });
  assert.deepEqual([r1.duplicate, r2.duplicate], [false, true]);
  const { rows } = await pool.query("select count(*)::int n from club.events where code = $1 and type = 'redeem'", [code]);
  assert.equal(rows[0].n, 1);
});

test('la base de datos rechaza un movimiento repetido aunque se salte la función', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  const id = op();
  await add(S1, code, 'habituales', 'purchase', { op: id });
  await assert.rejects(pool.query("insert into club.events (code, id, program, type, after_stamps) values ($1, $2, 'habituales', 'purchase', 2)", [code, id]), (e) => e.code === '23505');
});

test('pulsaciones simultáneas: solo un canje y nunca más sellos que la meta', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  for (let i = 0; i < 9; i++) await add(S1, code, 'habituales', 'purchase');
  // 8 compras con identificadores distintos a la vez sobre 9/10: solo cabe una
  const res = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => add(i % 2 ? S1 : S2, code, 'habituales', 'purchase')));
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(res.filter((r) => r.status === 'rejected').every((r) => r.reason.message === 'REWARD_READY'));
  // 8 canjes a la vez: solo uno
  const reds = await Promise.allSettled(Array.from({ length: 8 }, () => add(S1, code, 'habituales', 'redeem')));
  assert.equal(reds.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(reds.filter((r) => r.status === 'rejected').every((r) => r.reason.message === 'NOT_READY'));
  // El mismo identificador 10 veces a la vez: un solo movimiento
  const id = op();
  const same = await Promise.all(Array.from({ length: 10 }, () => add(S1, code, 'habituales', 'purchase', { op: id })));
  assert.equal(same.filter((r) => !r.duplicate).length, 1);
  const { rows } = await pool.query("select count(*)::int n from club.events where code = $1 and type = 'purchase'", [code]);
  assert.equal(rows[0].n, 11);
});

test('los movimientos no se pueden editar ni borrar', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  await add(S1, code, 'habituales', 'purchase');
  await assert.rejects(pool.query('update club.events set after_stamps = 9 where code = $1', [code]), /EVENTS_IMMUTABLE/);
  await assert.rejects(pool.query('delete from club.events where code = $1', [code]), /EVENTS_IMMUTABLE/);
  await assert.rejects(pool.query('delete from club.customers where code = $1', [code]), /EVENTS_IMMUTABLE/, 'ni siquiera en cascada');
});

/* ------------------------------------------------------------- recuperación */

test('recuperar: el código sale del personal, vale una vez, caduca y se bloquea tras 5 fallos', async () => {
  const owner = randomUUID(), fresh = randomUUID();
  for (const id of [owner, fresh]) await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  const phone = '0412-777-8899';
  const { code } = await as(owner)('club_signup', 'Rosa', 'Taller Rosa', phone, true);
  await add(S1, code, 'habituales', 'purchase');

  // Sin código emitido, ni con el teléfono bueno
  assert.deepEqual(await as(fresh)('club_recover', phone, '12345678'), { ok: false, error: 'BAD_CODE' });
  assert.equal(await as(fresh)('club_get_card', code), null);

  const { token, phone: shown } = await S1('club_issue_recovery', code, false);
  assert.match(token, /^\d{8}$/);
  assert.equal(shown, '04127778899');
  const { rows: stored } = await pool.query('select token_hash from club.recovery_codes where code = $1', [code]);
  assert.ok(!stored[0].token_hash.toString().includes(token), 'el código no se guarda en claro');

  // Teléfono ajeno o código malo: mismo mensaje
  assert.deepEqual(await as(fresh)('club_recover', '0412-000-0000', token), { ok: false, error: 'BAD_CODE' });
  assert.equal((await as(fresh)('club_recover', '+58 412 777 8899', token.replace(/\d$/, (d) => String((+d + 1) % 10)))).ok, false);
  // El código bueno funciona, aunque se escriba el teléfono de otra forma, y deja ver la tarjeta
  const ok = await as(fresh)('club_recover', '+58 (412) 777-8899', token);
  assert.equal(ok.ok, true);
  assert.equal(ok.customer.code, code);
  assert.equal(stampsOf(await as(fresh)('club_get_card', code), 'habituales'), 1);
  // Un solo uso
  const other = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [other]);
  assert.equal((await as(other)('club_recover', phone, token)).ok, false);
  assert.equal(await as(other)('club_get_card', code), null);
});

test('recuperar: tras 5 intentos fallidos el código queda anulado aunque luego se acierte', async () => {
  const owner = randomUUID(), thief = randomUUID();
  for (const id of [owner, thief]) await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  const { code } = await as(owner)('club_signup', 'Luis', 'Taller Luis', '0416-333-4444', true);
  const { token } = await S1('club_issue_recovery', code, false);
  const wrong = token === '00000000' ? '11111111' : '00000000';
  for (let i = 0; i < 5; i++) assert.equal((await as(thief)('club_recover', '04163334444', wrong)).ok, false);
  assert.equal((await as(thief)('club_recover', '04163334444', token)).ok, false, 'bloqueado');
  assert.equal(await as(thief)('club_get_card', code), null);
  const again = await S2('club_issue_recovery', code, false); // el personal puede emitir otro
  assert.equal((await as(thief)('club_recover', '04163334444', again.token)).ok, true);
});

test('recuperar: un código caducado no sirve', async () => {
  const owner = randomUUID(), fresh = randomUUID();
  for (const id of [owner, fresh]) await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  const { code } = await as(owner)('club_signup', 'Eva', 'Taller Eva', '0424-555-6677', true);
  const { token } = await S1('club_issue_recovery', code, false);
  await pool.query("update club.recovery_codes set expires_at = now() - interval '1 second' where code = $1", [code]);
  assert.equal((await as(fresh)('club_recover', '04245556677', token)).ok, false);
});

test('recuperar con "cerrar sesión en otros teléfonos": el teléfono perdido deja de ver la tarjeta', async () => {
  const lost = randomUUID(), fresh = randomUUID();
  for (const id of [lost, fresh]) await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  const { code } = await as(lost)('club_signup', 'Pedro', 'Taller Pedro', '0414-999-0001', true);
  const { token } = await S1('club_issue_recovery', code, true);
  assert.ok((await as(lost)('club_get_card', code)));
  assert.equal((await as(fresh)('club_recover', '04149990001', token)).ok, true);
  assert.equal(await as(lost)('club_get_card', code), null);
  assert.ok(await as(fresh)('club_get_card', code));
});

test('recuperar: sin revocar, los dos teléfonos ven la tarjeta; y "esta no es mi tarjeta" quita el vínculo', async () => {
  const a = randomUUID(), b = randomUUID();
  for (const id of [a, b]) await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]);
  const { code } = await as(a)('club_signup', 'Marta', 'Taller Marta', '0414-999-0002', true);
  const { token } = await S1('club_issue_recovery', code, false);
  await as(b)('club_recover', '04149990002', token);
  assert.ok(await as(a)('club_get_card', code)); assert.ok(await as(b)('club_get_card', code));
  await as(b)('club_unlink_device', code);
  assert.equal(await as(b)('club_get_card', code), null);
  assert.ok(await as(a)('club_get_card', code));
});

/* ------------------------------------------------------------------- ajustes */

test('ajustes: validación en el servidor y referencias sin distinguir mayúsculas', async () => {
  const bad = await A('club_save_config', { habituales: { goal: 99 }, mecanicos: { goal: 1, giftQty: 0, refs: [{ ref: 'A', label: '' }, { ref: 'a', label: '' }] } }).catch((e) => e);
  assert.equal(bad.message, 'INVALID');
  const errs = JSON.parse(bad.detail);
  assert.deepEqual(Object.keys(errs).sort(), ['habituales.goal', 'mecanicos.giftQty', 'mecanicos.goal', 'mecanicos.refs']);
  const cfg = await A('club_save_config', { habituales: { goal: 8 }, mecanicos: { goal: 4, giftQty: 6, refs: [{ ref: ' X-1 ', label: 'Uno' }] } });
  assert.deepEqual(cfg, { habituales: { goal: 8, sameDayRedeem: true }, tickets: { habituales: 'optional', mecanicos: 'required', series: false }, mecanicos: { goal: 4, giftQty: 6, refs: [{ ref: 'X-1', label: 'Uno' }] } });
  assert.deepEqual((await S1('club_get_config')).mecanicos.refs, [{ ref: 'X-1', label: 'Uno' }], 'el personal ve las referencias');
  assert.deepEqual((await as(phone1)('club_get_config')).mecanicos.refs, [], 'el cliente no');
  // Cambiar la meta no reescribe el pasado: lo guardado conserva sus sellos
  await A('club_save_config', { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
});

/* ---------------------------------------------------------- búsqueda y privacidad */

test('buscar: por nombre, código, teléfono; el % no es comodín; solo el personal', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const card = await as(uid)('club_signup', 'Zacarías Búsqueda', 'Taller Zeta', '0426-123-9876', true);
  const names = async (q) => (await S1('club_find_customers', q)).map((c) => c.name);
  assert.deepEqual(await names('zacarías'), ['Zacarías Búsqueda']);
  assert.deepEqual(await names(card.code.toLowerCase().replace(/-/g, ' ')), ['Zacarías Búsqueda']);
  assert.deepEqual(await names('123 9876'), ['Zacarías Búsqueda']);
  assert.deepEqual(await names('4261239876'), ['Zacarías Búsqueda']);
  assert.deepEqual(await names('%'), []);
  assert.ok((await names('')).length > 1);
  await rejects(as(uid)('club_find_customers', 'Zacarías'), 'NOT_STAFF');
});

test('actividad reciente: solo personal, con tarjeta y movimiento', async () => {
  const items = await S1('club_recent_events', 5);
  assert.ok(items.length > 0 && items.length <= 5);
  assert.ok(items[0].customer.name && items[0].event.type && items[0].event.ts);
  assert.ok(items[0].event.ts >= items.at(-1).event.ts);
});

test('borrar un cliente a su petición: solo administrador; desaparece con todos sus movimientos', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  await add(S1, code, 'habituales', 'purchase');
  await rejects(S1('club_admin_delete_customer', code), 'NOT_ADMIN');
  await A('club_admin_delete_customer', code);
  assert.equal(await S1('club_get_card', code), null);
  const { rows } = await pool.query('select count(*)::int n from club.events where code = $1', [code]);
  assert.equal(rows[0].n, 0);
  await rejects(A('club_admin_delete_customer', code), 'NOT_FOUND');
  const { rows: au } = await pool.query("select count(*)::int n from club.audit where action = 'customer_deleted' and code = $1", [code]);
  assert.equal(au[0].n, 1, 'queda constancia del borrado');
});

/* ------------------------------------------- las reglas del servidor = las de js/core.js */

test('mismas reglas que js/core.js (con comprobantes): 600 operaciones al azar dan el mismo resultado en ambos', async () => {
  const cfg = { habituales: { goal: 10 }, tickets: { habituales: 'optional', mecanicos: 'required', series: false },
    mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } };
  await A('club_save_config', cfg);
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  let local = makeCustomer({ name: 'X Y', business: 'B B', phone: '04140000000' }, code, 0);
  let t = 0;
  for (let i = 0; i < 600; i++) {
    const program = rnd() < 0.5 ? 'habituales' : 'mecanicos';
    const type = pick(program === 'mecanicos' ? ['purchase', 'purchase', 'purchase', 'redeem', 'void', 'access'] : ['purchase', 'purchase', 'purchase', 'purchase', 'redeem', 'void', 'access']);
    const params = { program, type, valid: rnd() < 0.8, giftRef: pick(['EMP-GR-01', 'emp-gr-01', 'NOPE', '']), active: rnd() < 0.6, note: '', ticket: pick(['1', '01', 'a-1', 'A-1', '2', '', 'x 3', 'bad!', '4', '5', '6']) };
    const id = op();
    let expected;
    try { expected = { customer: applyEvent(local, cfg, { ...params, id, now: ++t, staff: 'x' }) }; } catch (e) { expected = { error: e.code }; }
    let got;
    try { got = { customer: (await add(S1, code, program, type, { ...params, op: id })).customer }; } catch (e) { got = { error: e.message }; }
    assert.equal(got.error, expected.error, `op ${i}: ${JSON.stringify(params)}`);
    if (expected.customer) local = expected.customer;
    if (got.customer) {
      for (const p of ['habituales', 'mecanicos']) {
        const a = summarize(local, p, cfg), b = summarize(got.customer, p, cfg);
        assert.deepEqual([b.stamps, b.ready, b.redemptions, b.totalPurchases, b.access], [a.stamps, a.ready, a.redemptions, a.totalPurchases, a.access], `op ${i} ${p}`);
      }
    }
  }
  const final = await S1('club_get_card', code);
  assert.equal(final.events.length, local.events.length);
});

test('mismas reglas que js/core.js entre DOS tarjetas: 500 operaciones al azar con comprobantes compartidos', async () => {
  const cfg = { habituales: { goal: 10 }, tickets: { habituales: 'optional', mecanicos: 'required', series: false },
    mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } };
  await A('club_save_config', cfg);
  let seed = 777; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const codes = [await newCard(), await newCard()];
  const local = codes.map((c, i) => makeCustomer({ name: `X${i} Y`, business: 'B B', phone: `0414000000${i}` }, c, 0));
  let t = 0;
  const holder = (idx) => (series, ticket) => {
    const other = local[1 - idx];
    return ticketHolder(other, series, ticket);
  };
  for (let i = 0; i < 500; i++) {
    const idx = rnd() < 0.5 ? 0 : 1;
    const program = rnd() < 0.5 ? 'habituales' : 'mecanicos';
    const type = pick(program === 'mecanicos' ? ['purchase', 'purchase', 'purchase', 'redeem', 'void', 'access', 'access'] : ['purchase', 'purchase', 'purchase', 'purchase', 'redeem', 'void']);
    const params = { program, type, valid: rnd() < 0.85, giftRef: 'EMP-GR-01', active: rnd() < 0.7, note: '', ticket: pick(['11', '011', 'P-1', 'p-1', '12', '13', '14', '', 'bad!']) };
    const id = op();
    let expected;
    try { expected = { customer: applyEvent(local[idx], cfg, { ...params, id, now: ++t, staff: 'x', otherCard: holder(idx) }) }; } catch (e) { expected = { error: e.code }; }
    let got;
    try { got = { customer: (await add(S1, codes[idx], program, type, { ...params, op: id })).customer }; } catch (e) { got = { error: e.message }; }
    assert.equal(got.error, expected.error, `op ${i} (tarjeta ${idx}): ${JSON.stringify(params)}`);
    if (expected.customer) local[idx] = expected.customer;
    if (got.customer) {
      for (const p of ['habituales', 'mecanicos']) {
        const a = summarize(local[idx], p, cfg), b = summarize(got.customer, p, cfg);
        assert.deepEqual([b.stamps, b.ready, b.redemptions, b.totalPurchases, b.access], [a.stamps, a.ready, a.redemptions, a.totalPurchases, a.access], `op ${i} ${p}`);
      }
    }
  }
  const { rows } = await pool.query("select ticket, series, count(distinct code)::int n from club.tickets where code = any($1) group by 1, 2", [codes]);
  assert.ok(rows.every((r) => r.n === 1), 'ningún comprobante quedó en las dos tarjetas');
});

test('teléfono canónico: SQL y JavaScript dan lo mismo', async () => {
  for (const raw of ['0414-555-0101', '04145550101', '+58 414 555 0101', '584145550101', '4145550101', '(0212) 555 1234', '2125551234', '00584145550101', '+1 305 555 0100', '555-0101', '', '  0414 5550101 ']) {
    const { rows } = await pool.query('select club.canon_phone($1) as p', [raw]);
    assert.equal(rows[0].p, canonPhone(raw), JSON.stringify(raw));
  }
  assert.equal(canonPhone('0414-555-0101'), '584145550101');
});

test('los códigos de tarjeta usan solo el alfabeto sin letras confusas', async () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add((await pool.query('select club.new_code() c')).rows[0].c);
  assert.equal(seen.size, 200);
  for (const c of seen) assert.match(c, /^LUS-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/);
});

/* ------------------------------------------------------------------ comprobantes */

const newCard = async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  return (await signup(uid)).code;
};
const ticketRows = async (code) => (await pool.query('select program, series, ticket from club.tickets where code = $1 order by ticket', [code])).rows;

test('comprobante: dos empleados registran el mismo ticket con identificadores distintos → solo uno entra', async () => {
  const code = await newCard();
  const ok = await add(S1, code, 'habituales', 'purchase', { ticket: '5001' });
  assert.equal(ok.duplicate, false);
  // otro empleado, otra acción, mismo ticket escrito de otra forma
  for (const t of ['5001', ' 05001 ', '0005001']) {
    await assert.rejects(add(S2, code, 'habituales', 'purchase', { ticket: t }), (e) => e.message === 'DUPLICATE_TICKET' && e.code === 'P0001', t);
  }
  const { rows } = await pool.query("select count(*)::int n from club.events where code = $1 and type = 'purchase'", [code]);
  assert.equal(rows[0].n, 1);
  assert.deepEqual(await ticketRows(code), [{ program: 'habituales', series: '', ticket: '5001' }]);
  const err = await add(S2, code, 'habituales', 'purchase', { ticket: '5001' }).catch((e) => e);
  const info = JSON.parse(err.detail);
  assert.equal(info.by, 'Caja Uno'); assert.equal(info.type, 'purchase'); assert.ok(info.ts > 0);
});

test('comprobante: DOS ENVÍOS SIMULTÁNEOS con el mismo ticket → un sello y un rechazo', async () => {
  for (let round = 0; round < 5; round++) {
    const code = await newCard();
    const res = await Promise.allSettled([
      add(S1, code, 'habituales', 'purchase', { ticket: `SIM-${round}` }),
      add(S2, code, 'habituales', 'purchase', { ticket: `sim-${round}` }),
    ]);
    assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1, `ronda ${round}`);
    assert.equal(res.find((r) => r.status === 'rejected').reason.message, 'DUPLICATE_TICKET');
    const { rows } = await pool.query("select count(*)::int n from club.events where code = $1", [code]);
    assert.equal(rows[0].n, 1);
  }
  // muchos a la vez, desde las dos cajas, con el mismo ticket y distintos identificadores
  const code = await newCard();
  const many = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => add(i % 2 ? S1 : S2, code, 'habituales', 'purchase', { ticket: 'MANY-1' })));
  assert.equal(many.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(many.filter((r) => r.status === 'rejected').every((r) => r.reason.message === 'DUPLICATE_TICKET'));
  assert.equal((await ticketRows(code)).length, 1);
});

test('comprobante: lo garantiza la clave primaria, aunque se salte la función', async () => {
  const code = await newCard();
  const first = await add(S1, code, 'habituales', 'purchase', { ticket: 'PK-1' });
  assert.equal(first.duplicate, false);
  await assert.rejects(pool.query("insert into club.tickets (code, program, series, ticket, event_id) select code, program, series, ticket, event_id from club.tickets where code = $1", [code]), (e) => e.code === '23505');
  const ev = (await pool.query("select id from club.events where code = $1", [code])).rows[0].id;
  await assert.rejects(pool.query("select club.claim_ticket($1, 'habituales', '', 'PK-1', $2)", [code, ev]), /DUPLICATE_TICKET/);
});

test('comprobante: es obligatorio en Mecánicos, opcional en Habituales y se valida el formato', async () => {
  const code = await newCard();
  await add(S1, code, 'mecanicos', 'access', { active: true });
  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: '' }), 'TICKET_REQUIRED');
  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: 'no vale!' }), 'BAD_TICKET');
  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: '-1' }), 'BAD_TICKET');
  await rejects(add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: 'X'.repeat(31) }), 'BAD_TICKET');
  assert.equal(stampsOf((await add(S1, code, 'habituales', 'purchase', { ticket: '' })).customer, 'habituales'), 1);
  assert.deepEqual(await ticketRows(code), [], 'sin ticket no se reserva nada');
});

const MEC_CFG = { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } };
const eventsWith = async (ticket) => (await pool.query("select distinct code from club.tickets where ticket = $1", [ticket])).rows.map((r) => r.code);

test('comprobante: en la misma tarjeta cuenta una vez en Habituales y una en Mecánicos; en OTRA tarjeta se rechaza', async () => {
  const a = await newCard(), b = await newCard();
  await add(S1, a, 'mecanicos', 'access', { active: true });
  await add(S1, a, 'habituales', 'purchase', { ticket: '777' });
  await add(S1, a, 'mecanicos', 'purchase', { valid: true, ticket: '777' });
  await rejects(add(S2, a, 'habituales', 'purchase', { ticket: '777' }), 'DUPLICATE_TICKET');
  await rejects(add(S2, a, 'mecanicos', 'purchase', { valid: true, ticket: '777' }), 'DUPLICATE_TICKET');
  // Otra tarjeta: el primer registro gana, venga el comprobante escrito como venga, en el club que sea
  await add(S1, b, 'mecanicos', 'access', { active: true });
  for (const [program, t] of [['habituales', '777'], ['habituales', ' 0777 '], ['mecanicos', '777']]) {
    const err = await add(S2, b, program, 'purchase', { valid: true, ticket: t }).catch((e) => e);
    assert.equal(err.message, 'TICKET_OTHER_CARD', `${program} ${t}`);
    assert.equal(err.code, 'P0001');
    const info = JSON.parse(err.detail);
    assert.equal(info.by, 'Caja Uno'); assert.equal(info.name, 'Cliente Prueba'); assert.ok(info.ts > 0);
  }
  assert.equal((await pool.query('select count(*)::int n from club.events where code = $1', [b])).rows[0].n, 1, 'solo la activación: nada de la compra rechazada');
  assert.deepEqual(await eventsWith('777'), [a]);
  // el cliente de la otra tarjeta no lo ve reflejado
  assert.equal(stampsOf(await S1('club_get_card', b), 'habituales'), 0);
});

test('comprobante: el mismo ticket enviado a la vez a DOS TARJETAS solo se registra en una', async () => {
  for (let round = 0; round < 8; round++) {
    const a = await newCard(), b = await newCard();
    const res = await Promise.allSettled([
      add(S1, a, 'habituales', 'purchase', { ticket: `RACE-${round}` }),
      add(S2, b, 'habituales', 'purchase', { ticket: ` race-${round}` }),
    ]);
    const ok = res.filter((r) => r.status === 'fulfilled'), bad = res.filter((r) => r.status === 'rejected');
    assert.equal(ok.length, 1, `ronda ${round}: una sola tarjeta lo registra`);
    assert.equal(bad[0].reason.message, 'TICKET_OTHER_CARD', `ronda ${round}`);
    const holders = await eventsWith(`RACE-${round}`);
    assert.equal(holders.length, 1);
    const stamps = [a, b].map(() => 0);
    for (const [i, c] of [a, b].entries()) stamps[i] = (await pool.query("select count(*)::int n from club.events where code = $1 and type = 'purchase'", [c])).rows[0].n;
    assert.deepEqual(stamps.sort(), [0, 1], `ronda ${round}: un sello en total`);
  }
  // muchas tarjetas y muchas cajas a la vez con el mismo ticket
  const cards = await Promise.all(Array.from({ length: 12 }, newCard));
  const many = await Promise.allSettled(cards.map((c, i) => add(i % 2 ? S1 : S2, c, 'habituales', 'purchase', { ticket: 'RACE-MANY' })));
  assert.equal(many.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(many.filter((r) => r.status === 'rejected').every((r) => r.reason.message === 'TICKET_OTHER_CARD'));
  assert.equal((await eventsWith('RACE-MANY')).length, 1);
  const { rows } = await pool.query("select count(*)::int n from club.events where code = any($1) and type = 'purchase'", [cards]);
  assert.equal(rows[0].n, 1);
});

test('comprobante: cuenta en los dos clubes de la tarjeta correcta, aunque otra tarjeta compita a la vez', async () => {
  await A('club_save_config', MEC_CFG);
  const seen = new Set();
  for (let round = 0; round < 8; round++) {
    const a = await newCard(), b = await newCard();
    await add(S1, a, 'mecanicos', 'access', { active: true });
    await add(S1, b, 'mecanicos', 'access', { active: true });
    const t = `BOTH-${round}`;
    const res = await Promise.allSettled([
      add(S1, a, 'habituales', 'purchase', { ticket: t }),
      add(S2, a, 'mecanicos', 'purchase', { valid: true, ticket: t }),
      add(S2, b, 'habituales', 'purchase', { ticket: t }),
      add(S1, b, 'mecanicos', 'purchase', { valid: true, ticket: t }),
    ]);
    const holders = await eventsWith(t);
    assert.equal(holders.length, 1, `ronda ${round}: una sola tarjeta`);
    const winner = holders[0], loser = winner === a ? b : a;
    seen.add(winner === a ? 'a' : 'b');
    // la tarjeta ganadora suma en sus DOS clubes; la otra no suma nada
    const card = await S1('club_get_card', winner);
    assert.equal(stampsOf(card, 'habituales'), 1, `ronda ${round}: Habituales de la ganadora`);
    assert.equal(stampsOf(card, 'mecanicos'), 1, `ronda ${round}: Mecánicos de la ganadora`);
    const lost = await S1('club_get_card', loser);
    assert.equal(stampsOf(lost, 'habituales') + stampsOf(lost, 'mecanicos'), 0, `ronda ${round}: la perdedora queda en cero`);
    assert.equal(res.filter((r) => r.status === 'fulfilled').length, 2);
    assert.ok(res.filter((r) => r.status === 'rejected').every((r) => r.reason.message === 'TICKET_OTHER_CARD'));
    assert.equal((await ticketRows(winner)).length, 2);
    assert.equal((await ticketRows(loser)).length, 0);
  }
  assert.ok(seen.size >= 1);
});

test('comprobante: la restricción de la base de datos lo impide aunque se salte la función', async () => {
  const a = await newCard(), b = await newCard();
  await add(S1, a, 'habituales', 'purchase', { ticket: 'EXC-1' });
  await add(S1, b, 'habituales', 'purchase', { ticket: 'EXC-2' });
  const evB = (await pool.query("select id from club.events where code = $1 and type = 'purchase'", [b])).rows[0].id;
  // la tarjeta B intenta reservar el comprobante de A, en cualquiera de los dos clubes
  for (const program of ['habituales', 'mecanicos']) {
    await assert.rejects(pool.query("insert into club.tickets (code, program, series, ticket, event_id) values ($1, $2, '', 'EXC-1', $3)", [b, program, evB]), (e) => e.code === '23505' || e.code === '23P01', program);
  }
  await assert.rejects(pool.query("update club.tickets set ticket = 'EXC-1' where code = $1", [b]), (e) => e.code === '23P01');
  await assert.rejects(pool.query("select club.claim_ticket($1, 'mecanicos', '', 'EXC-1', $2)", [b, evB]), /TICKET_OTHER_CARD/);
  assert.deepEqual(await eventsWith('EXC-1'), [a]);
  // la misma tarjeta sí puede tenerlo en su otro club (esa fila no choca)
  const evA = (await pool.query("select id from club.events where code = $1 and type = 'purchase'", [a])).rows[0].id;
  await pool.query("insert into club.tickets (code, program, series, ticket, event_id) values ($1, 'mecanicos', '', 'EXC-1', $2)", [a, evA]);
  await pool.query("delete from club.tickets where code = $1 and program = 'mecanicos'", [a]);
});

test('comprobante: anular libera solo su fila; la otra del mismo cliente sigue reservándolo frente a otras tarjetas', async () => {
  const a = await newCard(), b = await newCard();
  await add(S1, a, 'mecanicos', 'access', { active: true });
  await add(S1, a, 'habituales', 'purchase', { ticket: '888' });
  await add(S1, a, 'mecanicos', 'purchase', { valid: true, ticket: '888' });
  await add(S1, a, 'habituales', 'void');                                          // se libera la fila de Habituales
  await rejects(add(S2, b, 'habituales', 'purchase', { ticket: '888' }), 'TICKET_OTHER_CARD');   // Mecánicos de A lo sigue teniendo
  assert.deepEqual((await ticketRows(a)).map((r) => r.program), ['mecanicos']);
  await add(S1, a, 'mecanicos', 'void');                                           // ya no lo tiene nadie
  assert.equal(stampsOf((await add(S2, b, 'habituales', 'purchase', { ticket: '888' })).customer, 'habituales'), 1);
  await rejects(add(S1, a, 'habituales', 'purchase', { ticket: '888' }), 'TICKET_OTHER_CARD');   // ahora lo tiene B
});

test('comprobante: con serie o caja, la misma serie y número solo vale para una tarjeta', async () => {
  const a = await newCard(), b = await newCard();
  await A('club_save_config', { ...MEC_CFG, tickets: { habituales: 'optional', mecanicos: 'required', series: true } });
  try {
    await add(S1, a, 'habituales', 'purchase', { ticket: '70', series: 'caja1' });
    assert.equal((await add(S2, b, 'habituales', 'purchase', { ticket: '70', series: 'caja2' })).duplicate, false, 'mismo número, otra caja, otra tarjeta');
    await rejects(add(S2, b, 'habituales', 'purchase', { ticket: '070', series: ' CAJA1 ' }), 'TICKET_OTHER_CARD');
    const c = await newCard(), d = await newCard();
    const res = await Promise.allSettled([
      add(S1, c, 'habituales', 'purchase', { ticket: '71', series: 'z' }), add(S2, d, 'habituales', 'purchase', { ticket: '71', series: 'Z' })]);
    assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(res.find((x) => x.status === 'rejected').reason.message, 'TICKET_OTHER_CARD');
  } finally {
    await A('club_save_config', { ...MEC_CFG, tickets: { habituales: 'optional', mecanicos: 'required', series: false } });
  }
});

test('comprobante: repetir en otra tarjeta el ticket de un canje de Mecánicos no entrega premio ni suma sello', async () => {
  await A('club_save_config', MEC_CFG);
  const a = await newCard(), b = await newCard();
  for (const c of [a, b]) await add(S1, c, 'mecanicos', 'access', { active: true });
  for (let i = 1; i <= 5; i++) { await add(S1, a, 'mecanicos', 'purchase', { valid: true, ticket: `XR${i}` }); await add(S1, b, 'mecanicos', 'purchase', { valid: true, ticket: `XQ${i}` }); }
  await add(S1, a, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'XR6' });
  // B está completa y quiere canjear con el ticket del canje de A: no
  await rejects(add(S2, b, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'xr6' }), 'TICKET_OTHER_CARD');
  assert.equal(stampsOf(await S1('club_get_card', b), 'mecanicos'), 5, 'B conserva su premio pendiente, sin entregarlo');
  assert.equal((await pool.query("select count(*)::int n from club.events where code = $1 and type = 'redeem'", [b])).rows[0].n, 0);
  // y A, ya en cero, tampoco suma el sello 1 del ciclo siguiente con ese ticket, ni lo usa otra tarjeta
  await rejects(add(S2, a, 'mecanicos', 'purchase', { valid: true, ticket: 'XR6' }), 'DUPLICATE_TICKET');
  assert.equal(stampsOf(await S1('club_get_card', a), 'mecanicos'), 0);
  // y canjear a la vez desde dos tarjetas con el mismo ticket nuevo: solo una se lleva el premio
  const c = await newCard(); await add(S1, c, 'mecanicos', 'access', { active: true });
  for (let i = 1; i <= 5; i++) await add(S1, c, 'mecanicos', 'purchase', { valid: true, ticket: `XC${i}` });
  const res = await Promise.allSettled([
    add(S1, b, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'XR-NEW' }),
    add(S2, c, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'XR-NEW' }),
  ]);
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(res.find((x) => x.status === 'rejected').reason.message, 'TICKET_OTHER_CARD');
  const redeemed = (await pool.query("select count(*)::int n from club.events where code = any($1) and type = 'redeem'", [[b, c]])).rows[0].n;
  assert.equal(redeemed, 1, 'un solo premio entregado');
});

test('comprobante: repetir el ticket del canje no entrega otro premio ni suma un sello al ciclo siguiente', async () => {
  await A('club_save_config', { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
  const code = await newCard();
  await add(S1, code, 'mecanicos', 'access', { active: true });
  for (let i = 1; i <= 5; i++) await add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: `C${i}` });
  const redeemOp = op();
  const r = await add(S1, code, 'mecanicos', 'redeem', { op: redeemOp, valid: true, giftRef: 'EMP-GR-01', ticket: 'C6' });
  assert.equal(stampsOf(r.customer, 'mecanicos'), 0);
  const redeems = async () => (await pool.query("select count(*)::int n from club.events where code = $1 and type = 'redeem' and program = 'mecanicos'", [code])).rows[0].n;
  assert.equal(await redeems(), 1);

  // el mismo ticket como compra, desde la otra caja: no suma el sello 1 del ciclo siguiente
  await rejects(add(S2, code, 'mecanicos', 'purchase', { valid: true, ticket: 'c6' }), 'DUPLICATE_TICKET');
  assert.equal(stampsOf(await S1('club_get_card', code), 'mecanicos'), 0);
  // el mismo ticket como canje con otro identificador (tarjeta aún en cero): rechazado
  await rejects(add(S2, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'C6' }), 'DUPLICATE_TICKET');
  // reintento real (mismo identificador): no hace nada
  const again = await add(S1, code, 'mecanicos', 'redeem', { op: redeemOp, valid: true, giftRef: 'EMP-GR-01', ticket: 'C6' });
  assert.equal(again.duplicate, true);
  assert.equal(await redeems(), 1);

  // al volver a completar la tarjeta, ese ticket tampoco sirve para un segundo premio
  for (let i = 7; i <= 11; i++) await add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: `C${i}` });
  await rejects(add(S2, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'C6' }), 'DUPLICATE_TICKET');
  await rejects(add(S2, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: '' }), 'TICKET_REQUIRED');
  assert.equal(await redeems(), 1);
  assert.equal(stampsOf(await S1('club_get_card', code), 'mecanicos'), 5, 'el premio sigue pendiente, sin entregarse dos veces');

  // simultáneo: dos cajas entregan el segundo premio con el mismo ticket nuevo → solo una
  const res = await Promise.allSettled([
    add(S1, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'C12' }),
    add(S2, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'C12' }),
  ]);
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(await redeems(), 2);
  assert.equal(stampsOf(await S1('club_get_card', code), 'mecanicos'), 0);
});

test('comprobante: anular libera el ticket; anular un canje devuelve el premio y libera su ticket', async () => {
  const code = await newCard();
  await add(S1, code, 'habituales', 'purchase', { ticket: 'V-1' });
  await rejects(add(S2, code, 'habituales', 'purchase', { ticket: 'V-1' }), 'DUPLICATE_TICKET');
  await add(S1, code, 'habituales', 'void');
  assert.deepEqual(await ticketRows(code), []);
  assert.equal(stampsOf((await add(S2, code, 'habituales', 'purchase', { ticket: 'V-1' })).customer, 'habituales'), 1);

  await add(S1, code, 'mecanicos', 'access', { active: true });
  for (let i = 1; i <= 5; i++) await add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: `VM${i}` });
  await add(S1, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'VM6' });
  await add(S1, code, 'mecanicos', 'void');                                   // se anula el canje
  assert.equal(stampsOf(await S1('club_get_card', code), 'mecanicos'), 5);
  assert.equal(stampsOf((await add(S2, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01', ticket: 'VM6' })).customer, 'mecanicos'), 0);
});

test('comprobante: con serie o caja el número solo es único dentro de su serie', async () => {
  const code = await newCard();
  await A('club_save_config', { habituales: { goal: 10 }, tickets: { habituales: 'optional', mecanicos: 'required', series: true },
    mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
  try {
    assert.equal((await as(phone1)('club_get_config')).tickets.series, true, 'la interfaz sabe que hay que pedir la serie');
    await add(S1, code, 'habituales', 'purchase', { ticket: '50', series: 'caja1' });
    assert.equal((await add(S2, code, 'habituales', 'purchase', { ticket: '50', series: ' CAJA2 ' })).duplicate, false, 'mismo número, otra caja');
    await rejects(add(S2, code, 'habituales', 'purchase', { ticket: '050', series: 'Caja1' }), 'DUPLICATE_TICKET');
    await rejects(add(S2, code, 'habituales', 'purchase', { ticket: '51', series: '' }), 'SERIES_REQUIRED');
    await rejects(add(S2, code, 'habituales', 'purchase', { ticket: '51', series: 'a b?' }), 'BAD_SERIES');
    const res = await Promise.allSettled([
      add(S1, code, 'habituales', 'purchase', { ticket: '60', series: 'A' }), add(S2, code, 'habituales', 'purchase', { ticket: '60', series: 'a' })]);
    assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
    const ev = (await S1('club_get_card', code)).events[0];
    assert.deepEqual([ev.ticket, ev.series], ['50', 'CAJA1']);
    assert.equal((await as(phone1)('club_get_config')).tickets.series, true);
  } finally {
    await A('club_save_config', { habituales: { goal: 10 }, tickets: { habituales: 'optional', mecanicos: 'required', series: false },
      mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
  }
});

test('comprobante: el cliente no ve los comprobantes; el personal sí; ajustes solo del administrador', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const { code } = await signup(uid);
  await add(S1, code, 'habituales', 'purchase', { ticket: 'PRIV-1' });
  const mine = (await as(uid)('club_get_card', code)).events[0];
  assert.equal(mine.ticket, undefined);
  assert.equal((await S1('club_get_card', code)).events[0].ticket, 'PRIV-1');
  await rejects(S1('club_save_config', { habituales: { goal: 10 }, tickets: { habituales: 'off', mecanicos: 'off', series: false }, mecanicos: { goal: 5, giftQty: 5, refs: [] } }), 'NOT_ADMIN');
  const bad = await A('club_save_config', { habituales: { goal: 10 }, tickets: { habituales: 'siempre', mecanicos: 'off', series: 'si' }, mecanicos: { goal: 5, giftQty: 5, refs: [] } }).catch((e) => e);
  assert.deepEqual(Object.keys(JSON.parse(bad.detail)).sort(), ['tickets.habituales', 'tickets.series']);
});

test('comprobante: con el modo apagado no se pide ni se reserva nada', async () => {
  const cfgOf = (m) => ({ habituales: { goal: 10 }, tickets: { habituales: 'off', mecanicos: m, series: false }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
  await A('club_save_config', cfgOf('off'));
  try {
    const code = await newCard();
    await add(S1, code, 'mecanicos', 'access', { active: true });
    await add(S1, code, 'mecanicos', 'purchase', { valid: true, ticket: '' });
    await add(S2, code, 'mecanicos', 'purchase', { valid: true, ticket: '' });
    await add(S2, code, 'habituales', 'purchase', { ticket: 'X1' });
    await add(S1, code, 'habituales', 'purchase', { ticket: 'X1' });          // apagado: no se compara
    assert.deepEqual(await ticketRows(code), []);
    assert.equal(stampsOf(await S1('club_get_card', code), 'habituales'), 2);
  } finally {
    await A('club_save_config', { habituales: { goal: 10 }, tickets: { habituales: 'optional', mecanicos: 'required', series: false }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
  }
});

/* ------------------------------------------------ café: undécima visita, sin gastar sello */

// Los movimientos son inmutables a propósito; para simular «ayer» una prueba los atrasa como superusuario
// (sin disparadores), igual que haría un administrador de la base con un respaldo.
async function backdate(code, days = 1) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local session_replication_role = replica');
    await c.query('update club.events set ts = ts - make_interval(days => $2) where code = $1', [code, days]);
    await c.query('commit');
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
const setSameDay = (on) => pool.query('update club.config set habituales_same_day_redeem = $1', [on]);
const countRedeems = async (code, program = 'habituales') => (await pool.query("select count(*)::int n from club.events where code = $1 and type = 'redeem' and program = $2", [code, program])).rows[0].n;
const tenStamps = async (code) => { for (let i = 0; i < 10; i++) await add(S1, code, 'habituales', 'purchase'); };

test('café: el décimo sello lo desbloquea, pero no se entrega en la misma operación ni el mismo día', async () => {
  await setSameDay(false);
  try {
    const code = await newCard();
    for (let i = 0; i < 9; i++) await add(S1, code, 'habituales', 'purchase');
    await rejects(add(S1, code, 'habituales', 'redeem'), 'NOT_READY');
    const tenth = await add(S1, code, 'habituales', 'purchase');
    assert.equal(stampsOf(tenth.customer, 'habituales'), 10, 'el décimo sello desbloquea el café');
    await rejects(add(S1, code, 'habituales', 'redeem'), 'SAME_VISIT');
    await rejects(add(S2, code, 'habituales', 'redeem'), 'SAME_VISIT');
    assert.equal(await countRedeems(code), 0);
    assert.equal(stampsOf(await S1('club_get_card', code), 'habituales'), 10, 'el premio sigue disponible');
  } finally { await setSameDay(true); }
});

test('café: en la undécima visita (otro día) se entrega, no suma sello y la tarjeta vuelve a cero', async () => {
  await setSameDay(false);
  try {
    const code = await newCard();
    await tenStamps(code);
    await backdate(code, 1);                                       // el último sello fue ayer
    const redeemOp = op();
    const r = await add(S2, code, 'habituales', 'redeem', { op: redeemOp });
    const ev = r.customer.events.find((e) => e.id === redeemOp);
    assert.deepEqual([ev.type, ev.consumedPurchase, ev.afterStamps ?? ev.after?.stamps], ['redeem', true, 0]);
    assert.equal(stampsOf(r.customer, 'habituales'), 0);
    assert.equal(summarize(r.customer, 'habituales', DEFAULT_CONFIG_FOR_TESTS).redemptions, 1);
    // un reintento con el mismo identificador no entrega otro café
    const again = await add(S2, code, 'habituales', 'redeem', { op: redeemOp });
    assert.equal(await countRedeems(code), 1);
    assert.equal(stampsOf(again.customer, 'habituales'), 0);
    // sin sellos no queda café que entregar
    await rejects(add(S1, code, 'habituales', 'redeem'), 'NOT_READY');
    // y la compra siguiente es el sello 1 del ciclo nuevo (la del canje no sumó)
    assert.equal(stampsOf((await add(S1, code, 'habituales', 'purchase')).customer, 'habituales'), 1);
  } finally { await setSameDay(true); }
});

test('café: el día cambia a las 00:00 de Caracas, no en UTC', async () => {
  await setSameDay(false);
  try {
    const code = await newCard();
    await tenStamps(code);
    // último sello a las 23:30 de ayer en Caracas → hoy ya es otra visita
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local session_replication_role = replica');
      await c.query("update club.events set ts = (((now() at time zone 'America/Caracas')::date - 1)::timestamp + interval '23 hours 30 minutes') at time zone 'America/Caracas' where code = $1", [code]);
      await c.query('commit');
    } finally { c.release(); }
    assert.equal(stampsOf((await add(S1, code, 'habituales', 'redeem')).customer, 'habituales'), 0);
    // y con el último sello hoy a las 00:01 en Caracas, aún es la misma visita
    const code2 = await newCard();
    await tenStamps(code2);
    const c2 = await pool.connect();
    try {
      await c2.query('begin'); await c2.query('set local session_replication_role = replica');
      await c2.query("update club.events set ts = ((now() at time zone 'America/Caracas')::date::timestamp + interval '1 minute') at time zone 'America/Caracas' where code = $1", [code2]);
      await c2.query('commit');
    } finally { c2.release(); }
    const nowCaracas = (await pool.query("select (now() at time zone 'America/Caracas')::time >= time '00:01' as late")).rows[0].late;
    if (nowCaracas) await rejects(add(S1, code2, 'habituales', 'redeem'), 'SAME_VISIT');
  } finally { await setSameDay(true); }
});

test('café: con el permiso de Ajustes puede entregarse el mismo día (y solo el administrador lo cambia)', async () => {
  const cfgBase = { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } };
  await rejects(S1('club_save_config', { ...cfgBase, habituales: { goal: 10, sameDayRedeem: false } }), 'NOT_ADMIN');
  const bad = await A('club_save_config', { ...cfgBase, habituales: { goal: 10, sameDayRedeem: 'si' } }).catch((e) => e);
  assert.equal(bad.message, 'INVALID');
  assert.deepEqual(Object.keys(JSON.parse(bad.detail)), ['habituales.sameDayRedeem']);
  try {
    const off = await A('club_save_config', { ...cfgBase, habituales: { goal: 10, sameDayRedeem: false } });
    assert.equal(off.habituales.sameDayRedeem, false);
    assert.equal((await call('anon', null, 'club_get_config')).habituales.sameDayRedeem, false, 'se publica en la configuración');
    assert.deepEqual([off.habituales.goal, off.mecanicos.goal, off.mecanicos.giftQty, off.mecanicos.refs.length], [10, 5, 5, 1], 'metas y premios no cambian');
    const code = await newCard();
    await tenStamps(code);
    await rejects(add(S1, code, 'habituales', 'redeem'), 'SAME_VISIT');
    const on = await A('club_save_config', { ...cfgBase, habituales: { goal: 10, sameDayRedeem: true } });
    assert.equal(on.habituales.sameDayRedeem, true);
    assert.equal(stampsOf((await add(S1, code, 'habituales', 'redeem')).customer, 'habituales'), 0);
    // si no se envía la clave, se conserva el valor actual
    const kept = await A('club_save_config', { ...cfgBase });
    assert.equal(kept.habituales.sameDayRedeem, true);
  } finally { await setSameDay(true); }
});

test('café: el comprobante de la undécima visita no se repite ni entrega otro café ni suma al ciclo nuevo', async () => {
  await setSameDay(false);
  const cfgT = (h) => ({ habituales: { goal: 10 }, tickets: { habituales: h, mecanicos: 'required', series: false }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
  await A('club_save_config', cfgT('required'));
  try {
    const code = await newCard();
    for (let i = 1; i <= 10; i++) await add(S1, code, 'habituales', 'purchase', { ticket: `HK${i}` });
    await backdate(code, 1);
    await rejects(add(S1, code, 'habituales', 'redeem', { ticket: '' }), 'TICKET_REQUIRED');
    await rejects(add(S1, code, 'habituales', 'redeem', { ticket: 'hk3' }), 'DUPLICATE_TICKET');
    assert.equal(await countRedeems(code), 0);
    await add(S1, code, 'habituales', 'redeem', { ticket: 'HK11' });
    assert.equal(await countRedeems(code), 1);
    assert.deepEqual((await ticketRows(code)).filter((t) => t.ticket === 'HK11').length, 1, 'el comprobante quedó reservado a esta tarjeta');
    // repetirlo, como compra o como canje, con otro empleado y otro identificador
    await rejects(add(S2, code, 'habituales', 'purchase', { ticket: 'hk11' }), 'DUPLICATE_TICKET');
    await rejects(add(S2, code, 'habituales', 'redeem', { ticket: 'HK11' }), 'DUPLICATE_TICKET');
    await rejects(add(S2, code, 'habituales', 'redeem', { ticket: 'HK12' }), 'NOT_READY');
    assert.equal(stampsOf(await S1('club_get_card', code), 'habituales'), 0, 'no sumó sello al ciclo nuevo');
    assert.equal(await countRedeems(code), 1);
  } finally {
    await A('club_save_config', cfgT('optional'));
    await setSameDay(true);
  }
});

test('café: dos empleados con el mismo comprobante al mismo tiempo → un solo café', async () => {
  await setSameDay(false);
  const cfgT = (h) => ({ habituales: { goal: 10 }, tickets: { habituales: h, mecanicos: 'required', series: false }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-GR-01', label: 'Empacadura portafiltro grupo' }] } });
  await A('club_save_config', cfgT('optional'));
  try {
    // misma tarjeta, identificadores distintos
    const code = await newCard();
    await tenStamps(code); await backdate(code, 1);
    const same = await Promise.allSettled([
      add(S1, code, 'habituales', 'redeem', { ticket: 'CC-1' }),
      add(S2, code, 'habituales', 'redeem', { ticket: 'CC-1' }),
    ]);
    assert.equal(same.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await countRedeems(code), 1);
    // dos tarjetas listas con el mismo comprobante: solo una lo recibe
    const [a, b] = [await newCard(), await newCard()];
    for (const c of [a, b]) { await tenStamps(c); await backdate(c, 1); }
    const two = await Promise.allSettled([
      add(S1, a, 'habituales', 'redeem', { ticket: 'CC-2' }),
      add(S2, b, 'habituales', 'redeem', { ticket: 'CC-2' }),
    ]);
    assert.equal(two.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await countRedeems(a)) + (await countRedeems(b)), 1);
    const loser = two[0].status === 'rejected' ? a : b;
    assert.equal(stampsOf(await S1('club_get_card', loser), 'habituales'), 10, 'la tarjeta rechazada conserva su café');
  } finally { await setSameDay(true); }
});

test('Mecánicos: la sexta compra válida entrega las cinco empacaduras, sin regla de día y sin sumar al ciclo nuevo', async () => {
  const code = await newCard();
  await add(S1, code, 'mecanicos', 'access', { active: true });
  for (let i = 0; i < 5; i++) await add(S1, code, 'mecanicos', 'purchase', { valid: true });
  await rejects(add(S1, code, 'mecanicos', 'redeem', { valid: false, giftRef: 'EMP-GR-01' }), 'INVALID_PURCHASE');
  const r = await add(S2, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01' });   // el mismo día
  assert.equal(stampsOf(r.customer, 'mecanicos'), 0);
  assert.equal(summarize(r.customer, 'mecanicos', DEFAULT_CONFIG_FOR_TESTS).redemptions, 1);
  assert.equal(stampsOf((await add(S1, code, 'mecanicos', 'purchase', { valid: true })).customer, 'mecanicos'), 1, 'la compra siguiente es el sello 1');
});

/* ------------------------------------------- el cliente no recibe referencias internas */

test('privacidad: ninguna respuesta destinada al cliente trae la referencia de empacadura; el personal sí', async () => {
  const uid = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [uid]);
  const phone = newPhone();
  const { code } = await as(uid)('club_signup', 'Cliente Referencias', 'Taller Ref', phone, true);
  await add(S1, code, 'mecanicos', 'access', { active: true });
  for (let i = 0; i < 5; i++) await add(S1, code, 'mecanicos', 'purchase', { valid: true });
  await add(S1, code, 'mecanicos', 'redeem', { valid: true, giftRef: 'EMP-GR-01' });
  const leaks = (v) => /giftRef|giftLabel|EMP-GR-01|Empacadura portafiltro grupo/i.test(JSON.stringify(v));
  const mine = await as(uid)('club_get_card', code);
  const redeem = mine.events.find((e) => e.type === 'redeem');
  assert.equal(redeem.giftQty, 5, 'el cliente sí ve cuántas empacaduras recibió');
  assert.equal(leaks(mine), false, 'club_get_card');
  assert.equal(leaks(await as(uid)('club_my_cards')), false, 'club_my_cards');
  // recuperación desde otro teléfono
  const fresh = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [fresh]);
  const { token } = await S1('club_issue_recovery', code, false);
  const rec = await as(fresh)('club_recover', phone, token);
  assert.equal(rec.ok, true);
  assert.equal(leaks(rec), false, 'club_recover');
  // la configuración pública tampoco las trae
  assert.equal(leaks(await call('anon', null, 'club_get_config')), false, 'club_get_config anónimo');
  assert.equal(leaks(await as(uid)('club_get_config')), false, 'club_get_config del cliente');
  // el personal conserva la referencia en la tarjeta y en la configuración
  const staffCard = await S1('club_get_card', code);
  assert.equal(staffCard.events.find((e) => e.type === 'redeem').giftRef, 'EMP-GR-01');
  assert.ok(leaks(await S1('club_get_config')), 'el personal ve las referencias autorizadas');
  assert.ok(leaks(await S1('club_find_customers', code)), 'la búsqueda del personal trae la tarjeta completa');
});

/* ---- café en la undécima compra: también el mismo día, siempre con un comprobante distinto y válido */

test('café (mismo día): sin comprobante no se entrega; con el del décimo sello o el de otra tarjeta tampoco; con uno distinto sí', async () => {
  assert.equal((await pool.query("select column_default from information_schema.columns where table_schema = 'club' and table_name = 'config' and column_name = 'habituales_same_day_redeem'")).rows[0].column_default, 'true', 'el valor por defecto ya no exige otro día');
  await setSameDay(true);
  const code = await newCard(); const other = await newCard();
  for (let i = 1; i <= 10; i++) await add(S1, code, 'habituales', 'purchase', { ticket: `ZC-A${i}` });
  await add(S1, other, 'habituales', 'purchase', { ticket: 'ZC-9001' });
  const tenth = await S1('club_get_card', code);
  assert.equal(stampsOf(tenth, 'habituales'), 10);
  const redeems = () => countRedeems(code);
  await rejects(add(S1, code, 'habituales', 'redeem', { ticket: '' }), 'TICKET_REQUIRED');
  await rejects(add(S1, code, 'habituales', 'redeem', { ticket: '   ' }), 'TICKET_REQUIRED');
  await rejects(add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-A10' }), 'DUPLICATE_TICKET');
  await rejects(add(S2, code, 'habituales', 'redeem', { ticket: ' zc-a10 ' }), 'DUPLICATE_TICKET');
  await rejects(add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-9001' }), 'TICKET_OTHER_CARD');
  await rejects(add(S1, code, 'habituales', 'redeem', { ticket: 'mal!' }), 'BAD_TICKET');
  assert.equal(await redeems(), 0, 'ningún intento fallido entrega el café');
  assert.equal(stampsOf(await S1('club_get_card', code), 'habituales'), 10, 'el premio sigue disponible');
  const done = (await add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-A11', op: 'opCAFE11MISMODIA' })).customer;
  assert.equal(stampsOf(done, 'habituales'), 0, 'la tarjeta vuelve a cero');
  const ev = done.events.find((e) => e.type === 'redeem');
  assert.deepEqual([ev.consumedPurchase, ev.after.stamps, ev.ticket], [true, 0, 'ZC-A11']);
  // reintento del mismo canje y comprobante repetido: ni otro café ni sello en el ciclo nuevo
  const again = await add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-A11', op: 'opCAFE11MISMODIA' });
  assert.equal(again.duplicate, true);
  await rejects(add(S2, code, 'habituales', 'redeem', { ticket: 'ZC-A11' }), 'DUPLICATE_TICKET');
  await rejects(add(S2, code, 'habituales', 'purchase', { ticket: 'ZC-A11' }), 'DUPLICATE_TICKET');
  await rejects(add(S2, code, 'habituales', 'redeem', { ticket: 'ZC-A12' }), 'NOT_READY');
  assert.equal(await redeems(), 1);
  assert.equal(stampsOf(await S1('club_get_card', code), 'habituales'), 0, 'la undécima compra no suma al ciclo nuevo');
  assert.equal(stampsOf((await add(S1, code, 'habituales', 'purchase', { ticket: 'ZC-A13' })).customer, 'habituales'), 1, 'la siguiente compra distinta es el sello 1');
});

test('café (mismo día): dos cajas a la vez con comprobantes distintos entregan un solo café; el mismo comprobante a la vez en dos tarjetas, solo en una', async () => {
  await setSameDay(true);
  // dos cajas, una tarjeta, dos comprobantes distintos y dos identificadores distintos
  const code = await newCard();
  for (let i = 1; i <= 10; i++) await add(S1, code, 'habituales', 'purchase', { ticket: `ZC-B${i}` });
  const res = await Promise.allSettled([
    add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-8101', op: 'opSIMULT0000A001' }),
    add(S2, code, 'habituales', 'redeem', { ticket: 'ZC-8102', op: 'opSIMULT0000B001' }),
  ]);
  assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1, 'solo una caja entrega el café');
  assert.equal(res.find((r) => r.status === 'rejected').reason.message, 'NOT_READY');
  assert.equal(await countRedeems(code), 1);
  assert.equal(stampsOf(await S1('club_get_card', code), 'habituales'), 0);
  // dos tarjetas listas, el mismo comprobante a la vez: gana el primero; el otro cliente conserva su premio
  const a = await newCard(); const b = await newCard();
  for (const c of [a, b]) for (let i = 0; i < 10; i++) await add(S1, c, 'habituales', 'purchase', { ticket: `ZC-${c === a ? 'DA' : 'DB'}${i}` });
  const two = await Promise.allSettled([
    add(S1, a, 'habituales', 'redeem', { ticket: 'ZC-8200', op: 'opSIMULT0000C001' }),
    add(S2, b, 'habituales', 'redeem', { ticket: ' zc-8200 ', op: 'opSIMULT0000D001' }),
  ]);
  assert.equal(two.filter((r) => r.status === 'fulfilled').length, 1, 'solo una tarjeta usa el comprobante');
  assert.equal(two.find((r) => r.status === 'rejected').reason.message, 'TICKET_OTHER_CARD');
  const winner = two[0].status === 'fulfilled' ? a : b; const loser = winner === a ? b : a;
  assert.equal(await countRedeems(winner) + await countRedeems(loser), 1);
  assert.equal(stampsOf(await S1('club_get_card', loser), 'habituales'), 10, 'el cliente rechazado conserva su café disponible');
  // el rechazado puede canjear con otro comprobante
  assert.equal(stampsOf((await add(S1, loser, 'habituales', 'redeem', { ticket: 'ZC-8201' })).customer, 'habituales'), 0);
});

test('café (mismo día): Habituales con comprobantes apagados también exige uno para el café, y la serie si se usa', async () => {
  await setSameDay(true);
  const before = (await pool.query('select ticket_habituales, use_series from club.config')).rows[0];
  try {
    await pool.query("update club.config set ticket_habituales = 'off', use_series = false");
    const code = await newCard();
    for (let i = 0; i < 10; i++) await add(S1, code, 'habituales', 'purchase', { ticket: '' });
    await rejects(add(S1, code, 'habituales', 'redeem', { ticket: '' }), 'TICKET_REQUIRED');
    await pool.query('update club.config set use_series = true');
    await rejects(add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-8300', series: '' }), 'SERIES_REQUIRED');
    assert.equal(stampsOf((await add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-8300', series: 'caja1' })).customer, 'habituales'), 0);
    assert.equal(await countRedeems(code), 1);
  } finally { await pool.query('update club.config set ticket_habituales = $1, use_series = $2', [before.ticket_habituales, before.use_series]); }
});

test('café: si el administrador exige otro día, el mismo día sigue rechazado aunque el comprobante sea distinto', async () => {
  await setSameDay(false);
  try {
    const code = await newCard();
    for (let i = 1; i <= 10; i++) await add(S1, code, 'habituales', 'purchase', { ticket: `ZC-C${i}` });
    await rejects(add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-9101' }), 'SAME_VISIT');
    await backdate(code, 2);
    assert.equal(stampsOf((await add(S1, code, 'habituales', 'redeem', { ticket: 'ZC-9101' })).customer, 'habituales'), 0);
  } finally { await setSameDay(true); }
});
