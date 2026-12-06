// v6.5.0 Stage 3 corrections (CTO independent review CD-653-01…05): contractor identity, line integrity,
// "Same as confirmed" across rate lines, Correct contractor history and atomicity, and messages that say exactly what
// was stored. Synthetic data only, a fresh browser profile, the isolated local test server.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const GHATI = 'Ghati – घाटी', ROJIYA = 'Rojiya Labour – रोजीया मजूर', BOYS = 'Boys – बॉईज';
const D13 = '2026-12-13', D12 = '2026-12-12';
const R = (id, role, venId, rate, counts = {}) => ({ id, role, venId, rate, counts });
const OTHER = { id: 'E9', name: 'Sample Other Event', date: '2026-12-20', venue: 'Sample Lawn', type: 'Wedding – लग्न', billing: 100000, guests: 100, photoIds: [], meals: ['dinner'] };
const ev = (id, labour) => ({ id, name: 'Sample ' + id, date: D13, venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 300000, guests: 300, photoIds: [], meals: ['lunch'], labour });
const DATA = { version: 'ffv2', photos: [],
  vendors: ['ka', 'kb', 'kc', 'kx', 'kp'].map((id, i) => ({ id, name: 'Sample Contractor ' + id, cat: 'Labour', phone: '900000030' + i })),
  expenses: [{ id: 'oth1', evId: 'E9', cat: 'Labour', head: BOYS, amt: 3000, date: '2026-12-20', pay: 'credit', venId: 'ka', billIds: [], notes: 'Sample other event' },
    { id: 'old1', evId: 'E3', cat: 'Labour', head: BOYS, amt: 1000, date: D13, pay: 'credit', venId: 'ka', billIds: [], notes: 'Saved before 5.1.0' }],
  vPays: [], cPays: [],
  events: [
    // Undated lines (the 6.4.0 quick sheet): each will have an expense, then be paid, part-paid or shared
    ev('E1', { mode: '', expIds: {}, rows: [R('U1', BOYS, 'ka', 600, { m: 4 }), R('U2', GHATI, 'kb', 700, { e: 3 }), R('U3', ROJIYA, 'kc', 650, { n: 2 }),
      R('U4', BOYS, 'kx', 600, { m: 2 }), { id: 'X2', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 2500, venId: 'kb' }] }),
    // A sheet saved before 5.1.0: one contractor for the sheet, the expense under the old key with no contractor
    ev('E3', { venId: 'ka', mode: '', rows: [{ id: 'L0', role: BOYS, rate: 500, counts: { e: 2 } }], expIds: { [`Labour|${BOYS}`]: 'old1' } }),
    // A bill total: the difference goes on the biggest line
    ev('E4', { mode: '', billTotal: 5000, expIds: {}, rows: [R('B', BOYS, 'ka', 600, { m: 5 }), R('G', GHATI, 'ka', 700, { e: 2 })] }),
    ev('E5', { mode: '', billTotal: 3000, expIds: {}, rows: [R('S', BOYS, 'ka', 500, { m: 5 })] }),
    OTHER] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; let cur = ''; p.on('pageerror', e => errors.push(cur + ': ' + e.message));
  let failed = 0;
  const test = async (name, fn) => { cur = name; try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; delete d.exportedAt; return d; });
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  // E2: a planned event, built with the module (fixed ids and clock), then the whole dataset is loaded
  const E2 = await p.evaluate(async ({ GHATI, BOYS, D12, D13, base }) => {
    const LO = await import('./labour-orders.js');
    let n = 0; const mk = pre => `${pre}${++n}`; let t = 0; const at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const R = (id, role, venId, rate) => ({ id, role, venId, rate, counts: {} });
    let e = { ...base, id: 'E2', labour: { mode: '', expIds: {}, rows: [R('D1', GHATI, 'ka', 700), R('D2', GHATI, 'ka', 750), R('B1', BOYS, 'kb', 600), R('B2', BOYS, 'kb', 650), R('B3', BOYS, 'kb', 650),
      { id: 'PJ', role: BOYS, job: true, people: 5, rate: 9000, venId: 'kp' }, R('PK', BOYS, 'kp', 0)] } };
    const put = r => { e = { ...e, ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}), ...(r.rows ? { labour: { ...e.labour, rows: r.rows } } : {}), ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}) }; return r; };
    put(LO.addNeed(e, { role: GHATI, date: D12, shift: 'e', time: '16:00', req: 8 }, mk, at()));
    put(LO.addNeed(e, { role: GHATI, date: D12, shift: 'n', time: '22:00', ends: 'next', req: 8 }, mk, at()));
    put(LO.addNeed(e, { role: GHATI, date: D13, shift: 'm', time: '05:00', req: 8 }, mk, at()));
    put(LO.addNeed(e, { role: BOYS, date: D13, shift: 'm', time: '08:00', req: 20 }, mk, at()));
    const need = (role, date, shift) => e.labourPlan.needs.find(x => x.role === role && x.date === date && x.shift === shift).id;
    const N1 = need(GHATI, D12, 'e'), N2 = need(GHATI, D12, 'n'), N3 = need(GHATI, D13, 'm'), N4 = need(BOYS, D13, 'm');
    put(LO.setAttendance(e, [{ need: N1, row: 'D1', n: 6 }, { need: N4, row: 'PK', n: 5 }], mk, at()));
    put(LO.setPackage(e, { row: 'PJ', covers: [{ need: N4, row: 'PK' }], incl: [] }, mk, at()));
    // Ghati order for ka (one line without its own time: the need's time is the time); sent later on screen
    put(LO.saveOrderDraft(e, { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: [
      { kind: 'shift', src: 'D1', role: GHATI, date: D12, shift: 'e', time: '', qty: 6 },
      { kind: 'shift', src: 'D1', role: GHATI, date: D12, shift: 'n', time: '22:00', qty: 8 },
      { kind: 'shift', src: 'D1', role: GHATI, date: D13, shift: 'm', time: '05:30', qty: 8 }] }, mk, at()));
    // Boys order for kb: 10 confirmed for line B1, 6 confirmed with no line named; sent and answered
    const send = (venId, lines) => { const r = put(LO.saveOrderDraft(e, { venId, lang: 'en', note: '', rates: false, ingr: false, lines }, mk, at()));
      const v = put(LO.prepareMessage(e, r.orderId, 'Namaste! Labour order: sample', at())).v;
      put(LO.exposeMessage(e, r.orderId, v, 'opened', at())); put(LO.markSent(e, r.orderId, v, at())); return r.orderId; };
    const kb = send('kb', [{ kind: 'shift', src: 'B1', role: BOYS, date: D13, shift: 'm', time: '', qty: 10 }, { kind: 'shift', src: '', role: BOYS, date: D13, shift: 'm', time: '', qty: 6 }]);
    for (const l of LO.ordersOf(e).find(o => o.id === kb).draft.lines) put(LO.recordReply(e, kb, l.id, { k: 'confirmed', to: l.qty }, at()));
    // Ghati order for kc on two days, sent (cancelled later on screen, in English)
    send('kc', [{ kind: 'shift', src: '', role: GHATI, date: D12, shift: 'e', time: '', qty: 2 }, { kind: 'shift', src: '', role: GHATI, date: D13, shift: 'm', time: '06:00', qty: 3 }]);
    LO.checkLabourPlan(e.labourPlan); LO.checkLabourOrders(e.labourOrders);
    return { ev: e, N1, N2, N3, N4 };
  }, { GHATI, BOYS, D12, D13, base: ev('E2', {}) });
  const { N1, N3, N4 } = E2;
  DATA.events.push(E2.ev);
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);

  const openSheet = async id => { await p.reload(); await p.waitForSelector('#kpi .card'); await p.locator('#n-events:visible').click();
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).click(); await p.waitForSelector('#tab-evdetail .detail-name');
    await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {}; }; });
    await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300); };
  const view = async v => { await p.locator(`#lab-view [data-lab-view="${v}"]`).click(); await p.waitForTimeout(150); };
  const stored = async id => (await dump()).events.find(e => e.id === id);
  const settle = () => p.waitForFunction(() => !document.querySelector('#btn-save-lab')?.disabled).then(() => p.waitForTimeout(300));
  const ask = async label => { await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: label }).first().click(); await p.waitForTimeout(450); };
  const idx = async (evId, rowId) => (await stored(evId)).labour.rows.findIndex(r => r.id === rowId);
  const openLine = async i => { if (!(await p.locator(`[data-lab="${i}"] [data-k="rate"]`).isVisible().catch(() => false))) await p.locator(`[data-lab-open="${i}"]`).click(); await p.waitForTimeout(150); };
  const correct = async (evId, rowId, to) => { const i = await idx(evId, rowId); await openLine(i);
    await p.locator(`[data-lab-cc="${i}"]`).click(); await p.waitForSelector('#ask-modal.active'); await p.selectOption('#lab-cc-ven', to); await ask('Correct'); await settle(); };
  const expOf = (d, evId, key) => d.expenses.find(x => x.id === d.events.find(e => e.id === evId).labour.expIds[key]);
  const evTotal = (d, evId) => d.expenses.filter(x => x.evId === evId).reduce((s, x) => s + Math.round(x.amt * 100), 0);
  const opened = () => p.evaluate(() => window.__opened.map(u => decodeURIComponent(u.split('text=')[1] || '')));

  /* ───────── CD-653-01: contractor identity on undated lines ───────── */
  await test('setup: the quick sheet makes one expense per line, then one is paid, one part-paid, one shared', async () => {
    await openSheet('E1'); await p.locator('#btn-save-lab').click(); await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(300);
    const d = await dump();
    assert.equal(expOf(d, 'E1', `Labour|${BOYS}|ka`).amt, 2400); assert.equal(expOf(d, 'E1', `Labour|${GHATI}|kb`).amt, 2100);
    assert.equal(expOf(d, 'E1', `Labour|${ROJIYA}|kc`).amt, 1300); assert.equal(expOf(d, 'E1', `Labour|${BOYS}|kx`).amt, 1200);
    assert.equal(expOf(d, 'E1', 'Operations|Transport – वाहतूक|kb').amt, 2500);
    await p.evaluate(async ({ GHATI, BOYS }) => { const db = await import('./db.js'); const all = await db.getAll('expenses');
      const paid = all.find(x => x.evId === 'E1' && x.head === GHATI); { const { _rev, ...r } = paid; await db.putChecked('expenses', { ...r, pay: 'paid', mode: 'Cash – रोख', dueDate: '' }, paid); }
      await db.putOne('vPays', { id: 'vpc', venId: 'kc', amt: 300, date: '2026-12-14', mode: 'Cash – रोख' });   // part of kc's ₹1,300
      const sh = all.find(x => x.evId === 'E1' && x.head === BOYS && x.venId === 'kx'), split = { id: 'SPX', total: 1200 };   // the line's ₹1,200 is the whole bill: ₹800 of it on the other event
      { const { _rev, ...r } = sh; await db.putChecked('expenses', { ...r, amt: 400, split }, sh); }
      await db.putOne('expenses', { id: 'SPX-o', evId: 'E9', cat: 'Labour', head: BOYS, amt: 800, date: '2026-12-20', pay: 'credit', venId: 'kx', billIds: [], split, notes: 'shared part' }); }, { GHATI, BOYS });
  });
  await test('CD-653-01: a line with an expense shows no contractor box, only Correct contractor; a fresh line is freely editable', async () => {
    await openSheet('E1'); await view('costs');
    for (const id of ['U1', 'U2', 'U3', 'U4', 'X2']) { const i = await idx('E1', id); await openLine(i);
      assert.equal(await p.locator(`[data-lab="${i}"] [data-k="venId"]`).count(), 0, id + ': no plain contractor change');
      assert.ok(await p.locator(`[data-lab-cc="${i}"]`).isVisible(), id + ': Correct contractor offered');
      assert.match(await p.locator(`[data-lab="${i}"] .lab-locked`).innerText(), /Sample Contractor k/, id + ': the contractor is shown'); }
    // A fresh line (nothing recorded yet): its contractor is chosen and changed freely, then saved
    await p.locator('#btn-lab-add').click(); await p.waitForTimeout(200);
    const f = (await stored('E1')).labour.rows.length;
    await p.locator(`[data-lab="${f}"] [data-k="role"]`).selectOption(GHATI); await p.waitForTimeout(100);
    await p.locator(`[data-lab="${f}"] [data-k="venId"]`).selectOption('ka'); await p.locator(`[data-lab="${f}"] [data-k="venId"]`).selectOption('kp');
    await p.locator(`[data-lab="${f}"] [data-k="rate"]`).fill('700'); await p.locator(`[data-lab="${f}"] [data-k="c-e"]`).fill('2');
    await p.locator('#btn-save-lab').click(); await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(300);
    const d = await dump(), e = d.events.find(x => x.id === 'E1');
    assert.equal(e.labour.rows.at(-1).venId, 'kp', 'the fresh line is saved with the contractor chosen last');
    assert.equal(expOf(d, 'E1', `Labour|${GHATI}|kp`).amt, 1400);
    assert.equal((e.labourPlan?.fixes || []).length, 0, 'no correction recorded for it');
  });
  await test('CD-653-04: Correct contractor refuses while the sheet has unsaved edits; nothing is saved', async () => {
    await openSheet('E1'); await view('costs');
    const d0 = await dump(), i = await idx('E1', 'U1'); await openLine(i);
    await p.locator(`[data-lab="${i}"] [data-k="rate"]`).fill('999'); await p.waitForTimeout(100); await p.locator(`[data-lab-cc="${i}"]`).click(); await p.waitForTimeout(300);
    assert.equal(await p.locator('#ask-modal.active').count(), 0, 'the correction does not even start');
    assert.match(await p.locator('#lab-err').innerText(), /Save the sheet first/);
    assert.deepEqual(await dump(), d0);
  });
  await test('CD-653-01/04: unpaid: Correct contractor moves the line and its expense (same id) and records the correction', async () => {
    await openSheet('E1'); await view('costs');
    const d0 = await dump(), x0 = expOf(d0, 'E1', `Labour|${BOYS}|ka`);
    await correct('E1', 'U1', 'kp');
    const d = await dump(), e = d.events.find(x => x.id === 'E1'), x = d.expenses.find(y => y.id === x0.id);
    assert.equal(e.labour.rows.find(r => r.id === 'U1').venId, 'kp');
    assert.deepEqual([x.venId, x.amt, x.pay], ['kp', 2400, 'credit']);
    assert.equal(e.labour.expIds[`Labour|${BOYS}|kp`], x0.id); assert.equal(e.labour.expIds[`Labour|${BOYS}|ka`], undefined);
    const fx = e.labourPlan.fixes; assert.equal(fx.length, 1);
    assert.deepEqual([fx[0].row, fx[0].from, fx[0].to, fx[0].exp], ['U1', 'ka', 'kp', [x0.id]]); assert.match(fx[0].at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(evTotal(d, 'E1'), evTotal(d0, 'E1'), 'the event total is unchanged');
    const plain = xs => xs.filter(y => y.evId !== 'E1').map(({ _rev, ...y }) => y);   // the shared bill's other part is re-saved with the same figures
    assert.deepEqual(plain(d.expenses), plain(d0.expenses), 'other events unchanged');
  });
  for (const [row, to, why, label] of [['U2', 'kx', /already paid/, 'paid'], ['U3', 'ka', /partly paid/, 'part-paid'], ['U4', 'ka', /shared bill/, 'shared']]) {
    await test(`CD-653-01: ${label}: Correct contractor is refused and nothing changes`, async () => {
      await openSheet('E1'); await view('costs');
      const d0 = await dump(); const i = await idx('E1', row); await openLine(i);
      await p.locator(`[data-lab-cc="${i}"]`).click(); await p.waitForSelector('#ask-modal.active'); await p.selectOption('#lab-cc-ven', to); await ask('Correct'); await p.waitForTimeout(300);
      assert.match(await p.locator('#lab-err').innerText(), why);
      assert.deepEqual(await dump(), d0);
    });
  }
  await test('CD-653-04: atomic: a correction whose save fails inside the transaction records nothing', async () => {
    await openSheet('E1'); await view('costs');
    await p.evaluate(async () => { const db = await import('./db.js'); const x = (await db.getAll('expenses')).find(e => e.evId === 'E1' && e.cat === 'Operations');
      const { _rev, ...r } = x; await db.putChecked('expenses', { ...r, notes: 'edited in another window' }, x); });
    const d0 = await dump();
    const i = await idx('E1', 'X2'); await openLine(i);
    await p.locator(`[data-lab-cc="${i}"]`).click(); await p.waitForSelector('#ask-modal.active'); await p.selectOption('#lab-cc-ven', 'kc'); await ask('Correct'); await settle();
    const d = await dump();
    assert.deepEqual(d, d0, 'no line, expense or history entry changed');
    assert.equal(d.events.find(e => e.id === 'E1').labourPlan.fixes.length, 1);
  });
  await test('CD-653-01: transport: Correct contractor moves the transport line and its unpaid expense', async () => {
    await openSheet('E1'); await view('costs');
    const d0 = await dump(), x0 = expOf(d0, 'E1', 'Operations|Transport – वाहतूक|kb');
    await correct('E1', 'X2', 'kc');
    const d = await dump(), x = d.expenses.find(y => y.id === x0.id), e = d.events.find(y => y.id === 'E1');
    assert.deepEqual([x.venId, x.amt], ['kc', 2500]); assert.equal(e.labour.expIds['Operations|Transport – वाहतूक|kc'], x0.id);
    assert.deepEqual(e.labourPlan.fixes.map(f => [f.row, f.from, f.to]), [['U1', 'ka', 'kp'], ['X2', 'kb', 'kc']]);
    assert.equal(evTotal(d, 'E1'), evTotal(d0, 'E1'));
  });
  await test('CD-653-01: a sheet saved before 5.1.0 (old key, sheet contractor): locked; the correction moves the old expense', async () => {
    await openSheet('E3'); await view('costs');
    await openLine(0);
    assert.equal(await p.locator('[data-lab="0"] [data-k="venId"]').count(), 0);
    await correct('E3', 'L0', 'kb');
    const d = await dump(), e = d.events.find(x => x.id === 'E3'), x = d.expenses.find(y => y.id === 'old1');
    assert.deepEqual([x.venId, x.amt, x.evId], ['kb', 1000, 'E3']);
    assert.equal(e.labour.expIds[`Labour|${BOYS}|kb`], 'old1'); assert.equal(e.labour.expIds[`Labour|${BOYS}`], undefined);
    assert.equal(e.labour.rows[0].venId, 'kb');
    assert.deepEqual(e.labourPlan.fixes.map(f => [f.row, f.from, f.to]), [['L0', 'ka', 'kb']]);
  });
  await test('CD-653-01: with a bill total (one contractor), correcting one of two lines is refused with the reason; nothing changes', async () => {
    await openSheet('E4'); await p.locator('#btn-save-lab').click(); await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(300);
    const d0 = await dump(); assert.equal(evTotal(d0, 'E4'), 500000, '₹5,000 as billed');
    await openSheet('E4'); await view('costs');
    const i = await idx('E4', 'G'); await openLine(i);
    await p.locator(`[data-lab-cc="${i}"]`).click(); await p.waitForSelector('#ask-modal.active'); await p.selectOption('#lab-cc-ven', 'kb'); await ask('Correct'); await p.waitForTimeout(300);
    assert.match(await p.locator('#lab-err').innerText(), /Several contractors/);
    assert.deepEqual(await dump(), d0);
  });
  await test('CD-653-01: with a bill total, correcting the sheet\'s one contractor keeps the bill and its adjustment', async () => {
    await openSheet('E5'); await p.locator('#btn-save-lab').click(); await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); await p.waitForTimeout(300);
    const d0 = await dump(), x0 = expOf(d0, 'E5', `Labour|${BOYS}|ka`);
    assert.equal(x0.amt, 3000, '₹2,500 of lines + ₹500 bill adjustment');
    await openSheet('E5'); await view('costs'); await correct('E5', 'S', 'kb');
    const d = await dump(), x = d.expenses.find(y => y.id === x0.id);
    assert.deepEqual([x.venId, x.amt], ['kb', 3000]); assert.equal(evTotal(d, 'E5'), 300000);
    assert.equal(d.events.find(e => e.id === 'E5').labour.billTotal, 3000);
  });

  /* ───────── CD-653-02: line integrity (on screen and at save level) ───────── */
  await test('CD-653-02: on screen, a line with attendance by day or in a package cannot be deleted, retyped or switched; no copy', async () => {
    await openSheet('E2'); await view('costs');
    for (const [id, note] of [['D1', /Has attendance by day: kept/], ['PK', /Has attendance by day: kept/], ['PJ', /In a package: kept/]]) {
      const i = await idx('E2', id); await openLine(i);
      assert.equal(await p.locator(`[data-lab-del="${i}"]`).count(), 0, id + ': no delete');
      assert.match(await p.locator(`#lab-rows`).innerText(), note);
      assert.ok(await p.locator(`[data-lab="${i}"] [data-k="role"]`).isDisabled(), id + ': worker type kept'); }
    assert.equal(await p.locator('[data-lab-job]').count() + await p.locator('[data-lab="' + await idx('E2', 'D1') + '"] .job-switch').count(), 0, 'no by-order switch for them');
    assert.ok(await p.locator('#btn-lab-copy').isHidden(), 'copy from another event is not offered');
    const d2 = await idx('E2', 'D2'); await openLine(d2); assert.equal(await p.locator(`[data-lab-del="${d2}"]`).count(), 1, 'a line without recorded work can still be removed');
  });
  await test('CD-653-02: at save level the database refuses each such change; nothing is saved', async () => {
    const r = await p.evaluate(async ({ GHATI, ROJIYA }) => {
      const db = await import('./db.js'); const cur = await db.getOne('events', 'E2'); const out = [];
      const tryPut = async (name, f) => { const e = JSON.parse(JSON.stringify(cur)); delete e._rev; f(e); let m = ''; try { await db.putChecked('events', e, cur); } catch (x) { m = x.message; } out.push([name, m]); };
      const rows = e => e.labour.rows, row = (e, id) => rows(e).find(x => x.id === id);
      await tryPut('delete', e => { e.labour.rows = rows(e).filter(x => x.id !== 'D1'); });
      await tryPut('worker type', e => { row(e, 'D1').role = ROJIYA; });
      await tryPut('by order', e => { Object.assign(row(e, 'D1'), { job: true, people: 6 }); });
      await tryPut('package price deleted', e => { e.labour.rows = rows(e).filter(x => x.id !== 'PJ'); });
      await tryPut('package price contractor', e => { row(e, 'PJ').venId = 'ka'; });
      await tryPut('packaged line contractor', e => { row(e, 'PK').venId = 'ka'; });
      await tryPut('plain contractor change on a dated line', e => { row(e, 'D1').venId = 'kb'; });
      await tryPut('copy from another event', e => { e.labour.rows = [{ id: 'C1', role: GHATI, venId: 'ka', rate: 700, counts: { e: 6 } }]; });
      return { out, same: JSON.stringify(await db.getOne('events', 'E2')) === JSON.stringify(cur) };
    }, { GHATI, ROJIYA });
    for (const [name, m] of r.out) assert.match(m, /cannot|keeps|only through|kept|first/i, name + ': ' + m);
    assert.ok(r.same, 'the stored event is unchanged');
  });

  /* ───────── CD-653-03: "Same as confirmed" never offers the same people twice ───────── */
  await test('CD-653-03: own confirmations go to their line; unassigned ones are shared and never offered in full twice', async () => {
    await openSheet('E2'); await view('att');
    const sugg = async row => { const b = p.locator(`[data-att-fill="${N4}|${row}"]:not([data-v="0"])`); return (await b.count()) && !(await b.isHidden()) ? Number(await b.getAttribute('data-v')) : 0; };
    assert.equal(await sugg('B1'), 10, 'B1: the 10 confirmed for that line');
    assert.equal(await sugg('B2'), 6, 'B2: the 6 confirmed with no line named');
    assert.equal(await sugg('B3'), 6, 'B3: the same 6 while nobody has been entered for them');
    assert.match(await p.locator(`[data-att="${N4}|B1"] .lab-att-who`).innerText(), /confirmed for this line 10/);
    await p.locator(`[data-att-fill="${N4}|B2"]:not([data-v="0"])`).click(); await p.waitForTimeout(150);
    assert.equal(await p.inputValue(`[data-att-k="${N4}|B2"]`), '6');
    assert.equal(await sugg('B3'), 0, 'once B2 has the 6, B3 is not offered them again');
    await p.fill(`[data-att-k="${N4}|B2"]`, '4'); await p.waitForTimeout(150);
    assert.equal(await sugg('B3'), 2, 'partial: B2 has 4 of the 6, B3 is offered the other 2');
  });
  await test('CD-653-03: explicit 0, partial attendance and extra workers', async () => {
    await p.locator(`[data-att-fill="${N4}|B1"][data-v="0"]`).click(); await p.waitForTimeout(150);
    assert.equal(await p.inputValue(`[data-att-k="${N4}|B1"]`), '0', 'Nobody came = 0, kept');
    assert.equal((await p.locator(`[data-att-over="${N4}"]`).innerText()).trim(), '');
    await p.fill(`[data-att-k="${N4}|B1"]`, '7'); await p.waitForTimeout(150);
    assert.equal((await p.locator(`[data-att-over="${N4}"]`).innerText()).trim(), '', 'partial: fewer than confirmed is not extra');
    await p.fill(`[data-att-k="${N4}|B1"]`, '12'); await p.fill(`[data-att-k="${N4}|B2"]`, '6'); await p.fill(`[data-att-k="${N4}|B3"]`, '2'); await p.waitForTimeout(150);
    assert.match(await p.locator(`[data-att-over="${N4}"]`).innerText(), /Sample Contractor kb: 4 more than they confirmed \(16\) – extra workers/);
    await p.locator('#btn-save-lab').click(); await settle();
    const e = await stored('E2'), att = id => e.labourPlan.att.find(a => a.need === N4 && a.row === id)?.n;
    assert.deepEqual([att('B1'), att('B2'), att('B3')], [12, 6, 2], 'what was typed is what is saved: extra workers are paid as entered');
  });

  /* ───────── CD-653-05: the message says exactly the stored terms ───────── */
  const dayBlock = (msg, head) => { const i = msg.indexOf(head); assert.ok(i >= 0, `"${head}" heads its lines in:\n${msg}`); const rest = msg.slice(i + head.length); const j = rest.search(/\n\S[^\n]*:\n|\n\n/); return rest.slice(0, j < 0 ? undefined : j); };
  await test('CD-653-05: the first order lists each day\'s lines; a line with no time of its own uses the planned time', async () => {
    await openSheet('E2'); await view('orders');
    await p.locator('#lab-v-orders [data-action="lab-send"][data-id="ka"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    await p.locator('#lo-wa').click(); await ask('Send on WhatsApp');
    const msg = (await opened()).at(-1), e = await stored('E2'), o = e.labourOrders.find(x => x.venId === 'ka'), m = o.messages.at(-1);
    assert.equal(m.text, msg, 'the stored message is the one opened');
    const d12 = dayBlock(msg, 'Sat, 12 Dec:'), d13 = dayBlock(msg, 'Sun, 13 Dec:');
    assert.match(d12, /• Ghati – 6 \(Evening, report 4:00 PM\)\n• Ghati – 8 \(Night, report 10:00 PM, ends after midnight\)/, 'evening before night; the planned 4:00 PM');
    assert.match(d13, /• Ghati – 8 \(Morning, report 5:30 AM\)/, 'its own time, not the planned 5:00 AM');
    // Every stored term appears exactly as stored
    const nd = id => e.labourPlan.needs.find(n => n.id === id);
    for (const t of m.terms.lines) assert.equal(nd(t.need) ? 1 : 0, 1);
    assert.deepEqual(m.terms.lines.map(t => [t.qty, t.time || nd(t.need).time]).sort(), [[6, '16:00'], [8, '05:30'], [8, '22:00']]);
    await p.locator('#lo-status [data-action="lo-sent"]').click(); await p.waitForTimeout(400);
  });
  await test('CD-653-05: a reduction names the day and shift of each line, in English and Marathi', async () => {
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await p.evaluate(async ({ GHATI, D12, D13 }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js'); const ev = await db.getOne('events', 'E2');
      const out = LO.saveOrderDraft(ev, { venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines: [
        { kind: 'shift', src: 'D1', role: GHATI, date: D12, shift: 'e', time: '', qty: 6 },
        { kind: 'shift', src: 'D1', role: GHATI, date: D12, shift: 'n', time: '22:00', qty: 8 },
        { kind: 'shift', src: 'D1', role: GHATI, date: D13, shift: 'm', time: '05:30', qty: 5 }] }, () => 'X' + Math.random().toString(36).slice(2, 8), new Date().toISOString());
      const { _rev, ...r } = ev; await db.putChecked('events', { ...r, labourOrders: out.labourOrders, labourPlan: out.labourPlan }, ev); }, { GHATI, D12, D13 });
    await openSheet('E2'); await view('orders');
    await p.locator('#lab-v-orders [data-action="lab-send"][data-id="ka"]').click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(300);
    const en = await p.locator('#lo-text').inputValue();
    assert.match(en, /^Namaste! Fewer people needed\./);
    assert.match(dayBlock(en, 'Sun, 13 Dec:'), /• Ghati – 5 \(Morning, report 5:30 AM\)/);
    assert.match(dayBlock(en, 'Sat, 12 Dec:'), /• Ghati – 6 \(Evening, report 4:00 PM\)/);
    await p.selectOption('#lo-lang', 'mr'); await p.waitForTimeout(200);
    const mr = await p.locator('#lo-text').inputValue();
    assert.match(mr, /^नमस्कार! कमी लोक हवेत\./);
    assert.match(mr, /घाटी – 5 \(सकाळ, हजर 5:30 AM\)/); assert.match(mr, /घाटी – 6 \(संध्याकाळ, हजर 4:00 PM\)/);
    assert.match(mr, /शनि, १२ डिसें:\n• घाटी – 6 \(संध्याकाळ[^\n]*\n• घाटी – 8 \(रात्र, हजर 10:00 PM, मध्यरात्रीनंतर संपेल\)\nरवि, १३ डिसें:\n• घाटी – 5 \(सकाळ, हजर 5:30 AM\)/, 'each day heads its own lines in Marathi too');
    await p.locator('#lo-wa').click(); await ask('Send on WhatsApp');
    const sent = (await opened()).at(-1), m = (await stored('E2')).labourOrders.find(x => x.venId === 'ka').messages.at(-1);
    assert.equal(sent, mr); assert.equal(m.kind, 'reduction'); assert.equal(m.text, mr);
    await p.locator('#lo-status [data-action="lo-sent"]').click(); await p.waitForTimeout(400);
  });
  await test('CD-653-05: a cancellation lists what was last told, by day and shift (Marathi)', async () => {
    await p.locator('#lo-status [data-action="lo-cancel"]').click(); await p.waitForSelector('#ask-modal.active');
    await p.fill('#lo-cxl-why', 'Postponed'); await ask('Cancel order'); await ask('Send on WhatsApp');
    const msg = (await opened()).at(-1);
    assert.match(msg, /^नमस्कार! स्टाफ बुकिंग रद्द\./);
    assert.match(msg, /• घाटी – 6 \(शनि, १२ डिसें, संध्याकाळ, हजर 4:00 PM\)/); assert.match(msg, /• घाटी – 8 \(शनि, १२ डिसें, रात्र, हजर 10:00 PM, मध्यरात्रीनंतर संपेल\)/); assert.match(msg, /• घाटी – 5 \(रवि, १३ डिसें, सकाळ, हजर 5:30 AM\)/);
    assert.doesNotMatch(msg, /Postponed/);
  });
  await test('CD-653-05: a cancellation in English, two days', async () => {
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await p.locator('#lo-who').selectOption('kc').catch(async () => { await p.keyboard.press('Escape'); });
    if (!(await p.locator('#lo-modal.active').count())) { await openSheet('E2'); await view('orders'); await p.locator('#lab-v-orders [data-action="lab-send"][data-id="kc"]').click(); await p.waitForSelector('#lo-modal.active'); }
    await p.waitForTimeout(300);
    await p.locator('#lo-status [data-action="lo-cancel"]').click(); await p.waitForSelector('#ask-modal.active');
    await p.fill('#lo-cxl-why', 'Event changed'); await ask('Cancel order'); await ask('Send on WhatsApp');
    const msg = (await opened()).at(-1);
    assert.match(msg, /^Namaste! Staff booking cancelled\./);
    assert.match(msg, /• Ghati – 2 \(Sat, 12 Dec, Evening, report 4:00 PM\)/); assert.match(msg, /• Ghati – 3 \(Sun, 13 Dec, Morning, report 6:00 AM\)/);
  });

  await test('no page errors', async () => assert.deepEqual(errors, []));
  await browser.close();
  console.log(failed ? 'labour CD-653 FAIL' : 'labour CD-653: contractor identity, line integrity, same as confirmed, correction history, exact messages PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('labour CD-653 FAIL'); process.exitCode = 1; });
