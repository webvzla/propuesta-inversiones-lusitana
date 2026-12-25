/* ===== Configuración ===== */
// Número de WhatsApp del cliente en formato internacional, solo dígitos (ej. "584121234567").
// Mientras esté vacío, la página muestra la vista previa del mensaje en lugar de abrir WhatsApp.
const WHATSAPP_NUMBER = '584242891338';   // 0424-289-13-38 (Inversiones Lusitana)

/* ===== Catálogo: categorías y piezas llegan de la base de datos (o del respaldo) ===== */
const CATS = { portafiltro:'Portafiltros', junta:'Juntas de grupo', ducha:'Duchas', difusor:'Difusores', caldera:'Calderas', resistencia:'Resistencias', presostato:'Presostatos', interruptor:'Interruptores', bomba:'Bombas', electrovalvula:'Electroválvulas', manometro:'Manómetros', vapor:'Vapor', bandeja:'Bandejas', centralina:'Centralinas', manopla:'Manoplas', muela:'Muelas', tamper:'Tampers', motor:'Motores', valvula:'Válvulas' };
const HASH = { portafiltros:'portafiltro', juntas:'junta', duchas:'ducha', difusores:'difusor', calderas:'caldera', resistencias:'resistencia', presostatos:'presostato', interruptores:'interruptor', bombas:'bomba', electrovalvulas:'electrovalvula', manometros:'manometro', vapor:'vapor', bandejas:'bandeja', centralinas:'centralina', manoplas:'manopla', muelas:'muela', tampers:'tamper', motores:'motor', valvulas:'valvula' };
const CATALOG = []; // se llena desde Supabase (o assets/catalogo-respaldo.json); no hay catálogo incluido en la página

/* ===== Catálogo: filtros, búsqueda y tarjetas ===== */
const waNum = (WHATSAPP_NUMBER || '').replace(/\D/g,'');
function partMessage(p, qty = 1, model = ''){
  return `Hola, Inversiones Lusitana. Quiero consultar este repuesto:\n• ${p.brand ? p.brand + ' · ' : ''}${p.name}\n• Cantidad: ${qty}${model ? `\n• Mi máquina: ${model}` : ''}\n¿Tienen disponibilidad y precio?`;
}
const waLink = p => `https://wa.me/${waNum}?text=${encodeURIComponent(partMessage(p))}`;
const state = { brand:'', cat:'', q:'' };
const $ = s => document.querySelector(s);
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

function chips(el, key, entries){
  el.insertAdjacentHTML('beforeend', entries.map(([v,l]) => `<button class="chip" type="button" data-k="${key}" data-v="${v}" aria-pressed="false">${l}</button>`).join(''));
}
let PRESENT, CAT_CHIPS;
function armarFiltros(){
  document.querySelectorAll('#fbrand .chip,#fcat .chip').forEach(x => x.remove());
  chips($('#fbrand'), 'brand', [['','Todas'], ...[...new Set(CATALOG.map(p => p.brand).filter(Boolean))].sort().map(b => [b,b])]);
  PRESENT = new Set(CATALOG.map(p => p.cat));
  CAT_CHIPS = [['','Todas'], ...Object.entries(CATS).filter(([k]) => PRESENT.has(k))];
  chips($('#fcat'), 'cat', CAT_CHIPS);
  $('#fcatSel').innerHTML = CAT_CHIPS.map(([v,l]) => `<option value="${v}">${v ? l : 'Todas las piezas'}</option>`).join('');
}
armarFiltros();
// En móvil, las piezas se eligen con un desplegable para que los filtros ocupen una sola línea
$('#fcatSel').addEventListener('change', e => { state.cat = e.target.value; render(); });

