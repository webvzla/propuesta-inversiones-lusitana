// Utilidades de interfaz compartidas por la vista del cliente y el panel del personal.

import { canonPhone } from './core.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const dateFmt = new Intl.DateTimeFormat('es-VE', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const fmtDate = (ts) => dateFmt.format(new Date(ts));

export const icons = {
  cup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 9h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M15.5 10.5h1.2a2.4 2.4 0 0 1 0 4.8h-1.7M8 3.5v2M12 3.5v2"/></svg>',
  wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5V20h14v-7.5M12 8.5V20"/><path d="M12 8.5C10 8.5 7.5 8 7.5 6a2 2 0 0 1 3.5-1.2c.6.7 1 2.200 1 3.700zM12 8.5c2 0 4.500-.5 4.500-2.500a2 2 0 0 0-3.500-1.200c-.6.7-1 2.200-1 3.700z"/></svg>',
  wa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3 2.4.9 2.9.8 3.4.7.5-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zM12 0a12 12 0 0 0-10.3 18L0 24l6.2-1.6A12 12 0 1 0 12 0z"/></svg>',
};

const ORDINALES = { 2: 'segunda', 3: 'tercera', 4: 'cuarta', 5: 'quinta', 6: 'sexta', 7: 'séptima', 8: 'octava', 9: 'novena', 10: 'décima', 11: 'undécima', 12: 'duodécima', 13: 'decimotercera', 14: 'decimocuarta', 15: 'decimoquinta', 16: 'decimosexta', 17: 'decimoséptima', 18: 'decimoctava', 19: 'decimonovena', 20: 'vigésima', 21: 'vigesimoprimera' };
/** «undécima visita», «sexta compra»… (la del regalo es la siguiente a la meta). */
export const ordinal = (n, noun) => (ORDINALES[n] ? `${ORDINALES[n]} ${noun}` : `${noun} n.º ${n}`);

/** Qué regalo muestra la casilla final de cada tarjeta. */
export function giftLabel(summary, config) {
  if (summary.program === 'mecanicos') return `${config?.mecanicos?.giftQty ?? ''} empacaduras`.trim();
  return 'Café gratis';
}

/** Sellos de la tarjeta, más una casilla de regalo al final que NO es un sello (no usa la clase `slot`).
 *  `newFrom` marca los sellos recién ganados para animarlos. */
