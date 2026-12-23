// v6.5.0 Stage 3 (design rev 5 §3, §8, §10, §13, §14, §15; register A, B, C, E, F, I, K and the key consolidation):
// plan by working day and shift, attendance by day, packages, Correct contractor, multi-date orders, schedule templates.
// Part 1 drives labour-orders.js §8 with a fixed clock and ids. Part 2 produces the ₹68,650 of tests/labour-money.cjs
// through the real Plan, Attendance and Costs screens, then checks repeated saves, an explicit 0 after reload and
// backup, a forced transaction failure (nothing changes), Correct contractor (and its refusal on a paid expense), a
// shared bill and a cancelled order after the work. Expenses, payments, dues and another event's records are compared
// before and after each operation. Synthetic data only, fresh browser profile, local server only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const openLabourSheet = require('./open-labour-sheet.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');

const GHATI = 'Ghati – घाटी', ROJIYA = 'Rojiya Labour – रोजीया मजूर', BOYS = 'Boys – बॉईज', CHINESE = 'Chinese Cook – चायनीज आचारी';
const EV_DATE = '2026-12-13';
const R = (id, role, venId, rate) => ({ id, role, venId, rate, counts: {} });
const OTHER = { id: 'E2', name: 'Sample Other Event', date: '2026-12-20', venue: 'Sample Lawn', type: 'Wedding – लग्न', billing: 100000, guests: 100, photoIds: [], meals: ['dinner'] };
const DATA = { version: 'ffv2', photos: [],
  vendors: ['ka', 'kb', 'kc', 'kp', 'kx'].map((id, i) => ({ id, name: 'Sample Contractor ' + id, cat: 'Labour', phone: '900000020' + i })),
  // Another event's records, never touched by anything here
  expenses: [{ id: 'oth1', evId: 'E2', cat: 'Labour', head: BOYS, amt: 3000, date: '2026-12-20', pay: 'credit', venId: 'ka', billIds: [], notes: 'Sample other event' }],
  vPays: [{ id: 'vp1', venId: 'kb', amt: 500, date: '2026-12-01', mode: 'Cash – रोख' }],
  cPays: [{ id: 'cp1', evId: 'E2', amt: 20000, date: '2026-12-01', mode: 'Cash – रोख' }],
  events: [{ id: 'E', name: 'Sample Lunch', date: EV_DATE, venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 300000, guests: 500, photoIds: [], meals: ['lunch'],
    labour: { mode: '', expIds: {}, rows: [
      // CTO Stage 3 review: the shift lines' rates are typed by the operator on the Costs screen (below), not seeded
      R('GE', GHATI, 'ka', 0), R('GN', GHATI, 'ka', 0), R('RJ', ROJIYA, 'kb', 0), R('B1', BOYS, 'ka', 0), R('B2', BOYS, 'kc', 0), R('G3', GHATI, 'kx', 0),
      { id: 'PJ', role: BOYS, job: true, people: 5, rate: 9000, fare: 1000, fareIn: true, venId: 'kp', note: 'Package: two shifts, transport included' },
      { id: 'CH', role: CHINESE, job: true, people: 3, rate: 4500, fare: 600, venId: 'kc', meal: 'lunch', date: EV_DATE },
      { id: 'X1', kind: 'x', extra: 'other', label: 'Overtime', count: 2, rate: 600, venId: 'ka' },
      { id: 'X2', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 2500, venId: 'kb' }] } }, OTHER] };
// The needs, typed into the Plan screen: [role, date, shift, time, how many, ends after midnight]
const NEEDS = { GE12: [GHATI, '2026-12-12', 'e', '16:00', 14], GN12: [GHATI, '2026-12-12', 'n', '22:00', 16, true], GM13: [GHATI, EV_DATE, 'm', '05:00', 16],
  RN12: [ROJIYA, '2026-12-12', 'n', '22:00', 9], RN13: [ROJIYA, EV_DATE, 'n', '21:00', 9], BM13: [BOYS, EV_DATE, 'm', '08:00', 20], BE12: [BOYS, '2026-12-12', 'e', '16:00', 5] };
const ATT = [['GE', 'GE12', 6], ['GE', 'GM13', 8], ['GN', 'GN12', 8], ['RJ', 'RN12', 9], ['RJ', 'RN13', 0], ['B1', 'BM13', 18], ['B2', 'BM13', 2],
  ['G3', 'GE12', 8], ['G3', 'GN12', 8], ['G3', 'GM13', 8], ['PK', 'BE12', 5], ['PK', 'BM13', 5]];
// Worked out by hand (cat|head|contractor → ₹), the same figures as tests/labour-money.cjs
const EXP = {
  [`Labour|${GHATI}|ka`]: 6 * 700 + 8 * 700 + 8 * 800,   // 16,200: two rates, one contractor, one expense
  [`Labour|${ROJIYA}|kb`]: 9 * 650,                       // 5,850: the explicit 0 adds nothing
  [`Labour|${BOYS}|ka`]: 18 * 600, [`Labour|${BOYS}|kc`]: 2 * 600,   // 10,800 and the shortage filled by another contractor, 1,200
  [`Labour|${GHATI}|kx`]: 24 * 700,                       // 16,800: 8 workers × 3 payable shifts
  [`Labour|${BOYS}|kp`]: 9000,                            // the package only: transport included, the no-rate attendance adds nothing
  [`Labour|${CHINESE}|kc`]: 4500, [`Operations|Transport – वाहतूक|kc`]: 600,
  [`Labour|Other Labour Work – इतर काम|ka`]: 1200, [`Operations|Transport – वाहतूक|kb`]: 2500 };
