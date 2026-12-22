// 6.8.2 (owner, 22 Dec 2026): four money corrections found by the ten-caterer test. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright'); const assert = require('node:assert/strict');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const T = 1797000000000, id = (p, n) => `${p}_${T + n * 60000}_t${n}`;   // entered in this order
const quote = (gst, extra = {}) => ({ v: 1, status: 'accepted', acceptedAt: '2026-12-01T10:00:00.000Z', lines: [{ kind: 'meal', meal: 'lunch', guests: 150, rate: 350 }], gst, ...extra });
const EV = () => ({ id: 'E', name: 'Sample Office Lunch', date: day(5), venue: 'Sample Hall', type: 'Other', mobile: '9000000001', billing: 52500, billFrom: 'quote', guests: 150, photoIds: [], meals: ['lunch'],
  mealPlan: { lunch: { guests: 150, rate: 350 } }, quotes: [quote({ rate: 5, taxable: 52500 })], gst: { rate: 5, taxable: 52500, amount: 2625, from: 'Quote v1' } });
(async () => {
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await b.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } })).newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', e => errors.push(e.message)); let failed = 0;
  const test = async (n, fn) => { try { await fn(); console.log(n + ' PASS'); } catch (e) { failed++; console.error(e); console.log(n + ' FAIL'); } };
  const U = (fn, a) => p.evaluate(`(async a => { const u = await import('./utils.js'); return (${fn})(u, a); })(${JSON.stringify(a ?? null)})`);
  const load = async d => { await p.evaluate(async d => { const db = await import('./db.js'); await db.importAllData({ version: 'ffv2', photos: [], events: [], vendors: [], expenses: [], cPays: [], vPays: [], ...d }, 'replace'); localStorage.setItem('ffv2_intro_seen', JSON.stringify(db.APP_VERSION)); }, d); await p.reload(); await p.waitForSelector('#kpi .card'); };
  const openEv = async () => { await p.locator('#n-events:visible').click(); await p.locator('#ev-list [data-action="evdetail"]:visible').first().click(); await p.waitForSelector('#tab-evdetail .detail-name'); await p.waitForTimeout(300); };
  const setBill = async v => { await p.locator('#hdr-edit').click(); await p.waitForSelector('#ev-modal.active'); await p.fill('#ev-billing', String(v)); await p.locator('#btn-save-event').click(); await p.waitForTimeout(700); };
  const ev = () => p.evaluate(async () => (await import('./db.js')).getOne('events', 'E'));
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  await test('GST: raising the bill in Edit event raises its GST; a save that leaves the bill alone changes nothing', async () => {
    await load({ events: [EV()] }); await openEv(); await setBill(52500);
    assert.deepEqual((await ev()).gst, EV().gst);
    await setBill(63500);
    assert.deepEqual((await ev()).gst, { rate: 5, taxable: 63500, amount: 3175, from: 'Quote v1' });
    assert.match(await p.locator('#ev-gst').innerText(), /₹3,175/); assert.match(await p.locator('#toast').innerText(), /GST is now ₹3,175/);
    assert.equal(await U('(u, e) => u.clientDue(e)', await ev()), 66675);
  });
  await test('GST: an event whose GST was left behind before 6.8.2 is put right by its next bill change', async () => {
    const e = { ...EV(), billing: 63500 }; assert.deepEqual((await U('(u, e) => u.gstForBill(e, 64000)', e)).gst.amount, 3200);
  });
  await test('GST: charged on part of the bill, a waiver, a cleared bill, no GST', async () => {
    const part = { ...EV(), billing: 60000, quotes: [quote({ rate: 5, taxable: 52500 }, { lines: [{ kind: 'meal', meal: 'lunch', guests: 150, rate: 350 }, { kind: 'item', name: 'Sample hall', amt: 7500 }] })] };
    const waived = { ...EV(), billing: 50000, billChanges: [{ at: '2026-12-10T10:00:00.000Z', from: 52500, to: 50000, reason: 'x', kind: 'waiver' }] };
    const r = await U(`(u, [part, waived, e]) => [u.gstForBill(part, 67000).gst.taxable, u.gstForBill({ ...part, billing: 0 }, 61000).gst.taxable, u.gstForBill(waived, 55000).gst.taxable,
      u.gstForBill(e, 0), u.gstForBill({ ...e, gst: undefined }, 90000), u.gstForBill(null, 90000), u.gstForBill(e, 52500)]`, [part, waived, EV()]);
    assert.deepEqual(r, [59500, 53500, 57500, {}, {}, {}, {}]);
  });
  await test('GST: approved extra plates added to the bill carry their GST', async () => {
    const at = '2026-12-12T10:00:00.000Z';
    await load({ events: [{ ...EV(), date: day(0), guestCounts: { lunch: { contracted: 150, rate: 350, counts: [{ n: 170, at, by: 'Sample', source: 'tally' }], requests: [{ id: 'r1', qty: 20, rate: 350, countAt: at, at, status: 'approved', accepted: 20, acceptedAt: at, evidence: 'written' }] } } }] });
    await openEv(); await p.evaluate(() => document.querySelectorAll('#tab-evdetail details').forEach(d => { d.open = true; }));
    await p.locator('[data-action="count-open"]:visible, [data-action="ev-count"]:visible').first().click(); await p.locator('[data-action="count-bill"]:visible').click();
    assert.match(await (await p.waitForSelector('#ask-modal.active'), p.locator('#ask-modal').innerText()), /GST is now ₹2,975/);
    await p.locator('#ask-modal .btn-primary').first().click(); await p.waitForTimeout(700);
    const e = await ev(); assert.deepEqual([e.billing, e.gst.amount], [59500, 2975]);
    assert.equal(await U('(u, e) => u.eventPlates(e)', e), 170, 'and count as plates');
  });

  await test('receipt: a payment entered last agrees with the event page, whatever the dates; GST is listed', async () => {
    const pays = [[1, 400000, '2026-12-21'], [2, 200000, '2026-12-28'], [3, 336500, '2026-12-22']].map(([n, amt, date]) => ({ id: id('CP', n), evId: 'E', amt, date, mode: 'UPI' }));
    await load({ events: [{ ...EV(), billing: 891905, gst: { rate: 5, taxable: 891900, amount: 44595 } }], cPays: pays }); await openEv();
    await p.evaluate(() => document.querySelectorAll('#tab-evdetail details').forEach(d => { d.open = true; }));
    const rec = await p.locator('a[aria-label="Send receipt on WhatsApp"]').evaluateAll(a => a.map(x => decodeURIComponent(x.getAttribute('href'))));
    const last = rec.find(r => /Received: ₹3,36,500/.test(r)), first = rec.find(r => /Received: ₹4,00,000/.test(r));
    assert.match(last, /Bill: ₹8,91,905\nGST 5%: ₹44,595\nTotal bill: ₹9,36,500\nPaid so far: ₹9,36,500\nFully paid/);
    assert.match(first, /Paid so far: ₹4,00,000\nBalance: ₹5,36,500/, 'an older receipt still leaves out later payments');
  });

  const bill = (n, amt, date, x = {}) => ({ id: id('EX', n), evId: 'E', cat: 'Raw Material', head: 'Grocery – किराणा', amt, date, pay: 'credit', venId: 'v', billIds: [], ...x });
  const pay = (n, amt, x = {}) => ({ id: id('VP', n), venId: 'v', amt, date: '2026-12-15', mode: 'UPI', ...x });
  const left = (xs, vs) => U('(u, [x, v]) => Object.fromEntries(u.unpaidBills(x, v).map(b => [b.key.split("_t")[1] || b.key, b.left]))', [xs, vs]);
  await test('vendor payment: stays on the bills it paid when an older-dated bill is entered later', async () => {
    const g101 = bill(1, 18000, '2026-12-10'), g102 = bill(2, 6320.5, '2026-12-12'), paid = pay(3, 24320.5), g120 = bill(4, 4200, '2026-12-01');
    assert.deepEqual(await left([g101, g102], [paid]), {}); assert.deepEqual(await left([g101, g102, g120], [paid]), { 4: 4200 });
    assert.deepEqual(await left([g120, g102, g101], [pay(5, 1000), paid]), { 4: 3200 }, 'the next payment goes to it');
    assert.deepEqual(await left([g101, g102, g120], [pay(3, 24770.5)]), { 4: 3750 }, 'an advance is used by the next bill entered');
  });
  await test('vendor payment: oldest first among known bills; marked payments, shared bills and old records as before', async () => {
    assert.deepEqual(await left([bill(1, 500, '2026-12-10'), bill(2, 500, '2026-12-05')], [pay(3, 600)]), { 1: 400 });
    assert.deepEqual(await left([bill(1, 500, '2026-12-10'), bill(2, 500, '2026-12-05')], [pay(3, 500, { billKey: id('EX', 1) })]), { 2: 500 });
    assert.deepEqual(await left([bill(1, 300, '2026-12-10', { split: { id: 'S', total: 500 } }), bill(9, 200, '2026-12-10', { split: { id: 'S', total: 500 } }), bill(5, 100, '2026-12-01')], [pay(3, 500)]), { 5: 100 });
    assert.deepEqual(await left([{ ...bill(1, 500, '2026-12-10'), id: 'a' }, { ...bill(2, 500, '2026-12-05'), id: 'b' }], [{ ...pay(3, 600), id: 'q' }]), { a: 400 });
  });

  await test('per plate: every meal, a repeated meal; people are still the largest meal; one meal as before', async () => {
    const two = { id: 'E', billing: 830000, meals: ['lunch', 'dinner'], mealPlan: { lunch: { guests: 800, rate: 0 }, dinner: { guests: 500, rate: 0 } } };
    const r = await U(`(u, e) => { const pl = u.calcEventPL(e, [], [{ evId: 'E', amt: 130000 }]); return [pl.guests, pl.plates, pl.billPerPlate, pl.costPerPlate, pl.profitPerPlate, u.eventPlates({ guests: 200 }), u.eventPlates({ guests: 10, meals: ['dinner'], mealPlan: { dinner: { guests: 300 } } }), u.eventPlates({}),
      u.eventPlates({ ...e, services: [{ id: 's1', meal: 'lunch', main: true }, { id: 's2', meal: 'dinner', main: true }, { id: 's3', meal: 'dinner', main: false, guests: 100, rate: 5 }] })]; }`, two);
    assert.deepEqual(r, [800, 1300, 638, 100, 538, 200, 300, 0, 1400]);
    await load({ events: [{ ...EV(), ...two, quotes: undefined, gst: undefined, billFrom: 'agreed' }] }); await openEv(); await p.evaluate(() => document.querySelectorAll('details.fold').forEach(d => { d.open = true; }));
    assert.match(await p.locator('#tab-evdetail .metric', { hasText: 'Bill/plate' }).first().innerText(), /Bill\/plate · 1300\s*₹638/);
  });
  await test('no page errors', async () => assert.deepEqual(errors, []));
  await b.close(); console.log(failed ? 'money-682 FAIL' : 'the four 6.8.2 money corrections hold PASS'); if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('money-682 FAIL'); process.exitCode = 1; });
