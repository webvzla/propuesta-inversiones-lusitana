// Lógica pura del Club de Talleres Lusitana.
// No toca el DOM ni el almacenamiento: se prueba con `node --test club/test`.

// Sin I, L, O, 0 ni 1 para que el código no se confunda al dictarlo o leerlo.
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PREFIX = 'LUS';

export const LIMITS = { goalMin: 2, goalMax: 20, rewardMax: 120, noteMax: 80 };

/** Código único `LUS-XXXX-XXXX` (8 caracteres, ~8,5 × 10¹¹ combinaciones). */
export function generateCode(fillRandom = (a) => globalThis.crypto.getRandomValues(a)) {
  const limit = 256 - (256 % ALPHABET.length); // descarta bytes que sesgarían el reparto
  let out = '';
  while (out.length < 8) {
    const buf = fillRandom(new Uint8Array(16));
    for (const b of buf) {
      if (b < limit && out.length < 8) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return `${PREFIX}-${out.slice(0, 4)}-${out.slice(4)}`;
}

/**
 * Saca un código válido de lo que llegue: el texto de un QR, un enlace, lo que
 * alguien escriba con espacios o minúsculas. Devuelve null si no hay código.
 */
export function extractCode(input) {
  if (typeof input !== 'string') return null;
  const m = input.toUpperCase().match(/LUS[\s_-]*([A-Z0-9]{4})[\s_-]*([A-Z0-9]{4})/);
  if (!m) return null;
  const body = m[1] + m[2];
  for (const ch of body) if (!ALPHABET.includes(ch)) return null;
  return `${PREFIX}-${m[1]}-${m[2]}`;
}

export function normalizePhone(raw) {
  const s = String(raw ?? '').trim();
  const digits = s.replace(/\D/g, '');
  return s.startsWith('+') ? `+${digits}` : digits;
}

export function validateSignup({ name, business, phone, consent }) {
  const errors = {};
  if (String(name ?? '').trim().length < 2) errors.name = 'Escribe tu nombre.';
  if (String(business ?? '').trim().length < 2) errors.business = 'Escribe el nombre de tu taller o negocio.';
  const digits = normalizePhone(phone).replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) errors.phone = 'Escribe un teléfono válido, con código de área.';
  if (!consent) errors.consent = 'Necesitamos tu permiso para guardar estos datos.';
  return errors;
}

export function validateConfig({ goal, reward }) {
  const errors = {};
  const g = Number(goal);
  if (!Number.isInteger(g) || g < LIMITS.goalMin || g > LIMITS.goalMax) {
    errors.goal = `La meta debe ser un número entero entre ${LIMITS.goalMin} y ${LIMITS.goalMax}.`;
  }
  const r = String(reward ?? '').trim();
  if (!r) errors.reward = 'Describe el beneficio.';
  else if (r.length > LIMITS.rewardMax) errors.reward = `Máximo ${LIMITS.rewardMax} caracteres.`;
  return errors;
}

export function makeCustomer({ name, business, phone }, code, now) {
  return {
    code,
    name: String(name).trim().replace(/\s+/g, ' '),
    business: String(business).trim().replace(/\s+/g, ' '),
    phone: normalizePhone(phone),
    createdAt: now,
    events: [],
  };
}

/** Eventos vigentes: sin anulaciones ni los eventos anulados. */
export function activeEvents(customer) {
  const voided = new Set(customer.events.filter((e) => e.type === 'void').map((e) => e.ref));
  return customer.events.filter((e) => e.type !== 'void' && !voided.has(e.id));
}

/**
 * Estado de la tarjeta. Cada canje descuenta la meta que regía cuando se hizo,
 * así que cambiar la meta después no reescribe el pasado.
 */
export function summarize(customer, config) {
  const active = activeEvents(customer);
  const purchases = active.filter((e) => e.type === 'purchase');
  const redeems = active.filter((e) => e.type === 'redeem');
  const consumed = redeems.reduce((n, e) => n + e.goal, 0);
  const inCycle = Math.max(purchases.length - consumed, 0);
  const goal = config.goal;
  const ready = inCycle >= goal;
  return {
    goal,
    reward: config.reward,
    totalPurchases: purchases.length,
    redemptions: redeems.length,
    inCycle,
    filled: Math.min(inCycle, goal),
    extra: Math.max(inCycle - goal, 0),
    remaining: Math.max(goal - inCycle, 0),
    ready,
    lastPurchaseAt: purchases.length ? purchases[purchases.length - 1].ts : null,
    lastEvent: active.length ? active[active.length - 1] : null,
  };
}

const newEventId = (now, n) => `e${now.toString(36)}${n.toString(36)}`;

/**
 * Aplica un movimiento y devuelve una tarjeta nueva (no muta la original).
 * Lanza `Error` con `code` = NOT_READY | NOTHING_TO_VOID | BAD_TYPE.
 */
export function applyEvent(customer, config, { type, note = '', now = Date.now(), staff = '' }) {
  const fail = (code, msg) => Object.assign(new Error(msg), { code });
  const cleanNote = String(note ?? '').trim().slice(0, LIMITS.noteMax);
  const id = newEventId(now, customer.events.length);
  let event;
  if (type === 'purchase') {
    event = { id, type, ts: now, note: cleanNote, staff };
  } else if (type === 'redeem') {
    if (!summarize(customer, config).ready) throw fail('NOT_READY', 'Todavía no alcanza la meta.');
    event = { id, type, ts: now, note: cleanNote, staff, goal: config.goal, reward: config.reward };
  } else if (type === 'void') {
    const active = activeEvents(customer);
    const last = active[active.length - 1];
    if (!last) throw fail('NOTHING_TO_VOID', 'No hay movimientos que anular.');
    event = { id, type, ts: now, ref: last.id, note: cleanNote, staff };
  } else {
    throw fail('BAD_TYPE', `Movimiento desconocido: ${type}`);
  }
  return { ...customer, events: [...customer.events, event] };
}

/** Movimientos para mostrar al cliente: más recientes primero, sin anulados. */
export function historyOf(customer, limit = 10) {
  return activeEvents(customer).slice().reverse().slice(0, limit);
}

export function matchesQuery(customer, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return true;
  const code = extractCode(q);
  if (code && code === customer.code) return true;
  const digits = q.replace(/\D/g, '');
  return (
    customer.name.toLowerCase().includes(q) ||
    customer.business.toLowerCase().includes(q) ||
    customer.code.toLowerCase().includes(q) ||
    (digits.length >= 4 && customer.phone.replace(/\D/g, '').includes(digits))
  );
}
