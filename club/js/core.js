// Lógica pura del Club de Talleres Lusitana: dos tarjetas (Habituales y Mecánicos).
// No toca el DOM ni el almacenamiento: se prueba con `node --test club/test/core.test.js`.

// Sin I, L, O, 0 ni 1 para que el código no se confunda al dictarlo o leerlo.
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PREFIX = 'LUS';

export const LIMITS = {
  goalMin: 2, goalMax: 20, giftQtyMin: 1, giftQtyMax: 50,
  refsMax: 20, refMax: 30, refLabelMax: 60, noteMax: 80,
};

/**
 * Reglas de cada club.
 * - needsAccess: la tarjeta solo existe para quien el personal activó.
 * - validPurchaseRequired: el sello solo cuenta si la compra incluye repuestos de
 *   máquinas de café o rebanadoras (el personal lo confirma al registrarla).
 * - redeemUsesPurchase: el canje se hace EN una compra válida y esa compra se gasta
 *   en el canje: no suma al ciclo siguiente.
 */
export const PROGRAMS = {
  habituales: { id: 'habituales', name: 'Club Clientes Habituales', short: 'Habituales', needsAccess: false, validPurchaseRequired: false, redeemUsesPurchase: false },
  mecanicos: { id: 'mecanicos', name: 'Club Mecánicos', short: 'Mecánicos', needsAccess: true, validPurchaseRequired: true, redeemUsesPurchase: true },
};
export const PROGRAM_IDS = Object.keys(PROGRAMS);

export const DEFAULT_CONFIG = {
  habituales: { goal: 10 },
  mecanicos: { goal: 5, giftQty: 5, refs: [] },
};

const fail = (code, msg) => Object.assign(new Error(msg), { code });

/* ---------- Identificación ---------- */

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

/**
 * Teléfono canónico: solo dígitos y con código de país (Venezuela, 58, si falta).
 * Es la clave con la que el servidor identifica el teléfono registrado; debe dar
 * lo mismo que club.canon_phone() en la base de datos (hay una prueba que lo comprueba).
 */
export function canonPhone(raw) {
  const s = String(raw ?? '').trim();
  const d = s.replace(/\D/g, '');
  if (s.startsWith('+')) return d;
  if (d.startsWith('00')) return d.slice(2);
  if (d.length === 11 && d[0] === '0') return `58${d.slice(1)}`;
  if (d.length === 10 && (d[0] === '2' || d[0] === '4')) return `58${d}`;
  return d;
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

export function makeCustomer({ name, business, phone }, code, now) {
  return {
    code,
    name: String(name).trim().replace(/\s+/g, ' '),
    business: String(business).trim().replace(/\s+/g, ' '),
    phone: normalizePhone(phone),
    createdAt: now,
    mechanic: { active: false },
    events: [],
  };
}

export const hasAccess = (customer, program) =>
  !PROGRAMS[program]?.needsAccess || customer.mechanic?.active === true;

/* ---------- Configuración ---------- */

const isInt = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

export function validateConfig(config) {
  const errors = {};
  const { goalMin: gMin, goalMax: gMax } = LIMITS;
  const goalMsg = `La meta debe ser un número entero entre ${gMin} y ${gMax}.`;
  if (!isInt(Number(config?.habituales?.goal), gMin, gMax)) errors['habituales.goal'] = goalMsg;
  const m = config?.mecanicos ?? {};
  if (!isInt(Number(m.goal), gMin, gMax)) errors['mecanicos.goal'] = goalMsg;
  if (!isInt(Number(m.giftQty), LIMITS.giftQtyMin, LIMITS.giftQtyMax)) {
    errors['mecanicos.giftQty'] = `La cantidad debe ser un entero entre ${LIMITS.giftQtyMin} y ${LIMITS.giftQtyMax}.`;
  }
  const refs = Array.isArray(m.refs) ? m.refs : [];
  const seen = new Set();
  for (const r of refs) {
    const ref = String(r.ref ?? '').trim();
    if (!ref || ref.length > LIMITS.refMax || String(r.label ?? '').length > LIMITS.refLabelMax) {
      errors['mecanicos.refs'] = `Cada referencia necesita un código de hasta ${LIMITS.refMax} caracteres y una descripción de hasta ${LIMITS.refLabelMax}.`;
      break;
    }
    if (seen.has(ref.toLowerCase())) { errors['mecanicos.refs'] = `La referencia ${ref} está repetida.`; break; }
    seen.add(ref.toLowerCase());
  }
  if (!errors['mecanicos.refs'] && refs.length > LIMITS.refsMax) errors['mecanicos.refs'] = `Máximo ${LIMITS.refsMax} referencias.`;
  return errors;
}

/** Texto de ajustes → lista. Una referencia por línea: `CÓDIGO | descripción` (o `CÓDIGO - descripción`). */
export function parseRefs(text) {
  return String(text ?? '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(.*?)(?:\s*\|\s*|\s+[-–]\s+|\t)(.*)$/);
    return m ? { ref: m[1].trim(), label: m[2].trim() } : { ref: line, label: '' };
  });
}
export const formatRefs = (refs) => refs.map((r) => (r.label ? `${r.ref} | ${r.label}` : r.ref)).join('\n');

