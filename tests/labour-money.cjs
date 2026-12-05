// v6.5.0 Stage 1 (design rev 5 §0, §12 B): money from dated attendance. A labour sheet written the v6.5.0 way (each dated
// line's shift counts = the totals of its dated entries, written by labour-orders.js; a package as a by-order line with
// no-rate attendance lines) is saved by the labour sheet's EXISTING save, on this build and on the released v6.4.0 build
// (from its git tag). Every expense must equal the figure worked out by hand (₹68,650 in all, checked in whole paise);
// repeated saves create no duplicate; cancelling a need after the work changes no money (S-A); every expense is on the
// event, whatever day the work was done. Synthetic data, fresh browser profiles, local servers only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const http = require('node:http'), path = require('node:path'), assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { chromium, devices } = require('playwright');
process.chdir(path.resolve(__dirname, '..'));

const GHATI = 'Ghati – घाटी', ROJIYA = 'Rojiya Labour – रोजीया मजूर', BOYS = 'Boys – बॉईज', CHINESE = 'Chinese Cook – चायनीज आचारी';
const T = '2026-12-01T10:00:00.000Z';
const N = (id, role, date, shift, time, req, ends = 'same') => ({ id, role, date, shift, time, ends, req, at: T });
const NEEDS = [
  N('GE12', GHATI, '2026-12-12', 'e', '16:00', 14), N('GN12', GHATI, '2026-12-12', 'n', '22:00', 16, 'next'),   // the night ends after midnight: one shift, one charge
  N('GM13', GHATI, '2026-12-13', 'm', '05:00', 16), N('RN12', ROJIYA, '2026-12-12', 'n', '22:00', 9), N('RN13', ROJIYA, '2026-12-13', 'n', '21:00', 9),
  N('BM13', BOYS, '2026-12-13', 'm', '08:00', 20), N('BE12', BOYS, '2026-12-12', 'e', '16:00', 5)];
const ATT = [ // [line, need, worker-shifts]
  ['GE', 'GE12', 6], ['GE', 'GM13', 8], ['GN', 'GN12', 8],              // contractor A's Ghati: ₹700 line on two days, ₹800 line for the night
  ['RJ', 'RN12', 9], ['RJ', 'RN13', 0],                                // Rojiya: an explicit 0 on the event day
  ['B1', 'BM13', 18], ['B2', 'BM13', 2],                               // Boys: A sent 18, C filled the shortage with 2
  ['G3', 'GE12', 8], ['G3', 'GN12', 8], ['G3', 'GM13', 8],              // the same 8 Ghati on three payable shifts
  ['PK', 'BE12', 5], ['PK', 'BM13', 5]];                               // the package contractor's workers: no rate
const R = (id, role, venId, rate) => ({ id, role, venId, rate, counts: {} });
const DATA = { version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: ['ka', 'kb', 'kc', 'kp', 'kx'].map((id, i) => ({ id, name: 'Sample Contractor ' + id, cat: 'Labour', phone: '900000020' + i })),
  events: [{ id: 'E', name: 'Sample Lunch', date: '2026-12-13', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 300000, guests: 500, photoIds: [],
    labourPlan: { needs: NEEDS, att: ATT.map(([row, need, n], i) => ({ id: 'A' + i, need, row, n, at: T })), review: [],
      pkgs: [{ id: 'P1', row: 'PJ', venId: 'kp', covers: [{ need: 'BE12', row: 'PK' }, { need: 'BM13', row: 'PK' }], incl: ['travel'], at: T }] },
    labour: { mode: '', expIds: {}, rows: [
      R('GE', GHATI, 'ka', 700), R('GN', GHATI, 'ka', 800), R('RJ', ROJIYA, 'kb', 650), R('B1', BOYS, 'ka', 600), R('B2', BOYS, 'kc', 600), R('G3', GHATI, 'kx', 700),
      R('PK', BOYS, 'kp', 0),
      { id: 'PJ', role: BOYS, job: true, people: 5, rate: 9000, fare: 1000, fareIn: true, venId: 'kp', note: 'Package: two shifts, transport included' },
      { id: 'CH', role: CHINESE, job: true, people: 3, rate: 4500, fare: 600, venId: 'kc', meal: 'lunch', date: '2026-12-13', dishes: ['Veg Manchurian'] },
      { id: 'X1', kind: 'x', extra: 'other', label: 'Overtime', count: 2, rate: 600, venId: 'ka' },
      { id: 'X2', kind: 'x', extra: 'travel', label: 'Tempo', count: 1, rate: 2500, venId: 'kb' }] } }] };
