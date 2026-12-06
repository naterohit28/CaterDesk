// v6.5.0 Stage 4 verification (CTO): the remembered labour completeness answer (labourSummary) can never be out of date.
// Every check compares the remembered answer with a fresh one ({ fresh: true }) for the same records and clock, after
// changes made the ways the app makes them: a new saved record, the same record object changed in place, a change that
// leaves every amount the same, another window's save, a backup restored or merged, an event deleted and brought back
// with Undo, and a new minute or a 24 h / 48 h warning boundary (injected clock, Asia/Kolkata). It also checks that the
// memory is released with replaced or deleted records. Synthetic data, a fresh browser profile, the isolated test server.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const GHATI = 'Ghati – घाटी', BOYS = 'Boys – बॉईज';
const IST = s => new Date(s + '+05:30');
const T0 = IST('2026-12-10T13:59:00');                     // 48 h and one minute before ka reports (12 Dec 14:00)
const KA = IST('2026-12-12T14:00:00');
const x = (id, evId, cat, head, amt, more = {}) => ({ id, evId, cat, head, amt, date: '2026-12-05', pay: 'paid', mode: 'Cash – रोख', billIds: [], notes: 'Sample', ...more });
const DATA = { version: 'ffv2', photos: [], vPays: [], cPays: [],
  vendors: ['ka', 'kb', 'kc', 'kd'].map((id, i) => ({ id, name: 'Sample Contractor ' + id, cat: 'Labour', phone: '900000050' + i })),
  expenses: [x('FD', 'F1', 'Raw Material', 'Grocery – किराणा', 20000), x('ML', 'F1', 'Raw Material', 'Vegetable – भाजी', 1800),
    x('FD2', 'F2', 'Raw Material', 'Grocery – किराणा', 20000), x('ML2', 'F2', 'Raw Material', 'Vegetable – भाजी', 1800)],
  events: [{ id: 'Q2', name: 'Sample Q2', date: '2026-12-20', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 100000, guests: 200, photoIds: [], meals: ['dinner'], labour: { mode: '', expIds: {}, rows: [] } }] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--js-flags=--expose-gc'] });
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Kolkata' });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; let cur = ''; p.on('pageerror', e => errors.push(cur + ': ' + e.message));
  let failed = 0;
  const test = async (name, fn) => { cur = name; try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  await p.clock.setFixedTime(T0);
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  // F1: a held event (5 Dec) with attendance, a package and a cancelled order, its labour costs still to check.
  // F2: the same, with every labour item decided (no labour blocker). R1: ka's order for 12 Dec 14:00, prepared, not sent.
  const built = await p.evaluate(async ({ GHATI, BOYS }) => {
    const LO = await import('./labour-orders.js');
    let n = 0; const mk = pre => `${pre}${++n}`; let t = 0; const at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const R = (id, role, venId, rate) => ({ id, role, venId, rate, counts: {} });
    const make = e => { let cur = e;
      const put = r => { cur = { ...cur, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}), ...(r.rows ? { labour: { ...cur.labour, rows: r.rows } } : {}), ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}) }; return r; };
      const need = (role, date, shift) => cur.labourPlan.needs.find(x => x.role === role && x.date === date && x.shift === shift).id;
      return { put, need, get: () => cur }; };
    const base = { venue: 'Sample Hall', type: 'Wedding – लग्न', guests: 300, photoIds: [], meals: ['dinner'] };
    const f = make({ ...base, name: 'Sample F1', id: 'F1', date: '2026-12-05', billing: 100000, labour: { mode: '', expIds: {}, rows: [R('G', GHATI, 'ka', 700), R('B', BOYS, 'kb', 600),
      { id: 'PJ', role: BOYS, job: true, people: 10, rate: 6000, venId: 'kb' }, R('PB', BOYS, 'kb', 0), R('K', GHATI, 'kd', 0),
      { id: 'XT', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 1500, venId: 'ka' }] } });
    f.put(LO.addNeed(f.get(), { role: GHATI, date: '2026-12-05', shift: 'm', time: '06:00', req: 6 }, mk, at()));
    f.put(LO.addNeed(f.get(), { role: BOYS, date: '2026-12-05', shift: 'm', time: '07:00', req: 14 }, mk, at()));
    const NA = f.need(GHATI, '2026-12-05', 'm'), NB = f.need(BOYS, '2026-12-05', 'm');
    f.put(LO.setAttendance(f.get(), [{ need: NA, row: 'G', n: 5 }, { need: NA, row: 'K', n: 1 }, { need: NB, row: 'B', n: 4 }, { need: NB, row: 'PB', n: 10 }], mk, at()));
    f.put(LO.setPackage(f.get(), { row: 'PJ', covers: [{ need: NB, row: 'PB' }], incl: [] }, mk, at()));
    const od = f.put(LO.saveOrderDraft(f.get(), { venId: 'kd', lang: 'en', note: '', rates: false, ingr: false, lines: [{ kind: 'shift', src: '', role: GHATI, date: '2026-12-05', shift: 'm', time: '', qty: 2 }] }, mk, at())).orderId;
    const v = f.put(LO.prepareMessage(f.get(), od, 'Namaste! Labour order: sample', at())).v;
    f.put(LO.exposeMessage(f.get(), od, v, 'opened', at())); f.put(LO.markSent(f.get(), od, v, at())); f.put(LO.cancelOrder(f.get(), od, 'Not needed', at()));
    const r = make({ ...base, name: 'Sample R1', id: 'R1', date: '2026-12-13', billing: 300000, labour: { mode: '', expIds: {}, rows: [R('RG', GHATI, 'ka', 700)] } });
    r.put(LO.addNeed(r.get(), { role: GHATI, date: '2026-12-12', shift: 'e', time: '16:00', req: 6 }, mk, at()));
    r.put(LO.saveOrderDraft(r.get(), { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: [{ kind: 'shift', src: 'RG', role: GHATI, date: '2026-12-12', shift: 'e', time: '14:00', qty: 6 }] }, mk, at()));
    for (const e of [f.get(), r.get()]) { LO.checkLabourPlan(e.labourPlan); LO.checkLabourOrders(e.labourOrders); }
    return { F1: f.get(), R1: r.get(), NA };
  }, { GHATI, BOYS });
  DATA.events.push(built.F1, { ...structuredClone(built.F1), id: 'F2', name: 'Sample F2' }, built.R1);
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);

  // Decide every open labour item of an event the way the app does (LO.decide → review → one checked save)
  const resolveAll = id => p.evaluate(async id => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
    const ev = await db.getOne('events', id), xs = await db.getAll('expenses'), chk = LO.labourCostCheck(ev, xs, new Date());
    const pick = i => ['na', 'nocharge', 'included', 'final', 'paiddirect'].find(d => (i.allow || []).includes(d));
    const left = chk.open.filter(i => !pick(i)).map(i => i.key);
    if (left.length) throw new Error('No decision possible for ' + left.join(', '));
    const recs = chk.open.map(i => LO.decide(i, pick(i), 'Sample reason', new Date().toISOString()));
    await db.putChecked('events', { ...ev, labourPlan: { ...ev.labourPlan, review: [...ev.labourPlan.review, ...recs] } }, ev);
    return recs.length; }, id);
  // What a fresh check says, straight from the stored records: the events held by now with labour blockers
  const truth = () => p.evaluate(async () => { const db = await import('./db.js'), LO = await import('./labour-orders.js'), U = await import('./utils.js');
    const events = await db.getAll('events'), xs = await db.getAll('expenses'), now = new Date(), day = U.today();
    return events.filter(e => e.date <= day && LO.labourSummary(e, xs.filter(v => !v.draft), now, { fresh: true }).blockers.length).map(e => e.id).sort(); });
  const homeRow = () => p.evaluate(() => document.querySelector('#pending-list [data-pending="labourcheck"]')?.innerText.replace(/\s+/g, ' ').trim() || '');
  const waitRow = async (n, why) => { const want = n ? `${n} event${n > 1 ? 's' : ''} with labour costs to check` : '';
    try { await p.waitForFunction(w => { const t = document.querySelector('#pending-list [data-pending="labourcheck"]')?.innerText.replace(/\s+/g, ' ').trim() || ''; return w ? t.includes(w) : !t; }, want, { timeout: 5000 }); }
    catch { assert.fail(`${why}: Home shows "${await homeRow()}", expected "${want}"`); }
    assert.equal((await truth()).length, n, why + ': matches a fresh check of the stored records'); };
  const goHome = async () => { await p.locator('#n-home:visible').click().catch(() => {}); await p.waitForSelector('#kpi .card'); };

  await test('setup: F2 can be fully decided, F1 stays open', async () => {
    assert.ok(await resolveAll('F2') > 0);
    assert.deepEqual(await truth(), ['F1']);
  });

  /* ═════════ 1. Each change gives a fresh answer at once, also when no amount changes ═════════ */
  await test('changes to attendance, packages, orders, decisions and expenses give a fresh answer, both as a new record and changed in place', async () => {
    const r = await p.evaluate(async ({ NA }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
      const now = new Date(), base = await db.getOne('events', 'F2'), xs0 = await db.getAll('expenses');
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const changes = {
        'attendance removed': e => { e.labourPlan.att = e.labourPlan.att.filter(a => a.need !== NA); },
        'attendance count changed (no amount changes)': e => { e.labourPlan.att.find(a => a.row === 'G').n = 6; },
        'package removed': e => { e.labourPlan.pkgs = []; },
        'package price set to 0': e => { e.labour.rows.find(r => r.id === 'PJ').rate = 0; },
        'order cancellation undone': e => { const o = e.labourOrders.find(o => o.cancel); delete o.cancel; },
        'last decision withdrawn': e => { e.labourPlan.review.pop(); },
        'all decisions withdrawn': e => { e.labourPlan.review = []; },
      };
      const xChanges = {
        'a labour expense added for kd': xs => [...xs, { id: 'LX', evId: 'F2', cat: 'Labour', head: 'Ghati – घाटी', amt: 700, venId: 'kd', date: '2026-12-05', pay: 'credit', billIds: [] }],
        'an expense moved to labour, same amount': xs => xs.map(v => v.id === 'ML2' ? { ...v, cat: 'Labour', head: 'Boys – बॉईज', venId: 'kb' } : v),
        'an expense marked as a draft, same amount': xs => xs.map(v => v.id === 'FD2' ? { ...v, draft: true } : v),
        'an expense removed': xs => xs.filter(v => v.id !== 'FD2'),
        'only a note changed': xs => xs.map(v => v.id === 'FD2' ? { ...v, notes: 'Changed' } : v),
      };
      const out = [];
      for (const [name, f] of Object.entries(changes)) for (const how of ['new record', 'in place']) {
        const ev = structuredClone(base); const before = LO.labourSummary(ev, xs0, now); LO.labourSummary(ev, xs0, now);   // remembered
        let after; if (how === 'in place') { f(ev); after = ev; } else { after = structuredClone(ev); f(after); }
        const cached = LO.labourSummary(after, xs0, now), fresh = LO.labourSummary(after, xs0, now, { fresh: true });
        out.push({ name: name + ' (' + how + ')', ok: same(cached, fresh), changed: !same(before, cached) });
      }
      for (const [name, f] of Object.entries(xChanges)) {
        const ev = structuredClone(base); const before = LO.labourSummary(ev, xs0, now);
        const xs1 = f(xs0), cached = LO.labourSummary(ev, xs1, now), fresh = LO.labourSummary(ev, xs1, now, { fresh: true });
        out.push({ name, ok: same(cached, fresh), changed: !same(before, cached) });
        // and an expense changed in place
        const xs2 = structuredClone(xs0); LO.labourSummary(ev, xs2, now); const t = f(xs2);
        if (t.length === xs2.length) { t.forEach((v, i) => Object.assign(xs2[i], v)); out.push({ name: name + ' (in place)', ok: same(LO.labourSummary(ev, xs2, now), LO.labourSummary(ev, xs2, now, { fresh: true })), changed: null }); }
      }
      return out; }, { NA: built.NA });
    const bad = r.filter(c => !c.ok).map(c => c.name); assert.deepEqual(bad, [], 'remembered answer differs from a fresh one');
    const mustChange = ['attendance removed', 'package removed', 'last decision withdrawn', 'all decisions withdrawn', 'a labour expense added for kd'];
    for (const n of mustChange) for (const c of r.filter(c => c.name.startsWith(n))) assert.ok(c.changed, c.name + ' changed the answer');
    console.log('   ' + r.length + ' changes checked; answer changed for ' + r.filter(c => c.changed).length + ', all equal to a fresh check');
  });

  /* ═════════ 2. The clock: a new minute, and the 24 h / 48 h warnings at their boundaries ═════════ */
  await test('the remembered answer follows the clock: attendance becomes due at the minute the shift starts', async () => {
    const r = await p.evaluate(async ({ NA }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
      const xs = await db.getAll('expenses'), ev = await db.getOne('events', 'F2'); ev.labourPlan.att = ev.labourPlan.att.filter(a => a.need !== NA); 
      const start = new Date('2026-12-05T06:00:00+05:30').getTime();
      const times = [-61000, -1000, 0, 1000, 30000, 59999, 60000, 3600000];
      return times.map(dt => { const now = new Date(start + dt); LO.labourSummary(ev, xs, now);
        const cached = LO.labourSummary(ev, xs, now), fresh = LO.labourSummary(ev, xs, now, { fresh: true }), raw = LO.labourCostCheck(ev, xs, now);
        return { dt, same: JSON.stringify(cached) === JSON.stringify(fresh), att: raw.open.some(i => i.key === 'need:' + NA && !i.later), later: raw.open.some(i => i.key === 'need:' + NA && i.later), blocked: cached.blockers.length > 0, rawBlocked: raw.open.length > 0 }; }); }, { NA: built.NA });
    for (const c of r) { assert.ok(c.same, `at ${c.dt} ms: remembered = fresh`); assert.equal(c.blocked, c.rawBlocked, `at ${c.dt} ms: same as the check itself`); }
    assert.deepEqual(r.map(c => c.att), [false, false, true, true, true, true, true, true], 'attendance is asked for from 06:00 exactly');
    assert.deepEqual(r.map(c => c.later), [true, true, false, false, false, false, false, false], 'before 06:00 on the event day it is open as work still to come (CD-654-02)');
  });
  await test('48 h and 24 h warnings change at the exact minute, on Home without a reload', async () => {
    const due = t => p.evaluate(async t => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
      const r = LO.labourReadiness(await db.getOne('events', 'R1'), new Date(t), await db.getAll('vendors')); return r.issues.find(i => i.kind === 'not-sent')?.due; }, t.toISOString());
    const min = 60000, h = 3600000;
    assert.equal(await due(new Date(+KA - 48 * h - min)), 'later', '48 h and a minute before: not yet');
    assert.equal(await due(new Date(+KA - 48 * h)), 'warning', 'exactly 48 h before: within 48 h');
    assert.equal(await due(new Date(+KA - 24 * h - min)), 'warning', '24 h and a minute before: within 48 h');
    assert.equal(await due(new Date(+KA - 24 * h)), 'urgent', 'exactly 24 h before: within 24 h');
    // Home, open across the boundary: the app refreshes when it is shown again (and every 30 minutes while open)
    await p.clock.setFixedTime(new Date(+KA - 48 * h - min)); await p.reload(); await p.waitForSelector('#kpi .card'); await p.waitForTimeout(300);
    assert.equal(await p.locator('#lab-ready [data-ready-ev="R1"]').count(), 0, 'not on Home before 48 h');
    await p.clock.setFixedTime(new Date(+KA - 48 * h));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await p.waitForSelector('#lab-ready [data-ready-ev="R1"]', { timeout: 5000 });
    assert.match(await p.locator('#lab-ready [data-ready-ev="R1"]').innerText(), /48/);
    await p.clock.setFixedTime(new Date(+KA - 24 * h));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(500);
    assert.match(await p.locator('#lab-ready [data-ready-ev="R1"]').innerText(), /24/, 'now within 24 h');
    await p.clock.setFixedTime(T0); await p.reload(); await p.waitForSelector('#kpi .card');
  });

  /* ═════════ 3. Another window, backups, delete and Undo: Home always matches the stored records ═════════ */
  const p2 = await ctx.newPage(); p2.on('pageerror', e => errors.push('second window: ' + e.message));
  await p2.goto(BASE_URL); await p2.waitForSelector('#kpi', { state: 'attached' });
  const inP2 = (fn, arg) => p2.evaluate(async ({ fn, arg }) => { const db = await import('./db.js');
    await (new Function('db', 'arg', 'return (async () => {' + fn + '})()'))(db, arg); new BroadcastChannel('ff-data').postMessage('changed'); }, { fn, arg });
  let snapshot;
  await test('another window\'s change reaches Home without a reload', async () => {
    await p.reload(); await p.waitForSelector('#kpi .card'); await waitRow(1, 'start (F1 open, F2 decided)');
    snapshot = await p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; delete d.exportedAt; return d; });
    const att = n => `const ev = await db.getOne('events', 'F2'); await db.putChecked('events', { ...ev, labourPlan: { ...ev.labourPlan, att: ev.labourPlan.att.map(a => a.row === 'G' ? { ...a, n: ${n} } : a) } }, ev);`;
    await inP2(att(6)); await waitRow(2, 'attendance changed in another window (no amount changes): the decisions resting on it reopen');
    await inP2(att(5)); await waitRow(1, 'attendance put back in another window: the same facts as before, decided again');
    await inP2(`const xs = await db.getOne('expenses', 'ML2'); await db.putChecked('expenses', { ...xs, cat: 'Labour', head: 'Boys – बॉईज', venId: 'kb' }, xs);`);
    assert.equal((await truth()).length, await p.evaluate(() => { const t = document.querySelector('#pending-list [data-pending="labourcheck"]')?.innerText || ''; return +(t.match(/(\d+) event/)?.[1] || 0); }), 'an expense changed in another window (same amount): Home agrees with a fresh check');
  });
  await test('a backup restored (replace) or merged updates Home', async () => {
    const reopened = structuredClone(snapshot); const f2 = reopened.events.find(e => e.id === 'F2'); f2.labourPlan.att = f2.labourPlan.att.map(a => a.row === 'G' ? { ...a, n: 6 } : a);
    await inP2(`await db.importAllData(arg, 'replace');`, reopened); await waitRow(2, 'a backup where F2 has other attendance restored');
    await inP2(`await db.importAllData(arg, 'replace');`, snapshot); await waitRow(1, 'the earlier backup restored');
    const more = structuredClone(snapshot); more.events.push({ ...structuredClone(snapshot.events.find(e => e.id === 'F1')), id: 'F3', name: 'Sample F3' });
    await inP2(`await db.importAllData(arg, 'merge');`, more); await waitRow(2, 'a backup with one more open event merged');
  });
  await test('deleting an event and Undo update Home', async () => {
    await p.locator('#n-events:visible').click(); await p.locator('#ev-list [data-action="evdetail"][data-id="F3"]:visible').click(); await p.waitForSelector('#tab-evdetail .detail-name');
    await p.locator('#hdr-delete').click(); await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: 'Delete' }).click();
    await p.waitForTimeout(600); const undo = p.locator('#toast button', { hasText: /Undo/ });
    assert.equal((await truth()).length, 1, 'deleted');
    await undo.click(); await p.waitForTimeout(500); assert.equal((await truth()).length, 2, 'back with Undo');
    await goHome(); await waitRow(2, 'after Undo');
    await p.locator('#n-events:visible').click(); await p.locator('#ev-list [data-action="evdetail"][data-id="F3"]:visible').click(); await p.waitForSelector('#tab-evdetail .detail-name');
    await p.locator('#hdr-delete').click(); await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: 'Delete' }).click(); await p.waitForTimeout(400);
    await goHome(); await waitRow(1, 'deleted again');
  });

  /* ═════════ 4. Remembered and fresh agree everywhere; nothing out of date is counted as reconciled ═════════ */
  await test('remembered and fresh answers agree for every event, clock and consumer', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'), LO = await import('./labour-orders.js'), U = await import('./utils.js');
      const events = await db.getAll('events'), xs = await db.getAll('expenses'), bad = [];
      const clocks = ['2026-12-04T23:59:59', '2026-12-05T05:59:00', '2026-12-05T06:00:00', '2026-12-05T06:00:30', '2026-12-05T07:00:00', '2026-12-10T13:59:00', '2026-12-12T14:00:00', '2026-12-14T00:30:00'].map(s => new Date(s + '+05:30'));
      for (const now of clocks) for (const e of events) { LO.labourSummary(e, xs, now);
        if (JSON.stringify(LO.labourSummary(e, xs, now)) !== JSON.stringify(LO.labourSummary(e, xs, now, { fresh: true }))) bad.push(e.id + '@' + now.toISOString()); }
      const S = o => JSON.stringify(o, (k, v) => v instanceof Set ? [...v].sort() : v);
      const warm = { ids: U.reconciledIds(events, xs), pw: U.pendingWork(events, xs), rs: events.map(e => U.reconStatus(e, xs)), rb: events.map(e => U.reconBlockers(e, xs, [])) };
      const cold = (E, X) => ({ ids: U.reconciledIds(E, X), pw: U.pendingWork(E, X), rs: E.map(e => U.reconStatus(e, X)), rb: E.map(e => U.reconBlockers(e, X, [])) });
      const again = cold(events, xs), clean = cold(structuredClone(events), structuredClone(xs));   // clones: nothing remembered
      return { bad, ok: S(warm) === S(again) && S(warm) === S(clean) }; });
    assert.deepEqual(r.bad, []); assert.ok(r.ok, 'reconciledIds, pendingWork, reconStatus and reconBlockers equal with and without remembered answers');
  });
  await test('a remembered "reconciled" never survives a change: usual costs and the cost checklist drop the event at once', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'), U = await import('./utils.js');
      let ev = await db.getOne('events', 'F2'); const xs = await db.getAll('expenses');
      await db.putChecked('events', { ...ev, ...U.reconcileFields(ev, xs, []) }, ev);
      const events = await db.getAll('events'), f2 = events.find(e => e.id === 'F2'), q2 = events.find(e => e.id === 'Q2');
      const view = () => ({ rec: U.reconciledIds(events, xs).has('F2'), state: U.reconStatus(f2, xs).state, ref: U.costChecklist(q2, events, xs)?.ref?.id || null,
        usual: !!U.costVsUsual(q2, events, U.costByCategory(events, xs), U.reconciledIds(events, xs)) });
      const a = view(); view();                                   // remembered as reconciled
      f2.labourPlan.att.find(x => x.row === 'G').n = 6;            // the same record object changed in place: attendance only, no amount
      const b = view();
      const f2b = structuredClone(f2); f2b.labourPlan.att.find(x => x.row === 'G').n = 5; events[events.indexOf(f2)] = f2b;   // put back as a new record
      const c = { rec: U.reconciledIds(events, xs).has('F2'), state: U.reconStatus(f2b, xs).state };
      return { a, b, c }; });
    assert.equal(r.a.rec, true, 'reconciled'); assert.equal(r.a.state, 'reconciled'); assert.equal(r.a.ref, 'F2', 'the cost checklist uses it');
    assert.equal(r.b.rec, false, 'attendance changed: no longer reconciled'); assert.notEqual(r.b.state, 'reconciled');
    assert.notEqual(r.b.ref, 'F2', 'the cost checklist no longer uses it'); assert.equal(r.b.usual, false, 'not in usual costs');
    assert.equal(r.c.rec, true, 'put back exactly: reconciled again'); assert.equal(r.c.state, 'reconciled');
  });

  /* ═════════ 5. Memory: one answer per record, released with it ═════════ */
  await test('memory is bounded: replaced and deleted records and older answers are released', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
      if (typeof gc !== 'function') return { skip: true };
      const base = await db.getOne('events', 'F1'), xs = await db.getAll('expenses'), now = new Date('2026-12-10T12:00:00+05:30');
      let recs = 0, outs = 0; const regR = new FinalizationRegistry(() => recs++), regO = new FinalizationRegistry(() => outs++);
      (() => { for (let i = 0; i < 500; i++) { const e = structuredClone(base); e.id = 'M' + i; LO.labourSummary(e, xs, now); regR.register(e, i); } })();
      const keep = structuredClone(base);
      (() => { for (let m = 0; m < 200; m++) regO.register(LO.labourSummary(keep, xs, new Date(+now + m * 60000)), m); })();
      for (let k = 0; k < 20 && (recs < 500 || outs < 199); k++) { gc(); await new Promise(res => setTimeout(res, 50)); }
      return { recs, outs, kept: !!LO.labourSummary(keep, xs, now) }; });
    if (r.skip) { console.log('   (gc not exposed: skipped)'); return; }
    assert.ok(r.recs >= 495, `records dropped by the app are released (${r.recs}/500)`);
    assert.ok(r.outs >= 195, `only the latest answer per record is kept (${r.outs}/199 older answers released)`);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? `labour cache: ${failed} FAILED` : 'labour cache: remembered answers never out of date PASS');
  process.exit(failed ? 1 : 0);
})();
