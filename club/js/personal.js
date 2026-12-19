// Panel del personal: buscar tarjeta, activar mecánicos, sumar sellos, entregar premios y ajustar el programa.
// Demostración: el acceso es un PIN comparado en el navegador (no protege nada de verdad).
// Con servidor real (config.storage = 'api') se entra con la cuenta del personal y el servidor valida cada acción.

import { CONFIG } from './config.js';
import { store } from './store.js';
import { PROGRAMS, summarize, historyOf, extractCode, validateConfig, parseRefs, formatRefs, LIMITS, redeemWaits } from './core.js';
import {
  esc, fmtDate, slotsHtml, statusText, eventLabel, toast, confirmDialog, newOpId, waPhone, mechanicGiftText,
} from './ui.js';
import { startCamera, decodeFile, cameraErrorMessage } from './scanner.js';
import { qrSvg } from './qr.js';

const state = { tab: 'registrar', code: null, camera: null, query: '' };

export async function renderPersonal(root) {
  stopCamera();
  if (!store.isStaff()) {
    const step = store.mfaStep?.(); // sesión abierta pero falta el segundo factor (p. ej. al recargar la página)
    return step ? renderMfa(root, step) : renderLogin(root);
  }
  return renderPanel(root);
}

function stopCamera() {
  state.camera?.stop();
  state.camera = null;
}

/* ---------- Acceso ---------- */

function renderLogin(root, error = '') {
  const byPin = store.authMode === 'pin';
  root.innerHTML = `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>Panel del personal</b><span>${esc(CONFIG.programName)}</span></div></header>
  <section class="intro"><h1>Entrar al panel</h1><p>Solo para el personal de ${esc(CONFIG.businessName)}.</p></section>
  <form id="login" class="card-form" novalidate>
    ${byPin ? `<div class="field${error ? ' bad' : ''}">
      <label for="f-pin">PIN</label>
      <input id="f-pin" name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" aria-describedby="e-pin">
      <p class="err" id="e-pin">${esc(error)}</p></div>`
    : `<div class="field${error ? ' bad' : ''}">
      <label for="f-email">Correo</label>
      <input id="f-email" name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" aria-describedby="e-login">
    </div>
    <div class="field${error ? ' bad' : ''}">
      <label for="f-pass">Contraseña</label>
      <input id="f-pass" name="password" type="password" autocomplete="current-password" aria-describedby="e-login">
      <p class="err" id="e-login" role="alert">${esc(error)}</p></div>`}
    <button class="btn block" type="submit">Entrar</button>
  </form>
  ${CONFIG.demo ? `<p class="notice">Demostración: el PIN es <b>${esc(CONFIG.demoPin)}</b>. En el piloto real el acceso se valida en el servidor.</p>` : ''}`;
  root.querySelector(byPin ? '#f-pin' : '#f-email').focus();
  const form = root.querySelector('#login');
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true; form.querySelector('button[type=submit]').disabled = true;
    try {
      const ok = await store.staffLogin(byPin ? { pin: form.elements.pin.value } : { email: form.elements.email.value, password: form.elements.password.value });
      if (ok === 'mfa' || ok === 'enroll') renderMfa(root, ok === 'mfa' ? 'verify' : 'enroll');
      else if (ok) renderPanel(root);
      else renderLogin(root, byPin ? 'PIN incorrecto.' : 'Correo o contraseña incorrectos, o esta cuenta no tiene acceso al panel.');
    } catch (e) {
      renderLogin(root, e.code === 'CAPTCHA' ? 'No se pudo completar la verificación de seguridad. Inténtalo otra vez.' : 'Sin conexión con el servidor. Inténtalo otra vez.');
    }
  });
}

/* ---------- Segundo factor (MFA) ---------- */

const codeField = (id, err = '') => `<div class="field${err ? ' bad' : ''}">
  <label for="${id}">Código de 6 cifras</label>
  <input id="${id}" name="code" class="mono" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="7" aria-describedby="${id}-e">
  <p class="err" id="${id}-e" role="alert">${esc(err)}</p></div>`;

