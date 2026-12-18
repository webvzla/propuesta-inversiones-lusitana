// Aviso de privacidad del Club. ESTE ES UN BORRADOR EDITABLE, no asesoría legal.
// Lusitana (o quien ella designe) debe completar los campos entre corchetes, revisar el texto con un asesor
// y poner `revisado: true`. Mientras haya campos sin completar, la página muestra el aviso de borrador
// y `tools/build-site.mjs` avisa al construir la carpeta publicable.
//
// Qué cambiar: solo el objeto PRIVACY de abajo. La página y el archivo docs/AVISO-PRIVACIDAD.md salen de él.

import { CONFIG } from './config.js';
import { esc } from './ui.js';

export const PRIVACY = {
  revisado: false,                                   // pasar a true cuando Lusitana y su asesor lo hayan aprobado
  actualizado: '[FECHA DE LA ÚLTIMA REVISIÓN]',
  responsable: {
    nombre: '[RAZÓN SOCIAL DE INVERSIONES LUSITANA]',
    rif: '[RIF]',
    direccion: CONFIG.contact.address,
    contacto: `WhatsApp ${CONFIG.contact.whatsappLabel}`,
  },
  // Datos que se guardan y para qué. Si el programa cambia, se cambia aquí.
  datos: [
    ['Nombre y negocio', 'Identificar tu tarjeta y atenderte en el mostrador.'],
    ['Teléfono (WhatsApp)', 'Evitar tarjetas repetidas y comprobar que eres tú si cambias de teléfono. El personal puede escribirte a ese número para enviarte un código de recuperación.'],
    ['Compras con sello', 'Fecha, hora, club (Habituales o Mecánicos), número de comprobante, persona del personal que las registró y premios entregados. Sirve para llevar tus sellos y evitar que un mismo comprobante se use dos veces.'],
    ['Acceso de Mecánicos', 'Si el personal activó tu tarjeta de Mecánicos y cuándo.'],
    ['Sesión del teléfono', 'Una sesión anónima en tu teléfono (no es una cuenta con correo) que enlaza este teléfono con tu tarjeta.'],
  ],
  conservacion: '[PLAZO, por ejemplo: mientras tu tarjeta esté activa y hasta 24 meses después de tu última compra]',
  terceros: [
    ['Supabase', 'Base de datos y sesiones. Los datos se guardan en servidores en Estados Unidos (región us-east-1).'],
    ['Cloudflare', 'Aloja esta página y, si está activada, la verificación de seguridad (Turnstile).'],
    ['WhatsApp', 'Solo cuando el personal te envía un código de recuperación o tú le escribes.'],
  ],
  derechos: 'Puedes pedir en el mostrador o por WhatsApp que te mostremos, corrijamos o borremos tus datos y tu tarjeta. Al borrarla se eliminan también tus sellos y movimientos.',
  noHacemos: ['No vendemos ni cedemos tus datos para publicidad de terceros.', 'No usamos tu teléfono para mensajes comerciales sin que lo hayas pedido.'],
};

const PENDING = /\[[^\]]+\]/;
/** Campos aún sin completar (para avisar). */
export function pendingFields(p = PRIVACY) {
  const out = [];
  const walk = (v, path) => {
    if (typeof v === 'string') { if (PENDING.test(v)) out.push(path); }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(p, ''); return out;
}

/** El mismo aviso en Markdown (para docs/AVISO-PRIVACIDAD.md). */
export function privacyMarkdown(p = PRIVACY) {
  const li = (rows) => rows.map(([a, b]) => `- **${a}.** ${b}`).join('\n');
  return `# Aviso de privacidad · ${CONFIG.programName}

> ${p.revisado ? 'Texto revisado.' : 'BORRADOR: pendiente de completar y de revisión por Lusitana y su asesor legal. No es asesoría legal.'}
> Última revisión: ${p.actualizado}

## Quién guarda tus datos
${p.responsable.nombre} (RIF ${p.responsable.rif}). ${p.responsable.direccion}. Contacto: ${p.responsable.contacto}.

## Qué datos guardamos y para qué
${li(p.datos)}

## Cuánto tiempo los conservamos
${p.conservacion}

## Con quién los compartimos
${li(p.terceros)}

## Tus derechos
${p.derechos}

## Lo que no hacemos
${p.noHacemos.map((x) => `- ${x}`).join('\n')}
`;
}

export function renderPrivacidad(root) {
  const p = PRIVACY; const pend = pendingFields(p);
  const rows = (list) => `<ul class="plain">${list.map(([a, b]) => `<li><b>${esc(a)}.</b> ${esc(b)}</li>`).join('')}</ul>`;
  root.innerHTML = `<header class="topbrand"><img class="seal" src="assets/sello.webp" alt="" width="44" height="44">
    <div><b>${esc(CONFIG.businessName)}</b><span>${esc(CONFIG.programName)}</span></div></header>
  <section class="intro"><h1>Aviso de privacidad</h1><p>Qué datos guarda el Club, para qué y cómo pedir que los borremos.</p></section>
  ${p.revisado && !pend.length ? '' : `<p class="notice" id="privacy-draft"><b>Borrador.</b> Este aviso está pendiente de completar y revisar${pend.length ? ` (${pend.length} campo${pend.length === 1 ? '' : 's'} entre corchetes)` : ''}.</p>`}
  <article class="legal">
    <h2>Quién guarda tus datos</h2><p>${esc(p.responsable.nombre)} (RIF ${esc(p.responsable.rif)}). ${esc(p.responsable.direccion)}. Contacto: ${esc(p.responsable.contacto)}.</p>
    <h2>Qué datos guardamos y para qué</h2>${rows(p.datos)}
    <h2>Cuánto tiempo los conservamos</h2><p>${esc(p.conservacion)}</p>
    <h2>Con quién los compartimos</h2>${rows(p.terceros)}
    <h2>Tus derechos</h2><p>${esc(p.derechos)}</p>
    <h2>Lo que no hacemos</h2><ul class="plain">${p.noHacemos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <p class="muted">Última revisión: ${esc(p.actualizado)}</p>
  </article>
  <p><a class="btn ghost block" href="#">Volver a mi tarjeta</a></p>`;
}
