// Arranque: elige la vista según el hash (#personal = panel del personal) y
// mantiene la tarjeta al día cuando el personal registra una compra.

import { CONFIG } from './config.js';
import { store } from './store.js';
import { renderCliente, refreshCard } from './cliente.js';
import { renderPersonal } from './personal.js';
import { renderPrivacidad } from './privacidad.js';
import { esc } from './ui.js';

const root = document.getElementById('app');
const bar = document.getElementById('demo-bar');

function drawDemoBar(view) {
  if (!CONFIG.demo) { bar.hidden = true; return; }
  bar.hidden = false;
  const other = view === 'personal'
    ? '<a href="#">Ver la tarjeta del cliente</a>'
    : '<a href="#personal">Abrir el panel del personal</a>';
  bar.innerHTML = `<span><b>Demostración.</b> ${store.persistent
    ? 'Datos de prueba guardados solo en este navegador.'
    : 'Este navegador no permite guardar: los datos se pierden al cerrar la página.'}</span>${other}`;
}

async function route() {
  const view = location.hash === '#personal' ? 'personal' : location.hash === '#privacidad' ? 'privacidad' : 'cliente';
  document.body.dataset.view = view;
  store.setView?.(view === 'personal' ? 'personal' : 'cliente');
  document.title = view === 'personal' ? `Panel del personal · ${CONFIG.programName}` : view === 'privacidad' ? `Aviso de privacidad · ${CONFIG.programName}` : CONFIG.programName;
  drawDemoBar(view);
  delete root.dataset.sig;
  try {
    await (view === 'personal' ? renderPersonal(root) : view === 'privacidad' ? renderPrivacidad(root) : renderCliente(root));
  } catch (e) {
    console.error(e);
    root.innerHTML = `<section class="intro"><h1>No se pudo cargar la página</h1><p>Recarga e inténtalo otra vez. Si sigue igual, escríbenos por WhatsApp al ${esc(CONFIG.contact.whatsappLabel)}.</p></section>`;
  }
  window.scrollTo(0, 0);
}

addEventListener('hashchange', route);

// La tarjeta se actualiza sola: cuando la pestaña vuelve a verse, cuando otra
// pestaña del mismo navegador guarda datos y cada 20 s (útil con servidor real).
const refresh = () => { if (document.body.dataset.view === 'cliente' && !document.hidden) refreshCard(root); };
document.addEventListener('visibilitychange', refresh);
addEventListener('storage', refresh);
addEventListener('focus', refresh);
setInterval(refresh, 20000);

await store.ready?.(); // con servidor: recupera las sesiones guardadas antes de dibujar
route();
