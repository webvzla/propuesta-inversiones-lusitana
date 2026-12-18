// Vista del cliente: alta, sus tarjetas (Habituales siempre; Mecánicos solo si el personal la activó)
// y recuperación con el código.

import { CONFIG } from './config.js';
import { store } from './store.js';
import { PROGRAMS, summarize, historyOf, validateSignup, extractCode } from './core.js';
import { esc, icons, fmtDate, slotsHtml, statusText, rewardCopy, eventLabel, ordinal, toast, confirmDialog, copyText } from './ui.js';
import { qrSvg } from './qr.js';

const waLink = (text) => `https://wa.me/${CONFIG.contact.whatsappNumber}?text=${encodeURIComponent(text)}`;

function header() {
  return `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>${esc(CONFIG.businessName)}</b><span>Repuestos para espresso · Caracas</span></div></header>`;
}

function contactFooter() {
  const c = CONFIG.contact;
  return `<footer class="contact"><p>${esc(c.address)}<br>${esc(c.hours)}</p>
    <p><a class="link small" href="#privacidad">Aviso de privacidad</a></p>
    <a class="btn ghost wa" href="${waLink('Hola, Inversiones Lusitana. Tengo una consulta sobre el Club de Talleres.')}" target="_blank" rel="noopener">${icons.wa}<span>Escribir por WhatsApp <span class="nowrap">${esc(c.whatsappLabel)}</span></span></a></footer>`;
}

export async function renderCliente(root) {
  const me = store.myCard();
  if (me) {
    const customer = await store.getCustomer(me.code);
    if (customer) return renderCard(root, customer, me);
    store.forgetCard(); // la tarjeta ya no existe en el servidor
  }
  return renderSignup(root);
}

/* ---------- Alta ---------- */

async function renderSignup(root, { values = {}, errors = {} } = {}) {
  const cfg = await store.getConfig();
  const field = (id, label, attrs = '', hint = '') => `
    <div class="field${errors[id] ? ' bad' : ''}">
      <label for="f-${id}">${label}</label>
      <input id="f-${id}" name="${id}" value="${esc(values[id] ?? '')}" ${attrs} aria-describedby="e-${id}"${errors[id] ? ' aria-invalid="true"' : ''}>
      ${hint ? `<small>${hint}</small>` : ''}<p class="err" id="e-${id}">${esc(errors[id] ?? '')}</p>
    </div>`;

  root.innerHTML = `${header()}
  <section class="intro">
    <h1>Únete al ${esc(CONFIG.programName)}</h1>
    <p>Cada visita con compra suma un sello en tu tarjeta.</p>
    <ul class="gifts">
      <li><i class="gi">${icons.cup}</i><p><b>Clientes habituales.</b> Con ${cfg.habituales.goal} sellos, tu café gratis se entrega en tu ${esc(ordinal(cfg.habituales.goal + 1, 'visita'))} con compra.</p></li>
      <li class="mec"><i class="gi">${icons.wrench}</i><p><b>Mecánicos.</b> Con ${cfg.mecanicos.goal} compras de repuestos de máquinas de café o rebanadoras, ${cfg.mecanicos.giftQty} empacaduras de portafiltro en tu ${esc(ordinal(cfg.mecanicos.goal + 1, 'compra'))} de repuestos.</p></li>
    </ul>
    <p class="mech-hint">¿Eres mecánico? Pide en el mostrador que activen tu tarjeta del Club Mecánicos.</p>
  </section>
  <form id="signup" class="card-form" novalidate>
    ${field('name', 'Tu nombre', 'autocomplete="name" required')}
    ${field('business', 'Taller, cafetería o negocio', 'autocomplete="organization" required')}
    ${field('phone', 'Teléfono (WhatsApp)', 'type="tel" inputmode="tel" autocomplete="tel" required', 'Con código de área, por ejemplo 0414 123 4567.')}
    <div class="check${errors.consent ? ' bad' : ''}">
      <input type="checkbox" id="f-consent" name="consent" ${values.consent ? 'checked' : ''} aria-describedby="e-consent">
      <label for="f-consent">Acepto que ${esc(CONFIG.businessName)} guarde mi nombre, negocio y teléfono para llevar mi tarjeta. <a href="./#privacidad" target="_blank" rel="noopener">Aviso de privacidad</a>.${CONFIG.demo ? ' <em>En esta demostración los datos solo se guardan en tu navegador.</em>' : ''}</label>
      <p class="err" id="e-consent">${esc(errors.consent ?? '')}</p>
    </div>
    <button class="btn block" type="submit">Obtener mi tarjeta</button>
  </form>
  <p class="aside">¿Ya tienes tarjeta? <button type="button" class="link" id="restore">Escribe tu código</button></p>
  ${contactFooter()}`;

  const form = root.querySelector('#signup');
  let sending = false; // una doble pulsación no crea dos tarjetas
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    const data = Object.fromEntries(new FormData(form));
    data.consent = form.elements.consent.checked;
    const found = validateSignup(data);
    if (Object.keys(found).length) {
      await renderSignup(root, { values: data, errors: found });
      root.querySelector('.bad input')?.focus();
      return;
    }
    sending = true;
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      const customer = await store.createCustomer(data);
      store.rememberCard(customer.code);
      await renderCard(root, customer, store.myCard());
      window.scrollTo(0, 0);
    } catch (err) {
      sending = false; button.disabled = false;
      if (err.code === 'PHONE_EXISTS') {
        await renderRestore(root, store.recoveryMode === 'phone'
          ? 'Ya hay una tarjeta con ese teléfono. Para recuperarla, pide un código de recuperación al personal: te lo envían por WhatsApp a ese mismo número.'
          : 'Ya hay una tarjeta con ese teléfono. Escribe tu código para recuperarla. Si no lo tienes, pídele al personal que te lo reenvíe por WhatsApp.');
      } else if (err.errors) {
        await renderSignup(root, { values: data, errors: err.errors });
      } else if (err.code === 'TOO_MANY' || err.code === 'RATE_LIMIT') {
        toast('Demasiados intentos desde este teléfono. Escríbenos por WhatsApp y te ayudamos.', 'bad');
      } else if (err.code === 'CAPTCHA') {
        toast('No se pudo completar la verificación de seguridad. Recarga la página e inténtalo otra vez.', 'bad');
      } else if (err.code === 'NETWORK') {
        toast('Sin conexión con el servidor. Revisa tu internet e inténtalo otra vez.', 'bad');
      } else {
        toast('No se pudo crear la tarjeta. Inténtalo otra vez.', 'bad');
      }
    }
  });
  root.querySelector('#restore').addEventListener('click', () => renderRestore(root));
}

