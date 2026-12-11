// 6.7 Stage 2a: Add workers (owner + review, 10 Dec 2026). One form: worker type, contractor (optional), agreed rate
// (optional), several days and shifts with how many and the reporting time, + Another worker type. One checked save of
// the plan and the contractor's line; no attendance, expense or payment; suggestions are taps, never filled in.
// Save & prepare booking opens that contractor's booking with exactly the new shifts ticked. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const GHATI = 'Ghati – घाटी', BOYS = 'Boys – बॉईज', ROJIYA = 'Rojiya Labour – रोजीया मजूर';
const ev = (id, date, extra = {}) => ({ id, name: 'Sample ' + id, date, venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 200000, guests: 300, photoIds: [], meals: ['lunch'], ...extra });
const DATA = {
  version: 'ffv2', photos: [], cPays: [], vPays: [],
  vendors: [['ka', 'Sample Ghati One'], ['kb', 'Sample Boys Team']].map(([id, name], i) => ({ id, name, cat: 'Labour', phone: '90000004' + i + '0' })),
  expenses: [{ id: 'x1', evId: 'W', cat: 'Labour', head: BOYS, amt: 1800, date: day(-20), pay: 'credit', venId: 'kb', billIds: [], notes: 'Labour sheet: Evening 3 @ ₹600' }],
  events: [
    // An earlier event: the source of the "last time" suggestion (contractor ka for Ghati at ₹650)
    ev('OLD', day(-20), { labour: { mode: '', expIds: {}, rows: [{ id: 'o1', role: GHATI, venId: 'ka', rate: 650, counts: { m: 6 } }] } }),
    ev('E', day(8)),                                                                                       // a fresh event
    // An event with work already recorded for kb's Boys at ₹600 (an expense), and kb booked for one shift
    ev('W', day(8), { labour: { mode: '', expIds: { [`Labour|${BOYS}|kb`]: 'x1' }, rows: [{ id: 'w1', role: BOYS, venId: 'kb', rate: 600, counts: { e: 3 } }] } })]
};

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; delete d.exportedAt; return d; });
  const evOf = async id => (await dump()).events.find(e => e.id === id);
  const openEvent = async id => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const addWorkers = async () => { await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-add"]').click(); await p.waitForSelector('#aw-modal.active'); await p.waitForTimeout(200); };
  const act = async (a, i = '') => { await p.locator(`[data-aw-act="${a}"]${i !== '' ? `[data-aw-i="${i}"]` : ''}`).first().click(); await p.waitForTimeout(120); };
  const shift = async (i, j, { date, sh, req, time, ends } = {}) => {
    if (date) await p.fill(`#aw-d-${i}-${j}`, date);
    if (sh) await p.selectOption(`#aw-s-${i}-${j}`, sh);
    if (req !== undefined) await p.fill(`#aw-q-${i}-${j}`, String(req));
    if (time) await p.fill(`#aw-t-${i}-${j}`, time);
    if (ends) await p.locator(`[data-aw-shift="${i}.${j}"] input[type=checkbox]`).check();
  };
  let taps = 0; const tapCount = () => p.evaluate(() => window.__taps || 0);
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);
  const before = await dump();

  await test("the owner's example: 11 Dec loading 4, night 4 (past midnight), 12 Dec morning 10, one contractor and rate; 18 worker-shifts; one save; booking prepared with exactly those three", async () => {
    await openEvent('E');
    await p.evaluate(() => { window.__taps = 0; document.addEventListener('click', () => { window.__taps++; }, true); });
    await addWorkers();
    await p.selectOption('[data-aw-f="0.role"]', GHATI);
    // suggestions are shown, never applied
    assert.match(await p.locator('[data-aw-act="use-ven"]').innerText(), /Sample Ghati One supplied Ghati last time · Use/);
    assert.equal(await p.locator('#aw-ven').inputValue(), '', 'the contractor is not filled in for you');
    assert.match(await p.locator('[data-aw-act="use-rate"]').innerText(), /Last time ₹650 · Use/);
    assert.equal(await p.locator('#aw-rate-0').inputValue(), '', 'the rate is not filled in for you');
    await act('use-ven'); assert.equal(await p.locator('#aw-ven').inputValue(), 'ka');
    await p.fill('#aw-rate-0', '700');
    await act('more');
    await shift(0, 0, { date: day(7), sh: 'l', req: 4, time: '18:00' });
    await act('add-shift', 0); await shift(0, 1, { date: day(7), sh: 'n', req: 4, time: '22:00', ends: true });
    await act('add-shift', 0); await shift(0, 2, { date: day(8), sh: 'm', req: 10, time: '05:00' });
    assert.match(await p.locator('[data-aw-total]').innerText(), /^18 worker-shifts on 2 days$/);
    assert.equal(await p.locator('#aw-book').isVisible(), true);
    taps = await tapCount();
    await p.locator('#aw-book').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(400);
    const e = await evOf('E');
    const needs = e.labourPlan.needs.map(n => [n.role, n.date, n.shift, n.time, n.req, n.ends]).sort();
    assert.deepEqual(needs, [[GHATI, day(7), 'l', '18:00', 4, 'same'], [GHATI, day(7), 'n', '22:00', 4, 'next'], [GHATI, day(8), 'm', '05:00', 10, 'same']].sort());
    assert.deepEqual(e.labour.rows.map(r => [r.role, r.venId, r.rate, r.counts]), [[GHATI, 'ka', 700, {}]]);
    assert.deepEqual(e.labourPlan.att || [], [], 'no attendance');
    // the booking: exactly the three shifts, ticked, with their own day, number and time
    const lines = await p.locator('#lo-rows .lo-line').evaluateAll(xs => xs.map(x => { const v = s => x.querySelector(`[data-lo-k="${s}"]`); return [v('date')?.value, v('shift')?.value, v('qty')?.value, v('time')?.value]; }));
    assert.deepEqual(lines, [[day(7), 'l', '4', '18:00'], [day(7), 'n', '4', '22:00'], [day(8), 'm', '10', '05:00']]);
    assert.match(await p.locator('#lo-text').inputValue(), /Ghati/);
    console.log(`  taps from + Add to the prepared booking: ${taps + 1} (fields filled by keyboard not counted)`);
  });

  await test('nothing is booked, sent or charged by planning; the event page shows the plan under the contractor', async () => {
    await p.locator('#lo-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(200); }
    const e = await evOf('E');
    assert.deepEqual(e.labourOrders || [], [], 'preparing the booking saved nothing');
    assert.deepEqual((await dump()).expenses, before.expenses);
    assert.deepEqual((await dump()).vPays, before.vPays);
    await openEvent('E');
    assert.equal(await p.locator('[data-lab-contractor="ka"] [data-to-book]').count(), 3);
    assert.match(await p.locator('[data-lab-contractor="ka"] [data-action="lab-send"]').innerText(), /Send booking/);
  });

  await test('no contractor: the shifts are saved as a plan only, shown under Not booked yet; no worker line is made', async () => {
    await addWorkers();
    await p.selectOption('[data-aw-f="0.role"]', ROJIYA);
    assert.equal(await p.locator('#aw-book').isVisible(), false, 'no booking without a contractor');
    await shift(0, 0, { date: day(8), sh: 'e', req: 6, time: '15:00' });
    await p.locator('#aw-save').click(); await p.waitForTimeout(600);
    const e = await evOf('E');
    assert.equal(e.labourPlan.needs.filter(n => n.role === ROJIYA).length, 1);
    assert.equal(e.labour.rows.filter(r => r.role === ROJIYA).length, 0);
    assert.match(await p.locator('[data-lab-unassigned]').innerText(), /Rojiya[\s\S]*no contractor yet[\s\S]*6 to book/);
  });

  await test('one contractor, several worker types, one save; "not decided" is kept as not decided', async () => {
    await addWorkers();
    await p.selectOption('#aw-ven', 'kb');
    await p.selectOption('[data-aw-f="0.role"]', BOYS);
    await shift(0, 0, { date: day(8), sh: 'm', req: 20, time: '08:00' });
    await act('add-group');
    await p.selectOption('[data-aw-f="1.role"]', GHATI);
    await shift(1, 0, { date: day(8), sh: 'e', time: '15:00' });   // how many: not decided yet
    assert.match(await p.locator('[data-aw-total]').innerText(), /^20 worker-shifts on 1 day$/);
    await p.locator('#aw-save').click(); await p.waitForTimeout(600);
    const e = await evOf('E');
    assert.equal(e.labourPlan.needs.find(n => n.role === BOYS).req, 20);
    assert.equal(e.labourPlan.needs.find(n => n.role === GHATI && n.shift === 'e').req ?? null, null, 'not decided stays not decided');
    assert.deepEqual(e.labour.rows.filter(r => r.venId === 'kb').map(r => r.role).sort(), [BOYS, GHATI].sort(), 'kb gets one line per type, chosen once');
  });

  await test('a shift already planned is refused with the shift named, and nothing at all is saved', async () => {
    await addWorkers();
    await p.selectOption('[data-aw-f="0.role"]', GHATI);
    await shift(0, 0, { date: day(9), sh: 'e', req: 2 });
    await act('add-shift', 0); await shift(0, 1, { date: day(8), sh: 'm', req: 3 });   // Ghati morning on the event day is planned already
    const pre = await evOf('E');
    await p.locator('#aw-save').click(); await p.waitForTimeout(400);
    assert.match(await p.locator('#aw-err').innerText(), /Ghati .*Morning: This worker type is already planned for that day and shift/);
    assert.equal(await p.locator('#aw-modal.active').count(), 1, 'the form stays open with what was typed');
    assert.deepEqual(await evOf('E'), pre);
    await p.locator('#aw-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(200); }
  });

  await test('the same shift twice in the form, or a bad number, is refused before anything is saved', async () => {
    await addWorkers();
    await shift(0, 0, { date: day(9), sh: 'e', req: 5 });
    await act('add-shift', 0); await shift(0, 1, { date: day(9), sh: 'e', req: 5 });
    const pre = await evOf('E');
    await p.locator('#aw-save').click(); await p.waitForTimeout(300);
    assert.match(await p.locator('#aw-err').innerText(), /entered twice/);
    await shift(0, 1, { sh: 'n', req: '2.5' });
    await p.locator('#aw-save').click(); await p.waitForTimeout(300);
    assert.match(await p.locator('#aw-err').innerText(), /whole number/);
    assert.deepEqual(await evOf('E'), pre);
    await p.locator('#aw-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(200); }
  });

  await test('Same shifts next day copies the last day; removing a shift works', async () => {
    await addWorkers();
    await shift(0, 0, { date: day(9), sh: 'l', req: 3, time: '17:00' });
    await act('add-shift', 0); await shift(0, 1, { date: day(9), sh: 'n', req: 3, time: '21:00' });
    await act('next-day', 0);
    const days = await p.locator('[id^="aw-d-0-"]').evaluateAll(xs => xs.map(x => x.value));
    assert.deepEqual(days, [day(9), day(9), day(10), day(10)]);
    assert.match(await p.locator('[data-aw-total]').innerText(), /^12 worker-shifts on 2 days$/);
    await act('del-shift', '0.3');
    assert.match(await p.locator('[data-aw-total]').innerText(), /^9 worker-shifts on 2 days$/);
    await p.locator('#aw-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(200); }
  });

  await test('work already recorded at ₹600: a new agreed rate of ₹650 gets its own line; the recorded line and its expense are untouched', async () => {
    await openEvent('W');
    await addWorkers();
    await p.selectOption('#aw-ven', 'kb'); await p.selectOption('[data-aw-f="0.role"]', BOYS);
    await p.fill('#aw-rate-0', '650');
    await shift(0, 0, { date: day(8), sh: 'm', req: 12, time: '08:00' });
    await p.locator('#aw-save').click(); await p.waitForTimeout(600);
    const e = await evOf('W');
    assert.deepEqual(e.labour.rows.map(r => [r.id === 'w1' ? 'w1' : 'new', r.role, r.venId, r.rate, r.counts]), [['w1', BOYS, 'kb', 600, { e: 3 }], ['new', BOYS, 'kb', 650, {}]]);
    assert.deepEqual((await dump()).expenses, before.expenses, 'the ₹1,800 expense is unchanged');
    assert.deepEqual(e.labour.expIds, { [`Labour|${BOYS}|kb`]: 'x1' });
  });

  await test('the same agreed rate reuses the line; the four-tab sheet stays reachable from Edit', async () => {
    await addWorkers();
    await p.selectOption('#aw-ven', 'kb'); await p.selectOption('[data-aw-f="0.role"]', BOYS);
    await p.fill('#aw-rate-0', '650');
    await shift(0, 0, { date: day(8), sh: 'e', req: 12, time: '16:00' });
    await p.locator('#aw-save').click(); await p.waitForTimeout(600);
    const e = await evOf('W');
    assert.equal(e.labour.rows.length, 2, 'no third line');
    assert.equal(e.labourPlan.needs.length, 2);
    await p.locator('#lab-ov [data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active');
    assert.equal(await p.locator('#lab-view [data-lab-view]').count(), 4);
    await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
  });

  await test('no sideways scroll at 360 px, in English and both languages', async () => {
    for (const lang of ['en', 'both']) {
      await p.evaluate(l => localStorage.setItem('ffv2_lang', l), lang); await openEvent('E');
      await addWorkers(); await act('more'); await act('add-group');
      const w = await p.evaluate(() => { const s = document.querySelector('#aw-modal .sheet'); return [s.scrollWidth, s.clientWidth]; });
      assert.ok(w[0] <= w[1], `${lang}: ${w}`);
      await p.locator('#aw-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
      if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(200); }
    }
    await p.evaluate(() => localStorage.setItem('ffv2_lang', 'en'));
  });

  // Phone test, 11 Dec
  await test('Back with typed entries asks first: Keep editing keeps them, Discard closes; an untouched form just closes', async () => {
    await openEvent('E'); await addWorkers();
    await p.goBack(); await p.waitForTimeout(400);
    assert.equal(await p.locator('#aw-modal.active, #ask-modal.active').count(), 0, 'untouched: no question');
    await addWorkers(); await shift(0, 0, { req: 7 });
    await p.goBack(); await p.waitForTimeout(400);
    assert.match(await p.locator('#ask-modal.active').innerText(), /Discard changes/);
    await p.locator('#ask-actions button', { hasText: 'Keep editing' }).click(); await p.waitForTimeout(400);
    assert.equal(await p.locator('#aw-q-0-0').inputValue(), '7');
    await p.goBack(); await p.waitForTimeout(400);
    await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(500);
    assert.equal(await p.locator('#aw-modal.active').count(), 0);
    assert.equal(await p.locator('#tab-evdetail.active').count(), 1, 'still on the event');
  });

  await test('360 px: suggestions do not cover a box, an empty time says so, and the booking shows whole Shift and Time boxes', async () => {
    await addWorkers(); await p.selectOption('#aw-role-0', GHATI); await p.waitForTimeout(200);
    const cover = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return r('[data-aw-act="use-rate"]').top - Math.max(r('#aw-role-0').bottom, r('#aw-rate-0').bottom); });
    assert.ok(cover >= 4, 'gap ' + cover);
    assert.equal(await p.locator('.field.t-empty #aw-t-0-0').count(), 1);
    await p.fill('#aw-t-0-0', '07:00'); assert.equal(await p.locator('.field.t-empty #aw-t-0-0').count(), 0);
    await p.keyboard.press('Escape'); await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(500);
    await p.locator('[data-lab-contractor="ka"] [data-action="lab-send"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(400);
    const w = await p.locator('#lo-rows .lo-line').first().locator('input, select').evaluateAll(xs => xs.filter(x => x.type !== 'checkbox').map(x => Math.round(x.getBoundingClientRect().width)));
    assert.ok(w.length === 4 && Math.min(...w) >= 120, 'box widths ' + w);
    assert.equal(await p.locator('#lo-rows .sel-full').count(), 0, 'no shift name is cut');
    const s = await p.evaluate(() => { const x = document.querySelector('#lo-modal .sheet'); return x.scrollWidth - x.clientWidth; }); assert.ok(s <= 0);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'add workers 6.7 FAIL' : 'add workers 6.7 PASS'); process.exit(failed ? 1 : 0);
})();