function render(){
  const q = norm(state.q.trim());
  const list = CATALOG.filter(p => (!state.brand || p.brand === state.brand) && (!state.cat || p.cat === state.cat) &&
    (!q || norm([p.name,p.compat||'',p.brand||'',CATS[p.cat],p.note,p.kw||'',p.status||''].join(' ')).includes(q)));
  document.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(state[c.dataset.k] === c.dataset.v)));
  if (state.cat && ![...$('#fcatSel').options].some(o => o.value === state.cat)) $('#fcatSel').add(new Option(CATS[state.cat] || state.cat, state.cat));
  $('#fcatSel').value = state.cat;
  $('#count').textContent = `${list.length} de ${CATALOG.length}`;
  $('#grid').innerHTML = list.length ? list.map(p => `
    <article class="prod" id="p-${p.id}">
      <div class="pimg${p.photo ? ' foto' : ''}"><img src="${esc(p.imgUrl || 'assets/piezas/' + p.img + '.webp')}" alt="${esc(p.name)}" loading="lazy" decoding="async" width="640" height="480">${p.brand ? `<span class="brandb">${esc(p.brand)}</span>` : ''}<span class="ill">${p.photo ? 'Foto real' : 'Imagen ilustrativa'}</span></div>
      <div class="pbody">
        <h3>${esc(p.name)}</h3>
        ${p.status ? `<p class="status">${esc(p.status)}</p>` : ''}
        ${p.compat ? `<p class="compat"><b>Compatible:</b> ${esc(p.compat)}</p>` : ''}
        ${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}
        <div class="pfoot">
          ${waNum ? `<a class="pill pill-wa" href="${waLink(p)}" target="_blank" rel="noopener"><svg><use href="#wa"/></svg>Consultar por WhatsApp</a>`
                  : `<button class="pill pill-wa" type="button" data-quote="${p.id}"><svg><use href="#wa"/></svg>Consultar por WhatsApp</button>`}
          ${p.src ? `<a class="src" href="${p.src}" target="_blank" rel="noopener" title="${esc(p.srcName || '')}">Ficha técnica</a>` : ''}
        </div>
      </div>
    </article>`).join('') : (state.cat && !PRESENT.has(state.cat) && !state.brand && !q
      ? `<div class="empty">Todavía no tenemos fotos de <b>${esc((CATS[state.cat] || '').toLowerCase())}</b> en el catálogo. Escríbenos y te decimos qué tenemos disponible. <a class="pill pill-wa" style="margin-top:1rem" href="https://wa.me/${waNum}?text=${encodeURIComponent('Hola, Inversiones Lusitana. Busco ' + (CATS[state.cat] || '').toLowerCase() + ' para mi máquina. ¿Qué tienen disponible?')}" target="_blank" rel="noopener"><svg><use href="#wa"/></svg>Consultar por WhatsApp</a><br><button class="chip" type="button" id="reset" style="margin-top:.8rem">Ver todas las piezas</button></div>`
      : `<div class="empty">No encontramos repuestos con esos filtros. Prueba con otro nombre o <button class="chip" type="button" id="reset">quita los filtros</button>.</div>`);
}
document.addEventListener('click', e => {
  const c = e.target.closest('.chip[data-k]');
  if (c) { state[c.dataset.k] = c.dataset.v; render(); return; }
  if (e.target.id === 'reset') { Object.assign(state, {brand:'',cat:'',q:''}); $('#q').value=''; render(); return; }
  const b = e.target.closest('[data-brand]');
  if (b) { e.preventDefault(); openCatalog({ brand:b.dataset.brand, cat:b.dataset.cat }); return; }
  const cat = e.target.closest('[data-catalog], a[href="#catalogo"]');
  if (cat) { e.preventDefault(); openCatalog({}); return; }
  const qb = e.target.closest('[data-quote]');
  if (qb) openQuote(qb.dataset.quote);
});
$('#modo').addEventListener('click', () => {
  const m = document.documentElement.dataset.modo === 'claro' ? 'oscuro' : 'claro';
  document.documentElement.dataset.modo = m;
  try { localStorage.setItem('modo', m); } catch (_) {}
});
$('#q').addEventListener('input', e => { state.q = e.target.value; render(); });

