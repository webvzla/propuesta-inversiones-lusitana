// Almacenamiento de DEMOSTRACIÓN: todo queda en el navegador de quien lo usa.
// El teléfono del cliente y el panel del personal solo comparten datos si se
// abren en el mismo navegador. Para el piloto real hay que sustituir este
// archivo por store-api.js (mismo contrato; ver docs/BACKEND.md).
//
// Contrato (todas las funciones devuelven promesas):
//   getConfig() / saveConfig(config)
//   createCustomer({name, business, phone}) → tarjeta | lanza PHONE_EXISTS
//   getCustomer(code) → tarjeta | null
//   findCustomers(query) → tarjetas
//   addEvent(code, {program, type, opId, note, valid, giftRef, active, ticket, series})
//        → { customer, duplicate } | lanza NOT_FOUND y los códigos de core.applyEvent
//        `opId` identifica la acción: repetirla no duplica nada (duplicate = true).
//   recentEvents(limit) → [{customer, event}]
//   staffLogin({pin | email, password}) / staffLogout() / isStaff() / isAdmin()
//   rememberCard(code) / myCard() / markSeen(program, n) / forgetCard()   ← memoria del teléfono del cliente
//   seedDemo() / resetDemo()                                              ← solo en demo

import {
  generateCode, makeCustomer, applyEvent, matchesQuery, validateConfig, validateSignup, normalizePhone,
  summarize, migrateDb, DEFAULT_CONFIG, ticketRules, ticketHolder,
} from './core.js';
import { CONFIG } from './config.js';
import { makeBox } from './box.js';

const KEY_DB = 'lusitana-club:v1:db'; // misma clave que la versión anterior: los datos viejos se migran
const KEY_ME = 'lusitana-club:v1:mi-tarjeta';
const KEY_SESSION = 'lusitana-club:v1:sesion';
const KEY_TAB = 'lusitana-club:v1:pestana';

const local = makeBox('localStorage');
const session = makeBox('sessionStorage');
export const persistent = local.persistent;

const clone = (x) => structuredClone(x);
const initial = () => ({ v: 2, config: clone(CONFIG.defaults ?? DEFAULT_CONFIG), customers: {} });

function readDb() {
  try {
    const raw = JSON.parse(local.get(KEY_DB) || 'null');
    if (raw && (raw.v === 1 || raw.v === 2)) {
      const db = migrateDb(raw, CONFIG.defaults ?? DEFAULT_CONFIG);
      if (db !== raw) writeDb(db); // guarda la versión migrada
      return db;
    }
  } catch { /* datos dañados: se empieza de cero */ }
  return initial();
}
const writeDb = (db) => local.set(KEY_DB, JSON.stringify(db));
const err = (code, msg) => Object.assign(new Error(msg), { code });