// Worked out by hand (cat|head|contractor → ₹)
const EXP = {
  [`Labour|${GHATI}|ka`]: 6 * 700 + 8 * 700 + 8 * 800,   // 4,200 + 5,600 + 6,400 = 16,200: two rates, one contractor, one expense
  [`Labour|${ROJIYA}|kb`]: 9 * 650,                       // 5,850: the explicit 0 adds nothing
  [`Labour|${BOYS}|ka`]: 18 * 600,                        // 10,800
  [`Labour|${BOYS}|kc`]: 2 * 600,                         // 1,200: the contractor who filled the shortage
  [`Labour|${GHATI}|kx`]: 24 * 700,                       // 16,800: 8 workers × 3 payable shifts = 24 worker-shifts
  [`Labour|${BOYS}|kp`]: 9000,                            // the package only: transport included, no-rate attendance adds nothing
  [`Labour|${CHINESE}|kc`]: 4500, [`Operations|Transport – वाहतूक|kc`]: 600,   // a cook per job, never per shift, + transport
  [`Labour|Other Labour Work – इतर काम|ka`]: 1200, [`Operations|Transport – वाहतूक|kb`]: 2500 };
const TOTAL_PAISE = 6865000;   // ₹68,650
const COUNTS = { GE: { e: 6, m: 8 }, GN: { n: 8 }, RJ: { n: 9 }, B1: { m: 18 }, B2: { m: 2 }, G3: { e: 8, n: 8, m: 8 }, PK: { e: 5, m: 5 } };