// Abre el catálogo con filtros. Lo usan las piezas de la portada.
// El catálogo es una página aparte: la máquina y el contacto se quedan en el inicio
const TITULO_INICIO = document.title;
function vista(catalogo) {
  const antes = document.body.classList.contains('en-catalogo');
  document.body.classList.toggle('en-catalogo', catalogo);
  $('#catalogo').hidden = !catalogo;
  document.title = catalogo ? 'Catálogo de repuestos para cafeteras · Inversiones Lusitana' : TITULO_INICIO;
  if (antes && !catalogo) dispatchEvent(new Event('resize'));
}
const ruta = hash => { try { history.pushState(null, '', hash || location.pathname + location.search); } catch (_) {} };
const salta = y => scrollTo({ top: y, behavior: 'instant' });
function openCatalog({ brand = '', cat = '' }) {
  Object.assign(state, { brand, cat, q:'' }); $('#q').value = ''; render();
  const name = Object.keys(HASH).find(k => HASH[k] === cat);
  const hash = '#' + (name || 'catalogo');
  vista(true);
  if (location.hash !== hash) ruta(hash);
  salta(0);
}
window.openCatalog = openCatalog;
// Catálogo en vivo: lo que el dueño publica en /admin.html. Si el servidor no responde, se usa la última copia guardada en este
// aparato (máx. 7 días) y, si no hay, assets/catalogo-respaldo.json. El catálogo incluido en la página ya no se usa (podía mostrar piezas ocultas).
(async () => {
  const BASE = 'https://asnzoseboxzazxsutrad.supabase.co/rest/v1/', KEY = 'sb_publishable_J96QntYWDtPooEI6hdkDcg_VKTGwx74';
  const get = async path => { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
    try { const r = await fetch(BASE + path, { headers: { apikey: KEY }, signal: ctl.signal }); if (!r.ok) throw 0; return await r.json(); } finally { clearTimeout(t); } };
  const COLS = 'id,nombre,descripcion,categoria,marca,compat,imagen,disponible,orden,ficha_url,ficha_nombre';
  let datos = null;
  try {
    const [categorias, productos] = await Promise.all([get('catalogo_categorias?select=clave,nombre,hash,orden&activa=eq.true&order=orden.asc'), get('catalogo_productos?select=' + COLS + '&publicado=eq.true&order=orden.asc,creado.asc')]);
    if (Array.isArray(categorias) && Array.isArray(productos)) { datos = { categorias, productos }; try { localStorage.setItem('lusitana-catalogo', JSON.stringify({ t: Date.now(), datos })); } catch (e) {} }
  } catch (e) {}
  if (!datos) { try { const c = JSON.parse(localStorage.getItem('lusitana-catalogo') || 'null'); if (c && c.datos && Date.now() - c.t < 6048e5) datos = c.datos; } catch (e) {} }
  if (!datos) { try { const r = await fetch('assets/catalogo-respaldo.json'); if (r.ok) datos = await r.json(); } catch (e) {} }
  if (!datos || !Array.isArray(datos.productos) || !Array.isArray(datos.categorias)) return;
  const lim = s => String(s || '').replace(/[<>"&]/g, '').trim();
  const url = u => /^https?:\/\//i.test(u || '') ? String(u).replace(/"/g, '%22').replace(/</g, '%3C').replace(/>/g, '%3E') : '';
  if (datos.categorias.length) {
    for (const k of Object.keys(CATS)) delete CATS[k]; for (const k of Object.keys(HASH)) delete HASH[k];
    datos.categorias.forEach(c => { if (/^[a-z0-9]+$/.test(c.clave) && /^[a-z0-9]+$/.test(c.hash)) { CATS[c.clave] = lim(c.nombre); HASH[c.hash] = c.clave; } });
  }
  CATALOG.length = 0;
  datos.productos.forEach(x => { if (CATS[x.categoria]) CATALOG.push({ id: String(x.id).replace(/[^\w-]/g, ''), brand: lim(x.marca) || undefined, cat: x.categoria, imgUrl: x.imagen || '', photo: 1,
    name: lim(x.nombre), note: lim(x.descripcion), compat: lim(x.compat) || undefined, src: url(x.ficha_url) || undefined, srcName: lim(x.ficha_nombre) || 'Fuente',
    status: x.disponible === false ? 'Agotado por ahora' : undefined }); });
  armarFiltros(); render();
})();
function irInicio(ancla) {
  vista(false); ruta(ancla ? '#' + ancla : '');
  salta(0);
  if (ancla) requestAnimationFrame(() => document.getElementById(ancla).scrollIntoView({ behavior: 'instant' }));
}
// Botón "atrás" del teléfono y enlaces directos
function segunRuta() {
  const h = location.hash.slice(1), esCatalogo = h === 'catalogo' || !!HASH[h];
  if (esCatalogo) { state.cat = HASH[h] || ''; render(); }
  vista(esCatalogo);
}
render(); segunRuta();
addEventListener('popstate', segunRuta);
addEventListener('hashchange', segunRuta);
document.addEventListener('click', e => {
  const a = e.target.closest('a.brand, a[href="#contacto"], [data-inicio]');
  if (!a) return;
  e.preventDefault();
  irInicio(a.getAttribute('href') === '#contacto' ? 'contacto' : '');
});

/* ===== Cotización por WhatsApp ===== */
let current = null, helpMode = false;
function message(){
  const model = $('#mModel').value.trim(), qty = Math.max(1, parseInt($('#mQty').value) || 1);
  if (!current && helpMode) return `Hola, Inversiones Lusitana. No sé qué repuesto necesito.\nMi cafetera: ${model || '(modelo)'}\nLes envío una foto de la pieza o de la placa de la máquina.`;
  if (!current) return `Hola, Inversiones Lusitana. Quiero consultar un repuesto para mi máquina de espresso.${model ? `\nMáquina: ${model}` : ''}\n¿Me pueden ayudar?`;
  return partMessage(current, qty, model);
}
function updateMsg(){
  const txt = message();
  $('#mMsg').textContent = txt;
  const act = $('#mActions');
  if (waNum) {
    $('#mStatus').textContent = '';
    act.innerHTML = `<a class="pill pill-copper" href="https://wa.me/${waNum}?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener"><svg><use href="#wa"/></svg>Enviar por WhatsApp</a>`;
  } else {
    $('#mStatus').innerHTML = '<span>Falta el número de WhatsApp de la tienda. Así llegará el mensaje cuando esté configurado.</span>';
    act.innerHTML = `<button class="pill pill-copper" type="button" id="mCopy">Copiar mensaje</button><button class="pill pill-ghost" type="button" id="mDone">Cerrar</button>`;
  }
}
function openQuote(id){
  helpMode = id === 'help';
  current = CATALOG.find(p => p.id === id) || null;
  $('#mRef').style.display = current ? 'flex' : 'none';
  if (current) $('#mRef').innerHTML = `<img src="${esc(current.imgUrl || 'assets/piezas/' + current.img + '.webp')}" alt=""><div><b>${esc(current.name)}</b><span>${current.brand ? esc(current.brand) : 'Repuesto de cafetera'}</span></div>`;
  $('#mTitle').textContent = 'Consultar por WhatsApp';
  $('#mQty').value = 1; $('#mQty').parentElement.hidden = helpMode; updateMsg();
  $('#modal').classList.add('open'); document.body.style.overflow = 'hidden';
  setTimeout(() => $('#mModel').focus({ preventScroll:true }), 50);
}
function closeQuote(){ $('#modal').classList.remove('open'); document.body.style.overflow = ''; }
$('#mModel').addEventListener('input', updateMsg); $('#mQty').addEventListener('input', updateMsg);
$('#mClose').onclick = closeQuote;
$('#modal').addEventListener('click', e => {
  if (e.target.id === 'modal' || e.target.id === 'mDone') closeQuote();
  if (e.target.id === 'mCopy') {
    const b = e.target;
    navigator.clipboard.writeText(message()).then(() => b.textContent = 'Copiado ✓', () => b.textContent = 'Selecciona y copia el texto');
    setTimeout(() => b.textContent = 'Copiar mensaje', 2200);
  }
});
addEventListener('keydown', e => { if (e.key === 'Escape') closeQuote(); });
// El logo grande del bloque de contacto se descarga solo al acercarse a él (el atributo loading="lazy" no es fiable con transformaciones 3D)
{
  const cargar = img => { img.src = img.dataset.src; img.removeAttribute('data-src'); };
  const lazies = document.querySelectorAll('img[data-src]');
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { cargar(e.target); io.unobserve(e.target); } }), { rootMargin: '600px 0px' });
    lazies.forEach(i => io.observe(i));
  } else lazies.forEach(cargar);
}
// Las monedas giratorias del logo solo se animan mientras se ven (ahorra batería y trabajo de la tarjeta gráfica)
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('pausa', !e.isIntersecting)), { rootMargin: '80px' });
  document.querySelectorAll('.moneda3d').forEach(m => io.observe(m));
}