/** mode 'verify': pedir el código de la aplicación. mode 'enroll': inscribir el factor (QR + primer código). */
async function renderMfa(root, mode, error = '', started = null) {
  stopCamera();
  const head = `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>Panel del personal</b><span>${esc(CONFIG.programName)}</span></div>
    <button type="button" class="link out" id="logout">Salir</button></header>`;
  const leave = async () => { await store.staffLogout(); renderLogin(root); };
  if (mode === 'verify') {
    root.innerHTML = `${head}<section class="intro"><h1>Verifica que eres tú</h1>
      <p>Abre tu aplicación de autenticación (Google Authenticator, Microsoft Authenticator, 1Password…) y escribe el código de 6 cifras de «${esc(CONFIG.programName)}».</p></section>
      <form id="mfa" class="card-form" novalidate>${codeField('f-mfa', error)}<button class="btn block" type="submit">Continuar</button></form>`;
    root.querySelector('#logout').addEventListener('click', leave);
    const form = root.querySelector('#mfa'); form.elements.code.focus();
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (busy) return; busy = true; form.querySelector('button[type=submit]').disabled = true;
      try {
        if (await store.mfaVerify(form.elements.code.value)) renderPanel(root);
        else renderMfa(root, 'verify', 'Ese código no es correcto o ya venció. Espera al siguiente e inténtalo otra vez.');
      } catch { renderMfa(root, 'verify', 'Sin conexión con el servidor. Inténtalo otra vez.'); }
    });
    return;
  }
  // inscribir
  let info = started;
  try { info ??= await store.mfaEnrollStart(); } catch { info = null; }
  if (!info) { root.innerHTML = `${head}<section class="intro"><h1>No se pudo preparar el segundo factor</h1><p>Revisa tu conexión e inténtalo otra vez. Si sigue igual, el administrador debe activar la verificación en dos pasos (MFA) en Supabase.</p></section>`; root.querySelector('#logout').addEventListener('click', leave); return; }
  root.innerHTML = `${head}<section class="intro"><h1>Activa la verificación en dos pasos</h1>
    <p>Protege el panel aunque alguien robe tu contraseña. Se hace una sola vez.</p></section>
    <ol class="steps">
      <li>Instala una aplicación de autenticación en tu teléfono (Google Authenticator, Microsoft Authenticator, 1Password, Authy…).</li>
      <li>Añade una cuenta nueva y escanea este código:<div class="mfa-qrbox" id="mfa-qr">${qrSvg(info.uri, { alt: 'Código QR para tu aplicación de autenticación' })}</div>
        <details><summary>No puedo escanearlo</summary><p>Escribe esta clave en la aplicación:</p><p class="mono secret" id="mfa-secret">${esc(info.secret)}</p></details></li>
      <li>Escribe el código de 6 cifras que muestra la aplicación.</li>
    </ol>
    <form id="mfa" class="card-form" novalidate>${codeField('f-mfa', error)}<button class="btn block" type="submit">Activar</button></form>
    <p class="notice">Guarda la clave en un lugar seguro: si pierdes el teléfono, el administrador de Supabase tendrá que quitar tu factor para que vuelvas a entrar.</p>`;
  root.querySelector('#logout').addEventListener('click', leave);
  const form = root.querySelector('#mfa'); form.elements.code.focus();
  let busy = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (busy) return; busy = true; form.querySelector('button[type=submit]').disabled = true;
    try {
      if (await store.mfaEnrollFinish(info.factorId, form.elements.code.value)) { toast('Verificación en dos pasos activada.', 'ok'); renderPanel(root); }
      else renderMfa(root, 'enroll', 'Ese código no es correcto o ya venció. Escribe el que muestra ahora la aplicación.', info);
    } catch { renderMfa(root, 'enroll', 'Sin conexión con el servidor. Inténtalo otra vez.', info); }
  });
}

/* ---------- Panel ---------- */

const tabs = () => [['registrar', 'Registrar'], ['clientes', 'Clientes'], ['ajustes', 'Ajustes'], ...(store.mfaStatus ? [['seguridad', 'Seguridad']] : [])];

async function renderPanel(root) {
  stopCamera();
  root.innerHTML = `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>Panel del personal</b><span>${esc(CONFIG.programName)}</span></div>
    <button type="button" class="link out" id="logout">Salir</button></header>
  <div class="tabs staff" style="--n:${tabs().length}" role="tablist" aria-label="Secciones del panel">
    ${tabs().map(([id, label]) => `<button role="tab" type="button" data-tab="${id}" aria-selected="${state.tab === id}">${label}</button>`).join('')}
  </div>
  <div id="tabbody"></div>`;
  root.querySelector('#logout').addEventListener('click', async () => {
    await store.staffLogout(); state.code = null; renderLogin(root);
  });
  root.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    state.tab = b.dataset.tab; renderPanel(root);
  });
  const body = root.querySelector('#tabbody');
  if (state.tab === 'registrar') await tabRegistrar(root, body);
  else if (state.tab === 'clientes') await tabClientes(root, body);
  else if (state.tab === 'seguridad' && store.mfaStatus) await tabSeguridad(root, body);
  else await tabAjustes(root, body);
}

/* ---------- Seguridad ---------- */

async function tabSeguridad(root, body) {
  let status = null;
  try { status = await store.mfaStatus(); } catch { /* sin conexión */ }
  body.innerHTML = `<section class="card-form"><h2>Verificación en dos pasos</h2>
    ${status === null ? '<p class="err" style="display:block">No se pudo consultar el estado. Revisa la conexión.</p>'
    : status.enrolled ? '<p><b>Activada.</b> Para entrar al panel se pide, además de la contraseña, el código de tu aplicación de autenticación.</p><p class="notice">Si cambias de teléfono o lo pierdes, pide al administrador que quite tu factor en Supabase (Authentication → Users) y vuelve a inscribirlo aquí.</p>'
    : '<p><b>Todavía no está activada.</b> Actívala para que una contraseña robada no baste para sumar sellos ni canjear premios.</p><button class="btn block" type="button" id="mfa-start">Activar verificación en dos pasos</button>'}
  </section>`;
  body.querySelector('#mfa-start')?.addEventListener('click', () => renderMfa(root, 'enroll'));
}

/* ---------- Registrar ---------- */

