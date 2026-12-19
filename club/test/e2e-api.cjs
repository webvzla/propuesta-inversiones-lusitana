// Prueba de extremo a extremo con SERVIDOR: dos (y más) navegadores independientes, cada uno con su propio
// almacenamiento, como dos teléfonos distintos. Un navegador hace de cliente (iPhone 13), otro del
// personal (Pixel 7). Detrás hay Postgres real + PostgREST; las cuentas las imita la pasarela de pruebas.
//
//   PGRST_BIN=/ruta/postgrest SHOTS=/carpeta node test/e2e-api.cjs
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const SHOTS = process.env.SHOTS || require('node:os').tmpdir();
const ok = (m) => console.log('  ✓', m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const { startStack, ACCOUNTS } = await import('./db/stack.mjs');
  const stack = await startStack();
  const BASE = `${stack.origin}/`;
  const browser = await chromium.launch();
  const problems = [];
  const watch = (p, name) => {
    p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/Failed to load resource|ERR_/.test(m.text())) problems.push(`${name} ${m.type()}: ${m.text()}`); });
    p.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  };
  const newPhone = async (name, device = 'iPhone 13') => {
    const ctx = await browser.newContext({ ...devices[device], deviceScaleFactor: 2, locale: 'es-VE' });
    const page = await ctx.newPage(); watch(page, name); return { ctx, page };
  };
  const phone = await newPhone('cliente', 'iPhone 13');   // teléfono del cliente
  const counter = await newPhone('mostrador', 'Pixel 7'); // teléfono/tablet del mostrador
  const P = phone.page, S = counter.page;
  const clientBodies = [];                       // todo lo que el servidor le responde al teléfono del cliente
  P.on('response', async (r) => { if (r.url().includes('/rest/v1/rpc/')) { try { clientBodies.push({ fn: r.url().split('/').pop(), body: await r.text() }); } catch { /* respuesta descartada */ } } });

  const shot = (p, name) => p.screenshot({ path: `${SHOTS}/api-${name}.png`, fullPage: true });
  const settle = async (p = S) => { await p.waitForSelector('body:not(.cooling)', { timeout: 5000 }); };
  const confirmAll = async (p = S) => {
    for (let i = 0; i < 4; i++) { await sleep(180); if (await p.locator('.dialog').count() === 0) return; await p.click('.dialog [data-r="1"]'); }
  };
  const press = async (program, act, p = S) => { await settle(p); await p.click(`.prog[data-program=${program}] [data-act=${act}]`); await confirmAll(p); };
  const waitOn = (program, n, p = S) => p.waitForFunction(([pr, k]) => document.querySelectorAll(`.prog[data-program=${pr}] .slot.on`).length === k, [program, n], { timeout: 6000 });
  const login = async (p, who) => {
    await p.goto(`${BASE}#personal`); await p.waitForSelector('#login');
    await p.fill('#f-email', who.email); await p.fill('#f-pass', who.password); await p.click('#login button[type=submit]');
  };
  // Escribe y espera a que el valor siga ahí: la ficha recién abierta puede terminar de dibujarse un instante después.
  const fillStable = async (p, sel, val) => {
    for (let i = 0; i < 10; i++) {
      await p.fill(sel, val); await sleep(350);
      if ((await p.inputValue(sel)) === val) { await sleep(350); if ((await p.inputValue(sel)) === val) return; }
    }
    throw new Error(`no se pudo escribir ${sel}`);
  };
  const openCustomer = async (code) => { await S.fill('#f-code', code); await S.click('#lookup button[type=submit]'); await S.waitForSelector('.client'); };
  const cardStamps = async (program) => { // lo que ve el cliente: recarga la página (abrir de nuevo) y cuenta
    await P.reload(); await P.waitForSelector('.placa');
    if (program === 'mecanicos') { await P.click('.tabs [data-program=mecanicos]'); await P.waitForSelector('.placa.mec'); }
    return P.locator('.slot.on').count();
  };
  const dbCount = async (code, program, type) => (await stack.pool.query('select count(*)::int n from club.events where code = $1 and program = $2 and type = $3', [code, program, type])).rows[0].n;
  let mecN = 0;                                  // Mecánicos pide el comprobante de cada compra
  const buyMec = async () => { await settle(); await S.check('#valid-mec'); await S.fill('#f-ticket', `MEC-${++mecN}`); await press('mecanicos', 'purchase'); };

  try {
    console.log('1. Acceso del personal: cuentas reales validadas en el servidor');
    await login(S, { email: ACCOUNTS.staff.email, password: 'mala' });
    await S.waitForSelector('#e-login:not(:empty)');
    ok('contraseña incorrecta: no entra');
    await login(S, ACCOUNTS.stranger); await S.waitForSelector('#e-login:not(:empty)');
    assert.match(await S.textContent('#e-login'), /no tiene acceso|incorrectos/);
    ok('cuenta válida pero que no es del personal: no entra');
    await login(S, ACCOUNTS.retired); await S.waitForSelector('#e-login:not(:empty)');
    ok('personal dado de baja: no entra');
    await login(S, ACCOUNTS.staff); await S.waitForSelector('#lookup');
    ok('personal autorizado: entra al panel');
    await S.reload(); await S.waitForSelector('#lookup');
    ok('la sesión del personal sobrevive a recargar la página');

    console.log('2. Alta del cliente en su teléfono (sin cuenta de Claude, sin instalar nada)');
    await P.goto(BASE); await P.waitForSelector('#signup');
    await P.fill('#f-name', 'Carlos Rivas'); await P.fill('#f-business', 'Taller Rivas Espresso');
    await P.fill('#f-phone', '0414 123 4567'); await P.check('#f-consent');
    await P.dblclick('button[type=submit]');
    await P.waitForSelector('.placa');
    const code = (await P.textContent('#code')).trim();
    assert.match(code, /^LUS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal((await stack.pool.query('select count(*)::int n from club.customers')).rows[0].n, 1, 'doble pulsación en el alta: una sola tarjeta');
    assert.equal(await P.locator('.slot').count(), 10);
    assert.equal(await P.locator('.tabs').count(), 0, 'sin acceso de mecánico no hay pestaña de mecánicos');
    await shot(P, '01-tarjeta-nueva');
    ok(`tarjeta ${code} creada en el servidor, una sola aunque se pulse dos veces`);

    console.log('3. Un sello registrado en el panel aparece en la tarjeta del cliente');
    await openCustomer(code);
    assert.match(await S.textContent('.client header'), /Carlos Rivas/);
    await press('habituales', 'purchase'); await waitOn('habituales', 1);
    assert.equal(await cardStamps('habituales'), 1);
    ok('el cliente abre/actualiza la tarjeta y ve 1 sello (dos navegadores distintos)');
    await P.bringToFront(); await S.bringToFront();
    await press('habituales', 'purchase'); await waitOn('habituales', 2);
    await P.evaluate(() => dispatchEvent(new Event('focus'))); // la tarjeta se actualiza sola al volver a verla
    await P.waitForFunction(() => document.querySelectorAll('.slot.on').length === 2, null, { timeout: 5000 });
    ok('la tarjeta abierta se actualiza sola (2 sellos) sin recargar');
    await shot(S, '02-panel-cliente');

    console.log('4. Doble pulsación y respuesta perdida: no se duplica nada en la base de datos');
    await settle();
    const before = await dbCount(code, 'habituales', 'purchase');
    await S.dblclick(`.prog[data-program=habituales] [data-act=purchase]`);
    await confirmAll(); await sleep(1200);
    assert.equal(await dbCount(code, 'habituales', 'purchase'), before + 1, 'doble toque = un solo sello');
    ok('doble toque: un solo sello');
    let drop = true;
    await S.route('**/rest/v1/rpc/club_add_event', async (route) => {
      if (drop) { drop = false; await route.fetch(); await route.abort('connectionreset'); } else await route.continue();
    });
    const b2 = await dbCount(code, 'habituales', 'purchase');
    await settle(); await S.click(`.prog[data-program=habituales] [data-act=purchase]`); await confirmAll();
    await S.waitForSelector('.toast.bad, .toast');
    await sleep(1200); await settle();
    assert.equal(await dbCount(code, 'habituales', 'purchase'), b2 + 1, 'el servidor lo guardó aunque la respuesta se perdió');
    await S.click(`.prog[data-program=habituales] [data-act=purchase]`); await confirmAll(); // reintento del mismo botón
    await sleep(1200);
    assert.equal(await dbCount(code, 'habituales', 'purchase'), b2 + 1, 'el reintento con el mismo identificador no suma otro sello');
    await S.unroute('**/rest/v1/rpc/club_add_event');
    const sent = stack.log.filter((l) => l.fn === 'club_add_event').slice(-2).map((l) => JSON.parse(l.req).p_op);
    assert.equal(sent.length, 2); assert.equal(sent[0], sent[1], 'el reintento reutiliza el identificador de la acción');
    ok('la respuesta se pierde, el personal reintenta: el sello no se duplica');
    const { rows: dupes } = await stack.pool.query('select id, count(*) from club.events group by code, id having count(*) > 1');
    assert.equal(dupes.length, 0);
    const habNow = await dbCount(code, 'habituales', 'purchase');

    console.log('5. Club Habituales: décima compra → café; entrega → tarjeta a cero');
    for (let i = habNow; i < 10; i++) { await settle(); if (i === 9) await fillStable(S, '#f-ticket', 'SELLO-10'); await press('habituales', 'purchase'); await waitOn('habituales', i + 1); }
    assert.equal(await S.locator('.prog[data-program=habituales] [data-act=purchase]').count(), 0, 'con el premio pendiente no se puede sumar');
    assert.equal(await cardStamps('habituales'), 10);
    assert.match(await P.textContent('.status'), /Café gratis desbloqueado/);
    await shot(P, '03-cafe-disponible');
    ok('décima compra: el cliente ve «Café gratis desbloqueado» al abrir la tarjeta');
    // el décimo sello desbloquea el café; la undécima compra lo entrega, también el mismo día, con un comprobante distinto
    assert.equal(await S.locator('.prog[data-program=habituales] [data-wait]').count(), 0, 'no se exige otro día natural');
    assert.equal(await S.locator('.prog[data-program=habituales] [data-act=redeem]').isDisabled(), true, 'sin comprobante el botón del café está apagado');
    const tenthTicket = (await stack.pool.query("select ticket from club.events where code = $1 and program = 'habituales' and type = 'purchase' and ticket is not null order by seq desc limit 1", [code])).rows[0]?.ticket;
    ok('décimo sello: el café queda disponible y el botón de entrega pide el comprobante de la undécima compra');
    // el comprobante del último sello no sirve; el servidor también lo rechaza si se fuerza el botón
    assert.equal(tenthTicket, 'SELLO-10');
    {
      await fillStable(S, '#f-ticket', tenthTicket);
      await S.evaluate(() => { document.querySelector('.prog[data-program=habituales] [data-act=redeem]').disabled = false; });
      await S.click('.prog[data-program=habituales] [data-act=redeem]'); await confirmAll();
      await S.waitForSelector('.toast.bad');
      assert.match(await S.textContent('.toast.bad'), /ya se registró/);
      assert.equal(await dbCount(code, 'habituales', 'redeem'), 0, 'repetir un comprobante no entrega el café');
      ok('el mismo comprobante de un sello anterior se rechaza al entregar el café');
    }
    // sin comprobante, forzando el botón: el servidor lo rechaza
    await fillStable(S, '#f-ticket', '');
    await S.evaluate(() => { document.querySelector('.prog[data-program=habituales] [data-act=redeem]').disabled = false; });
    await S.click('.prog[data-program=habituales] [data-act=redeem]'); await confirmAll();
    await sleep(600);
    assert.equal(await dbCount(code, 'habituales', 'redeem'), 0, 'sin comprobante no se entrega el café');
    assert.equal(await cardStamps('habituales'), 10, 'el café sigue pendiente');
    ok('sin comprobante, ni forzando el botón se entrega el café');
    // con uno distinto y válido: se entrega ahora mismo, la compra se gasta en el café y la tarjeta vuelve a cero
    await S.reload(); await S.waitForSelector('#lookup'); await openCustomer(code);
    await settle(); await fillStable(S, '#f-ticket', 'CAFE-11-UNICO');
    await press('habituales', 'redeem'); await waitOn('habituales', 0);
    const cafe = (await stack.pool.query("select consumed_purchase, after_stamps, ticket from club.events where code = $1 and type = 'redeem' and program = 'habituales'", [code])).rows;
    assert.deepEqual(cafe, [{ consumed_purchase: true, after_stamps: 0, ticket: 'CAFE-11-UNICO' }], 'la undécima compra se gastó en el café');
    assert.equal(await cardStamps('habituales'), 0);
    assert.equal(await dbCount(code, 'habituales', 'redeem'), 1);
    ok('café entregado en la undécima compra, el mismo día y con comprobante distinto: la tarjeta del cliente vuelve a cero');
    // repetir el comprobante del café: ni otro café ni sello en el ciclo nuevo
    await settle(); await fillStable(S, '#f-ticket', 'cafe-11-unico'); await press('habituales', 'purchase');
    await S.waitForSelector('.toast.bad'); assert.match(await S.textContent('.toast.bad'), /ya se registró/);
    assert.equal(await dbCount(code, 'habituales', 'purchase'), 10, 'el comprobante del café no suma un sello al ciclo nuevo');
    assert.equal(await cardStamps('habituales'), 0);
    ok('repetir el comprobante del café no suma sello ni entrega otro premio');

    console.log('6. Club Mecánicos: solo con acceso; ajustes solo del administrador');
    await S.click('[data-tab=ajustes]'); await S.waitForSelector('#cfg');
    assert.equal(await S.locator('#f-refs').isDisabled(), true, 'el personal normal no edita los ajustes');
    ok('el personal normal ve los ajustes en solo lectura');
    // el administrador entra en otro navegador y define las referencias de empacaduras
    const boss = await newPhone('jefa', 'Pixel 7'); const B = boss.page;
    await login(B, ACCOUNTS.admin); await B.waitForSelector('#lookup');
    await B.click('[data-tab=ajustes]'); await B.waitForSelector('#cfg');
    await B.fill('#f-refs', 'EMP-GR-01 | Empacadura portafiltro grupo\nEMP-GR-02 | Empacadura portafiltro 58 mm');
    await B.click('#cfg button[type=submit]'); await B.waitForSelector('.toast');
    assert.deepEqual((await stack.pool.query('select ref from club.authorized_refs order by pos')).rows.map((r) => r.ref), ['EMP-GR-01', 'EMP-GR-02']);
    ok('el administrador guarda las referencias autorizadas');
    await boss.ctx.close();

    await S.click('[data-tab=registrar]'); await openCustomer(code);
    await press('mecanicos', 'activate');
    await S.waitForSelector('.prog[data-program=mecanicos] [data-act=purchase]');
    await P.reload(); await P.waitForSelector('.tabs [data-program=mecanicos]');
    ok('al activar al mecánico, su teléfono muestra la pestaña Mecánicos');
    for (let i = 1; i <= 5; i++) { await buyMec(); await waitOn('mecanicos', i); }
    assert.equal(await cardStamps('mecanicos'), 5);
    assert.equal((await P.textContent('.status')).trim(), 'En tu próxima compra de repuestos te regalamos 5 empacaduras de portafiltro');
    await shot(P, '04-mecanicos-completa');
    ok('5 sellos: el teléfono muestra el mensaje exacto del regalo');
    await settle(); await S.check('#valid-mec'); await S.check('input[name=gift-ref][value="EMP-GR-02"]');
    await S.fill('#f-ticket', 'CANJE-6');
    await press('mecanicos', 'redeem'); await waitOn('mecanicos', 0);
    assert.equal(await cardStamps('mecanicos'), 0);
    const redeem = (await stack.pool.query("select * from club.events where code = $1 and type = 'redeem' and program = 'mecanicos'", [code])).rows;
    assert.equal(redeem.length, 1);
    assert.deepEqual([redeem[0].gift_qty, redeem[0].gift_ref, redeem[0].consumed_purchase, redeem[0].after_stamps, redeem[0].ticket], [5, 'EMP-GR-02', true, 0, 'CANJE-6']);
    ok('sexta compra: entrega registrada en el servidor y la tarjeta vuelve a cero');
    const leaked = clientBodies.filter((r) => /giftRef|giftLabel|EMP-GR-0/i.test(r.body));
    assert.deepEqual(leaked.map((r) => r.fn), [], 'ninguna respuesta al cliente trae la referencia de empacadura');
    assert.ok(clientBodies.some((r) => r.body.includes('"giftQty"')), 'el cliente sí ve cuántas empacaduras recibió');
    ok(`el teléfono del cliente recibió ${clientBodies.length} respuestas del servidor y ninguna trae la referencia interna de empacadura`);
    // repetir el comprobante del canje: ni suma el sello 1 del ciclo nuevo ni entrega otro premio
    await settle(); await S.check('#valid-mec'); await S.fill('#f-ticket', 'canje-6'); await press('mecanicos', 'purchase');
    await S.waitForSelector('.toast');
    assert.match(await S.textContent('.toast'), /ya se registró/);
    assert.equal(await dbCount(code, 'mecanicos', 'purchase'), 5, 'el comprobante del canje no se reutiliza como compra');
    await buyMec(); await waitOn('mecanicos', 1);
    assert.equal(await cardStamps('mecanicos'), 1, 'la sexta compra no suma al ciclo nuevo');
    ok('la compra siguiente es el sello 1 (la sexta se usó en el canje)');

    console.log('6a. Quitar y devolver el acceso de mecánico: la pestaña va y viene, el historial se queda');
    // el teléfono del cliente está mirando Mecánicos con 1 sello cuando el personal retira el acceso
    const mecEvents = async () => (await stack.pool.query("select count(*)::int n from club.events where code = $1 and program = 'mecanicos'", [code])).rows[0].n;
    const mecBefore = await mecEvents();
    const mecPurchasesBefore = (await stack.pool.query("select count(*)::int n from club.events where code = $1 and program = 'mecanicos' and type = 'purchase'", [code])).rows[0].n;
    await S.click('[data-tab=clientes]'); await S.click('[data-tab=registrar]'); await S.waitForSelector('#lookup'); await openCustomer(code);
    await press('mecanicos', 'deactivate');
    await S.waitForSelector('.prog[data-program=mecanicos] [data-act=activate]');
    assert.equal((await stack.pool.query('select mechanic_active from club.customers where code = $1', [code])).rows[0].mechanic_active, false);
    await P.evaluate(() => dispatchEvent(new Event('focus')));         // sin recargar: la tarjeta se actualiza al volver a verse
    await P.waitForFunction(() => !document.querySelector('.tabs') && !document.querySelector('.placa.mec'), null, { timeout: 6000 });
    assert.equal(await P.locator('.tabs').count(), 0, 'sin acceso no hay pestañas');
    assert.equal(await P.locator('.placa').count(), 1, 'queda solo la tarjeta de Habituales');
    assert.match(await P.textContent('.placa'), /Habituales|Clientes/i);
    await shot(P, '05-sin-acceso-mecanico');
    ok('al retirar el acceso, el teléfono (sin recargar) deja solo la tarjeta de Habituales y sin pestañas');
    await P.reload(); await P.waitForSelector('.placa');
    assert.equal(await P.locator('.tabs').count(), 0, 'tras recargar tampoco aparece la pestaña');
    // y no es solo la pantalla: lo que el servidor envió al teléfono tras retirar el acceso no trae nada de Mecánicos
    await sleep(400);
    const cardBodies = clientBodies.filter((r) => ['club_get_card', 'club_my_cards'].includes(r.fn)).slice(-2);
    assert.ok(cardBodies.length > 0);
    for (const r of cardBodies) assert.doesNotMatch(r.body, /mecanicos/, `${r.fn}: sin acceso no viaja nada de Mecánicos`);
    ok('las respuestas del servidor al teléfono, sin acceso, no traen movimientos ni sellos de Mecánicos');
    assert.equal(await mecEvents(), mecBefore + 1, 'el historial de Mecánicos sigue completo; solo se añade el aviso de desactivación');
    const purchases = async () => (await stack.pool.query("select count(*)::int n from club.events where code = $1 and program = 'mecanicos' and type = 'purchase'", [code])).rows[0].n;
    assert.equal(await purchases(), mecPurchasesBefore, 'las compras de Mecánicos siguen en la base');
    ok('el historial y los sellos de Mecánicos siguen guardados en el servidor');
    // el servidor, no solo la pantalla: sin acceso no entra ninguna compra de Mecánicos, venga de quien venga
    const tryCall = (page, role, body) => page.evaluate(async ({ role, body }) => {
      const tok = JSON.parse(localStorage.getItem(`lusitana-club:auth:${role}`)).access_token;
      const r = await fetch('/rest/v1/rpc/club_add_event', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => null) };
    }, { role, body });
    const base = { p_code: code, p_program: 'mecanicos', p_type: 'purchase', p_valid: true };
    const byStaff = await tryCall(S, 'personal', { ...base, p_op: 'opSINACCESO0001', p_ticket: 'SIN-ACCESO-1' });
    assert.equal(byStaff.body?.message, 'NO_ACCESS', 'el personal tampoco puede sumar a quien no tiene acceso: ' + JSON.stringify(byStaff));
    const byClient = await tryCall(P, 'cliente', { ...base, p_op: 'opSINACCESO0002', p_ticket: 'SIN-ACCESO-2' });
    assert.equal(byClient.body?.message, 'NOT_STAFF', 'el propio cliente no puede registrarse compras: ' + JSON.stringify(byClient));
    assert.equal(await mecEvents(), mecBefore + 1, 'ninguna compra nueva en Mecánicos');
    ok('el servidor rechaza compras de Mecánicos sin acceso (NO_ACCESS) y las del propio cliente (NOT_STAFF)');
    // el personal vuelve a activar: la pestaña regresa con los mismos sellos
    await press('mecanicos', 'activate');
    await S.waitForSelector('.prog[data-program=mecanicos] [data-act=purchase]');
    await P.evaluate(() => dispatchEvent(new Event('focus')));
    await P.waitForSelector('.tabs [data-program=mecanicos]', { timeout: 6000 });
    assert.equal(await cardStamps('mecanicos'), 1, 'al volver el acceso reaparece el sello del ciclo');
    ok('al devolver el acceso reaparecen las dos pestañas con el mismo progreso');
    await P.click('.tabs [data-program=habituales]'); await P.waitForSelector('.placa:not(.mec)');
    await S.click('[data-tab=clientes]'); await S.click('[data-tab=registrar]'); await S.waitForSelector('#lookup'); await openCustomer(code);

    console.log('6b. Dos cajas registran a la vez el MISMO comprobante en la misma tarjeta');
    const box2 = await newPhone('caja-2', 'Pixel 7'); const S2 = box2.page;
    await login(S2, ACCOUNTS.staff2); await S2.waitForSelector('#lookup');
    await S2.fill('#f-code', code); await S2.click('#lookup button[type=submit]'); await S2.waitForSelector('.client');
    await S.click('[data-tab=clientes]'); await S.click('[data-tab=registrar]'); await S.waitForSelector('#lookup'); await openCustomer(code);
    for (const page of [S, S2]) { await settle(page); await fillStable(page, '#f-ticket', 'F-7001'); }
    const sel = '.prog[data-program=habituales] [data-act=purchase]';
    const habBefore = await dbCount(code, 'habituales', 'purchase');
    await Promise.all([S.click(sel), S2.click(sel)]);
    await Promise.all([confirmAll(S), confirmAll(S2)]);
    await Promise.all([S.waitForSelector('.toast'), S2.waitForSelector('.toast')]);
    const toasts = (await Promise.all([S.textContent('.toast'), S2.textContent('.toast')]));
    assert.equal(toasts.filter((t) => /ya se registró/.test(t)).length, 1, 'una caja recibe el aviso de comprobante repetido: ' + toasts.join(' | '));
    assert.equal(toasts.filter((t) => /Sello registrado/.test(t)).length, 1, 'la otra registra el sello: ' + toasts.join(' | '));
    const loser = /ya se registró/.test(toasts[0]) ? S : S2;
    assert.equal(await loser.inputValue('#f-ticket'), 'F-7001', 'la caja rechazada conserva el comprobante escrito');
    assert.equal(await dbCount(code, 'habituales', 'purchase'), habBefore + 1);
    assert.equal((await stack.pool.query("select count(*)::int n from club.events where code = $1 and ticket = 'F-7001'", [code])).rows[0].n, 1);
    ok('mismo comprobante desde dos cajas a la vez: un solo sello; la otra caja ve el aviso y conserva lo escrito');
    await shot(S2, '07-comprobante-repetido');
    // el sello se anula para no alterar el resto de la prueba (y el comprobante queda libre)
    for (const page of [S, S2]) await settle(page);
    await S.reload(); await S.waitForSelector('#lookup'); await openCustomer(code);
    await press('habituales', 'void'); await sleep(800);
    assert.equal(await dbCount(code, 'habituales', 'purchase') - (await stack.pool.query("select count(*)::int n from club.events where code = $1 and type = 'void' and program = 'habituales'", [code])).rows[0].n, habBefore);
    assert.equal((await stack.pool.query("select count(*)::int n from club.tickets where code = $1 and ticket = 'F-7001'", [code])).rows[0].n, 0);
    ok('al anular el sello, su comprobante queda libre');
    await box2.ctx.close();

    console.log('6c. El mismo comprobante a la vez en DOS tarjetas distintas: solo una lo registra');
    const cust2 = await newPhone('cliente-2', 'iPhone 13'); const P2 = cust2.page;
    await P2.goto(BASE); await P2.waitForSelector('#signup');
    await P2.fill('#f-name', 'Marta Pérez'); await P2.fill('#f-business', 'Cafetería El Sol');
    await P2.fill('#f-phone', '0412 765 4321'); await P2.check('#f-consent');
    await P2.click('button[type=submit]'); await P2.waitForSelector('.placa');
    const code2 = (await P2.textContent('#code')).trim();
    assert.notEqual(code2, code);
    const box3 = await newPhone('caja-3', 'Pixel 7'); const S3 = box3.page;
    await login(S3, ACCOUNTS.staff2); await S3.waitForSelector('#lookup');
    await S3.fill('#f-code', code2); await S3.click('#lookup button[type=submit]'); await S3.waitForSelector('.client');
    assert.match(await S3.textContent('.client header'), /Marta Pérez/);
    assert.match(await S.textContent('.client header'), /Carlos Rivas/);
    for (const page of [S, S3]) { await settle(page); await fillStable(page, '#f-ticket', 'X-9001'); }
    await Promise.all([S.click(sel), S3.click(sel)]);
    await Promise.all([confirmAll(S), confirmAll(S3)]);
    await Promise.all([S.waitForSelector('.toast'), S3.waitForSelector('.toast')]);
    const t2 = await Promise.all([S.textContent('.toast'), S3.textContent('.toast')]);
    assert.equal(t2.filter((t) => /Sello registrado/.test(t)).length, 1, 'una caja registra el sello: ' + t2.join(' | '));
    assert.equal(t2.filter((t) => /otro cliente|en la tarjeta de/.test(t)).length, 1, 'la otra recibe el aviso de otra tarjeta: ' + t2.join(' | '));
    const sIsWinner = /Sello registrado/.test(t2[0]);
    const loser2 = sIsWinner ? S3 : S, W = sIsWinner ? S : S3;
    assert.equal(await loser2.inputValue('#f-ticket'), 'X-9001', 'la caja rechazada conserva lo escrito');
    const holders = (await stack.pool.query("select distinct code from club.tickets where ticket = 'X-9001'")).rows;
    assert.equal(holders.length, 1, 'el comprobante quedó en una sola tarjeta');
    const winnerCode = sIsWinner ? code : code2;
    assert.equal(holders[0].code, winnerCode);
    assert.equal((await stack.pool.query("select count(*)::int n from club.events where ticket = 'X-9001'")).rows[0].n, 1);
    await shot(loser2, '08-comprobante-otra-tarjeta');
    ok('mismo comprobante a la vez en dos tarjetas: un solo sello; la otra caja ve el aviso y conserva lo escrito');
    await settle(W); await press('habituales', 'void', W); await sleep(800);   // se anula para no alterar el resto
    assert.equal((await stack.pool.query("select count(*)::int n from club.tickets where ticket = 'X-9001'")).rows[0].n, 0);
    // libre otra vez: la tarjeta que perdió ya lo puede registrar
    await settle(loser2); await press('habituales', 'purchase', loser2); await sleep(800);
    assert.deepEqual((await stack.pool.query("select distinct code from club.tickets where ticket = 'X-9001'")).rows.map((r) => r.code), [sIsWinner ? code2 : code]);
    await settle(loser2); await press('habituales', 'void', loser2); await sleep(800);
    ok('al anular el sello, el comprobante queda libre para la otra tarjeta');
    await box3.ctx.close(); await cust2.ctx.close();

    console.log('7. Recuperar la tarjeta en otro teléfono: hay que demostrar que se tiene el teléfono registrado');
    const fresh = await newPhone('telefono-nuevo', 'Pixel 7'); const N = fresh.page;
    await N.goto(BASE); await N.waitForSelector('#signup');
    await N.click('#restore'); await N.waitForSelector('#f-token');
    assert.equal(await N.locator('#f-code').count(), 0, 'ya no se pide solo el código de la tarjeta');
    await N.fill('#f-phone', '0414-123-4567'); await N.fill('#f-token', code);
    await N.click('#restore-form button[type=submit]'); await N.waitForSelector('#e-restore:not(:empty)');
    assert.equal(await N.locator('.placa').count(), 0, 'conocer el código de la tarjeta no da acceso');
    ok('con el código de la tarjeta (el que se ve en el mostrador) no se recupera nada');
    await S.click('#rec-open'); await S.click('#rec-go'); await S.waitForSelector('.rec-token');
    const token = (await S.textContent('.rec-token')).replace(/\s/g, '');
    assert.match(token, /^\d{8}$/);
    assert.match(await S.getAttribute('#rec-out a', 'href'), /^https:\/\/wa\.me\/584141234567\?text=/);
    ok('el personal genera el código y el enlace de WhatsApp apunta al teléfono registrado');
    await N.fill('#f-phone', '0414 123 4567'); await N.fill('#f-token', token);
    await N.click('#restore-form button[type=submit]'); await N.waitForSelector('.placa');
    assert.equal((await N.textContent('#code')).trim(), code);
    await N.click('.tabs [data-program=mecanicos]'); await N.waitForSelector('.placa.mec');
    assert.equal(await N.locator('.slot.on').count(), 1);
    await shot(N, '05-recuperada');
    ok('en el teléfono nuevo: misma tarjeta y mismo progreso');
    await N.reload(); await N.waitForSelector('.placa');
    ok('el teléfono nuevo la conserva al recargar');
    await N.goto(BASE); await N.evaluate(() => localStorage.removeItem('lusitana-club:v2:mi-tarjeta')); await N.reload(); await N.waitForSelector('.placa');
    ok('aunque se borre la memoria local, la sesión del cliente reconstruye su tarjeta');
    // un código no sirve dos veces
    const thief = await newPhone('otro', 'iPhone 13'); const T = thief.page;
    await T.goto(BASE); await T.waitForSelector('#signup'); await T.click('#restore'); await T.waitForSelector('#f-token');
    await T.fill('#f-phone', '0414 123 4567'); await T.fill('#f-token', token); await T.click('#restore-form button[type=submit]');
    await T.waitForSelector('#e-restore:not(:empty)');
    assert.equal(await T.locator('.placa').count(), 0);
    ok('el mismo código de recuperación no se puede usar dos veces');
    await thief.ctx.close();

    console.log('8. Perdió el teléfono: cerrar la tarjeta en los demás teléfonos');
    await S.click('#rec-open'); await S.check('#rec-revoke'); await S.click('#rec-go'); await S.waitForSelector('.rec-token');
    const token2 = (await S.textContent('.rec-token')).replace(/\s/g, '');
    const third = await newPhone('tercero', 'iPhone 13'); const R = third.page;
    await R.goto(BASE); await R.waitForSelector('#signup'); await R.click('#restore'); await R.waitForSelector('#f-token');
    await R.fill('#f-phone', '04141234567'); await R.fill('#f-token', token2); await R.click('#restore-form button[type=submit]');
    await R.waitForSelector('.placa');
    await P.reload(); await P.waitForSelector('#signup');
    await N.reload(); await N.waitForSelector('#signup');
    await shot(R, '06-unico-telefono');
    ok('el teléfono viejo y el anterior ya no ven la tarjeta; solo el nuevo');
    await third.ctx.close(); await fresh.ctx.close();

    console.log('9. Permisos en el servidor (no solo en la pantalla)');
    const cust = await newPhone('intruso', 'iPhone 13'); const C = cust.page;
    await C.goto(BASE); await C.waitForSelector('#signup');
    await C.fill('#f-name', 'Intruso Prueba'); await C.fill('#f-business', 'Taller X'); await C.fill('#f-phone', '0412 000 1111'); await C.check('#f-consent');
    await C.click('button[type=submit]'); await C.waitForSelector('.placa');
    const mine = (await C.textContent('#code')).trim();
    const raw = await C.evaluate(async ({ code, mine }) => {
      const key = Object.keys(localStorage).find((k) => k.includes('auth:cliente'));
      const tok = JSON.parse(localStorage.getItem(key)).access_token;
      const call = async (fn, body) => { const r = await fetch(`/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
      return {
        otra: await call('club_get_card', { p_code: code }),
        sello: await call('club_add_event', { p_code: mine, p_op: 'opHACKER00001', p_program: 'habituales', p_type: 'purchase' }),
        activar: await call('club_add_event', { p_code: mine, p_op: 'opHACKER00002', p_program: 'mecanicos', p_type: 'access', p_active: true }),
        buscar: await call('club_find_customers', { p_query: '' }),
        ajustes: await call('club_save_config', { p_config: { habituales: { goal: 2 }, mecanicos: { goal: 2, giftQty: 50, refs: [] } } }),
        tabla: (await fetch('/rest/v1/customers?select=*', { headers: { authorization: `Bearer ${tok}` } })).status,
        tablaClub: (await fetch('/rest/v1/club.customers?select=*', { headers: { authorization: `Bearer ${tok}`, 'accept-profile': 'club' } })).status,
      };
    }, { code, mine });
    assert.equal(raw.otra.body, null, 'otra tarjeta: igual que si no existiera');
    for (const k of ['sello', 'activar', 'buscar']) { assert.equal(raw[k].status, 403, k); assert.equal(raw[k].body.message, 'NOT_STAFF', k); }
    assert.equal(raw.ajustes.body.message, 'NOT_ADMIN');
    assert.ok(raw.tabla >= 400 && raw.tablaClub >= 400, 'las tablas no están expuestas');
    assert.equal(await dbCount(mine, 'habituales', 'purchase'), 0);
    assert.equal((await stack.pool.query('select mechanic_active from club.customers where code = $1', [mine])).rows[0].mechanic_active, false);
    ok('un cliente no puede sumarse sellos, activarse como mecánico, buscar clientes, cambiar ajustes ni leer tablas');
    await C.goto(`${BASE}#personal`); await C.waitForSelector('#login');
    ok('abrir el panel desde el teléfono de un cliente solo muestra el acceso');
    await cust.ctx.close();

    // personal sin sesión: la sesión del panel y la del cliente son independientes
    assert.equal(problems.length, 0, 'errores en consola:\n' + problems.join('\n'));
    ok('sin errores en la consola de ningún navegador');
    console.log('\nTODO CORRECTO');
  } catch (e) {
    console.error('\nFALLÓ:', e.message);
    for (const [n, p] of [['cliente', P], ['mostrador', S]]) await p.screenshot({ path: `${SHOTS}/api-fallo-${n}.png`, fullPage: true }).catch(() => {});
    console.error('Llamadas recientes a la API:', JSON.stringify(stack.log.slice(-6)));
    process.exitCode = 1;
  } finally {
    await browser.close(); await stack.stop();
  }
})();
