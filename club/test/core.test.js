import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonPhone, normalizeTicket, ticketRules, ticketHolder,
  ALPHABET, PROGRAMS, DEFAULT_CONFIG, generateCode, extractCode, validateSignup, validateConfig, makeCustomer,
  applyEvent, summarize, historyOf, matchesQuery, normalizePhone, parseRefs, formatRefs, hasAccess, migrateDb, redeemWaits, visitDay,
} from '../js/core.js';

// Entregar el café siempre pide un comprobante: cada prueba usa uno nuevo salvo que indique otro.
let tkN = 0; const tk = () => `CAFE-${++tkN}`;
const cfg = {
  tickets: { habituales: 'off', mecanicos: 'off', series: false }, // los comprobantes se prueban aparte, más abajo
  // Casi todas las pruebas viven en un solo día simulado: aquí se permite canjear el mismo día.
  // La regla «el café se entrega en una visita posterior» se prueba aparte, con `cfgNext`.
  habituales: { goal: 10, sameDayRedeem: true },
  mecanicos: { goal: 5, giftQty: 5, refs: [{ ref: 'EMP-01', label: 'Empacadura portafiltro A' }, { ref: 'EMP-02', label: 'Empacadura portafiltro B' }] },
};
const fresh = () => makeCustomer({ name: ' Carlos  Rivas ', business: 'Taller Rivas', phone: '0414-123 4567' }, 'LUS-ABCD-EFGH', 1000);
let clock = 10_000;
const ev = (c, args) => applyEvent(c, cfg, { now: (clock += 1000), ...args });
const habitual = (c, n = 1) => { for (let i = 0; i < n; i++) c = ev(c, { program: 'habituales', type: 'purchase' }); return c; };
const activate = (c) => ev(c, { program: 'mecanicos', type: 'access', active: true });
const mec = (c, n = 1) => { for (let i = 0; i < n; i++) c = ev(c, { program: 'mecanicos', type: 'purchase', valid: true }); return c; };
const S = (c, p) => summarize(c, p, cfg);

/* ---------- Identificación (sin cambios) ---------- */

test('generateCode: formato, alfabeto sin ambiguos y unicidad', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const code = generateCode();
    assert.match(code, /^LUS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    for (const ch of code.slice(4).replace('-', '')) assert.ok(ALPHABET.includes(ch));
    seen.add(code);
  }
  assert.equal(seen.size, 2000);
});

test('generateCode: reparto sin sesgo (rechaza bytes que sobran)', () => {
  const bytes = [255, ...new Array(15).fill(0)];
  assert.equal(generateCode((a) => { a.set(bytes); return a; }), 'LUS-AAAA-AAAA');
});

test('extractCode: acepta texto de QR, enlaces, minúsculas y espacios; rechaza lo demás', () => {
  assert.equal(extractCode('LUS-7K3Q-9XPM'), 'LUS-7K3Q-9XPM');
  assert.equal(extractCode('  lus 7k3q 9xpm '), 'LUS-7K3Q-9XPM');
  assert.equal(extractCode('https://club.ejemplo.com/#t?c=LUS-7K3Q-9XPM'), 'LUS-7K3Q-9XPM');
  for (const bad of ['', 'hola', 'LUS-7K3Q', 'LUS-7K3O-9XPM', 'LUS-7K30-9XPM', 'LUS-7K1Q-9XPM', null, undefined, 42]) {
    assert.equal(extractCode(bad), null, String(bad));
  }
});

test('validateSignup y normalizePhone', () => {
  assert.deepEqual(validateSignup({ name: 'Ana', business: 'Café Sol', phone: '0412 555 1234', consent: true }), {});
  assert.deepEqual(Object.keys(validateSignup({ name: '', business: ' ', phone: '12', consent: false })).sort(), ['business', 'consent', 'name', 'phone']);
  assert.equal(normalizePhone('+58 (414) 123-4567'), '+584141234567');
});

test('makeCustomer limpia espacios y nace sin acceso de mecánico', () => {
  const c = fresh();
  assert.equal(c.name, 'Carlos Rivas');
  assert.equal(c.phone, '04141234567');
  assert.equal(hasAccess(c, 'habituales'), true);
  assert.equal(hasAccess(c, 'mecanicos'), false);
});

/* ---------- Configuración ---------- */

test('DEFAULT_CONFIG: 10 sellos habituales, 5 mecánicos con 5 empacaduras', () => {
  assert.equal(DEFAULT_CONFIG.habituales.goal, 10);
  assert.equal(DEFAULT_CONFIG.mecanicos.goal, 5);
  assert.equal(DEFAULT_CONFIG.mecanicos.giftQty, 5);
  assert.deepEqual(DEFAULT_CONFIG.mecanicos.refs, []);
  assert.deepEqual(validateConfig(cfg), {});
});

test('validateConfig: metas, cantidad y referencias', () => {
  const bad = (patch) => validateConfig({ ...cfg, ...patch });
  assert.ok(bad({ habituales: { goal: 1 } })['habituales.goal']);
  assert.ok(bad({ habituales: { goal: 21 } })['habituales.goal']);
  assert.ok(bad({ habituales: { goal: 2.5 } })['habituales.goal']);
  assert.ok(bad({ mecanicos: { ...cfg.mecanicos, goal: 'x' } })['mecanicos.goal']);
  assert.ok(bad({ mecanicos: { ...cfg.mecanicos, giftQty: 0 } })['mecanicos.giftQty']);
  assert.ok(bad({ mecanicos: { ...cfg.mecanicos, refs: [{ ref: 'A', label: '' }, { ref: 'a', label: '' }] } })['mecanicos.refs'], 'repetidas');
  assert.ok(bad({ mecanicos: { ...cfg.mecanicos, refs: [{ ref: 'x'.repeat(31), label: '' }] } })['mecanicos.refs']);
  assert.ok(bad({ mecanicos: { ...cfg.mecanicos, refs: Array.from({ length: 21 }, (_, i) => ({ ref: `R${i}`, label: '' })) } })['mecanicos.refs']);
});

