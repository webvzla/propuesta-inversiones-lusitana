// Pruebas de seguridad de la base de datos (Postgres real + las dos migraciones).
//   cd club && node --test test/db/security.test.mjs
// Complementan db.test.mjs: matriz completa de permisos, revisión estructural de RLS y funciones,
// intentos de manipular sellos, recuperación de tarjetas y segundo factor (MFA).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { startPg } from './pg-local.mjs';

let server; let pool;
const admin = randomUUID(), staff1 = randomUUID(), staff2 = randomUUID(), retired = randomUUID();
const email = { [admin]: 'jefa@lusitana.test', [staff1]: 'caja1@lusitana.test', [staff2]: 'caja2@lusitana.test', [retired]: 'ex@lusitana.test' };

before(async () => {
  server = await startPg();
  pool = new pg.Pool({ connectionString: server.url, max: 30 });
  for (const [id, mail] of Object.entries(email)) await pool.query('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, mail]);
  await pool.query("select club.add_staff('jefa@lusitana.test', 'Jefa', 'admin')");
  await pool.query("select club.add_staff('caja1@lusitana.test', 'Caja Uno', 'staff')");
  await pool.query("select club.add_staff('caja2@lusitana.test', 'Caja Dos', 'staff')");
  await pool.query("select club.add_staff('ex@lusitana.test', 'Ex', 'staff')");
  await pool.query("select club.deactivate_staff('ex@lusitana.test')");
});
after(async () => { await pool?.end(); await server?.stop(); });

async function call(role, uid, fn, args = [], claims = {}) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [uid ? JSON.stringify({ sub: uid, role: 'authenticated', ...claims }) : '']);
    const { rows } = await c.query(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
    await c.query('commit');
    return rows[0].r;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
const as = (uid, claims) => (fn, ...args) => call('authenticated', uid, fn, args, claims);
const A = as(admin), S1 = as(staff1), S2 = as(staff2);
const rejects = (p, code, msg) => assert.rejects(p, (e) => (!code || e.code === code) && (!msg || e.message === msg), `debía fallar con ${code ?? ''} ${msg ?? ''}`);
const newAnon = async () => { const id = randomUUID(); await pool.query('insert into auth.users (id, is_anonymous) values ($1, true)', [id]); return id; };
let phoneSeq = 2000000; const newPhone = () => `0412${++phoneSeq}`;
let opSeq = 0; const op = () => `s${String(++opSeq).padStart(7, '0')}${randomUUID().slice(0, 8)}`;
let tk = 0;
const stamp = (who, code, program, extra = {}) => who('club_add_event', code, extra.op ?? op(), program, extra.type ?? 'purchase', '', extra.valid ?? false, extra.giftRef ?? '', extra.active ?? null, extra.ticket ?? (program === 'mecanicos' ? `T-${++tk}` : ''), extra.series ?? '');
async function newCard(name = 'Cliente') { const uid = await newAnon(); const r = await as(uid)('club_signup', name, `Taller ${name}`, newPhone(), true); return { uid, code: r.code, me: as(uid) }; }
const count = async (sql, params = []) => +(await pool.query(sql, params)).rows[0].n;

/* ============================================================ estructura: RLS y funciones */

test('RLS: todas las tablas del Club tienen RLS activa y ningún rol de la API tiene permisos sobre ellas', async () => {
  const { rows } = await pool.query(`select c.relname, c.relrowsecurity as rls,
      has_table_privilege('anon', c.oid, 'select,insert,update,delete') as anon_any,
      has_table_privilege('authenticated', c.oid, 'select') as auth_select,
      has_table_privilege('authenticated', c.oid, 'insert') as auth_insert,
      has_table_privilege('authenticated', c.oid, 'update') as auth_update,
      has_table_privilege('authenticated', c.oid, 'delete') as auth_delete
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'club' and c.relkind = 'r'`);
  assert.ok(rows.length >= 9, 'están las tablas del Club');
  for (const r of rows) {
    assert.equal(r.rls, true, `${r.relname}: RLS activa`);
    assert.deepEqual([r.anon_any, r.auth_select, r.auth_insert, r.auth_update, r.auth_delete], [false, false, false, false, false], `${r.relname}: sin permisos directos`);
  }
  assert.equal(await count("select count(*) as n from pg_policies where schemaname = 'club'"), 0, 'sin políticas: nada pasa por RLS, todo por funciones');
  for (const role of ['anon', 'authenticated']) {
    const { rows: [u] } = await pool.query('select has_schema_privilege($1, \'club\', \'usage\') as u', [role]);
    assert.equal(u.u, false, `${role}: sin acceso al esquema club`);
  }
});

test('funciones: todas las del Club fijan search_path vacío y las públicas son SECURITY DEFINER', async () => {
  const { rows } = await pool.query(`select n.nspname, p.proname, p.prosecdef, p.proconfig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'club') or (n.nspname = 'public' and p.proname like 'club\\_%')`);
  assert.ok(rows.length > 25);
  for (const r of rows) {
    assert.ok((r.proconfig ?? []).some((c) => /^search_path=("")?$/.test(c)), `${r.nspname}.${r.proname}: search_path vacío`);
    if (r.nspname === 'public') assert.equal(r.prosecdef, true, `${r.proname}: SECURITY DEFINER`);
  }
});

test('ninguna función interna del Club es ejecutable por los roles de la API', async () => {
  const { rows } = await pool.query(`select p.oid::regprocedure::text as sig,
      has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'club'`);
  for (const r of rows) assert.deepEqual([r.anon, r.auth], [false, false], `${r.sig} no debe poder llamarse desde la API`);
});

test('los datos sensibles no tienen columnas en claro: el código de recuperación se guarda con hash', async () => {
  const c = await newCard('Hash');
  const { token } = await S1('club_issue_recovery', c.code, false);
  const { rows } = await pool.query('select * from club.recovery_codes where code = $1', [c.code]);
  assert.equal(JSON.stringify(rows).includes(token), false);
});

/* ============================================================ matriz de permisos */

test('matriz de permisos: cada función frente a visitante, cliente, personal, administrador y baja', async () => {
  const cust = await newCard('Matriz');
  const other = await newCard('Ajeno');
  const cfg = { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [] }, tickets: { habituales: 'optional', mecanicos: 'required', series: false } };
  const staffOnly = [
    ['club_find_customers', ['Matriz']],
    ['club_recent_events', [10]],
    ['club_issue_recovery', [cust.code, false]],
    ['club_add_event', [cust.code, op(), 'habituales', 'purchase', '', false, '', null, '', '']],
  ];
  for (const [fn, args] of staffOnly) {
    await rejects(call('anon', null, fn, args), '42501');                       // visitante: ni ejecutar
    await rejects(call('authenticated', cust.uid, fn, args), 'PT403');          // cliente
    await rejects(call('authenticated', retired, fn, args), 'PT403');           // empleado dado de baja
    await rejects(call('authenticated', other.uid, fn, args), 'PT403');         // cliente de otra tarjeta
  }
  // el personal y el administrador sí pueden (y la baja no)
  assert.ok(Array.isArray(await S1('club_find_customers', 'Matriz')));
  assert.ok(Array.isArray(await A('club_recent_events', 10)));
  // solo administrador
  await rejects(S1('club_save_config', cfg), 'PT403');
  await rejects(S1('club_admin_delete_customer', other.code), 'PT403');
  await rejects(cust.me('club_save_config', cfg), 'PT403');
  await rejects(cust.me('club_admin_delete_customer', other.code), 'PT403');
  await rejects(call('authenticated', retired, 'club_save_config', [cfg]), 'PT403');
  await A('club_save_config', cfg);
  // whoami dice la verdad en cada caso
  assert.deepEqual(await A('club_whoami'), { staff: true, admin: true, name: 'Jefa', mfa: 'off' });
  assert.equal((await S1('club_whoami')).admin, false);
  assert.equal((await cust.me('club_whoami')).staff, false);
  assert.equal((await call('authenticated', retired, 'club_whoami')).staff, false);
});