/* ---------- Recuperar la tarjeta (cambio de teléfono) ---------- */

async function renderRestore(root, notice = '', error = '') {
  return store.recoveryMode === 'phone' ? renderRestoreByPhone(root, notice, error) : renderRestoreByCode(root, notice, error);
}

// Servidor real: hay que demostrar que se tiene el teléfono registrado. El personal envía un código
// de un solo uso por WhatsApp a ese número; conocer el código de la tarjeta no basta.
async function renderRestoreByPhone(root, notice, error) {
  root.innerHTML = `${header()}
  <section class="intro"><h1>Recupera tu tarjeta</h1>
    <p>Tus sellos y premios siguen guardados. Para confirmar que eres tú, te enviamos un código por WhatsApp al teléfono con el que te registraste.</p></section>
  ${notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : ''}
  <ol class="steps">
    <li>Pide tu código: escríbenos por WhatsApp o díselo al personal en el mostrador.</li>
    <li>Te lo enviamos <b>solo</b> al WhatsApp registrado. Vale 15 minutos y una sola vez.</li>
    <li>Escribe aquí tu teléfono y ese código.</li>
  </ol>
  <a class="btn ghost wa block" href="${waLink('Hola, Inversiones Lusitana. Cambié de teléfono y necesito recuperar mi tarjeta del Club de Talleres. Mi nombre es: ')}" target="_blank" rel="noopener">${icons.wa}<span>Pedir mi código por WhatsApp</span></a>
  <form id="restore-form" class="card-form" novalidate>
    <div class="field${error ? ' bad' : ''}">
      <label for="f-phone">Teléfono con el que te registraste</label>
      <input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" aria-describedby="e-restore">
    </div>
    <div class="field${error ? ' bad' : ''}">
      <label for="f-token">Código de recuperación (8 números)</label>
      <input id="f-token" class="mono" name="token" inputmode="numeric" autocomplete="one-time-code" maxlength="12" aria-describedby="e-restore">
      <p class="err" id="e-restore" role="alert">${esc(error)}</p>
    </div>
    <button class="btn block" type="submit">Ver mi tarjeta</button>
  </form>
  <p class="aside"><button type="button" class="link" id="back">Volver al alta</button></p>
  ${contactFooter()}`;
  const form = root.querySelector('#restore-form');
  let sending = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    const phone = form.elements.phone.value, token = form.elements.token.value;
    if (phone.replace(/\D/g, '').length < 7 || token.replace(/\D/g, '').length < 8) {
      return renderRestoreByPhone(root, notice, 'Escribe tu teléfono y el código de 8 números que te enviamos.');
    }
    sending = true; form.querySelector('button[type=submit]').disabled = true;
    try {
      const customer = await store.recoverCard(phone, token);
      await renderCard(root, customer, store.myCard());
      window.scrollTo(0, 0);
    } catch (err) {
      const msg = err.code === 'BAD_CODE' ? 'El teléfono o el código no son correctos, o el código ya venció. Pide uno nuevo por WhatsApp.'
        : err.code === 'RATE_LIMIT' ? 'Demasiados intentos. Espera un momento e inténtalo otra vez.'
        : err.code === 'CAPTCHA' ? 'No se pudo completar la verificación de seguridad. Recarga la página e inténtalo otra vez.'
        : 'Sin conexión con el servidor. Revisa tu internet e inténtalo otra vez.';
      await renderRestoreByPhone(root, notice, msg);
    }
  });
  root.querySelector('#back').addEventListener('click', () => renderSignup(root));
}