/* ---------- Estado de cada tarjeta ---------- */

const STAMP_TYPES = new Set(['purchase', 'redeem']);

/** Movimientos vigentes de un club (sin anulaciones, sin los anulados, sin activaciones). */
function activeOf(customer, program) {
  const voided = new Set(customer.events.filter((e) => e.type === 'void').map((e) => e.ref));
  return customer.events.filter((e) => e.program === program && STAMP_TYPES.has(e.type) && !voided.has(e.id));
}

/**
 * Estado de una tarjeta. Cada movimiento guarda los sellos que quedaron tras
 * aplicarlo (`after`), así cambiar la meta después no reescribe el pasado.
 */
export function summarize(customer, program, config) {
  const goal = config[program].goal;
  const act = activeOf(customer, program);
  const stamps = act.length ? act[act.length - 1].after.stamps : 0;
  const bought = act.filter((e) => e.type === 'purchase' || e.consumedPurchase);
  return {
    program,
    goal,
    access: hasAccess(customer, program),
    stamps,
    filled: Math.min(stamps, goal),
    remaining: Math.max(goal - stamps, 0),
    ready: stamps >= goal,
    redemptions: act.filter((e) => e.type === 'redeem').length,
    totalPurchases: bought.length,
    lastPurchaseAt: bought.length ? bought[bought.length - 1].ts : null,
    lastEvent: act.length ? act[act.length - 1] : null,
  };
}

/**
 * Aplica un movimiento y devuelve una tarjeta nueva (no muta la original).
 *
 *   program  'habituales' | 'mecanicos'
 *   type     'purchase' | 'redeem' | 'void' | 'access' (activar/desactivar mecánico)
 *   id       identificador de la acción, generado por quien la pide. Si ya existe en la
 *            tarjeta, no se hace nada y se devuelve la misma tarjeta: así una doble
 *            pulsación o un reintento no duplican sellos ni canjes.
 *   valid    la compra incluye repuestos de máquinas de café o rebanadoras (mecánicos)
 *   giftRef  referencia de empacadura entregada (canje de mecánicos)
 *   active   true/false para `access`
 *
 * Lanza `Error` con `code`: BAD_PROGRAM, BAD_TYPE, NO_ACCESS, INVALID_PURCHASE,
 * REWARD_READY, NOT_READY, BAD_REF, NOTHING_TO_VOID.
 */
