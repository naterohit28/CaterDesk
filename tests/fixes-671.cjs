// 6.7.1 (owner: "Yes, fixes first", 11 Dec 2026): the faults found in the review of 6.7.0, each as a regression test, and
// the shorter venue notes in messages. Synthetic data only; nothing is sent.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const BOYS = 'Boys – बॉईज', GHATI = 'Ghati – घाटी', CC = 'Chinese Cook – चायनीज आचारी';
const LIMITS = { gas: 'induction', power: 'generator', water: 'arrange', access: 'restricted' };
const E = (id, d = 8, x = {}) => ({ id, name: 'Sample ' + id, date: day(d), venue: 'Hall', type: 'Wedding – लग्न', billing: 100000, guests: 100, photoIds: [], meals: ['lunch'], ...x });
const DATA = { version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [['ka', 'Team A'], ['kb', 'Team B'], ['kc', 'Team C'], ['cc', 'Cook Team']].map(([id, name], i) => ({ id, name, cat: 'Labour', phone: '900000060' + i })),
  events: [E('OLD', -20, { labour: { mode: '', expIds: {}, rows: [{ id: 'o1', role: BOYS, venId: 'ka', rate: 600, counts: { e: 2 } }] } }),
    ...['R1', 'R2', 'R3', 'R4', 'R5'].map(id => E(id)), E('V', 8, { logistics: LIMITS, dishes: [{ name: 'Sev Puri', head: 'Chaat – चाट', meal: 'lunch' }] })] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await (await import('./db.js')).exportAllData()));
  const ev = async id => (await dump()).events.find(e => e.id === id);
  const exp = async id => (await dump()).expenses.filter(x => x.evId === id);
  const load = () => p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);
  const open = async id => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator(`[data-action="evdetail"][data-id="${id}"]:visible`).first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const addWorkers = async ({ ven = '', rate = '', sh, q }, book) => { await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-add"]').click(); await p.waitForSelector('#aw-modal.active'); await p.waitForTimeout(200);
    if (ven) await p.selectOption('#aw-ven', ven); await p.selectOption('[data-aw-f="0.role"]', BOYS); await p.fill('#aw-rate-0', rate);
    await p.fill('#aw-d-0-0', day(8)); await p.selectOption('#aw-s-0-0', sh); await p.fill('#aw-q-0-0', String(q));
    await p.locator(book ? '#aw-book' : '#aw-save').click(); await p.waitForTimeout(800); };
  const edit = async view => { await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(400); if (view) { await p.locator(`[data-lab-view="${view}"]`).click(); await p.waitForTimeout(300); } };
  const closeLo = async () => { await p.locator('#lo-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(500); };
  const booked = async id => { const e = await ev(id); return (e.labourOrders || []).flatMap(o => o.draft.lines.filter(l => !l.gone).map(l => [e.labourPlan.needs.find(n => n.id === l.need).shift, l.qty, e.labour.rows.find(r => r.id === l.src)?.rate])); };
  const copy = async () => { await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(900); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' }); await load();

  await test('CD-670-01: Add workers, contractor left to later, rate given: no contractor is stored, though one supplied them last time; the rate survives a sheet save', async () => {
    await open('R1'); await addWorkers({ rate: '700', sh: 'e', q: 10 });
    const row = async () => (await ev('R1')).labour.rows.map(r => [r.venId || '', r.rate, r.venAuto]);
    assert.deepEqual(await row(), [['', 700, undefined]]);
    await edit(); await p.locator('#btn-save-lab').click(); await p.waitForTimeout(900);
    assert.deepEqual(await row(), [['', 700, undefined]], 'kept');
  });

  await test('CD-670-02: one contractor, two rates, booked as entered: each shift on its own rate line; Same as confirmed and the cost follow (10 × 600 + 20 × 700 = 20,000)', async () => {
    await open('R2'); await addWorkers({ ven: 'ka', rate: '600', sh: 'm', q: 10 }, true); await p.waitForSelector('#lo-modal.active'); await copy(); await closeLo();
    await addWorkers({ ven: 'ka', rate: '700', sh: 'e', q: 20 }, true); await p.waitForSelector('#lo-modal.active');
    assert.equal(await p.locator('#lo-rows .lo-line').count(), 2, 'no empty extra line'); await copy();
    assert.deepEqual((await booked('R2')).sort(), [['e', 20, 700], ['m', 10, 600]]); await closeLo();
    await p.locator('[data-action="lab-reply"]').click(); await p.waitForSelector('#rp-modal.active'); for (const x of await p.locator('#rp-body [data-v="all"]').all()) await x.click();
    await p.locator('#rp-save').click(); await p.waitForTimeout(900);
    await edit('att'); for (const x of await p.locator('[data-att-same]:visible').all()) await x.click(); await p.locator('#btn-save-lab').click(); await p.waitForTimeout(1000);
    assert.equal((await exp('R2')).reduce((s, x) => s + x.amt, 0), 20000);
  });

  await test('two rates, booked later: nothing guessed; the booking asks which rate and then saves', async () => {
    await open('R5'); await addWorkers({ ven: 'ka', rate: '600', sh: 'm', q: 10 }); await addWorkers({ ven: 'ka', rate: '700', sh: 'e', q: 20 });
    await p.locator('[data-lab-contractor="ka"] [data-action="lab-send"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    assert.equal(await p.locator('#lo-rows .lo-line').count(), 2);
    await copy(); assert.equal(((await ev('R5')).labourOrders || []).length, 0, 'not saved until the rate is chosen');
    const lines = p.locator('#lo-rows .lo-line'); for (const i of [0, 1]) { const sh = await lines.nth(i).locator('[data-lo-k="shift"]').inputValue(); await lines.nth(i).locator('[data-lo-k="src"]').selectOption({ label: sh === 'm' ? '₹600' : '₹700' }); }
    // the same shift split over the two rates: another line, same day and shift, the other rate
    await lines.nth(0).locator('[data-action="lo-add-day"]').click(); await p.waitForTimeout(200);
    const n = p.locator('#lo-rows .lo-line').last(); await n.locator('[data-lo-k="date"]').fill(day(8)); await n.locator('[data-lo-k="shift"]').selectOption('m'); await n.locator('[data-lo-k="qty"]').fill('3');
    await n.locator('[data-lo-k="src"]').selectOption({ label: '₹600' }); await copy(); assert.equal(((await ev('R5')).labourOrders || []).length, 0, 'same rate, day and shift twice: refused');
    await n.locator('[data-lo-k="src"]').selectOption({ label: '₹700' });
    await copy(); assert.deepEqual((await booked('R5')).sort(), [['e', 20, 700], ['m', 10, 600], ['m', 3, 700]]);
  });

  const askText = async () => await p.locator('#ask-modal.active').count() ? p.locator('#ask-modal').innerText() : '';
  await test('CD-670-03: a cook charge is one expense; lowering it below what was paid, or removing the cook, asks first; saying no changes nothing; the payment is never touched', async () => {
    await open('R3'); await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-cook"]').click(); await p.waitForSelector('#ck-modal.active');
    await p.locator('[data-ck-act="kind"][data-v="false"]').click(); await p.selectOption('#ck-role', CC); await p.selectOption('#ck-ven', 'cc'); await p.fill('#ck-rate', '5000'); await p.locator('#ck-save').click(); await p.waitForTimeout(1000);
    const x = (await exp('R3'))[0]; assert.equal(x.amt, 5000);
    const rate = async v => { await edit(); const b = p.locator('#lab-rows [data-k="rate"]'); if (!await b.first().isVisible()) await p.locator('[data-lab-sum="0"]').click(); await b.first().fill(v); await p.locator('#btn-save-lab').click(); await p.waitForTimeout(900); };
    await rate('4500'); assert.equal(await askText(), '', 'nothing paid: not asked'); assert.equal((await exp('R3'))[0].amt, 4500);
    await p.evaluate(async x => { await (await import('./db.js')).putOne('vPays', { id: 'adv', venId: 'cc', amt: 4500, date: x.date, mode: 'UPI', billKey: x.id }); }, x);
    await open('R3'); await rate('4000'); assert.match(await askText(), /₹4,500 is already paid[\s\S]*becomes ₹4,000; ₹500 more/);
    await p.locator('#ask-modal button', { hasText: /Cancel|रद्द/ }).first().click(); await p.waitForTimeout(500); assert.equal((await exp('R3'))[0].amt, 4500);
    await open('R3'); await rate('4800'); assert.equal(await askText(), '', 'raising it: not asked'); assert.equal((await exp('R3'))[0].amt, 4800);
    await open('R3'); await edit(); if (!await p.locator('[data-lab-del]').first().isVisible()) await p.locator('[data-lab-sum="0"]').click(); await p.locator('[data-lab-del]').first().click(); await p.locator('#btn-save-lab').click(); await p.waitForTimeout(700);
    assert.match(await askText(), /The cost is removed/); await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(900);
    assert.equal((await exp('R3')).length, 0); assert.deepEqual((await dump()).vPays.map(v => v.amt), [4500]);
  });

  await test('CD-670-04: two shortages to two contractors: both named, none opened, both cards say not sent; both are in Attendance', async () => {
    await p.evaluate(async ({ d, BOYS, GHATI }) => { const LO = await import('./labour-orders.js'), db = await import('./db.js'); let cur = (await db.getAll('events')).find(e => e.id === 'R4'), n = 0; const mk = x => x + (++n), at = new Date().toISOString();
      cur = { ...cur, labour: { mode: '', expIds: {}, rows: [{ id: 'a', role: BOYS, venId: 'ka', rate: 600, counts: {} }, { id: 'g', role: GHATI, venId: 'ka', rate: 600, counts: {} }] } };
      for (const [role, shift, req] of [[BOYS, 'e', 20], [GHATI, 'm', 10]]) cur = { ...cur, labourPlan: LO.addNeed(cur, { role, date: d, shift, time: '', req }, mk, at).labourPlan };
      const r = LO.saveOrderDraft(cur, { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: [{ kind: 'shift', src: 'a', role: BOYS, date: d, shift: 'e', time: '', qty: 20 }, { kind: 'shift', src: 'g', role: GHATI, date: d, shift: 'm', time: '', qty: 10 }] }, mk, at);
      cur = { ...cur, labourPlan: r.labourPlan, labourOrders: r.labourOrders }; const m = LO.prepareMessage(cur, r.orderId, 'x', at); cur = { ...cur, labourOrders: m.labourOrders };
      await db.putOne('events', { ...cur, labourOrders: LO.exposeMessage(cur, r.orderId, m.v, 'copied', at).labourOrders }); }, { d: day(8), BOYS, GHATI });
    await open('R4'); await p.locator('[data-action="lab-reply"]').click(); await p.waitForSelector('#rp-modal.active');
    for (const [i, v] of [[0, 'kb'], [1, 'kc']]) { const l = p.locator('#rp-body .rp-line').nth(i); await l.locator('[data-v="none"]').click(); await l.locator('select').selectOption(v); }
    await p.locator('#rp-save').click(); await p.waitForTimeout(900);
    assert.match(await p.locator('#toast').innerText(), /2 bookings to send: Team B, Team C/); assert.equal(await p.locator('#lo-modal.active').count(), 0);
    for (const v of ['kb', 'kc']) assert.match(await p.locator(`[data-lab-contractor="${v}"]`).innerText(), /Booking not sent[\s\S]*Send booking/);
    await edit('att'); const t = await p.locator('#lab-v-att').innerText(); assert.match(t, /Team B · 20 booked/); assert.match(t, /Team C · 10 booked/); assert.equal(new Set(await p.locator('#lab-view button').evaluateAll(b => b.map(x => { const r = document.createRange(); r.selectNodeContents(x.querySelector('.t-en') || x); return r.getClientRects().length; }))).size, 1, 'no tab label is broken at 360 px');
    await p.locator('[data-att-for="kb"]').click(); await p.waitForTimeout(200);
    const box = p.locator('.lab-att', { hasText: 'Team B' }).locator('[data-att-k]'); assert.equal(await box.inputValue(), '', 'nothing filled in'); await box.fill('18'); await p.locator('#btn-save-lab').click(); await p.waitForTimeout(900);
    assert.deepEqual((await ev('R4')).labour.rows.filter(r => r.venId === 'kb').map(r => [r.role, r.counts]), [[BOYS, { e: 18 }]]);
  });

  await test('venue notes: workers get none; a cook gets the cooking limit only, in the message language; a counter gets cooking, power and water; the venue always stays', async () => {
    await open('V'); await addWorkers({ ven: 'ka', sh: 'e', q: 10 }, true); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    let t = await p.locator('#lo-text').inputValue(); assert.match(t, /Venue: Hall/); assert.doesNotMatch(t, /At the venue|Induction|Generator|water|Parking/i); await closeLo();
    await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-cook"]').click(); await p.waitForSelector('#ck-modal.active'); await p.selectOption('#ck-ven', 'cc'); await p.locator('#ck-save').click(); await p.waitForTimeout(900);
    await p.locator('[data-lab-contractor="cc"] [data-action="lab-send"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    t = await p.locator('#lo-text').inputValue(); assert.match(t, /At the venue: Induction only\n/); assert.doesNotMatch(t, /Generator|water|Parking/i);
    await p.selectOption('#lo-lang', 'mr'); await p.waitForTimeout(200); assert.match(await p.locator('#lo-text').inputValue(), /ठिकाणी: फक्त इंडक्शन\n/);
    await p.selectOption('#lo-lang', 'hi'); await p.waitForTimeout(200); assert.match(await p.locator('#lo-text').inputValue(), /जगह पर: सिर्फ़ इंडक्शन\n/); await closeLo();
    await p.locator('[data-action="order-new"]:visible').first().click(); await p.waitForSelector('#ord-modal.active'); await p.waitForTimeout(300);
    t = await p.locator('#ord-text').inputValue(); assert.match(t, /At the venue: Induction only · Generator needed · Please bring water\n/); assert.doesNotMatch(t, /Parking/);
    assert.deepEqual((await ev('V')).logistics, LIMITS, 'the event keeps every venue detail');
  });

  await test('no page errors', async () => assert.deepEqual(errors, []));
  await browser.close();
  console.log(failed ? 'fixes 6.7.1 FAIL' : 'fixes 6.7.1 PASS'); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