test('una cuenta con correo y contraseña que NO es del personal no tiene ningún permiso', async () => {
  const stranger = randomUUID();
  await pool.query("insert into auth.users (id, email, email_confirmed_at) values ($1, 'intruso@ejemplo.test', now())", [stranger]);
  const c = await newCard('Victima');
  await rejects(call('authenticated', stranger, 'club_find_customers', ['Victima']), 'PT403');
  await rejects(call('authenticated', stranger, 'club_add_event', [c.code, op(), 'habituales', 'purchase', '', false, '', null, '', '']), 'PT403');
  assert.equal(await call('authenticated', stranger, 'club_get_card', [c.code]), null, 'tampoco ve la tarjeta por su código');
});

test('un cliente no puede ver, anular, recuperar ni borrar la tarjeta de otro conociendo su código', async () => {
  const a = await newCard('Ana'); const b = await newCard('Beto');
  await stamp(S1, a.code, 'habituales');
  assert.equal(await b.me('club_get_card', a.code), null);
  await b.me('club_unlink_device', a.code); // no era suyo: no hace nada
  assert.equal((await a.me('club_get_card', a.code)).code, a.code, 'el vínculo de Ana sigue en pie');
  await rejects(b.me('club_admin_delete_customer', a.code), 'PT403');
  const r = await b.me('club_recover', '0000000000', '12345678');
  assert.equal(r.ok, false);
  assert.equal((await a.me('club_get_card', a.code)).code, a.code, 'la de Ana sigue intacta');
});

