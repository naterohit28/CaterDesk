// 6.2.1 (owner's findings, 29 Nov 2026):
// 1. "we order some items earlier day of the event as well": an order or purchase delivered before the event day is not
//    flagged as "sent for another date"; only a move of the event after it was made is (it remembers forDate).
// 2. "after adding 1 item (specialist cook) it is not allowing to add another unless I click Edit and scroll down": the
//    labour card has "+ Add", and a new worker line opens in view with its first box ready.
// 3. "labour sheet has a side ways scroll": a long dish name in a cook's line wraps instead of widening the sheet.
// 4. "in any big event there will be 4-5 types of labours ... and specialist cooks": the sheet is compact, grouped lines
//    with one summary row each; a line opens to change it, one at a time; money and saved data unchanged.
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
  const lineAmtOf = r => r.kind === 'x' ? r.count * r.rate : r.job ? Number(r.rate) || 0 : Object.values(r.counts || {}).reduce((s, n) => s + n, 0) * (Number(r.rate) || 0);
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

  await test('older records without the made-for date: up to 3 days before is not flagged (shown as "check"); further or after is flagged', async () => {
    await setData(`const e = d.events[0]; e.date = '${day(8)}'; e.purchases = []; e.orders = [${JSON.stringify(o('a', day(7)))}, ${JSON.stringify({ ...o('b', day(3)), head: 'Dosa – डोसा' })}, ${JSON.stringify({ ...o('c', day(9)), head: 'Chinese – चायनीज' })}];
      e.dishes.push({ name: 'Mini Dosa', meal: 'dinner', head: 'Dosa – डोसा' }, { name: 'Hakka Noodles', meal: 'dinner', head: 'Chinese – चायनीज' });`);
    await openEvent();
    const flagged = await p.locator('#menu-orders [data-off-date]').evaluateAll(els => els.map(e => e.closest('[data-counter]')?.dataset.counter));
    assert.deepEqual(flagged.sort(), ['Chinese – चायनीज', 'Dosa – डोसा'], 'day before: fine; 5 days before or after: flagged');
  });

  await test('CTO review: a meal service with its own date: an order made for it is checked against that date, not the event date', async () => {
    const DOSA = 'Dosa – डोसा';
    await setData(`const e = d.events[0]; e.date = '${day(8)}'; e.purchases = [];
      e.services = [{ id: 's1', meal: 'dinner' }, { id: 's2', meal: 'dinner', date: '${day(10)}', guests: 50 }];
      e.dishes = e.dishes.filter(x => x.head !== '${DOSA}' && x.head !== 'Chinese – चायनीज'); e.dishes.push({ name: 'Mini Dosa', meal: 'dinner', head: '${DOSA}', svc: 's2' });
      e.orders = [${JSON.stringify({ ...o('d', day(9)), head: DOSA, svc: 's2', forDate: day(10) })}];`);
    await openEvent();
    assert.equal(await p.locator('#menu-orders [data-off-date]').count(), 0, 'delivered the day before the second dinner: fine');
    await setData(`d.events[0].date = '${day(7)}'`); await openEvent();
    assert.equal(await p.locator('#menu-orders [data-off-date]').count(), 0, 'the event moved, the second dinner kept its own date: still fine');
    await setData(`d.events[0].services[1].date = '${day(11)}'`); await openEvent();
    assert.equal(await p.locator('#menu-orders [data-off-date]').count(), 1, 'the second dinner moved: flagged');
  });

  await test('CTO review: an older order (no made-for date) a day early is shown as "check", not as planned; moving the event then flags it', async () => {
    await setData(`const e = d.events[0]; e.date = '${day(8)}'; delete e.services; e.purchases = []; e.orders = [${JSON.stringify(o('L', day(7)))}];`);
    await openEvent();
    assert.equal(await p.locator('#menu-orders [data-off-date]').count(), 0);
    assert.match(await p.locator('#menu-orders [data-early-guess]').innerText(), /Delivery 1 day before – an older order: check it is planned/);
    await p.locator('[data-action="open-ev-edit"]').first().dispatchEvent('click'); await p.waitForSelector('#ev-modal.active');
    await p.fill('#ev-date', day(9)); await p.locator('#btn-save-event').click(); await p.waitForTimeout(800);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(500); }
    const ord = (await dump()).events[0].orders[0];
    assert.equal(ord.forDate, day(8), 'it keeps the date it was made for');
    await openEvent();
    assert.equal(await p.locator('#menu-orders [data-off-date]').count(), 1, 'moved by one day: flagged');
    await setData(`d.events[0].date = '${day(8)}'`);
  });

  await test('backups refuse a made-for date that is not a real calendar date', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; d.events[0].orders[0].forDate = '2026-02-30';
      try { await db.importAllData(d, 'replace'); return 'accepted'; } catch (e) { return e.message; } });
    assert.match(r, /Invalid order/);
  });

  await test('a malformed event date on an order is refused by backups', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; d.events[0].orders[0].forDate = 'soon';
      try { await db.importAllData(d, 'replace'); return 'accepted'; } catch (e) { return e.message; } });
    assert.match(r, /Invalid order/);
  });

  await test('labour card: "+ Add" opens the sheet with a new worker line in view and ready', async () => {
    await openEvent();
    await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-add"]').click(); await p.waitForSelector('#aw-modal.active');
    await p.locator('[data-aw-act="old"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(900);   // 6.7 Stage 2a: + Add → Workers is the Add workers form; with no plan it offers the single worker line
    assert.equal(await p.locator('#lab-rows [data-lab]').count(), 2);
    const box = await p.locator('#lab-rows [data-lab="1"]').boundingBox();
    assert.ok(box.y >= 0 && box.y < 600, `new line in view (top ${Math.round(box.y)})`);
    assert.equal(await p.evaluate(() => document.activeElement?.closest('#lab-rows [data-lab]')?.dataset.lab), '1', 'its first box has the focus');
    await p.locator('#btn-lab-add').click(); await p.waitForTimeout(700);
    assert.equal(await p.locator('#lab-rows [data-lab]').count(), 3);
    const b3 = await p.locator('#lab-rows [data-lab="2"]').boundingBox(); assert.ok(b3.y >= 0 && b3.y < 600, 'the next one too');
    assert.equal(await p.locator('#lab-rows .lab-line.open').count(), 1, 'one line open at a time');
  });

  await test('compact sheet: lines grouped by shift / by order / fare, one summary row each; tap opens one; missing details in orange; money unchanged', async () => {
    await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
    const R = (id, role, x) => ({ id, role, rate: 700, ...x });
    await setData(`d.events[0].labour = { rows: [${JSON.stringify([R('r1', 'Rojiya Labour – रोजीया मजूर', { counts: { m: 10, e: 25, n: 8 }, asked: 40 }), R('r2', 'Ghati – घाटी', { counts: { e: 12 } }),
      R('r3', 'Boys – बॉईज', { counts: { e: 30, n: 10 }, rate: 600 }), R('r4', 'Manager – मॅनेजर', { counts: { f: 1 }, rate: 0 }),
      { id: 'j1', job: true, role: COOK, meal: 'dinner', people: 2, rate: 6000, venId: 'cc', dishes: ['Dal Makhani'] }, { id: 'j2', job: true, role: 'Cook – स्वयंपाकी', meal: 'dinner', people: 4, rate: 8000 },
      { id: 'x1', kind: 'x', extra: 'travel', label: '', count: 2, rate: 1500 }]).slice(1, -1)}] };`);
    await openEvent(); await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(500);
    assert.deepEqual(await p.locator('#lab-rows [data-lab-grp]').evaluateAll(g => g.map(x => x.innerText.replace(/\s+/g, ' ').trim())),
      ['Workers by shift 4 types · 96 shifts', 'Cooks by order 2 · 6 people', 'Fare and fees 1'], 'groups with their counts');
    assert.equal(await p.locator('#lab-rows .lab-line.open').count(), 0, 'a sheet of many lines opens as summaries');
    assert.equal(await p.locator('#lab-rows [data-k]').count(), 0, 'no boxes until a line is opened');
    const sum = i => p.locator(`#lab-rows [data-lab="${i}"] > .lab-sum`);
    assert.match(await sum(0).innerText(), /Rojiya Labour[\s\S]*Morning 10 · Evening 25 · Night 8 · asked 40 · 15 short · ₹700[\s\S]*₹30,100/);
    assert.equal(await p.locator('#lab-rows [data-lab="0"] [data-short]').count(), 1, '"short" flagged');
    assert.equal(await p.locator('#lab-rows [data-lab="3"] [data-no-rate]').count(), 1, 'rate not set flagged');
    assert.match(await sum(4).innerText(), /Specialist Cook[\s\S]*Sample Cook Team · Dinner · Dal Makhani · 2 people · Charge agreed[\s\S]*₹6,000/);
    assert.equal(await p.locator('#lab-rows [data-lab="5"] [data-no-dishes]').count(), 0, '6.6.0: the main cook with no dishes is not flagged');
    assert.equal(await p.locator('#lab-rows [data-lab="5"] [data-whole-menu]').count(), 1, '6.6.0: the main cook cooks the whole menu');
    assert.equal(await p.locator('#lab-total').innerText(), '₹79,500', 'same total as before');
    await sum(1).click(); await p.waitForTimeout(300);
    assert.equal(await sum(1).getAttribute('aria-expanded'), 'true');
    await p.locator('#lab-rows [data-lab="1"] [data-k="c-e"]').fill('14');
    assert.match(await sum(1).innerText(), /Evening 14 · ₹700[\s\S]*₹9,800/, 'the summary follows the boxes');
    await sum(2).click(); await p.waitForTimeout(300);
    assert.deepEqual(await p.locator('#lab-rows .lab-line.open').evaluateAll(l => l.map(x => x.dataset.lab)), ['2'], 'opening another closes the first');
    await sum(2).click(); await p.waitForTimeout(200);
    assert.equal(await p.locator('#lab-rows .lab-line.open').count(), 0, 'tap again to close');
    await p.locator('#btn-lab-cook').click(); await p.waitForTimeout(700);
    assert.deepEqual(await p.locator('#lab-rows .lab-line.open').evaluateAll(l => l.map(x => [x.dataset.lab, x.closest('.lab-card').previousElementSibling.dataset.labGrp])), [['7', 'j']], '+ Cook by order: a new cook line opens under Cooks by order');
    assert.equal(await p.locator('#lab-rows [data-lab="7"] [data-lab-job][data-v="true"]').getAttribute('aria-pressed'), 'true');
    await p.locator('#btn-save-lab').click(); await p.waitForTimeout(700);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(400); }
    const rows = (await dump()).events[0].labour.rows;
    assert.deepEqual(rows.slice(0, 7).map(r => r.id), ['r1', 'r2', 'r3', 'r4', 'j1', 'j2', 'x1'], 'saved in the same order');
    assert.equal(rows[1].counts.e, 14);
    // Removing a line: the others keep their ids, amounts and contractors; the open line follows
    await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300);
    await p.locator('#lab-rows [data-lab="1"] > .lab-sum').click(); await p.waitForTimeout(200);
    await p.locator('#lab-rows [data-lab="1"] [data-lab-del]').click(); await p.waitForTimeout(200);
    assert.equal(await p.locator('#lab-rows .lab-line.open').count(), 0, 'the removed line was the open one');
    assert.equal(await p.locator('#lab-total').innerText(), '₹71,100', '₹79,500 + ₹1,400 (Ghati 14 shifts) − ₹9,800 (Ghati removed); the new cook line has no charge yet');
    await p.locator('#btn-save-lab').click(); await p.waitForTimeout(700);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(400); }
    const after = (await dump()).events[0].labour.rows;
    assert.deepEqual(after.slice(0, 6).map(r => [r.id, r.venId || '', lineAmtOf(r)]), [['r1', '', 30100], ['r3', '', 24000], ['r4', '', 0], ['j1', 'cc', 6000], ['j2', '', 8000], ['x1', '', 3000]]);
    await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300);
  });

  await test('labour sheet: no sideways scroll at 360 px, even with a long dish name and both languages', async () => {
    await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
    for (const lang of ['en', 'both']) {
      await p.evaluate(l => localStorage.setItem('ffv2_lang', l), lang); await openEvent();
      await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(500);
      await p.locator('#lab-rows [data-lab="4"] > .lab-sum').click(); await p.waitForTimeout(300);   // the specialist cook, with the long dish name
      assert.equal(await p.locator('#lab-rows [data-lab="4"] [data-lab-dish]').count() > 1, true);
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