async function tabRegistrar(root, body) {
  body.innerHTML = `
  <form id="lookup" class="card-form" novalidate>
    <div class="field"><label for="f-code">Código de la tarjeta, o nombre o teléfono</label>
      <div class="row"><input id="f-code" class="mono" name="code" placeholder="LUS-XXXX-XXXX" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-describedby="e-code">
      <button class="btn" type="submit">Buscar</button></div>
      <p class="err" id="e-code"></p></div>
    <div class="row wrap">
      <button type="button" class="btn ghost grow" id="scan">Escanear con la cámara</button>
      <label class="btn ghost grow filebtn">Foto del QR<input type="file" accept="image/*" id="photo" hidden></label>
    </div>
    <div class="cam" id="cam" hidden><video id="video" playsinline muted></video>
      <button type="button" class="btn ghost" id="stop">Cerrar cámara</button></div>
  </form>
  <div id="result" aria-live="polite"></div>
  <section class="history"><h2>Últimos movimientos</h2><div id="recent"></div></section>`;

  const input = body.querySelector('#f-code');
  const err = body.querySelector('#e-code');
  const result = body.querySelector('#result');
  const showError = (m) => { err.textContent = m; input.closest('.field').classList.toggle('bad', !!m); };

  async function open(code) {
    state.code = code;
    showError('');
    await renderResult(root, result, code, () => loadRecent(body));
  }

  async function lookup(text) {
    showError('');
    const code = extractCode(text);
    if (code) {
      const c = await store.getCustomer(code);
      if (!c) { result.innerHTML = ''; return showError('Esa tarjeta no existe. Revisa el código.'); }
      input.value = code;
      return open(code);
    }
    if (text.trim().length < 2) return showError('Escribe el código de la tarjeta, o parte del nombre o teléfono.');
    const found = await store.findCustomers(text);
    if (!found.length) { result.innerHTML = ''; return showError('No hay tarjetas con ese dato.'); }
    if (found.length === 1) { input.value = found[0].code; return open(found[0].code); }
    const cfg = await store.getConfig();
    result.innerHTML = `<section class="picklist"><h2>${found.length} tarjetas coinciden</h2>${found.slice(0, 8).map((c) => customerRow(c, cfg)).join('')}</section>`;
    result.querySelectorAll('[data-code]').forEach((b) => b.addEventListener('click', () => { input.value = b.dataset.code; open(b.dataset.code); }));
  }

  body.querySelector('#lookup').addEventListener('submit', (e) => { e.preventDefault(); lookup(input.value); });

  const cam = body.querySelector('#cam');
  body.querySelector('#scan').addEventListener('click', async () => {
    stopCamera(); showError('');
    cam.hidden = false;
    try {
      state.camera = await startCamera(body.querySelector('#video'), (text) => {
        if (!extractCode(text)) return showError('Ese QR no es de una tarjeta del Club.');
        stopCamera(); cam.hidden = true; lookup(text);
      });
    } catch (e) {
      cam.hidden = true;
      showError(cameraErrorMessage(e));
    }
  });
  body.querySelector('#stop').addEventListener('click', () => { stopCamera(); cam.hidden = true; });

  body.querySelector('#photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await decodeFile(file);
      if (!text) return showError('No se encontró un QR en la foto. Acércate más o escribe el código.');
      if (!extractCode(text)) return showError('Ese QR no es de una tarjeta del Club.');
      lookup(text);
    } catch { showError('No se pudo leer la foto. Escribe el código.'); }
  });

  await loadRecent(body);
  if (state.code && await store.getCustomer(state.code)) { input.value = state.code; await open(state.code); }
  else state.code = null;
}

function progressTag(s, label) {
  return `<span class="${s.ready ? 'ready' : ''}">${label} ${s.ready ? 'premio listo' : `${s.filled}/${s.goal}`}</span>`;
}

function customerRow(c, cfg) {
  const h = summarize(c, 'habituales', cfg);
  const m = summarize(c, 'mecanicos', cfg);
  return `<button type="button" class="crow" data-code="${esc(c.code)}">
    <span><b>${esc(c.name)}</b><small>${esc(c.business)}</small></span>
    <span class="mini">${progressTag(h, 'Habituales')}${m.access ? progressTag(m, 'Mecánicos') : ''}<small class="mono">${esc(c.code)}</small></span></button>`;
}

async function loadRecent(body) {
  const box = body.querySelector('#recent');
  if (!box) return;
  const items = await store.recentEvents(8);
  const verb = (e) => (e.type === 'access' ? (e.active ? 'Mecánico activado' : 'Mecánico desactivado') : e.type === 'void' ? 'Anulación' : eventLabel(e));
  box.innerHTML = items.length
    ? `<ul>${items.map(({ customer, event }) => `<li class="${event.type}"><span>${esc(PROGRAMS[event.program].short)} · ${esc(verb(event))} · ${esc(customer.name)}</span><time>${esc(fmtDate(event.ts))}</time></li>`).join('')}</ul>`
    : '<p class="empty">Todavía no hay movimientos.</p>';
}

/* ---------- Ficha del cliente y acciones ---------- */

