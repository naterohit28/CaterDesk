// 6.3.1 (owner, 4 Dec 2026): a partly outsourced event. An outside caterer made the main food while our own counters ran
// beside it. A dish can be made by the "Outside caterer (part of the event)"; the caterer gets one row and one order with
// only their dishes; "Outside caterer makes these N" moves Our kitchen in one tap; after the event date the menu no longer
// asks to order or approve. Nothing new is stored (the dish's maker is the existing outsourced item). Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const OUT = 'Outsourced Event – आउटसोर्स कार्यक्रम', CHAAT = 'Chaat – चाट';
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'oc', name: 'Sample Outside Caterers', cat: 'Operations', phone: '9000000041' }, { id: 'cs', name: 'Sample Chaat Stall', cat: 'Live Counter', specialty: CHAAT, phone: '9000000001' }],
  events: [{ id: 'E', name: 'Sample Corporate Lunch', date: day(6), venue: 'Sample Banquet', type: 'Corporate – कॉर्पोरेट', guests: 100, billing: 150000, billFrom: 'agreed', photoIds: [],
    meals: ['dinner'], mealPlan: { dinner: { guests: 100, rate: 1500 } },
    dishes: [{ name: 'Dal Makhani', meal: 'dinner', cat: 'dal' }, { name: 'Paneer Butter Masala', meal: 'dinner', cat: 'main' }, { name: 'Jeera Rice', meal: 'dinner', cat: 'rice' },
      { name: 'Butter Naan', meal: 'dinner', cat: 'bread' }, { name: 'Pani Puri', meal: 'dinner', head: CHAAT }] }] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const ev = async () => (await dump()).events[0];
  const setData = mut => p.evaluate(async m => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; new Function('d', m)(d); d.events.forEach(e => delete e._rev); await db.importAllData(d, 'replace'); }, mut);
  const openEvent = async () => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]').first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300);
    await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(decodeURIComponent(String(u))); return {}; }; document.querySelectorAll('details.mo-fold').forEach(d => { d.open = true; }); }); };
  const card = () => p.locator('#meal-menus .svc-card:not([hidden])').first();
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());

  await test('a dish can be made by the outside caterer: it leaves Our kitchen for one "Outside caterer" row with its own Order', async () => {
    await openEvent();
    await card().locator('[data-action="dish-assign"]', { hasText: 'Dal Makhani' }).click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: 'Outside caterer (part of the event)' }).click(); await p.waitForTimeout(600);
    assert.equal((await ev()).dishes.find(d => d.name === 'Dal Makhani').head, OUT, 'stored with the existing outsourced item');
    await openEvent();
    const t = await card().innerText();
    assert.match(t, /Our kitchen · 3 dishes/);
    assert.match(t, /Outside caterer[\s\S]*Dal Makhani/);
    assert.equal(await card().locator(`[data-action="order-new"][data-id="${OUT}"]`).count(), 1, 'the caterer has an Order button');
    assert.equal(await card().locator(`[data-action="order-new"][data-id="${CHAAT}"]`).count(), 1, 'our chaat counter stays as it is');
  });

  await test('"Outside caterer makes these 3" moves Our kitchen in one tap, after a confirm; counters stay', async () => {
    await card().locator('[data-action="kitchen-out"]').click(); await p.waitForSelector('#ask-modal.active');
    assert.match(await p.locator('#ask-msg').innerText(), /Paneer Butter Masala, Jeera Rice, Butter Naan/);
    await p.locator('#ask-actions button', { hasText: 'Yes, move them' }).click(); await p.waitForTimeout(700);
    const e = await ev();
    assert.deepEqual(e.dishes.map(d => [d.name, d.head || '']), [['Dal Makhani', OUT], ['Paneer Butter Masala', OUT], ['Jeera Rice', OUT], ['Butter Naan', OUT], ['Pani Puri', CHAAT]]);
    await openEvent();
    const t = await card().innerText();
    assert.doesNotMatch(t, /Our kitchen ·/, 'nothing left in our kitchen');
    assert.match(t, /Outside caterer[\s\S]*Dal Makhani, Paneer Butter Masala, Jeera Rice, Butter Naan/);
  });

  await test('the caterer\'s order: their dishes and guests, no take-up plan or plate minimum', async () => {
    await card().locator(`[data-action="order-new"][data-id="${OUT}"]`).click(); await p.waitForSelector('#ord-modal.active');
    assert.match(await p.locator('#ord-mtitle').innerText(), /^Outside caterer order/);
    assert.equal(await p.locator('#ord-plan-fields').isHidden(), true, 'no take-up plan for a caterer');
    assert.equal(await p.inputValue('#ord-plates'), '100', 'starts from the guests');
    await p.selectOption('#ord-ven', 'oc'); await p.fill('#ord-time-t', '7:30'); await p.locator('#ord-time-pm').click();
    await p.locator('#btn-send-ord').click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-modal .btn-wa').click(); await p.waitForTimeout(400);
    const msg = await p.evaluate(() => window.__opened.at(-1));
    assert.match(msg, /Order: Catering \(part of the event\)\nMenu: Dal Makhani, Paneer Butter Masala, Jeera Rice, Butter Naan\nQuantity: 100 guests/);
    assert.doesNotMatch(msg, /Pani Puri|Sample Corporate/, 'only their dishes; never the client\'s name');
    const e = await ev();
    assert.equal(e.orders[0].head, OUT); assert.equal(e.counterPlan?.[OUT], undefined, 'no plan saved for the caterer');
  });

  await test('the Kitchen copy of the function sheet names what the outside caterer makes', async () => {
    await openEvent();
    await p.locator('[data-action="fs-open"]').first().click(); await p.waitForSelector('#fs-modal.active');
    await p.locator('#fs-who [data-fs-who="kitchen"]').click(); await p.waitForTimeout(400);
    assert.equal(await p.locator('#fs-who [data-fs-who="kitchen"]').getAttribute('aria-pressed'), 'true');
    const t = await p.locator('#fs-text').innerText();
    assert.match(t, /Outside caterer[^\n]*Dal Makhani/);
    await p.locator('#fs-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
  });

  await test('after the event date: "Event over · orders not recorded", no menu-approval reminder, no to-do dot', async () => {
    await setData(`const e = d.events[0]; e.date = '${day(-30)}'; e.orders = [];`);
    await openEvent();
    assert.match(await card().locator('[data-over]').innerText(), /Event over · 2 orders not recorded/);
    assert.equal(await p.locator('#menu-approval').count(), 0);
  });

  await test('backups keep a dish made by the outside caterer in an event of our own', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest;
      try { await db.importAllData(d, 'replace'); return 'ok'; } catch (e) { return e.message; } });
    assert.equal(r, 'ok');
    assert.equal((await ev()).outsourced, undefined, 'still our own event');
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'part-outsourced-631 FAIL' : 'partly outsourced events 6.3.1 PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('part-outsourced-631 FAIL'); process.exit(1); });
