// 6.6.2 (owner, 6 Dec 2026, phone use of 6.6.1): every message can be checked and changed before it goes.
// - order sheets: a box changed after the words were edited offers Keep my words beside Use CaterDesk's words (the
//   owner's counter-setup order was blocked and the only way out threw the words away);
// - extras and other items carry their quantity in words (Hall setup); the record keeps 1 piece for older versions;
// - vendor (counter) orders get the same editable message;
// - reminders, the cook's menu, WhatsApp links (dues, receipts, payment reminders) open a sheet with editable words;
//   the extra-plates request saves the words that are sent; cook menus given are kept on the event.
// Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const CHAAT = 'Chaat – चाट', DOSA = 'Dosa – डोसा', B = 'Boys – बॉईज', MC = 'Main Cook – मुख्य आचारी';
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'v1', name: 'Sample Chaat Stall', cat: 'Live Counter', phone: '9000000001' }, { id: 'dec', name: 'Sample Decor', cat: 'Operations', phone: '9000000040' },
    { id: 'by', name: 'Sample Boys Team', cat: 'Labour', specialty: B, phone: '9000000002' }, { id: 'ck', name: 'Sample Main Cook', cat: 'Labour', specialty: MC, phone: '9000000005' }],
  events: [{ id: 'W', name: 'Sample Client Wedding', date: day(6), venue: 'Sample Hall', locality: 'Sample Area', mobile: '9111111111', type: 'Wedding – लग्न', billing: 300000, guests: 300, photoIds: [], meals: ['dinner'],
    mealPlan: { dinner: { guests: 300, rate: 600 } }, dishes: [{ name: 'Pani Puri', head: CHAAT, meal: 'dinner' }, { name: 'Masala Dosa', head: DOSA, meal: 'dinner' }, { name: 'Dal Tadka', head: '', meal: 'dinner' }],
    extras: [{ id: 'x2', name: 'Counter setup', charge: 'fixed', amt: 5000 }],
    orders: [{ id: 'o1', head: CHAAT, venId: 'v1', plates: 250, date: day(6), time: '19:00', status: 'sent', at: '2026-11-01T10:00:00.000Z' }],
    labour: { rows: [{ id: 'r1', role: B, venId: 'by', rate: 0, counts: { m: 18 } }, { id: 'c1', role: MC, venId: 'ck', job: true, people: 3, meal: 'dinner', rate: 6000 }] } }] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); await tidy(); } };
  const tidy = async () => { for (let i = 0; i < 4; i++) { if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').last().click().catch(() => {}); await p.waitForTimeout(250); continue; }
    const m = p.locator('.modal-ov.active [data-action="close-modal"]').first(); if (!(await m.count())) break; await m.click().catch(() => {}); await p.waitForTimeout(300); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const ev = async () => (await dump()).events.find(e => e.id === 'W');
  const wa = () => p.evaluate(() => window.__wa.map(u => decodeURIComponent(u.split('text=')[1] || '')));
  const sheetWords = () => p.locator('#wa-words').inputValue();
  const openEvent = async () => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.evaluate(() => { navigator.clipboard.writeText = async () => {}; window.__wa = []; window.open = u => { window.__wa.push(u); return {}; }; });
    await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]', { hasText: 'Sample Client Wedding' }).first().click(); await p.waitForSelector('#tab-evdetail.active'); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());
  await openEvent();

  await test('the owner\'s counter setup: quantity in words, words edited, then the time set: Keep my words sends the edited words', async () => {
    await p.locator('[data-action="extra-order"][data-id="x2"]').click(); await p.waitForSelector('#buy-modal.active'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#buy-qtext-f').isVisible(), true, 'extras can say the quantity in words');
    await p.selectOption('#buy-ven', 'dec'); await p.locator('#buy-qty').fill(''); await p.locator('#buy-qtext').fill('Hall setup'); await p.waitForTimeout(200);
    assert.match(await p.locator('#buy-text').inputValue(), /\nQuantity: Hall setup\n/);
    const mine = (await p.locator('#buy-text').inputValue()) + '\nBring 2 extra skirting cloths.';
    await p.locator('#buy-text').fill(mine); await p.waitForTimeout(150);
    await p.locator('#buy-time-t').fill('7'); await p.locator('#buy-time-am').click(); await p.waitForTimeout(250);
    assert.equal(await p.locator('[data-buy-stale]').count(), 1, 'a box changed after the edit: look again');
    assert.equal(await p.locator('#buy-text').inputValue(), mine, 'the edited words are kept');
    await p.locator('#btn-send-buy').click(); await p.waitForTimeout(300);
    assert.match(await p.locator('#buy-modal').innerText(), /tap Keep my words or Use CaterDesk’s words first/);
    assert.equal((await p.locator('#buy-modal .field-error:not([hidden])').allInnerTexts()).filter(t => /box changed/.test(t)).length, 1, 'said once');
    await p.locator('[data-action="buy-keep-text"]').click(); await p.waitForTimeout(200);
    assert.equal(await p.locator('[data-buy-stale]').count(), 0);
    await p.locator('#btn-send-buy').click(); await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(900);
    if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    const po = (await ev()).purchases.find(x => x.item === 'Counter setup');
    assert.equal(po.qtyText, 'Hall setup'); assert.equal(po.qty, 1); assert.equal(po.unit, 'pcs', 'older versions still open it');
    assert.equal(po.messages.at(-1).text, mine.trim()); assert.equal(po.time, '07:00');
    await p.waitForTimeout(300); assert.match(await p.locator('[data-xt-order="x2"]').innerText(), /Sample Decor · Hall setup/);
  });

  await test('staff booking: Keep my words after a box changes', async () => {
    await p.locator('[data-action="lab-send"][data-id="by"]').first().click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(250);
    const mine = (await p.locator('#lo-text').inputValue()) + '\nGate 2.';
    await p.locator('#lo-text').fill(mine); await p.locator('#lo-q-r1').fill('20'); await p.waitForTimeout(200);
    assert.equal(await p.locator('[data-lo-stale]').count(), 1);
    await p.locator('[data-action="lo-keep-text"]').click(); await p.waitForTimeout(200);
    assert.equal(await p.locator('[data-lo-stale]').count(), 0); assert.equal(await p.locator('#lo-text').inputValue(), mine);
    await p.locator('#lo-modal [data-action="close-modal"]').click(); await p.waitForTimeout(400);
  });

  await test('vendor (counter) order: the message is shown and can be changed; the saved message is the edited one', async () => {
    await openEvent();
    await p.locator(`[data-action="order-new"][data-id="${DOSA}"]`).first().click(); await p.waitForSelector('#ord-modal.active'); await p.waitForTimeout(250);
    await p.selectOption('#ord-ven', 'v1'); await p.locator('#ord-plates').fill('260'); await p.waitForTimeout(200);
    if (!(await p.locator('#ord-time').inputValue())) { await p.locator('#ord-time-t').fill('7'); await p.locator('#ord-time-pm').click(); }
    await p.waitForTimeout(200);
    assert.match(await p.locator('#ord-text').inputValue(), /^Namaste! New order:\nCounter: Dosa\n[\s\S]*Quantity: 260 plates/);
    const mine = (await p.locator('#ord-text').inputValue()) + '\nExtra chutney please.';
    await p.locator('#ord-text').fill(mine); await p.locator('#ord-plates').fill('270'); await p.waitForTimeout(200);
    await p.locator('#btn-save-ord').click(); await p.waitForTimeout(300);
    assert.equal(await p.locator('#ord-modal.active').count(), 1, 'not saved while the words are not checked');
    await p.locator('[data-action="ord-keep-text"]').click(); await p.waitForTimeout(150);
    await p.locator('#btn-save-ord').click(); await p.waitForSelector('#ask-modal.active');
    assert.match(await p.locator('#ask-modal').innerText(), /plates, date and ready-by time/);
    await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(900);
    const o = (await ev()).orders.find(x => x.venId === 'v1' && x.plates === 270);
    assert.ok(o, 'saved with the boxes'); assert.equal(o.messages.at(-1).text, mine.trim());
  });

  await test('a reminder: checked and changed in a sheet; Cancel opens nothing and notes nothing', async () => {
    await openEvent();
    const remind = async () => { await p.locator('[data-action="order-status"][data-id="o1"]').first().click(); await p.waitForSelector('#ask-modal.active');
      await p.locator('#ask-actions button', { hasText: 'Remind to confirm' }).click(); };
    await remind();
    await p.waitForSelector('#wa-words');
    assert.match(await sheetWords(), /^Namaste! A reminder for this order:/);
    await p.locator('#ask-actions button').last().click(); await p.waitForTimeout(300);
    assert.deepEqual(await wa(), []); assert.equal((await ev()).orders.find(x => x.id === 'o1').reminded, undefined);
    await remind(); await p.waitForSelector('#wa-words');
    await p.locator('#wa-words').fill((await sheetWords()) + '\nCall me once loaded.'); await p.waitForTimeout(100);
    assert.equal(await p.locator('#wa-edited').isVisible(), true);
    await p.locator('#ask-actions .btn-wa').click(); await p.waitForTimeout(500);
    assert.match((await wa()).at(-1), /Call me once loaded\.$/);
    assert.equal((await ev()).orders.find(x => x.id === 'o1').reminded.length, 1);
  });

  await test('a WhatsApp link (payment reminder, dues, receipt): its words open in the sheet first', async () => {
    await p.evaluate(() => { const a = document.createElement('a'); a.href = 'https://wa.me/919111111111?text=' + encodeURIComponent('Namaste! Sample reminder'); a.id = 'tlink'; a.textContent = 'x'; a.style.cssText = 'position:fixed;top:90px;left:10px;z-index:5;padding:10px;background:#fff'; document.body.appendChild(a); });
    await p.locator('#tlink').click(); await p.waitForSelector('#wa-words');
    assert.equal(await sheetWords(), 'Namaste! Sample reminder');
    await p.locator('#wa-words').fill('Namaste! Sample reminder, changed'); await p.locator('#ask-actions .btn-wa').click(); await p.waitForTimeout(300);
    assert.match((await p.evaluate(() => window.__wa.at(-1))), /^https:\/\/wa\.me\/919111111111\?text=Namaste!%20Sample%20reminder%2C%20changed$/);
    await p.evaluate(() => document.getElementById('tlink').remove());
  });

  await test('the cook\'s menu: words checked in the sheet; what was given is kept and shown under Send menu', async () => {
    await openEvent();
    await p.locator('[data-action="cook-menu"][data-id="c1"]').click(); await p.waitForSelector('#cm-modal.active'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#cm-sent').isVisible(), false);
    await p.locator('#btn-cm-wa').click(); await p.waitForSelector('#wa-words');
    const mine = (await sheetWords()) + '\nLess oil.';
    await p.locator('#wa-words').fill(mine); await p.locator('#ask-actions .btn-wa').click(); await p.waitForTimeout(800);
    const log = (await ev()).sentLog;
    assert.equal(log.length, 1); assert.equal(log[0].kind, 'menu'); assert.equal(log[0].how, 'wa'); assert.equal(log[0].text, mine.trim()); assert.equal(log[0].venId, 'ck');
    assert.match(await p.locator('#cm-sent').innerText(), /Menus given to this cook \(1\)/);
  });

  await test('backup and restore keep the quantity in words and the kept menus; an invalid one is refused', async () => {
    const d = await dump();
    const back = await p.evaluate(async d => { const db = await import('./db.js'); await db.importAllData(d, 'replace'); return db.exportAllData(); }, d);
    const e = back.events.find(x => x.id === 'W');
    assert.equal(e.purchases.find(x => x.item === 'Counter setup').qtyText, 'Hall setup'); assert.equal(e.sentLog.length, 1);
    const bad = await p.evaluate(async d => { const db = await import('./db.js'); const x = structuredClone(d); x.events[0].sentLog[0].how = 'sent';
      try { await db.importAllData(x, 'replace'); return 'accepted'; } catch (err) { return 'refused'; } }, back);
    assert.equal(bad, 'refused', 'a kept message is never marked sent');
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'message-words-662 FAIL' : 'Every message checked and changeable, Keep my words, quantity in words, kept menus PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('message-words-662 FAIL'); process.exit(1); });