export const store = {
  async getConfig() { const c = clone(readDb().config); c.tickets = ticketRules(c); return c; },

  async saveConfig(config) {
    const next = {
      habituales: { goal: Number(config.habituales.goal), sameDayRedeem: config.habituales.sameDayRedeem !== false },
      mecanicos: {
        goal: Number(config.mecanicos.goal),
        giftQty: Number(config.mecanicos.giftQty),
        refs: config.mecanicos.refs.map((r) => ({ ref: String(r.ref).trim(), label: String(r.label ?? '').trim() })),
      },
      tickets: ticketRules(config),
    };
    const errors = validateConfig(next);
    if (Object.keys(errors).length) throw Object.assign(err('INVALID', 'Ajustes no válidos'), { errors });
    const db = readDb();
    db.config = next;
    writeDb(db);
    return clone(next);
  },

  async createCustomer(data) {
    const errors = validateSignup({ ...data, consent: true });
    if (Object.keys(errors).length) throw Object.assign(err('INVALID', 'Datos no válidos'), { errors });
    const db = readDb();
    const phone = normalizePhone(data.phone);
    if (Object.values(db.customers).some((c) => c.phone === phone)) {
      throw err('PHONE_EXISTS', 'Ya hay una tarjeta con este teléfono.');
    }
    let code;
    do { code = generateCode(); } while (db.customers[code]);
    const customer = makeCustomer(data, code, Date.now());
    db.customers[code] = customer;
    writeDb(db);
    return customer;
  },

  async deleteCustomer(code) { const db = readDb(); delete db.customers[code]; writeDb(db); },
  async getCustomer(code) { return readDb().customers[code] ?? null; },

  async findCustomers(query) {
    return Object.values(readDb().customers)
      .filter((c) => matchesQuery(c, query))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  },

  async addEvent(code, { opId, ...params }) {
    const db = readDb();
    const customer = db.customers[code];
    if (!customer) throw err('NOT_FOUND', 'No existe esa tarjeta.');
    const next = applyEvent(customer, db.config, {
      ...params, id: opId, staff: 'panel',
      otherCard: (series, ticket) => {
        for (const other of Object.values(db.customers)) {
          if (other.code === code) continue;
          const held = ticketHolder(other, series, ticket);
          if (held) return held;
        }
        return null;
      },
    });
    const duplicate = next === customer; // misma acción repetida, o activación que ya estaba así
    if (!duplicate) { db.customers[code] = next; writeDb(db); }
    return { customer: next, duplicate };
  },

  async recentEvents(limit = 8) {
    const all = [];
    for (const customer of Object.values(readDb().customers)) {
      for (const event of customer.events) all.push({ customer, event });
    }
    return all.sort((a, b) => b.event.ts - a.event.ts).slice(0, limit);
  },

  // --- Acceso del personal (demo: PIN comparado en el navegador, NO es seguridad real)
  authMode: 'pin',
  recoveryMode: 'code',
  setView() {},
  async staffLogin(cred) {
    const pin = typeof cred === 'object' ? cred?.pin : cred;
    if (String(pin) !== CONFIG.demoPin) return false;
    session.set(KEY_SESSION, '1');
    return true;
  },
  async staffLogout() { session.del(KEY_SESSION); },
  isStaff() { return session.get(KEY_SESSION) === '1'; },
  isAdmin() { return session.get(KEY_SESSION) === '1'; },
  staffName() { return 'Demo'; },
  mfaStep() { return null; }, // la demo no tiene segundo factor

  // --- Memoria del teléfono del cliente
  rememberCard(code) { local.set(KEY_ME, JSON.stringify({ code, seen: {} })); },
  myCard() {
    try {
      const me = JSON.parse(local.get(KEY_ME) || 'null');
      if (me && (typeof me.seen !== 'object' || me.seen === null)) me.seen = {}; // formato anterior
      return me;
    } catch { return null; }
  },
  markSeen(program, count) {
    const me = this.myCard();
    if (me) local.set(KEY_ME, JSON.stringify({ ...me, seen: { ...me.seen, [program]: count } }));
  },
  forgetCard() { local.del(KEY_ME); },
  lastTab() { return local.get(KEY_TAB); },
  saveTab(program) { local.set(KEY_TAB, program); },

  // --- Datos de prueba (solo demo)
  async seedDemo() {
    const db = readDb();
    const day = 86400000;
    const now = Date.now();
    // [nombre, negocio, teléfono, sellos habituales, mecánico activo, sellos mecánicos, nota]
    const people = [
      ['Carlos Rivas', 'Taller Rivas Espresso', '0414-555-0101', 4, true, 3, 'Portafiltro Faema E61'],
      ['Marisol Pérez', 'Café La Esquina', '0424-555-0102', 9, false, 0, 'Refresco y chucherías'],
      ['José Da Silva', 'Servicio Técnico Da Silva', '0412-555-0103', 10, true, 5, 'Bomba rotativa'],
      ['Ana Gómez', 'Panadería Santa Rosa', '0416-555-0104', 0, false, 0, ''],
    ];
    let seq = 0;
    for (const [name, business, phone, h, mechanic, m, note] of people) {
      if (Object.values(db.customers).some((c) => c.phone === normalizePhone(phone))) continue;
      let code;
      do { code = generateCode(); } while (db.customers[code]);
      let c = makeCustomer({ name, business, phone }, code, now - 30 * day);
      let t = now - 40 * day;
      const step = (args) => { t += day; c = applyEvent(c, db.config, { now: t, staff: 'demo', ticket: `D${++seq}`, ...args }); };
      if (mechanic) step({ program: 'mecanicos', type: 'access', active: true });
      for (let i = 0; i < h; i++) step({ program: 'habituales', type: 'purchase', note: i === h - 1 ? note : '' });
      for (let i = 0; i < m; i++) step({ program: 'mecanicos', type: 'purchase', valid: true, note: i === m - 1 ? note : '' });
      db.customers[code] = c;
    }
    writeDb(db);
    return Object.values(db.customers);
  },

  async resetDemo() { local.del(KEY_DB); local.del(KEY_ME); local.del(KEY_TAB); },

  persistent,
  summarize,
};