test('parseRefs / formatRefs: una referencia por línea', () => {
  const refs = parseRefs('EMP-01 - Empacadura A\n\n emp-02 | Empacadura B \nSOLO-CODIGO\nEMP-01 | repetida');
  assert.deepEqual(refs, [
    { ref: 'EMP-01', label: 'Empacadura A' },
    { ref: 'emp-02', label: 'Empacadura B' },
    { ref: 'SOLO-CODIGO', label: '' },
    { ref: 'EMP-01', label: 'repetida' },
  ]);
  assert.equal(formatRefs(refs.slice(0, 2)), 'EMP-01 | Empacadura A\nemp-02 | Empacadura B');
});

/* ---------- Club Clientes Habituales ---------- */

test('habituales: cada compra suma un sello, diez espacios', () => {
  let c = habitual(fresh(), 3);
  const s = S(c, 'habituales');
  assert.equal(s.goal, 10); assert.equal(s.filled, 3); assert.equal(s.remaining, 7); assert.equal(s.ready, false);
});

test('habituales: la décima compra habilita el café en ese mismo momento', () => {
  let c = habitual(fresh(), 9);
  assert.equal(S(c, 'habituales').ready, false);
  c = habitual(c, 1);
  const s = S(c, 'habituales');
  assert.equal(s.filled, 10); assert.equal(s.ready, true);
});

test('habituales: con el café pendiente la tarjeta lo conserva y no suma más', () => {
  let c = habitual(fresh(), 10);
  assert.throws(() => habitual(c, 1), { code: 'REWARD_READY' });
  assert.equal(S(c, 'habituales').ready, true, 'sigue disponible');
  // pasa el tiempo y otros movimientos no lo quitan
  c = activate(c); c = mec(c, 2);
  assert.equal(S(c, 'habituales').ready, true);
});

test('habituales: confirmar la entrega devuelve la tarjeta a cero', () => {
  let c = habitual(fresh(), 10);
  c = ev(c, { program: 'habituales', type: 'redeem', ticket: tk() });
  const s = S(c, 'habituales');
  assert.equal(s.filled, 0); assert.equal(s.ready, false); assert.equal(s.redemptions, 1);
  c = habitual(c, 1);
  assert.equal(S(c, 'habituales').filled, 1, 'el ciclo nuevo cuenta desde cero');
});

test('habituales: no se puede canjear antes de la meta', () => {
  assert.throws(() => ev(habitual(fresh(), 9), { program: 'habituales', type: 'redeem', ticket: tk() }), { code: 'NOT_READY' });
});

test('habituales: la compra no necesita "repuestos válidos" y el canje se hace en una compra que se gasta en él', () => {
  let c = habitual(fresh(), 10);
  const before = S(c, 'habituales').totalPurchases;
  c = ev(c, { program: 'habituales', type: 'redeem', ticket: tk() });
  const done = c.events.at(-1);
  assert.equal(done.consumedPurchase, true, 'la visita del canje se gastó en el café');
  assert.deepEqual([done.after.stamps, S(c, 'habituales').filled], [0, 0], 'no suma sello al ciclo siguiente');
  assert.equal(S(c, 'habituales').totalPurchases, before + 1, 'cuenta como una compra más del cliente');
});

/* ---------- Habituales: el último sello desbloquea; el café se entrega en la visita siguiente ---------- */

const DAY = 24 * 3600 * 1000;
const T0 = Date.UTC(2026, 11, 18, 15, 0); // 11:00 en Caracas
const cfgNext = { ...cfg, habituales: { goal: 10, sameDayRedeem: false } }; // el administrador exige otro día natural
const stampsAt = (c, n, t) => { for (let i = 0; i < n; i++) c = applyEvent(c, cfgNext, { program: 'habituales', type: 'purchase', now: t + i * 1000 }); return c; };
const at = (c, t, args = {}) => applyEvent(c, cfgNext, { program: 'habituales', type: 'redeem', ticket: tk(), now: t, ...args });

test('habituales: el décimo sello desbloquea el café pero no se entrega el mismo día', () => {
  const c = stampsAt(fresh(), 10, T0);
  const s = summarize(c, 'habituales', cfgNext);
  assert.deepEqual([s.ready, s.filled], [true, 10]);
  assert.equal(codeOf(() => at(c, T0 + 60_000)), 'SAME_VISIT', 'ni un minuto después');
  assert.equal(codeOf(() => at(c, T0 + 5 * 3600 * 1000)), 'SAME_VISIT', 'ni por la tarde del mismo día');
  assert.equal(c.events.length, 10, 'no quedó rastro del intento');
  assert.equal(redeemWaits(s, cfgNext, T0 + 60_000), true);
});

test('habituales: la undécima visita (otro día) entrega el café, no suma sello y reinicia a cero', () => {
  let c = stampsAt(fresh(), 10, T0);
  const next = T0 + DAY; // mismo reloj, un día natural después en Caracas
  assert.equal(redeemWaits(summarize(c, 'habituales', cfgNext), cfgNext, next), false);
  c = at(c, next, { id: 'cafe-11', ticket: 'ignorado-con-modo-off' });
  const done = c.events.at(-1);
  assert.deepEqual([done.type, done.consumedPurchase, done.after.stamps, done.goal], ['redeem', true, 0, 10]);
  assert.deepEqual([S(c, 'habituales').filled, S(c, 'habituales').redemptions], [0, 1]);
  // un reintento con el mismo identificador no entrega otro café
  assert.equal(at(c, next + 1000, { id: 'cafe-11' }), c);
  // y sin sellos ya no hay café que entregar
  assert.equal(codeOf(() => at(c, next + 2000)), 'NOT_READY');
  // la visita siguiente sí empieza el ciclo nuevo
  c = applyEvent(c, cfgNext, { program: 'habituales', type: 'purchase', now: next + DAY });
  assert.equal(summarize(c, 'habituales', cfgNext).filled, 1);
});

