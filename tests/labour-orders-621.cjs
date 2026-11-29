// 6.2.1 (owner's findings, 29 Nov 2026):
// 1. "we order some items earlier day of the event as well": an order or purchase delivered before the event day is not
//    flagged as "sent for another date"; only a move of the event after it was made is (it remembers forDate).
// 2. "after adding 1 item (specialist cook) it is not allowing to add another unless I click Edit and scroll down": the
//    labour card has "+ Add", and a new worker line opens in view with its first box ready.
// 3. "labour sheet has a side ways scroll": a long dish name in a cook's line wraps instead of widening the sheet.
// Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const CHAAT = 'Chaat – चाट', COOK = 'Specialist Cook – स्पेशल आचारी';
const pickTime = async (p, id) => { await p.fill(`#${id}-t`, '7:30'); await p.locator(`#${id}-pm`).click(); };
const o = (id, date, x = {}) => ({ id, head: CHAAT, venId: 'cs', plates: 200, status: 'sent', date, time: '18:00', at: new Date().toISOString(), messages: [], ...x });
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'cs', name: 'Sample Chaat Stall', cat: 'Live Counter', specialty: CHAAT, phone: '9000000001' }, { id: 'cc', name: 'Sample Cook Team', cat: 'Labour', specialty: COOK, phone: '9000000011' },
    { id: 'ff', name: 'Sample Frozen Foods', cat: 'Raw Material', phone: '9000000003' }],
  events: [{ id: 'E', name: 'Sample Day Before', date: day(8), venue: 'Sample Lawns', type: 'Wedding – लग्न', billing: 200000, guests: 300, photoIds: [], meals: ['dinner'], mealPlan: { dinner: { guests: 300, rate: 650 } },
    dishes: [{ name: 'Dal Makhani', meal: 'dinner', cat: 'dal' }, { name: 'Hyderabadi Veg Dum Biryani with Mirchi ka Salan and Burani Raita', meal: 'dinner', cat: 'rice' },
      { name: 'Pani Puri', meal: 'dinner', head: CHAAT }, { name: 'Spring Rolls', meal: 'dinner', src: 'buy' }],
    orders: [], purchases: [{ id: 'p1', item: 'Spring Rolls', src: 'buy', venId: 'ff', qty: 300, unit: 'pcs', date: day(7), time: '18:00', status: 'confirmed', forDate: day(8), at: new Date().toISOString(), messages: [] }],
    labour: { rows: [{ id: 'j1', job: true, role: COOK, meal: 'dinner', people: 2, rate: 6000, venId: 'cc', dishes: ['Dal Makhani'] }] } }] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const setData = mut => p.evaluate(async m => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; new Function('d', m)(d); d.events.forEach(e => delete e._rev); await db.importAllData(d, 'replace'); }, mut);
  const openEvent = async () => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]').first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());

  await test('an order made for delivery the day before is saved with the event date it is for, and not flagged', async () => {
    await openEvent();
    await p.locator('[data-action="order-new"]').first().click(); await p.waitForSelector('#ord-modal.active');
    await p.selectOption('#ord-ven', 'cs'); await p.fill('#ord-plates', '250'); await p.fill('#ord-date', day(7)); await pickTime(p, 'ord-time');
    await p.locator('#btn-send-ord').click(); await p.waitForTimeout(500);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-modal [data-action="close-modal"], #ask-actions button').last().click().catch(() => {}); await p.waitForTimeout(300); }
    const ord = (await dump()).events[0].orders[0];
    assert.deepEqual([ord.date, ord.forDate], [day(7), day(8)]);
    await openEvent();
    assert.equal(await p.locator('#menu-orders [data-off-date]').count(), 0, 'day-before order and purchase: no "sent for another date"');
  });

  await test('moving the event still flags what was made for the old date, including a day-before delivery', async () => {
    await setData(`d.events[0].date = '${day(12)}'`);
    await openEvent();
    assert.equal(await p.locator('#menu-orders [data-off-date]').count(), 2, 'the order and the purchase');
  });

  await test('older records without the event date: up to 3 days before is taken as planned; further or after is flagged', async () => {
    await setData(`const e = d.events[0]; e.date = '${day(8)}'; e.purchases = []; e.orders = [${JSON.stringify(o('a', day(7)))}, ${JSON.stringify({ ...o('b', day(3)), head: 'Dosa – डोसा' })}, ${JSON.stringify({ ...o('c', day(9)), head: 'Chinese – चायनीज' })}];
      e.dishes.push({ name: 'Mini Dosa', meal: 'dinner', head: 'Dosa – डोसा' }, { name: 'Hakka Noodles', meal: 'dinner', head: 'Chinese – चायनीज' });`);
    await openEvent();
    const flagged = await p.locator('#menu-orders [data-off-date]').evaluateAll(els => els.map(e => e.closest('[data-counter]')?.dataset.counter));
    assert.deepEqual(flagged.sort(), ['Chinese – चायनीज', 'Dosa – डोसा'], 'day before: fine; 5 days before or after: flagged');
  });

  await test('a malformed event date on an order is refused by backups', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; d.events[0].orders[0].forDate = 'soon';
      try { await db.importAllData(d, 'replace'); return 'accepted'; } catch (e) { return e.message; } });
    assert.match(r, /Invalid order/);
  });

  await test('labour card: "+ Add" opens the sheet with a new worker line in view and ready', async () => {
    await openEvent();
    await p.locator('[data-action="lab-add"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(900);
    assert.equal(await p.locator('#lab-rows [data-lab]').count(), 2);
    const last = p.locator('#lab-rows [data-lab]').last(), box = await last.boundingBox();
    assert.ok(box.y >= 0 && box.y < 600, `new line in view (top ${Math.round(box.y)})`);
    assert.equal(await p.evaluate(() => !!document.activeElement?.closest('#lab-rows [data-lab]:last-child')), true, 'its first box has the focus');
    await p.locator('#btn-lab-add').click(); await p.waitForTimeout(700);
    assert.equal(await p.locator('#lab-rows [data-lab]').count(), 3);
    const b3 = await p.locator('#lab-rows [data-lab]').last().boundingBox(); assert.ok(b3.y >= 0 && b3.y < 600, 'the next one too');
  });

  await test('labour sheet: no sideways scroll at 360 px, even with a long dish name and both languages', async () => {
    await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
    for (const lang of ['en', 'both']) {
      await p.evaluate(l => localStorage.setItem('ffv2_lang', l), lang); await openEvent();
      await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(500);
      const w = await p.evaluate(() => { const s = document.querySelector('#lab-modal .sheet'); return [s.scrollWidth, s.clientWidth]; });
      assert.ok(w[0] <= w[1], `${lang}: ${w}`);
      await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
      if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
    }
    await p.evaluate(() => localStorage.setItem('ffv2_lang', 'en'));
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'labour-orders-621 FAIL' : 'labour and orders 6.2.1 PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('labour-orders-621 FAIL'); process.exit(1); });