export function applyEvent(customer, config, { program, type, id, note = '', now = Date.now(), staff = '', valid = false, giftRef = '', active } = {}) {
  const rule = PROGRAMS[program];
  if (!rule) throw fail('BAD_PROGRAM', `Club desconocido: ${program}`);
  const eventId = id || `e${now.toString(36)}${customer.events.length.toString(36)}`;
  if (customer.events.some((e) => e.id === eventId)) return customer;

  const cleanNote = String(note ?? '').trim().slice(0, LIMITS.noteMax);
  const base = { id: eventId, program, type, ts: now, note: cleanNote, staff };
  const add = (event) => ({ ...customer, events: [...customer.events, event] });

  if (type === 'access') {
    if (!rule.needsAccess) throw fail('BAD_TYPE', 'Este club no necesita activación.');
    const next = active === true;
    if ((customer.mechanic?.active === true) === next) return customer;
    return { ...add({ ...base, active: next }), mechanic: { active: next, ts: now } };
  }

  if (type === 'void') {
    const last = activeOf(customer, program).at(-1);
    if (!last) throw fail('NOTHING_TO_VOID', 'No hay movimientos que anular.');
    return add({ ...base, ref: last.id });
  }

  if (type !== 'purchase' && type !== 'redeem') throw fail('BAD_TYPE', `Movimiento desconocido: ${type}`);
  if (!hasAccess(customer, program)) throw fail('NO_ACCESS', 'Este cliente no tiene activada la tarjeta.');

  const state = summarize(customer, program, config);
  const goal = config[program].goal;

  if (type === 'purchase') {
    if (rule.validPurchaseRequired && valid !== true) throw fail('INVALID_PURCHASE', 'La compra debe incluir repuestos de máquinas de café o rebanadoras.');
    if (state.ready) throw fail('REWARD_READY', 'La tarjeta está completa: primero se entrega el premio.');
    return add({ ...base, valid: valid === true, after: { stamps: state.stamps + 1 } });
  }

  // redeem
  if (!state.ready) throw fail('NOT_READY', 'Todavía no alcanza la meta.');
  const event = { ...base, goal, after: { stamps: 0 } };
  if (rule.redeemUsesPurchase) {
    if (valid !== true) throw fail('INVALID_PURCHASE', 'La compra debe incluir repuestos de máquinas de café o rebanadoras.');
    const found = (config[program].refs ?? []).find((r) => r.ref.toLowerCase() === String(giftRef).trim().toLowerCase());
    if (!found) throw fail('BAD_REF', 'Elige una referencia de empacadura autorizada.');
    Object.assign(event, { valid: true, consumedPurchase: true, giftQty: config[program].giftQty, giftRef: found.ref, giftLabel: found.label });
  }
  return add(event);
}

/** Movimientos de un club para mostrar: más recientes primero, sin anulados. */
export function historyOf(customer, program, limit = 10) {
  return activeOf(customer, program).slice().reverse().slice(0, limit);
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

/* ---------- Migración de la demo anterior (un solo club) ---------- */

/** v1 (una sola tarjeta) → v2 (dos clubes). Las compras viejas pasan a Habituales. */
export function migrateDb(db, defaults = DEFAULT_CONFIG) {
  if (db?.v === 2) return db;
  const goal = defaults.habituales.goal;
  const customers = {};
  for (const [code, old] of Object.entries(db?.customers ?? {})) {
    const voided = new Set(old.events.filter((e) => e.type === 'void').map((e) => e.ref));
    let stamps = 0;
    const events = old.events.map((e) => {
      const event = { ...e, program: 'habituales' };
      if (e.type === 'purchase' && !voided.has(e.id)) stamps = Math.min(stamps + 1, goal);
      else if (e.type === 'redeem' && !voided.has(e.id)) stamps = 0;
      if (STAMP_TYPES.has(e.type)) event.after = { stamps };
      return event;
    });
    customers[code] = { ...old, mechanic: { active: false }, events };
  }
  return { v: 2, config: structuredClone(defaults), customers };
}
