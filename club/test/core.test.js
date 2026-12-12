import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALPHABET, generateCode, extractCode, validateSignup, validateConfig, makeCustomer,
  applyEvent, summarize, historyOf, matchesQuery, normalizePhone,
} from '../js/core.js';

const cfg = { goal: 3, reward: 'Premio de prueba' };
const fresh = () => makeCustomer({ name: ' Carlos  Rivas ', business: 'Taller Rivas', phone: '0414-123 4567' }, 'LUS-ABCD-EFGH', 1000);
const buy = (c, now, note) => applyEvent(c, cfg, { type: 'purchase', now, note });

test('generateCode: formato, alfabeto sin ambiguos y unicidad', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const code = generateCode();
    assert.match(code, /^LUS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    for (const ch of code.slice(4).replace('-', '')) assert.ok(ALPHABET.includes(ch));
    seen.add(code);
  }
  assert.equal(seen.size, 2000);
  assert.ok(!/[ILO01]/.test([...seen].join('').replaceAll('LUS', '')));
});

test('generateCode: reparto sin sesgo (rechaza bytes que sobran)', () => {
  // 255 no es < 248, así que debe descartarse y usar el siguiente byte.
  const bytes = [255, ...new Array(15).fill(0)];
  const code = generateCode((a) => { a.set(bytes); return a; });
  assert.equal(code, 'LUS-AAAA-AAAA');
});

test('extractCode: acepta texto de QR, enlaces, minúsculas y espacios', () => {
  assert.equal(extractCode('LUS-7K3Q-9XPM'), 'LUS-7K3Q-9XPM');
  assert.equal(extractCode('  lus 7k3q 9xpm '), 'LUS-7K3Q-9XPM');
  assert.equal(extractCode('lus7k3q9xpm'), 'LUS-7K3Q-9XPM');
  assert.equal(extractCode('https://club.ejemplo.com/#t?c=LUS-7K3Q-9XPM'), 'LUS-7K3Q-9XPM');
});

test('extractCode: rechaza lo que no es un código', () => {
  for (const bad of ['', 'hola', 'LUS-7K3Q', 'LUS-7K3O-9XPM', 'LUS-7K30-9XPM', 'LUS-7K1Q-9XPM', null, undefined, 42]) {
    assert.equal(extractCode(bad), null, String(bad));
  }
});

test('validateSignup', () => {
  assert.deepEqual(validateSignup({ name: 'Ana', business: 'Café Sol', phone: '0412 555 1234', consent: true }), {});
  const e = validateSignup({ name: '', business: ' ', phone: '12', consent: false });
  assert.deepEqual(Object.keys(e).sort(), ['business', 'consent', 'name', 'phone']);
});

test('normalizePhone conserva el + inicial y quita el resto de símbolos', () => {
  assert.equal(normalizePhone('+58 (414) 123-4567'), '+584141234567');
  assert.equal(normalizePhone('0414-123 4567'), '04141234567');
});

test('validateConfig', () => {
  assert.deepEqual(validateConfig({ goal: 8, reward: 'x' }), {});
  assert.ok(validateConfig({ goal: 1, reward: 'x' }).goal);
  assert.ok(validateConfig({ goal: 21, reward: 'x' }).goal);
  assert.ok(validateConfig({ goal: 2.5, reward: 'x' }).goal);
  assert.ok(validateConfig({ goal: 'abc', reward: 'x' }).goal);
  assert.ok(validateConfig({ goal: 5, reward: '  ' }).reward);
  assert.ok(validateConfig({ goal: 5, reward: 'x'.repeat(121) }).reward);
});

test('makeCustomer limpia espacios', () => {
  const c = fresh();
  assert.equal(c.name, 'Carlos Rivas');
  assert.equal(c.phone, '04141234567');
  assert.deepEqual(c.events, []);
});

test('progreso: compras suman hasta la meta', () => {
  let c = fresh();
  assert.equal(summarize(c, cfg).filled, 0);
  c = buy(c, 2000); c = buy(c, 3000);
  const s = summarize(c, cfg);
  assert.equal(s.filled, 2); assert.equal(s.remaining, 1); assert.equal(s.ready, false);
  assert.equal(s.lastPurchaseAt, 3000);
});

