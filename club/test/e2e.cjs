// Prueba de extremo a extremo con un navegador real (necesita Playwright).
// Uso: python3 -m http.server -d club 8765 &  y luego  node club/test/e2e.cjs  (BASE=... para otra URL)
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://127.0.0.1:8765/index.html';
const SHOTS = process.env.SHOTS || require('node:os').tmpdir();
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2, locale: 'es-VE' });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', m => { if (['error','warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('requestfailed', r => problems.push('requestfailed: ' + r.url()));

  await page.goto(BASE);
  await page.waitForSelector('#signup');
  await page.screenshot({ path: `${SHOTS}/01-alta.png`, fullPage: true });

  // validación
  await page.click('button[type=submit]');
  assert.ok(await page.locator('.field.bad').count() >= 3, 'muestra errores');
  assert.ok(await page.locator('.check.bad').count() === 1, 'pide consentimiento');

  // alta
  await page.fill('#f-name', 'Carlos Rivas');
  await page.fill('#f-business', 'Taller Rivas Espresso');
  await page.fill('#f-phone', '0414 123 4567');
  await page.check('#f-consent');
  await page.click('button[type=submit]');
  await page.waitForSelector('.placa');
  const code = (await page.textContent('#code')).trim();
  assert.match(code, /^LUS-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(await page.locator('.slot').count(), 8);
  assert.equal(await page.locator('.slot.on').count(), 0);
  assert.ok(await page.locator('.qr svg').count() === 1);
  await page.screenshot({ path: `${SHOTS}/02-tarjeta-vacia.png`, fullPage: true });

  // recargar: la tarjeta sigue ahí
  await page.reload();
  await page.waitForSelector('.placa');
  assert.equal((await page.textContent('#code')).trim(), code);

  // panel del personal en otra pestaña (mismo navegador)
  const staff = await ctx.newPage();
  staff.on('pageerror', e => problems.push('pageerror(staff): ' + e.message));
  await staff.goto(BASE + '#personal');
  await staff.waitForSelector('#login');
  await staff.fill('#f-pin', '0000'); await staff.click('button[type=submit]');
  assert.match(await staff.textContent('#e-pin'), /incorrecto/);
  await staff.fill('#f-pin', '1234'); await staff.click('button[type=submit]');
  await staff.waitForSelector('#lookup');
  await staff.screenshot({ path: `${SHOTS}/03-panel.png`, fullPage: true });

  // código con minúsculas y espacios
  await staff.fill('#f-code', code.toLowerCase().replaceAll('-', ' '));
  await staff.click('#lookup button[type=submit]');
  await staff.waitForSelector('.client');
  assert.match(await staff.textContent('.client h2'), /Carlos Rivas/);

  // 7 compras (la primera sin duplicado, las siguientes confirman el aviso)
  await staff.fill('#f-note', 'Portafiltro Faema');
  for (let i = 1; i <= 7; i++) {
    await staff.click('#buy');
    if (i > 1) { await staff.waitForSelector('.dialog'); await staff.click('.dialog [data-r="1"]'); }
    await staff.waitForFunction((n) => document.querySelectorAll('.client .slot.on').length === n, i);
  }
  assert.equal(await staff.locator('#redeem').count(), 0, 'sin canje antes de la meta');
  await staff.screenshot({ path: `${SHOTS}/04-panel-7.png`, fullPage: true });

  // la tarjeta del cliente se actualiza sola (evento storage)
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelectorAll('.slot.on').length === 7, null, { timeout: 5000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${SHOTS}/05-tarjeta-7.png`, fullPage: true });
  assert.match(await page.textContent('.status'), /Falta 1 compra/);

  // octava compra y canje
  await staff.bringToFront();
  await staff.click('#buy'); await staff.waitForSelector('.dialog'); await staff.click('.dialog [data-r="1"]');
  await staff.waitForSelector('#redeem');
  await staff.screenshot({ path: `${SHOTS}/06-panel-listo.png`, fullPage: true });
  await page.bringToFront();
  await page.waitForSelector('.reward.ready', { timeout: 5000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${SHOTS}/07-tarjeta-lista.png`, fullPage: true });

  await staff.bringToFront();
  await staff.click('#redeem'); await staff.waitForSelector('.dialog'); await staff.click('.dialog [data-r="1"]');
  await staff.waitForFunction(() => document.querySelectorAll('.client .slot.on').length === 0);
  assert.equal(await staff.locator('#redeem').count(), 0);

  // anular el canje devuelve el beneficio
  await staff.click('#void'); await staff.waitForSelector('.dialog'); await staff.click('.dialog [data-r="1"]');
  await staff.waitForSelector('#redeem');
  await staff.click('#redeem'); await staff.waitForSelector('.dialog'); await staff.click('.dialog [data-r="1"]');
  await staff.waitForFunction(() => !document.querySelector('#redeem'));

  // ajustes: cambiar meta
  await staff.click('[data-tab=ajustes]');
  await staff.fill('#f-goal', '1'); await staff.click('#cfg button[type=submit]');
  assert.match(await staff.textContent('#e-goal'), /entre 2 y 20/);
  await staff.fill('#f-goal', '5'); await staff.fill('#f-reward', '15 % de descuento en juntas de grupo');
  await staff.click('#cfg button[type=submit]');
  await staff.waitForSelector('.toast');
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelectorAll('.slot').length === 5, null, { timeout: 5000 });
  assert.match(await page.textContent('.reward'), /15 % de descuento/);
  await page.screenshot({ path: `${SHOTS}/08-tarjeta-meta5.png`, fullPage: true });

  // clientes de prueba
  await staff.bringToFront();
  await staff.click('[data-tab=clientes]');
  await staff.click('#seed');
  await staff.waitForFunction(() => document.querySelectorAll('.crow').length >= 5);
  await staff.screenshot({ path: `${SHOTS}/09-clientes.png`, fullPage: true });

  // recuperar en un teléfono nuevo con el código
  const ctx2 = await browser.newContext({ ...devices['Pixel 7'], locale: 'es-VE' });
  // (almacenamiento distinto: en demo local no existe la tarjeta; se comprueba el mensaje)
  const p2 = await ctx2.newPage();
  await p2.goto(BASE); await p2.waitForSelector('#signup');
  await p2.click('#restore'); await p2.fill('#f-code', code); await p2.click('button[type=submit]');
  assert.match(await p2.textContent('#e-code'), /No encontramos/);
  await p2.screenshot({ path: `${SHOTS}/10-recuperar-android.png`, fullPage: true });

  // misma sesión de navegador: olvidar tarjeta y recuperar con el código
  await page.bringToFront();
  await page.click('#other'); await page.click('.dialog [data-r="1"]');
  await page.waitForSelector('#signup');
  await page.click('#restore'); await page.fill('#f-code', code); await page.click('button[type=submit]');
  await page.waitForSelector('.placa');
  assert.equal((await page.textContent('#code')).trim(), code);

  // teléfono repetido
  await page.click('#other'); await page.click('.dialog [data-r="1"]');
  await page.fill('#f-name', 'Otro'); await page.fill('#f-business', 'Otro taller'); await page.fill('#f-phone', '04141234567'); await page.check('#f-consent');
  await page.click('button[type=submit]');
  await page.waitForSelector('#restore-form');
  assert.match(await page.textContent('.notice'), /Ya hay una tarjeta/);

  console.log('E2E OK. código:', code);
  console.log(problems.length ? 'PROBLEMAS:\n' + [...new Set(problems)].join('\n') : 'Sin errores de consola');
  await browser.close();
})().catch(e => { console.error('FALLO', e); process.exit(1); });
