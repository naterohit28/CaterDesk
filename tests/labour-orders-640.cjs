// 6.4.0 Labour orders (owner, 4 Dec 2026): tap Order beside a contractor on the event's labour card to preview one
// WhatsApp order with only that contractor's workers. It asks for the people needed ("Asked for", or typed in the
// preview), never the attendance; no expense, attendance, due or payment changes. Rates are off unless switched on.
// No name after Namaste, no client or event name, no private notes. Synthetic data only.
// v6.5.0 Stage 2: the order is now SAVED (labourOrders + the needs it is for); every line needs a shift; Save & send
// saves first and WhatsApp opens from a fresh tap; only "Mark sent" makes it sent (tests/labour-orders-650.cjs).
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const BOYS = 'Boys – बॉईज', PRO = 'PRO – पी.आर.О.', GHATI = 'Ghati – घाटी', CHINESE = 'Chinese Cook – चायनीज आचारी';
const DATA = { version: 'ffv2', photos: [], cPays: [], vPays: [{ id: 'vp1', venId: 'ka', amt: 500, date: day(-1), mode: 'Cash' }],
  vendors: [{ id: 'ka', name: 'Sample Kaka Contractor', cat: 'Labour', phone: '9000000201' }, { id: 'kb', name: 'Sample Second Boys', cat: 'Labour', phone: '9000000202' },
    { id: 'kn', name: 'Sample No Phone Team', cat: 'Labour' }],
  expenses: [{ id: 'x1', evId: 'E', cat: 'Labour', head: GHATI, amt: 4200, date: day(8), pay: 'credit', venId: 'ka', billIds: [], notes: 'Labour sheet: Evening 6 @ ₹700' }],
  events: [{ id: 'E', name: 'Sample Secret Gala', date: day(8), venue: 'Sample Hall', locality: 'Sample Area', mobile: '9111111111', notes: 'SECRET-NOTE', type: 'Wedding – लग्न',
    billing: 300000, guests: 300, photoIds: [], meals: ['dinner'], mealPlan: { dinner: { guests: 300, rate: 900 } },
    dishes: [{ name: 'Hakka Noodles', meal: 'dinner', cat: 'chinese' }, { name: 'Veg Manchurian', meal: 'dinner', cat: 'chinese' }],
    labour: { rows: [
      { id: 'b1', role: BOYS, rate: 600, counts: {}, asked: 15, venId: 'ka' },          // requested 15, nobody counted yet
      { id: 'p1', role: PRO, rate: 900, counts: { e: 1 }, venId: 'ka' },               // one came, nothing asked: the order must not say 1
      { id: 'g1', role: GHATI, rate: 700, counts: { e: 6 }, asked: 8, venId: 'ka' },    // asked 8, 6 came: the order says 8
      { id: 'c1', job: true, role: CHINESE, meal: 'dinner', people: 3, rate: 7500, dishes: ['Hakka Noodles', 'Veg Manchurian'], note: 'PRIVATE-COOK-NOTE', venId: 'ka' },
      { id: 'b2', role: BOYS, rate: 550, counts: {}, asked: 10, venId: 'kb' },          // same worker type, another contractor
      { id: 'n1', role: BOYS, rate: 500, counts: {}, asked: 4, venId: 'kn' },
      { id: 't1', kind: 'x', extra: 'travel', count: 1, rate: 800, venId: 'ka' }],
      expIds: { [`Labour|${GHATI}|ka`]: 'x1' } } }] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; return d; });
  const openEvent = async () => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"][data-id="E"]:visible').click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300);
    await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {}; };
      window.__copied = []; navigator.clipboard.writeText = t => { window.__copied.push(t); return Promise.resolve(); }; }); };
  const order = async id => { await p.locator(`#lab-send [data-action="lab-send"][data-id="${id}"]`).click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(200); };
  const text = () => p.locator('#lo-text').inputValue();
  const sent = () => p.evaluate(() => window.__opened.map(u => decodeURIComponent(u.split('text=')[1] || '')));
  // v6.5.0: Save & send saves, then WhatsApp opens from the "Send on WhatsApp" tap
  const saveSend = async () => { await p.locator('#lo-wa').click(); await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions .btn-wa').click(); await p.waitForTimeout(400); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);
  const before = await dump();

  await test('the labour card offers an order per contractor with workers; a fare-only line is not an order', async () => {
    await openEvent();
    assert.match(await p.locator('#lab-send').innerText(), /Send booking/);   // 6.7: each contractor card books; no separate explanation row
    assert.deepEqual(await p.locator('#lab-send [data-action="lab-send"]').evaluateAll(b => b.map(x => x.dataset.id).sort()), ['ka', 'kb', 'kn']);
  });

  await test('one contractor gets one order with all their workers; requested numbers, never attendance', async () => {
    await order('ka');
    assert.equal(await p.locator('#lo-q-b1').inputValue(), '15', 'Asked for 15 is used');
    assert.equal(await p.locator('#lo-q-p1').inputValue(), '1', '6.6.1: the sheet\'s Evening 1 is still a plan (no cost recorded, event not started)');
    assert.equal(await p.locator('#lo-q-g1').inputValue(), '8', 'asked 8, 6 came: 8');
    assert.equal(await p.locator('#lo-s-g1').inputValue(), '', 'a line with its cost recorded: its shift count is who came, never read into the order');
    const t = await text();
    assert.match(t, /^Namaste! Staff booking:\nDate: .*\nVenue: Sample Hall, Sample Area\n/);
    assert.match(t, /• Boys – 15\n• PRO – 1 \(Evening\)\n• Ghati – 8\nTotal: 24 people/);
    assert.match(t, /Cooking work:\n• Chinese Cook – 3 people · Dinner · Hakka Noodles, Veg Manchurian · 300 guests/);
    assert.doesNotMatch(t, /Sample Second Boys|– 10|Travel|fare/i, 'only this contractor\'s workers, no fare line');
  });

  await test('a missing number blocks Copy and WhatsApp and points at the box', async () => {
    await p.fill('#lo-q-p1', ''); await p.waitForTimeout(100);
    await p.selectOption('#lo-s-b1', 'e'); await p.selectOption('#lo-s-p1', 'e'); await p.selectOption('#lo-s-g1', 'm');   // v6.5.0: shifts are required too
    await p.locator('#lo-wa').click(); await p.waitForTimeout(200);
    assert.equal((await sent()).length, 0, 'nothing opened');
    assert.match(await p.locator('#lo-q-p1-error').innerText(), /^How many\?$/, 'plain words, never markup'); assert.match(await p.locator('#lo-err').innerText(), /Fix the marked boxes/);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'lo-q-p1');
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(200);
    assert.equal((await p.evaluate(() => window.__copied)).length, 0);
  });

  await test('shift and reporting time per line; rates off by default, shown only when switched on', async () => {
    await p.fill('#lo-q-p1', '2'); await p.selectOption('#lo-s-b1', 'e'); await p.fill('#lo-t-b1', '15:00'); await p.selectOption('#lo-s-g1', 'm'); await p.selectOption('#lo-s-p1', 'e');
    await p.fill('#lo-note', 'Uniform please'); await p.waitForTimeout(150);
    let t = await text();
    assert.match(t, /• Boys – 15 \(Evening, report 3:00 PM\)\n• PRO – 2 \(Evening\)\n• Ghati – 8 \(Morning\)\nTotal: 25 people/);
    assert.match(t, /Instructions: Uniform please/);
    assert.doesNotMatch(t, /₹/, 'no rates by default');
    await p.locator('#lo-rates').check(); await p.waitForTimeout(150); t = await text();
    assert.match(t, /• Boys – 15 \(Evening, report 3:00 PM\) @ ₹600 per shift/); assert.match(t, /agreed ₹7,500/);
    await p.locator('#lo-rates').uncheck(); await p.locator('#lo-ingr').check(); await p.waitForTimeout(150);
    assert.match(await text(), /Ingredients: provided by us/);
  });

  await test('WhatsApp opens with the order (no name after Namaste, no client or private details); saved, no money changed', async () => {
    await saveSend();
    const url = await p.evaluate(() => window.__opened.at(-1));
    assert.match(url, /^https:\/\/wa\.me\/(91)?9000000201\?text=Namaste!%20Staff%20booking/);
    const msg = (await sent()).at(-1);
    assert.doesNotMatch(msg, /Sample Kaka Contractor|Sample Secret Gala|9111111111|SECRET-NOTE|PRIVATE-COOK-NOTE|300000|Sample Second Boys|₹/);
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(200);
    assert.equal((await p.evaluate(() => window.__copied)).at(-1), msg, 'Copy gives the same text');
    const after = await dump();
    assert.deepEqual(after.expenses, before.expenses, 'no expense made or changed');
    assert.deepEqual(after.vPays, before.vPays, 'no payment');
    assert.deepEqual(after.events.map(({ _rev, labourOrders, labourPlan, ...e }) => e), before.events.map(({ _rev, ...e }) => e), 'attendance, asked and the sheet unchanged');
    const o = after.events[0].labourOrders;
    assert.equal(o.length, 1); assert.equal(o[0].venId, 'ka'); assert.equal(o[0].messages.length, 1);
    assert.equal(o[0].messages[0].text, msg, 'the saved words are the words sent'); assert.equal(o[0].messages[0].status, 'opened', 'opened and copied: not sent until marked');
  });

  await test('the same worker type with another contractor is its own order', async () => {
    await p.locator('#lo-who').selectOption('kb'); await p.waitForTimeout(200);
    const t = await text();
    assert.match(t, /• Boys – 10\n\nPlease confirm/); assert.doesNotMatch(t, /PRO|Ghati|Chinese|– 15/);
  });

  await test('no phone number: WhatsApp is off and says so; Copy still works', async () => {
    await p.locator('#lo-who').selectOption('kn'); await p.waitForTimeout(200); await p.selectOption('#lo-s-n1', 'n');
    assert.equal(await p.locator('#lo-wa').isDisabled(), true);
    assert.match(await p.locator('#lo-phone').innerText(), /no phone number/);
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(200);
    assert.match((await p.evaluate(() => window.__copied)).at(-1), /• Boys – 4/);
  });

  await test('a blocked WhatsApp window is reported, not counted as sent', async () => {
    await p.locator('#lo-who').selectOption('kb'); await p.waitForTimeout(150); await p.selectOption('#lo-s-b2', 'e');
    await p.evaluate(() => { window.open = () => null; });
    await saveSend();
    assert.match(await p.locator('#lo-err').innerText(), /WhatsApp did not open/);
  });

  await test('the preview fits a 360px phone without sideways scrolling', async () => {
    assert.equal(await p.evaluate(() => { const s = document.querySelector('#lo-modal .sheet'); return s.scrollWidth <= s.clientWidth + 1; }), true);
  });

  await test('an order saved before with the vendor\'s name is the same order, not a revision', async () => {
    const r = await p.evaluate(async () => { const u = await import('./utils.js');
      return u.addOrderMessage([{ v: 1, at: 'a', text: 'Namaste Sample Stall! New order:\nItems: X', status: 'confirmed' }], 'Namaste! New order:\nItems: X', false, 'b'); });
    assert.equal(r.changed, false); assert.equal(r.messages.length, 1); assert.equal(r.messages[0].status, 'confirmed');
    assert.deepEqual(r.messages[0], { v: 1, at: 'a', text: 'Namaste Sample Stall! New order:\nItems: X', status: 'confirmed' }, 'history kept exactly as it was');
    assert.equal(await p.evaluate(async () => (await import('./utils.js')).nameFreeGreeting('Namaste Sample Stall! New order:\nItems: X')), 'Namaste! New order:\nItems: X', 'WhatsApp gets it without the name');
    const r2 = await p.evaluate(async () => (await import('./utils.js')).addOrderMessage([{ v: 1, at: 'a', text: 'Namaste Sample Stall! New order:\nItems: X', status: 'confirmed' }], 'Namaste! New order:\nItems: Y', false, 'b'));
    assert.equal(r2.changed, true, 'a real change is still a revision'); assert.equal(r2.messages.length, 2);
  });

  // Review of #133 (CD-640-01 to 05)
  const setData = mut => p.evaluate(async m => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; new Function('d', m)(d); d.events.forEach(e => delete e._rev); await db.importAllData(d, 'replace'); }, mut);
  const close = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(400); };

  await test('each contractor has their own draft: instructions, rates, ingredients and date do not carry over', async () => {
    await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);   // back to the sheet with no saved orders
    await openEvent(); await order('ka');
    await p.fill('#lo-note', 'PRIVATE FOR KAKA'); await p.locator('#lo-rates').check(); await p.locator('#lo-ingr').check(); await p.fill('#lo-date', day(7)); await p.waitForTimeout(150);
    await p.locator('#lo-who').selectOption('kb'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#lo-note').inputValue(), ''); assert.equal(await p.locator('#lo-rates').isChecked(), false);
    assert.equal(await p.locator('#lo-ingr').isChecked(), false); assert.equal(await p.locator('#lo-date').inputValue(), day(8));
    assert.doesNotMatch(await text(), /PRIVATE|₹|Ingredients/);
    await p.locator('#lo-who').selectOption('ka'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#lo-note').inputValue(), 'PRIVATE FOR KAKA', 'the first contractor\'s draft is still there while the sheet is open');
    await close();
  });

  await test('closing drops the drafts (Escape or ×); reopening starts from the saved sheet', async () => {
    await order('ka'); assert.equal(await p.locator('#lo-note').inputValue(), '', 'closed with Escape: fresh');
    await p.fill('#lo-q-b1', '99'); await p.fill('#lo-note', 'old');
    await p.locator('#lo-modal [data-action="close-modal"]').click(); await p.waitForTimeout(400);
    await order('ka'); assert.equal(await p.locator('#lo-q-b1').inputValue(), '15'); assert.equal(await p.locator('#lo-note').inputValue(), '');
    await close();
    await setData("d.events[0].labour.rows.find(r => r.id === 'b1').asked = 20");
    await openEvent(); await order('ka');
    assert.equal(await p.locator('#lo-q-b1').inputValue(), '20', 'the edited Asked for');
    await close();
  });

  await test('a moved event date and a reassigned line show up on reopening', async () => {
    await setData(`d.events[0].date = '${day(9)}'; d.events[0].labour.rows.find(r => r.id === 'g1').venId = 'kb'`);
    await openEvent(); await order('ka');
    assert.equal(await p.locator('#lo-date').inputValue(), day(9));
    assert.equal(await p.locator('#lo-q-g1').count(), 0); assert.doesNotMatch(await text(), /Ghati/);
    await p.locator('#lo-who').selectOption('kb'); await p.waitForTimeout(200);
    assert.match(await text(), /• Ghati – 8\n• Boys – 10\nTotal: 18 people\n/, 'two worker types, one line each: added up');
    await close();
  });

  await test('Total is left out when one worker type is on two lines (could be the same people on two shifts)', async () => {
    await setData("d.events[0].labour.rows.find(r => r.id === 'n1').venId = 'kb'");
    await openEvent(); await order('kb');
    assert.match(await text(), /• Ghati – 8\n• Boys – 10\n• Boys – 4\n\nPlease confirm/); assert.doesNotMatch(await text(), /Total/);
    await close();
    await setData("d.events[0].labour.rows.find(r => r.id === 'n1').venId = 'kn'");
  });

  await test('people must be a whole number from 1 to 10,000, exactly as typed (never rounded)', async () => {
    await openEvent(); await order('kn');
    for (const bad of ['2.5', '10001', '0', '-3']) {
      await p.fill('#lo-q-n1', bad); await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(150);
      assert.equal((await p.evaluate(() => window.__copied)).length, 0, bad + ' copies nothing');
      assert.match(await p.locator('#lo-q-n1-error').innerText(), /^Whole number 1–10,000$/, bad);
      assert.equal(await p.locator('#lo-q-n1').inputValue(), bad, 'kept as typed');
      const bs = await p.locator('[data-lo-line="n1"] .lo-grid').locator('input, select').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().bottom)));   // 6.7: Day | Time, then People | Shift
      assert.deepEqual([bs.length, bs[0], bs[2]], [4, bs[1], bs[3]], 'the message under People does not push Shift down; boxes line up');
    }
    await p.fill('#lo-q-n1', '10000'); await p.selectOption('#lo-s-n1', 'm'); await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(200);
    assert.match((await p.evaluate(() => window.__copied)).at(-1), /• Boys – 10000/);
    await close();
  });

  await test('a cleared date is refused, not replaced by the event date', async () => {
    await openEvent(); await order('kb');
    await p.fill('#lo-date', ''); await p.waitForTimeout(150);
    assert.match(await text(), /Date: \?/);
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(150);
    assert.equal((await p.evaluate(() => window.__copied)).length, 0);
    assert.match(await p.locator('#lo-date-error').innerText(), /^Choose the date$/);
    await close();
  });

  await test('with rates on, a cook shows the agreed charge, never the final one', async () => {
    await setData("const c = d.events[0].labour.rows.find(r => r.id === 'c1'); c.final = 9000; c.rate = 7500");
    await openEvent(); await order('ka'); await p.locator('#lo-rates').check(); await p.waitForTimeout(150);
    assert.match(await text(), /agreed ₹7,500/); assert.doesNotMatch(await text(), /9,000/);
    await setData("const c = d.events[0].labour.rows.find(r => r.id === 'c1'); delete c.people; c.rate = 0");
    await openEvent(); await order('ka');
    assert.match(await text(), /• Chinese Cook – team size: please tell us how many/);
    assert.equal(await p.locator('#lo-rates-f').isHidden(), false, 'shift rates still there');
    await close();
  });

  await test('none of this changed an expense, a payment or the labour sheet', async () => {
    const base = await dump();
    await openEvent(); await order('ka'); await p.fill('#lo-q-p1', '2'); await p.locator('#lo-wa').click(); await p.waitForTimeout(200);
    await p.locator('#lo-who').selectOption('kb'); await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(200); await close();
    const after = await dump();
    assert.deepEqual(after.expenses, base.expenses); assert.deepEqual(after.vPays, base.vPays); assert.deepEqual(after.cPays, base.cPays);
    assert.deepEqual(after.events.map(({ _rev, labourOrders, labourPlan, ...e }) => e), base.events.map(({ _rev, labourOrders, labourPlan, ...e }) => e));
  });

  await test('a closed order sheet leaves no error state behind (after its own errors were shown)', async () => {
    await openEvent(); await order('kb'); await p.fill('#lo-q-b2', '0'); await p.fill('#lo-date', '');
    await p.locator('#lo-wa').click(); await p.waitForTimeout(150);
    // Exactly these boxes: the 0 people, the cleared date, and (v6.5.0) the two lines with no shift chosen
    assert.deepEqual((await p.locator('#lo-modal [aria-invalid="true"]').evaluateAll(els => els.map(e => e.id))).sort(), ['lo-date', 'lo-q-b2', 'lo-s-b2', 'lo-s-g1'], 'the errors were shown');
    await close();
    assert.equal(await p.locator('[aria-invalid="true"], .field-error:not([hidden])').count(), 0);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'labour-orders-640 FAIL' : 'Labour orders 6.4.0 PASS');
  process.exit(failed ? 1 : 0);
})();