const TOTAL_PAISE = 6865000;   // ₹68,650
const RATES = { GE: 700, GN: 800, RJ: 650, B1: 600, B2: 600, G3: 700 };
const COUNTS = { GE: { e: 6, m: 8 }, GN: { n: 8 }, RJ: { n: 9 }, B1: { m: 18 }, B2: { m: 2 }, G3: { e: 8, n: 8, m: 8 }, PK: { e: 5, m: 5 } };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; return d; });
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);

  /* ───────── Part 1: the §8 rules, fixed clock and ids ───────── */
  const unit = await p.evaluate(async ({ GHATI, ROJIYA, BOYS, EV_DATE }) => {
    const LO = await import('./labour-orders.js');
    const out = []; const ok = (c, m) => out.push([!!c, m]);
    let n = 0; const mk = pre => `${pre}${++n}`; let t = 0; const at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const throws = (fn, re, m) => { try { fn(); ok(false, m + ' (did not refuse)'); } catch (e) { ok(re.test(e.message), `${m}: ${e.message}`); } };
    const R = (id, role, venId, rate, counts = {}) => ({ id, role, venId, rate, counts });
    const base = { id: 'U', date: EV_DATE, labour: { rows: [R('g', GHATI, 'ka', 700), R('h', GHATI, 'kb', 750), R('r', ROJIYA, 'kb', 650), R('t', BOYS, 'ka', 600, { e: 4 }),
      { id: 'pj', role: BOYS, job: true, people: 5, rate: 9000, venId: 'kp' }, { id: 'pz', role: BOYS, job: true, people: 5, rate: 0, venId: 'kp' }, R('pk', BOYS, 'kp', 0), R('pb', BOYS, 'ka', 600)] } };
    const put = (ev, r) => ({ ...ev, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}), ...(r.rows ? { labour: { ...ev.labour, rows: r.rows } } : {}), ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}) });
    const need = (ev, role, date, shift) => LO.planOf(ev).needs.find(x => x.role === role && x.date === date && x.shift === shift);
    const prev = LO.addDays(EV_DATE, -1), next = LO.addDays(EV_DATE, 1);

    // Scenario 1 (lunch) and 2 (dinner): templates add days and shifts only, never people, rates or attendance
    let ev = put(base, LO.applyTemplate(base, 'lunch', GHATI, mk, at()));
    const slots = ev => LO.planOf(ev).needs.map(x => `${x.date}|${x.shift}`).join(' ');
    ok(slots(ev) === `${prev}|e ${prev}|n ${EV_DATE}|m ${EV_DATE}|f ${EV_DATE}|l`, 'scenario 1: lunch = day-before evening and night, event-day morning, service, packing');
    ok(LO.planOf(ev).needs.every(x => x.req === null && x.planned), 'a template leaves how many people empty (never 0) and marks the needs as planned');
    ok(LO.applyTemplate(ev, 'lunch', GHATI, mk, at()).added === 0, 'the same template again adds nothing');
    const din = put(base, LO.applyTemplate(base, 'dinner', ROJIYA, mk, at()));
    ok(need(din, ROJIYA, EV_DATE, 'n').ends === 'next' && !!need(din, ROJIYA, next, 'l'), 'scenario 2: dinner night ends after midnight; loading on the next day');
    throws(() => LO.applyTemplate(base, 'nope', GHATI, mk, at()), /Choose a template/, 'an unknown template is refused');

    // Needs: one worker type on one day and shift; duplicates refused
    throws(() => LO.addNeed(ev, { role: GHATI, date: prev, shift: 'e' }, mk, at()), /already planned/, 'the same worker type, day and shift twice is refused');
    throws(() => LO.addNeed(ev, { role: GHATI, date: '2026-02-30', shift: 'e' }, mk, at()), /real day/, 'a day that does not exist is refused');
    throws(() => LO.addNeed(ev, { role: GHATI, date: prev, shift: 'x' }, mk, at()), /shift/, 'an unknown shift is refused');
    throws(() => LO.addNeed(ev, { role: GHATI, date: prev, shift: 'm', req: 2.5 }, mk, at()), /whole number/, 'how many must be whole');
    ev = put(ev, LO.addNeed(ev, { role: ROJIYA, date: prev, shift: 'n', time: '22:00', req: 9 }, mk, at()));
    ev = put(ev, LO.addNeed(ev, { role: ROJIYA, date: EV_DATE, shift: 'n', time: '21:00', req: 9 }, mk, at()));
    ev = put(ev, LO.addNeed(ev, { role: BOYS, date: prev, shift: 'e', req: 5 }, mk, at()));
    ev = put(ev, LO.addNeed(ev, { role: BOYS, date: EV_DATE, shift: 'm', req: 5 }, mk, at()));
    const GE = need(ev, GHATI, prev, 'e'), GN = need(ev, GHATI, prev, 'n'), GM = need(ev, GHATI, EV_DATE, 'm'), RN12 = need(ev, ROJIYA, prev, 'n'), RN13 = need(ev, ROJIYA, EV_DATE, 'n');
    const BE = need(ev, BOYS, prev, 'e'), BM = need(ev, BOYS, EV_DATE, 'm');

    // Attendance by day; scenario 3 (same worker type and shift on two dates), 4 (three payable shifts), 8 (explicit 0)
    let a = LO.setAttendance(ev, [{ need: GE.id, row: 'g', n: 6 }, { need: GM.id, row: 'g', n: 8 }, { need: GN.id, row: 'g', n: 8 }, { need: RN12.id, row: 'r', n: 9 }, { need: RN13.id, row: 'r', n: 0 }], mk, at());
    ev = put(ev, a);
    const row = id => ev.labour.rows.find(r => r.id === id);
    ok(JSON.stringify(row('g').counts) === '{"e":6,"m":8,"n":8}', 'scenario 3/4: one line on two dates and three shifts: totals are the sum of its days');
    ok(LO.planOf(ev).att.some(x => x.row === 'r' && x.need === RN13.id && x.n === 0) && JSON.stringify(row('r').counts) === '{"n":9}', 'scenario 8: an explicit 0 is kept as an entry and adds nothing');
    ok(LO.isDated(ev, 'g') && LO.isDated(ev, 'r'), 'both lines are now dated');
    const blank = put(ev, LO.setAttendance(ev, [{ need: RN13.id, row: 'r', n: '' }], mk, at()));
    ok(!LO.planOf(blank).att.some(x => x.row === 'r' && x.need === RN13.id), 'blank = not recorded: the entry is removed (different from 0)');
    throws(() => LO.setAttendance(ev, [{ need: GE.id, row: 'r', n: 3 }], mk, at()), /cannot be recorded/, 'a line cannot be recorded on another worker type\'s shift');
    throws(() => LO.setAttendance(ev, [{ need: GE.id, row: 'g', n: -1 }], mk, at()), /from 0/, 'a negative count is refused');
    ok(LO.setAttendance(ev, [{ need: GE.id, row: 'g', n: 6.5 }], mk, at()).rows.find(r => r.id === 'g').counts.e === 6.5, 'halves are allowed');
    // Scenario 3 again: the same sheet line on two dates in the same shift is two needs and two entries, never merged
    ev = put(ev, LO.addNeed(ev, { role: GHATI, date: EV_DATE, shift: 'e', req: 4 }, mk, at()));
    const GE13 = need(ev, GHATI, EV_DATE, 'e');
    ev = put(ev, LO.setAttendance(ev, [{ need: GE13.id, row: 'g', n: 4 }], mk, at()));
    ok(LO.planOf(ev).att.filter(x => x.row === 'g' && (x.need === GE.id || x.need === GE13.id)).map(x => x.n).join() === '6,4' && row('g').counts.e === 10, 'same line, same shift, two dates: two entries (6 and 4), total 10');

    // Split by day (an undated line with typed totals): exact sum only
    throws(() => LO.setAttendance(ev, [{ need: BE.id, row: 't', n: 4 }], mk, at()), /Split by day/, 'a line with typed totals is placed by day only through Split by day');
    throws(() => LO.setAttendance(ev, [{ need: BE.id, row: 't', n: 3 }], mk, at(), { split: 't' }), /add up/, 'a split that does not add up is refused');
    const sp = LO.setAttendance(ev, [{ need: BE.id, row: 't', n: 4 }], mk, at(), { split: 't' });
    ok(JSON.stringify(sp.rows.find(r => r.id === 't').counts) === '{"e":4}' && !!sp.labourPlan.dated.t, 'an exact split dates the line');

    // Register F: a line an older version changed is not verified attendance until placed again
    const old = { ...ev, labour: { ...ev.labour, rows: ev.labour.rows.map(r => r.id === 'g' ? { ...r, counts: { e: 7, m: 8, n: 8 } } : r) } };
    ok(LO.unverifiedRows(old).has('g') && LO.needReadiness(old, GM, null).unverified === 8 && LO.needReadiness(old, GM, null).actual === 0, 'register F: entries on a line changed by 6.4.0 are shown apart, not as actuals');
    throws(() => LO.setAttendance(old, [{ need: GE.id, row: 'g', n: 7 }], mk, at()), /older version/, 'register F: recording on it is refused until it is placed again');
    ok(!LO.applyDatedAttendance(old, [], old).labourPlan.dated.g || JSON.stringify(LO.applyDatedAttendance(old, [], old).rows.find(r => r.id === 'g').counts) === '{"e":7,"m":8,"n":8}', 'register F: the older version\'s totals are not overwritten');

    // Register I: a need with work keeps its day, shift and worker type; S-A: calling it off changes no total
    throws(() => LO.editNeed(ev, GE.id, { date: EV_DATE }, at()), /already recorded/, 'register I: moving a need with work to another day is refused');
    throws(() => LO.editNeed(ev, GE.id, { shift: 'm' }, at()), /already recorded/, 'register I: changing its shift is refused');
    throws(() => LO.editNeed(ev, GE.id, { role: ROJIYA }, at()), /already recorded/, 'register I: changing its worker type is refused');
    ok(put(ev, LO.editNeed(ev, GE.id, { time: '17:00', req: 15 }, at())).labourPlan.needs.find(x => x.id === GE.id).time === '17:00', 'its time and how many may change');
    throws(() => LO.removeNeed(ev, GE.id), /call it off/, 'a need with work cannot be removed');
    const off = put(ev, LO.cancelNeed(ev, GE.id, 'called off late', at()));
    ok(JSON.stringify(LO.applyDatedAttendance(off, [], off).rows.find(r => r.id === 'g').counts) === JSON.stringify(row('g').counts), 'S-A: calling off a need after the work changes no total');
    throws(() => LO.restoreNeed(put(off, LO.addNeed(off, { role: GHATI, date: prev, shift: 'e' }, mk, at())), GE.id, at()), /planned again/, 'bringing it back onto a slot planned again is refused');

    // Packages (register B and C)
    const withPk = put(ev, LO.setAttendance(ev, [{ need: BE.id, row: 'pk', n: 5 }, { need: BM.id, row: 'pk', n: 5 }, { need: BM.id, row: 'pb', n: 2 }], mk, at()));
    throws(() => LO.setPackage(withPk, { row: 'pk', covers: [{ need: BE.id, row: 'pk' }] }, mk, at()), /by-order line/, 'register B: the price must be a by-order line');
    throws(() => LO.setPackage(withPk, { row: 'pz', covers: [{ need: BE.id, row: 'pk' }] }, mk, at()), /agreed price/, 'register B: a price line with no charge is refused');
    throws(() => LO.setPackage(withPk, { row: 'pj', covers: [{ need: BM.id, row: 'pb' }] }, mk, at()), /own contractor/, 'register B: it covers only its own contractor\'s lines');
    throws(() => LO.setPackage(withPk, { row: 'pj', covers: [{ need: GE.id, row: 'pk' }] }, mk, at()), /worker type/, 'a covered line must match the shift\'s worker type');
    throws(() => LO.setPackage(withPk, { row: 'pj', covers: [] }, mk, at()), /Choose the shifts/, 'a package must cover something');
    const pk = LO.setPackage(withPk, { row: 'pj', covers: [{ need: BE.id, row: 'pk' }, { need: BM.id, row: 'pk' }], incl: ['travel', 'bogus'] }, mk, at());
    const evP = put(withPk, pk);
    ok(evP.labourPlan.pkgs.length === 1 && JSON.stringify(evP.labourPlan.pkgs[0].incl) === '["travel"]' && LO.pkgPriceRow(evP.labourPlan, 'pj'), 'a valid package covers two dates of its contractor\'s line');
    const twin = { ...evP, labour: { ...evP.labour, rows: [...evP.labour.rows, { id: 'pj2', role: BOYS, job: true, people: 1, rate: 500, venId: 'kp' }] } };
    throws(() => LO.setPackage(twin, { row: 'pj2', covers: [{ need: BM.id, row: 'pk' }] }, mk, at()), /already covered/, 'register C: one shift on one line in two packages is refused');
    throws(() => LO.setPackage(twin, { row: 'pj', covers: [{ need: BM.id, row: 'pk' }] }, mk, at()), /another package/, 'one price line belongs to one package');
    throws(() => LO.correctContractor(evP, 'pk', 'kx'), /in a package/, 'a packaged line\'s contractor is changed through its package');
    ok(put(evP, LO.removePackage(evP, pk.pkgId)).labourPlan.pkgs.length === 0, 'a package can be removed');
    throws(() => LO.removeNeed(evP, BE.id), /call it off/, 'a need in a package cannot be removed');

    // Register E: Correct contractor
    const exp = [{ id: 'x1', evId: 'U', cat: 'Labour', head: GHATI, venId: 'ka', amt: 15400, pay: 'credit' }, { id: 'x2', evId: 'U', cat: 'Labour', head: ROJIYA, venId: 'kb', amt: 5850, pay: 'credit' }];
    const evE = { ...ev, labour: { ...ev.labour, expIds: { [`Labour|${GHATI}|ka`]: 'x1', [`Labour|${ROJIYA}|kb`]: 'x2' } } };
    const unpaid = exp.map(x => ({ x, left: x.amt }));
    ok(LO.contractorLocked(evE, exp, 'g') !== '', 'a line with attendance is locked against a plain contractor change');
    const chk = LO.correctContractorCheck(evE, exp, unpaid, 'g', 'kx');
    ok(chk.ok && chk.touched.length === 1 && chk.touched[0].mode === 'move', 'an unpaid expense fed by this line only moves with it');
    ok(!LO.correctContractorCheck(evE, [{ ...exp[0], pay: 'paid' }, exp[1]], unpaid, 'g', 'kx').ok, 'a paid expense refuses the correction');
    ok(!LO.correctContractorCheck(evE, exp, [{ x: exp[0], left: 100 }, unpaid[1]], 'g', 'kx').ok, 'a part-paid expense refuses the correction');
    ok(!LO.correctContractorCheck(evE, [{ ...exp[0], split: { id: 's', total: 20000 } }, exp[1]], unpaid, 'g', 'kx').ok, 'a shared bill refuses the correction');
    ok(/same contractor|right contractor/i.test(LO.correctContractorCheck(evE, exp, unpaid, 'g', 'ka').reason), 'the same contractor is not a correction');
    const cc = LO.correctContractor(evE, 'g', 'kx');
    ok(cc.rows.find(r => r.id === 'g').venId === 'kx' && cc.labourPlan.dated.g.venId === 'kx' && cc.rows.filter(r => r.id !== 'g').every((r, i) => r === evE.labour.rows.filter(x => x.id !== 'g')[i]), 'the line and its dated record follow; no other line changes');
    ok(cc.labourPlan.att.filter(x => x.row === 'g').length === LO.planOf(evE).att.filter(x => x.row === 'g').length, 'its attendance stays on the same line');

    // One authoritative expense key (consolidation): every existing key shape
    ok(LO.labExpKey({ role: GHATI }) === `Labour|${GHATI}`, 'key: a plain line (no contractor) is cat|head');
    ok(LO.labExpKey({ role: GHATI, venId: 'ka' }) === `Labour|${GHATI}|ka`, 'key: per contractor');
    ok(LO.labExpKey({ id: 'c1', role: GHATI, job: true, venId: 'ka' }) === `Labour|${GHATI}|ka|c1`, 'key: a cook line by order is its own expense');
    ok(LO.labExpKey({ kind: 'x', extra: 'travel', venId: 'kb' }) === 'Operations|Transport – वाहतूक|kb' && LO.labBaseKey({ kind: 'x', extra: 'fee' }) === 'Labour|Contractor Fee – मुकादमगिरी', 'key: extras');

    // K: one contractor's order with several dates and shifts, the same line on several dates, never merged
    const kLines = [
      { kind: 'shift', src: 'g', role: GHATI, date: prev, shift: 'e', time: '16:00', qty: 6 }, { kind: 'shift', src: 'g', role: GHATI, date: prev, shift: 'n', time: '22:00', qty: 8 },
      { kind: 'shift', src: 'g', role: GHATI, date: EV_DATE, shift: 'm', time: '05:00', qty: 8 }, { kind: 'shift', src: 't', role: BOYS, date: EV_DATE, shift: 'm', time: '08:00', qty: 20 }];
    let o = put(base, LO.saveOrderDraft(base, { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: kLines }, mk, at()));
    const ls = LO.ordersOf(o)[0].draft.lines;
    ok(ls.length === 4 && new Set(ls.map(l => l.need)).size === 4, 'K: four lines, each on its own need (day + shift)');
    ok(LO.planOf(o).needs.filter(x => x.role === GHATI).map(x => `${x.date}|${x.shift}`).sort().join(' ') === `${prev}|e ${prev}|n ${EV_DATE}|m`, 'K: the same worker type on two dates and three shifts');
    const again = LO.saveOrderDraft(o, { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: kLines }, mk, at());
    ok(again.labourOrders[0].draft.lines.map(l => l.id).join() === ls.map(l => l.id).join() && again.labourOrders[0].log.length === LO.ordersOf(o)[0].log.length, 'K: saving it again keeps every line identity and logs nothing new');
    return out;
  }, { GHATI, ROJIYA, BOYS, EV_DATE });
  for (const [pass, m] of unit) await test(m, async () => assert.ok(pass, m));
  await test('consolidation: the app uses the module\'s labExpKey (one authoritative function)', async () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
    assert.match(src, /const labExpKey = LO\.labExpKey;/); assert.match(src, /const labBaseKey = LO\.labBaseKey;/);
    assert.doesNotMatch(src, /const labExpKey = r =>/);
  });

  /* ───────── Part 2: the real screens ───────── */
  const view = async v => { await p.locator(`#lab-view [data-lab-view="${v}"]`).click(); await p.waitForTimeout(150); };
  const openSheet = async () => { await p.reload(); await p.waitForSelector('#kpi .card'); await p.locator('#n-events:visible').click();
    await p.locator('#ev-list [data-action="evdetail"][data-id="E"]:visible').click(); await p.waitForSelector('#tab-evdetail .detail-name');
    await openLabourSheet(p); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300); };
  const stored = async () => (await dump()).events.find(e => e.id === 'E');
  const byKey = async () => { const d = await dump(), m = {}; for (const x of d.expenses.filter(x => x.evId === 'E')) { const k = `${x.cat}|${x.head}|${x.venId || ''}`; m[k] = (m[k] || 0) + x.amt; } return { m, d }; };
  const untouched = d => ({ other: d.expenses.filter(x => x.evId !== 'E'), vPays: d.vPays, cPays: d.cPays, otherEv: d.events.filter(e => e.id !== 'E').map(({ _rev, ...e }) => e) });
  const settle = () => p.waitForFunction(() => !document.querySelector('#btn-save-lab')?.disabled).then(() => p.waitForTimeout(250));
  const ask = async label => { await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: label }).first().click(); await p.waitForTimeout(450); };
  const ids = {};   // need key → stored id
  const base = untouched(await dump());

  await test('requirement 12: an event with no plan opens on Costs, the 6.4.0 quick sheet', async () => {
    await openSheet();
    assert.equal(await p.locator('#lab-view [data-lab-view="costs"]').getAttribute('aria-pressed'), 'true');
    assert.ok(await p.locator('#lab-rows').isVisible()); assert.ok(await p.locator('#btn-lab-add').isVisible());
  });
  await test('Plan: the owner types each worker type, day and shift; each is saved by itself', async () => {
    await view('plan');
    for (const [k, [role, date, shift, time, req, late]] of Object.entries(NEEDS)) {
      await p.evaluate(() => { document.querySelector('#lab-add-need').open = true; });
      await p.selectOption('#ln-role', role); await p.fill('#ln-date', date); await p.selectOption('#ln-shift', shift);
      await p.fill('#ln-time', time); await p.fill('#ln-req', String(req)); if (late) await p.check('#ln-ends');
      await p.locator('[data-ln-act="add"]').click(); await settle();
      const n = (await stored()).labourPlan.needs.find(x => x.role === role && x.date === date && x.shift === shift);
      assert.ok(n, k); assert.equal(n.req, req); assert.equal(n.ends, late ? 'next' : 'same'); ids[k] = n.id;
    }
    assert.equal((await stored()).labourPlan.needs.length, 7);
    assert.match(await p.locator('#lab-v-plan').innerText(), /ends after midnight/);
  });
  await test('Plan: a duplicate day and shift is refused on screen and nothing is saved', async () => {
    const before = (await stored()).labourPlan;
    await p.evaluate(() => { document.querySelector('#lab-add-need').open = true; });
    await p.selectOption('#ln-role', GHATI); await p.fill('#ln-date', '2026-12-12'); await p.selectOption('#ln-shift', 'e');
    await p.locator('[data-ln-act="add"]').click(); await p.waitForTimeout(300);
    assert.match(await p.locator('#lab-err').innerText(), /already planned/);
    assert.deepEqual((await stored()).labourPlan, before);
  });
  await test('Costs: the operator types each shift line’s rate on the normal Costs screen (nothing saved until Save)', async () => {
    await view('costs');
    const rows = (await stored()).labour.rows;
    for (const [id, rate] of Object.entries(RATES)) { const i = rows.findIndex(r => r.id === id);
      await p.locator(`[data-lab-open="${i}"]`).click(); await p.waitForTimeout(100);
      await p.locator(`[data-lab="${i}"] [data-k="rate"]`).fill(String(rate)); }
    assert.ok((await stored()).labour.rows.filter(r => r.id in RATES).every(r => !(r.rate > 0)), 'typed, not saved yet');
    assert.equal((await dump()).expenses.filter(x => x.evId === 'E').length, 0);
  });
  await test('Attendance: by day, shift, contractor and line; a new line for the package contractor; Save makes the ₹68,650', async () => {
    await view('att');
    await p.locator(`[data-att-line="${BOYS}"]`).first().click(); await p.waitForTimeout(150);
    await p.locator('[data-att-ven]').first().selectOption('kp'); await p.waitForTimeout(150);
    const pkRow = await p.evaluate(() => [...document.querySelectorAll('[data-att-k]')].map(x => x.dataset.attK.split('|')[1]).find(r => !['GE', 'GN', 'RJ', 'B1', 'B2', 'G3'].includes(r)));
    ids.PK = pkRow;
    for (const [row, need, n] of ATT) await p.fill(`[data-att-k="${ids[need]}|${row === 'PK' ? pkRow : row}"]`, String(n));
    await p.locator('#btn-save-lab').click(); await settle();
    const ev = await stored();
    assert.equal(ev.labourPlan.att.length, 12);
    for (const [id, rate] of Object.entries(RATES)) assert.equal(ev.labour.rows.find(r => r.id === id).rate, rate, id + ': the typed rate is saved');
    for (const [row, c] of Object.entries(COUNTS)) assert.deepEqual(ev.labour.rows.find(r => r.id === (row === 'PK' ? pkRow : row)).counts, c, row);
    const { m, d } = await byKey();
    assert.deepEqual(m, EXP);
    assert.equal(d.expenses.filter(x => x.evId === 'E').reduce((s, x) => s + Math.round(x.amt * 100), 0), TOTAL_PAISE, '₹68,650 in whole paise');
    assert.ok(d.expenses.filter(x => x.evId === 'E').every(x => x.date === EV_DATE), 'scenario 14: every cost is on the event, dated the event day');
    assert.match(d.expenses.find(x => x.venId === 'ka' && x.head === GHATI).notes, /12 Dec 2026 Evening 6.*13 Dec 2026 Morning 8|Evening 6/, 'scenario 12: the dates are listed in the note');
    assert.deepEqual(untouched(d), base, 'other events, payments and dues unchanged');
    assert.ok(await p.locator('#lab-modal.active').isVisible(), 'the workspace stays open');
  });
  await test('register A, scenario 8: the explicit 0 survives the save, a reload and a backup restore', async () => {
    let ev = await stored();
    assert.ok(ev.labourPlan.att.some(a => a.row === 'RJ' && a.need === ids.RN13 && a.n === 0));
    const d = await dump();
    await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, d);
    await openSheet();
    assert.equal(await p.locator('#lab-view [data-lab-view="att"]').getAttribute('aria-pressed'), 'true', 'with a plan it opens on Attendance');
    assert.equal(await p.inputValue(`[data-att-k="${ids.RN13}|RJ"]`), '0', 'shown as 0, not blank');
    ev = await stored(); assert.ok(ev.labourPlan.att.some(a => a.row === 'RJ' && a.need === ids.RN13 && a.n === 0));
  });
  await test('Costs: a dated line\'s shift totals are read-only there; its contractor is locked behind Correct contractor', async () => {
    await view('costs');
    const i = (await stored()).labour.rows.findIndex(r => r.id === 'GE');
    await p.locator(`[data-lab-open="${i}"]`).click(); await p.waitForTimeout(150);
    assert.ok(await p.locator(`[data-lab="${i}"] [data-k="c-e"]`).isDisabled());
    assert.equal(await p.locator(`[data-lab="${i}"] [data-k="venId"]`).count(), 0);
    assert.ok(await p.locator(`[data-lab-cc="${i}"]`).isVisible());
  });
  await test('scenario 10, register B: the package is made from its price line on screen; money unchanged', async () => {
    const before = (await byKey()).m;
    const i = (await stored()).labour.rows.findIndex(r => r.id === 'PJ');
    await p.locator(`[data-lab-open="${i}"]`).click(); await p.waitForTimeout(150);
    await p.locator(`[data-lab-pkg="${i}"]`).click(); await p.waitForSelector('#ask-modal.active');
    assert.equal(await p.locator('#lab-pkg-list [data-pk]').count(), 2, 'only the package contractor\'s own Boys line, on its two shifts');
    for (const b of await p.locator('#lab-pkg-list [data-pk]').all()) await b.check();
    await p.check('#lab-pkg-travel'); await ask('Save package'); await settle();
    const pk = (await stored()).labourPlan.pkgs;
    assert.equal(pk.length, 1); assert.equal(pk[0].row, 'PJ'); assert.equal(pk[0].covers.length, 2); assert.deepEqual(pk[0].incl, ['travel']);
    assert.deepEqual((await byKey()).m, before);
    const items = await p.evaluate(async ev => (await import('./labour-orders.js')).labourCostCheck(ev, [], new Date(2026, 11, 20)).items.map(i => i.key), await stored());
    assert.deepEqual(items.filter(k => /^(rate|pkgrate|pkgincl|pkgover):/.test(k)), [], 'no missing rate for the package workers, no double charge');
  });
  await test('item 9: changing the package (one shift less, then removed, then made again) never moves or changes a cost', async () => {
    const d0 = await dump(), ids0 = d0.expenses.map(x => [x.id, x.evId, x.venId, x.amt]).sort();
    const i = (await stored()).labour.rows.findIndex(r => r.id === 'PJ');
    const pkgDo = async (fn, label) => { if (!(await p.locator(`[data-lab-pkg="${i}"]`).isVisible())) await p.locator(`[data-lab-open="${i}"]`).click();
      await p.locator(`[data-lab-pkg="${i}"]`).click(); await p.waitForSelector('#ask-modal.active'); await fn(); await ask(label); await settle(); };
    await pkgDo(() => p.locator('#lab-pkg-list [data-pk]').first().uncheck(), 'Save package');
    assert.equal((await stored()).labourPlan.pkgs[0].covers.length, 1);
    await pkgDo(async () => {}, 'Not a package');
    assert.equal((await stored()).labourPlan.pkgs.length, 0);
    await pkgDo(async () => { for (const b of await p.locator('#lab-pkg-list [data-pk]').all()) await b.check(); await p.check('#lab-pkg-travel'); }, 'Save package');
    assert.equal((await stored()).labourPlan.pkgs[0].covers.length, 2);
    const d1 = await dump();
    assert.deepEqual(d1.expenses.map(x => [x.id, x.evId, x.venId, x.amt]).sort(), ids0, 'same expenses, same event, same contractor, same amount');
    assert.deepEqual((await byKey()).m, EXP);
  });
  await test('scenario 16: repeated saves keep the same expense ids and amounts', async () => {
    const first = await byKey(); const xs = first.d.expenses.map(x => x.id).sort();
    for (let k = 0; k < 2; k++) { await openSheet(); await p.locator('#btn-save-lab').click(); await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(200); }
    const again = await byKey(); assert.deepEqual(again.m, EXP); assert.deepEqual(again.d.expenses.map(x => x.id).sort(), xs);
    assert.equal((await stored()).labourPlan.att.length, 12);
  });
  await test('§15.16 atomicity: a forced failure inside the transaction changes nothing and keeps what was typed', async () => {
    await openSheet();
    // Another window changes one of this event's expenses: the save's checked transaction must refuse as a whole
    await p.evaluate(async () => { const db = await import('./db.js'); const x = (await db.getAll('expenses')).find(e => e.evId === 'E' && e.head.startsWith('Ghati') && e.venId === 'ka');
      const { _rev, ...r } = x; await db.putChecked('expenses', { ...r, notes: r.notes + ' (edited elsewhere)' }, x); });
    const before = await dump();
    await p.fill(`[data-att-k="${ids.GE12}|GE"]`, '7'); await p.locator('#btn-save-lab').click(); await settle();
    const after = await dump();
    assert.deepEqual(after.events, before.events, 'attendance, counts and the plan unchanged');
    assert.deepEqual(after.expenses, before.expenses, 'no expense changed');
    assert.equal(await p.inputValue(`[data-att-k="${ids.GE12}|GE"]`), '7', 'what was typed is kept');
  });
  await test('register E: Correct contractor moves the line, its attendance and its unpaid expense in one save; nothing else changes', async () => {
    await openSheet(); await view('costs');
    const ev0 = await stored(), d0 = await dump(), i = ev0.labour.rows.findIndex(r => r.id === 'B2');
    const xid = ev0.labour.expIds[`Labour|${BOYS}|kc`];
    await p.locator(`[data-lab-open="${i}"]`).click(); await p.waitForTimeout(150);
    await p.locator(`[data-lab-cc="${i}"]`).click(); await p.waitForSelector('#ask-modal.active');
    await p.selectOption('#lab-cc-ven', 'kx'); await ask('Correct'); await settle();
    const ev = await stored(), d = await dump();
    assert.equal(ev.labour.rows.find(r => r.id === 'B2').venId, 'kx');
    assert.equal(ev.labourPlan.dated.B2.venId, 'kx');
    assert.deepEqual(ev.labourPlan.att, ev0.labourPlan.att, 'attendance unchanged');
    const x = d.expenses.find(e => e.id === xid);
    assert.deepEqual([x.venId, x.amt, x.head, x.pay], ['kx', 1200, BOYS, 'credit'], 'the same expense, now owed to the right contractor');
    assert.equal(ev.labour.expIds[`Labour|${BOYS}|kx`], xid); assert.equal(ev.labour.expIds[`Labour|${BOYS}|kc`], undefined);
    const rest = xs => xs.filter(e => e.id !== xid).map(e => [e.id, e.evId, e.cat, e.head, e.venId, e.amt, e.pay, e.mode, e.split || null]).sort();   // the sheet save rewrites its own notes
    assert.deepEqual(rest(d.expenses), rest(d0.expenses), 'every other expense unchanged');
    assert.equal(d.expenses.filter(x => x.evId === 'E').reduce((s, x) => s + Math.round(x.amt * 100), 0), TOTAL_PAISE);
    assert.deepEqual(untouched(d), untouched(d0));
  });
  await test('register E: Correct contractor is refused when the expense is paid; nothing changes', async () => {
    await p.evaluate(async () => { const db = await import('./db.js'); const x = (await db.getAll('expenses')).find(e => e.evId === 'E' && e.head.startsWith('Rojiya'));
      const { _rev, ...r } = x; await db.putChecked('expenses', { ...r, pay: 'paid', mode: 'Cash – रोख', dueDate: '' }, x); });
    await openSheet(); await view('costs');
    const d0 = await dump(), i = (await stored()).labour.rows.findIndex(r => r.id === 'RJ');
    await p.locator(`[data-lab-open="${i}"]`).click(); await p.waitForTimeout(150);
    await p.locator(`[data-lab-cc="${i}"]`).click(); await p.waitForSelector('#ask-modal.active');
    await p.selectOption('#lab-cc-ven', 'kx'); await ask('Correct'); await p.waitForTimeout(300);
    assert.match(await p.locator('#lab-err').innerText(), /already paid/);
    const d1 = await dump(); delete d1.exportedAt; delete d0.exportedAt; assert.deepEqual(d1, d0);
  });
  await test('scenario 13: a contractor bill shared with another event stays within the bill after attendance is saved again', async () => {
    // Share the Ghati (ka) bill ₹16,200: ₹4,000 on the other event
    await p.evaluate(async () => { const db = await import('./db.js'); const x = (await db.getAll('expenses')).find(e => e.evId === 'E' && e.head.startsWith('Ghati') && e.venId === 'ka');
      const split = { id: 'SP1', total: x.amt }; const { _rev, ...r } = x;
      await db.putChecked('expenses', { ...r, amt: x.amt - 4000, split }, x);
      await db.putOne('expenses', { id: 'SP-o', evId: 'E2', cat: x.cat, head: x.head, amt: 4000, date: '2026-12-20', pay: 'credit', venId: 'ka', billIds: [], split, notes: 'shared part' }); });
    await openSheet();
    await p.fill(`[data-att-k="${ids.GE12}|GE"]`, '7'); await p.locator('#btn-save-lab').click(); await settle();
    const d = await dump(), parts = d.expenses.filter(x => x.split?.id === 'SP1');
    assert.equal(parts.length, 2); assert.equal(parts.reduce((s, x) => s + x.amt, 0), 16200 + 700, 'the parts add up to the new bill (one more worker × ₹700)');
    assert.equal(parts.find(x => x.evId === 'E2').amt, 4000, 'the other event keeps its part');
  });
  await test('scenario 17 and S-A: cancelling the order and calling off a need after the work changes no money', async () => {
    const d0 = await dump(), m0 = (await byKey()).m;
    await p.evaluate(async () => { const db = await import('./db.js'), LO = await import('./labour-orders.js'); const ev = (await db.getAll('events')).find(e => e.id === 'E');
      const n = ev.labourPlan.needs.find(x => x.role.startsWith('Boys') && x.shift === 'm'); const out = LO.cancelNeed(ev, n.id, 'called off late', new Date().toISOString());
      const { _rev, ...r } = ev; await db.putChecked('events', { ...r, labourPlan: out.labourPlan }, ev); });
    await openSheet(); await p.locator('#btn-save-lab').click(); await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(200);
    assert.deepEqual((await byKey()).m, m0);
    assert.deepEqual(untouched(await dump()).vPays, untouched(d0).vPays);
  });
  await test('scenario 6: a contractor who sent fewer than confirmed is charged for who came', async () => {
    const r = await p.evaluate(async () => { const LO = await import('./labour-orders.js'), db = await import('./db.js'); const ev = (await db.getAll('events')).find(e => e.id === 'E');
      const need = ev.labourPlan.needs.find(x => x.role.startsWith('Boys') && x.shift === 'm'); return LO.needReadiness(ev, need, null); });
    assert.equal(r.actual, 25, 'Boys morning: 18 + 2 + 5 came'); assert.equal(r.required, 20);
    assert.equal((await byKey()).m[`Labour|${BOYS}|ka`], 18 * 600, 'only the 18 who came are charged');
  });
  await test('Orders: the contractors are listed and the order sheet opens on top; K: one order holds two days for one line', async () => {
    await openSheet(); await view('orders');
    assert.match(await p.locator('#lab-v-orders').innerText(), /Sample Contractor ka/);
    await p.locator('#lab-v-orders [data-action="lab-send"][data-id="ka"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(250);
    await p.selectOption('#lo-s-GE', 'e'); await p.fill('#lo-d-GE', '2026-12-12'); await p.fill('#lo-q-GE', '6'); await p.fill('#lo-t-GE', '16:00');
    await p.locator('[data-action="lo-add-day"][data-id="GE"]').click(); await p.waitForTimeout(150);
    const k2 = await p.evaluate(() => [...document.querySelectorAll('[id^="lo-q-GE#"]')].map(x => x.id.slice(5))[0]);
    await p.fill(`[id="lo-d-${k2}"]`, EV_DATE); await p.selectOption(`[id="lo-s-${k2}"]`, 'm'); await p.fill(`[id="lo-q-${k2}"]`, '8'); await p.fill(`[id="lo-t-${k2}"]`, '05:00');
    // Next-day work: the same Ghati line on a third day, loading after midnight
    await p.locator(`[data-action="lo-add-day"][data-id="${k2}"]`).click(); await p.waitForTimeout(150);
    const k3 = await p.evaluate(k2 => [...document.querySelectorAll('[id^="lo-q-GE#"]')].map(x => x.id.slice(5)).find(k => k !== k2), k2);
    assert.equal(await p.inputValue(`[id="lo-d-${k3}"]`), '2026-12-14', '+ Another day starts on the next day');
    await p.selectOption(`[id="lo-s-${k3}"]`, 'l'); await p.fill(`[id="lo-q-${k3}"]`, '4'); await p.fill(`[id="lo-t-${k3}"]`, '00:30');
    // The contractor's other lines, each on its own day and shift; the night is the planned overnight shift
    await p.fill('#lo-d-GN', '2026-12-12'); await p.selectOption('#lo-s-GN', 'n'); await p.fill('#lo-q-GN', '8'); await p.fill('#lo-t-GN', '22:00');
    await p.fill('#lo-d-B1', EV_DATE); await p.selectOption('#lo-s-B1', 'm'); await p.fill('#lo-q-B1', '18'); await p.fill('#lo-t-B1', '08:00');
    await p.waitForTimeout(150);
    // Item 8 (CTO Stage 3 review): each working date heads its own lines; each line says worker type, how many, shift and reporting time
    const msg = await p.locator('#lo-text').inputValue();
    const block = day => { const i = msg.indexOf(day); assert.ok(i >= 0, day + ' heads its lines'); const rest = msg.slice(i + day.length); const j = rest.search(/\n(\w{3}, \d{2} \w{3}:|\n)/); return rest.slice(0, j < 0 ? undefined : j); };
    const d12 = block('Sat, 12 Dec:'), d13 = block('Sun, 13 Dec:'), d14 = block('Mon, 14 Dec:');
    assert.match(d12, /Ghati – 6 \(Evening, report 4:00 PM\)/i); assert.match(d12, /Ghati – 8 \(Night, report 10:00 PM, ends after midnight\)/i);
    assert.match(d13, /Ghati – 8 \(Morning, report 5:00 AM\)/i); assert.match(d13, /Boys – 18 \(Morning, report 8:00 AM\)/i);
    assert.match(d14, /Ghati – 4 \(Loading, report 12:30 AM\)/i);
    assert.doesNotMatch(d12 + d14, /Boys/); assert.doesNotMatch(msg, /\nDate:/, 'no single date line when there are several days');
    await p.locator('#lo-wa').click(); await p.waitForTimeout(500);
    assert.equal((await p.evaluate(() => [...document.querySelectorAll('#lo-modal [aria-invalid="true"], #lo-modal .field-error:not([hidden])')].map(e => e.id + ':' + (e.textContent || e.value)))).join(), '');
    assert.equal(await p.locator('#lo-err').isVisible() ? await p.locator('#lo-err').innerText() : '', '', 'saved without an error');
    await p.waitForSelector('#ask-modal.active'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    const evO = await stored(), o = evO.labourOrders.find(x => x.venId === 'ka'), nd = id => evO.labourPlan.needs.find(n => n.id === id);
    const ge = o.draft.lines.filter(l => l.src === 'GE').map(l => ({ ...l, date: nd(l.need).date, shift: nd(l.need).shift }));
    assert.equal(ge.length, 3, 'three lines for the same sheet line'); assert.equal(new Set(ge.map(l => l.need)).size, 3);
    assert.deepEqual(ge.map(l => [l.date, l.shift, l.qty, l.time]).sort(), [['2026-12-12', 'e', 6, '16:00'], [EV_DATE, 'm', 8, '05:00'], ['2026-12-14', 'l', 4, '00:30']]);
    assert.ok(ge.filter(l => l.date !== '2026-12-14').every(l => Object.values(ids).includes(l.need)), 'the order lines use the planned needs, not new ones');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    assert.ok(await p.locator('#lab-modal.active').isVisible(), 'back on the workspace');
  });
  await test('scenario 17, item 9: cancelling the contractor\'s order after the work keeps every cost on its event and contractor', async () => {
    const d0 = await dump(), x0 = d0.expenses.map(x => [x.id, x.evId, x.venId, x.amt]).sort();
    await p.evaluate(async () => { const db = await import('./db.js'), LO = await import('./labour-orders.js'); const ev = (await db.getAll('events')).find(e => e.id === 'E');
      // The order was saved and its message prepared on screen; it is copied and marked sent, then cancelled after the work
      const now = () => new Date().toISOString(), o = ev.labourOrders.find(x => x.venId === 'ka'), v = o.messages.at(-1).v;
      let e = { ...ev, labourOrders: LO.exposeMessage(ev, o.id, v, 'copied', now()).labourOrders };
      e = { ...e, labourOrders: LO.markSent(e, o.id, v, now()).labourOrders };
      e = { ...e, labourOrders: LO.cancelOrder(e, o.id, 'event changed', now()).labourOrders };
      const { _rev, ...r } = e; await db.putChecked('events', r, ev); });
    assert.ok((await stored()).labourOrders.find(x => x.venId === 'ka').cancel, 'the order is cancelled');
    await openSheet(); await p.locator('#btn-save-lab').click(); await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(200);
    const d1 = await dump();
    assert.deepEqual(d1.expenses.map(x => [x.id, x.evId, x.venId, x.amt]).sort(), x0);
    assert.deepEqual((await stored()).labourPlan.att, d0.events.find(e => e.id === 'E').labourPlan.att, 'attendance kept');
  });
  await test('scenario 18: a backup and restore keeps the plan, attendance, packages and every amount', async () => {
    const d = await dump(), m = (await byKey()).m;
    await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, d);
    const d2 = await dump();
    assert.deepEqual(d2.events.map(({ _rev, ...e }) => e), d.events.map(({ _rev, ...e }) => e)); assert.deepEqual((await byKey()).m, m);
  });
  await test('the workspace fits a 360px phone', async () => {
    await p.setViewportSize({ width: 360, height: 780 }); await openSheet();
    for (const v of ['plan', 'orders', 'att', 'costs']) { await view(v);
      const over = await p.evaluate(() => [...document.querySelectorAll('#lab-modal .sheet *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className).slice(0, 3));
      assert.deepEqual(over, [], v); }
  });
  await test('no page errors', async () => assert.deepEqual(errors, []));
  await browser.close();
  console.log(failed ? 'labour stage 3 FAIL' : 'labour stage 3: plan, attendance by day, packages, Correct contractor, multi-date orders PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('labour stage 3 FAIL'); process.exitCode = 1; });
