// Prueba de extremo a extremo en pantalla de móvil (necesita Playwright).
// Uso: python3 -m http.server -d club 8765 &   y luego   node club/test/e2e.cjs   (BASE=... para otra URL)
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const SHOTS = process.env.SHOTS || require('node:os').tmpdir();
const ok = (m) => console.log('  ✓', m);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2, locale: 'es-VE' });
  const problems = [];
  const watch = (p, name) => {
    p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${name} ${m.type()}: ${m.text()}`); });
    p.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  };
  const phone = await ctx.newPage(); watch(phone, 'cliente');
  const staff = await ctx.newPage(); watch(staff, 'personal');

  // ---- helpers ----
  const shot = (p, name) => p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const settle = async () => { await staff.waitForSelector('body:not(.cooling)', { timeout: 5000 }); };
  const confirmAll = async () => {          // acepta los diálogos que aparezcan (compra repetida, confirmaciones)
    for (let i = 0; i < 4; i++) {
      await sleep(180);
      if (await staff.locator('.dialog').count() === 0) return;
      await staff.click('.dialog [data-r="1"]');
    }
  };
  const press = async (program, act) => { await settle(); await staff.click(`.prog[data-program=${program}] [data-act=${act}]`); await confirmAll(); };
  const on = (program) => staff.locator(`.prog[data-program=${program}] .slot.on`).count();
  const waitOn = async (program, n) => {
    try { await staff.waitForFunction(([p, k]) => document.querySelectorAll(`.prog[data-program=${p}] .slot.on`).length === k, [program, n], { timeout: 5000 }); }
    catch (e) {
      const d = await staff.evaluate((p) => ({
        toast: document.querySelector('.toast')?.textContent, dialog: document.querySelector('.dialog')?.textContent?.slice(0, 120),
        cooling: document.body.className, on: document.querySelectorAll(`.prog[data-program=${p}] .slot.on`).length,
        checked: document.querySelector('#valid-mec')?.checked, btn: document.querySelector('.prog.mecanicos [data-act]')?.outerHTML?.slice(0, 120),
      }), program);
      console.error('DIAGNÓSTICO esperando', program, n, JSON.stringify(d)); throw e;
    }
  };
  let mecN = 0;                                  // Mecánicos pide el comprobante de cada compra
  const buyMec = async () => { await settle(); await staff.check('#valid-mec'); await staff.fill('#f-ticket', `M-${++mecN}`); await press('mecanicos', 'purchase'); };
  const openCustomer = async (code) => { await staff.fill('#f-code', code); await staff.click('#lookup button[type=submit]'); await staff.waitForSelector('.client'); };
  const phoneShows = async () => { await phone.bringToFront(); await phone.waitForSelector('.placa'); };

  console.log('1. Alta del cliente');
  await phone.goto(BASE); await phone.waitForSelector('#signup');
  assert.match(await phone.textContent('.mech-hint'), /Club Mecánicos/);
  await phone.fill('#f-name', 'Carlos Rivas'); await phone.fill('#f-business', 'Taller Rivas Espresso');
  await phone.fill('#f-phone', '0414 123 4567'); await phone.check('#f-consent');
  await phone.dblclick('button[type=submit]');                       // doble pulsación en el alta
  await phone.waitForSelector('.placa');
  const code = (await phone.textContent('#code')).trim();
  assert.match(code, /^LUS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(await phone.locator('.slot').count(), 10, 'Habituales: diez espacios');
  assert.equal(await phone.locator('.tabs').count(), 0, 'sin acceso de mecánico no hay pestañas');
  assert.match(await phone.textContent('.placa-head'), /Club Clientes Habituales/);
  const dbCount = await phone.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lusitana-club:v1:db')).customers).length);
  assert.equal(dbCount, 1, 'la doble pulsación en el alta no crea dos tarjetas');
  await shot(phone, '01-habituales-vacia'); ok('tarjeta Habituales con 10 espacios, sin tarjeta de mecánico, alta sin duplicar');

  console.log('2. Personal: PIN, búsqueda y activación de mecánico');
  await staff.goto(BASE + '#personal'); await staff.waitForSelector('#login');
  await staff.fill('#f-pin', '0000'); await staff.click('button[type=submit]');
  assert.match(await staff.textContent('#e-pin'), /incorrecto/);
  await staff.fill('#f-pin', '1234'); await staff.click('button[type=submit]'); await staff.waitForSelector('#lookup');
  await openCustomer(code.toLowerCase().replaceAll('-', ' '));
  assert.match(await staff.textContent('.prog.mecanicos.off'), /no tiene la tarjeta de mecánico/);
  const wa = await staff.getAttribute('.client a[href*="wa.me"]', 'href');
  assert.ok(wa.includes('wa.me/584141234567') && decodeURIComponent(wa).includes(code), 'reenvío del código por WhatsApp al número registrado');
  await shot(staff, '02-personal-sin-mecanico');
  await press('mecanicos', 'activate'); await staff.waitForSelector('.prog.mecanicos:not(.off)');
  ok('activación de mecánico por el personal; enlace de WhatsApp con el código');

  console.log('3. La tarjeta de mecánicos aparece en el teléfono');
  await phoneShows();
  await phone.waitForSelector('.tabs.two', { timeout: 5000 });
  assert.match(await phone.textContent('.placa-head'), /Club Mecánicos/);
  assert.equal(await phone.locator('.slot').count(), 5, 'Mecánicos: cinco espacios');
  await shot(phone, '03-mecanicos-vacia'); ok('aparece sola, con cinco espacios');

  console.log('4. Mecánicos: la compra debe incluir repuestos; cinco sellos');
  await staff.bringToFront(); await settle();
  assert.equal(await staff.locator('.prog.mecanicos [data-act=purchase]').isDisabled(), true, 'sin confirmar repuestos no se puede sumar');
  for (let i = 1; i <= 5; i++) { await buyMec(); await waitOn('mecanicos', i); }
  assert.equal(await staff.locator('.prog.mecanicos [data-act=purchase]').count(), 0, 'completa: ya no se suma, solo se entrega');
  await shot(staff, '04-personal-mecanicos-5');
  await phoneShows(); await phone.waitForFunction(() => document.querySelectorAll('.slot.on').length === 5, null, { timeout: 5000 });
  assert.equal((await phone.textContent('.placa .status')).trim(), 'En tu próxima compra de repuestos te regalamos 5 empacaduras de portafiltro');
  await sleep(1500); await shot(phone, '05-mecanicos-premio'); ok('mensaje exacto del premio con los cinco sellos');

  console.log('5. Sexta compra: entrega de empacaduras, reinicio y no suma');
  await staff.bringToFront(); await settle();
  assert.equal(await staff.locator('.prog.mecanicos [data-act=redeem]').isDisabled(), true, 'el canje exige confirmar que es compra válida');
  await staff.check('#valid-mec');
  await staff.check('input[name=gift-ref][value="EJEMPLO-1"]');
  assert.equal(await staff.locator('.prog.mecanicos [data-act=redeem]').isDisabled(), true, 'sin comprobante no se entrega');
  await staff.fill('#f-ticket', 'REDIM-6');
  await press('mecanicos', 'redeem'); await waitOn('mecanicos', 0);
  assert.match(await staff.textContent('.prog.mecanicos'), /Entrega de 5 empacaduras · EJEMPLO-1/);
  assert.equal(await on('mecanicos'), 0, 'ciclo nuevo en cero: la sexta compra no suma');
  await phoneShows(); await phone.waitForFunction(() => document.querySelectorAll('.slot.on').length === 0, null, { timeout: 5000 });
  assert.match(await phone.textContent('.reward'), /Premios recibidos: 1/);
  await shot(phone, '06-mecanicos-reiniciada');
  // repetir el comprobante del canje no suma un sello al ciclo siguiente
  await staff.bringToFront(); await settle();
  await staff.check('#valid-mec'); await staff.fill('#f-ticket', 'redim-6'); await press('mecanicos', 'purchase');
  await staff.waitForSelector('.toast');
  assert.match(await staff.textContent('.toast'), /ya se registró/);
  assert.equal(await on('mecanicos'), 0, 'el comprobante del canje no suma al ciclo nuevo');
  assert.equal(await staff.inputValue('#f-ticket'), 'redim-6', 'lo escrito no se pierde tras el rechazo');
  await buyMec(); await waitOn('mecanicos', 1);   // la séptima compra (con otro comprobante) es el primer sello del ciclo nuevo
  ok('canje en la sexta compra; tarjeta en cero; el comprobante del canje no se reutiliza; la séptima compra es el sello 1');

  console.log('6. Habituales: diez sellos y café en la décima');
  for (let i = 1; i <= 9; i++) { await press('habituales', 'purchase'); await waitOn('habituales', i); }
  assert.equal(await staff.locator('.prog.habituales.ready').count(), 0, 'con nueve sellos todavía no hay café');
  await press('habituales', 'purchase'); await waitOn('habituales', 10);
  await staff.waitForSelector('.prog.habituales.ready');
  assert.match(await staff.textContent('.prog.habituales'), /Entregar el café/);
  assert.equal(await staff.locator('.prog.habituales [data-wait]').count(), 0, 'no se exige otro día natural');
  assert.equal(await staff.locator('.prog.habituales [data-act=redeem]').isDisabled(), true, 'sin un comprobante distinto no se entrega el café');
  assert.equal(await staff.locator('.prog.habituales [data-act=purchase]').count(), 0, 'con el café pendiente no se suman sellos');
  await shot(staff, '07-personal-cafe-listo');
  await phoneShows();
  await phone.click('[data-program=habituales]');
  await phone.waitForFunction(() => document.querySelectorAll('.slot.on').length === 10, null, { timeout: 5000 });
  assert.match(await phone.textContent('.placa .status'), /Café gratis desbloqueado/);
  await sleep(1500); await shot(phone, '08-habituales-cafe');
  ok('la décima compra habilita el café al instante, en el panel y en el teléfono');

  console.log('7. Café pendiente: se conserva');
  await phone.reload(); await phone.waitForSelector('.placa');
  await phone.click('[data-program=habituales]');
  assert.match(await phone.textContent('.reward'), /Regalo pendiente/);
  await staff.reload(); await staff.waitForSelector('#lookup'); await openCustomer(code);
  assert.equal(await staff.locator('.prog.habituales.ready').count(), 1);
  ok('tras recargar ambas pantallas el premio sigue disponible');

  console.log('8. Undécima compra: entrega del café aunque sea el mismo día, con un comprobante distinto');
  // Sin comprobante no se entrega: ni siquiera forzando el botón.
  await staff.evaluate(() => { document.querySelector('.prog.habituales [data-act=redeem]').disabled = false; });
  await staff.click('.prog.habituales [data-act=redeem]'); await confirmAll();
  await staff.waitForSelector('.toast.bad');
  assert.match(await staff.textContent('.toast.bad'), /comprobante/);
  assert.equal(await on('habituales'), 10, 'el intento sin comprobante no cambió nada');
  // Con uno distinto y válido, el mismo día: se entrega y la tarjeta vuelve a cero.
  await staff.fill('#f-ticket', 'cafe-11');
  assert.equal(await staff.locator('.prog.habituales [data-act=redeem]').isDisabled(), false);
  await press('habituales', 'redeem'); await waitOn('habituales', 0);
  assert.equal(await staff.locator('.prog.habituales.ready').count(), 0);
  // El comprobante del café no se reutiliza: ni suma sello ni entrega otro premio.
  await settle(); await staff.fill('#f-ticket', 'CAFE-11'); await press('habituales', 'purchase');
  await staff.waitForSelector('.toast.bad'); assert.match(await staff.textContent('.toast.bad'), /ya se registró/);
  assert.equal(await on('habituales'), 0, 'el comprobante del café no suma sello al ciclo nuevo');
  assert.equal(await on('mecanicos'), 1, 'la tarjeta de mecánicos no se toca');
  await phoneShows(); await phone.click('[data-program=habituales]');
  await phone.waitForFunction(() => document.querySelectorAll('.slot.on').length === 0, null, { timeout: 5000 });
  assert.match(await phone.textContent('.history'), /Café entregado/);
  await staff.bringToFront(); await settle(); await staff.fill('#f-ticket', 'sello-nuevo-1');
  await press('habituales', 'purchase'); await waitOn('habituales', 1);
  ok('café entregado, Habituales en cero, Mecánicos intacta, el ciclo nuevo empieza en 1');

  console.log('9. Doble pulsación y reintentos');
  await settle();
  const before = await on('habituales');
  // doble pulsación sin depender de dónde cae el segundo toque (puede caer sobre el fondo del aviso y cancelarlo)
  await staff.evaluate(() => { const b = document.querySelector('.prog.habituales [data-act=purchase]'); b.click(); b.click(); });
  await confirmAll(); await sleep(1200);
  assert.equal(await on('habituales'), before + 1, 'doble pulsación = un solo sello');
  const replay = await staff.evaluate(async (c) => {
    const { store } = await import('./js/store-local.js');
    const a = await store.addEvent(c, { program: 'habituales', type: 'purchase', opId: 'reintento-1' });
    const b = await store.addEvent(c, { program: 'habituales', type: 'purchase', opId: 'reintento-1' });
    const k = await store.getCustomer(c);
    return { first: a.duplicate, second: b.duplicate, events: k.events.filter((e) => e.id === 'reintento-1').length };
  }, code);
  assert.deepEqual(replay, { first: false, second: true, events: 1 });
  ok('doble pulsación = un sello; el mismo identificador repetido no duplica nada');

  console.log('10. Cambio de teléfono: recuperar con el código');
  const db = await phone.evaluate(() => localStorage.getItem('lusitana-club:v1:db'));
  const ctx2 = await browser.newContext({ ...devices['Pixel 7'], locale: 'es-VE' });
  await ctx2.addInitScript((d) => { if (!localStorage.getItem('lusitana-club:v1:db')) localStorage.setItem('lusitana-club:v1:db', d); }, db);
  const phone2 = await ctx2.newPage(); watch(phone2, 'teléfono nuevo');
  await phone2.goto(BASE); await phone2.waitForSelector('#signup');           // teléfono nuevo: sin tarjeta guardada
  await phone2.click('#restore'); await phone2.fill('#f-code', 'zzz'); await phone2.click('button[type=submit]');
  assert.match(await phone2.textContent('#e-code'), /No encontramos/);
  await phone2.fill('#f-code', code.toLowerCase()); await phone2.click('button[type=submit]');
  await phone2.waitForSelector('.placa'); await phone2.waitForSelector('.tabs.two');
  assert.match(await phone2.textContent('.placa-head'), /Club Mecánicos/, 'vuelve con la tarjeta de mecánico');
  assert.equal(await phone2.locator('.slot.on').count(), 1, 'y con su progreso');
  await shot(phone2, '09-recuperada-android');
  // teléfono repetido en un alta nueva
  await phone.bringToFront(); await phone.click('#other'); await phone.click('.dialog [data-r="1"]'); await phone.waitForSelector('#signup');
  await phone.fill('#f-name', 'Otro'); await phone.fill('#f-business', 'Otro taller'); await phone.fill('#f-phone', '04141234567'); await phone.check('#f-consent');
  await phone.click('button[type=submit]'); await phone.waitForSelector('#restore-form');
  assert.match(await phone.textContent('.notice'), /Ya hay una tarjeta/);
  ok('recuperación con el código (en demo se simula copiando los datos al teléfono nuevo); un teléfono repetido lleva a recuperar');

  console.log('11. Acceso de mecánico: desactivar oculta la tarjeta y conserva el progreso');
  await phone.bringToFront();                                  // el teléfono original recupera su tarjeta con el código
  await phone.fill('#f-code', code); await phone.click('#restore-form button[type=submit]'); await phone.waitForSelector('.tabs.two');
  await staff.bringToFront(); await staff.reload(); await staff.waitForSelector('#lookup'); await openCustomer(code);
  await press('mecanicos', 'deactivate'); await staff.waitForSelector('.prog.mecanicos.off');
  await phone.bringToFront(); await phone.reload(); await phone.waitForSelector('.placa');
  assert.equal(await phone.locator('.tabs').count(), 0, 'sin acceso no se ve la tarjeta de mecánicos');
  await staff.bringToFront(); await press('mecanicos', 'activate'); await staff.waitForSelector('.prog.mecanicos:not(.off)');
  assert.equal(await on('mecanicos'), 1, 'al reactivar vuelve con su sello');
  ok('desactivar oculta la tarjeta; reactivar conserva los sellos');

  console.log('12. Ajustes: referencias de empacaduras');
  await staff.click('[data-tab=ajustes]');
  await staff.fill('#f-refs', 'EMP-A | Empacadura A\nemp-a | repetida');
  await staff.click('#cfg button[type=submit]');
  assert.match(await staff.textContent('#e-mecanicos-refs'), /repetida/);
  await staff.fill('#f-refs', 'EMP-A | Empacadura A\nEMP-B | Empacadura B');
  await staff.fill('#f-hgoal', '1'); await staff.click('#cfg button[type=submit]');
  assert.match(await staff.textContent('#e-habituales-goal'), /entre 2 y 20/);
  await staff.fill('#f-hgoal', '10'); await staff.click('#cfg button[type=submit]'); await staff.waitForSelector('.toast');
  await staff.click('[data-tab=registrar]'); await staff.waitForSelector('#lookup'); await openCustomer(code);
  await shot(staff, '10-personal-ajustes-aplicados');
  for (let i = 2; i <= 5; i++) { await buyMec(); await waitOn('mecanicos', i); }
  await settle();
  assert.deepEqual(await staff.locator('#gift-ref .pick b').allTextContents(), ['EMP-A', 'EMP-B']);
  // sin referencias no se puede entregar
  await staff.click('[data-tab=ajustes]'); await staff.fill('#f-refs', ''); await staff.click('#cfg button[type=submit]'); await staff.waitForSelector('.toast');
  await staff.click('[data-tab=registrar]'); await staff.waitForSelector('#lookup'); await openCustomer(code);
  await staff.check('#valid-mec');
  assert.equal(await staff.locator('.prog.mecanicos [data-act=redeem]').isDisabled(), true);
  assert.match(await staff.textContent('.prog.mecanicos .warn'), /Agrega las referencias/);
  ok('las referencias se editan, se validan y se ofrecen al entregar; sin ellas no hay entrega');

  console.log('13. Datos de la demo anterior (un solo club) siguen funcionando');
  const ctx3 = await browser.newContext({ ...devices['iPhone 13'], locale: 'es-VE' });
  await ctx3.addInitScript(() => {
    if (localStorage.getItem('lusitana-club:v1:db')) return;
    const code = 'LUS-AAAA-BBBB'.replace('AAAA', 'ABCD').replace('BBBB', 'EFGH');
    localStorage.setItem('lusitana-club:v1:db', JSON.stringify({
      v: 1, config: { goal: 8, reward: 'viejo' },
      customers: { [code]: { code, name: 'Cliente Antiguo', business: 'Taller Viejo', phone: '04125550000', createdAt: 1,
        events: [1, 2, 3].map((n) => ({ id: `e${n}`, type: 'purchase', ts: n * 1000, note: '' })) } },
    }));
    localStorage.setItem('lusitana-club:v1:mi-tarjeta', JSON.stringify({ code, seen: 3 }));   // formato anterior: seen era un número
  });
  const old = await ctx3.newPage(); watch(old, 'datos anteriores');
  await old.goto(BASE); await old.waitForSelector('.placa');
  assert.match(await old.textContent('.titular'), /Cliente Antiguo/);
  assert.equal(await old.locator('.slot').count(), 10);
  assert.equal(await old.locator('.slot.on').count(), 3, 'conserva sus tres compras');
  assert.equal(await old.locator('.tabs').count(), 0);
  ok('la tarjeta antigua abre en Habituales con su progreso');

  console.log('\nE2E OK. código de prueba:', code);
  console.log(problems.length ? 'PROBLEMAS:\n' + [...new Set(problems)].join('\n') : 'Sin errores de consola');
  await browser.close();
  if (problems.length) process.exit(2);
})().catch((e) => { console.error('FALLO', e); process.exit(1); });
