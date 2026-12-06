// v6.5.0 Stage 1 (design rev 5, docs/LABOUR_ORDERS_DESIGN.md): the labour plan and order storage and its pure functions
// (public/labour-orders.js), table-driven with an injected clock, plus the database's refusals on save and import.
// Nothing here makes money: the expenses are still made only by the labour sheet's existing save (tests/labour-money.cjs).
// Fresh browser profile, synthetic data, local server only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ serviceWorkers: 'block' })).newPage(); p.setDefaultTimeout(15000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  await p.goto(BASE_URL); await p.waitForSelector('#kpi .card');
  const results = await p.evaluate(async () => {
    const L = await import('./labour-orders.js'), db = await import('./db.js');
    const out = [], clone = o => structuredClone(o);
    const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
    const ok = (v, m) => { if (!v) throw new Error(m || 'expected true'); };
    const throws = (fn, re) => { try { fn(); } catch (e) { if (re && !re.test(e.message)) throw new Error('wrong error: ' + e.message); return; } throw new Error('did not refuse'); };
    const test = async (name, fn) => { try { await fn(); out.push([name, true]); } catch (e) { out.push([name, false, e.message]); } };
    const T = '2026-12-01T10:00:00.000Z';
    const GHATI = 'Ghati – घाटी', BOYS = 'Boys – बॉईज', CHINESE = 'Chinese Cook – चायनीज आचारी';
    const base = () => ({ id: 'E', name: 'Sample Unit Event', date: '2026-12-13', venue: 'Sample Hall', guests: 300, type: 'Wedding – लग्न', billing: 300000, photoIds: [],
      labour: { mode: '', expIds: {}, rows: [
        { id: 'GE', role: GHATI, venId: 'ka', rate: 700, counts: {} }, { id: 'GN', role: GHATI, venId: 'ka', rate: 800, counts: {} },
        { id: 'B1', role: BOYS, venId: 'ka', rate: 600, counts: {} }, { id: 'B2', role: BOYS, venId: 'kb', rate: 600, counts: {} },
        { id: 'CH', role: CHINESE, job: true, people: 3, rate: 4500, fare: 600, venId: 'kc', meal: 'dinner', date: '2026-12-13', time: '18:00', dishes: ['Hakka Noodles', 'Veg Manchurian'] }] },
      labourPlan: { needs: [
        { id: 'N1', role: GHATI, date: '2026-12-12', shift: 'e', time: '16:00', ends: 'same', req: 6, at: T },
        { id: 'N2', role: GHATI, date: '2026-12-12', shift: 'n', time: '22:00', ends: 'next', req: 8, at: T },
        { id: 'N3', role: BOYS, date: '2026-12-13', shift: 'e', time: '15:00', ends: 'same', req: 20, at: T },
        { id: 'N4', role: GHATI, date: '2026-12-13', shift: 'm', time: '', ends: 'same', req: null, at: T }], att: [], pkgs: [], review: [] },
      labourOrders: [] });
    // Order helpers: what the app's order sheet will do in Stage 2, written directly here
    const mkOrder = (id, venId, lines) => ({ id, venId, lang: 'en', draft: { note: '', rates: false, ingr: false, lines }, messages: [], log: [{ n: 1, at: T, k: 'created' }], cancel: null, seq: 1, at: T });
    const log = (o, e) => { o.seq += 1; o.log.push({ n: o.seq, at: T, ...e }); };
    const expose = (ev, o, kind = 'order', status = 'sent') => { const v = (o.messages.slice(-1)[0]?.v || 0) + 1;
      o.messages.push({ v, kind, lang: o.lang, text: `Namaste! ${kind} v${v}`, terms: L.currentTerms(ev, o), status, at: T }); log(o, { k: 'exposed', v }); if (status === 'sent') log(o, { k: 'sent', v }); return v; };
    const confirm = (o, line, to, v) => log(o, { k: 'confirmed', line, v, to });
    const need = (ev, id) => ev.labourPlan.needs.find(n => n.id === id);
    const R = (ev, id) => L.needReadiness(ev, need(ev, id));

    /* ── validation ── */
    await test('a complete sample plan and order list are valid', () => {
      const ev = base(); ev.labourPlan.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 6 }, { id: 'A2', need: 'N2', row: 'GN', n: 0 }];
      ev.labourPlan.pkgs = [{ id: 'P1', row: 'CH', venId: 'kc', covers: [{ need: 'N3', row: 'B2' }], incl: ['travel'] }];
      ev.labourPlan.review = [{ key: 'meals', d: 'na', reason: 'Food from our kitchen', fp: 'x', at: T }];
      const o = mkOrder('O1', 'ka', [{ id: 'L1', kind: 'shift', need: 'N3', qty: 20 }, { id: 'L2', kind: 'cook', row: 'CH', qty: null }]);
      ev.labourOrders = [o]; const v = expose(ev, o); confirm(o, 'L1', 16, v); confirm(o, 'L2', 3, v);
      L.checkLabourPlan(ev.labourPlan); L.checkLabourOrders(ev.labourOrders);
    });
    const badPlan = [
      ['need people 0', p => { p.needs[0].req = 0; }], ['need people 2.5', p => { p.needs[0].req = 2.5; }], ['need people 10001', p => { p.needs[0].req = 10001; }],
      ['unknown shift', p => { p.needs[0].shift = 'x'; }], ['impossible date', p => { p.needs[0].date = '2026-02-30'; }], ['bad time', p => { p.needs[0].time = '25:00'; }],
      ['bad ends', p => { p.needs[0].ends = 'later'; }], ['repeated need id', p => { p.needs[1].id = 'N1'; }],
      ['same worker type, day and shift twice', p => { p.needs.push({ ...p.needs[0], id: 'N9' }); }],
      ['attendance 0.25', p => { p.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 0.25 }]; }], ['attendance negative', p => { p.att = [{ id: 'A1', need: 'N1', row: 'GE', n: -1 }]; }],
      ['attendance above 10,000', p => { p.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 10000.5 }]; }],
      ['attendance twice for one line and shift', p => { p.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 1 }, { id: 'A2', need: 'N1', row: 'GE', n: 2 }]; }],
      ['package includes an unknown extra', p => { p.pkgs = [{ id: 'P1', row: 'CH', venId: 'kc', covers: [], incl: ['food'] }]; }],
      ['package cover not a need + line pair', p => { p.pkgs = [{ id: 'P1', row: 'CH', venId: 'kc', covers: ['N3'] }]; }],
      ['not applicable without a reason', p => { p.review = [{ key: 'meals', d: 'na', reason: ' ', fp: 'x', at: T }]; }],
      ['bill expected later without a reason', p => { p.review = [{ key: 'bill:ka', d: 'expected', fp: 'x', at: T }]; }],
      ['unknown decision', p => { p.review = [{ key: 'meals', d: 'maybe', reason: 'x', fp: 'x', at: T }]; }],
      ['dated counts on an unknown shift', p => { p.dated = { GE: { counts: { z: 1 }, venId: 'ka', role: GHATI, rate: 700, job: false } }; }]];
    for (const [name, change] of badPlan) await test('plan refused: ' + name, () => { const ev = base(); change(ev.labourPlan); throws(() => L.checkLabourPlan(ev.labourPlan), /Nothing was saved/); });
    await test('plan accepted: explicit 0 attendance, half shifts, a not-yet-decided need, and a cancelled need beside its replacement', () => {
      const ev = base(); ev.labourPlan.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 0 }, { id: 'A2', need: 'N2', row: 'GN', n: 7.5 }];
      ev.labourPlan.needs.push({ ...ev.labourPlan.needs[0], id: 'N9', cancel: { at: T, reason: 'moved' } }); L.checkLabourPlan(ev.labourPlan);
    });
    const orderWith = change => { const ev = base(); const o = mkOrder('O1', 'ka', [{ id: 'L1', kind: 'shift', need: 'N3', qty: 20 }, { id: 'L2', kind: 'cook', row: 'CH', qty: null }]);
      ev.labourOrders = [o]; expose(ev, o); change(o, ev); return ev.labourOrders; };
    const badOrders = [
      ['shift line with 0 people', o => { o.draft.lines[0].qty = 0; }], ['shift line with 2.5 people', o => { o.draft.lines[0].qty = 2.5; }],
      ['shift line without a need', o => { delete o.draft.lines[0].need; }], ['cook team size 0', o => { o.draft.lines[1].qty = 0; }],
      ['unknown line kind', o => { o.draft.lines[0].kind = 'other'; }], ['no lines', o => { o.draft.lines = []; }], ['repeated line id', o => { o.draft.lines[1].id = 'L1'; }],
      ['language other than English, Marathi or Hindi', o => { o.lang = 'gu'; }], ['no contractor', o => { o.venId = ''; }],
      ['message versions not rising', o => { o.messages.push({ ...o.messages[0] }); }], ['empty message text', o => { o.messages[0].text = ''; }],
      ['message terms name a line the order does not have', o => { o.messages[0].terms.lines.push({ id: 'LX' }); }],
      ['confirming a message never shown', (o, ev) => { o.messages.push({ v: 2, kind: 'revision', lang: 'en', text: 'x', terms: L.currentTerms(ev, o), status: 'prepared', at: T }); confirm(o, 'L1', 20, 2); }],
      ['confirming a message that does not exist', o => { confirm(o, 'L1', 20, 9); }], ['confirmed number 2.5', o => { confirm(o, 'L1', 2.5, 1); }],
      ['cook accepted with team size 0', o => { confirm(o, 'L2', 0, 1); }], ['log numbers not rising', o => { o.log.push({ ...o.log[0] }); }],
      ['seq not the last log number', o => { o.seq += 5; }], ['unknown log kind', o => { log(o, { k: 'deleted' }); }],
      ['acknowledged before the cancellation was sent', o => { o.cancel = { at: T, comm: 'prepared', ack: T }; }], ['unknown cancellation step', o => { o.cancel = { at: T, comm: 'maybe' }; }],
      ['history longer than 2,000 entries', o => { for (let i = 0; i < 2000; i++) log(o, { k: 'qty' }); }]];
    for (const [name, change] of badOrders) await test('orders refused: ' + name, () => { const list = orderWith(change); throws(() => L.checkLabourOrders(list), /Nothing was saved/); });
    await test('orders refused: two orders with the same id', () => { const list = orderWith(() => {}); list.push(clone(list[0])); throws(() => L.checkLabourOrders(list)); });

    /* ── history can only be added to (checked against the stored record on every save) ── */
    const hist = () => { const ev = base(); const o = mkOrder('O1', 'ka', [{ id: 'L1', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [o]; const v = expose(ev, o); confirm(o, 'L1', 16, v);
      ev.labourPlan.review = [{ key: 'meals', d: 'na', reason: 'kitchen', fp: 'x', at: T }]; return ev; };
    const histCases = [
      ['changing the text of a message already shown', ev => { ev.labourOrders[0].messages[0].text = 'Namaste! changed'; }],
      ['changing the terms of a message already shown', ev => { ev.labourOrders[0].messages[0].terms.lines[0].qty = 25; }],
      ['moving a sent message back to opened', ev => { ev.labourOrders[0].messages[0].status = 'opened'; }],
      ['rewriting a log entry', ev => { ev.labourOrders[0].log[3].to = 20; }], ['dropping log entries', ev => { ev.labourOrders[0].log.pop(); ev.labourOrders[0].seq -= 1; }],
      ['removing an order the contractor was told about', ev => { ev.labourOrders = []; }], ['changing the order\'s contractor', ev => { ev.labourOrders[0].venId = 'kb'; }],
      ['removing a cost decision', ev => { ev.labourPlan.review = []; }], ['editing a cost decision', ev => { ev.labourPlan.review[0].d = 'final'; }]];
    for (const [name, change] of histCases) await test('history refused: ' + name, () => { const before = hist(), after = clone(before); change(after); ok(L.labourHistoryProblem(before, after), 'should be refused'); });
    await test('history accepted: new log entries, a newer message, a new decision; a draft never shown may be removed', () => {
      const before = hist(), after = clone(before); const o = after.labourOrders[0]; o.draft.lines[0].qty = 16; log(o, { k: 'qty', line: 'L1', from: 20, to: 16 }); expose(after, o, 'reduction');
      after.labourPlan.review.push({ key: 'meals', d: 'final', fp: 'y', at: T }); eq(L.labourHistoryProblem(before, after), '');
      const b2 = base(); b2.labourOrders = [mkOrder('O2', 'kb', [{ id: 'L1', kind: 'shift', need: 'N3', qty: 4 }])]; const a2 = clone(b2); a2.labourOrders = []; eq(L.labourHistoryProblem(b2, a2), '');
    });
    await test('cancellation moves forward only: a sent cancellation cannot go back or be withdrawn', () => {
      const before = hist(); before.labourOrders[0].cancel = { at: T, comm: 'sent' };
      const back = clone(before); back.labourOrders[0].cancel.comm = 'prepared'; ok(L.labourHistoryProblem(before, back));
      const gone = clone(before); gone.labourOrders[0].cancel = null; ok(L.labourHistoryProblem(before, gone));
      const prep = hist(); prep.labourOrders[0].cancel = { at: T, comm: 'prepared' }; const withdrawn = clone(prep); withdrawn.labourOrders[0].cancel = null; eq(L.labourHistoryProblem(prep, withdrawn), '');
    });

    /* ── dated attendance (S-A, S-B) ── */
    const dated = () => { const ev = base(); ev.labourPlan.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 6 }, { id: 'A2', need: 'N4', row: 'GE', n: 8 }, { id: 'A3', need: 'N2', row: 'GN', n: 8 }, { id: 'A4', need: 'N2', row: 'B1', n: 0 }];
      const w = L.applyDatedAttendance(ev, ['GE', 'GN']); ev.labour.rows = w.rows; ev.labourPlan = w.labourPlan; return ev; };
    await test('a dated line\'s counts are the sums of its entries per shift, written in the same save', () => {
      const ev = dated(); eq(ev.labour.rows.find(r => r.id === 'GE').counts, { e: 6, m: 8 }); eq(ev.labour.rows.find(r => r.id === 'GN').counts, { n: 8 });
      eq(ev.labourPlan.dated.GE, { counts: { e: 6, m: 8 }, venId: 'ka', role: GHATI, rate: 700, job: false }); ok(L.isDated(ev, 'GE')); ok(!L.isDated(ev, 'B1'));
    });
    await test('S-A: cancelling a need never removes the attendance already worked from the totals', () => {
      const ev = dated(); need(ev, 'N1').cancel = { at: T, reason: 'called off' }; const w = L.applyDatedAttendance(ev);
      eq(w.rows.find(r => r.id === 'GE').counts, { e: 6, m: 8 }); eq(L.datedTotals(ev, 'GE').counts, { e: 6, m: 8 });
    });
    await test('an explicit 0 is recorded but adds nothing to the shift totals', () => { const ev = dated(); eq(L.datedTotals(ev, 'B1').counts, {}); ok(ev.labourPlan.att.some(a => a.row === 'B1' && a.n === 0)); });
    for (const [field, change] of [['counts', r => { r.counts.e = 7; }], ['venId', r => { r.venId = 'kb'; }], ['role', r => { r.role = BOYS; }], ['rate', r => { r.rate = 750; }], ['job', r => { r.job = true; }]])
      await test(`rollback detection: a dated line's ${field} changed in 6.4.0 is caught and the line is treated as undated`, () => {
        const ev = dated(); change(ev.labour.rows.find(r => r.id === 'GE')); const d = L.datedDrift(ev); eq(d.map(x => x.row), ['GE']); ok(d[0].fields.includes(field)); ok(!L.isDated(ev, 'GE'));
        const before = clone(ev.labour.rows.find(r => r.id === 'GE')); eq(L.applyDatedAttendance(ev).rows.find(r => r.id === 'GE'), before, 'nothing is overwritten');
      });
    await test('rollback detection: a dated line deleted in 6.4.0 is shown as removed', () => { const ev = dated(); ev.labour.rows = ev.labour.rows.filter(r => r.id !== 'GN'); eq(L.datedDrift(ev), [{ row: 'GN', gone: true, fields: [] }]); });
    await test('split by day must add up exactly to the existing counts', () => {
      const ev = base(); ev.labour.rows.find(r => r.id === 'GE').counts = { e: 6, m: 8 }; ev.labourPlan.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 6 }]; ok(!L.splitAddsUp(ev, 'GE'));
      ev.labourPlan.att.push({ id: 'A2', need: 'N4', row: 'GE', n: 8 }); ok(L.splitAddsUp(ev, 'GE'));
    });
    await test('an entry on a need that no longer exists is refused when writing the totals', () => { const ev = base(); ev.labourPlan.att = [{ id: 'A1', need: 'NX', row: 'GE', n: 6 }]; throws(() => L.applyDatedAttendance(ev, ['GE']), /no longer exists/); });

    /* ── readiness (example 1 of the design), change matrix and order states ── */
    await test('a need with no order shows the whole requirement as short; two days are never added together', () => {
      const ev = base(); const r3 = R(ev, 'N3'), r1 = R(ev, 'N1'); eq([r3.ordered, r3.confirmed, r3.short], [0, 0, 20]); eq(r1.short, 6); eq(R(ev, 'N4').short, null, 'not decided is never 0');
    });
    await test('example 1: shortfall moved to B, then A offers all 20: over-committed by 4, nothing fixed silently', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a];
      const v1 = expose(ev, a); confirm(a, 'LA', 16, v1); eq([R(ev, 'N3').confirmed, R(ev, 'N3').short], [16, 4]);
      a.draft.lines[0].qty = 16; log(a, { k: 'qty', line: 'LA', from: 20, to: 16 }); log(a, { k: 'transfer-out', line: 'LA', note: 'TR1' });
      const b = mkOrder('OB', 'kb', [{ id: 'LB', kind: 'shift', need: 'N3', qty: 4 }]); log(b, { k: 'transfer-in', line: 'LB', note: 'TR1' }); ev.labourOrders.push(b);
      eq(R(ev, 'N3').confirmed, 16, 'A\'s 16 stays valid after the reduction'); eq(R(ev, 'N3').stillExpected.map(s => [s.venId, s.told, s.now]), [['ka', 20, 16]]);
      eq(L.orderState(ev, a).state, 'untold'); const vb = expose(ev, b); confirm(b, 'LB', 4, vb); eq([R(ev, 'N3').confirmed, R(ev, 'N3').short, R(ev, 'N3').overCommitted], [20, 0, 0]);
      confirm(a, 'LA', 20, v1); const r = R(ev, 'N3'); eq([r.confirmed, r.offeredAbove, r.overCommitted], [20, 4, 4]);
      expose(ev, a, 'reduction'); confirm(a, 'LA', 16, a.messages.slice(-1)[0].v); eq([R(ev, 'N3').overCommitted, R(ev, 'N3').stillExpected.length], [0, 0]);
    });
    await test('people increased: the earlier confirmation counts only up to its number until confirmed again', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 15 }]); ev.labourOrders = [a]; confirm(a, 'LA', 15, expose(ev, a));
      a.draft.lines[0].qty = 20; eq([R(ev, 'N3').confirmed, R(ev, 'N3').short], [15, 5]); eq(L.orderState(ev, a).state, 'untold');
    });
    const shiftChanges = [['shift', ev => { need(ev, 'N3').shift = 'n'; }], ['reporting time', ev => { need(ev, 'N3').time = '16:00'; }], ['working date', ev => { need(ev, 'N3').date = '2026-12-14'; }],
      ['ends after midnight', ev => { need(ev, 'N3').ends = 'next'; }], ['worker type renamed', ev => { need(ev, 'N3').role = 'Boys'; }], ['venue', ev => { ev.venue = 'Sample Lawn'; }]];
    for (const [name, change] of shiftChanges) await test(`change matrix: ${name} invalidates the confirmation and must be told`, () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a));
      eq(L.orderState(ev, a).state, 'confirmed'); change(ev); eq(L.lineConfirmation(ev, a, a.draft.lines[0]).state, 'changed'); eq(R(ev, 'N3').confirmed, 0); eq(L.orderState(ev, a).state, 'untold');
    });
    await test('change matrix: instructions changed keep the confirmation but show "not yet told"; rates and language change nothing', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a));
      a.draft.rates = true; a.lang = 'mr'; eq(L.orderState(ev, a).state, 'confirmed');
      a.draft.note = 'Use the side gate'; eq(L.lineConfirmation(ev, a, a.draft.lines[0]).state, 'valid'); eq(L.orderState(ev, a).untold.map(u => u.changes), [['note']]);
    });
    await test('change matrix: a cancelled need stops the line counting and must be told; Required changed leaves orders untouched', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a));
      need(ev, 'N3').req = 25; eq([L.orderState(ev, a).state, R(ev, 'N3').short], ['confirmed', 5]);
      need(ev, 'N3').cancel = { at: T }; eq([R(ev, 'N3').ordered, R(ev, 'N3').confirmed], [0, 0]); eq(L.orderState(ev, a).state, 'untold'); eq(R(ev, 'N3').stillExpected.map(s => s.told), [20]);
    });
    await test('order states: draft → opened → sent → partly confirmed → confirmed; a declined line is not confirmed', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'L1', kind: 'shift', need: 'N3', qty: 10 }, { id: 'L2', kind: 'shift', need: 'N1', qty: 6 }]); ev.labourOrders = [a];
      eq(L.orderState(ev, a).state, 'draft'); const v = expose(ev, a, 'order', 'opened'); eq(L.orderState(ev, a).state, 'opened');
      a.messages[0].status = 'sent'; log(a, { k: 'sent', v }); eq(L.orderState(ev, a).state, 'sent');
      confirm(a, 'L1', 10, v); eq(L.orderState(ev, a).state, 'partly'); log(a, { k: 'declined', line: 'L2', v }); eq(L.orderState(ev, a).state, 'partly');
      confirm(a, 'L2', 6, v); eq(L.orderState(ev, a).state, 'confirmed'); a.cancel = { at: T, comm: 'none' }; eq(L.orderState(ev, a).state, 'cancelled');
    });
    await test('cancellation: "still expects" until the cancellation is sent; nothing outstanding after', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 16 }]); ev.labourOrders = [a]; confirm(a, 'LA', 16, expose(ev, a));
      a.cancel = { at: T, comm: 'prepared' }; log(a, { k: 'cancel-prepared' }); eq([R(ev, 'N3').confirmed, R(ev, 'N3').stillExpected.map(s => s.told)], [0, [16]]);
      expose(ev, a, 'cancel'); a.cancel.comm = 'sent'; log(a, { k: 'cancel-sent' }); eq(R(ev, 'N3').stillExpected, []);
    });

    /* ── cooks per job ── */
    await test('cook job: not ordered → awaiting → covered with team 3 (6.4.0 confirmed flag follows); guests change makes it not covered', () => {
      const ev = base(); eq(L.cookJob(ev, 'CH').state, 'not-ordered'); const c = mkOrder('OC', 'kc', [{ id: 'LC', kind: 'cook', row: 'CH', qty: null }]); ev.labourOrders = [c];
      const v = expose(ev, c); eq(L.cookJob(ev, 'CH').state, 'awaiting'); confirm(c, 'LC', 3, v); eq(L.cookJob(ev, 'CH'), { state: 'covered', team: 3 }); ok(L.cookConfirmedFlag(ev, 'CH'));
      ev.guests = 400; eq(L.cookJob(ev, 'CH').state, 'awaiting'); ok(!L.cookConfirmedFlag(ev, 'CH'));
    });
    for (const [name, change] of [['dishes', ev => { ev.labour.rows.find(r => r.id === 'CH').dishes.push('Fried Rice'); }], ['meal', ev => { ev.labour.rows.find(r => r.id === 'CH').meal = 'lunch'; }],
      ['ingredient responsibility', (ev, c) => { c.draft.ingr = true; }], ['requested team size', (ev, c) => { c.draft.lines[0].qty = 4; }]])
      await test(`cook acceptance becomes invalid when the ${name} change`, () => {
        const ev = base(); const c = mkOrder('OC', 'kc', [{ id: 'LC', kind: 'cook', row: 'CH', qty: 3 }]); ev.labourOrders = [c]; confirm(c, 'LC', 3, expose(ev, c)); ok(L.cookConfirmedFlag(ev, 'CH'));
        change(ev, c); ok(!L.cookConfirmedFlag(ev, 'CH'));
      });
    await test('ingredient responsibility does not touch shift lines; a declined cook job shows Declined', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }, { id: 'LC', kind: 'cook', row: 'CH', qty: null }]); ev.labourOrders = [a];
      const v = expose(ev, a); confirm(a, 'LA', 20, v); log(a, { k: 'declined', line: 'LC', v }); a.draft.ingr = true;
      eq(L.lineConfirmation(ev, a, a.draft.lines[0]).state, 'valid'); eq(L.cookJob(ev, 'CH').state, 'declined');
    });

    /* ── timing, with an injected clock ── */
    await test('timing: more than 48 h, 48 h, 24 h, afterwards; no time uses the start of the day; fully confirmed is quiet', () => {
      const ev = base(), n3 = need(ev, 'N3'), at = L.reportingMoment('2026-12-13', '15:00'), h = x => new Date(at - x * 3600000);
      eq([L.needTiming(ev, n3, h(49)), L.needTiming(ev, n3, h(48)), L.needTiming(ev, n3, h(30)), L.needTiming(ev, n3, h(24)), L.needTiming(ev, n3, h(-1))], ['later', 'warning', 'warning', 'urgent', 'after']);
      eq(L.reportingMoment('2026-12-13', '').getHours(), 0);
      const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a)); eq(L.needTiming(ev, n3, h(2)), 'later');
    });

    /* ── labour cost check (S-A to S-F) ── */
    const AFTER = new Date(2026, 11, 20);
    const keys = chk => chk.open.map(i => i.key).sort();
    await test('an event without a labour plan is never newly blocked', () => { const ev = base(); delete ev.labourPlan; eq(L.labourCostCheck(ev, [], AFTER).applies, false); eq(L.labourBlockers(ev, [], AFTER), []); });
    await test('S-E: a passed need with no entry is open, with or without an order; an explicit 0 resolves it', () => {
      const ev = base(); ev.labourPlan.needs = ev.labourPlan.needs.slice(0, 1); let chk = L.labourCostCheck(ev, [], AFTER); ok(keys(chk).includes('need:N1'));
      ev.labourPlan.att = [{ id: 'A1', need: 'N1', row: 'GE', n: 0 }]; chk = L.labourCostCheck(ev, [], AFTER); ok(!keys(chk).includes('need:N1'));
      ok(!keys(L.labourCostCheck(base(), [], new Date(2026, 11, 1))).some(k => k.startsWith('need:')), 'not before the reporting time');
    });
    await test('S-E: a contractor ordered on a need but with no entry on their lines is open until recorded', () => {
      const ev = base(); const b = mkOrder('OB', 'kb', [{ id: 'LB', kind: 'shift', need: 'N3', qty: 4 }]); ev.labourOrders = [b]; expose(ev, b);
      ev.labourPlan.att = [{ id: 'A1', need: 'N3', row: 'B1', n: 16 }]; ok(keys(L.labourCostCheck(ev, [], AFTER)).includes('ord:N3:kb'));
      ev.labourPlan.att.push({ id: 'A2', need: 'N3', row: 'B2', n: 0 }); ok(!keys(L.labourCostCheck(ev, [], AFTER)).includes('ord:N3:kb'));
    });
    await test('workers with no rate, no package and no bill total are open until a rate, a package or "No charge" + reason', () => {
      const ev = base(); ev.labour.rows.find(r => r.id === 'B2').rate = 0; ev.labourPlan.att = [{ id: 'A1', need: 'N3', row: 'B2', n: 5 }];
      let chk = L.labourCostCheck(ev, [], AFTER); const item = chk.items.find(i => i.key === 'rate:B2'); ok(item && !item.resolved);
      throws(() => L.decide(item, 'nocharge', ''), /reason/); ev.labourPlan.review.push(L.decide(item, 'nocharge', 'Family helpers', T)); ok(L.labourCostCheck(ev, [], AFTER).items.find(i => i.key === 'rate:B2').resolved);
      const ev2 = base(); ev2.labour.rows.find(r => r.id === 'B2').rate = 0; ev2.labourPlan.att = [{ id: 'A1', need: 'N3', row: 'B2', n: 5 }];
      ev2.labour.rows.find(r => r.id === 'CH').venId = 'kb';   // Stage 4: a package counts only on its own contractor's price line
      ev2.labourPlan.pkgs = [{ id: 'P1', row: 'CH', venId: 'kb', covers: [{ need: 'N3', row: 'B2' }] }]; ok(!L.labourCostCheck(ev2, [], AFTER).items.some(i => i.key === 'rate:B2'), 'covered by a package');
    });
    await test('a cook job done with no charge is open', () => { const ev = base(); Object.assign(ev.labour.rows.find(r => r.id === 'CH'), { rate: 0, fare: 0 }); ok(keys(L.labourCostCheck(ev, [], AFTER)).includes('cook:CH')); });
    await test('S-E: each contractor\'s final amount needs an explicit decision; a bill or a rate is not proof', () => {
      const ev = base(); ev.labour.rows.find(r => r.id === 'B1').counts = { e: 18 }; const x = { id: 'X1', evId: 'E', cat: 'Labour', head: BOYS, amt: 10800, venId: 'ka', pay: 'credit', billIds: ['photo1'] };
      ev.labour.expIds = { [`Labour|${BOYS}|ka`]: 'X1' }; let chk = L.labourCostCheck(ev, [x], AFTER); ok(keys(chk).includes('bill:ka'));
      ev.labourPlan.review.push(L.decide(chk.items.find(i => i.key === 'bill:ka'), 'final', '', T)); chk = L.labourCostCheck(ev, [x], AFTER); ok(!keys(chk).includes('bill:ka'), 'confirmed final');
    });
    await test('S-F: a later change to the contractor\'s lines, attendance or expense reopens the decision as changed', () => {
      const ev = base(); ev.labour.rows.find(r => r.id === 'B1').counts = { e: 18 }; const x = { id: 'X1', evId: 'E', cat: 'Labour', head: BOYS, amt: 10800, venId: 'ka', pay: 'credit' };
      ev.labour.expIds = { [`Labour|${BOYS}|ka`]: 'X1' }; ev.labourPlan.review.push(L.decide(L.labourCostCheck(ev, [x], AFTER).items.find(i => i.key === 'bill:ka'), 'final', '', T));
      for (const [what, change] of [['rate', (e, xs) => { e.labour.rows.find(r => r.id === 'B1').rate = 650; }], ['attendance', e => { e.labourPlan.att = [{ id: 'A1', need: 'N3', row: 'B1', n: 18 }]; }],
        ['expense amount', (e, xs) => { xs[0].amt = 11000; }], ['package', e => { e.labourPlan.pkgs = [{ id: 'P1', row: 'GE', venId: 'ka', covers: [] }]; }]]) {
        const e = clone(ev), xs = [{ ...x }]; change(e, xs); const item = L.labourCostCheck(e, xs, AFTER).items.find(i => i.key === 'bill:ka'); ok(item.stale && !item.resolved, what + ' should reopen');
      }
    });
    await test('S-D: "bill expected later" keeps the item open as costs pending; an unpaid recorded bill does not block', () => {
      const ev = base(); ev.labourPlan.needs = []; ev.labourPlan.att = [{ id: 'A1', need: 'N3', row: 'B1', n: 18 }]; ev.labourPlan.needs = [base().labourPlan.needs[2]];
      const chk = L.labourCostCheck(ev, [], AFTER); ev.labourPlan.review.push(L.decide(chk.items.find(i => i.key === 'bill:ka'), 'expected', 'Contractor sends the bill on Monday', T));
      const after = L.labourCostCheck(ev, [], AFTER); ok(after.pending.length === 1 && after.open.some(i => i.key === 'bill:ka'));
      ok(L.labourBlockers(ev, [], AFTER).some(b => b.pending && /labour bill expected/.test(b.en)));
      eq(after.items.filter(i => /pay|due|settle/i.test(i.kind)), [], 'no item is about payment');
    });
    await test('S-C: a package covers only its own contractor\'s named lines; extras it includes and numbers above it are flagged', () => {
      const ev = base(); Object.assign(ev.labour.rows.find(r => r.id === 'CH'), { role: BOYS, people: 15, rate: 9000, fareIn: true });
      ev.labour.rows.find(r => r.id === 'B2').rate = 600; ev.labour.rows.push({ id: 'BK', role: BOYS, venId: 'kc', rate: 0, counts: {} }, { id: 'TK', kind: 'x', extra: 'travel', count: 1, rate: 800, venId: 'kc' });
      ev.labourPlan.att = [{ id: 'A1', need: 'N3', row: 'BK', n: 16 }, { id: 'A2', need: 'N3', row: 'B2', n: 5 }];
      ev.labourPlan.pkgs = [{ id: 'P1', row: 'CH', venId: 'kc', covers: [{ need: 'N3', row: 'BK' }], incl: ['travel'] }];
      const ks = keys(L.labourCostCheck(ev, [], AFTER));
      ok(ks.includes('pkgincl:P1:travel'), 'transport included but entered'); ok(ks.includes('pkgover:P1:N3'), '16 above the package\'s 15'); ok(!ks.includes('rate:B2'), 'B is charged normally at its rate');
      ev.labour.rows.find(r => r.id === 'BK').rate = 600; ok(keys(L.labourCostCheck(ev, [], AFTER)).includes('pkgrate:P1:N3:BK'), 'covered line on a rate');
      ev.labourPlan.pkgs[0].covers.push({ need: 'N3', row: 'B2' }); ok(keys(L.labourCostCheck(ev, [], AFTER)).includes('pkg:P1'), 'another contractor\'s line can never be covered: the package stops counting');
    });
    await test('S-A: work cancelled after the contractor was told asks about any charge; cancelled before telling asks nothing', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 16 }]), b = mkOrder('OB', 'kb', [{ id: 'LB', kind: 'shift', need: 'N3', qty: 4 }]);
      ev.labourOrders = [a, b]; expose(ev, a); a.cancel = { at: T, comm: 'prepared' }; b.cancel = { at: T, comm: 'none' };
      const ks = keys(L.labourCostCheck(ev, [], AFTER)); ok(ks.includes('cxl:OA')); ok(!ks.includes('cxl:OB'));
    });
    await test('a dated line changed in an older version is a cost check item until reviewed', () => {
      const ev = dated(); ev.labour.rows.find(r => r.id === 'GE').counts.e = 7; const item = L.labourCostCheck(ev, [], AFTER).items.find(i => i.key === 'drift:GE'); ok(item && !item.resolved);
      // CD-654-03: "Final" no longer applies; only an explained "accept the total without days", which leaves the days unverified
      let refused = ''; try { L.decide(item, 'final', '', T); } catch (e) { refused = e.message; } ok(/does not apply/.test(refused));
      ev.labourPlan.review.push(L.decide(item, 'undated', 'Contractor bill checked', T)); ok(L.labourCostCheck(ev, [], AFTER).items.find(i => i.key === 'drift:GE').resolved);
      ok(!L.isDated(ev, 'GE') && L.unverifiedRows(ev).has('GE'));
    });
    await test('Stage 4 readiness: attendance changed in an older version is shown as unverified, not as recorded', () => {
      const ev = dated(); ev.labour.rows.find(r => r.id === 'GE').counts.e = 7;
      const iss = L.labourReadiness(ev, AFTER).issues.filter(i => i.need === 'N1').map(i => i.kind).sort();
      eq(iss, ['att-missing', 'att-unverified']); eq(L.labourReadiness(dated(), AFTER).issues.filter(i => i.need === 'N1').length, 0);
    });
    await test('decisions are refused where they do not apply', () => { const item = L.labourCostCheck(dated(), [], AFTER).items.find(i => i.kind === 'need'); throws(() => L.decide(item, 'final'), /does not apply/); });

    /* ── S-B: contractor identity is historical ── */
    const X = (id, extra = {}) => ({ id, evId: 'E', cat: 'Labour', head: BOYS, amt: 10800, venId: 'ka', pay: 'credit', ...extra });
    const withExp = () => { const ev = base(); ev.labour.rows.find(r => r.id === 'B1').counts = { e: 18 }; ev.labour.expIds = { [`Labour|${BOYS}|ka`]: 'X1' }; return ev; };
    await test('S-B: a line with attendance or an expense keeps its contractor; a fresh line can be reassigned', () => {
      ok(L.contractorLocked(withExp(), [X('X1')], 'B1')); const ev = base(); eq(L.contractorLocked(ev, [], 'B1'), '');
      ev.labourPlan.att = [{ id: 'A1', need: 'N3', row: 'B1', n: 0 }]; ok(L.contractorLocked(ev, [], 'B1'));
    });
    await test('S-B: Correct contractor is refused for a paid, part-paid, allocated or shared expense', () => {
      const unpaidAll = xs => xs.map(x => ({ x, left: x.amt }));
      for (const [what, x, unpaid] of [['paid', X('X1', { pay: 'paid' }), []], ['part-paid', X('X1'), [{ x: X('X1'), left: 5000 }]], ['fully paid by payments', X('X1'), []],
        ['shared bill', X('X1', { split: { id: 'S1', total: 20000 } }), null], ['allocated', X('X1', { allocLog: [{ at: T, parts: [] }] }), null]]) {
        const r = L.correctContractorCheck(withExp(), [x], unpaid || unpaidAll([x]), 'B1', 'kb'); ok(!r.ok, what + ' should be refused');
      }
      const okr = L.correctContractorCheck(withExp(), [X('X1')], unpaidAll([X('X1')]), 'B1', 'kb'); ok(okr.ok); eq(okr.touched.map(t => [t.id, t.mode]), [['X1', 'move']]);
    });
    await test('S-B: an expense another line also feeds is re-saved, never moved; the right contractor\'s paid expense refuses the correction', () => {
      const ev = withExp(); ev.labour.rows.push({ id: 'B9', role: BOYS, venId: 'ka', rate: 650, counts: { n: 4 } });
      const r = L.correctContractorCheck(ev, [X('X1')], [{ x: X('X1'), left: 10800 }], 'B1', 'kb'); ok(r.ok); eq(r.touched.map(t => [t.mode, t.others]), [['resave', ['B9']]]);
      ev.labour.expIds[`Labour|${BOYS}|kb`] = 'Y1'; const y = { ...X('Y1'), venId: 'kb', pay: 'paid' };
      ok(!L.correctContractorCheck(ev, [X('X1'), y], [{ x: X('X1'), left: 10800 }], 'B1', 'kb').ok);
    });

    /* ── CD-651-01: the contractor knows only what was SENT ── */
    const lastMsg = o => o.messages.slice(-1)[0];
    const markSent = o => { lastMsg(o).status = 'sent'; log(o, { k: 'sent', v: lastMsg(o).v }); };
    await test('CD-651-01 cancellation: still expected while prepared, opened or copied; acknowledgement pending once sent; nothing after', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a));
      a.cancel = { at: T, reason: 'called off', comm: 'prepared' }; log(a, { k: 'cancel-prepared' });
      const exp = () => R(ev, 'N3').stillExpected.map(x => [x.told, x.step]);
      eq(exp(), [[20, 'not-prepared']], 'cancelled in the app only'); eq(R(ev, 'N3').confirmed, 0, 'no longer counted as confirmed');
      expose(ev, a, 'cancel', 'prepared'); eq(exp(), [[20, 'prepared']]);
      lastMsg(a).status = 'opened'; eq(exp(), [[20, 'opened']], 'WhatsApp opened but not sent: abandoned messages leave the commitment visible');
      const b = clone(a); lastMsg(b).status = 'copied'; ev.labourOrders = [b]; eq(exp(), [[20, 'copied']], 'copied, not sent'); ev.labourOrders = [a];
      throws(() => L.checkLabourOrders([{ ...a, cancel: { ...a.cancel, comm: 'sent' } }]), /only after its message is sent/);
      markSent(a); a.cancel.comm = 'sent'; log(a, { k: 'cancel-sent' }); L.checkLabourOrders([a]);
      eq([R(ev, 'N3').stillExpected, R(ev, 'N3').ackPending.map(x => x.told)], [[], [20]], 'sent: waiting for the acknowledgement');
      a.cancel.ack = T; log(a, { k: 'cancel-ack' }); eq([R(ev, 'N3').stillExpected, R(ev, 'N3').ackPending], [[], []]);
    });
    await test('CD-651-01 reduction: an opened or copied reduction leaves "still expects 20"; marked sent, it is told', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a));
      a.draft.lines[0].qty = 16; log(a, { k: 'qty', line: 'LA', from: 20, to: 16 });
      eq(R(ev, 'N3').stillExpected.map(x => [x.told, x.now, x.step]), [[20, 16, 'not-prepared']]);
      expose(ev, a, 'reduction', 'opened'); eq(R(ev, 'N3').stillExpected.map(x => x.step), ['opened']);
      lastMsg(a).status = 'copied'; eq(R(ev, 'N3').stillExpected.map(x => x.step), ['copied']);
      markSent(a); eq(R(ev, 'N3').stillExpected, []);
    });
    await test('CD-651-01 a cancelled need after telling: still expected until a revision leaving it out is sent', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }, { id: 'LB', kind: 'shift', need: 'N1', qty: 6 }]); ev.labourOrders = [a];
      confirm(a, 'LA', 20, expose(ev, a)); need(ev, 'N3').cancel = { at: T };
      expose(ev, a, 'revision', 'opened'); eq(R(ev, 'N3').stillExpected.map(x => [x.told, x.step]), [[20, 'opened']]);
      markSent(a); eq(R(ev, 'N3').stillExpected, []);
    });

    /* ── CD-651-02: replies answer a message that contained the line; history facts never change ── */
    const twoVersions = () => { const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LB', kind: 'shift', need: 'N3', qty: 15 }]); ev.labourOrders = [a]; expose(ev, a);
      a.draft.lines.push({ id: 'LG', kind: 'shift', need: 'N1', qty: 8 }); log(a, { k: 'added', line: 'LG' }); expose(ev, a, 'revision'); return { ev, a }; };
    await test('CD-651-02 Ghati cannot be confirmed against v1 (Boys only); against v2 it can', () => {
      const { a } = twoVersions(); const bad = clone(a); confirm(bad, 'LG', 8, 1); throws(() => L.checkLabourOrders([bad]), /for a line it contained/);
      confirm(a, 'LG', 8, 2); L.checkLabourOrders([a]);
    });
    await test('CD-651-02 a reply can never answer a cancellation message', () => {
      const { ev, a } = twoVersions(); a.cancel = { at: T, comm: 'prepared' }; const v = expose(ev, a, 'cancel'); a.messages.slice(-1)[0].terms.lines = []; log(a, { k: 'declined', line: 'LB', v });
      throws(() => L.checkLabourOrders([a]), /for a line it contained/);
    });
    const badTerms = [['a line of another kind', t => { t.lines[0].kind = 'cook'; }], ['a line pointing at another need', t => { t.lines[0].need = 'N4'; }], ['0 people', t => { t.lines[0].qty = 0; }],
      ['2.5 people', t => { t.lines[0].qty = 2.5; }], ['an impossible date', t => { t.lines[0].date = '2026-13-01'; }], ['an unknown shift', t => { t.lines[0].shift = 'z'; }],
      ['a bad time', t => { t.lines[0].time = '9pm'; }], ['the same line twice', t => { t.lines.push({ ...t.lines[0] }); }], ['no lines in an order message', t => { t.lines = []; }],
      ['an impossible event date', t => { t.evDate = '2026-02-30'; }]];
    for (const [name, change] of badTerms) await test('CD-651-02 message terms refused: ' + name, () => { const { a } = twoVersions(); change(a.messages[1].terms); throws(() => L.checkLabourOrders([a]), /Invalid labour order message/); });
    await test('CD-651-02 a message without its time is refused', () => { const { a } = twoVersions(); delete a.messages[0].at; throws(() => L.checkLabourOrders([a])); });
    const histFacts = [['the time a shown message was made', o => { o.messages[0].at = '2026-12-02T10:00:00.000Z'; }],
      ['the time a message was recorded as sent', o => { o.messages[0].sentAt = '2026-12-03T10:00:00.000Z'; }, o => { o.messages[0].sentAt = T; }],
      ['a shown line re-pointed to another need', o => { o.draft.lines[0].need = 'N4'; }], ['a shown line removed from the draft', o => { o.draft.lines.shift(); }],
      ['a removed line brought back', o => { o.draft.lines[0].gone = null; }, o => { o.draft.lines[0].gone = T; }],
      ['a shown message removed', o => { o.messages.shift(); }], ['when the order was made', o => { o.at = '2026-12-05T10:00:00.000Z'; }],
      ['when a cancellation was acknowledged', o => { o.cancel.ack = '2026-12-09T10:00:00.000Z'; }, o => { o.cancel = { at: T, comm: 'sent', ack: T }; }]];
    for (const [name, change, setup] of histFacts) await test('CD-651-02 history refused: changing ' + name, () => {
      const { ev } = twoVersions(); setup?.(ev.labourOrders[0]); const after = clone(ev); change(after.labourOrders[0]); ok(L.labourHistoryProblem(ev, after), 'should be refused');
    });
    await test('CD-651-02 forward steps stay allowed: opened → sent with its time recorded', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; expose(ev, a, 'order', 'opened'); a.messages[0].openedAt = T;
      const after = clone(ev); const m = after.labourOrders[0].messages[0]; m.status = 'sent'; m.sentAt = '2026-12-01T11:00:00.000Z'; log(after.labourOrders[0], { k: 'sent', v: 1 });
      eq(L.labourHistoryProblem(ev, after), ''); L.checkLabourOrders(after.labourOrders);
    });

    /* ── CD-651-03: missing references and a moved event are kept, flagged and never counted ── */
    await test('CD-651-03 a line whose need was removed (rollback) is kept, flagged and not counted', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }, { id: 'LB', kind: 'shift', need: 'N1', qty: 6 }]); ev.labourOrders = [a];
      const v = expose(ev, a); confirm(a, 'LA', 20, v); confirm(a, 'LB', 6, v); ev.labourPlan.needs = ev.labourPlan.needs.filter(n => n.id !== 'N3');
      eq(L.orderProblems(ev, a), [{ line: 'LA', problem: 'need-removed' }]); eq(L.orderState(ev, a).state, 'review'); L.checkLabourOrders([a]);
      eq(R(ev, 'N1').confirmed, 6, 'the other line still counts');
    });
    await test('CD-651-03 a cook order whose sheet line was removed is not covered and needs review', () => {
      const ev = base(); const c = mkOrder('OC', 'kc', [{ id: 'LC', kind: 'cook', row: 'CH', qty: null }]); ev.labourOrders = [c]; confirm(c, 'LC', 3, expose(ev, c));
      ok(L.cookConfirmedFlag(ev, 'CH')); ev.labour.rows = ev.labour.rows.filter(r => r.id !== 'CH');
      eq(L.orderState(ev, c).problems, [{ line: 'LC', problem: 'line-removed' }]); eq(L.cookJob(ev, 'CH').state, 'not-ordered');
    });
    await test('CD-651-03 a removed contractor\'s order is kept for history but not counted', () => {
      const ev = base(); const a = mkOrder('OA', 'kz', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a));
      const vendors = [{ id: 'ka' }, { id: 'kb' }]; const r = L.needReadiness(ev, need(ev, 'N3'), vendors);
      eq([r.confirmed, r.short, r.review.map(x => x.problem)], [0, 20, ['contractor-removed']]); eq(L.needReadiness(ev, need(ev, 'N3')).confirmed, 20, 'without a contractor list nothing is assumed');
    });
    await test('CD-651-03 a moved event needs its days reviewed: confirmations stop counting, nothing moves by itself, then it must be told and reconfirmed', () => {
      const ev = base(); const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N3', qty: 20 }]); a.forDate = '2026-12-13'; ev.labourOrders = [a]; confirm(a, 'LA', 20, expose(ev, a));
      eq(R(ev, 'N3').confirmed, 20); ev.date = '2026-12-14';
      eq(L.orderState(ev, a).state, 'review'); eq(L.orderState(ev, a).problems[0].problem, 'event-moved'); eq([R(ev, 'N3').confirmed, R(ev, 'N3').review.map(x => x.problem)], [0, ['event-moved']]);
      eq(need(ev, 'N3').date, '2026-12-13', 'the working date is not moved silently');
      a.forDate = '2026-12-14'; log(a, { k: 'reviewed', note: 'days checked' }); L.checkLabourOrders([a]);
      eq(L.orderState(ev, a).state, 'untold'); eq(L.lineConfirmation(ev, a, a.draft.lines[0]).state, 'changed', 'not silently reconfirmed');
      const v2 = expose(ev, a, 'revision'); confirm(a, 'LA', 20, v2); eq([L.orderState(ev, a).state, R(ev, 'N3').confirmed], ['confirmed', 20]);
    });
    await test('CD-651-03 a cook\'s service moved to another day invalidates the acceptance', () => {
      const ev = base(); ev.meals = ['dinner']; ev.services = [{ id: 'S1', meal: 'dinner', date: '2026-12-13' }]; ev.labour.rows.find(r => r.id === 'CH').svc = 'S1';
      const c = mkOrder('OC', 'kc', [{ id: 'LC', kind: 'cook', row: 'CH', qty: null }]); ev.labourOrders = [c]; confirm(c, 'LC', 3, expose(ev, c)); ok(L.cookConfirmedFlag(ev, 'CH'));
      ev.services[0].date = '2026-12-12'; ok(!L.cookConfirmedFlag(ev, 'CH'));
    });

    /* ── CD-651-04: each contractor's own reporting time drives the alert ── */
    const twoTimes = (aConfirmed, bConfirmed) => { const ev = base(); need(ev, 'N2').req = 8;
      const a = mkOrder('OA', 'ka', [{ id: 'LA', kind: 'shift', need: 'N2', qty: 4, time: '16:00' }]), b = mkOrder('OB', 'kb', [{ id: 'LB', kind: 'shift', need: 'N2', qty: 4 }]);
      ev.labourOrders = [a, b]; const va = expose(ev, a), vb = expose(ev, b); if (aConfirmed) confirm(a, 'LA', 4, va); if (bConfirmed) confirm(b, 'LB', 4, vb); return ev; };
    const at = (d, t) => L.reportingMoment(d, t), hrs = (m, h) => new Date(m - h * 3600000);
    await test('CD-651-04 B (10 pm, not confirmed) is urgent 20 h before 10 pm; A (4 pm) is confirmed', () => {
      const ev = twoTimes(true, false), d = L.needTimingDetail(ev, need(ev, 'N2'), hrs(at('2026-12-12', '22:00'), 20));
      eq([d.state, d.venId, d.at.getHours()], ['urgent', 'kb', 22]);
    });
    await test('CD-651-04 A (4 pm, not confirmed) is urgent 24 h before 4 pm, though the need itself reports at 10 pm', () => {
      const ev = twoTimes(false, true), d = L.needTimingDetail(ev, need(ev, 'N2'), hrs(at('2026-12-12', '16:00'), 24));
      eq([d.state, d.venId, d.at.getHours()], ['urgent', 'ka', 16]);
      eq(L.needTiming(ev, need(ev, 'N2'), hrs(at('2026-12-12', '16:00'), 30)), 'warning');
    });
    await test('CD-651-04 after 4 pm but before 10 pm it is not yet "after"; after both it is', () => {
      const ev = twoTimes(true, true), n = need(ev, 'N2');
      eq(L.needTiming(ev, n, at('2026-12-12', '18:00')), 'later'); eq(L.needTiming(ev, n, at('2026-12-13', '01:00')), 'after');
    });
    await test('CD-651-04 attendance reminders follow each contractor\'s own time: A is asked after 4 pm, B only after 10 pm', () => {
      const ev = twoTimes(true, true), ks = now => L.labourCostCheck(ev, [], now).items.map(i => i.key).filter(k => /^(ord|need):N2(:|$)/.test(k));
      eq(ks(at('2026-12-12', '18:00')), ['ord:N2:ka']); eq(ks(at('2026-12-13', '01:00')).sort(), ['need:N2', 'ord:N2:ka', 'ord:N2:kb']);
    });
    await test('labour meals: recorded separately, included in food costs or not applicable', () => {
      const xs = [{ id: 'F1', evId: 'E', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 4000 }, { id: 'M1', evId: 'E', cat: 'Operations', head: 'Other', amt: 900 }];
      const none = L.labourCostCheck(dated(), [], AFTER).items.find(i => i.key === 'meals');
      throws(() => L.decide(none, 'included'), /does not apply/); throws(() => L.decide(none, 'recorded'), /does not apply/);
      const item = L.labourCostCheck(dated(), xs, AFTER).items.find(i => i.key === 'meals');
      L.decide(item, 'included'); throws(() => L.decide(item, 'recorded'), /Choose the expenses/); eq(L.decide(item, 'recorded', '', T, { exp: ['M1'] }).exp, ['M1']);
      L.decide(item, 'na', 'No labour on site at meal times'); throws(() => L.decide(item, 'final'), /does not apply/);
    });

    /* ── the database refuses an invalid plan or history, on save and on import; nothing is half-saved ── */
    await db.importAllData({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [], vendors: [{ id: 'ka', name: 'Sample A', cat: 'Labour' }], events: [] }, 'replace');
    await test('save: an event with a valid plan and orders is stored as written', async () => {
      const ev = hist(); await db.putChecked('events', ev, null); const got = await db.getOne('events', 'E');
      eq(got.labourPlan, ev.labourPlan); eq(got.labourOrders, ev.labourOrders);
    });
    await test('save: an invalid plan refuses the whole save and nothing changes', async () => {
      const cur = await db.getOne('events', 'E'); const bad = { ...cur, venue: 'Changed', labourPlan: { ...cur.labourPlan, att: [{ id: 'A1', need: 'N1', row: 'GE', n: 0.3 }] } }; delete bad._rev;
      let msg = ''; try { await db.putChecked('events', bad, cur); } catch (e) { msg = e.message; } ok(/Nothing was saved/.test(msg), msg);
      eq((await db.getOne('events', 'E')).venue, 'Sample Hall');
    });
    await test('save: changing a message already shown is refused inside the save; an append is accepted', async () => {
      const cur = await db.getOne('events', 'E'); const bad = clone(cur); delete bad._rev; bad.labourOrders[0].messages[0].text = 'Namaste! rewritten';
      let msg = ''; try { await db.putChecked('events', bad, cur); } catch (e) { msg = e.message; } ok(/cannot be changed/.test(msg), msg);
      eq((await db.getOne('events', 'E')).labourOrders[0].messages[0].text, cur.labourOrders[0].messages[0].text);
      const good = clone(cur); delete good._rev; log(good.labourOrders[0], { k: 'confirmed', line: 'L1', v: 1, to: 18 }); await db.putChecked('events', good, cur);
      eq((await db.getOne('events', 'E')).labourOrders[0].seq, cur.labourOrders[0].seq + 1);
    });
    await test('import: a backup with an invalid labour order is refused and the device keeps its data', async () => {
      const data = await db.exportAllData(); const before = JSON.stringify(data.events); delete data.manifest;
      data.events[0].labourOrders[0].draft.lines[0].qty = 0; let msg = ''; try { await db.importAllData(data, 'replace'); } catch (e) { msg = e.message; }
      ok(/Invalid labour order line/.test(msg), msg); eq(JSON.stringify((await db.exportAllData()).events), before);
    });
    await test('CD-651-02 save and import: a confirmation of a line its message did not contain is refused', async () => {
      const cur = await db.getOne('events', 'E'); const bad = clone(cur); delete bad._rev; const o = bad.labourOrders[0];
      o.draft.lines.push({ id: 'L9', kind: 'shift', need: 'N1', qty: 6 }); log(o, { k: 'confirmed', line: 'L9', v: 1, to: 6 });
      let msg = ''; try { await db.putChecked('events', bad, cur); } catch (e) { msg = e.message; } ok(/for a line it contained/.test(msg), msg);
      eq((await db.getOne('events', 'E')).labourOrders, cur.labourOrders, 'nothing saved');
      const data = await db.exportAllData(); delete data.manifest; data.events[0] = bad; msg = '';
      try { await db.importAllData(data, 'replace'); } catch (e) { msg = e.message; } ok(/for a line it contained/.test(msg), msg);
    });
    await test('CD-651-02 save: changing when a shown message was made is refused inside the save', async () => {
      const cur = await db.getOne('events', 'E'); const bad = clone(cur); delete bad._rev; bad.labourOrders[0].messages[0].at = '2026-12-02T10:00:00.000Z';
      let msg = ''; try { await db.putChecked('events', bad, cur); } catch (e) { msg = e.message; } ok(/cannot be changed/.test(msg), msg);
    });
    return out;
  });
  let failed = 0;
  for (const [name, pass, why] of results) { console.log(`${name} ${pass ? 'PASS' : 'FAIL'}`); if (!pass) { failed++; console.error('  ' + why); } }
  if (errors.length) { failed++; console.error('page errors:', errors); }
  await browser.close();
  console.log(`labour plan unit: ${results.length - results.filter(r => !r[1]).length}/${results.length}`);
  if (failed) process.exitCode = 1;
})();
