// 6.2.2 (CTO review of PR #127; owner's choices, 29 Nov 2026):
// 1. Where the bill came from is remembered (calculated / agreed / accepted quote), never guessed from a matching amount:
//    only a calculated bill follows meals + extras; an older event whose bill matches is asked once.
// 2. A repeated meal (e.g. a second dinner) with guests and a rate is charged on top, the same way on the event page,
//    in Edit event, with extras and in quotes (one quote line per repeated meal; accepting updates that meal).
// 3. Accepting a quote keeps repeated meals and extras in step with it.
// 4. The shared quote check refuses an amount that is not quantity × rate, and amounts beyond reason.
// 5. Removing the last charged extra leaves no amount behind on a calculated bill.
// Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const base = (id, name, x = {}) => ({ id, name, date: day(10), venue: 'Sample Lawns', type: 'Wedding – लग्न', guests: 200, photoIds: [], meals: ['dinner'], dishes: [], ...x });
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [], vendors: [],
  events: [
    base('R', 'Sample Two Dinners', { billing: 170000, billFrom: 'calc', mealPlan: { dinner: { guests: 100, rate: 1000 } },
      services: [{ id: 's1', meal: 'dinner' }, { id: 's2', meal: 'dinner', date: day(12), guests: 50, rate: 1000 }],
      extras: [{ id: 'x1', name: 'Nadaswaram', charge: 'fixed', amt: 20000 }] }),
    base('A', 'Sample Agreed Bill', { billing: 100000, billFrom: 'agreed', mealPlan: { dinner: { guests: 200, rate: 500 } } }),
    base('L', 'Sample Older Event', { billing: 100000, mealPlan: { dinner: { guests: 200, rate: 500 } } }),
    base('X', 'Sample Extras Only', { billing: 5000, billFrom: 'calc', mealPlan: { dinner: { guests: 100, rate: 0 } }, extras: [{ id: 'x2', name: 'Counter setup', charge: 'fixed', amt: 5000 }] })] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const ev = async id => (await dump()).events.find(e => e.id === id);
  const openEvent = async id => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const ask = async label => { await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: label }).first().click(); await p.waitForTimeout(500); };
  const addFixed = async (name, amt) => { await p.locator('[data-action="extra-add"]').click(); await p.waitForSelector('#xt-modal.active');
    await p.fill('#xt-name', name); await p.locator('#xt-charge [data-charge="fixed"]').click(); await p.fill('#xt-amt', String(amt));
    await p.locator('#btn-save-extra').click(); await p.waitForTimeout(500); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());

  await test('a second dinner with guests and a rate is charged on top: 1,00,000 + 50,000 + extras 20,000 = 1,70,000', async () => {
    const parts = await p.evaluate(async e => (await import('./utils.js')).billParts(e), (await dump()).events.find(e => e.id === 'R'));
    assert.deepEqual([parts.mainP, parts.repeatP, parts.extrasP, parts.totalP], [10000000, 5000000, 2000000, 17000000]);
    await openEvent('R');
    const t = await p.locator('#meal-plan').innerText();
    assert.match(t, /Dinner 2 · [^\n]+\s*50 × ₹1,000\s*₹50,000/, 'the second dinner has its own row');
    assert.match(t, /Meals \+ extras\s*₹1,70,000/);
    assert.equal(await p.locator('#meal-plan .due').count(), 0, 'bill matches');
    assert.equal(await p.locator('[data-bill-from]').innerText(), 'Calculated: meals + extras');
  });

  await test('Edit event: the form shows the repeated meal and extras with the meals; a bill left alone stays calculated, a typed one is agreed', async () => {
    await p.locator('[data-action="open-ev-edit"]').first().dispatchEvent('click'); await p.waitForSelector('#ev-modal.active'); await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelectorAll('#ev-modal details').forEach(d => { d.open = true; }));
    await p.locator('#btn-save-event').click(); await p.waitForTimeout(700);
    assert.equal((await ev('R')).billFrom, 'calc', 'unchanged bill keeps where it came from');
    await p.locator('[data-action="open-ev-edit"]').first().dispatchEvent('click'); await p.waitForSelector('#ev-modal.active'); await p.waitForTimeout(300);
    assert.match(await p.locator('#ev-mp-total').innerText(), /Plus repeated meals ₹50,000 \+ extras ₹20,000 = ₹1,70,000/);
    await p.fill('#ev-billing', '175000'); await p.locator('#btn-save-event').click(); await p.waitForTimeout(700);
    const r = await ev('R'); assert.deepEqual([r.billing, r.billFrom], [175000, 'agreed']);
    await p.evaluate(async () => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; const e = d.events.find(x => x.id === 'R');
      e.billing = 170000; e.billFrom = 'calc'; d.events.forEach(x => delete x._rev); await db.importAllData(d, 'replace'); });
  });

  await test('a calculated bill follows a change to the meal price; the repeated meal stays counted', async () => {
    await openEvent('R');
    if (await p.locator('#meal-tabs [data-id="s1"]').count()) await p.locator('#meal-tabs [data-id="s1"]').click();
    await p.locator('.svc-card[data-svc="s1"] [data-action="svc-edit"]').first().click(); await p.waitForSelector('#svc-modal.active');
    await p.locator('#svc-rate').fill('1100'); await p.locator('#btn-save-svc').click(); await p.waitForTimeout(700);
    const r = await ev('R');
    assert.deepEqual([r.billing, r.billChanges.at(-1).reason], [180000, 'Meal prices changed'], '1,10,000 + 50,000 + 20,000');
    assert.match(await p.locator('#toast-msg').innerText(), /bill now ₹1,80,000 \(meals \+ extras\)/);
  });

  await test('an agreed bill is never changed by an extra, even when it matched meals + extras', async () => {
    await openEvent('A'); await addFixed('Thamboolam', 1000);
    assert.equal(await p.locator('#ask-modal.active').count(), 0, 'nothing asked: it is known to be agreed');
    const a = await ev('A'); assert.deepEqual([a.billing, a.billFrom, a.extras.length], [100000, 'agreed', 1]);
    assert.match(await p.locator('#toast-msg').innerText(), /bill unchanged at ₹1,00,000; meals \+ extras come to ₹1,01,000/);
    assert.equal(await p.locator('[data-bill-from]').innerText(), 'Agreed with the client');
  });

  await test('an older event whose bill matches is asked once: "Agreed" keeps it and is remembered', async () => {
    await openEvent('L'); await addFixed('Thamboolam', 1000); await ask('Agreed');
    let l = await ev('L'); assert.deepEqual([l.billing, l.billFrom, l.extras.length], [100000, 'agreed', 1]);
    await addFixed('Nadaswaram', 2000);
    assert.equal(await p.locator('#ask-modal.active').count(), 0, 'not asked again');
    l = await ev('L'); assert.deepEqual([l.billing, l.extras.length], [100000, 2]);
  });

  await test('removing the last charged extra of a calculated bill with no priced meal: the bill goes back to nothing', async () => {
    await openEvent('X');
    await p.locator('#extras-list [data-action="extra-edit"]').first().click(); await p.waitForSelector('#xt-modal.active');
    await p.locator('#btn-del-extra').click(); await ask('Remove');
    const x = await ev('X');
    assert.deepEqual([x.billing, x.billFrom, (x.extras || []).length, !!x.billClearedAt], [0, undefined, 0, true]);
    assert.equal(x.billChanges.at(-1).to, 0);
  });

  await test('quote: the second dinner is its own line; accepting it updates that dinner, the bill and where the bill came from', async () => {
    await openEvent('R'); await p.locator('[data-action="quote-open"]').click(); await p.waitForSelector('#quote-modal.active');
    assert.equal(await p.locator('#quote-lines [data-q-svc="s2"]').count(), 1, 'a line for the second dinner');
    const i = await p.locator('#quote-lines [data-ql]').evaluateAll(ls => ls.findIndex(l => l.querySelector('[data-q-svc="s2"]')));
    await p.locator(`#quote-lines [data-ql="${i}"] [data-k="guests"]`).fill('60');
    await p.locator('[data-action="quote-sent"]').click(); await p.waitForTimeout(600);
    await p.selectOption('#quote-evidence', 'written'); await p.locator('[data-action="quote-accept"]').click(); await p.waitForSelector('#ask-modal.active');
    assert.match(await p.locator('#ask-msg').innerText(), /Dinner 100 @ ₹1,100, Dinner 2 · [^,]+ 60 @ ₹1,000/);
    await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(700);
    const r = await ev('R');
    assert.deepEqual([r.billing, r.billFrom, r.services.find(s => s.id === 's2').guests], [190000, 'quote', 60], '1,10,000 + 60,000 + 20,000');
    await openEvent('R');
    assert.equal(await p.locator('[data-bill-from]').innerText(), 'From accepted quote v1');
    assert.equal(await p.locator('#meal-plan .due').count(), 0, 'the bill and its parts agree');
  });

  await test('the shared quote check refuses an amount that is not quantity × rate, and amounts beyond reason', async () => {
    const r = await p.evaluate(async () => { const u = await import('./utils.js'); const m = { kind: 'meal', meal: 'dinner', guests: 100, rate: 500 };
      return [u.checkQuote({ lines: [m, { kind: 'item', label: 'Bags', qty: 2, rate: 100, amt: 1000 }] }), u.checkQuote({ lines: [m, { kind: 'item', label: 'Huge', amt: 1e20 }] }),
        u.checkQuote({ lines: [{ ...m, guests: 1e6 }] }), u.checkQuote({ lines: [{ ...m, rate: 1e9 }] }), u.checkQuote({ lines: [m, { kind: 'item', label: 'Bags', qty: 2, rate: 100, amt: 200 }] }),
        u.checkQuote({ lines: [m, { ...m }] }), u.checkQuote({ lines: [m, { ...m, svc: 's2', label: 'Dinner · again' }] })]; });
    assert.deepEqual(r, ['Bags: the amount must be quantity × rate', 'Amount too large: check it', 'Guests: up to 1,00,000', 'Rate too large: check it', '', 'Each meal can appear only once', '']);
  });

  await test('backups refuse an unknown bill origin and a malformed repeated-meal quote line', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'); const out = [];
      for (const bad of [e => { e.billFrom = 'guess'; }, e => { e.quotes[0].lines[0].svc = 12; }]) {
        const d = await db.exportAllData(); delete d.manifest; bad(d.events.find(x => x.id === 'R'));
        try { await db.importAllData(d, 'replace'); out.push('accepted'); } catch (e) { out.push(e.message); } }
      return out; });
    assert.deepEqual(r, ['Invalid bill', 'Invalid quote']);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'money-622 FAIL' : 'money 6.2.2 PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('money-622 FAIL'); process.exit(1); });
