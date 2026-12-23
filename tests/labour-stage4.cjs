// v6.5.0 Stage 4 (CTO Stage 3 sign-off): readiness before the event, financial completeness after it, and labour joined
// into the existing reconciliation. Fixed clock (Asia/Kolkata) for the 48 h / 24 h warnings, previous-day preparation,
// an overnight shift and next-day loading. Synthetic data only, a fresh browser profile, the isolated local test server.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const openLabourSheet = require('./open-labour-sheet.cjs');
const assert = require('node:assert/strict');

const GHATI = 'Ghati – घाटी', BOYS = 'Boys – बॉईज';
const IST = s => new Date(s + '+05:30');
const T1 = IST('2026-12-10T12:00:00'), T2 = IST('2026-12-10T15:00:00'), T3 = IST('2026-12-11T15:00:00'), T4 = IST('2026-12-13T01:00:00');
const R = (id, role, venId, rate, counts = {}) => ({ id, role, venId, rate, counts });
const ev = (id, date, labour, extra = {}) => ({ id, name: 'Sample ' + id, date, venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 100000, guests: 200, photoIds: [], meals: ['dinner'], labour, ...extra });
const x = (id, evId, cat, head, amt, more = {}) => ({ id, evId, cat, head, amt, date: '2026-12-05', pay: 'credit', billIds: [], notes: 'Sample', ...more });
const DATA = { version: 'ffv2', photos: [], vPays: [], cPays: [],
  vendors: ['ka', 'kb', 'kc', 'kd'].map((id, i) => ({ id, name: 'Sample Contractor ' + id, cat: 'Labour', phone: '900000040' + i })),
  expenses: [x('FD', 'F1', 'Raw Material', 'Grocery – किराणा', 20000, { pay: 'paid', mode: 'Cash – रोख' }), x('ML', 'F1', 'Raw Material', 'Vegetable – भाजी', 1800, { pay: 'paid', mode: 'Cash – रोख' }),
    x('QX', 'Q', 'Raw Material', 'Grocery – किराणा', 9000, { pay: 'paid', mode: 'Cash – रोख' }), x('Q2X', 'Q2', 'Raw Material', 'Grocery – किराणा', 5000, { pay: 'paid', mode: 'Cash – रोख' })],
  events: [
    // A quick 6.4.0 sheet: no plan, no orders. It stays simple and is never newly blocked.
    ev('Q', '2026-12-04', { mode: '', expIds: {}, rows: [R('QB', BOYS, 'ka', 500, { m: 3 })] }),
    // Another event of the same type, to see which reconciled event its usual costs come from
    ev('Q2', '2026-12-20', { mode: '', expIds: {}, rows: [] })] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Kolkata' });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; let cur = ''; p.on('pageerror', e => errors.push(cur + ': ' + e.message));
  let failed = 0;
  const test = async (name, fn) => { cur = name; try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; delete d.exportedAt; return d; });
  const stored = async id => (await dump()).events.find(e => e.id === id);
  const at = async t => { await p.clock.setFixedTime(t); };
  await at(T2);
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  // R1: a dinner on 13 Dec with preparation the day before, an overnight shift and loading after midnight (built with the module)
  // F1: a held event (5 Dec) with attendance, a package, transport and other work, to check the costs of
  const built = await p.evaluate(async ({ GHATI, BOYS }) => {
    const LO = await import('./labour-orders.js');
    let n = 0; const mk = pre => `${pre}${++n}`; let t = 0; const at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const R = (id, role, venId, rate) => ({ id, role, venId, rate, counts: {} });
    const make = (e) => { let cur = e;
      const put = r => { cur = { ...cur, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}), ...(r.rows ? { labour: { ...cur.labour, rows: r.rows } } : {}), ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}) }; return r; };
      const need = (role, date, shift) => cur.labourPlan.needs.find(x => x.role === role && x.date === date && x.shift === shift).id;
      const send = (venId, lines, reply) => { const r = put(LO.saveOrderDraft(cur, { venId, lang: 'en', note: '', rates: false, ingr: false, lines }, mk, at()));
        const v = put(LO.prepareMessage(cur, r.orderId, 'Namaste! Labour order: sample', at())).v;
        put(LO.exposeMessage(cur, r.orderId, v, 'opened', at())); put(LO.markSent(cur, r.orderId, v, at()));
        if (reply) for (const l of LO.ordersOf(cur).find(o => o.id === r.orderId).draft.lines) put(LO.recordReply(cur, r.orderId, l.id, { k: 'confirmed', to: reply }, at()));
        return r.orderId; };
      return { put, need, send, get: () => cur }; };
    const base = { name: 'Sample R1', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 300000, guests: 300, photoIds: [], meals: ['dinner'] };
    // ── R1 ──
    const r = make({ ...base, id: 'R1', date: '2026-12-13', labour: { mode: '', expIds: {}, rows: [R('RG', GHATI, 'ka', 700), R('RB', BOYS, 'kb', 600), R('RL', GHATI, 'kc', 700), R('RD', GHATI, 'kd', 700)] } });
    r.put(LO.addNeed(r.get(), { role: GHATI, date: '2026-12-12', shift: 'e', time: '16:00', req: 6 }, mk, at()));                 // the day before
    r.put(LO.addNeed(r.get(), { role: GHATI, date: '2026-12-12', shift: 'n', time: '22:00', ends: 'next', req: 8 }, mk, at()));   // overnight
    r.put(LO.addNeed(r.get(), { role: BOYS, date: '2026-12-13', shift: 'e', time: '15:00', req: 20 }, mk, at()));
    r.put(LO.addNeed(r.get(), { role: GHATI, date: '2026-12-14', shift: 'l', time: '00:30', req: 4 }, mk, at()));                 // loading after midnight
    r.put(LO.addNeed(r.get(), { role: BOYS, date: '2026-12-13', shift: 'm', time: '', req: null }, mk, at()));                    // not decided
    const RN = { N1: r.need(GHATI, '2026-12-12', 'e'), N2: r.need(GHATI, '2026-12-12', 'n'), N3: r.need(BOYS, '2026-12-13', 'e'), N4: r.need(GHATI, '2026-12-14', 'l'), N5: r.need(BOYS, '2026-12-13', 'm') };
    // ka: an order prepared but never sent, the contractor reporting at 14:00 (earlier than the shift's 16:00)
    const ka = r.put(LO.saveOrderDraft(r.get(), { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: [
      { kind: 'shift', src: 'RG', role: GHATI, date: '2026-12-12', shift: 'e', time: '14:00', qty: 6 }, { kind: 'shift', src: 'RG', role: GHATI, date: '2026-12-12', shift: 'n', time: '22:00', qty: 8 }] }, mk, at())).orderId;
    const kb = r.send('kb', [{ kind: 'shift', src: 'RB', role: BOYS, date: '2026-12-13', shift: 'e', time: '', qty: 16 }], 12);       // partly confirmed, 4 not ordered
    const kc = r.send('kc', [{ kind: 'shift', src: 'RL', role: GHATI, date: '2026-12-14', shift: 'l', time: '00:30', qty: 4 }], 6);    // 6 for 4: over-committed
    const kd = r.send('kd', [{ kind: 'shift', src: 'RD', role: GHATI, date: '2026-12-12', shift: 'e', time: '', qty: 2 }]);
    r.put(LO.cancelOrder(r.get(), kd, 'Not needed', at()));                                                                   // cancellation not sent yet
    // ── F1 (held) ──
    const f = make({ ...base, name: 'Sample F1', id: 'F1', date: '2026-12-05', billing: 100000, labour: { mode: '', expIds: {}, rows: [R('G', GHATI, 'ka', 700), R('B', BOYS, 'kb', 600),
      { id: 'PJ', role: BOYS, job: true, people: 10, rate: 6000, venId: 'kb' }, R('PB', BOYS, 'kb', 0), R('K', GHATI, 'kd', 0),
      { id: 'XT', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 1500, venId: 'ka' }, { id: 'XO', kind: 'x', extra: 'other', label: 'Cleaning', count: 1, rate: 500, venId: 'ka' }] } });
    f.put(LO.addNeed(f.get(), { role: GHATI, date: '2026-12-05', shift: 'm', time: '06:00', req: 6 }, mk, at()));
    f.put(LO.addNeed(f.get(), { role: BOYS, date: '2026-12-05', shift: 'm', time: '07:00', req: 14 }, mk, at()));
    const FN = { NA: f.need(GHATI, '2026-12-05', 'm'), NB: f.need(BOYS, '2026-12-05', 'm') };
    f.put(LO.setAttendance(f.get(), [{ need: FN.NA, row: 'G', n: 5 }, { need: FN.NA, row: 'K', n: 1 }, { need: FN.NB, row: 'B', n: 4 }, { need: FN.NB, row: 'PB', n: 10 }], mk, at()));
    f.put(LO.setPackage(f.get(), { row: 'PJ', covers: [{ need: FN.NB, row: 'PB' }], incl: [] }, mk, at()));
    const fd = f.send('kd', [{ kind: 'shift', src: '', role: GHATI, date: '2026-12-05', shift: 'm', time: '', qty: 2 }]);
    f.put(LO.cancelOrder(f.get(), fd, 'Not needed', at()));
    for (const e of [r.get(), f.get()]) { LO.checkLabourPlan(e.labourPlan); LO.checkLabourOrders(e.labourOrders); }
    return { R1: r.get(), F1: f.get(), RN, FN, orders: { ka, kb, kc, kd, fd } };
  }, { GHATI, BOYS });
  const { RN, FN, orders } = built;
  DATA.events.push(built.R1, built.F1);
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);

  const home = async () => { await p.reload(); await p.waitForSelector('#kpi .card'); await p.waitForTimeout(200); };
  const openEvent = async id => { await home(); await p.locator('#n-events:visible').click();
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).click(); await p.waitForSelector('#tab-evdetail .detail-name'); };
  const openSheet = async id => { await openEvent(id); await openLabourSheet(p); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300); };
  const view = async v => { await p.locator(`#lab-view [data-lab-view="${v}"]`).click(); await p.waitForTimeout(150); };
  const settle = () => p.waitForFunction(() => !document.querySelector('#btn-save-lab')?.disabled).then(() => p.waitForTimeout(300));
  const saveCosts = async () => { await view('costs'); await p.locator('#btn-save-lab').click(); await p.waitForTimeout(400);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button', { hasText: 'Keep both' }).click(); }   // 6.4.0: a hand-typed duplicate
    await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(300); };
  const ready = (id, t) => p.evaluate(async ({ id, t }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
    const ev = await db.getOne('events', id), vendors = await db.getAll('vendors');
    return LO.labourReadiness(ev, new Date(t), vendors).issues.map(i => ({ ...i, at: i.at ? new Date(i.at).toISOString() : null })); }, { id, t: t.toISOString() });
  const check = (id, t = T2) => p.evaluate(async ({ id, t }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
    const ev = await db.getOne('events', id), xs = await db.getAll('expenses'); const c = LO.labourCostCheck(ev, xs, new Date(t));
    return { applies: c.applies, open: c.open.map(i => i.key).sort(), pending: c.pending.map(i => i.key), stale: c.stale.map(i => i.key), allow: Object.fromEntries(c.items.map(i => [i.key, i.allow])) }; }, { id, t: t.toISOString() });
  // Decisions written as the app writes them: LO.decide, appended to review, one checked event save
  const decideIn = (id, list, t = T2) => p.evaluate(async ({ id, list, t }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js');
    const ev = await db.getOne('events', id), xs = await db.getAll('expenses'), chk = LO.labourCostCheck(ev, xs, new Date(t));
    const recs = list.map(([key, d, reason, exp]) => LO.decide(chk.items.find(i => i.key === key), d, reason || '', new Date(t).toISOString(), { exp: exp || [] }));
    await db.putChecked('events', { ...ev, labourPlan: { ...ev.labourPlan, review: [...ev.labourPlan.review, ...recs] } }, ev); }, { id, list, t: t.toISOString() });
  const editEv = (id, code) => p.evaluate(async ({ id, code }) => { const db = await import('./db.js'); const ev = await db.getOne('events', id); const nx = structuredClone(ev);
    const rows = nx.labour.rows, plan = nx.labourPlan;
    if (code === 'pkg-price-0') Object.assign(rows.find(r => r.id === 'PJ'), { rate: 0 });
    if (code === 'pkg-price-back') Object.assign(rows.find(r => r.id === 'PJ'), { rate: 6000 });
    if (code === 'kd-travel') rows.push({ id: 'XK', kind: 'x', extra: 'travel', label: 'Auto', count: 1, rate: 800, venId: 'kd' });
    if (code === 'kb-overtime') rows.push({ id: 'XB', kind: 'x', extra: 'other', label: 'Overtime', count: 1, rate: 1200, venId: 'kb' });
    if (code === 'cancel-NB') { const LO = await import('./labour-orders.js'); Object.assign(nx, { labourPlan: LO.cancelNeed(nx, plan.needs.find(n => n.role.startsWith('Boys')).id, 'Rain', new Date().toISOString()).labourPlan }); }
    await db.putChecked('events', nx, ev); }, { id, code });
  const utils = (fn, arg = {}) => p.evaluate(async ({ fn, arg }) => { const U = await import('./utils.js'), db = await import('./db.js');
    const events = await db.getAll('events'), xs = await db.getAll('expenses'), vPays = await db.getAll('vPays'), cPays = await db.getAll('cPays'), vendors = await db.getAll('vendors');
    const e = id => events.find(v => v.id === id);
    if (fn === 'state') return { recon: U.reconStatus(e(arg.id), xs), blockers: U.reconBlockers(e(arg.id), xs, []).map(b => b.en), done: [...U.reconciledIds(events, xs)],
      pending: U.pendingWork(events, xs).map(w => ({ kind: w.kind, evIds: w.evIds })), closure: (({ provisional, open }) => ({ provisional, open: open.map(o => o.kind) }))(U.closureReport(e(arg.id), { events, expenses: xs, cPays, vPays, vendors })),
      checklistRef: U.costChecklist(e('Q2'), events, xs)?.ref?.id || null, usual: !!U.costVsUsual(e('Q2'), events, U.costByCategory(events, xs), U.reconciledIds(events, xs)),
      books: (({ ok, badSplits }) => ({ ok, badSplits }))(U.booksCheck(events, xs, cPays, vPays)), costP: xs.filter(v => v.evId === arg.id).reduce((s, v) => s + Math.round(v.amt * 100), 0),
      unpaidP: U.unpaidCredit(xs, vPays).filter(u => u.x.evId === arg.id).reduce((s, u) => s + Math.round(u.left * 100), 0) };
    if (fn === 'reconcile') { const ev = e(arg.id); await db.putChecked('events', { ...ev, ...U.reconcileFields(ev, xs, U.RECON_CHECKS.map(c => c.id)) }, ev); }
  }, { fn, arg });
  const kinds = list => list.map(i => i.kind).sort();

  /* ═════════ 4A. Readiness before the event, on a fixed clock ═════════ */
  await test('readiness at 10 Dec 15:00: each problem once, with the right kind, place and contractor', async () => {
    const iss = await ready('R1', T2);
    assert.deepEqual(kinds(iss), ['not-decided', 'not-ordered', 'not-sent', 'over', 'partly', 'still-expected']);
    const by = k => iss.find(i => i.kind === k);
    assert.equal(by('not-sent').venId, 'ka'); assert.equal(by('not-sent').target.view, 'orders');
    assert.equal(iss.filter(i => i.kind === 'not-sent').length, 1, 'one issue for ka\'s order, though it has two shifts');
    assert.equal(by('not-ordered').need, RN.N3); assert.equal(by('not-ordered').n, 4); assert.equal(by('not-ordered').target.view, 'plan');
    assert.equal(by('partly').venId, 'kb'); assert.equal(by('over').need, RN.N4); assert.equal(by('over').n, 2);
    assert.equal(by('still-expected').venId, 'kd', 'a cancellation not yet sent: the contractor still expects 2');
    assert.equal(by('not-decided').need, RN.N5);
  });
  await test('48 h is counted from the contractor\'s own reporting time on the working day (14:00 on 12 Dec), not the event date', async () => {
    const t1 = (await ready('R1', T1)).find(i => i.kind === 'not-sent'), t2 = (await ready('R1', T2)).find(i => i.kind === 'not-sent'), t3 = (await ready('R1', T3)).find(i => i.kind === 'not-sent');
    assert.equal(t2.at, IST('2026-12-12T14:00:00').toISOString());
    assert.deepEqual([t1.due, t2.due, t3.due], ['later', 'warning', 'urgent'], '50 h, 47 h, 23 h before');
    assert.equal((await ready('R1', T3)).find(i => i.kind === 'still-expected').due, 'warning', 'kd\'s shift at 16:00 on 12 Dec: 25 h');
  });
  await test('on the event night: the previous-day and overnight shifts ask for attendance; next-day loading is warned on its own day', async () => {
    const iss = await ready('R1', T4), att = iss.filter(i => i.kind === 'att-missing').map(i => i.need).sort();
    assert.deepEqual(att, [RN.N1, RN.N2, RN.N5].sort(), '12 Dec evening, 12 Dec overnight and the 13 Dec morning (no time = start of the day)');
    assert.ok(att.every(n => iss.find(i => i.need === n && i.kind === 'att-missing').target.view === 'att'));
    const over = iss.find(i => i.kind === 'over'); assert.equal(over.due, 'urgent', 'loading at 00:30 on 14 Dec is 23.5 h away');
    assert.equal(over.at, IST('2026-12-14T00:30:00').toISOString());
    assert.ok(!iss.some(i => ['not-sent', 'still-expected'].includes(i.kind) && i.need === RN.N1), 'started shifts no longer warn about ordering');
  });
  await test('Home lists the event only once it is within 48 h, with one row, and the row opens the contractor\'s order', async () => {
    await at(T1); await home(); assert.equal(await p.locator('#lab-ready [data-ready-ev="R1"]').count(), 0, '50 h away: not on Home yet');
    await at(T2); await home();
    const row = p.locator('#lab-ready [data-ready-ev="R1"]'); assert.equal(await row.count(), 1);
    const txt = await row.innerText(); assert.match(txt, /Sample R1[\s\S]*within 48 h/); assert.match(txt, /Order prepared but not sent · Sample Contractor ka · in 47 h · Sat, 12 Dec, 2:00 PM/); assert.doesNotMatch(txt, /more/, 'the other issues are more than 48 h away');
    await row.click(); await p.waitForSelector('#lab-modal.active');
    assert.equal(await p.locator('#lab-view [data-lab-view="orders"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.locator('#lab-v-orders [data-lab-ven="ka"]').getAttribute('class'), 'lab-need lab-focus');
  });
  await test('the event page lists every issue; each opens the need, contractor or attendance concerned', async () => {
    await openEvent('R1');
    const rows = await p.locator('#lab-issues [data-issue]').evaluateAll(els => els.map(e => e.dataset.issue));
    assert.deepEqual(rows.sort(), ['not-decided', 'not-ordered', 'not-sent', 'over', 'partly', 'still-expected']);
    await p.locator('#lab-issues [data-issue="not-ordered"]').click(); await p.waitForSelector('#lab-modal.active');
    assert.equal(await p.locator('#lab-view [data-lab-view="plan"]').getAttribute('aria-pressed'), 'true');
    assert.match(await p.locator(`#lab-v-plan [data-need="${RN.N3}"]`).getAttribute('class'), /lab-focus/);
    await at(T4); await openEvent('R1');
    await p.locator('#lab-issues [data-issue="att-missing"]').first().click(); await p.waitForSelector('#lab-modal.active');
    assert.equal(await p.locator('#lab-view [data-lab-view="att"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.locator('#lab-v-att .lab-focus').count(), 1);
    await at(T2);
  });
  await test('warnings never send, confirm, record attendance or create an expense', async () => {
    const before = await dump(); await at(T4); await home(); await openEvent('R1'); await at(T2); await home(); await openEvent('R1');
    const after = await dump();
    assert.deepEqual(after.events.find(e => e.id === 'R1'), before.events.find(e => e.id === 'R1')); assert.deepEqual(after.expenses, before.expenses);
  });

  /* ═════════ 4B. Financial completeness of a held event ═════════ */
  let baseOpen;
  await test('setup: the sheet\'s existing save makes F1\'s expenses (attendance by day, a package, transport, other work)', async () => {
    await openSheet('F1'); await saveCosts();
    const d = await dump(), f = d.events.find(e => e.id === 'F1'), amt = k => d.expenses.find(v => v.id === f.labour.expIds[k])?.amt;
    assert.equal(amt(`Labour|${GHATI}|ka`), 3500); assert.equal(amt(`Labour|${BOYS}|kb`), 2400); assert.equal(amt('Operations|Transport – वाहतूक|ka'), 1500);
    assert.equal(amt('Labour|Other Labour Work – इतर काम|ka'), 500);
    baseOpen = (await check('F1')).open;
  });
  await test('every check is its own item: the final amount per contractor, five extras per contractor, rates, the cancellation and meals', async () => {
    const extras = v => ['fee', 'loading', 'other', 'overtime', 'travel'].map(k => `extra:${k}:${v}`);
    const want = ['bill:ka', 'bill:kb', 'bill:kd', 'cxl:' + orders.fd, 'meals', 'rate:K', ...extras('kb'), ...extras('kd'), 'extra:fee:ka', 'extra:loading:ka', 'extra:overtime:ka'].sort();
    assert.deepEqual(baseOpen, want, 'transport and other work of ka are resolved by their own lines; the packaged boys need no rate');
    const s = await utils('state', { id: 'F1' });
    assert.ok(s.blockers.includes(`${want.length} labour cost items to resolve`)); assert.equal(s.recon.state, 'pending');
    assert.ok(s.pending.some(w => w.kind === 'labourcheck' && w.evIds.includes('F1'))); assert.ok(s.closure.provisional && s.closure.open.includes('labourcheck'));
  });
  await test('G: "Final amount confirmed" is offered only with that contractor\'s cost recorded; paid directly is not a way to omit it', async () => {
    const c = await check('F1');
    assert.deepEqual(c.allow['bill:ka'], ['final', 'paiddirect', 'expected', 'nocharge']); assert.deepEqual(c.allow['bill:kd'], ['expected', 'nocharge']);
    assert.deepEqual(c.allow['cxl:' + orders.fd], ['nocharge', 'expected'], 'no expense of kd to name, so "recorded" / "included" are not offered (CD-654-04)');
    await openSheet('F1'); await view('costs');
    const btns = await p.locator('#lab-check [data-chk="bill:kd"] [data-chk-d]').evaluateAll(b => b.map(x => x.dataset.chkD));
    assert.deepEqual(btns, ['expected', 'nocharge']);
    await assert.rejects(decideIn('F1', [['bill:kd', 'final']]), /does not apply/);
    await assert.rejects(decideIn('F1', [['bill:kd', 'paiddirect', 'Cash at site']]), /does not apply/);
  });
  await test('decisions on the Costs screen: final amount, an extra with its reason, meals linked to the expense they were recorded under', async () => {
    const nX = (await dump()).expenses.filter(v => v.evId === 'F1').length;
    await openSheet('F1'); await view('costs');
    await p.locator('#lab-check [data-chk="bill:ka"] [data-chk-d="final"]').click(); await settle();
    if (await p.locator('#lab-chk-more:not([open])').count()) await p.locator('#lab-chk-more > summary').click();   // 6.8.5: beyond three, folded
    await p.locator('#lab-check [data-chk="extra:travel:kb"] [data-chk-d="na"]').click();
    await p.fill('#lab-chk-reason', 'Came on their own'); await p.locator('#lab-check [data-chk-save]').click(); await settle();
    await p.locator('#lab-check [data-chk="meals"] [data-chk-d="recorded"]').click();
    await p.locator('#lab-check [data-chk-save]').click(); await p.waitForTimeout(200);
    assert.match(await p.locator('#lab-err').innerText(), /Choose the expenses/, 'linking is required');
    await p.locator('#lab-check [data-chk-exp="ML"]').check(); await p.locator('#lab-check [data-chk-save]').click(); await settle();
    const rev = (await stored('F1')).labourPlan.review;
    assert.deepEqual(rev.map(r => [r.key, r.d]), [['bill:ka', 'final'], ['extra:travel:kb', 'na'], ['meals', 'recorded']]);
    assert.equal(rev[1].reason, 'Came on their own'); assert.deepEqual(rev[2].exp, ['ML']);
    const c = await check('F1'); assert.ok(!c.open.includes('bill:ka') && !c.open.includes('extra:travel:kb') && !c.open.includes('meals'));
    assert.match(await p.locator('#lab-check [data-chk-head]').innerText(), new RegExp(`Cost check · ${baseOpen.length - 3} to resolve`));
    assert.equal((await dump()).expenses.filter(v => v.evId === 'F1').length, nX, 'no expense created by any decision');
  });
  await test('D: recording one extra resolves only its own category', async () => {
    await editEv('F1', 'kd-travel'); await openSheet('F1'); await saveCosts();
    const c = await check('F1');
    assert.ok(!c.open.includes('extra:travel:kd'), 'kd\'s transport is now recorded');
    for (const k of ['fee', 'loading', 'other', 'overtime']) assert.ok(c.open.includes(`extra:${k}:kd`), k + ' still open');
    assert.deepEqual(c.allow['bill:kd'], ['final', 'paiddirect', 'expected', 'nocharge'], 'kd now has a cost recorded');
    assert.deepEqual(c.allow['extra:loading:ka'], ['included', 'na', 'recorded', 'expected'], 'ka has an other-work line it can be recorded on');
    assert.deepEqual(c.allow['extra:loading:kb'], ['included', 'na', 'expected'], 'kb has none');
  });
  await test('packages: an invalid package stops covering its lines and reopens them; put right, the check is as before', async () => {
    const before = (await check('F1')).open;
    await editEv('F1', 'pkg-price-0'); const c = await check('F1');
    const pk = (await stored('F1')).labourPlan.pkgs[0].id;
    assert.ok(c.open.includes('pkg:' + pk), 'the package no longer counts'); assert.ok(c.open.includes('rate:PB'), 'the 10 boys it covered need a rate again');
    await editEv('F1', 'pkg-price-back'); assert.deepEqual((await check('F1')).open, before);
  });
  await test('meals: changing the linked expense reopens the decision', async () => {
    await p.evaluate(async () => { const db = await import('./db.js'); const m = await db.getOne('expenses', 'ML'); const { _rev, ...r } = m; await db.putChecked('expenses', { ...r, amt: 2100 }, m); });
    const c = await check('F1'); assert.ok(c.open.includes('meals') && c.stale.includes('meals'));
    await decideIn('F1', [['meals', 'recorded', '', ['ML']]]); assert.ok(!(await check('F1')).open.includes('meals'));
  });
  await test('a hand-typed labour expense the sheet may already cover is an item until explained', async () => {
    await p.evaluate(async ({ BOYS }) => { const db = await import('./db.js'); await db.putChecked('expenses', { id: 'HB', evId: 'F1', cat: 'Labour', head: BOYS, amt: 900, date: '2026-12-05', pay: 'paid', mode: 'Cash – रोख', venId: 'kb', billIds: [], notes: 'Typed by hand' }); }, { BOYS });
    assert.ok((await check('F1')).open.includes('dup:HB'));
    await assert.rejects(decideIn('F1', [['dup:HB', 'distinct']]), /reason/);
    await decideIn('F1', [['dup:HB', 'distinct', 'Extra boys for cleaning, separate bill']]); assert.ok(!(await check('F1')).open.includes('dup:HB'));
  });
  await test('cancellation: the charge question stays until answered; cancelling the shift keeps every recorded cost', async () => {
    const xs = (await dump()).expenses.filter(v => v.evId === 'F1').map(({ _rev, ...v }) => v);
    await editEv('F1', 'cancel-NB');
    assert.deepEqual((await dump()).expenses.filter(v => v.evId === 'F1').map(({ _rev, ...v }) => v), xs);
    assert.ok((await check('F1')).open.includes('cxl:' + orders.fd));
    await decideIn('F1', [['cxl:' + orders.fd, 'nocharge', 'Cancelled two days before']]); assert.ok(!(await check('F1')).open.includes('cxl:' + orders.fd));
  });

  /* ═════════ 4C. Reconciliation and its consumers ═════════ */
  const resolveAll = async () => { const c = await check('F1'); const list = c.open.map(k => {
      if (k.startsWith('bill:')) return [k, c.allow[k].includes('final') ? 'final' : 'nocharge', 'Family helper, unpaid'];
      if (k.startsWith('rate:')) return [k, 'nocharge', 'Family helper, unpaid'];
      if (k.startsWith('extra:')) return [k, 'na', 'Not charged']; return null; }).filter(Boolean);
    await decideIn('F1', list); return (await check('F1')).open; };
  await test('with labour open, the event cannot be reconciled and is not used for usual costs or benchmarks', async () => {
    await utils('reconcile', { id: 'F1' });   // even a reconciliation written straight to the database does not count
    const s = await utils('state', { id: 'F1' });
    assert.equal(s.recon.state, 'reopened'); assert.ok(s.recon.changes.some(c => c.what === 'labour'));
    assert.ok(!s.done.includes('F1')); assert.equal(s.checklistRef, null); assert.equal(s.usual, false);
    await openEvent('F1'); assert.match(await p.locator('#recon-card').innerText(), /Changed after reconciling[\s\S]*Labour costs to check again/);
  });
  await test('every item resolved: reconciled through the checklist with unpaid labour bills still owed', async () => {
    assert.deepEqual(await resolveAll(), []);
    await p.evaluate(async () => { const db = await import('./db.js'); const ev = await db.getOne('events', 'F1'); await db.putChecked('events', { ...ev, recon: null }, ev); });
    await openEvent('F1'); await p.locator('[data-action="recon-open"]').click(); await p.waitForSelector('#recon-modal.active');
    assert.equal(await p.locator('#recon-block').innerText(), '', 'no blocker');
    for (const b of await p.locator('#recon-checks input').all()) await b.check();
    await p.locator('#btn-save-recon').click(); await p.waitForTimeout(300);
    const ask = p.locator('#ask-modal.active'); if (await ask.count()) { await p.locator('#ask-actions button', { hasText: 'Reconcile anyway' }).click(); await p.waitForTimeout(300); }
    const s = await utils('state', { id: 'F1' });
    assert.equal(s.recon.state, 'reconciled'); assert.ok(s.done.includes('F1')); assert.ok(s.unpaidP > 0, 'recorded, unpaid contractor bills are not missing costs');
    assert.equal(s.checklistRef, 'F1', 'usual costs now come from F1'); assert.equal(s.usual, true);
    assert.ok(!s.pending.some(w => w.kind === 'labourcheck' && w.evIds.includes('F1')));
  });
  await test('a changed labour decision reopens the event even though no amount changed', async () => {
    const was = await utils('state', { id: 'F1' });
    await decideIn('F1', [['bill:ka', 'paiddirect', 'Cash at site']]);
    const s = await utils('state', { id: 'F1' });
    assert.equal(s.costP, was.costP); assert.equal(s.recon.state, 'reopened'); assert.deepEqual(s.recon.changes, [{ what: 'labour' }]);
    assert.ok(!s.done.includes('F1')); assert.equal(s.checklistRef, null);
    await utils('reconcile', { id: 'F1' }); assert.equal((await utils('state', { id: 'F1' })).recon.state, 'reconciled');
  });
  await test('scenario 15: a late labour bill after reconciling reopens the event; "bill expected" keeps it Costs pending', async () => {
    await editEv('F1', 'kb-overtime'); await openSheet('F1'); await saveCosts();
    let s = await utils('state', { id: 'F1' });
    assert.equal(s.recon.state, 'reopened'); assert.ok(s.recon.changes.some(c => c.what === 'costs')); assert.ok(s.recon.changes.some(c => c.what === 'labour'));
    const c = await check('F1'); assert.ok(c.open.includes('extra:overtime:kb') && c.stale.includes('extra:overtime:kb'), 'the earlier "no overtime" no longer holds');
    assert.ok(c.open.includes('bill:kb'), 'kb\'s final amount must be confirmed again');
    assert.ok(c.stale.includes('extra:loading:kb'), 'a new other-work charge could be loading too: asked again');
    assert.ok(!c.open.includes('extra:fee:kb') && !c.open.includes('extra:travel:kb'), 'categories it cannot be stay decided');
    await decideIn('F1', [['extra:overtime:kb', 'recorded'], ['extra:loading:kb', 'na', 'Not charged'], ['bill:kb', 'expected', 'A second bill for loading is coming']]);
    s = await utils('state', { id: 'F1' });
    assert.ok(s.blockers.includes('Costs pending – labour bill expected')); assert.ok(s.closure.provisional && s.closure.open.includes('labourpending'));
    assert.ok(!s.done.includes('F1'));
    await openEvent('F1'); assert.match(await p.locator('#lab-issues').innerText(), /costs pending/);
    await decideIn('F1', [['bill:kb', 'final']]); await utils('reconcile', { id: 'F1' }); assert.equal((await utils('state', { id: 'F1' })).recon.state, 'reconciled');
  });

  /* ═════════ Payments and shared bills stay consistent through labour changes ═════════ */
  await test('a paid bill and a shared transport bill stay consistent when attendance and amounts change', async () => {
    // kb's boys bill is paid against that bill; ka's transport is one bill shared with Q2
    await p.evaluate(async () => { const db = await import('./db.js'); const xs = await db.getAll('expenses'), f = await db.getOne('events', 'F1');
      const b = xs.find(v => v.id === f.labour.expIds['Labour|Boys – बॉईज|kb']), t = xs.find(v => v.id === f.labour.expIds['Operations|Transport – वाहतूक|ka']);
      await db.putOne('vPays', { id: 'VP1', venId: 'kb', amt: b.amt, date: '2026-12-08', mode: 'Cash – रोख', billKey: b.id });
      // As the app keeps a shared sheet bill: the line's ₹1,500 is the whole bill; Q2 has ₹1,000 of it, F1 the rest
      const { _rev, ...r } = t; await db.putChecked('expenses', { ...r, amt: 500, split: { id: 'S1', total: 1500 } }, t);
      await db.putChecked('expenses', { ...r, id: 'T2', evId: 'Q2', amt: 1000, split: { id: 'S1', total: 1500 }, notes: 'Shared tempo' }); });
    let s = await utils('state', { id: 'F1' }); assert.deepEqual(s.books, { ok: true, badSplits: 0 });
    // More boys came: attendance on the paid line goes up, through the Attendance screen
    await openSheet('F1'); await view('att');
    const box = p.locator(`[data-att-k="${FN.NB}|B"]`);
    if (await box.isDisabled()) throw new Error('attendance box locked');
    await box.fill('5'); await p.locator('#btn-save-lab').click(); await settle(); await p.waitForTimeout(300);
    const d = await dump(), f = d.events.find(e => e.id === 'F1');
    s = await utils('state', { id: 'F1' });
    assert.deepEqual(s.books, { ok: true, badSplits: 0 }, 'every shared bill still adds up and every cost is placed');
    const keys = new Set(d.expenses.map(v => v.split?.id || v.id));
    assert.ok(d.vPays.every(v => !v.billKey || keys.has(v.billKey)), 'every payment still points at a bill');
    const parts = d.expenses.filter(v => v.split?.id === 'S1'); assert.equal(parts.reduce((a, v) => a + Math.round(v.amt * 100), 0), 150000, 'the shared transport bill still totals ₹1,500');
    assert.equal(parts.find(v => v.id === 'T2').amt, 1000, 'Q2 part is untouched');
    const pkgExp = f.labour.expIds[`Labour|${BOYS}|kb|PJ`];
    const boys = d.expenses.filter(v => v.evId === 'F1' && v.cat === 'Labour' && v.head === BOYS && v.venId === 'kb' && v.id !== 'HB' && v.id !== pkgExp).reduce((a, v) => a + Math.round(v.amt * 100), 0);
    assert.equal(boys, 300000, 'kb boys on their rate: 5 × ₹600');
    assert.equal(d.expenses.find(v => v.id === pkgExp).amt, 6000, 'the package is unchanged');
    assert.ok(d.expenses.some(v => v.id === d.vPays.find(x => x.id === 'VP1').billKey), 'the ₹2,400 payment still points at its bill');
    assert.equal(f.labourPlan.att.find(a => a.need === FN.NB && a.row === 'B').n, 5);
    assert.equal((await utils('state', { id: 'F1' })).recon.state, 'reopened', 'the change reopens the reconciliation');
  });

  await test('scenario 17: an order cancelled after the work is recorded deletes nothing; the cost check asks about a charge', async () => {
    const before = (await dump()).expenses.filter(v => v.evId === 'F1').map(({ _rev, ...v }) => v);
    const oid = await p.evaluate(async ({ GHATI }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js'); const ev = await db.getOne('events', 'F1');
      let e = ev; const put = r => { e = { ...e, ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}), ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}) }; return r; };
      const mk = p => p + Math.random().toString(36).slice(2, 8), t = new Date().toISOString();
      const r = put(LO.saveOrderDraft(e, { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: [{ kind: 'shift', src: 'G', role: GHATI, date: '2026-12-05', shift: 'm', time: '', qty: 5 }] }, mk, t));
      const v = put(LO.prepareMessage(e, r.orderId, 'Namaste! Labour order: sample', t)).v; put(LO.exposeMessage(e, r.orderId, v, 'opened', t)); put(LO.markSent(e, r.orderId, v, t));
      put(LO.cancelOrder(e, r.orderId, 'Event changed', t)); await db.putChecked('events', e, ev); return r.orderId; }, { GHATI });
    assert.deepEqual((await dump()).expenses.filter(v => v.evId === 'F1').map(({ _rev, ...v }) => v), before, 'no expense removed or changed');
    const c = await check('F1'); assert.ok(c.open.includes('cxl:' + oid)); assert.deepEqual(c.allow['cxl:' + oid], ['nocharge', 'expected', 'recorded', 'included'], 'ka has expenses to name: recorded / included are offered (CD-654-04)');
    await assert.rejects(decideIn('F1', [['cxl:' + oid, 'final']]), /does not apply/, 'some cost of ka is not proof of the charge');
    await assert.rejects(decideIn('F1', [['cxl:' + oid, 'included']]), /Choose the expenses/, 'the expense it is included in must be named');
    const kaX = (await dump()).expenses.find(v => v.evId === 'F1' && v.venId === 'ka' && v.cat === 'Labour').id;
    await decideIn('F1', [['cxl:' + oid, 'included', '', [kaX]]]); assert.ok(!(await check('F1')).open.includes('cxl:' + oid));
  });
  await test('readiness and the cost check, run again and again, never change the event, expenses, payments or orders', async () => {
    const before = await dump();
    const same = await p.evaluate(async () => { const db = await import('./db.js'), LO = await import('./labour-orders.js'), U = await import('./utils.js');
      const events = await db.getAll('events'), xs = await db.getAll('expenses'), vendors = await db.getAll('vendors'), snap = JSON.stringify([events, xs]);
      for (let k = 0; k < 5; k++) for (const e of events) { LO.labourReadiness(e, new Date(), vendors); LO.labourCostCheck(e, xs, new Date()); U.reconStatus(e, xs); U.reconBlockers(e, xs, []); U.closureReport(e, { events, expenses: xs }); }
      U.pendingWork(events, xs); U.reconciledIds(events, xs); return JSON.stringify([events, xs]) === snap; });
    assert.ok(same, 'the objects passed in are not modified');
    await at(T4); await home(); await openEvent('R1'); await openSheet('F1'); await view('costs'); await at(T2);
    const after = await dump();
    for (const k of ['events', 'expenses', 'vPays', 'cPays']) assert.deepEqual(after[k], before[k], k + ' unchanged');
  });

  /* ═════════ Quick sheets stay simple; orders alone are enough to be checked ═════════ */
  await test('a quick sheet with no plan or orders is never newly blocked or asked about labour', async () => {
    await openSheet('Q'); await saveCosts();
    const c = await check('Q'); assert.equal(c.applies, false);
    const s = await utils('state', { id: 'Q' }); assert.ok(!s.blockers.some(b => /labour/i.test(b))); assert.ok(!s.closure.open.some(k => k.startsWith('labour')));
    await openEvent('Q'); assert.equal(await p.locator('#lab-issues').count(), 0);
    await openSheet('Q'); await view('costs'); assert.equal(await p.locator('#lab-check-card').count(), 0);
  });
  await test('an event with labour orders but no planned shift does not escape the cost check', async () => {
    await p.evaluate(async ({ BOYS }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js'); const ev = await db.getOne('events', 'Q');
      const r = LO.saveOrderDraft({ ...ev, labour: { ...ev.labour, rows: [...ev.labour.rows, { id: 'QC', role: BOYS, job: true, people: 3, rate: 0, venId: 'kc', date: '2026-12-04' }] } },
        { venId: 'kc', lang: 'en', note: '', rates: false, ingr: false, lines: [{ kind: 'cook', row: 'QC', qty: 3 }] }, p => p + Math.random().toString(36).slice(2, 8), new Date().toISOString());
      await db.putChecked('events', { ...ev, labour: { ...ev.labour, rows: [...ev.labour.rows, { id: 'QC', role: BOYS, job: true, people: 3, rate: 0, venId: 'kc', date: '2026-12-04' }] }, labourOrders: r.labourOrders, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}) }, ev); }, { BOYS });
    const c = await check('Q'); assert.equal(c.applies, true); assert.ok(c.open.includes('cook:QC'), 'the cook ordered with no charge is open');
    assert.ok((await utils('state', { id: 'Q' })).blockers.some(b => /labour cost item/.test(b)));
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'labour-stage4 FAIL' : `labour stage 4: readiness, cost check, reconciliation PASS`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); console.log('labour-stage4 FAIL'); process.exit(1); });