// Una acción a la vez, y una pausa corta después: una doble pulsación no registra dos veces.
// Cada acción lleva su propio identificador (opId). Si falla por un error de conexión, el
// reintento reutiliza el mismo identificador y el almacenamiento ignora el repetido.
let locked = false;
const intents = new Map();
const COOLDOWN_MS = 800;
const BUSINESS_ERRORS = {
  NOT_READY: 'Todavía no alcanza la meta.',
  SAME_VISIT: 'El café se entrega en la próxima visita con compra, no el mismo día del último sello.',
  REWARD_READY: 'La tarjeta está completa: primero entrega el premio.',
  INVALID_PURCHASE: 'Marca que la compra incluye repuestos de máquinas de café o rebanadoras.',
  NO_ACCESS: 'Este cliente no tiene activado el Club Mecánicos.',
  BAD_REF: 'Elige una referencia de empacadura autorizada.',
  NOTHING_TO_VOID: 'No hay nada que anular.',
  NOT_FOUND: 'Esa tarjeta ya no existe.',
  NOT_STAFF: 'Tu sesión terminó o esta cuenta ya no tiene acceso. Vuelve a entrar.',
  NOT_ADMIN: 'Solo el administrador puede hacer este cambio.',
  TICKET_REQUIRED: 'Escribe el número del comprobante de esta compra.',
  BAD_TICKET: 'El comprobante solo puede llevar letras, números, punto, guion y barra (máx. 30).',
  SERIES_REQUIRED: 'Indica la serie o caja del comprobante.',
  BAD_SERIES: 'La serie o caja solo puede llevar letras, números, punto, guion y barra (máx. 12).',
};
const duplicateTicketMessage = (e) => {
  const i = e.info;
  const when = i?.ts ? ` (${fmtDate(i.ts)}${i.by ? `, ${i.by}` : ''})` : '';
  return `Ese comprobante ya se registró en esta tarjeta${when}. No se suma otro sello ni otro premio.`;
};
const otherCardMessage = (e) => {
  const i = e.info;
  const who = i?.name ? ` de ${i.name}` : '';
  const when = i?.ts ? ` (${fmtDate(i.ts)}${i.by ? `, ${i.by}` : ''})` : '';
  return `Ese comprobante ya se registró en la tarjeta${who}${when}. Un comprobante solo vale para un cliente: no se registró nada.`;
};
const ticketLabel = (e) => (e.ticket ? ` · comprobante ${e.series ? `${e.series}-` : ''}${e.ticket}` : '');

function ticketField(cfg) {
  const t = cfg.tickets;
  const need = (m) => (m === 'required' ? 'obligatorio' : m === 'optional' ? 'opcional' : 'no se pide');
  return `<div class="field"><label for="f-ticket">Comprobante de la compra (ticket, factura o nota)</label>
      <div class="row">${t.series ? '<input id="f-series" class="mono" maxlength="12" placeholder="Serie o caja" autocomplete="off" autocapitalize="characters" aria-label="Serie o caja">' : ''}
      <input id="f-ticket" class="mono" maxlength="30" placeholder="Número" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>
      <small>Mecánicos: ${need(t.mecanicos)} · Habituales: ${need(t.habituales)}; para entregar el café siempre es obligatorio y distinto a los anteriores.</small></div>`;
}

