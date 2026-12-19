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
 * - redeemUsesPurchase: el canje se hace EN una compra (la visita siguiente a la meta) y esa compra se
 *   gasta en el canje: no suma al ciclo siguiente. Pasa en los dos clubes.
 * - gift: el premio son empacaduras de una referencia autorizada (solo Mecánicos).
 */
export const PROGRAMS = {
  habituales: { id: 'habituales', name: 'Club Clientes Habituales', short: 'Habituales', needsAccess: false, validPurchaseRequired: false, redeemUsesPurchase: true, gift: false },
  mecanicos: { id: 'mecanicos', name: 'Club Mecánicos', short: 'Mecánicos', needsAccess: true, validPurchaseRequired: true, redeemUsesPurchase: true, gift: true },
};
export const PROGRAM_IDS = Object.keys(PROGRAMS);

/**
 * Comprobante de la compra (ticket, factura o nota): solo puede sumar una vez por club y tarjeta.
 *   off       no se pide ni se guarda
 *   optional  si se escribe, se guarda y no se puede repetir
 *   required  hay que escribirlo en cada compra (y en el canje de Mecánicos, que se hace en una compra)
 * `series`: Lusitana distingue sus comprobantes por serie o caja, y el número solo es único dentro de ella.
 */
export const TICKET_MODES = ['off', 'optional', 'required'];
export const DEFAULT_TICKETS = { habituales: 'optional', mecanicos: 'required', series: false };

/** Zona horaria de la tienda: una «visita» es un día natural en Caracas. */
export const VISIT_TZ = 'America/Caracas';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: VISIT_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
/** Día natural (AAAA-MM-DD) en Caracas. Igual que (ts at time zone 'America/Caracas')::date en el servidor. */
export const visitDay = (ts) => dayFmt.format(new Date(ts));

export const DEFAULT_CONFIG = {
  // sameDayRedeem: el café se entrega en la undécima compra, aunque sea el mismo día del décimo sello, con un
  // comprobante distinto. Apagado exige otro día natural (Caracas); queda como opción del administrador.
  habituales: { goal: 10, sameDayRedeem: true },
  mecanicos: { goal: 5, giftQty: 5, refs: [] },
  tickets: { ...DEFAULT_TICKETS },
};

/** Sin espacios, en mayúsculas y sin ceros a la izquierda si es solo número. Igual que club.norm_ticket() en el servidor. */
export function normalizeTicket(raw) {
  const t = String(raw ?? '').replace(/\s+/g, '').toUpperCase();
  return /^[0-9]+$/.test(t) ? (t.replace(/^0+/, '') || '0') : t;
}
/** ¿Tiene esta tarjeta el comprobante en algún club (sin anular)? Devuelve `{ts, by, type, name}` o null. */
export function ticketHolder(customer, series, ticket) {
  for (const program of Object.keys(PROGRAMS)) {
    const e = activeOf(customer, program).find((x) => x.ticket === ticket && (x.series ?? '') === (series ?? ''));
    if (e) return { ts: e.ts, by: e.staff, type: e.type, name: customer.name };
  }
  return null;
}
export const ticketRules = (config) => ({ ...DEFAULT_TICKETS, ...(config?.tickets ?? {}) });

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
  if (config?.habituales?.sameDayRedeem !== undefined && typeof config.habituales.sameDayRedeem !== 'boolean') {
    errors['habituales.sameDayRedeem'] = 'Indica si el café puede entregarse el mismo día del último sello.';
  }
  const m = config?.mecanicos ?? {};
  if (!isInt(Number(m.goal), gMin, gMax)) errors['mecanicos.goal'] = goalMsg;
  if (!isInt(Number(m.giftQty), LIMITS.giftQtyMin, LIMITS.giftQtyMax)) {
    errors['mecanicos.giftQty'] = `La cantidad debe ser un entero entre ${LIMITS.giftQtyMin} y ${LIMITS.giftQtyMax}.`;
  }
  const t = config?.tickets;
  if (t) {
    for (const k of ['habituales', 'mecanicos']) if (!TICKET_MODES.includes(t[k])) errors[`tickets.${k}`] = 'Elige si se pide el comprobante.';
    if (typeof t.series !== 'boolean') errors['tickets.series'] = 'Indica si los comprobantes tienen serie o caja.';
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
    readySince: stamps >= goal && act.length ? act[act.length - 1].ts : null, // cuándo se desbloqueó el premio
    redemptions: act.filter((e) => e.type === 'redeem').length,
    totalPurchases: bought.length,
    lastPurchaseAt: bought.length ? bought[bought.length - 1].ts : null,
    lastEvent: act.length ? act[act.length - 1] : null,
  };
}

/**
 * ¿Hoy todavía no se puede canjear? Solo si el administrador exigió otro día natural (`habituales.sameDayRedeem` apagado):
 * entonces el premio se desbloquea con el último sello y se entrega desde el día siguiente (Caracas). Por defecto
 * se entrega en la undécima compra aunque sea el mismo día, con un comprobante distinto.
 * Solo aplica a Habituales; el canje de Mecánicos ya se hace en una compra aparte por sus propias reglas.
 */