test('habituales: el día cuenta en hora de Caracas (cambia a las 00:00 allí, no en UTC)', () => {
  const c = stampsAt(fresh(), 10, Date.UTC(2026, 11, 19, 2, 0)); // 22:00 del 18 en Caracas
  assert.equal(visitDay(Date.UTC(2026, 11, 19, 3, 59)), '2026-12-18');
  assert.equal(codeOf(() => at(c, Date.UTC(2026, 11, 19, 3, 59))), 'SAME_VISIT', 'aún es el 18 en Caracas aunque en UTC ya sea el 19');
  assert.equal(at(c, Date.UTC(2026, 11, 19, 4, 0)).events.at(-1).type, 'redeem', '00:00 del 19 en Caracas');
});

test('habituales: con el permiso de Ajustes el café puede entregarse el mismo día', () => {
  const c = stampsAt(fresh(), 10, T0);
  const abierto = { ...cfgNext, habituales: { goal: 10, sameDayRedeem: true } };
  assert.equal(applyEvent(c, abierto, { program: 'habituales', type: 'redeem', ticket: tk(), now: T0 + 1000 }).events.at(-1).type, 'redeem');
});

test('habituales: anular el último sello y volver a sellar mueve el desbloqueo al momento real', () => {
  let c = stampsAt(fresh(), 10, T0);
  c = applyEvent(c, cfgNext, { program: 'habituales', type: 'void', now: T0 + DAY });
  assert.equal(summarize(c, 'habituales', cfgNext).ready, false);
  c = applyEvent(c, cfgNext, { program: 'habituales', type: 'purchase', now: T0 + DAY + 1000 }); // vuelve a ser el décimo, hoy
  assert.equal(codeOf(() => at(c, T0 + DAY + 2000)), 'SAME_VISIT');
});

test('habituales: el comprobante del canje no se repite ni da otro café ni suma al ciclo siguiente', () => {
  const config = { ...cfgNext, tickets: { habituales: 'optional', mecanicos: 'required', series: false } };
  let c = fresh();
  for (let i = 1; i <= 10; i++) c = applyEvent(c, config, { program: 'habituales', type: 'purchase', ticket: `H${i}`, now: T0 + i * 1000 });
  const next = T0 + DAY;
  c = applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: 'H11', now: next, id: 'r11' });
  assert.equal(c.events.at(-1).ticket, 'H11');
  assert.deepEqual([summarize(c, 'habituales', config).filled, summarize(c, 'habituales', config).redemptions], [0, 1]);
  // el ticket del canje, como compra: no suma el sello 1 del ciclo siguiente
  assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'purchase', ticket: 'h11', now: next + 1000 })), 'DUPLICATE_TICKET');
  assert.equal(summarize(c, 'habituales', config).filled, 0);
  // completa otro ciclo y vuelve a intentar con ese ticket como canje: tampoco
  for (let i = 12; i <= 21; i++) c = applyEvent(c, config, { program: 'habituales', type: 'purchase', ticket: `H${i}`, now: next + DAY + i * 1000 });
  assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: 'H11', now: next + 2 * DAY })), 'DUPLICATE_TICKET');
  assert.equal(summarize(c, 'habituales', config).redemptions, 1);
});