async function renderResult(root, box, code, onChange) {
  const customer = await store.getCustomer(code);
  if (!customer) { box.innerHTML = ''; return; }
  const cfg = await store.getConfig();
  const sH = summarize(customer, 'habituales', cfg);
  const sM = summarize(customer, 'mecanicos', cfg);
  const refs = cfg.mecanicos.refs;

  const section = (s, inner) => {
    const meta = PROGRAMS[s.program];
    const last = historyOf(customer, s.program, 2);
    return `<section class="prog ${s.program}${s.ready ? ' ready' : ''}" data-program="${s.program}" aria-label="${esc(meta.name)}">
      <h3>${esc(meta.name)}</h3>
      ${slotsHtml(s, { small: true, config: cfg })}
      <p class="status${s.ready ? ' ready' : ''}">${esc(statusText(s, cfg))}</p>
      ${inner}
      ${last.length ? `<ul class="mini-history">${last.map((e) => `<li class="${e.type}"><span>${esc(eventLabel(e))}${esc(ticketLabel(e))}${e.note ? ` · ${esc(e.note)}` : ''}</span><time>${esc(fmtDate(e.ts))}</time></li>`).join('')}</ul>` : ''}
      ${s.lastEvent ? '<button type="button" class="link small" data-act="void">Anular el último movimiento</button>' : ''}
    </section>`;
  };

  const waits = redeemWaits(sH, cfg);
  const habitualesBlock = section(sH, sH.ready
    ? (waits
      ? `<p class="pending" data-wait="1">Café desbloqueado. Se entrega desde la próxima visita con compra, no el mismo día del último sello.</p>
         <button type="button" class="btn gold block" data-act="redeem" disabled>Entregar el café (próxima visita)</button>`
      : `<p class="pending">Esta compra se usa para el café: no suma sello y la tarjeta vuelve a cero. Pide un comprobante distinto al de los sellos.</p>
         <button type="button" class="btn gold block" data-act="redeem">Entregar el café</button>`)
    : '<button type="button" class="btn block" data-act="purchase">Sumar sello</button>');

  const validRow = '<label class="check-row"><input type="checkbox" id="valid-mec"> <span>Esta compra incluye repuestos de máquinas de café o rebanadoras</span></label>';
  const mecanicosBlock = sM.access
    ? section(sM, (sM.ready
      ? `${validRow}
         <fieldset class="gift-pick" id="gift-ref"><legend>Empacaduras que se entregan (${cfg.mecanicos.giftQty})</legend>
           ${refs.length
    ? refs.map((r, i) => `<label class="pick"><input type="radio" name="gift-ref" value="${esc(r.ref)}"${i === 0 ? ' checked' : ''}><span><b>${esc(r.ref)}</b>${r.label ? `<small>${esc(r.label)}</small>` : ''}</span></label>`).join('')
    : '<small class="warn">Agrega las referencias autorizadas en Ajustes para poder entregar el regalo.</small>'}
         </fieldset>
         <p class="pending">Compra del regalo: no suma sello y la tarjeta vuelve a cero.</p>
         <button type="button" class="btn gold block" data-act="redeem" disabled>Entregar ${cfg.mecanicos.giftQty} empacaduras</button>`
      : `${validRow}<button type="button" class="btn block" data-act="purchase" disabled>Sumar sello</button>`)
      + '<button type="button" class="link small" data-act="deactivate">Desactivar Club Mecánicos para este cliente</button>')
    : `<section class="prog mecanicos off" data-program="mecanicos"><h3>${esc(PROGRAMS.mecanicos.name)}</h3>
         <p class="status">Este cliente no tiene la tarjeta de mecánico.</p>
         <button type="button" class="btn ghost block" data-act="activate">Activar tarjeta Club Mecánicos</button></section>`;

  const wa = `https://wa.me/${waPhone(customer.phone)}?text=${encodeURIComponent(`Hola ${customer.name}, tu código del ${CONFIG.programName} es ${customer.code}. Guárdalo: lo necesitas para recuperar tu tarjeta si cambias de teléfono.`)}`;

  box.innerHTML = `<article class="client${sH.ready || sM.ready ? ' ready' : ''}">
    <header><div><h2>${esc(customer.name)}</h2><p>${esc(customer.business)} · ${esc(customer.phone)}</p></div><code>${esc(customer.code)}</code></header>
    ${store.recoveryMode === 'phone'
      ? `<div class="recovery"><button type="button" class="link small" id="rec-open">Recuperar la tarjeta en otro teléfono…</button><div id="rec-box" hidden></div></div>`
      : `<a class="link small" href="${wa}" target="_blank" rel="noopener">Reenviar el código por WhatsApp al número registrado</a>`}
    ${ticketField(cfg)}
    <div class="field"><label for="f-note">Nota de la compra (opcional)</label>
      <input id="f-note" maxlength="${LIMITS.noteMax}" placeholder="Pieza o comentario"></div>
    ${habitualesBlock}
    ${mecanicosBlock}
    ${store.deleteCustomer && store.isAdmin() ? '<button type="button" class="link small erase" data-act="erase">Borrar esta tarjeta y todos sus datos (a petición del cliente)</button>' : ''}
  </article>`;

  box.querySelector('#rec-open')?.addEventListener('click', () => recoveryPanel(box.querySelector('#rec-box'), customer));

  const note = () => box.querySelector('#f-note').value;
  const validBox = box.querySelector('#valid-mec');
  const ticketVal = () => box.querySelector('#f-ticket')?.value.trim() ?? '';
  const seriesVal = () => box.querySelector('#f-series')?.value.trim() ?? '';

  // Una acción: bloquea, usa el identificador de la intención y muestra el resultado.
  async function run(key, params, message) {
    if (locked) return;
    locked = true;
    document.body.classList.add('cooling');
    const opId = intents.get(key) ?? newOpId();
    intents.set(key, opId);
    const typed = { ticket: ticketVal(), series: seriesVal(), note: note(), valid: validBox?.checked === true };
    let failed = false;
    try {
      const { customer: updated, duplicate } = await store.addEvent(code, { ...params, opId });
      intents.delete(key);
      toast(duplicate ? 'Eso ya estaba registrado: no se repitió.' : message(updated), 'ok');
    } catch (e) {
      failed = true;
      if (e.code === 'DUPLICATE_TICKET') { intents.delete(key); toast(duplicateTicketMessage(e), 'bad'); }
      else if (e.code === 'TICKET_OTHER_CARD') { intents.delete(key); toast(otherCardMessage(e), 'bad'); }
      else if (BUSINESS_ERRORS[e.code]) { intents.delete(key); toast(BUSINESS_ERRORS[e.code], 'bad'); }
      else toast('No se pudo guardar. Vuelve a pulsar: no se duplicará.', 'bad');
      if (e.code === 'NOT_STAFF') {
        await store.staffLogout();
        setTimeout(() => { locked = false; document.body.classList.remove('cooling'); }, COOLDOWN_MS);
        return renderLogin(root, BUSINESS_ERRORS.NOT_STAFF);
      }
    }
    await renderResult(root, box, code, onChange);
    if (failed) { // lo escrito no se pierde si el servidor rechazó la acción: se corrige y se vuelve a pulsar
      const put = (sel, v) => { const el = box.querySelector(sel); if (el) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
      put('#f-ticket', typed.ticket); put('#f-series', typed.series); put('#f-note', typed.note);
      const vb = box.querySelector('#valid-mec'); if (vb) { vb.checked = typed.valid; vb.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    onChange();
    setTimeout(() => { locked = false; document.body.classList.remove('cooling'); }, COOLDOWN_MS);
  }

  const programOf = (el) => el.closest('[data-program]').dataset.program;

  // Un botón se habilita solo si tiene lo que el servidor va a exigir: comprobante, compra válida y referencia.
  const syncGates = () => {
    box.querySelectorAll('.prog [data-act=purchase], .prog [data-act=redeem]').forEach((b) => {
      const program = programOf(b);
      const mode = program === 'habituales' && b.dataset.act === 'redeem' ? 'required' : cfg.tickets[program]; // el café siempre pide comprobante
      const usesTicket = mode !== 'off';
      let ok = true;
      if (usesTicket && mode === 'required' && !ticketVal()) ok = false;
      if (usesTicket && ticketVal() && cfg.tickets.series && !seriesVal()) ok = false;
      if (program === 'mecanicos') ok = ok && validBox?.checked === true && (b.dataset.act !== 'redeem' || refs.length > 0);
      if (program === 'habituales' && b.dataset.act === 'redeem' && redeemWaits(sH, cfg)) ok = false;
      b.disabled = !ok;
    });
  };
  box.querySelector('.client').addEventListener('input', syncGates);
  validBox?.addEventListener('change', syncGates);
  syncGates();
  const confirmRepeat = async (s) => {
    const ago = s.lastPurchaseAt ? (Date.now() - s.lastPurchaseAt) / 1000 : Infinity;
    if (ago >= CONFIG.duplicateWindowSec) return true;
    return confirmDialog({
      title: '¿Compra repetida?',
      text: `A ${customer.name} se le registró algo en este club hace ${ago < 60 ? 'menos de un minuto' : `${Math.round(ago / 60)} min`}. ¿Registrar otro movimiento?`,
      ok: 'Registrar otro',
    });
  };

  box.querySelector('.client').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled || locked || document.querySelector('.dialog-back')) return; // un segundo toque no abre otro aviso encima
    if (btn.dataset.act === 'erase') {   // derecho de borrado: solo administrador; el servidor lo vuelve a comprobar
      const ok = await confirmDialog({ title: `Borrar la tarjeta de ${customer.name}`, text: 'Se borran su ficha, sus sellos y todos sus movimientos. No se puede deshacer. Hazlo solo si el cliente lo pidió.', ok: 'Borrar tarjeta', danger: true });
      if (!ok) return;
      try { await store.deleteCustomer(code); box.innerHTML = ''; toast('Tarjeta borrada', 'ok'); onChange?.(); }
      catch { toast('No se pudo borrar. Revisa la conexión o tus permisos.', 'bad'); }
      return;
    }
    const program = programOf(btn);
    const s = program === 'mecanicos' ? sM : sH;
    const act = btn.dataset.act;
    const name = customer.name;
    const key = `${code}:${program}:${act}`;

    if (act === 'purchase') {
      if (!(await confirmRepeat(s))) return;
      const valid = program === 'mecanicos' && validBox?.checked === true;
      run(key, { program, type: 'purchase', note: note(), valid, ticket: ticketVal(), series: seriesVal() }, (u) => {
        const a = summarize(u, program, cfg);
        if (a.ready) return program === 'mecanicos' ? `${a.goal} de ${a.goal} · ${name} recibirá las empacaduras en su próxima compra` : `Sello ${a.goal} de ${a.goal} · café desbloqueado para ${name}: se entrega en su próxima visita con compra`;
        return `Sello registrado · ${PROGRAMS[program].short} · ${name} · ${a.filled} de ${a.goal}`;
      });
    } else if (act === 'redeem' && program === 'habituales') {
      const ok = await confirmDialog({ title: `Entregar el café a ${name}`, text: 'Confirma que ya se lo entregaste. Esta visita se usa para el café y no suma sello. La tarjeta vuelve a cero.', ok: 'Café entregado' });
      if (ok) run(key, { program, type: 'redeem', note: note(), ticket: ticketVal(), series: seriesVal() }, () => `Café entregado · la tarjeta de ${name} vuelve a cero`);
    } else if (act === 'redeem') {
      if (!(await confirmRepeat(s))) return;
      const giftRef = box.querySelector('input[name=gift-ref]:checked')?.value ?? '';
      const ok = await confirmDialog({
        title: `Entregar las empacaduras a ${name}`,
        text: `${cfg.mecanicos.giftQty} × ${giftRef}. Esta compra se usa para el premio y no suma sello. La tarjeta vuelve a cero.`,
        ok: 'Entregado',
      });
      if (ok) run(key, { program, type: 'redeem', valid: true, giftRef, note: note(), ticket: ticketVal(), series: seriesVal() }, () => `Entrega registrada: ${cfg.mecanicos.giftQty} × ${giftRef} · la tarjeta de ${name} vuelve a cero`);
    } else if (act === 'activate') {
      const ok = await confirmDialog({ title: `Activar el Club Mecánicos a ${name}`, text: 'Solo para mecánicos autorizados por Lusitana. Su tarjeta aparecerá en su teléfono.', ok: 'Activar' });
      if (ok) run(key, { program: 'mecanicos', type: 'access', active: true }, () => `Club Mecánicos activado para ${name}`);
    } else if (act === 'deactivate') {
      const ok = await confirmDialog({ title: `Desactivar el Club Mecánicos a ${name}`, text: 'Su tarjeta de mecánico dejará de verse. Los sellos se conservan si se vuelve a activar.', ok: 'Desactivar', danger: true });
      if (ok) run(key, { program: 'mecanicos', type: 'access', active: false }, () => `Club Mecánicos desactivado para ${name}`);
    } else if (act === 'void') {
      const last = s.lastEvent;
      const what = last.type === 'redeem' ? 'la entrega del premio' : 'el sello';
      const ok = await confirmDialog({ title: 'Anular el último movimiento', text: `Se anulará ${what} del ${fmtDate(last.ts)} en ${PROGRAMS[program].short}. Queda anotado en el historial.`, ok: 'Anular', danger: true });
      if (ok) run(key, { program, type: 'void' }, () => 'Movimiento anulado');
    }
  });
}

