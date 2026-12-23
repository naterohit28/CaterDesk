// 6.9.0 Simple labour (owner, 23 Dec 2026): one form for one contractor: workers by day and shift, the bill, what was paid.
// The owner's example: event 25 Dec; Ghati loading 5 and night 5 the day before, morning 10, evening 12, night 5; bill
// 30,000; paid 31,000: the bill is settled and the 1,000 is kept as an adjustment. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const SHOTS = process.env.SHOTS || '';
const GHATI = 'Ghati – घाटी', BOYS = 'Boys – बॉईज';
const ev = (id, extra = {}) => ({ id, name: 'Sample ' + id, date: '2026-12-25', venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 200000, guests: 300, photoIds: [], meals: ['breakfast', 'lunch', 'dinner'], ...extra });
const DATA = { version: 'ffv2', photos: [], cPays: [], vPays: [{ id: 'adv', venId: 'kc', evId: '', cat: '', head: '', amt: 2000, date: '2026-12-01', mode: '', notes: '' }],
  vendors: [['ka', 'Sample Ghati One'], ['kb', 'Sample Boys Team'], ['kc', 'Sample Advance Team'], ['w1', 'Sample Late Ghati'], ['w2', 'Sample Late Cook'], ['w3', 'Sample Late Boys'], ['w4', 'Sample Sheet Team'], ['w5', 'Sample Three Ways']].map(([id, name], i) => ({ id, name, cat: 'Labour', phone: '900000040' + i })).concat({ id: 'gr', name: 'Sample Grocer', cat: 'Raw Material', phone: '9000000499' }),
  expenses: [{ id: 'hand', evId: 'D', cat: 'Labour', head: GHATI, amt: 500, date: '2026-12-25', pay: 'credit', venId: 'ka', billIds: [], notes: '' },
    // recorded on the event day, paid a week later: ghati, cook, boys and a grocery bill
    ...[['g1', 'w1', 'Labour', GHATI, 30000], ['g2', 'w2', 'Labour', 'Cook – स्वयंपाकी', 8000], ['g3', 'w3', 'Labour', BOYS, 6000], ['g4', 'gr', 'Raw Material', 'Grocery – किराणा', 5000]]
      .map(([id, venId, cat, head, amt]) => ({ id, evId: 'G', cat, head, amt, date: '2026-12-25', pay: 'credit', venId, billIds: [], notes: id === 'g1' ? 'typed by me' : '' })),
    // one contractor, bills on two events; the older one is on the other event
    ...[['p0', 'Q', GHATI, 7000, '2026-12-20'], ['p1', 'P', GHATI, 30000, '2026-12-25'], ['p2', 'P', BOYS, 4000, '2026-12-26']].map(([id, evId, head, amt, date]) => ({ id, evId, cat: 'Labour', head, amt, date, pay: 'credit', venId: 'w5', billIds: [], notes: '' })),
    { id: 's1', evId: 'S', cat: 'Labour', head: BOYS, amt: 6000, date: '2026-12-25', pay: 'credit', venId: 'w4', billIds: [], notes: 'Labour sheet: Evening 10 @ ₹600' }],
  events: [...['P', 'Q', 'A', 'B', 'C', 'D', 'F', 'G'].map(id => ev(id)), ev('S', { labour: { mode: '', expIds: { [`Labour|${BOYS}|w4`]: 's1' }, rows: [{ id: 'r1', role: BOYS, venId: 'w4', rate: 600, counts: { e: 10 } }] } })] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  const open = async id => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(250);
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(250); };
  const add = async () => { await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="sl-add"]').click(); await p.waitForSelector('#sl-modal.active'); await p.waitForTimeout(350); };
  const n = (day, sh, v, i = 0) => p.fill(`[data-sl-f="n"][data-i="${i}"][data-k="2026-12-${day}|${sh}"]`, String(v));
  const save = async (ok = true) => { await p.locator('#sl-save').click(); if (ok) await p.waitForSelector('#sl-modal:not(.active)', { state: 'attached' }); await p.waitForTimeout(350); };
  const st = () => p.locator('.sl-card [data-sl-state]').first().innerText();
  const balance = id => p.evaluate(async v => { const d = await (await import('./db.js')).exportAllData(); return (await import('./utils.js')).calcVendorBalance(v, d.expenses, d.vPays).balance; }, id);
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { localStorage.setItem('ffv2_lang', 'en'); await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);

  await test("the owner's example in one form and one save: five numbers, bill 30,000, paid 31,000, settled with 1,000 adjusted", async () => {
    await open('A'); await add();
    assert.equal(await p.locator('#sl-role-0').inputValue(), GHATI);
    assert.equal(await p.locator('.sl-day').count(), 2, 'the day before and the event day are already there');
    await p.selectOption('#sl-ven', 'ka');
    await n(24, 'l', 5); await n(24, 'n', 5); await n(25, 'm', 10); await n(25, 'e', 12); await n(25, 'n', 5);
    assert.match(await p.locator('#sl-count').innerText(), /37/);
    await p.fill('#sl-bill', '30000'); assert.match(await p.locator('#sl-sum').innerText(), /₹30,000 to pay/);
    await shot('1-form');
    await p.fill('#sl-paid', '31000');
    assert.match(await p.locator('#sl-sum').innerText(), /₹1,000 more than the bill[\s\S]*Cost ₹31,000 = bill ₹30,000 \+ ₹1,000 adjusted\. Nothing left to pay/);
    await p.locator('#sl-sum').scrollIntoViewIfNeeded(); await shot('2-paid');
    await save();
    const d = await dump(), e = d.events.find(x => x.id === 'A'), b = e.labourBills[0], x = d.expenses.filter(y => y.evId === 'A'), pay = d.vPays.filter(y => y.evId === 'A');
    assert.deepEqual(b.lines.map(l => [l.date, l.shift, l.n]), [['2026-12-24', 'l', 5], ['2026-12-24', 'n', 5], ['2026-12-25', 'm', 10], ['2026-12-25', 'e', 12], ['2026-12-25', 'n', 5]]);
    assert.equal(x[0].adj, 1000); assert.equal(e.labourPlan, undefined); assert.equal(e.labour, undefined);
    assert.equal(x.length, 1); assert.deepEqual([x[0].id, x[0].cat, x[0].head, x[0].amt, x[0].pay, x[0].venId], [b.expId, 'Labour', GHATI, 31000, 'credit', 'ka']);
    assert.match(x[0].notes, /bill ₹30,000, \+₹1,000 adjusted/);
    assert.equal(pay.length, 1); assert.deepEqual([pay[0].amt, pay[0].billKey, pay[0].venId], [31000, b.expId, 'ka']);
    const card = await p.locator('.sl-card').innerText();
    for (const re of [/Loading 5 · Night 5/, /Morning 10 · Evening 12 · Night 5/, /Bill\s*₹30,000/, /Adjusted\s*\+₹1,000/, /Paid\s*₹31,000/]) assert.match(card.replace(/\n/g, ' '), re);
    assert.equal(await st(), 'Paid');
    assert.equal(await balance('ka'), 500, 'only the other event’s hand entry is owed');
    await p.locator('.sl-card').scrollIntoViewIfNeeded(); await shot('3-card');
  });

  await test('step by step: workers first, the bill later, part paid, then the rest', async () => {
    await open('B'); await add(); await p.selectOption('#sl-ven', 'kb'); await n(25, 'm', 4); await save();
    assert.equal(await st(), 'Bill not added'); assert.equal((await dump()).expenses.filter(x => x.evId === 'B').length, 0);
    await p.locator('[data-action="sl-pay"]').click(); await p.waitForTimeout(450); await p.fill('#sl-paid', '1000'); assert.match(await p.locator('#sl-sum').innerText(), /₹1,000 advance, before the bill/); await save();
    assert.match(await p.locator('.sl-card').innerText(), /Paid in advance/);
    await p.locator('[data-action="sl-pay"]').click(); await p.waitForTimeout(450); await p.fill('#sl-bill', '5000'); assert.match(await p.locator('#sl-sum').innerText(), /₹4,000 less than the bill[\s\S]*₹4,000 left to pay/); await save();
    assert.equal(await st(), '₹4,000 to pay');
    await p.locator('[data-action="sl-pay"]').click(); await p.waitForTimeout(450); await p.fill('#sl-paid', '3900'); await p.locator('[data-sl-act="close"][data-v="adj"]').click();
    assert.match(await p.locator('#sl-sum').innerText(), /Cost ₹4,900 = bill ₹5,000 − ₹100 adjusted/); await save();
    assert.equal(await st(), 'Paid'); assert.equal(await balance('kb'), 0);
    const d = await dump(); assert.equal(d.expenses.find(x => x.evId === 'B').amt, 4900); assert.equal(d.vPays.filter(x => x.evId === 'B').length, 2);
    // opening and saving again changes nothing
    await p.locator('[data-action="sl-edit"]').click(); await p.waitForTimeout(400); assert.equal(await p.locator('#sl-bill').inputValue(), '5000'); await save();
    const d2 = await dump(); assert.equal(d2.expenses.find(x => x.evId === 'B').amt, 4900); assert.equal(d2.vPays.filter(x => x.evId === 'B').length, 2);
  });

  await test('more than the bill kept as an advance; an earlier advance covers a new bill; the contractor stays once paid', async () => {
    await open('C'); await add(); await p.selectOption('#sl-ven', 'kc'); await n(25, 'm', 2); await p.fill('#sl-bill', '3000');
    assert.match(await p.locator('#sl-sum').innerText(), /₹2,000 advance is with them[\s\S]*₹1,000 to pay/); await save();
    assert.equal(await st(), '₹1,000 to pay');
    await p.locator('[data-action="sl-pay"]').click(); await p.waitForTimeout(450); await p.fill('#sl-paid', '1500'); await p.locator('[data-sl-act="close"][data-v="open"]').click(); await save();
    assert.equal(await st(), 'Paid'); assert.equal(await balance('kc'), -500); assert.equal((await dump()).expenses.find(x => x.evId === 'C').amt, 3000);
    await p.locator('[data-action="sl-edit"]').click(); await p.waitForTimeout(400); await p.selectOption('#sl-ven', 'kb'); await save(false);
    assert.match(await p.locator('#sl-err').innerText(), /already paid to Sample Advance Team/);
  });

  await test('no contractor: paid directly; unpaid needs a contractor; bad numbers save nothing', async () => {
    await open('F'); await add(); await n(25, 'e', 3); await p.fill('#sl-bill', '1800'); await save(false);
    assert.match(await p.locator('#sl-err').innerText(), /Choose the contractor you owe this to/);
    await n(25, 'e', '2.5'); await save(false); assert.match(await p.locator('#sl-err').innerText(), /whole/);
    await n(25, 'e', 3); await p.fill('#sl-paid', '1800'); await save();
    const x = (await dump()).expenses.filter(y => y.evId === 'F'); assert.equal(x.length, 1); assert.deepEqual([x[0].amt, x[0].pay, x[0].venId], [1800, 'paid', '']); assert.equal(await st(), 'Paid');
    assert.equal((await dump()).vPays.filter(y => y.evId === 'F').length, 0);
  });

  await test('two worker types on one bill, the next day, an already typed cost asked about, the WhatsApp message', async () => {
    await open('D'); await add(); await p.selectOption('#sl-ven', 'ka'); await p.locator('[data-sl-act="group"]').click(); await p.selectOption('#sl-role-1', BOYS); await p.locator('[data-sl-act="day"]').click();
    await n(24, 'l', 5); await n(25, 'm', 8, 1); await n(26, 'm', 2); await p.fill('#sl-bill', '9000'); await p.locator('#sl-save').click();
    await p.waitForTimeout(400); assert.match(await p.locator('body').innerText(), /Already recorded\?[\s\S]*Ghati ₹500/); await p.getByRole('button', { name: /It is extra, save/ }).click(); await p.waitForTimeout(700);
    const b = (await dump()).events.find(e => e.id === 'D').labourBills[0]; assert.equal(b.role, BOYS); assert.equal(b.lines.length, 3);
    await p.locator('[data-action="sl-send"]').click(); await p.waitForSelector('#wa-words'); const t = await p.locator('#wa-words').inputValue(); await shot('4-message');
    assert.match(t, /Ghati[\s\S]*24 Dec: Loading 5[\s\S]*26 Dec: Morning 2[\s\S]*Boys[\s\S]*25 Dec: Morning 8/); assert.doesNotMatch(t, /₹|Sample D|Sample Ghati/);
  });

  await test('delete: the bill goes, what was paid stays with the contractor as an advance', async () => {
    await open('A'); await p.locator('[data-action="sl-edit"]').click(); await p.waitForTimeout(400); await p.locator('#sl-del').click(); await p.waitForTimeout(300);
    assert.match(await p.locator('body').innerText(), /₹31,000 already paid stays with Sample Ghati One/); await p.locator('.btn-danger:visible').last().click(); await p.waitForTimeout(700);
    const d = await dump(); assert.equal(d.events.find(e => e.id === 'A').labourBills.length, 0); assert.equal(d.expenses.filter(x => x.evId === 'A').length, 0); assert.equal(d.vPays.filter(x => x.evId === 'A').length, 1);
  });

  const expOf = async id => (await dump()).expenses.find(x => x.id === id), paysOf = async v => (await dump()).vPays.filter(x => x.venId === v);
  const pay = async (ven, amt, close, date = '2027-01-01') => { if (ven === 'gr') { await p.locator('#n-expenses').click(); await p.waitForTimeout(300); }
    await p.locator(`[data-action="open-vpay"][data-id="${ven}"]:visible`).first().click(); await p.waitForSelector('#vpay-modal.active'); await p.waitForTimeout(350);
    await p.fill('#vpay-amt', String(amt)); await p.fill('#vpay-date', date); if (close) await p.locator(`[data-vpay-close="${close}"]`).click(); };
  const savePay = async () => { await p.locator('#btn-save-vpay').click(); await p.waitForSelector('#vpay-modal:not(.active)', { state: 'attached' }); await p.waitForTimeout(350); };
  await test('recorded earlier, paid a week later: ghati 1,000 more, cook 500 less, boys in two parts, grocery kept as an advance', async () => {
    await open('G'); await pay('w1', 31000); assert.match(await p.locator('#vpay-adj').innerText(), /₹1,000 more than the bill of ₹30,000[\s\S]*Cost becomes ₹31,000\. Nothing left to pay/); await shot('5-late'); await savePay();
    const g1 = await expOf('g1'); assert.deepEqual([g1.amt, g1.adj, g1.date], [31000, 1000, '2026-12-25']); assert.equal(g1.notes, 'typed by me · bill ₹30,000, +₹1,000 adjusted');
    assert.deepEqual((await paysOf('w1')).map(x => [x.amt, x.date, x.billKey]), [[31000, '2027-01-01', 'g1']]); assert.equal(await balance('w1'), 0);
    await pay('w2', 7500, 'adj'); await savePay(); const g2 = await expOf('g2'); assert.deepEqual([g2.amt, g2.adj], [7500, -500]); assert.equal(await balance('w2'), 0);
    await pay('w3', 2000); assert.match(await p.locator('#vpay-adj').innerText(), /₹4,000 left to pay/); await savePay(); assert.equal(await balance('w3'), 4000); assert.equal((await expOf('g3')).amt, 6000);
    await pay('w3', 4200); await savePay(); assert.deepEqual([(await expOf('g3')).amt, await balance('w3')], [6200, 0]);
    await pay('gr', 5100); await savePay(); assert.deepEqual([(await expOf('g4')).amt, await balance('gr')], [5000, -100], 'a supplier: an advance, as before');
  });
  await test('the late payment corrected, deleted and undone: the bill follows each time', async () => {
    const edit = async v => { await p.evaluate(() => document.querySelector('.modal-ov.active') && 0); await p.locator('#n-vendors').click(); await p.waitForTimeout(250); const con = p.locator('[data-action="ven-kind"][data-id="con"]:visible'); if (await con.count()) await con.click();
      await p.locator(`#ven-list [data-action="vendetail"][data-id="${v}"]`).click(); await p.waitForTimeout(350); await p.locator('#tab-vendetail [data-action="edit-vpay"]').first().click(); await p.waitForSelector('#vpay-modal.active'); await p.waitForTimeout(350); };
    await edit('w1'); await p.fill('#vpay-amt', '30500'); assert.match(await p.locator('#vpay-adj').innerText(), /₹500 more/); await savePay(); assert.deepEqual([(await expOf('g1')).amt, (await expOf('g1')).adj, await balance('w1')], [30500, 500, 0]);
    await edit('w1'); await p.fill('#vpay-amt', '30000'); await savePay(); assert.deepEqual([(await expOf('g1')).amt, (await expOf('g1')).adj, (await expOf('g1')).notes], [30000, undefined, 'typed by me']);
    await edit('w1'); await p.fill('#vpay-amt', '31000'); await p.locator('[data-vpay-close="adj"]').click(); await savePay(); assert.equal((await expOf('g1')).amt, 31000);
    await edit('w1'); await p.locator('#btn-del-vpay').click(); await p.locator('#ask-actions .btn-danger').click(); await p.waitForTimeout(700);
    assert.deepEqual([(await expOf('g1')).amt, (await expOf('g1')).adj, await balance('w1')], [30000, undefined, 30000]);
    await p.getByRole('button', { name: /Undo/ }).click(); await p.waitForTimeout(800); assert.deepEqual([(await expOf('g1')).amt, (await expOf('g1')).adj, await balance('w1')], [31000, 1000, 0]);
  });
  await test('a bill recorded first is used for the workers entered later, never counted twice', async () => {
    await open('G'); await add(); await p.selectOption('#sl-ven', 'w1'); await p.locator('[data-sl-act="link"]').click(); assert.equal(await p.locator('#sl-bill').inputValue(), '30000'); await n(25, 'm', 10); await save();
    const d = await dump(), xs = d.expenses.filter(x => x.venId === 'w1'); assert.equal(xs.length, 1); assert.deepEqual([xs[0].id, xs[0].amt, xs[0].adj, xs[0].notes], ['g1', 31000, 1000, 'typed by me · bill ₹30,000, +₹1,000 adjusted']);
    assert.equal(d.events.find(e => e.id === 'G').labourBills[0].expId, 'g1'); assert.equal(await st(), 'Paid'); assert.equal((await paysOf('w1')).length, 1);
  });
  await test('the detailed labour sheet keeps the adjustment when saved again, and drops it when its bill changes', async () => {
    await open('S'); await pay('w4', 6500); await savePay(); assert.equal((await expOf('s1')).amt, 6500); assert.match(await p.locator('#labour-card').innerText(), /Adjusted when paid[\s\S]*\+₹500[\s\S]*₹6,500/);
    await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.locator('#btn-save-lab').click(); await p.waitForTimeout(900);
    assert.deepEqual([(await expOf('s1')).amt, (await expOf('s1')).adj], [6500, 500]); assert.equal(await balance('w4'), 0);
  });

  await test('a backup restores the entries exactly; a damaged entry is refused', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'), d = await db.exportAllData(), a = JSON.stringify(d.events.map(e => e.labourBills)); await db.importAllData(d, 'replace');
      const b = JSON.stringify((await db.exportAllData()).events.map(e => e.labourBills)); delete d.manifest; d.events.find(e => e.labourBills?.length).labourBills[0].lines[0].n = -1; let why = ''; try { await db.importAllData(d, 'replace'); } catch (e) { why = e.message; } return [a === b, why]; });
    assert.equal(r[0], true); assert.match(r[1], /Invalid labour entries/);
    assert.equal((await dump()).expenses.find(x => x.id === 'g1').adj, 1000);
  });

  await test('fits a 360 px phone in every language, no page errors', async () => {
    for (const l of ['both', 'mr', 'hi', 'hd']) { await p.evaluate(x => localStorage.setItem('ffv2_lang', x), l); await open('D');
      const w = () => p.evaluate(() => document.documentElement.scrollWidth); assert.ok(await w() <= 360, l);
      await p.locator('.sl-card').first().scrollIntoViewIfNeeded(); await shot('card-' + l); await p.locator('[data-action="sl-edit"]').click(); await p.waitForTimeout(450); await shot('form-' + l);
      assert.ok(await p.evaluate(() => { const s = document.querySelector('#sl-modal .sheet'); return s.scrollWidth <= s.clientWidth + 1; }), l + ' form'); }
    assert.deepEqual(errors, []);
  });
  // ---- the same bill paid from the event, from Expenses or from Vendors
  const reset = async () => { await p.evaluate(() => localStorage.setItem('ffv2_lang', 'en')); await p.evaluate(async d => (await import('./db.js')).importAllData(d, 'replace'), DATA); await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.waitForTimeout(300); };
  const fromVendors = async v => { await p.locator('#n-vendors:visible').click(); await p.waitForTimeout(250); await p.locator('[data-action="ven-kind"][data-id="con"]:visible').click(); await p.locator(`#ven-list [data-action="vendetail"][data-id="${v}"]`).click(); await p.waitForTimeout(350);
    await p.locator(`#tab-vendetail [data-action="open-vpay"][data-id="${v}"]`).first().click(); await p.waitForSelector('#vpay-modal.active'); await p.waitForTimeout(350); };
  const paidOne = async () => { const d = await dump(), x = d.expenses.find(e => e.id === 'p1'); return { cost: x.amt, adj: x.adj, pay: x.pay, n: d.expenses.length, pays: d.vPays.filter(y => y.venId === 'w5').map(y => [y.amt, y.billKey, y.evId]), left: await balance('w5') }; };
  const SAME = { cost: 31000, adj: 1000, pay: 'credit', n: DATA.expenses.length, pays: [[31000, 'p1', 'P']], left: 11000 };
  const form = () => p.evaluate(() => ['vpay-ev', 'vpay-bill', 'vpay-amt'].map(i => document.getElementById(i).value));
  await test('one bill paid three ways (event, Expenses, Vendors) gives exactly the same records', async () => {
    await reset(); await open('P'); await p.locator('#sl-unpaid [data-bill="p1"]').click(); await p.waitForTimeout(400); assert.deepEqual(await form(), ['P', 'p1', '30000']); await p.fill('#vpay-amt', '31000'); await savePay(); assert.deepEqual(await paidOne(), SAME);
    await reset(); await p.locator('#n-expenses:visible').click(); await p.waitForTimeout(300); await p.locator('#to-pay-list [data-bill="p1"]').click(); await p.waitForTimeout(400); assert.deepEqual(await form(), ['P', 'p1', '30000']); await p.fill('#vpay-amt', '31000'); await savePay(); assert.deepEqual(await paidOne(), SAME);
    await reset(); await fromVendors('w5'); assert.deepEqual(await form(), ['', '', '41000']); await p.selectOption('#vpay-ev', 'Q'); assert.deepEqual(await form(), ['Q', 'p0', '7000']);
    await p.selectOption('#vpay-ev', 'P'); assert.deepEqual(await form(), ['P', 'ev:P', '34000']); await p.selectOption('#vpay-bill', 'p1'); assert.deepEqual(await form(), ['P', 'p1', '30000']); await shot('6-vendors'); await p.fill('#vpay-amt', '31000'); await savePay(); assert.deepEqual(await paidOne(), SAME);
  });
  await test('Vendors: all bills of the chosen event paid together, never the other event; an event with nothing due says so', async () => {
    await reset(); await fromVendors('w5'); await p.selectOption('#vpay-ev', 'A'); assert.match(await p.locator('#vpay-adj').innerText(), /Nothing is due to them on this event/);
    await p.selectOption('#vpay-ev', 'P'); await p.fill('#vpay-amt', '32000'); await savePay();
    const d = await dump(); assert.deepEqual(d.vPays.filter(y => y.venId === 'w5').map(y => [y.amt, y.billKey, y.evId]).sort((a, b) => b[0] - a[0]), [[30000, 'p1', 'P'], [2000, 'p2', 'P']]); assert.equal(await balance('w5'), 9000);
    await open('Q'); assert.match(await p.locator('#sl-unpaid').innerText(), /₹7,000 to pay/); await open('P'); assert.match(await p.locator('#sl-unpaid').innerText(), /₹2,000 to pay/);
  });
  await test('Expenses: the credit entry marked Paid becomes the payment of that bill', async () => {
    await reset(); await p.locator('#n-expenses:visible').click(); await p.waitForTimeout(300); await p.locator('#to-pay-list [data-action="edit-exp"][data-id="p1"]').click({ position: { x: 60, y: 20 } }); await p.waitForSelector('#exp-modal.active'); await p.waitForTimeout(400);
    await p.locator('#exp-pay [data-pay="paid"]').click(); await p.fill('#exp-amt', '31000'); await p.locator('#btn-save-exp').click(); await p.waitForSelector('#vpay-modal.active'); await p.waitForTimeout(400);
    assert.deepEqual(await form(), ['P', 'p1', '31000']); assert.match(await p.locator('#vpay-adj').innerText(), /₹1,000 more than the bill of ₹30,000/); await savePay(); assert.deepEqual(await paidOne(), SAME);
  });
  await test('Expenses: a new paid entry for the same contractor and event asks if it is the payment; a new cost stays a new cost', async () => {
    const fill = async () => { await open('P'); await p.locator('#fab').click(); await p.waitForSelector('#exp-modal.active'); await p.waitForTimeout(400);
      if (!await p.locator('#exp-vendor').isVisible()) await p.locator('#exp-more-field button').first().click(); await p.waitForTimeout(200);
      await p.fill('#exp-amt', '31000'); await p.evaluate(g => document.querySelector(`#exp-item-quick [data-qhead="${g}"]`).click(), GHATI); await p.waitForTimeout(200); await p.selectOption('#exp-vendor', 'w5'); await p.locator('#exp-pay [data-pay="paid"]').click(); await p.locator('#btn-save-exp').click(); await p.waitForSelector('#ask-modal.active'); await p.waitForTimeout(300); };
    await reset(); await fill(); assert.match(await p.locator('#ask-modal').innerText(), /still to be paid for this event[\s\S]*Ghati ₹30,000/); await shot('7-ask');
    await p.locator('#ask-actions button').filter({ hasText: 'Ghati' }).first().click(); await p.waitForSelector('#vpay-modal.active'); await p.waitForTimeout(400); assert.deepEqual(await form(), ['P', 'p1', '31000']); await savePay(); assert.deepEqual(await paidOne(), SAME);
    await reset(); await fill(); await p.locator('#ask-actions button').filter({ hasText: 'new cost' }).click(); await p.waitForSelector('#exp-modal:not(.active)', { state: 'attached' }); await p.waitForTimeout(400);
    const r = await paidOne(); assert.deepEqual([r.cost, r.n, r.pays.length], [30000, DATA.expenses.length + 1, 0]);
  });
  await browser.close(); if (failed) process.exit(1); console.log('Simple labour: all passed');
})().catch(e => { console.error(e); process.exit(1); });