test('mecánicos: la sexta compra válida entrega las empacaduras (sin regla de día) y no suma sello', () => {
  let c = activate(fresh());
  const t = T0;
  for (let i = 1; i <= 5; i++) c = applyEvent(c, cfgNext, { program: 'mecanicos', type: 'purchase', valid: true, now: t + i * 1000 });
  c = applyEvent(c, cfgNext, { program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', now: t + 6000 }); // el mismo día
  assert.deepEqual([S(c, 'mecanicos').filled, c.events.at(-1).consumedPurchase], [0, true]);
});

/* ---------- Club Mecánicos ---------- */

test('mecánicos: sin activación no hay tarjeta ni se puede sumar', () => {
  const c = fresh();
  assert.equal(S(c, 'mecanicos').access, false);
  assert.throws(() => mec(c, 1), { code: 'NO_ACCESS' });
});

test('mecánicos: activar y desactivar deja rastro y conserva el progreso', () => {
  let c = activate(fresh());
  assert.equal(hasAccess(c, 'mecanicos'), true);
  c = mec(c, 2);
  c = ev(c, { program: 'mecanicos', type: 'access', active: false });
  assert.equal(S(c, 'mecanicos').access, false);
  assert.equal(S(c, 'mecanicos').filled, 2);
  c = activate(c);
  assert.equal(S(c, 'mecanicos').filled, 2);
  assert.equal(c.events.filter((e) => e.type === 'access').length, 3);
});

test('mecánicos: activar dos veces seguidas no cambia nada', () => {
  const c = activate(fresh());
  assert.equal(activate(c), c);
});

test('mecánicos: solo suma la compra que incluye repuestos de café o rebanadoras', () => {
  let c = activate(fresh());
  assert.throws(() => ev(c, { program: 'mecanicos', type: 'purchase' }), { code: 'INVALID_PURCHASE' });
  assert.throws(() => ev(c, { program: 'mecanicos', type: 'purchase', valid: false }), { code: 'INVALID_PURCHASE' });
  assert.equal(S(c, 'mecanicos').filled, 0);
});

test('mecánicos: cinco espacios y mensaje de premio al completar', () => {
  let c = mec(activate(fresh()), 4);
  assert.equal(S(c, 'mecanicos').ready, false);
  c = mec(c, 1);
  const s = S(c, 'mecanicos');
  assert.equal(s.goal, 5); assert.equal(s.filled, 5); assert.equal(s.ready, true);
});

test('mecánicos: con los cinco completos, una compra más NO suma: hay que canjear', () => {
  const c = mec(activate(fresh()), 5);
  assert.throws(() => mec(c, 1), { code: 'REWARD_READY' });
});

test('mecánicos: la sexta compra válida entrega las empacaduras, reinicia y no suma al ciclo nuevo', () => {
  let c = mec(activate(fresh()), 5);
  c = ev(c, { program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-02', note: 'Factura 123' });
  const s = S(c, 'mecanicos');
  assert.equal(s.filled, 0, 'ciclo nuevo en cero');
  assert.equal(s.ready, false);
  assert.equal(s.redemptions, 1);
  assert.equal(s.totalPurchases, 6, 'la sexta compra cuenta como compra...');
  const redeem = c.events.at(-1);
  assert.equal(redeem.consumedPurchase, true, '...pero se gastó en el canje');
  assert.equal(redeem.giftQty, 5); assert.equal(redeem.giftRef, 'EMP-02'); assert.equal(redeem.giftLabel, 'Empacadura portafiltro B');
  c = mec(c, 1);
  assert.equal(S(c, 'mecanicos').filled, 1, 'la séptima compra es el primer sello nuevo');
});

test('mecánicos: el canje exige compra válida, referencia autorizada y meta cumplida', () => {
  let c = mec(activate(fresh()), 4);
  assert.throws(() => ev(c, { program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01' }), { code: 'NOT_READY' });
  c = mec(c, 1);
  assert.throws(() => ev(c, { program: 'mecanicos', type: 'redeem', giftRef: 'EMP-01' }), { code: 'INVALID_PURCHASE' });
  assert.throws(() => ev(c, { program: 'mecanicos', type: 'redeem', valid: true }), { code: 'BAD_REF' });
  assert.throws(() => ev(c, { program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'OTRA' }), { code: 'BAD_REF' });
  assert.equal(S(c, 'mecanicos').ready, true, 'los intentos fallidos no cambian nada');
});

test('mecánicos: sin referencias autorizadas no se puede entregar el regalo', () => {
  const c = mec(activate(fresh()), 5);
  const sinRefs = { ...cfg, mecanicos: { ...cfg.mecanicos, refs: [] } };
  assert.throws(() => applyEvent(c, sinRefs, { program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', now: 99999 }), { code: 'BAD_REF' });
});

test('mecánicos: las referencias se comparan sin importar mayúsculas', () => {
  const c = mec(activate(fresh()), 5);
  const done = ev(c, { program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'emp-01' });
  assert.equal(done.events.at(-1).giftRef, 'EMP-01');
});

/* ---------- Los dos clubes son independientes ---------- */

test('los sellos de cada club no se mezclan', () => {
  let c = activate(fresh());
  c = habitual(c, 4); c = mec(c, 2);
  assert.equal(S(c, 'habituales').filled, 4);
  assert.equal(S(c, 'mecanicos').filled, 2);
});

test('canjear en un club no toca el otro', () => {
  let c = activate(fresh());
  c = habitual(c, 10); c = mec(c, 3);
  c = ev(c, { program: 'habituales', type: 'redeem', ticket: tk() });
  assert.equal(S(c, 'habituales').filled, 0);
  assert.equal(S(c, 'mecanicos').filled, 3);
});

/* ---------- Doble pulsación y reintentos ---------- */

test('mismo identificador = mismo movimiento: un reintento no duplica el sello', () => {
  const c0 = fresh();
  const c1 = applyEvent(c0, cfg, { program: 'habituales', type: 'purchase', id: 'op-1', now: 2000 });
  const c2 = applyEvent(c1, cfg, { program: 'habituales', type: 'purchase', id: 'op-1', now: 2500 });
  assert.equal(c2, c1, 'devuelve la misma tarjeta sin tocar nada');
  assert.equal(S(c2, 'habituales').filled, 1);
  assert.equal(c2.events.length, 1);
});

test('mismo identificador de canje: no se entrega dos veces', () => {
  let c = habitual(fresh(), 10);
  const a = applyEvent(c, cfg, { program: 'habituales', type: 'redeem', ticket: tk(), id: 'op-r', now: 20000 });
  const b = applyEvent(a, cfg, { program: 'habituales', type: 'redeem', ticket: tk(), id: 'op-r', now: 20100 });
  assert.equal(b, a);
  assert.equal(S(b, 'habituales').redemptions, 1);
});

test('un canje repetido con otro identificador falla (ya no hay premio)', () => {
  let c = habitual(fresh(), 10);
  c = applyEvent(c, cfg, { program: 'habituales', type: 'redeem', ticket: tk(), id: 'a', now: 20000 });
  assert.throws(() => applyEvent(c, cfg, { program: 'habituales', type: 'redeem', ticket: tk(), id: 'b', now: 20001 }), { code: 'NOT_READY' });
});

test('el mismo identificador en una anulación tampoco anula dos veces', () => {
  let c = habitual(fresh(), 3);
  c = applyEvent(c, cfg, { program: 'habituales', type: 'void', id: 'v1', now: 30000 });
  c = applyEvent(c, cfg, { program: 'habituales', type: 'void', id: 'v1', now: 30001 });
  assert.equal(S(c, 'habituales').filled, 2);
});

/* ---------- Anulación ---------- */

test('anular quita el último movimiento del club y deja rastro', () => {
  let c = habitual(fresh(), 3);
  c = ev(c, { program: 'habituales', type: 'void' });
  assert.equal(S(c, 'habituales').filled, 2);
  assert.equal(c.events.length, 4);
});

test('anular un canje devuelve el premio disponible', () => {
  let c = habitual(fresh(), 10);
  c = ev(c, { program: 'habituales', type: 'redeem', ticket: tk() });
  c = ev(c, { program: 'habituales', type: 'void' });
  const s = S(c, 'habituales');
  assert.equal(s.ready, true); assert.equal(s.filled, 10); assert.equal(s.redemptions, 0);
});

test('anular el canje de mecánicos devuelve los cinco sellos y la compra', () => {
  let c = mec(activate(fresh()), 5);
  c = ev(c, { program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01' });
  c = ev(c, { program: 'mecanicos', type: 'void' });
  const s = S(c, 'mecanicos');
  assert.equal(s.ready, true); assert.equal(s.totalPurchases, 5);
});

test('anular no toca la activación ni al otro club, y falla si no hay nada', () => {
  let c = activate(fresh());
  assert.throws(() => ev(c, { program: 'mecanicos', type: 'void' }), { code: 'NOTHING_TO_VOID' });
  c = habitual(c, 2); c = mec(c, 1);
  c = ev(c, { program: 'mecanicos', type: 'void' });
  assert.equal(S(c, 'mecanicos').filled, 0);
  assert.equal(S(c, 'mecanicos').access, true);
  assert.equal(S(c, 'habituales').filled, 2);
});

/* ---------- Cambiar la configuración con tarjetas a medias ---------- */

test('cambiar la meta no rompe tarjetas a medias ni canjes ya hechos', () => {
  let c = habitual(fresh(), 7);
  const nueva = { ...cfg, habituales: { goal: 5, sameDayRedeem: true } };
  const s = summarize(c, 'habituales', nueva);
  assert.equal(s.ready, true, 'con la meta nueva ya está completa');
  assert.equal(s.filled, 5);
  const redeemed = applyEvent(c, nueva, { program: 'habituales', type: 'redeem', ticket: tk(), now: 50000 });
  assert.equal(redeemed.events.at(-1).goal, 5);
  assert.equal(summarize(redeemed, 'habituales', nueva).filled, 0);
});

/* ---------- Utilidades ---------- */

test('applyEvent no muta, valida programa y tipo, y recorta la nota', () => {
  const c = fresh();
  const c2 = habitual(c, 1);
  assert.equal(c.events.length, 0); assert.equal(c2.events.length, 1);
  assert.throws(() => applyEvent(c, cfg, { program: 'otro', type: 'purchase' }), { code: 'BAD_PROGRAM' });
  assert.throws(() => applyEvent(c, cfg, { program: 'habituales', type: 'regalo' }), { code: 'BAD_TYPE' });
  assert.throws(() => applyEvent(c, cfg, { program: 'habituales', type: 'access', active: true }), { code: 'BAD_TYPE' }, 'solo mecánicos tienen acceso');
  const c3 = ev(c, { program: 'habituales', type: 'purchase', note: 'x'.repeat(200) });
  assert.equal(c3.events[0].note.length, 80);
});

test('historyOf: por club, recientes primero, sin anulados ni activaciones', () => {
  let c = activate(fresh());
  c = ev(c, { program: 'habituales', type: 'purchase', note: 'a' });
  c = ev(c, { program: 'habituales', type: 'purchase', note: 'b' });
  c = ev(c, { program: 'mecanicos', type: 'purchase', valid: true, note: 'm' });
  c = ev(c, { program: 'habituales', type: 'void' });
  assert.deepEqual(historyOf(c, 'habituales').map((e) => e.note), ['a']);
  assert.deepEqual(historyOf(c, 'mecanicos').map((e) => e.note), ['m']);
});

test('matchesQuery busca por nombre, taller, teléfono y código', () => {
  const c = fresh();
  assert.ok(matchesQuery(c, 'rivas')); assert.ok(matchesQuery(c, '4567')); assert.ok(matchesQuery(c, 'lus abcd efgh'));
  assert.ok(matchesQuery(c, '')); assert.ok(!matchesQuery(c, 'zzzz')); assert.ok(!matchesQuery(c, '12'));
});

/* ---------- Migración de los datos de la demo anterior ---------- */

test('migrateDb: pasa la demo de un solo club a Habituales sin perder compras ni canjes', () => {
  const old = {
    v: 1, config: { goal: 8, reward: 'x' },
    customers: {
      'LUS-AAAA-BBBB': {
        code: 'LUS-AAAA-BBBB', name: 'Vieja', business: 'N', phone: '0414', createdAt: 1,
        events: [
          { id: 'e1', type: 'purchase', ts: 1 }, { id: 'e2', type: 'purchase', ts: 2 }, { id: 'e3', type: 'purchase', ts: 3 },
          { id: 'e4', type: 'void', ts: 4, ref: 'e3' }, { id: 'e5', type: 'purchase', ts: 5 },
        ],
      },
    },
  };
  const db = migrateDb(old, DEFAULT_CONFIG);
  assert.equal(db.v, 2);
  assert.deepEqual(db.config, DEFAULT_CONFIG);
  const c = db.customers['LUS-AAAA-BBBB'];
  assert.equal(hasAccess(c, 'mecanicos'), false);
  assert.ok(c.events.every((e) => e.program === 'habituales'));
  assert.equal(summarize(c, 'habituales', DEFAULT_CONFIG).filled, 3);
  const again = migrateDb(db, DEFAULT_CONFIG);
  assert.equal(again, db, 'una base ya migrada no se toca');
});

test('PROGRAMS describe los dos clubes', () => {
  assert.equal(PROGRAMS.habituales.name, 'Club Clientes Habituales');
  assert.equal(PROGRAMS.mecanicos.name, 'Club Mecánicos');
  assert.equal(PROGRAMS.mecanicos.needsAccess, true);
  assert.equal(PROGRAMS.habituales.needsAccess, false);
});

test('canonPhone: formatos venezolanos e internacionales dan la misma clave', () => {
  for (const raw of ['0414-555-0101', '04145550101', '+58 414 555 0101', '584145550101', '4145550101', '00584145550101']) {
    assert.equal(canonPhone(raw), '584145550101', raw);
  }
  assert.equal(canonPhone('(0212) 555 1234'), '582125551234');
  assert.equal(canonPhone('+1 305 555 0100'), '13055550100');
  assert.equal(canonPhone(''), '');
});

/* ---------- Comprobantes: un ticket solo suma una vez por club y tarjeta ---------- */

const tcfg = (tickets) => ({ ...cfg, tickets: { habituales: 'optional', mecanicos: 'required', series: false, ...tickets } });
const buy = (c, config, program, ticket, extra = {}) =>
  applyEvent(c, config, { now: (clock += 1000), program, type: 'purchase', valid: program === 'mecanicos', ticket, ...extra });
const codeOf = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };

test('comprobante: normalizeTicket ignora espacios, mayúsculas y ceros a la izquierda', () => {
  assert.equal(normalizeTicket(' 000123 '), '123');
  assert.equal(normalizeTicket('f-0045'), 'F-0045');
  assert.equal(normalizeTicket('1 2 3'), '123');
  assert.equal(normalizeTicket('000'), '0');
  assert.equal(normalizeTicket(null), '');
  assert.deepEqual(ticketRules({}), { habituales: 'optional', mecanicos: 'required', series: false });
});

test('comprobante: el mismo ticket no suma dos veces (aunque cambie el formato ni la acción)', () => {
  const config = tcfg({});
  let c = activate(fresh());
  c = applyEvent(c, config, { now: 1, program: 'mecanicos', type: 'purchase', valid: true, ticket: '000123', id: 'a1' });
  for (const t of ['123', ' 123 ', '0123']) {
    assert.equal(codeOf(() => applyEvent(c, config, { now: 2, program: 'mecanicos', type: 'purchase', valid: true, ticket: t, id: `b-${t}` })), 'DUPLICATE_TICKET', t);
  }
  assert.equal(S(c, 'mecanicos').stamps, 1);
  assert.equal(c.events.at(-1).ticket, '123');
});

test('comprobante: obligatorio en Mecánicos, opcional en Habituales; mal formado se rechaza', () => {
  const config = tcfg({});
  assert.equal(codeOf(() => buy(activate(fresh()), config, 'mecanicos', '')), 'TICKET_REQUIRED');
  assert.equal(S(buy(fresh(), config, 'habituales', ''), 'habituales').stamps, 1, 'opcional: sin ticket suma');
  assert.equal(codeOf(() => buy(fresh(), config, 'habituales', 'no vale!')), 'BAD_TICKET');
  assert.equal(codeOf(() => buy(fresh(), tcfg({ habituales: 'required' }), 'habituales', '')), 'TICKET_REQUIRED');
  const off = tcfg({ mecanicos: 'off' });
  let c = buy(activate(fresh()), off, 'mecanicos', '');
  c = buy(c, off, 'mecanicos', '');
  assert.equal(S(c, 'mecanicos').stamps, 2, 'sin comprobantes no se bloquea nada');
  assert.equal(c.events.at(-1).ticket, undefined);
});

test('comprobante: el mismo número en los dos clubes de la tarjeta sí es válido (una compra puede sumar en ambos)', () => {
  const config = tcfg({});
  let c = buy(activate(fresh()), config, 'habituales', '777');
  c = buy(c, config, 'mecanicos', '777');
  assert.deepEqual([S(c, 'habituales').stamps, S(c, 'mecanicos').stamps], [1, 1]);
  assert.equal(codeOf(() => buy(c, config, 'habituales', '777')), 'DUPLICATE_TICKET');
});

test('comprobante: con serie o caja, el número solo es único dentro de su serie', () => {
  const config = tcfg({ series: true });
  let c = buy(fresh(), config, 'habituales', '50', { series: ' a ' });
  c = buy(c, config, 'habituales', '50', { series: 'B' });
  assert.equal(S(c, 'habituales').stamps, 2);
  assert.equal(c.events[0].series, 'A');
  assert.equal(codeOf(() => buy(c, config, 'habituales', '50', { series: 'a' })), 'DUPLICATE_TICKET');
  assert.equal(codeOf(() => buy(c, config, 'habituales', '51', { series: '' })), 'SERIES_REQUIRED');
  assert.equal(codeOf(() => buy(c, config, 'habituales', '51', { series: '??' })), 'BAD_SERIES');
  assert.equal(S(buy(c, config, 'habituales', '', { series: '' }), 'habituales').stamps, 3, 'opcional y vacío: no pide serie');
});

test('comprobante: anular libera el ticket para registrarlo bien', () => {
  const config = tcfg({});
  let c = buy(fresh(), config, 'habituales', '900');
  c = applyEvent(c, config, { now: 5, program: 'habituales', type: 'void', id: 'v1' });
  assert.equal(S(c, 'habituales').stamps, 0);
  c = buy(c, config, 'habituales', '900');
  assert.equal(S(c, 'habituales').stamps, 1);
});

test('comprobante: repetir el ticket del canje no entrega otro premio ni suma al ciclo siguiente', () => {
  const config = tcfg({});
  let c = activate(fresh());
  for (let i = 1; i <= 5; i++) c = buy(c, config, 'mecanicos', `T${i}`);
  c = applyEvent(c, config, { now: 50, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', ticket: 'T6', id: 'r1' });
  assert.deepEqual([S(c, 'mecanicos').stamps, S(c, 'mecanicos').redemptions], [0, 1]);
  assert.equal(c.events.at(-1).ticket, 'T6');
  // el ticket del canje, como compra nueva: no suma el sello 1 del ciclo siguiente
  assert.equal(codeOf(() => buy(c, config, 'mecanicos', 't6')), 'DUPLICATE_TICKET');
  assert.equal(S(c, 'mecanicos').stamps, 0);
  // ni como segundo canje cuando la tarjeta vuelve a estar completa
  for (let i = 7; i <= 11; i++) c = buy(c, config, 'mecanicos', `T${i}`);
  assert.equal(codeOf(() => applyEvent(c, config, { now: 90, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', ticket: 'T6', id: 'r2' })), 'DUPLICATE_TICKET');
  assert.equal(S(c, 'mecanicos').redemptions, 1);
  // un canje sin ticket (obligatorio) tampoco pasa
  assert.equal(codeOf(() => applyEvent(c, config, { now: 91, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', id: 'r3' })), 'TICKET_REQUIRED');
  // con un ticket nuevo sí se entrega, y el ciclo vuelve a cero
  c = applyEvent(c, config, { now: 92, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', ticket: 'T12', id: 'r4' });
  assert.deepEqual([S(c, 'mecanicos').stamps, S(c, 'mecanicos').redemptions], [0, 2]);
});

test('comprobante: el café de Habituales se hace en una compra con su comprobante; anular el canje lo libera', () => {
  const config = tcfg({});
  let c = fresh();
  for (let i = 1; i <= 10; i++) c = buy(c, config, 'habituales', `H${i}`);
  c = applyEvent(c, config, { now: 70, program: 'habituales', type: 'redeem', id: 'cafe1', ticket: 'H11' });
  assert.equal(c.events.at(-1).ticket, 'H11');
  assert.equal(S(c, 'habituales').stamps, 0);
  assert.equal(codeOf(() => applyEvent(c, config, { now: 71, program: 'habituales', type: 'purchase', ticket: 'H11' })), 'DUPLICATE_TICKET');
  c = applyEvent(c, config, { now: 72, program: 'habituales', type: 'void', id: 'vc1' });
  assert.equal(S(c, 'habituales').stamps, 10, 'el café vuelve a estar pendiente');
  c = applyEvent(c, config, { now: 73, program: 'habituales', type: 'redeem', id: 'cafe2', ticket: 'H11' }); // el ticket quedó libre
  assert.equal(S(c, 'habituales').redemptions, 1);
  let m = activate(fresh());
  for (let i = 1; i <= 5; i++) m = buy(m, config, 'mecanicos', `M${i}`);
  m = applyEvent(m, config, { now: 80, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', ticket: 'M6', id: 'rr1' });
  m = applyEvent(m, config, { now: 81, program: 'mecanicos', type: 'void', id: 'vv1' });
  assert.equal(S(m, 'mecanicos').stamps, 5);
  m = applyEvent(m, config, { now: 82, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-02', ticket: 'M6', id: 'rr2' });
  assert.equal(S(m, 'mecanicos').redemptions, 1);
});

test('comprobante: validateConfig revisa los modos y la serie', () => {
  const ok = { ...DEFAULT_CONFIG, mecanicos: { ...DEFAULT_CONFIG.mecanicos } };
  assert.deepEqual(validateConfig(ok), {});
  const bad = validateConfig({ ...ok, tickets: { habituales: 'siempre', mecanicos: 'off', series: 'si' } });
  assert.deepEqual(Object.keys(bad).sort(), ['tickets.habituales', 'tickets.series']);
});

/* ---- un comprobante solo vale para una tarjeta (otherCard lo aporta quien guarda los datos) */

const card = (name) => ({ ...makeCustomer({ name, business: 'Taller', phone: '04140000000' }, `LUS-${name}`, 0) });

test('comprobante: otra tarjeta que ya lo tiene lo rechaza, en cualquier club y escrito de cualquier forma', () => {
  const config = tcfg({});
  const a = buy(buy(activate(card('AAAA')), config, 'habituales', '777'), config, 'mecanicos', '777');
  const other = (series, t) => ticketHolder(a, series, t);
  assert.deepEqual([S(a, 'habituales').stamps, S(a, 'mecanicos').stamps], [1, 1], 'en su tarjeta cuenta en los dos clubes');
  const b = activate(card('BBBB'));
  for (const [program, t] of [['habituales', '777'], ['habituales', ' 0777'], ['mecanicos', '777']]) {
    let err;
    try { buy(b, config, program, t, { otherCard: other }); } catch (e) { err = e; }
    assert.equal(err?.code, 'TICKET_OTHER_CARD', `${program} ${t}`);
    assert.equal(err.info.name, 'AAAA');
    assert.equal(err.info.type, 'purchase');
  }
  assert.equal(b.events.length, 1, 'la tarjeta rechazada no cambia (solo la activación)');
});

test('comprobante: una compra anulada libera el comprobante para otras tarjetas', () => {
  const config = tcfg({});
  let a = buy(card('AAAA'), config, 'habituales', '900');
  assert.equal(ticketHolder(a, '', '900')?.name, 'AAAA');
  a = applyEvent(a, config, { now: 9e6, program: 'habituales', type: 'void' });
  assert.equal(ticketHolder(a, '', '900'), null);
});

test('comprobante: con serie o caja, la misma serie y número solo vale para una tarjeta', () => {
  const config = tcfg({ series: true });
  const a = buy(card('AAAA'), config, 'habituales', '70', { series: 'caja1' });
  const other = (series, t) => ticketHolder(a, series, t);
  assert.equal(codeOf(() => buy(card('BBBB'), config, 'habituales', '070', { series: 'CAJA1', otherCard: other })), 'TICKET_OTHER_CARD');
  assert.equal(S(buy(card('BBBB'), config, 'habituales', '70', { series: 'caja2', otherCard: other }), 'habituales').stamps, 1);
});

test('comprobante: repetir en otra tarjeta el ticket de un canje no entrega premio ni suma sello', () => {
  const config = tcfg({});
  let a = activate(card('AAAA'));
  for (let i = 1; i <= 5; i++) a = buy(a, config, 'mecanicos', `R${i}`);
  a = applyEvent(a, config, { now: 5e6, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', ticket: 'R6' });
  assert.equal(S(a, 'mecanicos').stamps, 0);
  const other = (series, t) => ticketHolder(a, series, t);
  let b = activate(card('BBBB'));
  for (let i = 1; i <= 5; i++) b = buy(b, config, 'mecanicos', `Q${i}`);
  assert.equal(codeOf(() => applyEvent(b, config, { now: 6e6, program: 'mecanicos', type: 'redeem', valid: true, giftRef: 'EMP-01', ticket: 'r6', otherCard: other })), 'TICKET_OTHER_CARD');
  assert.equal(S(b, 'mecanicos').stamps, 5, 'sigue pendiente, sin entregar');
  // y en la tarjeta que canjeó, ese ticket no suma el sello 1 del ciclo siguiente
  assert.equal(codeOf(() => buy(a, config, 'mecanicos', 'R6')), 'DUPLICATE_TICKET');
  assert.equal(S(a, 'mecanicos').stamps, 0);
});

/* ---- café en la undécima compra, también el mismo día, siempre con un comprobante distinto y válido */

test('café: la configuración por defecto lo permite el mismo día, y pide comprobante aunque Habituales no lo pida', () => {
  assert.equal(DEFAULT_CONFIG.habituales.sameDayRedeem, true);
  for (const modo of ['off', 'optional', 'required']) {
    const config = { ...cfg, habituales: { goal: 10 }, tickets: { habituales: modo, mecanicos: 'required', series: false } };
    let c = fresh();
    for (let i = 1; i <= 10; i++) c = applyEvent(c, config, { program: 'habituales', type: 'purchase', ticket: modo === 'off' ? '' : `H${i}`, now: 100 + i });
    assert.equal(summarize(c, 'habituales', config).ready, true, `${modo}: el décimo sello desbloquea el café`);
    assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'redeem', now: 200 })), 'TICKET_REQUIRED', `${modo}: sin comprobante no se entrega`);
    assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: '   ', now: 201 })), 'TICKET_REQUIRED');
  }
});

test('café: undécima compra el mismo día con otro comprobante: se entrega, vuelve a cero y no suma sello', () => {
  const config = { ...cfg, habituales: { goal: 10 }, tickets: { habituales: 'required', mecanicos: 'required', series: false } };
  let c = fresh();
  for (let i = 1; i <= 10; i++) c = applyEvent(c, config, { program: 'habituales', type: 'purchase', ticket: `H${i}`, now: 1000 + i });
  // el mismo comprobante del décimo sello no sirve para el café
  assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: 'h10', now: 1500 })), 'DUPLICATE_TICKET');
  assert.equal(summarize(c, 'habituales', config).ready, true, 'sigue el premio disponible');
  // un comprobante que ya está en otra tarjeta tampoco
  const other = (series, t) => (t === 'AJENO' ? { name: 'Otra', ts: 1, by: 'Caja' } : null);
  assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: 'ajeno', now: 1501, otherCard: other })), 'TICKET_OTHER_CARD');
  // uno distinto y válido, minutos después y el mismo día: se entrega
  const done = applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: 'H11', id: 'cafe-1', now: 1600 });
  const last = done.events.at(-1);
  assert.deepEqual([last.type, last.consumedPurchase, last.after.stamps, last.ticket], ['redeem', true, 0, 'H11']);
  assert.equal(summarize(done, 'habituales', config).stamps, 0, 'la tarjeta vuelve a cero: la undécima compra no suma sello');
  // repetir el comprobante del café: ni otro café ni sello en el ciclo nuevo
  assert.equal(codeOf(() => applyEvent(done, config, { program: 'habituales', type: 'purchase', ticket: 'h11', now: 1700 })), 'DUPLICATE_TICKET');
  assert.equal(codeOf(() => applyEvent(done, config, { program: 'habituales', type: 'redeem', ticket: 'H11', now: 1701 })), 'DUPLICATE_TICKET');
  assert.equal(summarize(done, 'habituales', config).stamps, 0);
  // reintento del mismo canje (mismo identificador): no se duplica
  assert.equal(applyEvent(done, config, { program: 'habituales', type: 'redeem', ticket: 'H11', id: 'cafe-1', now: 1800 }), done);
  // la compra siguiente, con otro comprobante, es el sello 1
  const next = applyEvent(done, config, { program: 'habituales', type: 'purchase', ticket: 'H12', now: 1900 });
  assert.equal(summarize(next, 'habituales', config).stamps, 1);
});

test('café: con serie o caja, la undécima compra también la pide', () => {
  const config = { ...cfg, habituales: { goal: 10 }, tickets: { habituales: 'optional', mecanicos: 'required', series: true } };
  let c = fresh();
  for (let i = 1; i <= 10; i++) c = applyEvent(c, config, { program: 'habituales', type: 'purchase', ticket: `${i}`, series: 'A', now: 1000 + i });
  assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: '11', now: 2000 })), 'SERIES_REQUIRED');
  assert.equal(codeOf(() => applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: '010', series: 'a', now: 2001 })), 'DUPLICATE_TICKET', 'el 10 de la caja A ya está usado');
  assert.equal(applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: '11', series: 'A', now: 2002 }).events.at(-1).type, 'redeem');
  assert.equal(applyEvent(c, config, { program: 'habituales', type: 'redeem', ticket: '10', series: 'B', now: 2003 }).events.at(-1).type, 'redeem', 'el mismo número en otra caja es otro comprobante');
});
