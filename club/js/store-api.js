// Almacenamiento REAL: servidor compartido en Supabase (Postgres + Auth).
// Mismo contrato que store-local.js (ver ese archivo), más lo que solo existe con servidor:
//   authMode = 'password'   el personal entra con correo y contraseña (cuentas reales)
//   recoveryMode = 'phone'  recuperar con el teléfono registrado + un código que envía el personal
//   issueRecovery(code, revokeOthers) / recoverCard(phone, token) / isAdmin()
//
// Dos sesiones independientes en el mismo navegador: la del cliente (anónima, creada al darse de alta)
// y la del personal (correo y contraseña). Así el personal puede probar la tarjeta de un cliente en su
// propio teléfono sin cerrar su sesión del panel. Todos los permisos se validan en el servidor
// (supabase/migrations): lo que haga esta interfaz es solo comodidad.

import { CONFIG } from './config.js';
import { makeBox } from './box.js';
import { validateConfig, validateSignup, summarize, ticketRules } from './core.js';

const local = makeBox('localStorage');
export const persistent = local.persistent;
const KEY_ME = 'lusitana-club:v2:mi-tarjeta';
const KEY_TAB = 'lusitana-club:v1:pestana';

const err = (code, msg, extra = {}) => Object.assign(new Error(msg ?? code), { code }, extra);

/* ---------- Clientes de Supabase (uno por rol) ---------- */

let lib; const clients = {};
function loadLibrary() {
  if (globalThis.supabase?.createClient) return Promise.resolve(globalThis.supabase);
  return (lib ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/supabase.js', import.meta.url).href;
    s.onload = () => (globalThis.supabase?.createClient ? resolve(globalThis.supabase) : reject(err('NETWORK', 'No cargó la librería.')));
    s.onerror = () => { lib = null; reject(err('NETWORK', 'No cargó la librería.')); };
    document.head.append(s);
  }));
}