export function redeemWaits(summary, config, now = Date.now()) {
  return summary.program === 'habituales' && summary.ready && config?.habituales?.sameDayRedeem === false
    && summary.readySince != null && visitDay(summary.readySince) === visitDay(now);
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
 * REWARD_READY, NOT_READY, SAME_VISIT (el premio se entrega en una visita posterior), BAD_REF, NOTHING_TO_VOID, TICKET_REQUIRED, BAD_TICKET, SERIES_REQUIRED, BAD_SERIES,
 * DUPLICATE_TICKET (ya está en este club de esta tarjeta) y TICKET_OTHER_CARD (lo tiene otra tarjeta).
 *
 * `otherCard(series, ticket)` lo aporta quien guarda los datos: devuelve `{ts, by, type, name}` si OTRA tarjeta
 * ya tiene ese comprobante, o null. Aquí no se ven las demás tarjetas.
 */
export function applyEvent(customer, config, { program, type, id, note = '', now = Date.now(), staff = '', valid = false, giftRef = '', active, ticket: rawTicket = '', series: rawSeries = '', otherCard } = {}) {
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

  // Comprobante: lo llevan las compras y el canje que se hace en una compra (Mecánicos). Se comprueba antes que los sellos:
  // repetir el comprobante de un canje no puede ni entregar otro premio ni sumar un sello al ciclo siguiente.
  const rules = ticketRules(config);
  // El café de Habituales siempre pide comprobante (aunque en las compras normales sea opcional): es lo que distingue la
  // undécima compra del décimo sello cuando se entrega el mismo día.
  const mode = program === 'habituales' && type === 'redeem' ? 'required' : rules[program];
  let ticket = null, series = '';
  if ((type === 'purchase' || rule.redeemUsesPurchase) && mode !== 'off') {
    const t = normalizeTicket(rawTicket);
    if (!t) {
      if (mode === 'required') throw fail('TICKET_REQUIRED', 'Escribe el número del comprobante de esta compra.');
    } else {
      if (!/^[A-Z0-9][A-Z0-9./-]{0,29}$/.test(t)) throw fail('BAD_TICKET', 'El comprobante solo puede llevar letras, números, punto, guion y barra (máx. 30).');
      if (rules.series) {
        series = String(rawSeries ?? '').replace(/\s+/g, '').toUpperCase();
        if (!series) throw fail('SERIES_REQUIRED', 'Indica la serie o caja del comprobante.');
        if (!/^[A-Z0-9][A-Z0-9./-]{0,11}$/.test(series)) throw fail('BAD_SERIES', 'La serie o caja solo puede llevar letras, números, punto, guion y barra (máx. 12).');
      }
      // Un comprobante pertenece a una sola tarjeta: si otra ya lo tiene (en cualquier club), gana el primer registro.
      const other = otherCard?.(series, t);
      if (other) throw Object.assign(fail('TICKET_OTHER_CARD', 'Este comprobante ya se registró en otra tarjeta.'), { info: other });
      const prev = activeOf(customer, program).find((e) => e.ticket === t && (e.series ?? '') === series);
      if (prev) throw Object.assign(fail('DUPLICATE_TICKET', 'Este comprobante ya se registró en esta tarjeta.'), { info: { ts: prev.ts, by: prev.staff, type: prev.type } });
      ticket = t;
    }
  }
  const tk = ticket ? { ticket, ...(series ? { series } : {}) } : {};

  if (type === 'purchase') {
    if (rule.validPurchaseRequired && valid !== true) throw fail('INVALID_PURCHASE', 'La compra debe incluir repuestos de máquinas de café o rebanadoras.');
    if (state.ready) throw fail('REWARD_READY', 'La tarjeta está completa: primero se entrega el premio.');
    return add({ ...base, valid: valid === true, after: { stamps: state.stamps + 1 }, ...tk });
  }

  // redeem
  if (!state.ready) throw fail('NOT_READY', 'Todavía no alcanza la meta.');
  if (redeemWaits(state, config, now)) throw fail('SAME_VISIT', 'El premio se entrega en la próxima visita con compra, no el mismo día del último sello.');
  // El canje se hace en una compra y esa compra se gasta en él: no suma sello al ciclo siguiente.
  const event = { ...base, goal, valid: valid === true, after: { stamps: 0 }, consumedPurchase: true, ...tk };
  if (rule.gift) {
    if (rule.validPurchaseRequired && valid !== true) throw fail('INVALID_PURCHASE', 'La compra debe incluir repuestos de máquinas de café o rebanadoras.');
    const found = (config[program].refs ?? []).find((r) => r.ref.toLowerCase() === String(giftRef).trim().toLowerCase());
    if (!found) throw fail('BAD_REF', 'Elige una referencia de empacadura autorizada.');
    Object.assign(event, { valid: true, giftQty: config[program].giftQty, giftRef: found.ref, giftLabel: found.label });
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
