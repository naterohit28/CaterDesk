// v6.5.0 Stage 1 (design rev 5 §12 A): rollback. This build writes an event's labour plan (needs on several days, dated
// attendance with its written totals, a package, a cost decision) and labour orders (sent, confirmed, cancelled, a cook
// job, Marathi text) through its own checked save. The released v6.4.0 (from its git tag) then uses that event through
// every everyday path: event edit, reschedule, labour sheet saves, a separate expense, readable backup, restore on a new
// device, merge, an older backup merged on top, delete and Undo. Both lists must come through byte for byte, and this
// build must accept them again and notice the one line 6.4.0 changed by hand. One local server serves either build on
// the same address (so both builds see the same browser storage). Synthetic data, fresh profiles.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { chromium, devices } = require('playwright');
process.chdir(path.resolve(__dirname, '..'));
const mime = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const old = new Map();
for (const f of execFileSync('git', ['ls-tree', '-r', '--name-only', 'v6.4.0', 'public'], { encoding: 'utf8' }).split('\n').filter(Boolean))
  old.set('/' + f.slice('public/'.length), execFileSync('git', ['show', `v6.4.0:${f}`], { maxBuffer: 2e7 }));
let serveOld = false;
const server = http.createServer((req, res) => {
  let key = new URL(req.url, 'http://local').pathname; if (key === '/') key = '/index.html';
  let body = null;
  if (serveOld) body = old.get(key) || null;
  else { const file = path.resolve('public', '.' + key); if (file.startsWith(path.resolve('public') + path.sep) && fs.existsSync(file)) body = fs.readFileSync(file); }
  if (!body) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': mime[path.extname(key)] || 'text/plain', 'Cache-Control': 'no-store' }); res.end(body);
});

