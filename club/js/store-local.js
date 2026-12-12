// Almacenamiento de DEMOSTRACIÓN: todo queda en el navegador de quien lo usa.
// El teléfono del cliente y el panel del personal solo comparten datos si se
// abren en el mismo navegador. Para el piloto real hay que sustituir este
// archivo por store-api.js (mismo contrato; ver docs/BACKEND.md).
//
// Contrato (todas las funciones devuelven promesas):
//   getConfig() / saveConfig({goal, reward})
//   createCustomer({name, business, phone}) → tarjeta | lanza PHONE_EXISTS
//   getCustomer(code) → tarjeta | null
//   findCustomers(query) → tarjetas
//   addEvent(code, {type, note}) → tarjeta | lanza NOT_READY, NOTHING_TO_VOID, NOT_FOUND
//   recentEvents(limit) → [{customer, event}]
//   staffLogin(pin) / staffLogout() / isStaff()
//   rememberCard(code) / myCardCode() / forgetCard()   ← memoria del teléfono del cliente
//   seedDemo() / resetDemo()                           ← solo en demo

import {
  generateCode, makeCustomer, applyEvent, matchesQuery, validateConfig, validateSignup, normalizePhone, summarize,
} from './core.js';
import { CONFIG } from './config.js';

const KEY_DB = 'lusitana-club:v1:db';
const KEY_ME = 'lusitana-club:v1:mi-tarjeta';
const KEY_SESSION = 'lusitana-club:v1:sesion';

function makeBox(kind) {
  try {
    const s = window[kind];
    s.setItem('__probe', '1'); s.removeItem('__probe');
    return { persistent: true, get: (k) => s.getItem(k), set: (k, v) => s.setItem(k, v), del: (k) => s.removeItem(k) };
  } catch {
    const m = new Map(); // sin almacenamiento disponible: solo dura mientras la página siga abierta
    return { persistent: false, get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), del: (k) => m.delete(k) };
  }
}

const local = makeBox('localStorage');
const session = makeBox('sessionStorage');

export const persistent = local.persistent;

function readDb() {
  try {
    const db = JSON.parse(local.get(KEY_DB) || 'null');
    if (db && db.v === 1) return db;
  } catch { /* datos dañados: se empieza de cero */ }
  return { v: 1, config: { ...CONFIG.defaults }, customers: {} };
}
const writeDb = (db) => local.set(KEY_DB, JSON.stringify(db));
const err = (code, msg) => Object.assign(new Error(msg), { code });

export const store = {
  async getConfig() {
    const { config } = readDb();
    return { goal: config.goal, reward: config.reward };
  },

  async saveConfig(patch) {
    const db = readDb();
    const next = { goal: Number(patch.goal), reward: String(patch.reward ?? '').trim() };
    const errors = validateConfig(next);
    if (Object.keys(errors).length) throw Object.assign(err('INVALID', 'Ajustes no válidos'), { errors });
    db.config = next;
    writeDb(db);
    return next;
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

  async getCustomer(code) {
    return readDb().customers[code] ?? null;
  },

  async findCustomers(query) {
    return Object.values(readDb().customers)
      .filter((c) => matchesQuery(c, query))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  },

  async addEvent(code, { type, note }) {
    const db = readDb();
    const customer = db.customers[code];
    if (!customer) throw err('NOT_FOUND', 'No existe esa tarjeta.');
    db.customers[code] = applyEvent(customer, db.config, { type, note, staff: 'panel' });
    writeDb(db);
    return db.customers[code];
  },

  async recentEvents(limit = 8) {
    const all = [];
    for (const customer of Object.values(readDb().customers)) {
      for (const event of customer.events) all.push({ customer, event });
    }
    return all.sort((a, b) => b.event.ts - a.event.ts).slice(0, limit);
  },

  // --- Acceso del personal (demo: PIN comparado en el navegador, NO es seguridad real)
  async staffLogin(pin) {
    if (String(pin) !== CONFIG.demoPin) return false;
    session.set(KEY_SESSION, '1');
    return true;
  },
  async staffLogout() { session.del(KEY_SESSION); },
  isStaff() { return session.get(KEY_SESSION) === '1'; },

  // --- Memoria del teléfono del cliente
  rememberCard(code) { local.set(KEY_ME, JSON.stringify({ code, seen: 0 })); },
  myCard() { try { return JSON.parse(local.get(KEY_ME) || 'null'); } catch { return null; } },
  markSeen(count) {
    const me = this.myCard();
    if (me) local.set(KEY_ME, JSON.stringify({ ...me, seen: count }));
  },
  forgetCard() { local.del(KEY_ME); },

  // --- Datos de prueba (solo demo)
  async seedDemo() {
    const db = readDb();
    const day = 86400000;
    const now = Date.now();
    const people = [
      ['Carlos Rivas', 'Taller Rivas Espresso', '0414-555-0101', 3, 'Portafiltro Faema E61'],
      ['Marisol Pérez', 'Café La Esquina', '0424-555-0102', 7, 'Junta de grupo Rancilio'],
      ['José Da Silva', 'Servicio Técnico Da Silva', '0412-555-0103', 8, 'Bomba rotativa'],
      ['Ana Gómez', 'Panadería Santa Rosa', '0416-555-0104', 0, ''],
    ];
    for (const [name, business, phone, n, note] of people) {
      if (Object.values(db.customers).some((c) => c.phone === normalizePhone(phone))) continue;
      let code;
      do { code = generateCode(); } while (db.customers[code]);
      let c = makeCustomer({ name, business, phone }, code, now - 30 * day);
      for (let i = 0; i < n; i++) {
        c = applyEvent(c, db.config, { type: 'purchase', now: now - (n - i) * 3 * day, note: i === n - 1 ? note : '', staff: 'demo' });
      }
      db.customers[code] = c;
    }
    writeDb(db);
    return Object.values(db.customers);
  },

  async resetDemo() {
    local.del(KEY_DB); local.del(KEY_ME);
  },

  persistent,
  summarize,
};
