// 6.7.0 Labour & cooks overview (owner review, 10 Dec 2026): the event page must say exactly what the records say.
// Booked = on a contractor's booking; confirmed = what they confirmed (0 stays 0); came = recorded attendance (0 stays 0);
// a contractor is shown as the one to book only when they are the only contractor of that worker type, and then marked
// "not booked yet"; declined shifts are still to book; lines without a working day stay visible; a contractor with only a
// (cancelled) booking keeps a card. Also B-23: a new booking starts from the planned shifts still to book.
// Display only: the saved data must not change by looking. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const GHATI = 'Ghati – घाटी', BOYS = 'Boys – बॉईज', PRO = 'PRO – पी.आर.ओ.', CHINESE = 'Chinese Cook – चायनीज आचारी';
const BASE = { version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [['ka', 'Sample Ghati One'], ['kc', 'Sample Ghati Two'], ['kb', 'Sample Boys Team'], ['kd', 'Sample Old Team'], ['kk', 'Sample Cook']].map(([id, name], i) => ({ id, name, cat: 'Labour', phone: '90000003' + i + '0' })),
  events: [] };
const ev = (id, rows) => ({ id, name: 'Sample ' + id, date: day(8), venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 300000, guests: 300, photoIds: [], meals: ['lunch'],
  labour: { mode: '', expIds: {}, rows } });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; delete d.exportedAt;
    return JSON.parse(JSON.stringify(d, (k, v) => k === '_rev' ? undefined : v)); });   // the counters move when the test itself imports
  const openEvent = async id => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const flat = async sel => (await p.locator(sel).innerText()).replace(/\s+/g, ' ');
  const line = async (card, needId) => flat(`${card} [data-need="${needId}"]`);
  const byDay = async () => { await p.locator('[data-action="lab-ov-by"][data-id="day"]').click(); await p.waitForTimeout(250); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  // Bookings, replies and attendance are made with the app's own module, as the order sheet would
  const built = await p.evaluate(async ({ BASE, A, B, GHATI, BOYS, PRO, d }) => {
    const LO = await import('./labour-orders.js');
    let n = 0; const mk = pre => `${pre}${++n}`; let t = 0; const at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const make = e => { let cur = e;
      const put = r => { cur = { ...cur, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}), ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}) }; return r; };
      const need = (role, date, shift) => cur.labourPlan.needs.find(x => x.role === role && x.date === date && x.shift === shift).id;
      const add = (role, date, shift, time, req) => { put(LO.addNeed(cur, { role, date, shift, time, req }, mk, at())); return need(role, date, shift); };
      const send = (venId, lines) => { const r = put(LO.saveOrderDraft(cur, { venId, lang: 'en', note: '', rates: false, ingr: false, lines }, mk, at()));
        const v = put(LO.prepareMessage(cur, r.orderId, 'Namaste! Labour order: sample', at())).v;
        put(LO.exposeMessage(cur, r.orderId, v, 'opened', at())); put(LO.markSent(cur, r.orderId, v, at())); return r.orderId; };
      const reply = (orderId, needId, rep) => { const l = LO.ordersOf(cur).find(o => o.id === orderId).draft.lines.find(x => x.need === needId); put(LO.recordReply(cur, orderId, l.id, rep, at())); };
      return { put, add, send, reply, get: () => cur }; };
    const S = (src, role, date, shift, time, qty) => ({ kind: 'shift', src, role, date, shift, time, qty });
    // A: two Ghati contractors, one Boys contractor, PRO with no contractor
    const a = make(A), N = {};
    N.load = a.add(GHATI, d[7], 'l', '18:00', 4); N.night = a.add(GHATI, d[7], 'n', '22:00', 10); N.gm = a.add(GHATI, d[8], 'm', '05:00', 8);
    N.bm = a.add(BOYS, d[8], 'm', '08:00', 20); N.be = a.add(BOYS, d[8], 'e', '16:00', 20); N.bnext = a.add(BOYS, d[9], 'e', '16:00', 10);
    N.pro = a.add(PRO, d[8], 'm', '09:00', 2); N.gdec = a.add(GHATI, d[9], 'm', '06:00', 5);
    const ka = a.send('ka', [S('g1', GHATI, d[7], 'l', '18:00', 4), S('g1', GHATI, d[7], 'n', '22:00', 6)]);
    a.reply(ka, N.night, { k: 'confirmed', to: 6 });                                    // load: no reply; night: 6 of the 10 booked from ka
    const kb = a.send('kb', [S('b1', BOYS, d[8], 'm', '08:00', 20), S('b1', BOYS, d[8], 'e', '16:00', 20)]);
    a.reply(kb, N.bm, { k: 'confirmed', to: 0 }); a.reply(kb, N.be, { k: 'confirmed', to: 16 });   // ordered 20 / confirmed 0; ordered 20 / confirmed 16
    const kc = a.send('kc', [S('g2', GHATI, d[9], 'm', '06:00', 5)]);
    a.reply(kc, N.gdec, { k: 'declined' });                                             // declined: still to book
    a.put(LO.setAttendance(a.get(), [{ need: N.load, row: 'g1', n: 0 }], mk, at()));     // explicit zero attendance
    // B: one contractor fully confirmed, one more shift not booked; old quick entries, an extra, a cook; a contractor with only a cancelled booking
    const b = make(B), M = {};
    M.one = b.add(BOYS, d[8], 'm', '08:00', 12); M.two = b.add(BOYS, d[9], 'm', '08:00', 6);
    const kb2 = b.send('kb', [S('q2', BOYS, d[8], 'm', '08:00', 12)]); b.reply(kb2, M.one, { k: 'confirmed', to: 12 });
    const kd = b.send('kd', [S('', BOYS, d[8], 'm', '08:00', 3)]); b.put(LO.cancelOrder(b.get(), kd, 'Not needed', at()));
    for (const e of [a.get(), b.get()]) { LO.checkLabourPlan(e.labourPlan); LO.checkLabourOrders(e.labourOrders); }
    return { data: { ...BASE, events: [a.get(), b.get()] }, N, M };
  }, { BASE, A: ev('A', [{ id: 'g1', role: GHATI, venId: 'ka', rate: 700, counts: {} }, { id: 'g2', role: GHATI, venId: 'kc', rate: 700, counts: {} },
      { id: 'b1', role: BOYS, venId: 'kb', rate: 600, counts: {} }]),
    B: ev('B', [{ id: 'q2', role: BOYS, venId: 'kb', rate: 600, counts: {} }, { id: 'q1', role: BOYS, venId: 'kb', rate: 500, counts: { e: 3 } },
      { id: 'x1', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 800, venId: 'kb' },
      { id: 'c1', job: true, role: CHINESE, people: 3, rate: 6000, venId: 'kk', meal: 'lunch', dishes: ['Hakka Noodles'] }]),
    GHATI, BOYS, PRO, d: Object.fromEntries([7, 8, 9].map(k => [k, day(k)])) });
  const { N, M } = built;
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, built.data);
  const before = await dump();

  await test('a contractor card shows only the shifts booked from them; a shared worker type is not given to either', async () => {
    await openEvent('A');
    const ka = '[data-lab-contractor="ka"]', kc = '[data-lab-contractor="kc"]';
    assert.equal(await p.locator(`${ka} [data-need]`).count(), 2, 'ka: loading and night only');
    assert.equal(await p.locator(`${ka} [data-need="${N.gm}"]`).count(), 0, 'the unbooked Ghati morning is not put on ka');
    assert.equal(await p.locator(`${kc} [data-need="${N.gm}"], ${kc} [data-need="${N.load}"]`).count(), 0, 'nor on kc');
    assert.equal(await p.locator(`${ka} [data-to-book]`).count(), 0, 'with two Ghati contractors nothing is "to book" on a card');
  });

  await test('ordered vs confirmed vs came: no reply, 6 of 6, 0 of 20, 16 of 20, declined, came 0', async () => {
    assert.match(await line('[data-lab-contractor="ka"]', N.load), /4 ordered · no reply yet · came 0/);
    assert.match(await line('[data-lab-contractor="ka"]', N.night), /6 ordered · 6 confirmed/);
    assert.match(await line('[data-lab-contractor="kb"]', N.bm), /20 ordered · 0 confirmed/);
    assert.doesNotMatch(await line('[data-lab-contractor="kb"]', N.bm), /20 confirmed/);
    assert.match(await line('[data-lab-contractor="kb"]', N.be), /20 ordered · 16 confirmed/);
    assert.match(await line('[data-lab-contractor="kc"]', N.gdec), /5 ordered · declined/);
  });

  await test('the sole contractor of a type is shown as the one to book, marked not booked yet; the booking chip is not "confirmed"', async () => {
    const kb = '[data-lab-contractor="kb"]';
    assert.match(await line(kb, N.bnext), /10 not booked yet/);
    assert.match(await flat(`${kb} [data-lab-more]`), /1 more shift not booked yet/);
    assert.doesNotMatch(await flat(`${kb} .lab-ov-h`), /Booking confirmed/);
    assert.match(await flat(`${kb} [data-action="lab-send"]`), /Book the rest/);
  });

  await test('still to book with no single contractor: part-booked, unbooked, declined and no-contractor shifts, with what is left', async () => {
    const u = '[data-lab-unassigned]';
    assert.match(await line(u, N.night), /choose Sample Ghati One or Sample Ghati Two · 6 of 10 ordered\s*4 to book/);
    assert.match(await line(u, N.gm), /choose Sample Ghati One or Sample Ghati Two\s*8 to book/);
    assert.match(await line(u, N.gdec), /5 to book/);
    assert.match(await line(u, N.pro), /no contractor yet\s*2 to book/);
    assert.equal(await p.locator(`${u} [data-need="${N.load}"], ${u} [data-need="${N.bm}"]`).count(), 0, 'fully booked shifts are not repeated');
  });

  await test('by day: needed, ordered and confirmed per contractor, what is left, and came', async () => {
    await byDay();
    const c = '#labour-card';
    assert.match(await line(c, N.bm), /Sample Boys Team 20 ordered · 0 confirmed\s*20 needed/);
    assert.match(await line(c, N.be), /Sample Boys Team 20 ordered · 16 confirmed\s*20 needed/);
    assert.match(await line(c, N.night), /Sample Ghati One 6 ordered · 6 confirmed · 4 not booked yet\s*10 needed/);
    assert.match(await line(c, N.load), /Sample Ghati One 4 ordered · no reply yet · came 0\s*4 needed/);
    assert.match(await line(c, N.gdec), /Sample Ghati Two 5 ordered · declined · 5 not booked yet\s*5 needed/);
    assert.match(await line(c, N.bnext), /Sample Boys Team · not booked yet\s*10 needed/);
    assert.match(await line(c, N.pro), /No contractor yet\s*2 needed/);
    await p.locator('[data-action="lab-ov-by"][data-id="ven"]').click(); await p.waitForTimeout(200);
  });

  await test('a fully confirmed booking says "Booking confirmed" and still shows the shift not yet booked', async () => {
    await openEvent('B');
    const kb = '[data-lab-contractor="kb"]';
    assert.match(await flat(`${kb} [data-lab-state]`), /Booking confirmed/);
    assert.match(await line(kb, M.one), /12 ordered · 12 confirmed/);
    assert.match(await line(kb, M.two), /6 not booked yet/);
    assert.match(await flat(`${kb} [data-lab-more]`), /1 more shift not booked yet/);
  });

  await test('a contractor with only a cancelled booking keeps a card; until the cancellation is sent it says they expect the old numbers', async () => {
    const kd = '[data-lab-contractor="kd"]';
    assert.match(await flat(`${kd} [data-lab-state]`), /Expects the old numbers/);
    assert.equal(await p.locator(`${kd} [data-action="lab-send"]`).count(), 1);
  });

  await test('by day: old quick entries and other charges stay visible under "No day given"; the cook is on its day', async () => {
    await byDay();
    const u = await flat('[data-lab-undated]');
    assert.match(u, /Boys · Sample Boys Team/); assert.match(u, /Evening 3/); assert.match(u, /Tempo/);
    assert.match(await flat('#labour-card'), /Chinese Cook · Lunch · Hakka Noodles · Sample Cook/);
    assert.doesNotMatch(u, /Chinese Cook/);
    assert.match(await flat('#labour-card'), /Total · 3 shifts\s*₹8,300/, 'the money total is the same in both views');
    await p.locator('[data-action="lab-ov-by"][data-id="ven"]').click(); await p.waitForTimeout(200);
    assert.match(await flat('#labour-card'), /Total · 3 shifts\s*₹8,300/);
  });

  await test('B-23: a new booking starts from the planned shifts still to book, each with its own day; nothing is saved by opening it', async () => {
    await openEvent('A');
    await p.locator('[data-lab-contractor="kb"] [data-action="lab-send"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    // kb already has a booking: the unbooked shift is offered, not ticked
    const on = await p.locator('#lo-modal input[type="checkbox"]:checked').count(), all = await p.locator('#lo-modal input[type="checkbox"]').count();
    assert.ok(all > on, 'the extra planned shift is offered unticked on an existing booking');
    await p.locator('#lo-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(200); }
    // A fresh event: one contractor, three planned shifts, nothing booked → the booking lists all three
    await p.evaluate(async d => { const db = await import('./db.js'), LO = await import('./labour-orders.js'), x = await db.exportAllData();
      let e = { id: 'C', name: 'Sample C', date: d[8], venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 100000, guests: 100, photoIds: [], meals: ['lunch'], labour: { mode: '', expIds: {}, rows: [{ id: 'gc', role: 'Ghati – घाटी', venId: 'ka', rate: '', counts: {} }] } };
      let k = 0; const mk = s => `${s}c${++k}`;
      for (const [dd, sh, tm, rq] of [[d[7], 'l', '18:00', 4], [d[7], 'n', '22:00', 4], [d[8], 'm', '05:00', 10]]) e = { ...e, ...LO.addNeed(e, { role: 'Ghati – घाटी', date: dd, shift: sh, time: tm, req: rq }, mk, new Date().toISOString()) };
      x.events.push(e); delete x.manifest; await db.importAllData(x, 'replace'); }, Object.fromEntries([7, 8].map(k => [k, day(k)])));
    const pre = await dump();
    await openEvent('C');
    await p.locator('[data-lab-contractor="ka"] [data-action="lab-send"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    const qs = await p.locator('#lo-modal input[id^="lo-q-"]').evaluateAll(xs => xs.map(x => x.value));
    assert.deepEqual(qs, ['4', '4', '10']);
    assert.match(await p.locator('#lo-text').inputValue(), /Ghati/);
    await p.locator('#lo-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(200); }
    assert.deepEqual(await dump(), pre, 'opening the booking saves nothing');
    await openEvent('A');
  });

  await test('looking changes nothing that is saved', async () => {
    const now = await dump(); now.events = now.events.filter(e => e.id !== 'C');
    assert.deepEqual(now, before);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'labour overview 6.7.0 FAIL' : 'labour overview 6.7.0 PASS'); process.exit(failed ? 1 : 0);
})();
