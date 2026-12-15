// 6.8.0 (owner, 15 Dec 2026: "easy to record entry"): one short form for market buys, labour and cooks. Synthetic data only.
const { chromium, devices } = require('playwright'); const assert = require('node:assert/strict');
const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:8791'; const SHOT = process.env.SHOT;
const local = d => { const x = new Date(); x.setDate(x.getDate() + d); return x.toLocaleDateString('en-CA'); };
const VEG = 'Vegetable – भाजी', BOYS = 'Boys – बॉईज', COOK = 'Cook – स्वयंपाकी';
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [],
  events: [{ id: 'E', name: 'Sample Wedding', date: local(0), venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 100000, guests: 200, photoIds: [], meals: ['lunch'] },
    { id: 'F', name: 'Sample Lunch', date: local(9), venue: 'Sample Lawn', type: 'Other', billing: 5000, guests: 20, photoIds: [], meals: ['lunch'] }],
  vendors: [{ id: 'v1', name: 'Sample Team A', cat: 'Labour' }, { id: 'v2', name: 'Sample Grocer', cat: 'Raw Material' }],
  expenses: [{ id: 'old', evId: 'F', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 100, date: local(-3), pay: 'paid', mode: 'UPI', venId: 'v2', billIds: [] }] });
(async () => {
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await b.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 800 }, ...(SHOT ? { deviceScaleFactor: 2 } : {}) })).newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', e => errors.push(e.message)); let failed = 0;
  const test = async (n, fn) => { try { await fn(); console.log(n + ' PASS'); } catch (e) { failed++; console.error(e); console.log(n + ' FAIL'); } };
  const load = async () => { await p.evaluate(async d => { const db = await import('./db.js'); await db.importAllData(d, 'replace'); localStorage.clear(); localStorage.setItem('ffv2_intro_seen', JSON.stringify(db.APP_VERSION)); }, DATA()); await p.reload(); await p.waitForSelector('#kpi .card'); };
  const open = async () => { await p.locator('.qa[data-id="expense"]').click(); await p.waitForSelector('#exp-modal.active'); await p.waitForTimeout(450); };
  const chip = h => p.locator(`#exp-item-quick [data-qhead="${h}"]`).click();
  const xs = () => p.evaluate(async () => (await (await import('./db.js')).getAll('expenses')).filter(x => x.id !== 'old'));
  const seen = id => p.locator('#' + id).isVisible(); const shot = n => SHOT && p.screenshot({ path: `${SHOT}/${n}.png` });
  const save = async (next = false) => { await p.locator(next ? '#btn-save-exp-next' : '#btn-save-exp').click(); await p.waitForTimeout(450); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  await test('market buy: amount, Vegetable, Save; only the short form shows', async () => {
    await load(); await open(); await shot('s1-empty');
    for (const id of ['exp-cats', 'exp-head', 'exp-vendor', 'exp-date', 'exp-notes', 'exp-billno', 'exp-mode', 'exp-bills', 'btn-share-exp', 'exp-n']) assert.equal(await seen(id), false, id);
    assert.match(await p.locator('#exp-more-sum').innerText(), /Now: today/);
    await p.fill('#exp-amt', '850'); await chip(VEG); await shot('s2-veg'); await save();
    const [x] = await xs(); assert.deepEqual([x.amt, x.cat, x.head, x.pay, x.venId, x.evId, x.date, x.notes], [850, 'Raw Material', VEG, 'paid', '', 'E', local(0), '']);
  });
  await test('no item chosen: asked, nothing saved, last time\'s item is not used', async () => {
    await load(); await open(); await p.fill('#exp-amt', '50'); await save();
    assert.equal((await xs()).length, 0); assert.match(await p.locator('#exp-find-error').innerText(), /Tap what it was for/);
    await p.fill('#exp-find', 'sabzi'); await save(); assert.equal((await xs()).length, 0, 'typed words alone are never saved as an item');
    await p.locator('#exp-find-res [data-qhead]').first().click(); await save(); assert.equal((await xs())[0].head, VEG);
  });
  await test('three in a row: each starts clean; contractor and credit never carry over to the next cost', async () => {
    await load(); await open();
    await p.fill('#exp-amt', '7000'); await chip(BOYS); assert.equal(await seen('exp-vendor'), true); assert.match(await p.locator('#exp-vendor-lbl').innerText(), /From \(optional\)/);
    await p.fill('#exp-n', '10'); await p.locator('#exp-pay [data-pay="credit"]').click(); await save(true);
    assert.equal((await xs()).length, 0, 'credit needs who is owed'); await p.selectOption('#exp-vendor', 'v1'); await shot('s3-boys'); await save(true);
    assert.match(await p.locator('#exp-added').innerText(), /Added now · ₹7,000/); assert.equal(await seen('exp-vendor'), false);
    assert.deepEqual([await p.inputValue('#exp-cat'), await p.locator('#exp-pay').getAttribute('data-value'), await p.inputValue('#exp-ev')], ['', 'paid', 'E']);
    await p.fill('#exp-amt', '850'); await chip(VEG); await save(true);
    await p.fill('#exp-amt', '5000'); await chip(COOK); await shot('s4-cook'); await save();
    const r = Object.fromEntries((await xs()).map(x => [x.head, [x.amt, x.pay, x.venId, x.notes]]));
    assert.deepEqual(r, { [BOYS]: [7000, 'credit', 'v1', '10 people'], [VEG]: [850, 'paid', '', ''], [COOK]: [5000, 'paid', '', ''] });
    assert.equal(await p.evaluate(async () => { const u = await import('./utils.js'), d = await (await import('./db.js')).exportAllData(); return u.calcVendorBalance('v1', d.expenses, d.vPays).balance; }), 7000);
    await open(); assert.equal(await seen('exp-added'), false, 'a new form starts a new list'); assert.equal(await p.inputValue('#exp-cat'), '');
  });
  await test('More details shows everything; with it open, + Next keeps the bill\'s item and vendor as before', async () => {
    await load(); await open(); await p.locator('#btn-exp-more').click();
    for (const id of ['exp-cats', 'exp-head', 'exp-vendor', 'exp-date', 'exp-notes', 'exp-billno', 'exp-mode', 'exp-bills', 'btn-share-exp']) assert.equal(await seen(id), true, id);
    await shot('s5-more'); await p.fill('#exp-amt', '10'); await chip(VEG); await p.selectOption('#exp-vendor', 'v2'); await save(true);
    assert.deepEqual([await p.inputValue('#exp-head'), await p.inputValue('#exp-vendor')], [VEG, 'v2']);
  });
  await test('opening an old entry shows the full form and saves it unchanged', async () => {
    await load(); await p.locator('#n-expenses:visible').click(); await p.locator('[data-action="edit-exp"][data-id="old"]').first().click(); await p.waitForSelector('#exp-modal.active');
    assert.equal(await seen('exp-notes'), true); assert.equal(await seen('exp-n'), false); await save();
    const o = await p.evaluate(async () => (await import('./db.js')).getOne('expenses', 'old')); assert.deepEqual([o.amt, o.venId, o.mode, o.head], [100, 'v2', 'UPI', 'Grocery – किराणा']);
  });
  await test('an unfinished labour entry comes back with its people and contractor', async () => {
    await load(); await open(); await p.fill('#exp-amt', '700'); await chip(BOYS); await p.fill('#exp-n', '3'); await p.selectOption('#exp-vendor', 'v1'); await p.waitForTimeout(150);
    await p.reload(); await p.waitForSelector('#kpi .card'); await p.locator('#toast-action').click(); await p.waitForSelector('#exp-modal.active');
    assert.deepEqual([await p.inputValue('#exp-amt'), await p.inputValue('#exp-head'), await p.inputValue('#exp-n'), await p.inputValue('#exp-vendor')], ['700', BOYS, '3', 'v1']);
  });
  await test('6.8.1: item buttons are on screen above the number keyboard, on opening and after + Next; nothing covers "Added now"', async () => {
    await p.setViewportSize({ width: 363, height: 340 }); await load(); await open(); await p.waitForTimeout(700);   // what is left above a phone keyboard
    const inView = () => p.evaluate(() => { const foot = document.querySelector('#exp-modal .s-foot').getBoundingClientRect().top, top = document.querySelector('#exp-modal .sheet').getBoundingClientRect().top, a = document.getElementById('exp-amt').getBoundingClientRect();
      return { amt: a.top >= top && a.bottom <= foot, chips: [...document.querySelectorAll('#exp-item-quick button')].filter(b => b.getBoundingClientRect().bottom <= foot).length }; });
    let v = await inView(); assert.equal(v.amt, true); assert.ok(v.chips >= 3, 'on opening: ' + v.chips); await shot('kb-open');
    await p.fill('#exp-amt', '850'); await chip(VEG); await save(true); await p.waitForTimeout(700);
    v = await inView(); assert.equal(v.amt, true); assert.ok(v.chips >= 3, 'after + Next: ' + v.chips); await shot('kb-next');
    assert.equal(await p.locator('#toast.show').count(), 0); const r = await p.evaluate(() => [document.getElementById('exp-added').getBoundingClientRect().bottom, document.querySelector('#exp-modal .sheet').getBoundingClientRect().top]); assert.ok(r[0] > r[1] + 10, 'Added now is in sight');
    await p.setViewportSize({ width: 390, height: 800 });
  });
  await test('6.8.1: a missing item goes to the buttons, not the search keyboard; choosing one clears the message', async () => {
    await load(); await open(); await p.fill('#exp-amt', '50'); await save(); assert.equal(await p.evaluate(() => !!document.activeElement.closest('#exp-item-quick')), true);
    await chip(VEG); assert.equal(await p.locator('#exp-find-error').count(), 0);
  });
  await test('6.8.1: Hindi and Hinglish item names on the buttons, in search and in Added now; the stored name is unchanged', async () => {
    for (const [l, name, other] of [['hd', 'सब्ज़ी', 'रसोइया'], ['hi', 'Sabzi', 'Cook'], ['mr', 'भाजी', 'स्वयंपाकी'], ['both', 'Vegetable', 'Cook']]) { await load(); await p.evaluate(v => document.querySelector(`[data-lang-set="${v}"]`).click(), l); await open();
      const t = await p.locator('#exp-item-quick').innerText(); assert.ok(t.includes(name) && t.includes(other), l + ': ' + t);
      await p.fill('#exp-amt', '5'); await p.fill('#exp-find', 'sabzi'); assert.ok((await p.locator('#exp-find-res').innerText()).includes(name)); await p.locator('#exp-find-res [data-qhead]').first().click(); await save(true);
      assert.ok((await p.locator('#exp-added').innerText()).includes(name)); assert.ok(await p.evaluate(() => { const b = document.getElementById('exp-added'), i = b.querySelector('.it'); return b.getBoundingClientRect().height < 30 && i.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 1; }), l + ': the item is on the one visible line'); assert.equal((await xs())[0].head, VEG); await shot('item-' + l); }
  });
  await test('every language fits a 360 px phone', async () => {
    await p.setViewportSize({ width: 360, height: 740 });
    for (const l of ['en', 'mr', 'both', 'hi', 'hd']) { await load(); await p.locator('#drawer-toggle').count(); await p.evaluate(v => document.querySelector(`[data-lang-set="${v}"]`).click(), l); await open(); await chip(BOYS);
      assert.equal(await p.evaluate(() => { const s = document.querySelector('#exp-modal .sheet'); return s.scrollWidth <= s.clientWidth && document.documentElement.scrollWidth <= innerWidth; }), true, l); await shot('lang-' + l); }
  });
  await test('no page errors', async () => assert.deepEqual(errors, []));
  await b.close(); console.log(failed ? 'simple entry FAIL' : 'simple entry PASS'); process.exit(failed ? 1 : 0);
})();
