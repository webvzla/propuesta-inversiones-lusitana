// Extremo a extremo (dos navegadores simulados): CAPTCHA y segundo factor (MFA) del personal.
//   PGRST_BIN=/ruta/postgrest node test/e2e-security.cjs
// Turnstile se sustituye por un doble de prueba (no hay red); la pasarela exige el token como lo haría Supabase.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const { startStack, ACCOUNTS, MFA_CODE, CAPTCHA_TOKEN } = await import('./db/stack.mjs');
  const stack = await startStack({ captcha: true });
  const browser = await chromium.launch();
  const errors = [];
  const open = async (device, token = CAPTCHA_TOKEN) => {
    const ctx = await browser.newContext({ ...devices[device], locale: 'es-VE' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    // doble de Turnstile: entrega el token tras un instante, como el widget invisible
    await page.addInitScript((t) => { window.__captchaCalls = 0; window.turnstile = { render(el, o) { window.__captchaCalls++; setTimeout(() => (t ? o.callback(t) : o['error-callback']()), 30); return 'w' + window.__captchaCalls; }, remove() {} }; }, token);
    return page;
  };
  const login = async (page, acct) => {
    await page.goto(stack.origin + '/#personal'); await page.waitForSelector('#login');
    await page.fill('#f-email', acct.email); await page.fill('#f-pass', acct.password); await page.click('#login button[type=submit]');
  };
  try {
    /* ---------- CAPTCHA ---------- */
    const good = await open('iPhone 13');
    await good.goto(stack.origin + '/'); await good.waitForSelector('#signup');
    await good.fill('#f-name', 'Con Captcha'); await good.fill('#f-business', 'Taller'); await good.fill('#f-phone', '0414 555 0101'); await good.check('#f-consent');
    await good.click('button[type=submit]'); await good.waitForSelector('.placa');
    assert.equal(await good.evaluate(() => window.__captchaCalls), 1, 'un token por alta');
    assert.equal(await good.locator('.captcha-box').count(), 0, 'el cuadro de verificación se retira al terminar');
    console.log('CAPTCHA ok: alta con token válido');

    const bad = await open('Pixel 7', null); // el widget falla
    await bad.goto(stack.origin + '/'); await bad.waitForSelector('#signup');
    await bad.fill('#f-name', 'Sin Captcha'); await bad.fill('#f-business', 'Taller'); await bad.fill('#f-phone', '0414 555 0102'); await bad.check('#f-consent');
    await bad.click('button[type=submit]');
    await bad.waitForSelector('.toast');
    assert.match(await bad.textContent('.toast'), /verificación de seguridad/);
    assert.equal(await bad.locator('.placa').count(), 0, 'sin verificación no hay tarjeta');
    const { rows: [n] } = await stack.pool.query("select count(*)::int n from club.customers where name = 'Sin Captcha'"); assert.equal(n.n, 0);
    console.log('CAPTCHA ok: si la verificación falla no se crea la tarjeta');

    // el personal también pasa por el CAPTCHA: sin token no entra
    const badStaff = await open('Pixel 7', null);
    await login(badStaff, ACCOUNTS.staff);
    await badStaff.waitForSelector('#e-login:not(:empty)');
    assert.match(await badStaff.textContent('#e-login'), /verificación de seguridad/);

    /* ---------- Aviso de privacidad ---------- */
    const L = await open('iPhone SE');
    await L.goto(stack.origin + '/'); await L.waitForSelector('#signup');
    const link = L.locator('label[for=f-consent] a');
    assert.equal(await link.getAttribute('target'), '_blank', 'el aviso se abre aparte para no perder lo escrito');
    await L.fill('#f-name', 'Lee Aviso');
    const [popup] = await Promise.all([L.context().waitForEvent('page'), link.click()]);
    await popup.waitForSelector('.legal');
    assert.match(await popup.textContent('.legal'), /Qué datos guardamos/); assert.match(await popup.textContent('.legal'), /Supabase/);
    assert.equal(await popup.locator('#privacy-draft').count(), 1, 'mientras tenga corchetes se avisa que es un borrador');
    assert.equal(await L.inputValue('#f-name'), 'Lee Aviso', 'el formulario no se perdió');
    console.log('Privacidad ok: enlace desde el alta y página del aviso');

    /* ---------- Borrado a petición del cliente: solo administrador ---------- */
    const code = (await good.textContent('#code')).trim();
    const Cj = await open('Pixel 7');
    await login(Cj, ACCOUNTS.staff2); await Cj.waitForSelector('#lookup');
    await Cj.fill('#f-code', code); await Cj.click('#lookup button[type=submit]'); await Cj.waitForSelector('.client');
    assert.equal(await Cj.locator('[data-act=erase]').count(), 0, 'el personal normal no ve el botón de borrar');
    const Ad = await open('iPhone 13');
    await login(Ad, ACCOUNTS.admin); await Ad.waitForSelector('#lookup');
    await Ad.fill('#f-code', code); await Ad.click('#lookup button[type=submit]'); await Ad.waitForSelector('.client');
    await Ad.click('[data-act=erase]'); await Ad.waitForSelector('.dialog'); await Ad.click('.dialog [data-r="1"]');
    await Ad.waitForSelector('.toast');
    assert.equal((await stack.pool.query('select count(*)::int n from club.customers where code = $1', [code])).rows[0].n, 0, 'la tarjeta se borró del servidor');
    console.log('Borrado ok: solo el administrador, con confirmación');

    /* ---------- MFA: inscribir desde la pestaña Seguridad ---------- */
    const S = await open('iPhone 13');
    await login(S, ACCOUNTS.staff); await S.waitForSelector('#lookup');   // sin factor: entra con la contraseña sola
    await S.click('[data-tab=seguridad]'); await S.waitForSelector('#mfa-start');
    await S.click('#mfa-start'); await S.waitForSelector('#mfa-qr svg');
    assert.match(await S.textContent('#mfa-secret'), /^[A-Z2-7]{16,}$/, 'se muestra la clave para escribirla a mano');
    await S.fill('#f-mfa', '000000'); await S.click('#mfa button[type=submit]');
    await S.waitForSelector('#f-mfa-e:not(:empty)'); assert.match(await S.textContent('#f-mfa-e'), /no es correcto/);
    await S.fill('#f-mfa', MFA_CODE); await S.click('#mfa button[type=submit]'); await S.waitForSelector('text=Activada'); // vuelve a la pestaña Seguridad
    const { rows: f1 } = await stack.pool.query("select status from auth.mfa_factors f join auth.users u on u.id = f.user_id where u.email = $1", [ACCOUNTS.staff.email]);
    assert.deepEqual(f1.map((r) => r.status), ['verified']);
    console.log('MFA ok: inscripción con código erróneo y luego correcto');

    /* ---------- MFA: ahora la contraseña sola NO basta ---------- */
    const S2 = await open('Pixel 7');
    await login(S2, ACCOUNTS.staff); await S2.waitForSelector('#mfa');
    assert.equal(await S2.locator('#lookup').count(), 0, 'sin el segundo factor no se ve el panel');
    await S2.reload(); await S2.waitForSelector('#mfa');                       // recargar no se salta el paso
    assert.equal(await S2.locator('#lookup').count(), 0);
    // aunque se fuerce la llamada con la sesión de nivel 1, el servidor rechaza
    const denied = await S2.evaluate(async () => {
      const { store } = await import('./js/store.js');
      try { await store.findCustomers('Con'); return 'permitido'; } catch (e) { return e.code ?? e.message; }
    });
    assert.notEqual(denied, 'permitido', 'el servidor no atiende al personal que no pasó el segundo factor');
    await S2.fill('#f-mfa', '111111'); await S2.click('#mfa button[type=submit]');
    await S2.waitForSelector('#f-mfa-e:not(:empty)'); assert.match(await S2.textContent('#f-mfa-e'), /no es correcto/);
    assert.equal(await S2.locator('#lookup').count(), 0);
    await S2.fill('#f-mfa', MFA_CODE); await S2.click('#mfa button[type=submit]'); await S2.waitForSelector('#lookup');
    // y ya con el segundo factor, el panel funciona y la sesión sobrevive a una recarga
    await S2.reload(); await S2.waitForSelector('#lookup');
    console.log('MFA ok: contraseña sola no basta; con el código sí; la recarga conserva la sesión');

    /* ---------- MFA obligatorio para todo el personal (interruptor del servidor) ---------- */
    await stack.pool.query('update club.config set mfa_required = true');
    const T = await open('iPhone 13');
    await login(T, ACCOUNTS.staff2); await T.waitForSelector('#mfa-qr svg');
    assert.equal(await T.locator('#lookup').count(), 0, 'sin factor inscrito no entra con la contraseña sola');
    await T.fill('#f-mfa', MFA_CODE); await T.click('#mfa button[type=submit]'); await T.waitForSelector('#lookup');
    // los clientes no se ven afectados por el interruptor
    const C = await open('Pixel 7');
    await C.goto(stack.origin + '/'); await C.waitForSelector('#signup');
    await C.fill('#f-name', 'Cliente Libre'); await C.fill('#f-business', 'Taller'); await C.fill('#f-phone', '0414 555 0103'); await C.check('#f-consent');
    await C.click('button[type=submit]'); await C.waitForSelector('.placa');
    await stack.pool.query('update club.config set mfa_required = false');
    console.log('MFA ok: modo obligatorio; los clientes no se ven afectados');

    assert.deepEqual(errors, [], 'sin errores en consola: ' + errors.join(' | '));
    console.log('E2E SEGURIDAD OK');
  } catch (e) { for (const [i, pg] of browser.contexts().flatMap((c) => c.pages()).entries()) { console.error('--- página', i, pg.url()); console.error((await pg.textContent('#app').catch(() => '')).replace(/\s+/g, ' ').slice(0, 300)); } throw e; } finally { await browser.close(); await stack.stop(); }
})().catch((e) => { console.error('FALLÓ', e.message); process.exit(1); });
