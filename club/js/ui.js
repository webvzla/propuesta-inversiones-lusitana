// Utilidades de interfaz compartidas por la vista del cliente y el panel del personal.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const dateFmt = new Intl.DateTimeFormat('es-VE', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const fmtDate = (ts) => dateFmt.format(new Date(ts));

export const icons = {
  cup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 9h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M15.5 10.5h1.2a2.4 2.4 0 0 1 0 4.8h-1.7M8 3.5v2M12 3.5v2"/></svg>',
  wa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.4-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.3 2.4.9 2.9.8 3.4.7.5-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zM12 0a12 12 0 0 0-10.3 18L0 24l6.2-1.6A12 12 0 1 0 12 0z"/></svg>',
};

/** Sellos de la tarjeta. `newFrom` marca los sellos recién ganados para animarlos. */
export function slotsHtml(summary, { newFrom = Infinity, small = false } = {}) {
  const cols = summary.goal <= 5 ? summary.goal : summary.goal <= 8 ? 4 : 5;
  let out = `<ol class="slots${small ? ' small' : ''}" style="--cols:${cols}" aria-label="${summary.filled} de ${summary.goal} sellos">`;
  for (let i = 0; i < summary.goal; i++) {
    const filled = i < summary.filled;
    const fresh = filled && i >= newFrom;
    out += `<li class="slot${filled ? ' on' : ''}${fresh ? ' nuevo' : ''}" style="--i:${Math.max(i - newFrom, 0)}">${filled ? icons.cup : `<span>${i + 1}</span>`}</li>`;
  }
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
    if (s.filled === 0) return `Sin sellos todavía. Cada compra con repuestos de máquinas de café o rebanadoras suma uno.`;
    return `${s.filled} de ${s.goal} sellos. ${s.remaining === 1 ? 'Falta 1 compra' : `Faltan ${s.remaining} compras`} con repuestos de café o rebanadoras.`;
  }
  if (s.ready) return 'Café gratis disponible. Pídelo ahora en el mostrador.';
  if (s.filled === 0) return `Sin sellos todavía. Cada visita con compra suma uno: faltan ${s.goal}.`;
  return `${s.filled} de ${s.goal} sellos. ${s.remaining === 1 ? 'Falta 1 visita' : `Faltan ${s.remaining} visitas`} para tu café gratis.`;
}

/** Tarjeta de beneficio debajo de la placa: título, texto y aclaración. */
export function rewardCopy(s, config) {
  if (s.program === 'mecanicos') {
    return s.ready
      ? { title: 'Tu premio está listo', text: mechanicGiftText(config), how: 'En esa compra el personal registra la entrega y tu tarjeta vuelve a cero. Esa compra se usa para el premio y no suma sello.' }
      : { title: 'Tu premio', text: `Con ${s.goal} sellos, ${config.mecanicos.giftQty} empacaduras de portafiltro de regalo en tu siguiente compra de repuestos.`, how: '' };
  }
  return s.ready
    ? { title: 'Tu café gratis está listo', text: 'Pídelo en el mostrador. Lo conservamos hasta que lo recibas.', how: 'Mientras esté pendiente no se suman más sellos. Al entregarlo, la tarjeta vuelve a cero.' }
    : { title: 'Tu premio', text: `Con ${s.goal} compras en la tienda, un café gratis.`, how: 'Sirve cualquier compra del local: chucherías, refrescos, ferretería y más.' };
}

/** Texto de un movimiento para listas. */
export function eventLabel(e) {
  if (e.type === 'redeem') {
    return e.program === 'mecanicos'
      ? `Entrega de ${e.giftQty} empacaduras${e.giftRef ? ` · ${e.giftRef}` : ''}`
      : 'Café entregado';
  }
  return 'Compra';
}

export const newOpId = () =>
  globalThis.crypto?.randomUUID?.() ?? `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Número para wa.me: los teléfonos venezolanos que empiezan por 0 pasan a +58. */
export function waPhone(phone) {
  const digits = String(phone).replace(/\D/g, '');
  return digits.startsWith('0') ? `58${digits.slice(1)}` : digits;
}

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