/* El cliente cambió de teléfono: se le envía un código de un solo uso al WhatsApp registrado. */
function recoveryPanel(el, customer) {
  el.hidden = false;
  el.innerHTML = `<p class="aside left">Genera un código de un solo uso (vale 15 minutos) y envíaselo <b>por WhatsApp al número registrado</b>,
    ${esc(customer.phone)}. No lo dictes ni lo entregues en persona: así se comprueba que la persona tiene ese teléfono.</p>
    <label class="check-row"><input type="checkbox" id="rec-revoke"> <span>Perdió el teléfono: cerrar la tarjeta en los demás teléfonos</span></label>
    <button type="button" class="btn ghost block" id="rec-go">Generar código de recuperación</button><div id="rec-out" aria-live="polite"></div>`;
  const go = el.querySelector('#rec-go');
  go.addEventListener('click', async () => {
    go.disabled = true;
    try {
      const { token, phone } = await store.issueRecovery(customer.code, el.querySelector('#rec-revoke').checked);
      const text = `Hola ${customer.name}, tu código para recuperar tu tarjeta del ${CONFIG.programName} es ${token}. Vale 15 minutos y solo se usa una vez. No lo compartas con nadie.`;
      el.querySelector('#rec-out').innerHTML = `<p class="rec-token mono" aria-label="Código de recuperación">${esc(token.replace(/(\d{4})(\d{4})/, '$1 $2'))}</p>
        <a class="btn gold block" href="https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Enviar por WhatsApp a ${esc(phone)}</a>`;
    } catch (e) {
      toast(BUSINESS_ERRORS[e.code] ?? 'No se pudo generar el código. Inténtalo otra vez.', 'bad');
    }
    go.disabled = false;
  });
}