async function client(role) {
  if (clients[role]) return clients[role];
  const { url, key } = CONFIG.supabase ?? {};
  if (!url || !key) throw err('NOT_CONFIGURED', 'Falta la dirección del servidor en config.js.');
  const { createClient } = await loadLibrary();
  return (clients[role] = createClient(url, key, {
    auth: { storageKey: `lusitana-club:auth:${role}`, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  }));
}

let view = 'cliente';
const role = () => (view === 'personal' ? 'personal' : 'cliente');

function toError(e) {
  const msg = String(e?.message ?? '');
  if (/^[A-Z][A-Z_]+$/.test(msg)) {
    let errors, info; // los avisos por campo (y quién registró antes un comprobante) llegan como JSON en `details`
    if (msg === 'INVALID') { try { errors = JSON.parse(e.details); } catch { /* sin detalle */ } }
    if (msg === 'DUPLICATE_TICKET' || msg === 'TICKET_OTHER_CARD') { try { info = JSON.parse(e.details); } catch { /* sin detalle */ } }
    return err(msg, e.hint || msg, { ...(errors ? { errors } : {}), ...(info ? { info } : {}) });
  }
  if (e?.code === '42501' || e?.status === 401) return err('NOT_STAFF', 'No tienes permiso para esto.');
  return err('NETWORK', msg || 'Sin conexión con el servidor.');
}

async function rpc(fn, args = {}) {
  let c;
  try { c = await client(role()); } catch (e) { throw e.code ? e : toError(e); }
  let res;
  try { res = await c.rpc(fn, args); } catch (e) { throw toError(e); }
  if (res.error) throw toError(res.error);
  return res.data;
}

/** El cliente necesita una sesión (anónima) para tener tarjeta; se crea al darse de alta o recuperar. */
async function ensureCustomerSession() {
  const c = await client('cliente');
  const { data } = await c.auth.getSession();
  if (data.session) return;
  const { error } = await c.auth.signInAnonymously();
  if (error) throw err(/rate|limit/i.test(error.message) ? 'RATE_LIMIT' : 'NETWORK', error.message);
}

/* ---------- Estado del personal ---------- */

let staffInfo = { staff: false, admin: false, name: '' };

async function loadStaffInfo() {
  try {
    const c = await client('personal');
    const { data } = await c.auth.getSession();
    staffInfo = data.session ? { name: '', ...(await rpc2(c, 'club_whoami')) } : { staff: false, admin: false, name: '' };
  } catch { staffInfo = { staff: false, admin: false, name: '' }; }
}
async function rpc2(c, fn) { const { data, error } = await c.rpc(fn); if (error) throw toError(error); return data; }

/* ---------- Memoria del teléfono del cliente ---------- */

function readMe() {
  try {
    const me = JSON.parse(local.get(KEY_ME) || 'null');
    if (me && (typeof me.seen !== 'object' || me.seen === null)) me.seen = {};
    return me;
  } catch { return null; }
}

export const store = {
  authMode: 'password',
  recoveryMode: 'phone',

  /** Se llama una vez al abrir la página: recupera las sesiones guardadas. */
  async ready() {
    try {
      await loadStaffInfo();
      const c = await client('cliente');
      const { data } = await c.auth.getSession();
      if (data.session && !readMe()) { // sesión viva pero sin la memoria local (se borró): se reconstruye
        const cards = await rpc2(c, 'club_my_cards');
        if (cards?.length) local.set(KEY_ME, JSON.stringify({ code: cards[0].code, seen: {} }));
      }
    } catch { /* sin conexión: cada pantalla muestra su propio aviso */ }
  },
  setView(v) { view = v; },

  async getConfig() { return rpc('club_get_config'); },

  async saveConfig(config) {
    const next = {
      habituales: { goal: Number(config.habituales.goal) },
      mecanicos: {
        goal: Number(config.mecanicos.goal),
        giftQty: Number(config.mecanicos.giftQty),
        refs: config.mecanicos.refs.map((r) => ({ ref: String(r.ref).trim(), label: String(r.label ?? '').trim() })),
      },
      tickets: ticketRules(config),
    };
    const errors = validateConfig(next);
    if (Object.keys(errors).length) throw err('INVALID', 'Ajustes no válidos', { errors });
    return rpc('club_save_config', { p_config: next });
  },

  async createCustomer(data) {
    const errors = validateSignup({ ...data, consent: data.consent !== false });
    if (Object.keys(errors).length) throw err('INVALID', 'Datos no válidos', { errors });
    await ensureCustomerSession();
    return rpc('club_signup', { p_name: data.name, p_business: data.business, p_phone: data.phone, p_consent: data.consent !== false });
  },

  async getCustomer(code) {
    if (role() === 'cliente') { // sin sesión (se borraron los datos del navegador) no hay tarjeta que ver
      const { data } = await (await client('cliente')).auth.getSession();
      if (!data.session) return null;
    }
    return rpc('club_get_card', { p_code: code });
  },
  async findCustomers(query) { return rpc('club_find_customers', { p_query: query ?? '' }); },

  async addEvent(code, { opId, program, type, note = '', valid = false, giftRef = '', active = null, ticket = '', series = '' }) {
    return rpc('club_add_event', {
      p_code: code, p_op: opId, p_program: program, p_type: type,
      p_note: note, p_valid: valid === true, p_gift_ref: giftRef, p_active: active,
      p_ticket: ticket, p_series: series,
    });
  },

  async recentEvents(limit = 8) { return rpc('club_recent_events', { p_limit: limit }); },

  /* --- Acceso del personal: cuentas reales validadas por el servidor --- */
  async staffLogin({ email, password } = {}) {
    const c = await client('personal');
    const { error } = await c.auth.signInWithPassword({ email: String(email ?? '').trim(), password: String(password ?? '') });
    if (error) {
      if (/invalid|credentials|not.?found/i.test(error.message)) return false;
      throw err('NETWORK', error.message);
    }
    await loadStaffInfo();
    if (!staffInfo.staff) { await c.auth.signOut(); return false; } // cuenta válida pero sin permiso de personal
    return true;
  },
  async staffLogout() {
    try { await (await client('personal')).auth.signOut(); } catch { /* ya cerrada */ }
    staffInfo = { staff: false, admin: false, name: '' };
  },
  isStaff() { return staffInfo.staff; },
  isAdmin() { return staffInfo.admin; },
  staffName() { return staffInfo.name; },

  /* --- Recuperar la tarjeta en otro teléfono --- */
  async issueRecovery(code, revokeOthers = false) {
    return rpc('club_issue_recovery', { p_code: code, p_revoke_others: revokeOthers === true });
  },
  async recoverCard(phone, token) {
    await ensureCustomerSession();
    const r = await rpc('club_recover', { p_phone: phone, p_token: token });
    if (!r?.ok) throw err('BAD_CODE', 'El código no es válido o ya venció.');
    local.set(KEY_ME, JSON.stringify({ code: r.customer.code, seen: {} }));
    return r.customer;
  },

  /* --- Memoria del teléfono del cliente --- */
  rememberCard(code) { local.set(KEY_ME, JSON.stringify({ code, seen: {} })); },
  myCard() { return readMe(); },
  markSeen(program, count) {
    const me = readMe();
    if (me) local.set(KEY_ME, JSON.stringify({ ...me, seen: { ...me.seen, [program]: count } }));
  },
  forgetCard() {
    const me = readMe();
    local.del(KEY_ME);
    if (me) rpc('club_unlink_device', { p_code: me.code }).catch(() => {}); // que este teléfono deje de ver la tarjeta
  },
  lastTab() { return local.get(KEY_TAB); },
  saveTab(program) { local.set(KEY_TAB, program); },

  persistent,
  summarize,
};
