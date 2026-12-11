// 6.7 Stage 3: the contractor's reply (owner: "Yes, start Stage 3", 11 Dec 2026). One form for the whole booking: All /
// Some / None per shift; a shift left alone stays waiting; the rest can be booked from another contractor in the same
// save. Nothing is sent, no attendance or expense is made. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const BOYS = 'Boys – बॉईज', GHATI = 'Ghati – घाटी', CC = 'Chinese Cook – चायनीज आचारी';
const ev = (id, rows) => ({ id, name: 'Sample ' + id, date: day(8), venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 200000, guests: 300, photoIds: [], meals: ['lunch'], labour: { mode: '', expIds: {}, rows } });
const ROWS = [{ id: 'b1', role: BOYS, venId: 'ka', rate: 600, counts: {} }, { id: 'g1', role: GHATI, venId: 'ka', rate: 700, counts: {} },
  { id: 'c1', job: true, role: CC, people: 2, rate: 0, venId: 'ka', meal: 'lunch', dishes: ['Hakka Noodles'] }];
const BASE = { version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [], vendors: [['ka', 'Sample Team A'], ['kb', 'Sample <Team> B']].map(([id, name], i) => ({ id, name, cat: 'Labour', phone: '900000050' + i })), events: [] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); return d; });
  const evOf = async id => (await dump()).events.find(e => e.id === id);
  const ord = async (id, ven) => (await evOf(id)).labourOrders.find(o => o.venId === ven);
  const openEvent = async id => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"][data-id="' + id + '"]:visible').click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const card = ven => p.locator('[data-lab-contractor="' + ven + '"]');
  const reply = async () => { await card('ka').locator('[data-action="lab-reply"]').click(); await p.waitForSelector('#rp-modal.active'); await p.waitForTimeout(250); };
  const L = i => p.locator('#rp-body .rp-line').nth(i);
  const pick = (i, v) => L(i).locator('[data-v="' + v + '"]').click();
  const save = async () => { await p.locator('#rp-save').click(); await p.waitForFunction(() => !document.getElementById('rp-modal').classList.contains('active')); await p.waitForTimeout(600); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  const data = await p.evaluate(async ({ BASE, evs, BOYS, GHATI, d }) => {
    const LO = await import('./labour-orders.js'); let n = 0, t = 0; const mk = x => x + (++n), at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const S = (src, role, shift, time, qty) => ({ kind: 'shift', src, role, date: d, shift, time, qty });
    return { ...BASE, events: evs.map(e => { let cur = e; const put = r => { cur = { ...cur, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}), ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}) }; return r; };
      for (const [role, shift, time, req] of [[BOYS, 'm', '08:00', 12], [BOYS, 'e', '16:00', 20], [GHATI, 'e', '15:00', 4]]) put(LO.addNeed(cur, { role, date: d, shift, time, req }, mk, at()));
      const lines = e.id === 'D' ? [S('b1', BOYS, 'e', '16:00', 20)] : [S('b1', BOYS, 'm', '08:00', 12), S('b1', BOYS, 'e', '16:00', 20), S('g1', GHATI, 'e', '15:00', 4), { kind: 'cook', row: 'c1' }];
      const r = put(LO.saveOrderDraft(cur, { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines }, mk, at()));
      const v = put(LO.prepareMessage(cur, r.orderId, 'Namaste! Sample booking', at())).v;
      put(LO.exposeMessage(cur, r.orderId, v, 'opened', at())); if (e.id !== 'O') put(LO.markSent(cur, r.orderId, v, at()));
      return cur; }) };
  }, { BASE, evs: [ev('E', ROWS), ev('D', ROWS.slice(0, 1)), ev('O', ROWS)], BOYS, GHATI, d: day(8) });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, data);

  await test('the card offers Record reply and, one tap away, View booking', async () => {
    await openEvent('E');
    assert.match(await card('ka').locator('[data-action="lab-reply"]').innerText(), /Record reply/);
    assert.match(await card('ka').locator('[data-action="lab-send"]').innerText(), /View booking/);
    await reply();
    assert.equal(await p.locator('#rp-body .rp-line').count(), 4);
    assert.equal(await p.locator('#rp-body [data-rp-act][aria-pressed="true"]').count(), 0, 'no answer is assumed');
    assert.equal(await p.locator('#rp-body [data-rp-rest]:visible').count(), 0);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });

  await test('saving with no answer, or Some with no number, is refused and nothing is saved', async () => {
    await p.locator('#rp-save').click(); await p.waitForTimeout(200);
    assert.match(await p.locator('#rp-err').innerText(), /Tap All, Some or None/);
    await pick(1, 'some'); assert.equal(await L(1).locator('input').evaluate(e => e === document.activeElement), true);
    for (const bad of ['', '-2', '2.5', '10001']) { await L(1).locator('input').fill(bad); await p.locator('#rp-save').click(); await p.waitForTimeout(100); assert.match(await p.locator('#rp-err').innerText(), /whole number/, bad); }
    assert.equal((await ord('E', 'ka')).log.some(x => x.k === 'confirmed'), false);
  });

  await test('16 of 20: says 4 short; the number box keeps its focus; All 12 and no answer for Ghati; Back asks first', async () => {
    await L(1).locator('input').fill(''); await L(1).locator('input').pressSequentially('16');
    assert.match(await L(1).innerText(), /4 short: book from/); assert.equal(await L(1).locator('input').inputValue(), '16');
    await pick(0, 'all');
    await p.locator('#rp-modal [data-action="close-modal"]').click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: 'Keep editing' }).click(); await p.waitForTimeout(300);
    assert.equal(await L(1).locator('input').inputValue(), '16');
    assert.match(await p.locator('#rp-save').innerText(), /Save reply/);
    await save();
    const o = await ord('E', 'ka'), said = o.log.filter(x => x.k === 'confirmed' || x.k === 'declined').map(x => [x.k, x.to]);
    assert.deepEqual(said, [['confirmed', 12], ['confirmed', 16]], 'the shift left alone is still waiting');
    assert.equal((await evOf('E')).labourOrders.length, 1); assert.equal((await dump()).expenses.length, 0);
    assert.match((await card('ka').innerText()).replace(/\s+/g, ' '), /20 ordered · 16 confirmed/); assert.match(await card('ka').innerText(), /no reply yet/);
  });

  await test('opened again: the saved answers are shown; the 4 are booked from B in one save and its booking opens', async () => {
    await reply();
    assert.equal(await L(0).locator('[data-v="all"]').getAttribute('aria-pressed'), 'true'); assert.equal(await L(1).locator('input').inputValue(), '16');
    assert.doesNotMatch((await L(1).locator('select option').allInnerTexts()).join(), /Team A/);
    await L(1).locator('select').selectOption('kb');
    assert.match(await p.locator('#rp-save').innerText(), /Save & send booking/);
    const n = (await ord('E', 'ka')).log.filter(x => x.k === 'confirmed').length;
    await save(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    assert.equal(await p.locator('#lo-who').inputValue(), 'kb');
    const A = await ord('E', 'ka'), B = await ord('E', 'kb'), e = await evOf('E');
    assert.equal(A.log.filter(x => x.k === 'confirmed').length, n, 'the same reply is not recorded twice');
    assert.deepEqual(A.draft.lines.filter(l => l.kind === 'shift').map(l => l.qty), [12, 16, 4]); assert.deepEqual(B.draft.lines.map(l => l.qty), [4]);
    assert.equal(B.messages.length, 0, 'nothing is sent by saving'); assert.deepEqual(e.labourPlan.needs.map(x => x.req), [12, 20, 4], 'the plan stays');
    assert.match(await p.locator('#lo-text').inputValue(), /Boys – 4 \(/);
    await p.locator('#lo-modal [data-action="close-modal"]').click(); await p.waitForTimeout(400);
  });

  await test('cook not coming is kept as declined, makes no expense', async () => {
    await openEvent('O');
    assert.match(await card('ka').locator('[data-action="lab-send"]').innerText(), /Mark sent/, 'a reply does not need "sent"');
    await reply(); await pick(3, 'all'); await save();
    assert.equal((await evOf('O')).labour.rows.find(r => r.id === 'c1').confirmed, true);
    await reply(); await pick(3, 'none'); await save();
    const e = await evOf('O'); assert.notEqual(e.labour.rows.find(r => r.id === 'c1').confirmed, true);
    assert.equal(e.labourOrders[0].messages[0].status, 'opened', 'a reply never marks the message sent'); assert.equal((await dump()).expenses.length, 0);
  });

  await test('None for the only shift: not "waiting for reply"; all 20 can be booked from B later', async () => {
    await openEvent('D'); await p.locator('#lab-issues [data-issue="awaiting"]').click(); await p.waitForSelector('#rp-modal.active');
    await pick(0, 'none'); assert.match(await L(0).innerText(), /20 short: book from/); await save();
    assert.match(await card('ka').innerText(), /Not coming/); assert.equal(await p.locator('#lab-issues [data-issue="awaiting"]').count(), 0);
    await reply(); await L(0).locator('select').selectOption('kb'); await save(); await p.waitForSelector('#lo-modal.active');
    assert.equal((await ord('D', 'kb')).draft.lines[0].qty, 20); assert.ok((await ord('D', 'ka')).draft.lines[0].gone);
  });

  await test('Reply inside the booking opens the same form; names are shown as typed', async () => {
    await openEvent('O'); await card('ka').locator('[data-action="lab-send"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    await p.locator('[data-action="lo-reply"]').first().click(); await p.waitForSelector('#rp-modal.active');
    await pick(1, 'some'); await L(1).locator('input').fill('15'); await L(1).locator('select').selectOption('kb');
    assert.match((await L(1).locator('select option').allInnerTexts()).join(), /Sample <Team> B/);
    await save();
    assert.equal(await p.locator('#lo-who').inputValue(), 'kb', 'now their booking is shown'); assert.match(await p.locator('#lo-text').inputValue(), /Boys – 5 \(/);
  });

  await test('the stored orders pass the app\'s own checks', async () => {
    const bad = await p.evaluate(async () => { const LO = await import('./labour-orders.js'), db = await import('./db.js'); for (const e of await db.getAll('events')) { LO.checkLabourPlan(e.labourPlan); LO.checkLabourOrders(e.labourOrders); } return ''; });
    assert.equal(bad, ''); assert.deepEqual(errors, []);
  });
  await browser.close();
  if (failed) { console.log('reply 6.7 FAIL (' + failed + ')'); process.exit(1); }
  console.log('reply 6.7 PASS');
})().catch(e => { console.error(e); process.exit(1); });