/* ---------- Clientes ---------- */

async function tabClientes(root, body) {
  const cfg = await store.getConfig();
  body.innerHTML = `<div class="card-form"><div class="field"><label for="f-q">Buscar cliente</label>
    <input id="f-q" type="search" placeholder="Nombre, taller, teléfono o código" value="${esc(state.query)}" autocomplete="off"></div></div>
    <div id="list" class="picklist"></div>`;
  const list = body.querySelector('#list');
  const draw = async () => {
    const found = await store.findCustomers(state.query);
    list.innerHTML = (found.length
      ? found.map((c) => customerRow(c, cfg)).join('')
      : `<p class="empty">${state.query ? 'No hay clientes con ese dato.' : 'Todavía no hay clientes.'}</p>`)
      + (CONFIG.demo && !state.query ? '<button type="button" class="btn ghost" id="seed">Cargar clientes de prueba</button>' : '');
    list.querySelectorAll('[data-code]').forEach((b) => b.addEventListener('click', () => {
      state.code = b.dataset.code; state.tab = 'registrar'; renderPanel(root);
    }));
    list.querySelector('#seed')?.addEventListener('click', async () => { await store.seedDemo(); toast('Clientes de prueba cargados.'); draw(); });
  };
  body.querySelector('#f-q').addEventListener('input', (e) => { state.query = e.target.value; draw(); });
  draw();
}

/* ---------- Ajustes ---------- */

const TICKET_OPTIONS = [['required', 'Obligatorio'], ['optional', 'Opcional'], ['off', 'No se pide']];
const ticketOptions = (current) => TICKET_OPTIONS.map(([v, l]) => `<option value="${v}"${v === current ? ' selected' : ''}>${esc(l)}</option>`).join('');

