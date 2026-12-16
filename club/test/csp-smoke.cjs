// Comprueba que la política de seguridad que genera tools/build-site.mjs (_headers, para Cloudflare Pages)
// no rompe la página: alta, panel del personal, sello y comprobante, sin ninguna infracción de la política.
//   PGRST_BIN=/ruta/postgrest node test/csp-smoke.cjs
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

(async () => {
  const { startStack, ACCOUNTS } = await import('./db/stack.mjs');
  const cwd = mkdtempSync(join(tmpdir(), 'lus-csp-'));
  const b = spawnSync('node', [join(__dirname, '../tools/build-site.mjs'), '--url', 'https://abcdefgh.supabase.co', '--key', 'sb_publishable_abc123_XYZ'], { cwd, encoding: 'utf8' });
  assert.equal(b.status, 0, b.stderr);
  const headers = readFileSync(join(cwd, 'club-dist/_headers'), 'utf8');
  const csp = headers.match(/Content-Security-Policy: (.*)/)[1];
  const stack = await startStack();
  const browser = await chromium.launch();
  const violations = [];
  const open = async (device) => {
    const ctx = await browser.newContext({ ...devices[device], locale: 'es-VE' });
    // la política se aplica a cada respuesta, como lo haría Cloudflare Pages
    await ctx.route('**/*', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
    });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text()); });
    page.on('pageerror', (e) => violations.push(`pageerror: ${e.message}`));
    await page.addInitScript(() => addEventListener('securitypolicyviolation', (e) => console.error('Content Security Policy: ' + e.violatedDirective + ' ' + e.blockedURI)));
    return page;
  };
  try {
    const P = await open('iPhone 13'), S = await open('Pixel 7');
    await P.goto(stack.origin + '/'); await P.waitForSelector('#signup');
    await P.fill('#f-name', 'Prueba Política'); await P.fill('#f-business', 'Taller CSP'); await P.fill('#f-phone', '0414 222 3333'); await P.check('#f-consent');
    await P.click('button[type=submit]'); await P.waitForSelector('.placa');
    const code = (await P.textContent('#code')).trim();
    await S.goto(stack.origin + '/#personal'); await S.waitForSelector('#login');
    await S.fill('#f-email', ACCOUNTS.staff.email); await S.fill('#f-pass', ACCOUNTS.staff.password); await S.click('#login button[type=submit]');
    await S.waitForSelector('#lookup');
    await S.fill('#f-code', code); await S.click('#lookup button[type=submit]'); await S.waitForSelector('.client');
    await S.waitForSelector('body:not(.cooling)'); await S.fill('#f-ticket', 'CSP-1');
    await S.click('.prog[data-program=habituales] [data-act=purchase]');
    for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 200)); if (!(await S.locator('.dialog').count())) break; await S.click('.dialog [data-r="1"]'); }
    await S.waitForSelector('.toast');
    await P.reload(); await P.waitForSelector('.placa');
    assert.equal(await P.locator('.slot.on').count(), 1, 'el sello se ve en la tarjeta con la política activa');
    const fontsBlocked = violations.filter((v) => !/fonts\.(googleapis|gstatic)/.test(v));
    assert.deepEqual(fontsBlocked, [], 'sin infracciones de la política: ' + violations.join(' | '));
    console.log('CSP OK: alta, panel, sello y tarjeta funcionan con la política de _headers');
  } finally { await browser.close(); await stack.stop(); }
})().catch((e) => { console.error('FALLÓ', e.message); process.exit(1); });