// Solo demostración (datos en el navegador): el código de la tarjeta basta.
async function renderRestoreByCode(root, notice, error) {
  root.innerHTML = `${header()}
  <section class="intro"><h1>Recupera tu tarjeta</h1>
    <p>Escribe el código que aparece debajo del QR de tu tarjeta. Tus sellos y premios siguen guardados.</p></section>
  ${notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : ''}
  <form id="restore-form" class="card-form" novalidate>
    <div class="field${error ? ' bad' : ''}">
      <label for="f-code">Código de tu tarjeta</label>
      <input id="f-code" class="mono" name="code" placeholder="LUS-XXXX-XXXX" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-describedby="e-code">
      <p class="err" id="e-code">${esc(error)}</p>
    </div>
    <button class="btn block" type="submit">Ver mi tarjeta</button>
  </form>
  <section class="howto open"><p><b>¿No tienes tu código?</b> Pídele al personal que lo busque por tu nombre o teléfono y te lo reenvíe por WhatsApp al número con el que te registraste.</p></section>
  <p class="aside"><button type="button" class="link" id="back">Volver al alta</button></p>
  ${contactFooter()}`;
  const input = root.querySelector('#f-code');
  input.focus();
  root.querySelector('#restore-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = extractCode(input.value);
    const customer = code ? await store.getCustomer(code) : null;
    if (!customer) {
      return renderRestoreByCode(root, notice, 'No encontramos esa tarjeta. Revisa el código o pídelo en el mostrador.');
    }
    store.rememberCard(customer.code);
    await renderCard(root, customer, store.myCard());
  });
  root.querySelector('#back').addEventListener('click', () => renderSignup(root));
}

/* ---------- Tarjetas ---------- */

const eventLine = (e) =>
  `<li class="${e.type}"><span>${esc(eventLabel(e, { staff: false }))}${e.note ? ` · ${esc(e.note)}` : ''}</span><time>${esc(fmtDate(e.ts))}</time></li>`;

function pickProgram(summaries) {
  const saved = store.lastTab();
  if (saved && summaries[saved]?.access) return saved;
  return summaries.mecanicos.access ? 'mecanicos' : 'habituales';
}