const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
function serveTag(tag) {
  const files = new Map();
  for (const f of execFileSync('git', ['ls-tree', '-r', '--name-only', tag, 'public'], { encoding: 'utf8' }).split('\n').filter(Boolean))
    files.set('/' + f.slice('public/'.length), execFileSync('git', ['show', `${tag}:${f}`], { maxBuffer: 2e7 }));
  const server = http.createServer((req, res) => { let key = new URL(req.url, 'http://local').pathname; if (key === '/') key = '/index.html';
    const body = files.get(key); if (!body) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(key)] || 'text/plain', 'Cache-Control': 'no-store' }); res.end(body); });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  let failed = 0; const errors = [];
  const test = async (n, f) => { try { await f(); console.log(n + ' PASS'); } catch (e) { failed++; console.error(e.message); console.log(n + ' FAIL'); } };
  const open = async url => { const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })).newPage();
    p.setDefaultTimeout(15000); p.on('pageerror', e => errors.push(e.message)); await p.goto(url); await p.waitForSelector('#kpi .card'); return p; };
  const dump = p => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const byKey = async p => { const d = await dump(p), m = {}; for (const x of d.expenses.filter(x => x.evId === 'E')) { const k = `${x.cat}|${x.head}|${x.venId || ''}`; m[k] = (m[k] || 0) + x.amt; } return { m, d }; };
  const saveSheet = async p => { await p.reload(); await p.waitForSelector('#kpi .card'); await p.locator('#n-events:visible').click();
    await p.locator('#ev-list [data-action="evdetail"][data-id="E"]:visible').click(); await p.waitForSelector('#tab-evdetail .detail-name');
    await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.locator('#btn-save-lab').click();
    await p.waitForSelector('#lab-modal.active', { state: 'detached', timeout: 3000 }).catch(() => {});
    await p.waitForFunction(() => !document.querySelector('#lab-modal.active')); };

  // The v6.5.0 way of writing the sheet: dated entries → the lines' shift totals (labour-orders.js), on this build
  const cur = await open(BASE_URL);
  const written = await cur.evaluate(async d => { const L = await import('./labour-orders.js'); const ev = d.events[0];
    const w = L.applyDatedAttendance(ev, ev.labour.rows.filter(r => !L.isJobRow(r) && !L.isExtraRow(r)).map(r => r.id));
    return { ...d, events: [{ ...ev, labour: { ...ev.labour, rows: w.rows }, labourPlan: w.labourPlan }] }; }, DATA);
  await test('dated entries are written into each line\'s shift totals (the explicit 0 dropped, as 6.4.0 does)', async () => {
    for (const [id, c] of Object.entries(COUNTS)) assert.deepEqual(written.events[0].labour.rows.find(r => r.id === id).counts, c, id);
  });
  await test('the cost check finds no rate gap for the package\'s no-rate lines and no package double charge', async () => {
    const keys = await cur.evaluate(async ev => (await import('./labour-orders.js')).labourCostCheck(ev, [], new Date(2026, 11, 20)).items.map(i => i.key), written.events[0]);
    assert.deepEqual(keys.filter(k => /^(rate|pkgrate|pkgincl|pkgover):/.test(k)), []);
  });

  const tag = await serveTag('v6.4.0');
  for (const [label, p] of [['this build', cur], ['the released v6.4.0', await open(tag.url)]]) {
    await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, written);
    let first;
    await test(`${label}: the existing sheet save makes every expense exactly as worked out by hand`, async () => { await saveSheet(p); first = await byKey(p); assert.deepEqual(first.m, EXP); });
    await test(`${label}: total ₹68,650 in whole paise`, async () => {
      assert.equal(first.d.expenses.filter(x => x.evId === 'E').reduce((s, x) => s + Math.round(x.amt * 100), 0), TOTAL_PAISE); });
    await test(`${label}: two more saves create no duplicate and change no amount`, async () => {
      const ids = first.d.expenses.map(x => x.id).sort(); await saveSheet(p); await saveSheet(p); const again = await byKey(p);
      assert.deepEqual(again.m, EXP); assert.deepEqual(again.d.expenses.map(x => x.id).sort(), ids); });
    await test(`${label}: the dated entries and plan are kept by the sheet save`, async () => {
      const ev = (await dump(p)).events[0]; assert.equal(JSON.stringify(ev.labourPlan), JSON.stringify(written.events[0].labourPlan)); });
    await test(`${label}: every expense is on the event and dated the event day, whatever day the work was done`, async () => {
      const d = await dump(p); assert.ok(d.expenses.length && d.expenses.every(x => x.evId === 'E' && x.date === '2026-12-13')); });
  }
  await test('S-A: cancelling the Boys need after the work leaves the totals, and so the money, unchanged', async () => {
    const ev = (await dump(cur)).events[0];
    const next = await cur.evaluate(async ev => { const L = await import('./labour-orders.js'); ev.labourPlan.needs.find(n => n.id === 'BM13').cancel = { at: '2026-12-13T12:00:00.000Z', reason: 'called off late' };
      const w = L.applyDatedAttendance(ev); return { ...ev, labour: { ...ev.labour, rows: w.rows }, labourPlan: w.labourPlan }; }, ev);
    assert.deepEqual(next.labour.rows.find(r => r.id === 'B1').counts, { m: 18 });
    await cur.evaluate(async ([ev, prev]) => { const db = await import('./db.js'); const { _rev, ...rec } = ev; await db.putChecked('events', rec, prev); }, [next, ev]);
    await saveSheet(cur); assert.deepEqual((await byKey(cur)).m, EXP);
  });
  await test('no page errors', async () => assert.deepEqual(errors, []));
  tag.server.close(); await browser.close();
  if (failed) process.exitCode = 1; console.log(failed ? 'labour money FAIL' : 'labour money PASS');
})();