export function slotsHtml(summary, { newFrom = Infinity, small = false, config = null } = {}) {
  const cols = summary.goal <= 5 ? summary.goal : summary.goal <= 8 ? 4 : 5;
  const stamp = summary.program === 'mecanicos' ? icons.wrench : icons.cup;
  const gift = config ? giftLabel(summary, config) : 'Regalo';
  const giftState = summary.ready ? 'pendiente: se entrega en tu próxima compra' : `se desbloquea con ${summary.goal} sellos`;
  let out = `<ol class="slots${small ? ' small' : ''}" style="--cols:${cols}" aria-label="${summary.filled} de ${summary.goal} sellos y un regalo">`;
  for (let i = 0; i < summary.goal; i++) {
    const filled = i < summary.filled;
    const fresh = filled && i >= newFrom;
    out += `<li class="slot${filled ? ' on' : ''}${fresh ? ' nuevo' : ''}" style="--i:${Math.max(i - newFrom, 0)}">${filled ? stamp : `<span>${i + 1}</span>`}</li>`;
  }
  out += `<li class="gift${summary.ready ? ' ready' : ''}" aria-label="Regalo: ${esc(gift)}, ${giftState}">${icons.gift}<span><b>${esc(gift)}</b><small>${summary.ready ? 'Regalo pendiente' : `Con ${summary.goal} sellos`}</small></span></li>`;
  return out + '</ol>';
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Mensaje que muestra el premio de Mecánicos al completar los sellos (texto acordado). */
export const mechanicGiftText = (config) =>
  `En tu próxima compra de repuestos te regalamos ${config.mecanicos.giftQty} empacaduras de portafiltro`;

/** Línea de estado de una tarjeta. `s` viene de core.summarize. */
export function statusText(s, config) {
  if (s.program === 'mecanicos') {
    if (s.ready) return mechanicGiftText(config);
    if (s.filled === 0) return 'Sin sellos todavía. Cada compra con repuestos de café o rebanadoras suma uno.';
    return `${s.filled} de ${s.goal} sellos · ${s.remaining === 1 ? 'falta 1 compra' : `faltan ${s.remaining} compras`} con repuestos.`;
  }
  if (s.ready) return 'Café gratis disponible: se entrega en tu próxima visita con compra.';
  if (s.filled === 0) return 'Sin sellos todavía. Cada visita con compra suma uno.';
  return `${s.filled} de ${s.goal} sellos · ${s.remaining === 1 ? 'falta 1 visita' : `faltan ${s.remaining} visitas`}.`;
}

/** Tarjeta de beneficio debajo de la placa: título, texto y aclaración. */
export function rewardCopy(s, config) {
  if (s.program === 'mecanicos') {
    const en = ordinal(s.goal + 1, 'compra');
    return s.ready
      ? { title: 'Regalo pendiente: tus empacaduras', text: mechanicGiftText(config), how: 'En esa compra el personal registra la entrega y tu tarjeta vuelve a cero. Esa compra se usa para el regalo y no suma sello.' }
      : { title: 'Tu regalo', text: `Con ${s.goal} compras de repuestos de máquinas de café o rebanadoras, ${config.mecanicos.giftQty} empacaduras de portafiltro. Se entregan en tu ${en} de repuestos.`, how: 'Esa compra se usa para el regalo y no suma sello.' };
  }
  return s.ready
    ? { title: 'Regalo pendiente: tu café gratis', text: `Completaste los ${s.goal} sellos. Tu café se entrega en tu próxima visita con compra.`, how: 'Mientras esté pendiente no se suman más sellos. Al entregarlo, la tarjeta vuelve a cero.' }
    : { title: 'Tu regalo', text: `Con ${s.goal} sellos, un café gratis. Se entrega en tu ${ordinal(s.goal + 1, 'visita')} con compra.`, how: 'Sirve cualquier compra del local: chucherías, refrescos, ferretería y más.' };
}

/** Texto de un movimiento para listas. */
export function eventLabel(e, { staff = true } = {}) {
  if (e.type === 'redeem') {
    return e.program === 'mecanicos'
      ? `Entrega de ${e.giftQty} empacaduras${staff && e.giftRef ? ` · ${e.giftRef}` : ''}`
      : 'Café entregado';
  }
  return 'Compra';
}

export const newOpId = () =>
  globalThis.crypto?.randomUUID?.() ?? `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Número para wa.me: los teléfonos venezolanos que empiezan por 0 pasan a +58. */
export function waPhone(phone) { return canonPhone(phone); }

export function toast(message, kind = 'ok') {
  const box = document.getElementById('toast');
  if (!box) return;
  const t = document.createElement('p');
  t.className = `toast ${kind}`;
  t.textContent = message;
  box.replaceChildren(t);
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.remove(), 3800);
}

/** Confirmación dentro de la página (alert/confirm del navegador no funcionan en todos los visores). */
export function confirmDialog({ title, text = '', ok = 'Aceptar', cancel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'dialog-back';
    back.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" aria-describedby="dlg-d">
      <h2 id="dlg-t">${esc(title)}</h2><p id="dlg-d">${esc(text)}</p>
      <div class="dialog-actions"><button type="button" class="btn ghost" data-r="0">${esc(cancel)}</button>
      <button type="button" class="btn ${danger ? 'danger' : ''}" data-r="1">${esc(ok)}</button></div></div>`;
    const previous = document.activeElement;
    const done = (v) => { back.remove(); document.removeEventListener('keydown', onKey); previous?.focus?.(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') done(false); };
    back.addEventListener('click', (e) => {
      if (e.target === back) done(false);
      const r = e.target.closest('[data-r]');
      if (r) done(r.dataset.r === '1');
    });
    document.addEventListener('keydown', onKey);
    document.body.append(back);
    back.querySelector('[data-r="1"]').focus();
  });
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