async function renderCard(root, customer, me, chosen) {
  const cfg = await store.getConfig();
  const summaries = { habituales: summarize(customer, 'habituales', cfg), mecanicos: summarize(customer, 'mecanicos', cfg) };
  const program = chosen && summaries[chosen].access ? chosen : pickProgram(summaries);
  const s = summaries[program];
  const meta = PROGRAMS[program];
  const seen = me?.seen?.[program];
  const newFrom = seen !== undefined && s.filled > seen ? seen : Infinity;
  store.markSeen(program, s.filled);
  const history = historyOf(customer, program, 8);
  const reward = rewardCopy(s, cfg);
  root.dataset.sig = sigOf(customer, cfg);

  const tabs = summaries.mecanicos.access ? `
    <div class="tabs two" role="tablist" aria-label="Tus tarjetas">
      ${['habituales', 'mecanicos'].map((id) => `<button role="tab" type="button" data-program="${id}" aria-selected="${program === id}">${esc(PROGRAMS[id].short)}${summaries[id].ready ? '<i class="dot" aria-label="premio listo"></i>' : ''}</button>`).join('')}
    </div>` : '';

  root.innerHTML = `${header()}${tabs}
  <article class="placa ${program === 'mecanicos' ? 'mec' : ''}" aria-label="Tu tarjeta del ${esc(meta.name)}">
    <i class="rivet tl"></i><i class="rivet tr"></i><i class="rivet bl"></i><i class="rivet br"></i>
    <div class="placa-head"><img class="seal" src="assets/sello.webp" alt="" width="40" height="40"><div><b>${esc(meta.name)}</b><span>${program === 'mecanicos' ? 'Mecánico autorizado' : 'Tarjeta de socio'}</span></div></div>
    <div class="titular"><h1>${esc(customer.name)}</h1><p>${esc(customer.business)}</p></div>
    ${slotsHtml(s, { newFrom, config: cfg })}
    <p class="status${s.ready ? ' ready' : ''}">${esc(statusText(s, cfg))}</p>
    <div class="qrbox">
      <div class="qr">${qrSvg(customer.code, { alt: `Código QR de la tarjeta ${customer.code}` })}</div>
      <code id="code">${esc(customer.code)}</code>
      <span class="qr-note">Muestra este QR o este código en el mostrador cada vez que compres.</span>
    </div>
  </article>

  <section class="reward${s.ready ? ' ready' : ''}" aria-label="Premio">
    <h2>${esc(reward.title)}</h2>
    <p>${esc(reward.text)}</p>
    ${reward.how ? `<p class="how">${esc(reward.how)}</p>` : ''}
    ${s.redemptions ? `<p class="how">Premios recibidos: ${s.redemptions}</p>` : ''}
  </section>

  <section class="history"><h2>Movimientos</h2>
    ${history.length ? `<ul>${history.map(eventLine).join('')}</ul>` : '<p class="empty">Aquí aparecerán tus compras cuando el personal las registre.</p>'}
  </section>

  <div class="actions"><button class="btn ghost" type="button" id="copy">Copiar mi código</button></div>

  <details class="howto"><summary>Guardar la tarjeta en mi teléfono</summary>
    <p><b>iPhone (Safari):</b> toca Compartir y luego «Añadir a pantalla de inicio».</p>
    <p><b>Android (Chrome):</b> toca el menú ⋮ y luego «Añadir a pantalla de inicio» o «Instalar aplicación».</p>
    <p>Si cambias de teléfono, entra otra vez a esta página y escribe tu código: tus sellos y premios siguen ahí.</p>
  </details>

  <p class="aside"><button type="button" class="link" id="other">Esta no es mi tarjeta</button></p>
  ${contactFooter()}`;

  root.querySelector('.tabs')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-program]');
    if (!b || b.dataset.program === program) return;
    store.saveTab(b.dataset.program);
    renderCard(root, customer, store.myCard(), b.dataset.program);
  });
  root.querySelector('#copy').addEventListener('click', async (e) => {
    const ok = await copyText(customer.code);
    toast(ok ? 'Código copiado.' : `No se pudo copiar. Tu código es ${customer.code}.`, ok ? 'ok' : 'bad');
    if (!ok) { const r = document.createRange(); r.selectNodeContents(root.querySelector('#code')); getSelection().removeAllRanges(); getSelection().addRange(r); }
    e.currentTarget.blur();
  });
  root.querySelector('#other').addEventListener('click', async () => {
    const yes = await confirmDialog({
      title: 'Quitar esta tarjeta del teléfono',
      text: store.recoveryMode === 'phone' ? 'La tarjeta no se borra: podrás recuperarla con tu teléfono y un código que te envía el personal.' : 'La tarjeta no se borra: podrás volver a verla escribiendo su código.',
      ok: 'Quitar',
    });
    if (!yes) return;
    store.forgetCard();
    await renderSignup(root);
    window.scrollTo(0, 0);
  });
}

const sigOf = (customer, cfg) => `${customer.events.length}:${customer.mechanic?.active ? 1 : 0}:${JSON.stringify(cfg)}`;

/** Se llama cuando cambian los datos (otra pestaña o actualización periódica). */
export async function refreshCard(root) {
  const me = store.myCard();
  if (!me || !root.querySelector('.placa')) return;
  try {
    const customer = await store.getCustomer(me.code);
    if (!customer) return;
    if (root.dataset.sig === sigOf(customer, await store.getConfig())) return;
    await renderCard(root, customer, me);
  } catch { /* sin conexión: se queda la tarjeta que ya se ve y se reintenta en la próxima actualización */ }
}
