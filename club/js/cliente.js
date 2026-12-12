// Vista del cliente: alta, tarjeta personal y recuperación con el código.

import { CONFIG } from './config.js';
import { store } from './store-local.js';
import { summarize, historyOf, validateSignup, extractCode } from './core.js';
import { esc, icons, fmtDate, slotsHtml, statusText, toast, confirmDialog, copyText } from './ui.js';
import { qrSvg } from './qr.js';

const waLink = (text) => `https://wa.me/${CONFIG.contact.whatsappNumber}?text=${encodeURIComponent(text)}`;

function header() {
  return `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>${esc(CONFIG.businessName)}</b><span>Repuestos para espresso · Caracas</span></div></header>`;
}

function contactFooter() {
  const c = CONFIG.contact;
  return `<footer class="contact"><p>${esc(c.address)}<br>${esc(c.hours)}</p>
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

async function renderSignup(root, { values = {}, errors = {}, notice = '' } = {}) {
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
    <p>Cada compra de repuestos Faema, Astoria y Rancilio suma un sello en tu tarjeta. Al completar <b>${cfg.goal} compras</b> te toca:</p>
    <p class="reward-line">${esc(cfg.reward)}</p>
  </section>
  ${notice ? `<p class="notice" role="alert">${notice}</p>` : ''}
  <form id="signup" class="card-form" novalidate>
    ${field('name', 'Tu nombre', 'autocomplete="name" required')}
    ${field('business', 'Taller, cafetería o negocio', 'autocomplete="organization" required')}
    ${field('phone', 'Teléfono (WhatsApp)', 'type="tel" inputmode="tel" autocomplete="tel" required', 'Con código de área, por ejemplo 0414 123 4567.')}
    <div class="check${errors.consent ? ' bad' : ''}">
      <input type="checkbox" id="f-consent" name="consent" ${values.consent ? 'checked' : ''} aria-describedby="e-consent">
      <label for="f-consent">Acepto que ${esc(CONFIG.businessName)} guarde mi nombre, negocio y teléfono para llevar mi tarjeta.${CONFIG.demo ? ' <em>En esta demostración los datos solo se guardan en tu navegador.</em>' : ''}</label>
      <p class="err" id="e-consent">${esc(errors.consent ?? '')}</p>
    </div>
    <button class="btn block" type="submit">Obtener mi tarjeta</button>
  </form>
  <p class="aside">¿Ya tienes tarjeta? <button type="button" class="link" id="restore">Escribe tu código</button></p>
  ${contactFooter()}`;

  const form = root.querySelector('#signup');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    data.consent = form.elements.consent.checked;
    const found = validateSignup(data);
    if (Object.keys(found).length) {
      await renderSignup(root, { values: data, errors: found });
      root.querySelector('.bad input')?.focus();
      return;
    }
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      const customer = await store.createCustomer(data);
      store.rememberCard(customer.code);
      await renderCard(root, customer, store.myCard());
      window.scrollTo(0, 0);
    } catch (err) {
      button.disabled = false;
      if (err.code === 'PHONE_EXISTS') {
        await renderRestore(root, 'Ya hay una tarjeta con ese teléfono. Escribe tu código para recuperarla. Si no lo tienes, pídelo en el mostrador.');
      } else if (err.errors) {
        await renderSignup(root, { values: data, errors: err.errors });
      } else {
        toast('No se pudo crear la tarjeta. Inténtalo otra vez.', 'bad');
      }
    }
  });
  root.querySelector('#restore').addEventListener('click', () => renderRestore(root));
}

/* ---------- Recuperar con código ---------- */

async function renderRestore(root, notice = '', error = '') {
  root.innerHTML = `${header()}
  <section class="intro"><h1>Recupera tu tarjeta</h1>
    <p>Escribe el código que aparece debajo del QR de tu tarjeta.</p></section>
  ${notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : ''}
  <form id="restore-form" class="card-form" novalidate>
    <div class="field${error ? ' bad' : ''}">
      <label for="f-code">Código de tu tarjeta</label>
      <input id="f-code" class="mono" name="code" placeholder="LUS-XXXX-XXXX" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-describedby="e-code">
      <p class="err" id="e-code">${esc(error)}</p>
    </div>
    <button class="btn block" type="submit">Ver mi tarjeta</button>
  </form>
  <p class="aside"><button type="button" class="link" id="back">Volver al alta</button></p>
  ${contactFooter()}`;
  const input = root.querySelector('#f-code');
  input.focus();
  root.querySelector('#restore-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = extractCode(input.value);
    const customer = code ? await store.getCustomer(code) : null;
    if (!customer) {
      return renderRestore(root, notice, 'No encontramos esa tarjeta. Revisa el código o pídelo en el mostrador.');
    }
    store.rememberCard(customer.code);
    await renderCard(root, customer, store.myCard());
  });
  root.querySelector('#back').addEventListener('click', () => renderSignup(root));
}