const BOYS = 'Boys – बॉईज', GHATI = 'Ghati – घाटी', CHINESE = 'Chinese Cook – चायनीज आचारी', T = '2026-12-01T10:00:00.000Z';
const BASE = { version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'k1', name: 'Sample Boys One', cat: 'Labour', phone: '9000000101' }, { id: 'k2', name: 'Sample Boys Two', cat: 'Labour', phone: '9000000102' },
    { id: 'k3', name: 'Sample Package Team', cat: 'Labour', phone: '9000000103' }],
  events: [{ id: 'E1', name: 'Sample Gala', date: '2026-12-10', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 100000, guests: 100, photoIds: [], meals: ['dinner'],
    labour: { mode: '', expIds: {}, rows: [
      { id: 'R1', role: BOYS, venId: 'k1', rate: 0, counts: {} }, { id: 'R2', role: BOYS, venId: 'k2', rate: 0, counts: {} },
      { id: 'R3', role: GHATI, venId: 'k1', rate: 700, counts: {} }, { id: 'R4', role: BOYS, venId: 'k3', rate: 0, counts: {} },
      { id: 'PJ', role: BOYS, job: true, people: 10, rate: 9000, fare: 0, fareIn: true, venId: 'k3', note: 'Package' },
      { id: 'CH', role: CHINESE, job: true, people: 3, rate: 4500, fare: 0, venId: 'k3', meal: 'dinner', date: '2026-12-10', time: '17:00', dishes: ['Veg Manchurian', 'Hakka Noodles'] }] } },
    { id: 'E2', name: 'Sample Small Do', date: '2026-12-20', venue: 'Sample Lawn', type: 'Wedding – लग्न', billing: 20000, guests: 30, photoIds: [] }] };

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const URL_ = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-labour-rt-'));
  let failed = 0; const errors = [];
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const open = async () => { const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 }, acceptDownloads: true, serviceWorkers: 'block' });
    const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', e => errors.push(e.message));
    await p.goto(URL_); await p.waitForSelector('#kpi .card'); return { ctx, p }; };
  const { p } = await open();
  const dump = (pg = p) => pg.evaluate(async () => (await import('./db.js')).exportAllData());

  // 1. This build writes the plan and orders through its own checked save (validated, history-checked)
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, BASE);
  const written = await p.evaluate(async T => {
    const L = await import('./labour-orders.js'), db = await import('./db.js');
    const prev = await db.getOne('events', 'E1'), ev = structuredClone(prev); delete ev._rev;
    const BOYS = 'Boys – बॉईज', GHATI = 'Ghati – घाटी';
    ev.labourPlan = { needs: [
      { id: 'LN1', role: BOYS, date: '2026-12-09', shift: 'e', time: '15:00', ends: 'same', req: 10, at: T },
      { id: 'LN2', role: BOYS, date: '2026-12-10', shift: 'e', time: '15:00', ends: 'same', req: 20, purpose: 'Service', at: T },
      { id: 'LN3', role: GHATI, date: '2026-12-09', shift: 'n', time: '22:00', ends: 'next', req: 8, purpose: 'Cutting, prep', at: T },
      { id: 'LN4', role: GHATI, date: '2026-12-10', shift: 'm', time: '', ends: 'same', req: null, at: T }],
      att: [{ id: 'A1', need: 'LN3', row: 'R3', n: 8, note: 'मागील गेट', at: T }, { id: 'A2', need: 'LN4', row: 'R3', n: 6, at: T }, { id: 'A3', need: 'LN2', row: 'R4', n: 10, at: T }],
      pkgs: [{ id: 'P1', row: 'PJ', venId: 'k3', covers: [{ need: 'LN2', row: 'R4' }], incl: ['travel'], note: 'Ten boys, transport included', at: T }],
      review: [{ key: 'meals', d: 'na', reason: 'Food from our kitchen', fp: 'x', at: T }] };
    const w = L.applyDatedAttendance(ev, ['R3']); ev.labour = { ...ev.labour, rows: w.rows }; ev.labourPlan = w.labourPlan;
    const mk = (id, venId, lang, lines) => ({ id, venId, lang, draft: { note: lang === 'mr' ? 'मागील गेटने या – use the back gate' : '', rates: false, ingr: true, lines },
      messages: [], log: [{ n: 1, at: T, k: 'created' }], cancel: null, forDate: '2026-12-10', seq: 1, at: T });
    const log = (o, e) => { o.seq += 1; o.log.push({ n: o.seq, at: T, ...e }); };
    const expose = (o, status = 'sent') => { const v = (o.messages.slice(-1)[0]?.v || 0) + 1;
      o.messages.push({ v, kind: v === 1 ? 'order' : 'revision', lang: o.lang, text: o.lang === 'mr' ? `नमस्कार! कामगार ऑर्डर v${v}` : `Namaste! Labour order v${v}`, terms: L.currentTerms(ev, o), status, at: T });
      log(o, { k: 'exposed', v }); if (status === 'sent') log(o, { k: 'sent', v }); return v; };
    const o1 = mk('LO1', 'k1', 'mr', [{ id: 'L1', kind: 'shift', need: 'LN2', qty: 15 }, { id: 'L2', kind: 'shift', need: 'LN1', qty: 10, time: '14:30' }]);
    const o2 = mk('LO2', 'k2', 'en', [{ id: 'L1', kind: 'shift', need: 'LN2', qty: 4 }]);
    const o3 = mk('LO3', 'k3', 'en', [{ id: 'L1', kind: 'cook', row: 'CH', qty: null }]);
    ev.labourOrders = [o1, o2, o3];
    expose(o1); o1.draft.lines[0].qty = 16; log(o1, { k: 'qty', line: 'L1', from: 15, to: 16 }); const v2 = expose(o1); log(o1, { k: 'confirmed', line: 'L1', v: v2, to: 12 });
    expose(o2); o2.cancel = { at: T, reason: 'Enough boys', comm: 'prepared' }; log(o2, { k: 'cancel-prepared' });
    const v3 = expose(o3, 'opened'); log(o3, { k: 'confirmed', line: 'L1', v: v3, to: 3 });
    await db.putChecked('events', ev, prev);
    const e2prev = await db.getOne('events', 'E2'), e2 = structuredClone(e2prev); delete e2._rev;
    e2.labourPlan = { needs: [{ id: 'LN1', role: BOYS, date: '2026-12-20', shift: 'e', time: '', ends: 'same', req: 5, at: T }], att: [], pkgs: [], review: [] };
    e2.labourOrders = [mk('LO1', 'k2', 'en', [{ id: 'L1', kind: 'shift', need: 'LN1', qty: 5 }])];
    await db.putChecked('events', e2, e2prev);
    const s = await db.getAll('events'); return Object.fromEntries(s.map(e => [e.id, JSON.stringify([e.labourPlan, e.labourOrders])]));
  }, T);
  const kept = async (pg = p, id = 'E1') => { const ev = (await dump(pg)).events.find(e => e.id === id); assert.ok(ev, 'event present');
    assert.equal(JSON.stringify([ev.labourPlan, ev.labourOrders]), written[id], 'labour plan and orders unchanged'); return ev; };
  await test('this build writes the plan and orders through its own checked save', async () => { await kept(); await kept(p, 'E2'); });

  // 2. Roll back to the released v6.4.0
  serveOld = true;
  const openEvent = async id => { await p.goto(URL_); await p.waitForSelector('#kpi .card'); await p.locator('#n-events:visible').click();
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).click(); await p.waitForSelector('#tab-evdetail .detail-name'); await p.waitForTimeout(200); };
  const toastText = async () => { await p.waitForSelector('#toast.show'); return p.locator('#toast-msg').textContent(); };
  const askFirst = async () => { await p.waitForTimeout(500); if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(500); } };
  const lineOpen = async i => { const s = p.locator(`#lab-rows [data-lab="${i}"] > .lab-sum`); if (await s.getAttribute('aria-expanded') !== 'true') { await s.click(); await p.waitForTimeout(150); } };
  await test('the released v6.4.0 opens the event', async () => { await openEvent('E1');
    assert.equal(await p.evaluate(() => document.getElementById('app-build').textContent), 'v6.4.0');
    assert.equal(await p.evaluate(() => fetch('./labour-orders.js').then(r => r.status)), 404, 'the old build, without the v6.5.0 module'); await kept(); });

  await test('6.4.0: edit and save the event (venue changed)', async () => {
    await openEvent('E1'); await p.locator('#hdr-edit').click(); await p.waitForSelector('#ev-modal.active');
    await p.fill('#ev-venue', 'Sample Hall 2'); await p.locator('#btn-save-event').click(); await p.waitForTimeout(700);
    assert.equal((await kept()).venue, 'Sample Hall 2');
  });
  await test('6.4.0: reschedule (event date moved)', async () => {
    await openEvent('E1'); await p.locator('#hdr-edit').click(); await p.waitForSelector('#ev-modal.active');
    await p.fill('#ev-date', '2026-12-11'); await p.locator('#btn-save-event').click(); await askFirst();
    assert.equal((await kept()).date, '2026-12-11');
  });
  await test('6.4.0: labour sheet saved with attendance and rates (expenses made by the existing save)', async () => {
    await openEvent('E1'); await p.locator('[data-action="lab-edit"]').evaluate(b => b.click()); await p.waitForSelector('#lab-modal.active');
    for (const [i, n] of [[0, 14], [1, 4]]) { await lineOpen(i); await p.locator(`[data-lab="${i}"] [data-k="c-e"]`).fill(String(n)); await p.locator(`[data-lab="${i}"] [data-k="rate"]`).fill('600'); }
    await p.locator('#btn-save-lab').click(); await askFirst();
    const ev = await kept(); assert.deepEqual(ev.labour.rows.slice(0, 3).map(r => r.counts), [{ e: 14 }, { e: 4 }, { n: 8, m: 6 }]);
    const m = {}; for (const x of (await dump()).expenses.filter(e => e.evId === 'E1')) m[`${x.head}|${x.venId}`] = x.amt;
    assert.deepEqual(m, { [`${BOYS}|k1`]: 8400, [`${BOYS}|k2`]: 2400, [`${GHATI}|k1`]: 9800, [`${BOYS}|k3`]: 9000, [`${CHINESE}|k3`]: 4500 });
  });
  await test('6.4.0: a separate expense recorded for the event', async () => {
    await p.goto(URL_); await p.waitForSelector('#kpi .card');
    await p.locator('.qa[data-id="expense"]').click(); await p.waitForSelector('#exp-modal.active');
    await p.fill('#exp-amt', '1500'); await p.selectOption('#exp-ev', 'E1'); await p.locator('#exp-cats [data-cat="Raw Material"]').click();
    await p.selectOption('#exp-head', await p.locator('#exp-head option').nth(1).getAttribute('value'));
    await p.locator('#btn-save-exp').click(); await askFirst();
    await kept(); assert.ok((await dump()).expenses.some(e => e.evId === 'E1' && e.amt === 1500));
  });
  await test('6.4.0: the sheet saved again, with one dated line\'s total typed over by hand', async () => {
    await openEvent('E1'); await p.locator('[data-action="lab-edit"]').evaluate(b => b.click()); await p.waitForSelector('#lab-modal.active');
    await lineOpen(0); await p.locator('[data-lab="0"] [data-k="c-e"]').fill('15');
    await lineOpen(2); await p.locator('[data-lab="2"] [data-k="c-n"]').fill('9');
    await p.locator('#btn-save-lab').click(); await askFirst();
    const ev = await kept(); assert.equal(ev.labour.rows[0].counts.e, 15); assert.equal(ev.labour.rows[2].counts.n, 9);
  });
  let file;
  await test('6.4.0: readable backup (.json) keeps both lists', async () => {
    const wait = p.waitForEvent('download'); await p.evaluate(() => { window.__done = window.FF.exportData(); });
    // The "Backup ready" choice appears only where the browser can share files (Windows Edge); elsewhere (Linux CI)
    // the backup downloads at once. Either way the downloaded file is checked.
    const sheet = p.waitForSelector('#ask-modal.active #ask-actions button', { timeout: 15000 }).then(() => 'sheet', () => 'none');
    if (await Promise.race([sheet, wait.then(() => 'download')]) === 'sheet') await p.locator('#ask-actions button').nth(1).click();
    const dl = await wait; file = path.join(tmp, 'b.json'); await dl.saveAs(file); await p.evaluate(() => window.__done);
    const ev = JSON.parse(fs.readFileSync(file, 'utf8')).events.find(e => e.id === 'E1'); assert.equal(JSON.stringify([ev.labourPlan, ev.labourOrders]), written.E1);
  });
  await test('6.4.0: restored (Replace) on a new device, then saved there', async () => {
    const B = await open();
    await B.p.setInputFiles('#import-input', file); await B.p.waitForSelector('#ask-modal.active #ask-actions button');
    await B.p.locator('#ask-actions button', { hasText: /Replace/ }).first().click(); await B.p.waitForSelector('#toast-msg:has-text("Imported")');
    await kept(B.p);
    await B.p.evaluate(async () => { const db = await import('./db.js'); const ev = await db.getOne('events', 'E1'); const { _rev, ...rec } = ev; await db.putChecked('events', { ...rec, notes: 'x' }, ev); });
    await kept(B.p); await B.ctx.close();
  });
  await test('6.4.0: the same backup merged into the same device changes nothing', async () => {
    await p.setInputFiles('#import-input', file); await p.waitForSelector('#ask-modal.active #ask-actions button');
    await p.locator('#ask-actions button', { hasText: /Merge|जोडा/ }).first().click(); await p.waitForTimeout(1200); await kept();
  });
  await test('6.4.0: an older backup without the lists merged on top is refused as a conflict, never dropping them', async () => {
    const older = JSON.parse(fs.readFileSync(file, 'utf8')); delete older.manifest; const e = older.events.find(e => e.id === 'E1'); delete e.labourOrders; delete e.labourPlan;
    const r = await p.evaluate(async d => { try { await (await import('./db.js')).importAllData(d, 'merge'); return 'merged'; } catch (e) { return e.message; } }, older);
    assert.match(r, /Merge conflict in events: E1/); await kept();
  });
  await test('6.4.0: an event with costs cannot be deleted; one without is deleted with its plan and orders, and Undo brings them back', async () => {
    await openEvent('E1'); await p.locator('#hdr-delete').click(); await p.waitForTimeout(500); assert.match(await toastText(), /accounting history/); await kept();
    await openEvent('E2'); await p.locator('#hdr-delete').click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: 'Delete' }).click(); await p.waitForTimeout(600);
    assert.equal((await dump()).events.some(e => e.id === 'E2'), false);
    await p.locator('#toast button', { hasText: /Undo/ }).click(); await p.waitForTimeout(800); await kept(p, 'E2');
  });

  // 3. Upgrade again
  serveOld = false;
  await test('this build again: gets back exactly what it wrote, accepts it on its next checked save, and notices the hand-typed total', async () => {
    await p.goto(URL_); await p.waitForSelector('#kpi .card'); assert.equal(await p.evaluate(() => fetch('./labour-orders.js').then(r => r.status)), 200, 'this build again');
    await kept();
    const r = await p.evaluate(async () => { const L = await import('./labour-orders.js'), db = await import('./db.js');
      const ev = await db.getOne('events', 'E1'); const { _rev, ...rec } = ev; await db.putChecked('events', { ...rec, notes: 'after rollback' }, ev);
      return { drift: L.datedDrift(ev), dated: L.isDated(ev, 'R3') }; });
    assert.deepEqual(r.drift.map(d => [d.row, d.fields]), [['R3', ['counts']]]); assert.equal(r.dated, false, 'treated as undated until reviewed'); await kept();
  });
  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  if (failed) process.exitCode = 1; console.log(failed ? 'labour plan rollback FAIL' : 'labour plan rollback PASS');
})();
