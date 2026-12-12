// Panel del personal: buscar tarjeta, registrar compra y canje, ajustar meta y beneficio.
// En esta demo el acceso es un PIN comparado en el navegador (no protege nada de verdad).

import { CONFIG } from './config.js';
import { store } from './store-local.js';
import { summarize, historyOf, extractCode, validateConfig, LIMITS } from './core.js';
import { esc, fmtDate, slotsHtml, statusText, toast, confirmDialog } from './ui.js';
import { startCamera, decodeFile, cameraErrorMessage } from './scanner.js';

const state = { tab: 'registrar', code: null, camera: null, query: '' };

export async function renderPersonal(root) {
  stopCamera();
  if (!store.isStaff()) return renderLogin(root);
  return renderPanel(root);
}

function stopCamera() {
  state.camera?.stop();
  state.camera = null;
}

/* ---------- Acceso ---------- */

function renderLogin(root, error = '') {
  root.innerHTML = `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>Panel del personal</b><span>${esc(CONFIG.programName)}</span></div></header>
  <section class="intro"><h1>Entrar al panel</h1><p>Solo para el personal de ${esc(CONFIG.businessName)}.</p></section>
  <form id="login" class="card-form" novalidate>
    <div class="field${error ? ' bad' : ''}">
      <label for="f-pin">PIN</label>
      <input id="f-pin" name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" aria-describedby="e-pin">
      <p class="err" id="e-pin">${esc(error)}</p>
    </div>
    <button class="btn block" type="submit">Entrar</button>
  </form>
  ${CONFIG.demo ? `<p class="notice">Demostración: el PIN es <b>${esc(CONFIG.demoPin)}</b>. En el piloto real el acceso se valida en el servidor.</p>` : ''}`;
  const input = root.querySelector('#f-pin');
  input.focus();
  root.querySelector('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await store.staffLogin(input.value)) renderPanel(root);
    else renderLogin(root, 'PIN incorrecto.');
  });
}

/* ---------- Panel ---------- */

const TABS = [['registrar', 'Registrar'], ['clientes', 'Clientes'], ['ajustes', 'Ajustes']];