/* ============================================================ manipulación de sellos */

test('un cliente no puede sumarse sellos ni canjes con su propia sesión', async () => {
  const c = await newCard('Tramposo');
  for (const [program, type] of [['habituales', 'purchase'], ['habituales', 'redeem'], ['mecanicos', 'purchase'], ['mecanicos', 'access'], ['mecanicos', 'redeem']]) {
    await rejects(stamp(c.me, c.code, program, { type, active: type === 'access' ? true : null, valid: true, giftRef: 'X' }), 'PT403');
  }
  assert.equal(await count('select count(*) as n from club.events where code = $1', [c.code]), 0);
});

test('un cliente no puede llamar con identificadores o tarjetas inventados para saltarse el personal', async () => {
  const c = await newCard('Falso');
  await rejects(c.me('club_add_event', 'LUS-XXXX-XXXX', op(), 'habituales', 'purchase', '', false, '', null, '', ''), 'PT403');
  await rejects(call('authenticated', null, 'club_add_event', [c.code, op(), 'habituales', 'purchase', '', false, '', null, '', '']), 'PT403'); // sin sesión: no es personal
});

test('ni siquiera con un rol de la API se puede editar, borrar o inventar un movimiento o un comprobante', async () => {
  const c = await newCard('Intacta');
  await stamp(S1, c.code, 'habituales');
  const attempts = [
    "update club.events set program = 'mecanicos'", 'delete from club.events', "insert into club.events (code, id, program, type, by_uid) values ('X','x','habituales','purchase', gen_random_uuid())",
    'delete from club.tickets', 'update club.customers set name = \'x\'', 'delete from club.devices', "insert into club.staff (uid, name) values (gen_random_uuid(), 'x')",
    'update club.config set habituales_goal = 2', 'update club.staff set role = \'admin\'',
  ];
  for (const role of ['anon', 'authenticated']) for (const sql of attempts) {
    const k = await pool.connect();
    try { await k.query('begin'); await k.query(`set local role ${role}`); await assert.rejects(k.query(sql), (e) => e.code === '42501', `${role}: ${sql}`); } finally { await k.query('rollback').catch(() => {}); k.release(); }
  }
  assert.equal(await count('select count(*) as n from club.events where code = $1', [c.code]), 1);
});

test('los movimientos no se pueden modificar ni siquiera con el propietario de la base (trigger)', async () => {
  const c = await newCard('Trigger');
  await stamp(S1, c.code, 'habituales');
  await assert.rejects(pool.query('update club.events set type = $2 where code = $1', [c.code, 'redeem']), /EVENTS_IMMUTABLE/);
  await assert.rejects(pool.query('delete from club.events where code = $1', [c.code]), /EVENTS_IMMUTABLE/);
});