/* ---------- Tarjeta ---------- */

function eventLine(e) {
  const label = e.type === 'redeem' ? 'Canje de beneficio' : 'Compra';
  return `<li class="${e.type}"><span>${label}${e.note ? ` · ${esc(e.note)}` : ''}</span><time>${esc(fmtDate(e.ts))}</time></li>`;
}

async function renderCard(root, customer, me) {
  const cfg = await store.getConfig();
  const s = summarize(customer, cfg);
  const newFrom = me && s.filled > me.seen ? me.seen : Infinity;
  store.markSeen(s.filled);
  const history = historyOf(customer, 8);
  root.dataset.sig = `${customer.events.length}:${JSON.stringify(cfg)}`;

  root.innerHTML = `${header()}
  <article class="placa" aria-label="Tu tarjeta del ${esc(CONFIG.programName)}">
    <i class="rivet tl"></i><i class="rivet tr"></i><i class="rivet bl"></i><i class="rivet br"></i>
    <div class="placa-head"><img class="seal" src="assets/sello.webp" alt="" width="40" height="40"><div><b>${esc(CONFIG.programName)}</b><span>Tarjeta de socio</span></div></div>
    <div class="titular"><h1>${esc(customer.name)}</h1><p>${esc(customer.business)}</p></div>
    ${slotsHtml(s, { newFrom })}
    <p class="status${s.ready ? ' ready' : ''}">${esc(statusText(s))}</p>
    <div class="qrbox">
      <div class="qr">${qrSvg(customer.code, { alt: `Código QR de la tarjeta ${customer.code}` })}</div>
      <div class="qr-text"><code id="code">${esc(customer.code)}</code><span>Muestra este QR o este código en el mostrador cada vez que compres.</span></div>
    </div>
  </article>

  <section class="reward${s.ready ? ' ready' : ''}" aria-label="Beneficio">
    <h2>${s.ready ? 'Tu beneficio está listo' : 'Tu beneficio'}</h2>
    <p>${esc(cfg.reward)}</p>
    ${s.ready ? '<p class="how">Pídelo en el mostrador. El personal lo registra con tu código.</p>' : ''}
    ${s.redemptions ? `<p class="how">Beneficios canjeados: ${s.redemptions}</p>` : ''}
  </section>

  <section class="history"><h2>Movimientos</h2>
    ${history.length ? `<ul>${history.map(eventLine).join('')}</ul>` : '<p class="empty">Aquí aparecerán tus compras cuando el personal las registre.</p>'}
  </section>

  <div class="actions">
    <button class="btn ghost" type="button" id="copy">Copiar mi código</button>
  </div>

  <details class="howto"><summary>Guardar la tarjeta en mi teléfono</summary>
    <p><b>iPhone (Safari):</b> toca Compartir y luego «Añadir a pantalla de inicio».</p>
    <p><b>Android (Chrome):</b> toca el menú ⋮ y luego «Añadir a pantalla de inicio» o «Instalar aplicación».</p>
    <p>Si cambias de teléfono, entra otra vez a esta página y escribe tu código.</p>
  </details>

  <p class="aside"><button type="button" class="link" id="other">Esta no es mi tarjeta</button></p>
  ${contactFooter()}`;

  root.querySelector('#copy').addEventListener('click', async (e) => {
    const ok = await copyText(customer.code);
    toast(ok ? 'Código copiado.' : `No se pudo copiar. Tu código es ${customer.code}.`, ok ? 'ok' : 'bad');
    if (!ok) { const r = document.createRange(); r.selectNodeContents(root.querySelector('#code')); getSelection().removeAllRanges(); getSelection().addRange(r); }
    e.currentTarget.blur();
  });
  root.querySelector('#other').addEventListener('click', async () => {
    const yes = await confirmDialog({
      title: 'Quitar esta tarjeta del teléfono',
      text: 'La tarjeta no se borra: podrás volver a verla escribiendo su código.',
      ok: 'Quitar',
    });
    if (!yes) return;
    store.forgetCard();
    await renderSignup(root);
    window.scrollTo(0, 0);
  });
}

/** Se llama cuando cambian los datos (otra pestaña o actualización periódica). */
export async function refreshCard(root) {
  const me = store.myCard();
  if (!me) return;
  const customer = await store.getCustomer(me.code);
  if (!customer) return;
  const sig = `${customer.events.length}:${JSON.stringify(await store.getConfig())}`;
  if (root.dataset.sig === sig) return;
  root.dataset.sig = sig;
  if (root.querySelector('.placa')) await renderCard(root, customer, me);
}