async function renderPanel(root) {
  stopCamera();
  root.innerHTML = `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>Panel del personal</b><span>${esc(CONFIG.programName)}</span></div>
    <button type="button" class="link out" id="logout">Salir</button></header>
  <div class="tabs" role="tablist" aria-label="Secciones del panel">
    ${TABS.map(([id, label]) => `<button role="tab" type="button" data-tab="${id}" aria-selected="${state.tab === id}">${label}</button>`).join('')}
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
  else await tabAjustes(root, body);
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
      <button type="button" class="btn ghost" id="scan">Escanear con la cámara</button>
      <label class="btn ghost filebtn">Foto del QR<input type="file" accept="image/*" id="photo" hidden></label>
    </div>
    <div class="cam" id="cam" hidden><video id="video" playsinline muted></video><div class="aim"></div>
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

function customerRow(c, cfg) {
  const s = summarize(c, cfg);
  return `<button type="button" class="crow" data-code="${esc(c.code)}">
    <span><b>${esc(c.name)}</b><small>${esc(c.business)}</small></span>
    <span class="mini ${s.ready ? 'ready' : ''}">${s.ready ? 'Beneficio listo' : `${s.filled}/${s.goal}`}<small class="mono">${esc(c.code)}</small></span></button>`;
}

async function loadRecent(body) {
  const box = body.querySelector('#recent');
  if (!box) return;
  const items = await store.recentEvents(8);
  const label = { purchase: 'Compra', redeem: 'Canje', void: 'Anulación' };
  box.innerHTML = items.length
    ? `<ul>${items.map(({ customer, event }) => `<li class="${event.type}"><span>${label[event.type]} · ${esc(customer.name)}</span><time>${esc(fmtDate(event.ts))}</time></li>`).join('')}</ul>`
    : '<p class="empty">Todavía no hay movimientos.</p>';
}

async function renderResult(root, box, code, onChange) {
  const customer = await store.getCustomer(code);
  if (!customer) { box.innerHTML = ''; return; }
  const cfg = await store.getConfig();
  const s = summarize(customer, cfg);
  const last = historyOf(customer, 3);
  box.innerHTML = `<article class="client${s.ready ? ' ready' : ''}">
    <header><div><h2>${esc(customer.name)}</h2><p>${esc(customer.business)} · ${esc(customer.phone)}</p></div><code>${esc(customer.code)}</code></header>
    ${slotsHtml(s, { small: true })}
    <p class="status${s.ready ? ' ready' : ''}">${esc(statusText(s))}</p>
    ${s.ready ? `<p class="reward-line">${esc(cfg.reward)}</p>` : ''}
    <div class="field"><label for="f-note">Nota de la compra (opcional)</label>
      <input id="f-note" maxlength="${LIMITS.noteMax}" placeholder="Pieza, factura o comentario"></div>
    <div class="row wrap">
      <button type="button" class="btn grow" id="buy">Registrar compra</button>
      ${s.ready ? '<button type="button" class="btn gold grow" id="redeem">Canjear beneficio</button>' : ''}
    </div>
    <button type="button" class="link small" id="void">Anular el último movimiento</button>
    ${last.length ? `<ul class="mini-history">${last.map((e) => `<li class="${e.type}"><span>${e.type === 'redeem' ? 'Canje' : 'Compra'}${e.note ? ` · ${esc(e.note)}` : ''}</span><time>${esc(fmtDate(e.ts))}</time></li>`).join('')}</ul>` : ''}
  </article>`;

  const note = () => box.querySelector('#f-note').value;
  const act = async (type, okMsg) => {
    try {
      const updated = await store.addEvent(code, { type, note: type === 'void' ? '' : note() });
      const after = summarize(updated, cfg);
      toast(okMsg(after, updated), 'ok');
    } catch (e) {
      toast(e.code === 'NOT_READY' ? 'Todavía no alcanza la meta.' : e.code === 'NOTHING_TO_VOID' ? 'No hay nada que anular.' : 'No se pudo guardar. Inténtalo otra vez.', 'bad');
    }
    await renderResult(root, box, code, onChange);
    onChange();
  };

  box.querySelector('#buy').addEventListener('click', async () => {
    const ago = s.lastPurchaseAt ? (Date.now() - s.lastPurchaseAt) / 1000 : Infinity;
    if (ago < CONFIG.duplicateWindowSec) {
      const ok = await confirmDialog({
        title: '¿Compra repetida?',
        text: `A ${customer.name} se le registró una compra hace ${ago < 60 ? 'menos de un minuto' : `${Math.round(ago / 60)} min`}. ¿Registrar otra?`,
        ok: 'Registrar otra',
      });
      if (!ok) return;
    } else if (s.ready) {
      const ok = await confirmDialog({
        title: 'Esta tarjeta ya tiene el beneficio listo',
        text: 'La compra se guardará y contará para el siguiente ciclo. Si el cliente quiere su beneficio, usa «Canjear beneficio».',
        ok: 'Registrar compra',
      });
      if (!ok) return;
    }
    act('purchase', (a, u) => `Compra registrada · ${u.name} · ${a.ready ? 'meta cumplida' : `${a.filled} de ${a.goal}`}`);
  });

  box.querySelector('#redeem')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `Canjear el beneficio de ${customer.name}`,
      text: `${cfg.reward}. La tarjeta vuelve a empezar y esto queda anotado.`,
      ok: 'Canjear',
    });
    if (ok) act('redeem', (a, u) => `Canje registrado · ${u.name}`);
  });

  box.querySelector('#void').addEventListener('click', async () => {
    const lastEvent = s.lastEvent;
    if (!lastEvent) return toast('No hay nada que anular.', 'bad');
    const what = lastEvent.type === 'redeem' ? 'el canje' : 'la compra';
    const ok = await confirmDialog({
      title: 'Anular el último movimiento',
      text: `Se anulará ${what} del ${fmtDate(lastEvent.ts)}. Queda anotado en el historial.`,
      ok: 'Anular', danger: true,
    });
    if (ok) act('void', (a, u) => `Movimiento anulado · ${u.name}`);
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

async function tabAjustes(root, body, errors = {}) {
  const cfg = await store.getConfig();
  body.innerHTML = `<form id="cfg" class="card-form" novalidate>
    <h2>Meta y beneficio</h2>
    <div class="field${errors.goal ? ' bad' : ''}"><label for="f-goal">Compras para ganar el beneficio</label>
      <input id="f-goal" name="goal" type="number" inputmode="numeric" min="${LIMITS.goalMin}" max="${LIMITS.goalMax}" step="1" value="${esc(cfg.goal)}" aria-describedby="e-goal">
      <small>Entre ${LIMITS.goalMin} y ${LIMITS.goalMax}. Cada compra suma un sello.</small><p class="err" id="e-goal">${esc(errors.goal ?? '')}</p></div>
    <div class="field${errors.reward ? ' bad' : ''}"><label for="f-reward">Beneficio</label>
      <textarea id="f-reward" name="reward" rows="3" maxlength="${LIMITS.rewardMax}" aria-describedby="e-reward">${esc(cfg.reward)}</textarea>
      <small>Se muestra al cliente en su tarjeta. Máximo ${LIMITS.rewardMax} caracteres.</small><p class="err" id="e-reward">${esc(errors.reward ?? '')}</p></div>
    <p class="aside left">El cambio se aplica a todas las tarjetas. Los canjes ya hechos conservan la meta con la que se hicieron.</p>
    <button class="btn block" type="submit">Guardar ajustes</button>
  </form>
  ${CONFIG.demo ? `<section class="card-form demo-tools"><h2>Herramientas de la demostración</h2>
    <p class="aside left">PIN de la demo: <b>${esc(CONFIG.demoPin)}</b>. Los datos viven solo en este navegador.</p>
    <div class="row wrap"><button type="button" class="btn ghost" id="seed">Cargar clientes de prueba</button>
    <button type="button" class="btn ghost danger-text" id="wipe">Borrar datos de la demo</button></div></section>` : ''}`;

  body.querySelector('#cfg').addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = { goal: body.querySelector('#f-goal').value, reward: body.querySelector('#f-reward').value };
    const found = validateConfig(data);
    if (Object.keys(found).length) return tabAjustes(root, body, found);
    await store.saveConfig(data);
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