test('el personal no puede forzar un sello pasando datos raros: programas, tipos y comprobantes inválidos', async () => {
  const c = await newCard('Raros');
  await rejects(stamp(S1, c.code, 'cafeteria'), 'P0001');
  await rejects(stamp(S1, c.code, 'habituales', { type: 'regalo' }), 'P0001');
  await rejects(stamp(S1, c.code, 'habituales', { ticket: 'a'.repeat(200) }), 'P0001');
  await rejects(stamp(S1, c.code, 'habituales', { ticket: "1'; delete from club.events;--" }), 'P0001');
  await rejects(stamp(S1, c.code, 'mecanicos', { type: 'purchase', ticket: '' }), 'P0001');
  assert.equal(await count('select count(*) as n from club.events where code = $1', [c.code]), 0);
});

/* ============================================================ comprobantes bajo carga */

test('comprobante: 12 cajeros simultáneos con el mismo ticket en 6 tarjetas distintas → exactamente uno gana', async () => {
  const cards = []; for (let i = 0; i < 6; i++) cards.push(await newCard(`Carga${i}`));
  const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) =>
    stamp(i % 2 ? S1 : S2, cards[i % 6].code, 'habituales', { ticket: ' 00-98765 ' })));
  const ok = results.filter((r) => r.status === 'fulfilled');
  const bad = results.filter((r) => r.status === 'rejected');
  // En la tarjeta ganadora los reintentos del mismo ticket son DUPLICATE_TICKET; en las demás, TICKET_OTHER_CARD
  const winnerCard = await pool.query("select code from club.tickets where ticket = '98765' or ticket = '00-98765' or ticket like '%98765'");
  assert.equal(winnerCard.rowCount, 1, 'una sola fila reserva el comprobante');
  assert.equal(ok.length, 1, 'solo un registro aceptado');
  assert.equal(bad.length, 11);
  for (const r of bad) assert.ok(['TICKET_OTHER_CARD', 'DUPLICATE_TICKET'].includes(r.reason.message), `rechazo limpio, no un error interno: ${r.reason.message}`);
  assert.equal(results.filter((r) => /deadlock/i.test(r.reason?.message ?? '')).length, 0, 'sin interbloqueos');
});

test('comprobante: 40 tickets distintos repartidos en carrera entre 8 tarjetas nunca se reparten dos veces', async () => {
  const cards = []; for (let i = 0; i < 8; i++) cards.push(await newCard(`Rafaga${i}`));
  const jobs = [];
  for (let t = 0; t < 40; t++) for (let k = 0; k < 3; k++) jobs.push(stamp(k % 2 ? S1 : S2, cards[(t + k * 3) % 8].code, 'habituales', { ticket: `R${t}` }));
  const res = await Promise.allSettled(jobs);
  assert.equal(res.filter((r) => /deadlock|serializ/i.test(r.reason?.message ?? '')).length, 0);
  const { rows } = await pool.query("select ticket, count(distinct code)::int as cards from club.tickets where ticket like 'R%' group by 1");
  assert.equal(rows.length, 40);
  for (const r of rows) assert.equal(r.cards, 1, `${r.ticket}: una sola tarjeta`);
});