async function tabAjustes(root, body, errors = {}, draft = null) {
  const cfg = draft ?? await store.getConfig();
  const err = (k) => (errors[k] ? `<p class="err" id="e-${k.replace('.', '-')}">${esc(errors[k])}</p>` : '');
  const bad = (k) => (errors[k] ? ' bad' : '');
  const refsText = typeof cfg.mecanicos.refsText === 'string' ? cfg.mecanicos.refsText : formatRefs(cfg.mecanicos.refs);
  const canEdit = store.isAdmin();
  body.innerHTML = `<form id="cfg" class="card-form" novalidate>
    ${canEdit ? '' : '<p class="notice">Solo el administrador puede cambiar los ajustes. Aquí puedes verlos.</p>'}
    <h2>${esc(PROGRAMS.habituales.name)}</h2>
    <div class="field${bad('habituales.goal')}"><label for="f-hgoal">Sellos para el café gratis</label>
      <input id="f-hgoal" type="number" inputmode="numeric" min="${LIMITS.goalMin}" max="${LIMITS.goalMax}" step="1" value="${esc(cfg.habituales.goal)}">
      <small>Cada visita con compra suma un sello. Al llegar a la meta el café se desbloquea y se entrega en la próxima visita con compra.</small>${err('habituales.goal')}</div>
    <div class="check-row"><input type="checkbox" id="f-sameday"${cfg.habituales.sameDayRedeem !== false ? ' checked' : ''}> <label for="f-sameday">Permitir entregar el café en la undécima compra aunque sea el mismo día del último sello</label></div>
    <small>Encendido (lo acordado): basta un comprobante distinto y válido. Apagado: el café se entrega desde otro día natural, hora de Caracas.</small>${err('habituales.sameDayRedeem')}
    <h2>${esc(PROGRAMS.mecanicos.name)}</h2>
    <div class="field${bad('mecanicos.goal')}"><label for="f-mgoal">Sellos para el premio</label>
      <input id="f-mgoal" type="number" inputmode="numeric" min="${LIMITS.goalMin}" max="${LIMITS.goalMax}" step="1" value="${esc(cfg.mecanicos.goal)}">
      <small>Cuenta una compra con repuestos de máquinas de café o rebanadoras. La compra siguiente se usa para entregar el premio.</small>${err('mecanicos.goal')}</div>
    <div class="field${bad('mecanicos.giftQty')}"><label for="f-qty">Empacaduras de regalo</label>
      <input id="f-qty" type="number" inputmode="numeric" min="${LIMITS.giftQtyMin}" max="${LIMITS.giftQtyMax}" step="1" value="${esc(cfg.mecanicos.giftQty)}">
      <small>Mensaje en la tarjeta: «${esc(mechanicGiftText({ mecanicos: { giftQty: cfg.mecanicos.giftQty } }))}».</small>${err('mecanicos.giftQty')}</div>
    <div class="field${bad('mecanicos.refs')}"><label for="f-refs">Referencias de empacaduras autorizadas</label>
      <textarea id="f-refs" rows="5" spellcheck="false" placeholder="CÓDIGO | descripción">${esc(refsText)}</textarea>
      <small>Una por línea, con el formato <span class="mono">CÓDIGO | descripción</span>. Al entregar el regalo, el personal elige una de esta lista.</small>${err('mecanicos.refs')}</div>
    <h2>Comprobantes de compra</h2>
    <p class="aside left">Cada compra puede llevar el número de su comprobante (ticket, factura o nota). Un mismo comprobante <b>no puede sumar dos veces</b> en la misma tarjeta, ni siquiera si dos empleados lo registran a la vez. Al anular un movimiento, su comprobante queda libre.</p>
    <div class="field${bad('tickets.mecanicos')}"><label for="f-tmec">Club Mecánicos</label>
      <select id="f-tmec">${ticketOptions(cfg.tickets.mecanicos)}</select>${err('tickets.mecanicos')}</div>
    <div class="field${bad('tickets.habituales')}"><label for="f-thab">Club Clientes Habituales</label>
      <select id="f-thab">${ticketOptions(cfg.tickets.habituales)}</select>
      <small>Las compras pequeñas pueden no tener comprobante: por eso puede ser opcional. Si se escribe, no se repite.</small>${err('tickets.habituales')}</div>
    <div class="check-row"><input type="checkbox" id="f-tseries"${cfg.tickets.series ? ' checked' : ''}> <label for="f-tseries">Nuestros comprobantes se distinguen por serie o caja</label></div>
    <small>Si lo activas, además del número se pide la serie o caja, y el número solo es único dentro de su serie.</small>${err('tickets.series')}
    <p class="aside left">El cambio se aplica a todas las tarjetas. Los premios ya entregados conservan la meta con la que se entregaron.</p>
    ${canEdit ? '<button class="btn block" type="submit">Guardar ajustes</button>' : ''}
  </form>
  ${CONFIG.demo ? `<section class="card-form demo-tools"><h2>Herramientas de la demostración</h2>
    <p class="aside left">PIN de la demo: <b>${esc(CONFIG.demoPin)}</b>. Los datos viven solo en este navegador.</p>
    <div class="row wrap"><button type="button" class="btn ghost" id="seed">Cargar clientes de prueba</button>
    <button type="button" class="btn ghost danger-text" id="wipe">Borrar datos de la demo</button></div></section>` : ''}`;

  if (!canEdit) body.querySelectorAll('#cfg input, #cfg textarea, #cfg select').forEach((x) => { x.disabled = true; });
  body.querySelector('#cfg').addEventListener('submit', async (e) => {
    e.preventDefault();
    const refsText = body.querySelector('#f-refs').value;
    const next = {
      habituales: { goal: Number(body.querySelector('#f-hgoal').value), sameDayRedeem: body.querySelector('#f-sameday').checked },
      tickets: { habituales: body.querySelector('#f-thab').value, mecanicos: body.querySelector('#f-tmec').value, series: body.querySelector('#f-tseries').checked },
      mecanicos: {
        goal: Number(body.querySelector('#f-mgoal').value),
        giftQty: Number(body.querySelector('#f-qty').value),
        refs: parseRefs(refsText),
      },
    };
    const found = validateConfig(next);
    if (Object.keys(found).length) return tabAjustes(root, body, found, { ...next, mecanicos: { ...next.mecanicos, refsText } });
    try {
      await store.saveConfig(next);
    } catch (err) {
      if (err.errors) return tabAjustes(root, body, err.errors, { ...next, mecanicos: { ...next.mecanicos, refsText } });
      return toast(BUSINESS_ERRORS[err.code] ?? 'No se pudieron guardar los ajustes. Inténtalo otra vez.', 'bad');
    }
    toast('Ajustes guardados.');
    tabAjustes(root, body);
  });
  body.querySelector('#seed')?.addEventListener('click', async () => { await store.seedDemo(); toast('Clientes de prueba cargados.'); });
  body.querySelector('#wipe')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Borrar los datos de la demo',
      text: 'Se borran los clientes, los movimientos y los ajustes de este navegador.',
      ok: 'Borrar', danger: true,
    });
    if (!ok) return;
    await store.resetDemo(); state.code = null; toast('Datos de la demo borrados.'); renderPanel(root);
  });
}