test('canje: solo al llegar a la meta, y reinicia el ciclo', () => {
  let c = fresh();
  c = buy(c, 2000); c = buy(c, 3000);
  assert.throws(() => applyEvent(c, cfg, { type: 'redeem', now: 3500 }), { code: 'NOT_READY' });
  c = buy(c, 4000);
  assert.equal(summarize(c, cfg).ready, true);
  c = applyEvent(c, cfg, { type: 'redeem', now: 5000 });
  const s = summarize(c, cfg);
  assert.equal(s.inCycle, 0); assert.equal(s.redemptions, 1); assert.equal(s.totalPurchases, 3); assert.equal(s.ready, false);
});

test('compras de más antes del canje se conservan para el siguiente ciclo', () => {
  let c = fresh();
  for (let i = 0; i < 4; i++) c = buy(c, 2000 + i);
  assert.equal(summarize(c, cfg).extra, 1);
  c = applyEvent(c, cfg, { type: 'redeem', now: 9000 });
  assert.equal(summarize(c, cfg).inCycle, 1);
});

test('cambiar la meta no reescribe canjes ya hechos', () => {
  let c = fresh();
  for (let i = 0; i < 3; i++) c = buy(c, 2000 + i);
  c = applyEvent(c, cfg, { type: 'redeem', now: 9000 });
  const nueva = { goal: 5, reward: 'Otro' };
  const s = summarize(c, nueva);
  assert.equal(s.inCycle, 0);
  assert.equal(s.goal, 5);
  assert.equal(c.events.at(-1).goal, 3);
  assert.equal(c.events.at(-1).reward, 'Premio de prueba');
});

test('anular quita el último movimiento vigente y deja rastro', () => {
  let c = fresh();
  c = buy(c, 2000); c = buy(c, 3000);
  c = applyEvent(c, cfg, { type: 'void', now: 3100 });
  assert.equal(summarize(c, cfg).filled, 1);
  c = applyEvent(c, cfg, { type: 'void', now: 3200 });
  assert.equal(summarize(c, cfg).filled, 0);
  assert.throws(() => applyEvent(c, cfg, { type: 'void', now: 3300 }), { code: 'NOTHING_TO_VOID' });
  assert.equal(c.events.length, 4);
});

test('anular un canje devuelve la tarjeta a "lista"', () => {
  let c = fresh();
  for (let i = 0; i < 3; i++) c = buy(c, 2000 + i);
  c = applyEvent(c, cfg, { type: 'redeem', now: 9000 });
  c = applyEvent(c, cfg, { type: 'void', now: 9100 });
  assert.equal(summarize(c, cfg).ready, true);
  assert.equal(summarize(c, cfg).redemptions, 0);
});

test('applyEvent no muta la tarjeta original y rechaza tipos raros', () => {
  const c = fresh();
  const c2 = buy(c, 2000);
  assert.equal(c.events.length, 0); assert.equal(c2.events.length, 1);
  assert.throws(() => applyEvent(c, cfg, { type: 'regalo' }), { code: 'BAD_TYPE' });
});

test('la nota se recorta y los ids no se repiten', () => {
  let c = fresh();
  c = buy(c, 2000, 'x'.repeat(200)); c = buy(c, 2000);
  assert.equal(c.events[0].note.length, 80);
  assert.notEqual(c.events[0].id, c.events[1].id);
});

test('historyOf: recientes primero, sin anulados', () => {
  let c = fresh();
  c = buy(c, 2000, 'a'); c = buy(c, 3000, 'b'); c = applyEvent(c, cfg, { type: 'void', now: 3100 });
  assert.deepEqual(historyOf(c).map((e) => e.note), ['a']);
});

test('matchesQuery busca por nombre, taller, teléfono y código', () => {
  const c = fresh();
  assert.ok(matchesQuery(c, 'rivas'));
  assert.ok(matchesQuery(c, 'taller'));
  assert.ok(matchesQuery(c, '4567'));
  assert.ok(matchesQuery(c, 'lus abcd efgh'));
  assert.ok(matchesQuery(c, ''));
  assert.ok(!matchesQuery(c, 'zzzz'));
  assert.ok(!matchesQuery(c, '12'), 'menos de 4 dígitos no busca por teléfono');
});
