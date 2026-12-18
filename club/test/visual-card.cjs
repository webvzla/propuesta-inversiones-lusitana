// Revisión visual y de permisos de las tarjetas en móvil (iPhone y Android simulados) contra la base de datos real
// de pruebas. Comprueba: casilla de regalo que no cuenta como sello, texto del registro, QR centrado con el código en
// una línea, QR de Mecánicos legible, iconos de sellos, avisos y diálogos, selector de empacaduras, pestañas del
// administrador y que el cliente no ve ningún control del personal.
//   PGRST_BIN=/ruta/postgrest SHOTS=/carpeta node test/visual-card.cjs
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');

const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const DEVICES = ['iPhone SE', 'iPhone 13', 'Pixel 7', 'Galaxy S9+'];
const REF = { ref: 'EMP-PORTAFILTRO-FAEMA-E61-72MM', label: 'Empacadura portafiltro Faema E61 grupo ancho 72 mm, prueba' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (dev, m) => console.log(`  ✓ [${dev}] ${m}`);

(async () => {
  const { startStack, ACCOUNTS } = await import('./db/stack.mjs');
  const stack = await startStack();
  const browser = await chromium.launch();
  let n = 0;
  try {
    for (const dev of DEVICES) {
      console.log(dev);
      const ctxC = await browser.newContext({ ...devices[dev], locale: 'es-VE' });
      const ctxS = await browser.newContext({ ...devices[dev], locale: 'es-VE' });
      const C = await ctxC.newPage(), S = await ctxS.newPage();
      const errs = [];
      for (const p of [C, S]) { p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); }); }
      const shot = (p, name) => (SHOTS ? p.screenshot({ path: join(SHOTS, `${dev.replace(/\W+/g, '_')}-${name}.png`), fullPage: true }) : null);
      const noOverflow = async (p, where) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${where}: desborde horizontal`);
      const settle = () => S.waitForSelector('body:not(.cooling)', { timeout: 6000 });
      const confirmAll = async () => { for (let i = 0; i < 4; i++) { await sleep(200); if (!(await S.locator('.dialog').count())) return; await S.click('.dialog [data-r="1"]'); } };
      const press = async (program, act) => { await settle(); await S.click(`.prog[data-program=${program}] [data-act=${act}]`); await confirmAll(); await settle(); await sleep(250); };
      const filled = (p, program) => p.locator(`.prog[data-program=${program}] .slot.on`).count();

      // ---------- 1. Registro: explica los dos regalos ----------
      await C.goto(stack.origin + '/'); await C.waitForSelector('#signup');
      const intro = await C.textContent('.gifts');
      assert.match(intro, /café gratis se entrega en tu undécima visita con compra/);
      assert.match(intro, /5 empacaduras de portafiltro en tu sexta compra de repuestos/);
      assert.match(await C.textContent('.mech-hint'), /Club Mecánicos/);
      await noOverflow(C, 'registro'); await shot(C, '1-registro');
      ok(dev, 'el registro explica undécima visita (café) y sexta compra de repuestos (empacaduras)');

      // ---------- 2. Tarjeta nueva ----------
      await C.fill('#f-name', 'María Fernández'); await C.fill('#f-business', 'Taller Los Hermanos'); await C.fill('#f-phone', `0414 ${7100000 + ++n * 17}`); await C.check('#f-consent');
      await C.click('button[type=submit]'); await C.waitForSelector('.placa');
      assert.equal(await C.locator('.slot').count(), 10, 'diez sellos');
      assert.equal(await C.locator('.gift').count(), 1, 'una casilla de regalo');
      assert.equal(await C.locator('.gift.slot, .slot.gift').count(), 0, 'el regalo no es un sello');
      assert.equal(await C.locator('.slot.on').count(), 0);
      assert.match(await C.textContent('.gift'), /Café gratis/);
      const geo = await C.evaluate(() => {
        const q = document.querySelector('.qr').getBoundingClientRect(), box = document.querySelector('.qrbox').getBoundingClientRect();
        const code = document.querySelector('#code'); const cr = code.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(code).lineHeight) || parseFloat(getComputedStyle(code).fontSize) * 1.4;
        return { dx: Math.abs((q.left + q.width / 2) - (box.left + box.width / 2)), below: cr.top >= q.bottom - 1, oneLine: code.getClientRects().length === 1 && cr.height <= lh * 1.6,
          fits: cr.left >= box.left - 1 && cr.right <= box.right + 1 && code.scrollWidth <= code.clientWidth + 1, centered: Math.abs((cr.left + cr.width / 2) - (box.left + box.width / 2)) <= 2, text: code.textContent.trim() };
      });
      assert.ok(geo.dx <= 2, `QR descentrado ${geo.dx}px`); assert.ok(geo.below, 'el código va debajo del QR');
      assert.ok(geo.oneLine && geo.fits && geo.centered, 'el código completo va en una sola línea y centrado');
      assert.match(geo.text, /^LUS-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      await noOverflow(C, 'tarjeta'); await shot(C, '2-tarjeta-habituales');
      ok(dev, 'Habituales: 10 sellos + casilla de regalo aparte; QR centrado con el código completo en una línea');
      const code = geo.text;

      // ---------- 3. Personal: ajustes, pestañas y activación ----------
      await S.goto(stack.origin + '/#personal'); await S.waitForSelector('#login');
      await S.fill('#f-email', ACCOUNTS.admin.email); await S.fill('#f-pass', ACCOUNTS.admin.password); await S.click('#login button[type=submit]'); await S.waitForSelector('#lookup');
      const tabs = await S.evaluate(() => {
        const bs = [...document.querySelectorAll('.tabs.staff button')]; const rs = bs.map((b) => b.getBoundingClientRect());
        const rows = new Set(rs.map((r) => Math.round(r.top))).size;
        const overlap = rs.some((a, i) => rs.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
        return { n: bs.length, rows, overlap, inside: rs.every((r) => r.left >= 0 && r.right <= innerWidth), cut: bs.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent), minH: Math.min(...rs.map((r) => r.height)), minW: Math.min(...rs.map((r) => r.width)) };
      });
      assert.equal(tabs.n, 4); assert.ok(!tabs.overlap && tabs.inside && !tabs.cut.length, `pestañas mal repartidas: ${JSON.stringify(tabs)}`);
      assert.ok(tabs.rows <= 2 && tabs.minH >= 44 && tabs.minW >= 44, `pestañas: ${JSON.stringify(tabs)}`);
      await shot(S, '3-panel-pestanas');
      ok(dev, `las cuatro pestañas caben (${tabs.rows} fila${tabs.rows > 1 ? 's' : ''}), sin texto cortado ni solapes`);

      await S.click('[data-tab=ajustes]'); await S.waitForSelector('#f-refs');
      await S.fill('#f-hgoal', '3'); await S.fill('#f-mgoal', '2'); await S.fill('#f-refs', `${REF.ref} | ${REF.label}`);
      const selFit = await S.evaluate(() => [...document.querySelectorAll('.field select')].map((s) => {
        const cs = getComputedStyle(s); const ctx = document.createElement('canvas').getContext('2d'); ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const room = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return [...s.options].map((o) => ({ t: o.textContent, w: Math.ceil(ctx.measureText(o.textContent).width), room: Math.floor(room) })).filter((x) => x.w > x.room);
      }).flat());
      assert.deepEqual(selFit, [], 'opciones de los selectores de Ajustes cortadas');
      await S.click('#cfg button[type=submit]'); await S.waitForSelector('.toast');
      await S.click('[data-tab=registrar]'); await S.fill('#f-code', code); await S.click('#lookup button[type=submit]'); await S.waitForSelector('.client');
      await press('mecanicos', 'activate'); await S.waitForSelector('.prog[data-program=mecanicos] [data-act=purchase]');

      // ---------- 4. Sellos: Habituales 3, Mecánicos 2 ----------
      for (let i = 1; i <= 3; i++) await press('habituales', 'purchase');
      await S.waitForSelector('.prog[data-program=habituales] [data-act=redeem]');
      assert.equal(await filled(S, 'habituales'), 3);
      assert.equal(await S.locator('.prog[data-program=habituales] [data-act=redeem]').isDisabled(), true, 'el café no se entrega el mismo día del último sello');
      assert.match(await S.textContent('.prog[data-program=habituales] [data-wait]'), /próxima visita con compra/);
      for (let i = 1; i <= 2; i++) {
        await settle(); await S.check('#valid-mec'); await S.fill('#f-ticket', `V${n}${dev.length}${i}`); await press('mecanicos', 'purchase');
      }
      await S.waitForSelector('.prog[data-program=mecanicos] [data-act=redeem]');
      assert.equal(await S.locator('.prog .gift.ready').count(), 2, 'el regalo pendiente se destaca en el panel');

      // ---------- 5. Selector de empacaduras ----------
      await settle(); await S.check('#valid-mec'); await S.fill('#f-ticket', `CANJE${n}${dev.length}`);
      const sel = await S.evaluate(() => {
        const rows = [...document.querySelectorAll('#gift-ref .pick')]; const r0 = rows[0]?.getBoundingClientRect();
        const cut = [...document.querySelectorAll('#gift-ref b, #gift-ref small')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent);
        return { n: rows.length, ref: rows[0]?.querySelector('b').textContent, desc: rows[0]?.querySelector('small')?.textContent, cut, inside: !!r0 && r0.left >= 0 && r0.right <= innerWidth, checked: document.querySelector('input[name=gift-ref]:checked')?.value, selects: document.querySelectorAll('#gift-ref select').length, tap: r0?.height };
      });
      assert.deepEqual([sel.n, sel.ref, sel.desc, sel.checked, sel.selects], [1, REF.ref, REF.label, REF.ref, 0]);
      assert.ok(sel.inside && !sel.cut.length && sel.tap >= 44, `referencia cortada o fuera de pantalla: ${JSON.stringify(sel)}`);
      await shot(S, '5-canje-mecanicos');
      ok(dev, 'empacaduras: referencia de 30 caracteres y su descripción completas, partidas en líneas sin cortarse');

      // ---------- 6. Avisos y diálogos ----------
      await S.fill('#f-ticket', 'V' + n + dev.length + '1'); // comprobante ya usado en esta tarjeta
      await S.check('#valid-mec'); await S.click('.prog[data-program=mecanicos] [data-act=redeem]');
      await S.waitForSelector('.dialog');
      const dlg = await S.evaluate(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return { r: parseFloat(getComputedStyle(document.querySelector('.dialog')).borderRadius), l: d.left, rt: innerWidth - d.right, b: innerHeight - d.bottom, t: d.top }; });
      assert.ok(dlg.r <= 16 && dlg.l >= 12 && dlg.rt >= 12 && dlg.t >= 8 && dlg.b >= 8, `diálogo: ${JSON.stringify(dlg)}`);
      await shot(S, '6-dialogo'); await S.click('.dialog [data-r="1"]');
      await S.waitForSelector('.dialog:has-text("Entregar las empacaduras")'); await S.click('.dialog [data-r="1"]'); // segundo paso: confirmar la entrega
      await S.waitForSelector('.toast:has-text("ya se registró")');
      const toast = await S.evaluate(() => { const t = document.querySelector('.toast'); const r = t.getBoundingClientRect(); return { r: parseFloat(getComputedStyle(t).borderRadius), l: r.left, rt: innerWidth - r.right, text: t.textContent, lines: Math.round(r.height / parseFloat(getComputedStyle(t).lineHeight)) }; });
      assert.match(toast.text, /ya se registró/); assert.ok(toast.r <= 14 && toast.l >= 12 && toast.rt >= 12, `aviso: ${JSON.stringify(toast)}`);
      await shot(S, '6-aviso');
      ok(dev, `aviso (${toast.lines} línea${toast.lines > 1 ? 's' : ''}, radio ${toast.r}px) y diálogo (radio ${dlg.r}px) con márgenes ≥ 12px`);
      await sleep(900);

      // ---------- 7. El cliente ve el regalo pendiente ----------
      await C.reload(); await C.waitForSelector('.tabs.two');
      await C.click('.tabs [data-program=habituales]'); await C.waitForSelector('.placa:not(.mec)');
      assert.equal(await C.locator('.slot.on').count(), 3); assert.equal(await C.locator('.gift.ready').count(), 1);
      assert.match(await C.textContent('.status'), /Café gratis desbloqueado: se entrega en tu próxima visita con compra/);
      assert.match(await C.textContent('.reward h2'), /Regalo pendiente/); assert.match(await C.textContent('.reward'), /Esa visita se usa para el café y no suma sello/);
      const cupOk = await C.evaluate(() => (() => { const sv = [...document.querySelectorAll('.slot.on svg')]; return sv.length === 3 && sv.every((v) => (v.querySelector('path').getAttribute('d') || '').startsWith('M4.5 9h11')); })());
      assert.ok(cupOk, 'Habituales conserva la taza'); await shot(C, '7-habituales-pendiente');
      await C.click('.tabs [data-program=mecanicos]'); await C.waitForSelector('.placa.mec');
      assert.equal(await C.locator('.slot.on').count(), 2); assert.equal(await C.locator('.gift.ready').count(), 1);
      assert.equal((await C.textContent('.placa .status')).trim(), 'En tu próxima compra de repuestos te regalamos 5 empacaduras de portafiltro');
      assert.match(await C.textContent('.gift'), /5 empacaduras/);
      const tool = await C.evaluate(() => (() => { const sv = [...document.querySelectorAll('.slot.on svg')]; return sv.length === 2 && sv.every((v) => (v.querySelector('path').getAttribute('d') || '').startsWith('M14.7 6.3')); })());
      assert.ok(tool, 'Mecánicos usa la herramienta, no la taza');
      const qr = await C.evaluate(() => {
        const lum = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const box = document.querySelector('.qrbox'); const bg = getComputedStyle(box).backgroundColor; const code = document.querySelector('#code');
        const chain = []; for (let e = code; e && !e.matches('.placa'); e = e.parentElement) chain.push(getComputedStyle(e).backgroundColor);
        return { bg, opaqueLight: chain.some((c) => { const m = c.match(/[\d.]+/g).map(Number); return (m[3] ?? 1) > 0.5 && lum(c) > 0.5; }), codeLum: lum(getComputedStyle(code).color), noteLum: lum(getComputedStyle(document.querySelector('.qr-note')).color) };
      });
      assert.ok(!qr.opaqueLight, `fondo claro detrás del texto del QR: ${JSON.stringify(qr)}`); assert.ok(qr.codeLum > 0.6 && qr.noteLum > 0.35, `el texto del QR no se lee: ${JSON.stringify(qr)}`);
      await noOverflow(C, 'mecánicos'); await shot(C, '7-mecanicos-pendiente');
      ok(dev, 'regalo pendiente destacado en ambas tarjetas; Mecánicos con herramientas y texto del QR legible sobre fondo oscuro');

      // ---------- 8. Separación de permisos en la vista del cliente ----------
      const staffOnly = await C.evaluate(() => ['#f-ticket', '#f-series', '#f-note', '#gift-ref', 'input[name=gift-ref]', '#valid-mec', '[data-act]', '.prog', '#rec-open', '#cfg', 'select', 'textarea', '[data-tab]', '.erase'].filter((s) => document.querySelector(s)));
      assert.deepEqual(staffOnly, [], 'controles del personal visibles para el cliente');
      await C.goto(stack.origin + '/#personal'); await C.waitForSelector('#login');
      assert.equal(await C.locator('.client, [data-tab], #lookup').count(), 0, 'un cliente no entra al panel');
      await C.evaluate(async () => { const r = await fetch('/rest/v1/rpc/club_find_customers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"p_query":"a"}' }); window.__s = r.status; });
      assert.notEqual(await C.evaluate(() => window.__s), 200, 'el servidor no atiende búsquedas sin sesión del personal');
      ok(dev, 'el cliente solo ve su tarjeta: sin controles de comprobante, referencias, validación ni entrega; #personal pide acceso');

      // ---------- 9. Entregas y reinicio (lógica intacta) ----------
      await S.fill('#f-ticket', `CANJE${n}${dev.length}`); await S.check('#valid-mec');
      await press('mecanicos', 'redeem'); await sleep(300);
      await S.waitForFunction(() => document.querySelectorAll('.prog[data-program=mecanicos] .slot.on').length === 0, null, { timeout: 6000 });
      // La undécima visita es otro día: se atrasa lo registrado y se vuelve a abrir la ficha.
      { const c = await stack.pool.connect(); try { await c.query('begin'); await c.query('set local session_replication_role = replica'); await c.query("update club.events set ts = ts - interval '1 day' where code = $1", [code]); await c.query('commit'); } finally { c.release(); } }
      await S.reload(); await S.waitForSelector('#lookup'); await S.fill('#f-code', code); await S.click('#lookup button[type=submit]'); await S.waitForSelector('.client');
      assert.equal(await S.locator('.prog[data-program=habituales] [data-wait]').count(), 0);
      await press('habituales', 'redeem'); await S.waitForFunction(() => document.querySelectorAll('.prog[data-program=habituales] .slot.on').length === 0, null, { timeout: 6000 });
      await C.goto(stack.origin + '/'); await C.waitForSelector('.tabs.two'); await C.click('.tabs [data-program=mecanicos]'); await C.waitForSelector('.placa.mec');
      assert.equal(await C.locator('.slot.on').count(), 0); assert.equal(await C.locator('.gift.ready').count(), 0);
      const hist = await C.textContent('.history');
      assert.match(hist, /Entrega de 5 empacaduras/); assert.ok(!hist.includes(REF.ref), 'el historial del cliente no muestra la referencia de empacadura');
      ok(dev, 'canje y reinicio a cero; el historial del cliente no expone la referencia');

      if (errs.length) throw new Error('errores de consola: ' + [...new Set(errs)].join(' | '));
      // deja las metas como las acordadas (10 y 5) para el siguiente dispositivo
      await S.click('[data-tab=ajustes]'); await S.waitForSelector('#f-hgoal'); await S.fill('#f-hgoal', '10'); await S.fill('#f-mgoal', '5');
      await S.click('#cfg button[type=submit]'); await S.waitForSelector('.toast:has-text("uardad")');
      await ctxC.close(); await ctxS.close();
    }
    console.log('\nVISUAL OK');
  } finally { await browser.close(); await stack.stop(); }
})().catch((e) => { console.error('FALLÓ', e); process.exit(1); });
