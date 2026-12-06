// v6.5.0 Stage 4 independent review (CD-654): the labour cost check asks for recorded financial evidence, keeps work
// still to come open after the event, never lets "Final" verify changed dated attendance, and asks cancellation charges
// to name the expense they are in. Each case also checks that the remembered answer equals a fresh one.
// The rules in labour-orders.js, driven in the app's own modules; synthetic data, fresh profile, isolated local server.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ serviceWorkers: 'block', timezoneId: 'Asia/Kolkata' })).newPage(); p.setDefaultTimeout(15000);
  const errors = []; let cur = ''; p.on('pageerror', e => errors.push(cur + ': ' + e.message));
  let failed = 0;
  const test = async (name, fn) => { cur = name; try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  // Shared builders, kept on the page: a held event with two contractors, attendance, a package and every expense
  // the sheet's save would make for it (keyed with the authoritative labExpKey)
  await p.evaluate(async () => {
    const LO = await import('./labour-orders.js'), U = await import('./utils.js');
    const GHATI = 'Ghati – घाटी', BOYS = 'Boys – बॉईज';
    let n = 0; const mk = pre => `${pre}${++n}`; let t = 0; const at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const R = (id, role, venId, rate, counts = {}) => ({ id, role, venId, rate, counts });
    const apply = (cur, r) => ({ ...cur, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}), ...(r.rows ? { labour: { ...cur.labour, rows: r.rows } } : {}), ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}) });
    const needOf = (ev, role, date, shift) => ev.labourPlan.needs.find(x => x.role === role && x.date === date && x.shift === shift).id;
    const send = (ev, venId, lines) => { let e = ev; const r = LO.saveOrderDraft(e, { venId, lang: 'en', note: '', rates: false, ingr: false, lines }, mk, at()); e = apply(e, r);
      const m = LO.prepareMessage(e, r.orderId, 'Namaste! Labour order: sample', at()); e = apply(e, m); e = apply(e, LO.exposeMessage(e, r.orderId, m.v, 'opened', at())); e = apply(e, LO.markSent(e, r.orderId, m.v, at()));
      return { ev: e, id: r.orderId }; };
    const X = (id, ev, row, amt, more = {}) => ({ id, evId: ev.id, cat: LO.labExpKey(row).split('|')[0], head: LO.labExpKey(row).split('|')[1], amt, venId: row.venId || '', date: ev.date, pay: 'credit', billIds: [], ...more });
    const held = () => {
      const rows = [R('G', GHATI, 'ka', 700), { id: 'XT', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 1500, venId: 'ka' },
        { id: 'XN', kind: 'x', extra: 'travel', label: 'Auto', count: 1, rate: 0, venId: 'kb' }, R('B', BOYS, 'kb', 600),
        { id: 'PJ', role: BOYS, job: true, people: 10, rate: 6000, venId: 'kb' }, R('PB', BOYS, 'kb', 0)];
      let ev = { id: 'E', name: 'Sample E', date: '2026-12-05', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 100000, guests: 200, photoIds: [], meals: ['dinner'], labour: { mode: '', expIds: {}, rows } };
      ev = apply(ev, LO.addNeed(ev, { role: GHATI, date: '2026-12-05', shift: 'm', time: '06:00', req: 5 }, mk, at()));
      ev = apply(ev, LO.addNeed(ev, { role: BOYS, date: '2026-12-05', shift: 'm', time: '07:00', req: 14 }, mk, at()));
      const NA = needOf(ev, GHATI, '2026-12-05', 'm'), NB = needOf(ev, BOYS, '2026-12-05', 'm');
      ev = apply(ev, LO.setAttendance(ev, [{ need: NA, row: 'G', n: 5 }, { need: NB, row: 'B', n: 4 }, { need: NB, row: 'PB', n: 10 }], mk, at()));
      ev = apply(ev, LO.setPackage(ev, { row: 'PJ', covers: [{ need: NB, row: 'PB' }], incl: ['fee'] }, mk, at()));
      const r = id => ev.labour.rows.find(x => x.id === id);
      const xs = [X('XG', ev, r('G'), 3500), X('XTR', ev, r('XT'), 1500), X('XB', ev, r('B'), 2400), X('XPJ', ev, r('PJ'), 6000),
        { id: 'FD', evId: 'E', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 20000, date: '2026-12-05', pay: 'paid', billIds: [] }];
      ev.labour.expIds = Object.fromEntries([['G', 'XG'], ['XT', 'XTR'], ['B', 'XB'], ['PJ', 'XPJ']].map(([row, id]) => [LO.labExpKey(r(row)), id]));
      return { ev, xs, NA, NB };
    };
    const NOW = new Date('2026-12-06T12:00:00+05:30');
    const view = (ev, xs, now = NOW) => { const c = LO.labourCostCheck(ev, xs, now), s = LO.labourSummary(ev, xs, now), f = LO.labourSummary(ev, xs, now, { fresh: true });
      return { open: c.open.map(i => i.key).sort(), items: Object.fromEntries(c.items.map(i => [i.key, i])), same: JSON.stringify(s) === JSON.stringify(f), blockers: U.reconBlockers(ev, xs, []).map(b => b.en) }; };
    // Decide every open item that can be decided, the way the app does (append to review)
    const settle = (ev, xs, now = NOW, skip = []) => { const c = LO.labourCostCheck(ev, xs, now);
      const pick = i => ['na', 'nocharge', 'included', 'final', 'paiddirect', 'undated'].find(d => (i.allow || []).includes(d) && !(i.link || []).includes(d));
      const recs = c.open.filter(i => pick(i) && !skip.some(k => i.key.startsWith(k))).map(i => LO.decide(i, pick(i), 'Sample reason', now.toISOString()));
      return { ...ev, labourPlan: { ...ev.labourPlan, review: [...ev.labourPlan.review, ...recs] } }; };
    Object.assign(window, { LO, U, GHATI, BOYS, mk, at, apply, needOf, send, X, held, view, settle, NOW });
  });

  /* ═════════ CD-654-01: a line on the sheet is not a recorded expense ═════════ */
  await test('CD-654-01 transport with a count but no rate stays open; with its rate and expense it is recorded', async () => {
    const r = await p.evaluate(() => { const { ev, xs } = held(); return view(ev, xs); });
    assert.ok(r.open.includes('extra:travel:kb'), 'kb: 1 auto, no rate, no expense: open (was resolved)');
    assert.ok(!r.open.includes('extra:travel:ka'), 'ka: tempo at ₹1,500 with its expense: recorded');
    assert.ok(!r.open.some(k => k.startsWith('exp:')), 'every priced line has its expense');
    assert.ok(r.items['extra:travel:kb'].allow.includes('expected'), '"Amount expected later" is offered');
    assert.ok(r.same);
  });
  await test('CD-654-01 a deleted expense reopens its line: worker rate, transport and the package price', async () => {
    const r = await p.evaluate(() => { const { ev, xs } = held(); const out = {};
      for (const id of ['XG', 'XTR', 'XPJ']) { const v = view(ev, xs.filter(x => x.id !== id)); out[id] = { open: v.open, same: v.same, blocked: v.blockers.some(b => /labour/.test(b)) }; }
      out.keys = Object.fromEntries(['G', 'XT', 'PJ'].map(id => [id, LO.labExpKey(ev.labour.rows.find(r => r.id === id))]));
      return out; });
    assert.ok(r.XG.open.includes('exp:' + r.keys.G), 'ka\'s ghati rate ₹700 with its expense deleted: open');
    assert.ok(r.XTR.open.includes('exp:' + r.keys.XT) && r.XTR.open.includes('extra:travel:ka'), 'transport expense deleted: the line and the transport extra are open');
    assert.ok(r.XPJ.open.includes('exp:' + r.keys.PJ), 'package price ₹6,000 with no expense: open');
    assert.ok(r.XPJ.open.includes('extra:fee:kb'), 'the fee "included in the package" is not covered by an unrecorded package');
    for (const k of ['XG', 'XTR', 'XPJ']) { assert.ok(r[k].blocked, k + ': reconciliation blocked'); assert.ok(r[k].same, k + ': remembered = fresh'); }
  });
  await test('CD-654-01 another contractor\'s expense is never evidence; a hand-typed, shared or bill-total expense for the same item is', async () => {
    const r = await p.evaluate(() => { const { ev, xs } = held(); const out = {};
      const noKa = xs.filter(x => x.id !== 'XTR');
      const kbTransport = { id: 'HT', evId: 'E', cat: 'Operations', head: 'Transport – वाहतूक', amt: 400, venId: 'kb', date: '2026-12-05', pay: 'paid', billIds: [] };
      let v = view(ev, [...noKa, kbTransport]); out.other = { ka: v.open.includes('extra:travel:ka'), kb: v.open.includes('extra:travel:kb') };
      const kaTyped = { ...kbTransport, id: 'HK', venId: 'ka', amt: 1500 };                                   // typed by hand, not by the sheet
      v = view(ev, [...noKa, kaTyped]); out.typed = { ka: v.open.includes('extra:travel:ka'), exp: v.open.some(k => k.startsWith('exp:Operations')) };
      const shared = xs.map(x => x.id === 'XTR' ? { ...x, amt: 750, split: { id: 'S1', total: 1500 } } : x);  // a shared bill: this event's part
      v = view(ev, shared); out.shared = v.open.includes('extra:travel:ka') || v.open.some(k => k.startsWith('exp:'));
      const draft = xs.map(x => x.id === 'XTR' ? { ...x, draft: true } : x);                                    // a draft is not recorded
      v = view(ev, draft); out.draft = v.open.includes('extra:travel:ka');
      // One contractor and a bill total: the sheet saves the bill on one line; lines with no rate are in it
      const one = structuredClone(ev); one.labour.rows = [{ id: 'G', role: GHATI, venId: 'ka', rate: 0, counts: {} }, { id: 'XT', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 0, venId: 'ka' }];
      one.labour.billTotal = 5000; one.labourPlan.att = one.labourPlan.att.filter(a => a.row === 'G'); one.labourPlan.pkgs = [];
      one.labour.expIds = { [LO.labExpKey(one.labour.rows[0])]: 'XBILL' };
      const bill = { id: 'XBILL', evId: 'E', cat: 'Labour', head: GHATI, amt: 5000, venId: 'ka', date: '2026-12-05', pay: 'credit', billIds: [] };
      v = view(one, [bill]); out.billed = v.open.includes('extra:travel:ka');
      v = view(one, []); out.billGone = v.open.includes('extra:travel:ka');
      return out; });
    assert.deepEqual(r.other, { ka: true, kb: false }, 'kb\'s transport resolves kb\'s auto, never ka\'s tempo');
    assert.deepEqual(r.typed, { ka: false, exp: false }, 'ka\'s transport typed by hand is ka\'s evidence');
    assert.equal(r.shared, false, 'this event\'s part of a shared bill is evidence');
    assert.equal(r.draft, true, 'a draft expense is not evidence');
    assert.equal(r.billed, false, 'bill total recorded: the unpriced tempo is in it');
    assert.equal(r.billGone, true, 'bill expense deleted: open again');
  });
  await test('CD-654-01 an explained decision resolves a missing expense, and recording it later resolves it by data', async () => {
    const r = await p.evaluate(() => { const { ev, xs } = held(); const noKa = xs.filter(x => x.id !== 'XTR'), key = 'exp:' + LO.labExpKey(ev.labour.rows.find(r => r.id === 'XT'));
      const it = LO.labourCostCheck(ev, noKa, NOW).items.find(i => i.key === key);
      let finalRefused = false; try { LO.decide(it, 'final', '', NOW.toISOString()); } catch { finalRefused = true; }
      const e2 = { ...ev, labourPlan: { ...ev.labourPlan, review: [...ev.labourPlan.review, LO.decide(it, 'expected', 'Tempo bill not given yet', NOW.toISOString())] } };
      const pend = LO.labourCostCheck(e2, noKa, NOW);
      return { allow: it.allow, finalRefused, pending: pend.pending.some(i => i.key === key), blockers: U.reconBlockers(e2, noKa, []).map(b => b.en), back: view(e2, xs).open.includes(key) }; });
    assert.deepEqual(r.allow, ['expected', 'nocharge']); assert.ok(r.finalRefused);
    assert.ok(r.pending, '"Bill expected later" keeps it costs pending'); assert.ok(r.blockers.some(b => /bill expected/.test(b)));
    assert.equal(r.back, false, 'the expense recorded again: resolved by data');
  });

  /* ═════════ CD-654-02: work still to come after the event ═════════ */
  await test('CD-654-02 a dinner with overnight work and loading at 00:30 next day cannot be reconciled before the loading is recorded or called off', async () => {
    await p.clock.setFixedTime(new Date('2026-12-14T00:00:00+05:30'));   // reconciliation reads the app's clock
    const r = await p.evaluate(() => {
      let ev = { id: 'D', name: 'Sample D', date: '2026-12-13', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 300000, guests: 300, photoIds: [], meals: ['dinner'],
        labour: { mode: '', expIds: {}, rows: [{ id: 'B', role: BOYS, venId: 'ka', rate: 600, counts: {} }, { id: 'GN', role: GHATI, venId: 'ka', rate: 700, counts: {} }] } };
      ev = apply(ev, LO.addNeed(ev, { role: BOYS, date: '2026-12-13', shift: 'e', time: '18:00', req: 20 }, mk, at()));
      ev = apply(ev, LO.addNeed(ev, { role: GHATI, date: '2026-12-13', shift: 'n', time: '22:00', ends: 'next', req: 6 }, mk, at()));
      ev = apply(ev, LO.addNeed(ev, { role: GHATI, date: '2026-12-14', shift: 'l', time: '00:30', req: 4 }, mk, at()));
      const ND = needOf(ev, BOYS, '2026-12-13', 'e'), NO = needOf(ev, GHATI, '2026-12-13', 'n'), NL = needOf(ev, GHATI, '2026-12-14', 'l');
      ev = apply(ev, LO.setAttendance(ev, [{ need: ND, row: 'B', n: 20 }, { need: NO, row: 'GN', n: 6 }], mk, at()));
      const xs = [X('XB', ev, ev.labour.rows[0], 12000), X('XN', ev, ev.labour.rows[1], 4200), { id: 'FD', evId: 'D', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 30000, date: '2026-12-13', pay: 'paid', billIds: [] }];
      ev.labour.expIds = { [LO.labExpKey(ev.labour.rows[0])]: 'XB', [LO.labExpKey(ev.labour.rows[1])]: 'XN' };
      const T = s => new Date(s + '+05:30'), out = {};
      out.before = view(ev, xs, T('2026-12-12T20:00:00')).open.filter(k => k.startsWith('need:'));        // not started: no cost items for the plan
      const m = T('2026-12-14T00:00:00'), e1 = settle(ev, xs, m);
      const v1 = view(e1, xs, m); out.midnight = { open: v1.open, later: LO.labourCostCheck(e1, xs, m).items.find(i => i.key === 'need:' + NL)?.later, blocked: U.reconBlockers(e1, xs, []).map(b => b.en), same: v1.same, home: U.pendingWork([e1], xs).map(w => w.kind) };
      // a reconciliation written at midnight anyway (straight to the record) does not count
      const forced = { ...e1, ...U.reconcileFields(e1, xs, []) };
      out.forcedState = U.reconStatus({ ...forced }, xs).state;
      const at0029 = T('2026-12-14T00:29:59'), at0030 = T('2026-12-14T00:30:00');
      out.b0029 = LO.labourCostCheck(e1, xs, at0029).open.map(i => i.key + (i.later ? '(later)' : ''));
      out.b0030 = LO.labourCostCheck(e1, xs, at0030).open.map(i => i.key + (i.later ? '(later)' : ''));
      // recorded at 00:40
      const t40 = T('2026-12-14T00:40:00'); let e2 = apply(e1, LO.setAttendance(e1, [{ need: NL, row: 'GN', n: 4 }], mk, t40.toISOString()));
      const xs2 = xs.map(x => x.id === 'XN' ? { ...x, amt: 7000 } : x);   // the sheet's save: 10 ghati shifts at ₹700
      e2 = settle(e2, xs2, t40); const v2 = view(e2, xs2, t40);
      out.recorded = { open: v2.open, same: v2.same }; window.cd02 = { e1, e2, xs, xs2 };
      // or called off before it started
      const e3 = settle(apply(e1, LO.cancelNeed(e1, NL, 'Hall staff loaded', T('2026-12-14T00:10:00').toISOString())), xs, at0029);
      out.calledOff = view(e3, xs, at0029).open;
      return { out, NL }; });
    const { out, NL } = r;
    await p.clock.setFixedTime(new Date('2026-12-14T00:40:00+05:30'));
    Object.assign(out, await p.evaluate(() => { const { e1, e2, xs, xs2 } = window.cd02;
      return { home40: U.pendingWork([e1], xs).map(w => w.kind), state: U.reconStatus({ ...e2, ...U.reconcileFields(e2, xs2, []) }, xs2).state }; }));
    out.recorded.state = out.state;
    assert.deepEqual(out.before, [], 'before the event starts, nothing is asked');
    assert.deepEqual(out.midnight.open, ['need:' + NL], 'at midnight only the loading is open'); assert.equal(out.midnight.later, true, 'as work still to come');
    assert.deepEqual(out.midnight.blocked, ['Labour work still to come (1 shift)'], 'reconciliation is blocked, in its own words'); assert.ok(out.midnight.same);
    assert.ok(!out.midnight.home.includes('labourcheck'), 'Home does not list it as a cost to check while the work is still to come');
    assert.ok(out.home40.includes('labourcheck'), 'at 00:40 with no attendance for the loading, Home lists it');
    assert.notEqual(out.forcedState, 'reconciled', 'a reconciliation saved at midnight does not count');
    assert.deepEqual(out.b0029, ['need:' + NL + '(later)'], '00:29:59: still to come');
    assert.deepEqual(out.b0030, ['need:' + NL], '00:30: attendance not recorded');
    assert.deepEqual(out.recorded.open, [], 'loading recorded: nothing open'); assert.equal(out.recorded.state, 'reconciled'); assert.ok(out.recorded.same);
    assert.deepEqual(out.calledOff, [], 'loading called off: nothing open');
  });

  /* ═════════ CD-654-03: changed dated attendance is never verified by "Final" ═════════ */
  await test('CD-654-03 a dated line changed in an older version: Final is refused; accepting the total keeps the days unverified; placing by day again verifies them', async () => {
    const r = await p.evaluate(() => { const { ev: e0, xs, NA } = held();
      let ev = apply(e0, LO.applyDatedAttendance(e0, ['G']));                                  // ka's ghati placed by day
      const datedOk = LO.isDated(ev, 'G');
      ev = structuredClone(ev); ev.labour.rows.find(r => r.id === 'G').counts = { m: 6 };         // an older version changed its counts
      const it = LO.labourCostCheck(ev, xs, NOW).items.find(i => i.key === 'drift:G');
      const tryD = (d, reason = 'x') => { try { LO.decide(it, d, reason, NOW.toISOString()); return 'ok'; } catch (e) { return e.message; } };
      const res = { datedOk, open: !it.resolved, allow: it.allow, final: tryD('final'), noReason: tryD('undated', '') };
      const acc = { ...ev, labourPlan: { ...ev.labourPlan, review: [...ev.labourPlan.review, LO.decide(it, 'undated', 'Contractor bill checked', NOW.toISOString())] } };
      res.accepted = { resolved: LO.labourCostCheck(acc, xs, NOW).items.find(i => i.key === 'drift:G').resolved, dated: LO.isDated(acc, 'G'), unverified: LO.unverifiedRows(acc).has('G') };
      let bad = ''; try { LO.checkLabourPlan({ ...acc.labourPlan, review: [...acc.labourPlan.review, { key: 'drift:G', d: 'undated', reason: '', fp: 'x', at: NOW.toISOString() }] }); } catch (e) { bad = e.message; }
      res.storedNoReason = bad;
      // placed by day again (Split by day / attendance by day): the days are verified and nothing is left to accept
      const again = apply(acc, LO.setAttendance(acc, [{ need: NA, row: 'G', n: 6 }], mk, at(), { split: 'G' }));   // Split by day: the entries add up to the line again
      const re = apply(again, LO.applyDatedAttendance(again, ['G']));
      res.again = { dated: LO.isDated(re, 'G'), drift: LO.labourCostCheck(re, xs, NOW).items.some(i => i.key === 'drift:G') };
      return res; });
    assert.ok(r.datedOk); assert.ok(r.open); assert.deepEqual(r.allow, ['undated']);
    assert.match(r.final, /does not apply/, 'Final does not apply'); assert.match(r.noReason, /reason/i, 'accepting the total needs a reason');
    assert.deepEqual(r.accepted, { resolved: true, dated: false, unverified: true }, 'accepted total: the cost item is resolved, the days stay unverified');
    assert.match(r.storedNoReason, /Invalid labour cost decision/, 'a stored acceptance without a reason is refused');
    assert.deepEqual(r.again, { dated: true, drift: false }, 'placed by day again: verified');
  });

  /* ═════════ CD-654-04: a cancellation charge names the expense it is in ═════════ */
  await test('CD-654-04 full cancellation: recorded or included only by naming that contractor\'s expense; a change or deletion of it reopens', async () => {
    const r = await p.evaluate(() => { let { ev, xs, NA } = held();
      const s = send(ev, 'ka', [{ kind: 'shift', src: 'G', role: GHATI, date: '2026-12-05', shift: 'm', time: '', qty: 5 }]); ev = apply(s.ev, LO.cancelOrder(s.ev, s.id, 'Event changed', at()));
      const key = 'cxl:' + s.id, item = (e, x) => LO.labourCostCheck(e, x, NOW).items.find(i => i.key === key);
      const tryD = (d, exp = []) => { try { LO.decide(item(ev, xs), d, 'r', NOW.toISOString(), { exp }); return 'ok'; } catch (e) { return e.message; } };
      const out = { allow: item(ev, xs).allow, linkable: item(ev, xs).linkable.sort(), final: tryD('final'), noLink: tryD('included'), otherVen: tryD('included', ['XB']) };
      const kaOnly = xs.filter(x => x.venId !== 'ka'); out.allowNoKa = item(ev, kaOnly).allow;
      const dec = (d, exp) => ({ ...ev, labourPlan: { ...ev.labourPlan, review: [...ev.labourPlan.review, LO.decide(item(ev, xs), d, 'r', NOW.toISOString(), { exp })] } });
      const inc = dec('included', ['XG']); const st = x => { const i = item(inc, x); return i.resolved ? 'resolved' : i.stale ? 'stale' : 'open'; };
      out.included = [st(xs), st(xs.map(x => x.id === 'XG' ? { ...x, amt: 3600 } : x)), st(xs.map(x => x.id === 'XG' ? { ...x, venId: 'kb' } : x)), st(xs.filter(x => x.id !== 'XG')), st(xs)];
      const charge = { id: 'XC', evId: 'E', cat: 'Labour', head: 'Other Labour Work – इतर काम', amt: 500, venId: 'ka', date: '2026-12-05', pay: 'credit', billIds: [] }, xc = [...xs, charge];
      const rec = { ...ev, labourPlan: { ...ev.labourPlan, review: [...ev.labourPlan.review, LO.decide(item(ev, xc), 'recorded', 'r', NOW.toISOString(), { exp: ['XC'] })] } };
      out.recorded = [item(rec, xc).resolved, item(rec, xs).resolved];
      const exp = dec('expected'); out.expected = { pending: item(exp, xs).pending, blockers: U.reconBlockers(exp, xs, []).map(b => b.en) };
      out.same = view(inc, xs).same && view(inc, xs.filter(x => x.id !== 'XG')).same;
      return out; });
    assert.deepEqual(r.allow, ['nocharge', 'expected', 'recorded', 'included']); assert.deepEqual(r.linkable, ['XG', 'XTR'], 'only ka\'s own expenses can be named');
    assert.match(r.final, /does not apply/, 'some other cost of ka is not proof of the charge');
    assert.match(r.noLink, /Choose the expenses/); assert.match(r.otherVen, /Choose the expenses/, 'kb\'s expense cannot be named');
    assert.deepEqual(r.allowNoKa, ['nocharge', 'expected'], 'no expense of ka on the event: only No charge or Bill expected');
    assert.deepEqual(r.included, ['resolved', 'stale', 'stale', 'stale', 'resolved'], 'amount changed, moved to another contractor or deleted: reopened; put back: resolved');
    assert.deepEqual(r.recorded, [true, false], 'a separately recorded charge, then its expense deleted: reopened');
    assert.ok(r.expected.pending && r.expected.blockers.some(b => /bill expected/.test(b)), 'Bill expected later keeps it costs pending');
    assert.ok(r.same, 'remembered = fresh');
  });
  await test('CD-654-04 a shift cancelled, or a line removed from the order, after the contractor was told asks about a charge; removed before telling asks nothing', async () => {
    const r = await p.evaluate(() => { let { ev, xs, NA, NB } = held();
      const lines = [{ kind: 'shift', src: 'G', role: GHATI, date: '2026-12-05', shift: 'm', time: '', qty: 5 }, { kind: 'shift', src: 'B', role: BOYS, date: '2026-12-05', shift: 'm', time: '', qty: 4 }];
      const s = send(ev, 'kb', lines); const o = LO.ordersOf(s.ev).find(x => x.id === s.id), [l1, l2] = o.draft.lines;
      const keys = e => LO.labourCostCheck(e, xs, NOW).items.filter(i => i.kind === 'cxl').map(i => i.key + ':' + i.en.split(' ')[0]).sort();
      const out = {};
      const shiftOff = apply(s.ev, LO.cancelNeed(s.ev, NB, 'Rain', at())); out.shift = keys(shiftOff);
      const removed = apply(s.ev, LO.saveOrderDraft(s.ev, { venId: 'kb', lang: 'en', note: '', rates: false, ingr: false, lines: [lines[0]] }, mk, at()));
      out.gone = LO.ordersOf(removed).find(x => x.id === s.id).draft.lines.filter(l => l.gone).map(l => l.id); out.removed = keys(removed);
      // never told: a draft only, then a line left out
      const d = LO.saveOrderDraft(ev, { venId: 'kc', lang: 'en', note: '', rates: false, ingr: false, lines }, mk, at()); let e4 = apply(ev, d);
      e4 = apply(e4, LO.saveOrderDraft(e4, { venId: 'kc', lang: 'en', note: '', rates: false, ingr: false, lines: [lines[0]] }, mk, at())); out.untold = keys(e4);
      return { out, o: s.id, l1: l1.id, l2: l2.id }; });
    assert.deepEqual(r.out.shift, [`cxl:${r.o}:${r.l2}:Shift`], 'the boys shift called off after kb was told');
    assert.deepEqual(r.out.gone, [r.l2]); assert.deepEqual(r.out.removed, [`cxl:${r.o}:${r.l2}:Removed`], 'the boys line removed after kb was told');
    assert.deepEqual(r.out.untold, [], 'removed before anything was sent: no charge question');
  });

  /* ═════════ Stage 5 R1 (CTO sign-off): evidence belongs to this line; cook transport; contractors at different times ═════════ */
  await test('R1 a sheet-linked expense is evidence only while it is still this event\'s, this item\'s and this contractor\'s', async () => {
    const r = await p.evaluate(() => { const { ev, xs } = held(); const k = 'exp:' + LO.labExpKey(ev.labour.rows.find(r => r.id === 'XT')), o = {};
      const edit = f => view(ev, xs.map(x => x.id === 'XTR' ? f(x) : x)).open.includes(k);
      o.ok = edit(x => x); o.otherVen = edit(x => ({ ...x, venId: 'kb' })); o.otherHead = edit(x => ({ ...x, cat: 'Raw Material', head: 'Grocery – किराणा' }));
      o.otherEvent = edit(x => ({ ...x, evId: 'Z' })); o.same = view(ev, xs.map(x => x.id === 'XTR' ? { ...x, venId: 'kb' } : x)).same;
      return o; });
    assert.deepEqual({ ...r, same: undefined }, { ok: false, otherVen: true, otherHead: true, otherEvent: true, same: undefined }, 'moved to another contractor, item or event: no longer evidence');
    assert.ok(r.same);
  });
  await test('R1 a cook by order with separately charged transport needs both its labour and its transport expense', async () => {
    const r = await p.evaluate(() => { let { ev, xs } = held(); ev = structuredClone(ev);
      const cook = { id: 'CK', role: 'Cook – आचारी', job: true, people: 2, rate: 4000, fare: 600, venId: 'kc', date: '2026-12-05', confirmed: true };
      ev.labour.rows.push(cook); const ck = LO.labExpKey(cook), tk = LO.labExpKey({ kind: 'x', extra: 'travel', venId: 'kc' });
      ev.labour.expIds[ck] = 'XCK'; ev.labour.expIds[tk] = 'XCT';
      const lab = { id: 'XCK', evId: 'E', cat: 'Labour', head: 'Cook – आचारी', amt: 4000, venId: 'kc', date: '2026-12-05', pay: 'credit', billIds: [] };
      const fare = { id: 'XCT', evId: 'E', cat: 'Operations', head: 'Transport – वाहतूक', amt: 600, venId: 'kc', date: '2026-12-05', pay: 'credit', billIds: [] };
      const o = v => ({ lab: v.open.includes('exp:' + ck), fare: v.open.includes('exp:' + tk), travel: v.open.includes('extra:travel:kc'), same: v.same });
      const included = structuredClone(ev); included.labour.rows.find(r => r.id === 'CK').fareIn = true;
      return { both: o(view(ev, [...xs, lab, fare])), noFare: o(view(ev, [...xs, lab])), noLab: o(view(ev, [...xs, fare])), fareIn: o(view(included, [...xs, lab])) }; });
    assert.deepEqual(r.both, { lab: false, fare: false, travel: false, same: true }, 'both recorded: the cook\'s transport also answers kc\'s transport');
    assert.deepEqual(r.noFare, { lab: false, fare: true, travel: true, same: true }, 'transport expense missing: open');
    assert.deepEqual(r.noLab, { lab: true, fare: false, travel: false, same: true }, 'labour expense missing: open');
    assert.equal(r.fareIn.fare, false, 'transport included in the charge: no separate expense needed');
  });
  await test('R1 two contractors on one shift at different times: one reporting never lets the other escape', async () => {
    await p.clock.setFixedTime(new Date('2026-12-13T15:00:00+05:30'));
    const r = await p.evaluate(() => {
      let ev = { id: 'M', name: 'Sample M', date: '2026-12-13', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 200000, guests: 300, photoIds: [], meals: ['dinner'],
        labour: { mode: '', expIds: {}, rows: [{ id: 'BA', role: BOYS, venId: 'ka', rate: 600, counts: {} }, { id: 'BB', role: BOYS, venId: 'kb', rate: 600, counts: {} }] } };
      ev = apply(ev, LO.addNeed(ev, { role: BOYS, date: '2026-12-13', shift: 'e', time: '18:00', req: 20 }, mk, at())); const N = needOf(ev, BOYS, '2026-12-13', 'e');
      ev = send(ev, 'ka', [{ kind: 'shift', src: 'BA', role: BOYS, date: '2026-12-13', shift: 'e', time: '14:00', qty: 10 }]).ev;   // ka at 14:00
      ev = send(ev, 'kb', [{ kind: 'shift', src: 'BB', role: BOYS, date: '2026-12-13', shift: 'e', time: '19:00', qty: 10 }]).ev;   // kb at 19:00
      ev = apply(ev, LO.setAttendance(ev, [{ need: N, row: 'BA', n: 10 }], mk, at()));
      const xs = [X('XA', ev, ev.labour.rows[0], 6000), X('XB2', ev, ev.labour.rows[1], 6000)]; ev.labour.expIds = { [LO.labExpKey(ev.labour.rows[0])]: 'XA', [LO.labExpKey(ev.labour.rows[1])]: 'XB2' };
      const T = s => new Date(s + '+05:30'), keys = (e, t) => LO.labourCostCheck(e, xs, t).open.filter(i => i.kind === 'ord' || i.kind === 'need').map(i => i.key + (i.later ? '(later)' : ''));
      const k15 = keys(ev, T('2026-12-13T15:00:00')), k19 = keys(ev, T('2026-12-13T19:00:00'));
      const e2 = apply(ev, LO.setAttendance(ev, [{ need: N, row: 'BA', n: 10 }, { need: N, row: 'BB', n: 9 }], mk, at()));
      const done = keys(e2, T('2026-12-13T19:30:00'));
      const blocked = U.reconBlockers(ev, xs, []).map(b => b.en), same = view(ev, xs, T('2026-12-13T15:00:00')).same;
      return { N, k15, k19, done, blocked, same }; });
    assert.deepEqual(r.k15, [`ord:${r.N}:kb(later)`], '15:00: ka recorded; kb (19:00) is still to come, not forgotten');
    assert.deepEqual(r.k19, [`ord:${r.N}:kb`], '19:00: kb\'s attendance not recorded');
    assert.deepEqual(r.done, [], 'both recorded: nothing open');
    assert.ok(r.blocked.some(b => /still to come/.test(b)), 'reconciliation blocked at 15:00'); assert.ok(r.same);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? `labour CD-654: ${failed} FAILED` : 'labour CD-654: recorded evidence, work still to come, unverified days, cancellation charges PASS');
  process.exit(failed ? 1 : 0);
})();