test('canje de Mecánicos: reenviar el ticket del canje en paralelo no entrega dos premios ni suma sello al ciclo siguiente', async () => {
  await A('club_save_config', { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMPACADURAS-5', label: '5 empacaduras de portafiltro' }] }, tickets: { habituales: 'optional', mecanicos: 'required', series: false } });
  const c = await newCard('Canje'); const rival = await newCard('Rival');
  await S1('club_add_event', c.code, op(), 'mecanicos', 'access', '', false, '', true, '', '');
  for (let i = 0; i < 5; i++) await stamp(S1, c.code, 'mecanicos', { valid: true });
  const redeemArgs = (id) => [c.code, id, 'mecanicos', 'redeem', '', true, 'EMPACADURAS-5', null, 'CANJE-1', ''];
  const results = await Promise.allSettled([
    call('authenticated', staff1, 'club_add_event', redeemArgs(op())),
    call('authenticated', staff2, 'club_add_event', redeemArgs(op())),
    call('authenticated', staff1, 'club_add_event', [rival.code, op(), 'mecanicos', 'redeem', '', true, 'EMPACADURAS-5', null, 'CANJE-1', '']),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, 'un solo canje');
  assert.equal(await count("select count(*) as n from club.events where code = $1 and type = 'redeem'", [c.code]), 1);
  assert.equal(await count("select count(*) as n from club.events where code = $1 and program = 'mecanicos' and type = 'purchase'", [c.code]), 5, 'el canje no suma sello');
  assert.equal(await count("select count(*) as n from club.events where code = $1", [rival.code]), 0);
  // el siguiente ciclo empieza en cero; repetir el ticket más tarde tampoco suma
  await rejects(stamp(S1, c.code, 'mecanicos', { valid: true, ticket: 'CANJE-1' }), 'P0001');
  const card = await c.me('club_get_card', c.code);
  const cycle = card.events.filter((e) => e.program === 'mecanicos' && e.type !== 'access');
  assert.equal(cycle.at(-1).type, 'redeem', 'el último movimiento sigue siendo el canje');
});

/* ============================================================ recuperación de tarjeta */

test('recuperar: emitir un código nuevo invalida el anterior', async () => {
  const c = await newCard('Nuevo'); const phone = '0416-111-2222';
  const uid = await newAnon(); const r0 = await as(uid)('club_signup', 'Pepe', 'Taller Pepe', phone, true);
  const first = await S1('club_issue_recovery', r0.code, false);
  const second = await S2('club_issue_recovery', r0.code, false);
  const fresh = await newAnon();
  assert.equal((await as(fresh)('club_recover', phone, first.token)).ok, false, 'el primero ya no sirve');
  assert.equal((await as(fresh)('club_recover', phone, second.token)).ok, true);
  void c;
});

test('recuperar: el código sirve solo con el teléfono registrado, aunque se conozca la tarjeta', async () => {
  const uid = await newAnon(); const r = await as(uid)('club_signup', 'Rosa', 'Taller', '0414-909-0909', true);
  const { token } = await S1('club_issue_recovery', r.code, false);
  const thief = await newAnon();
  for (const wrongPhone of ['0414-909-0910', '', '+1 555 000 0000', '414909090']) {
    const res = await as(thief)('club_recover', wrongPhone, token);
    assert.equal(res.ok, false, `teléfono ${wrongPhone}`);
  }
  assert.equal(await as(thief)('club_get_card', r.code), null);
});

test('recuperar: sin sesión no se puede probar códigos; un cliente no puede emitir el suyo', async () => {
  const uid = await newAnon(); const r = await as(uid)('club_signup', 'Sin', 'Taller', '0426-123-0000', true);
  await rejects(call('anon', null, 'club_recover', ['04261230000', '12345678']), '42501');
  await rejects(as(uid)('club_issue_recovery', r.code, false), 'PT403');
});

test('recuperar: con "cerrar sesión en otros teléfonos" el teléfono anterior pierde la tarjeta y sus sellos se conservan', async () => {
  const oldPhone = await newAnon(); const r = await as(oldPhone)('club_signup', 'Cambio', 'Taller', '0424-777-1212', true);
  await stamp(S1, r.code, 'habituales'); await stamp(S1, r.code, 'habituales');
  const { token } = await S1('club_issue_recovery', r.code, true);
  const newPhone2 = await newAnon();
  assert.equal((await as(newPhone2)('club_recover', '0424-777-1212', token)).ok, true);
  assert.equal(await as(oldPhone)('club_get_card', r.code), null);
  const card = await as(newPhone2)('club_get_card', r.code);
  assert.equal(card.events.filter((e) => e.program === 'habituales' && e.type === 'purchase').length, 2);
});

/* ============================================================ segundo factor (MFA) */

const withFactor = async (uid, status = 'verified') => pool.query("insert into auth.mfa_factors (user_id, factor_type, status) values ($1, 'totp', $2)", [uid, status]);
const clearFactors = (uid) => pool.query('delete from auth.mfa_factors where user_id = $1', [uid]);

test('MFA: sin factor inscrito el personal entra con la contraseña sola (interruptor apagado)', async () => {
  assert.equal((await S1('club_whoami')).mfa, 'off');
  assert.ok(Array.isArray(await S1('club_find_customers', 'x')));
});

test('MFA: con un factor verificado, una sesión aal1 NO actúa como personal; aal2 sí', async () => {
  await withFactor(staff1);
  try {
    const aal1 = as(staff1, { aal: 'aal1' }), aal2 = as(staff1, { aal: 'aal2' });
    const who = await aal1('club_whoami');
    assert.deepEqual([who.staff, who.admin, who.mfa], [false, false, 'needs_verify'], 'la interfaz sabe que falta el código');
    await rejects(aal1('club_find_customers', 'x'), 'PT403');
    await rejects(aal1('club_recent_events', 5), 'PT403');
    const c = await newCard('Mfa');
    await rejects(stamp(aal1, c.code, 'habituales'), 'PT403');
    assert.equal(await count('select count(*) as n from club.events where code = $1', [c.code]), 0);
    assert.equal((await aal2('club_whoami')).staff, true);
    await stamp(aal2, c.code, 'habituales');
    assert.equal(await count('select count(*) as n from club.events where code = $1', [c.code]), 1);
    // sin el claim aal (token antiguo) se trata como aal1
    await rejects(as(staff1)('club_find_customers', 'x'), 'PT403');
  } finally { await clearFactors(staff1); }
});

test('MFA: un factor sin verificar no bloquea ni cuenta', async () => {
  await withFactor(staff2, 'unverified');
  try { assert.ok(Array.isArray(await S2('club_find_customers', 'x'))); assert.equal((await S2('club_whoami')).mfa, 'off'); } finally { await clearFactors(staff2); }
});

test('MFA: el administrador con factor verificado necesita aal2 para guardar los ajustes', async () => {
  await withFactor(admin);
  const cfg = { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [] }, tickets: { habituales: 'optional', mecanicos: 'required', series: false } };
  try {
    await rejects(as(admin, { aal: 'aal1' })('club_save_config', cfg), 'PT403');
    await rejects(as(admin, { aal: 'aal1' })('club_admin_delete_customer', 'LUS-XXXX-XXXX'), 'PT403');
    await as(admin, { aal: 'aal2' })('club_save_config', cfg);
  } finally { await clearFactors(admin); }
});

test('MFA: con mfa_required encendido, el personal sin factor no actúa hasta inscribirlo; los clientes no se ven afectados', async () => {
  await pool.query('update club.config set mfa_required = true');
  try {
    const who = await S1('club_whoami');
    assert.deepEqual([who.staff, who.mfa], [false, 'needs_enroll']);
    await rejects(S1('club_find_customers', 'x'), 'PT403');
    const cust = await newCard('SinMfa'); // un cliente anónimo sigue pudiendo darse de alta y ver su tarjeta
    assert.equal((await cust.me('club_get_card', cust.code)).code, cust.code);
    assert.equal((await cust.me('club_my_cards')).length, 1);
    // tras inscribir el factor y verificar (aal2), vuelve a actuar
    await withFactor(staff1);
    assert.equal((await as(staff1, { aal: 'aal2' })('club_whoami')).staff, true);
    assert.equal((await as(staff1, { aal: 'aal1' })('club_whoami')).mfa, 'needs_verify');
  } finally { await clearFactors(staff1); await pool.query('update club.config set mfa_required = false'); }
});

test('MFA: el interruptor mfa_required no se puede cambiar desde la API ni lo cambia club_save_config', async () => {
  const cfg = { habituales: { goal: 10 }, mecanicos: { goal: 5, giftQty: 5, refs: [] }, tickets: { habituales: 'optional', mecanicos: 'required', series: false }, mfa_required: true, mfaRequired: true };
  await A('club_save_config', cfg);
  assert.equal(await count('select count(*) as n from club.config where mfa_required'), 0);
  const pub = await call('anon', null, 'club_get_config');
  assert.equal(JSON.stringify(pub).includes('mfa'), false, 'la configuración pública no revela nada de MFA');
  const k = await pool.connect();
  try { await k.query('begin'); await k.query('set local role authenticated'); await assert.rejects(k.query('update club.config set mfa_required = false'), (e) => e.code === '42501'); } finally { await k.query('rollback').catch(() => {}); k.release(); }
});

test('MFA: una baja del personal con factor sigue sin acceso', async () => {
  await withFactor(retired);
  try { const who = await call('authenticated', retired, 'club_whoami', [], { aal: 'aal2' }); assert.equal(who.staff, false); } finally { await clearFactors(retired); }
});

/* ============================================================ el catálogo no se toca */

test('las migraciones del Club no mencionan ni modifican nada del catálogo y solo crean objetos club_*', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const dir = join(dirname(fileURLToPath(import.meta.url)), '../../supabase/migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
    const sql = readFileSync(join(dir, f), 'utf8').replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(sql, /catalogo/i, `${f}: no toca el catálogo`);
    // todo lo que se crea en el esquema public es una función club_*
    for (const m of sql.matchAll(/create\s+(?:or\s+replace\s+)?(table|view|function|trigger|policy|index|type)\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi)) {
      assert.equal(m[1].toLowerCase() === 'function' && m[2].startsWith('club_'), true, `${f}: public.${m[2]} no es una función club_*`);
    }
    assert.doesNotMatch(sql, /\b(drop|alter|truncate|delete\s+from|update)\s+(table\s+)?(if\s+exists\s+)?public\.(?!club_)/i, `${f}: no modifica objetos ajenos de public`);
  }
});

test('con las dos migraciones aplicadas, el esquema public solo contiene las 13 funciones club_*', async () => {
  const { rows } = await pool.query(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'club\\_%'`);
  assert.equal(rows[0].n, 13);
  const { rows: tables } = await pool.query("select count(*)::int n from pg_tables where schemaname = 'public'");
  assert.equal(tables[0].n, 0, 'el Club no crea tablas en public');
});

/* ============================================================ permisos por defecto de funciones nuevas */

test('permisos por defecto: una función nueva nace abierta y el ALTER DEFAULT PRIVILEGES del esquema no lo evita; el revoke manual sí', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const check = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../supabase/checks/club_permisos.sql'), 'utf8');
  const problems = async () => (await pool.query(check)).rows;
  assert.deepEqual(await problems(), [], 'el estado actual no tiene ningún problema');

  const priv = async (fn) => (await pool.query("select has_function_privilege('public', $1, 'execute') as p, has_function_privilege('anon', $1, 'execute') as a, has_function_privilege('authenticated', $1, 'execute') as u", [fn])).rows[0];
  await pool.query("create function club.zz_nueva() returns int language sql set search_path = '' as 'select 1'");
  try {
    assert.deepEqual(await priv('club.zz_nueva()'), { p: true, a: true, u: true }, 'nace ejecutable por todos, pese al ALTER DEFAULT PRIVILEGES de la migración');
    const found = await problems();
    assert.deepEqual(found.map((r) => r.problema), ['FUNCION_INTERNA_ABIERTA'], 'la comprobación la detecta');
    assert.match(found[0].objeto, /zz_nueva/);
    await pool.query('revoke all on function club.zz_nueva() from public, anon, authenticated');
    assert.deepEqual(await priv('club.zz_nueva()'), { p: false, a: false, u: false });
    assert.deepEqual(await problems(), [], 'tras revocar, la comprobación queda limpia');
  } finally { await pool.query('drop function if exists club.zz_nueva()'); }
});

test('la comprobación de permisos detecta tablas sin RLS, tablas abiertas a la API y funciones de la API abiertas a visitantes', async () => {
  const { readFileSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const check = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../supabase/checks/club_permisos.sql'), 'utf8');
  const names = async () => (await pool.query(check)).rows.map((r) => r.problema).sort();
  try {
    await pool.query('create table club.zz_t (id int)');
    assert.deepEqual(await names(), ['TABLA_SIN_RLS'], 'sin RLS');
    await pool.query('alter table club.zz_t enable row level security; grant select on club.zz_t to authenticated');
    assert.deepEqual(await names(), ['TABLA_CON_PERMISOS_PARA_LA_API']);
    await pool.query('revoke all on club.zz_t from authenticated');
    assert.deepEqual(await names(), []);
    await pool.query("create function public.club_zz() returns int language sql security definer set search_path = '' as 'select 1'");
    assert.ok((await names()).includes('API_ABIERTA_A_VISITANTES'));
    await pool.query('revoke all on function public.club_zz() from public, anon');
    assert.deepEqual(await names(), []);
  } finally { await pool.query('drop table if exists club.zz_t; drop function if exists public.club_zz()'); }
});
