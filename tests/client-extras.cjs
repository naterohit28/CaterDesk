// 6.2.0 (owner, 29 Nov 2026; CTO go): client extras and a function sheet for each reader.
// Extras: counter setup, bhatji package, nadaswaram, thamboolam… charged per piece (qty × rate), fixed, or included in
// the package (no revenue, still on the function sheet); the team's details are kept apart from the charge. Amounts are
// in whole paise; the bill follows meals + extras only while it is the app's own figure (never a typed bill, an accepted
// quote or a reconciled event). Quotes start with the charged extras and show quantity × rate (rates on) or the amount
// only (rates off). The function sheet: Everything / Kitchen / Vendors, all meals or one, as text or pictures made on the
// phone. Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const CHAAT = 'Chaat – चाट';
const base = (id, name, x = {}) => ({ id, name, date: day(10), venue: 'Sample Lawns', locality: 'Vashi', type: 'Wedding – लग्न', guests: 200, photoIds: [], meals: ['dinner'], ...x });
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'cs', name: 'Sample Chaat Stall', cat: 'Live Counter', specialty: CHAAT, phone: '9000000001' }],
  events: [
    base('E', 'Sample Extras Wedding', { billing: 100000, mealPlan: { dinner: { guests: 200, rate: 500 } }, services: [{ id: 'svc-dinner', meal: 'dinner', time: '20:00' }],
      dishes: [{ name: 'Dal Makhani', meal: 'dinner', cat: 'dal' }, { name: 'Paneer Lababdar', meal: 'dinner', cat: 'main' }, { name: 'Pani Puri', meal: 'dinner', head: CHAAT, cat: 'snacks' }],
      orders: [{ id: 'o1', head: CHAAT, svc: 'svc-dinner', venId: 'cs', plates: 180, status: 'sent', date: day(10), time: '19:30', at: new Date().toISOString(), messages: [] }],
      functionSheet: { timings: 'team reaches 5 pm' } }),
    base('T', 'Sample Typed Bill', { billing: 60000, mealPlan: { dinner: { guests: 100, rate: 500 } } }),
    base('Q', 'Sample Quoted', { billing: 80000, mealPlan: { dinner: { guests: 160, rate: 500 } },
      quotes: [{ v: 1, status: 'accepted', lines: [{ kind: 'meal', meal: 'dinner', guests: 160, rate: 500 }], at: new Date().toISOString(), sentAt: new Date().toISOString(), acceptedAt: new Date().toISOString(), evidence: 'written' }] })] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 }, acceptDownloads: true });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const ev = async id => (await dump()).events.find(e => e.id === id);
  const openEvent = async name => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]:visible', { hasText: name }).first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const addExtra = async f => {
    await p.locator('[data-action="extra-add"]').click(); await p.waitForSelector('#xt-modal.active');
    await p.fill('#xt-name', f.name); await p.locator(`#xt-charge [data-charge="${f.charge}"]`).click();
    if (f.qty != null) await p.fill('#xt-qty', String(f.qty)); if (f.unit) await p.fill('#xt-unit', f.unit); if (f.rate != null) await p.fill('#xt-rate', String(f.rate));
    if (f.amt != null) await p.fill('#xt-amt', String(f.amt)); if (f.work) await p.fill('#xt-work', f.work);
    if (f.meal != null) await p.selectOption('#xt-meal', f.meal); if (f.time) { const [h, m] = f.time.split(':').map(Number); await p.fill('#xt-time-t', `${h % 12 || 12}:${String(m).padStart(2, '0')}`); await p.locator(`#xt-time-${h < 12 ? 'am' : 'pm'}`).click(); } if (f.note) await p.fill('#xt-note', f.note);
    await p.locator('#btn-save-extra').click(); await p.waitForTimeout(500);
    // 6.2.2: an older event whose bill matches meals + extras is asked once whether the bill is calculated or agreed
    if (f.answer) { await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: f.answer }).click(); await p.waitForTimeout(500); } };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());

  await test('extras on the event: per piece, fixed and included; the app\'s own bill follows meals + extras, in whole paise', async () => {
    await openEvent('Sample Extras Wedding');
    await addExtra({ name: 'Thamboolam', charge: 'piece', qty: 300, unit: 'bags', rate: 40.5, meal: 'dinner', time: '22:00', note: 'hand out at the exit', answer: 'Calculated' });
    let e = await ev('E');
    assert.equal(e.billFrom, 'calc', '6.2.2: remembered, never asked again');
    assert.deepEqual(e.extras.map(({ id, ...x }) => x), [{ name: 'Thamboolam', charge: 'piece', qty: 300, rate: 40.5, unit: 'bags', meal: 'dinner', time: '22:00', note: 'hand out at the exit' }]);
    assert.equal(e.billing, 112150, '1,00,000 meals + 300 × 40.50');
    assert.equal(e.billChanges.at(-1).reason, 'Client extras changed');
    await addExtra({ name: 'Nadaswaram', charge: 'fixed', amt: 25000, work: '4 artists, 2 hours', meal: 'dinner', time: '19:00' });
    await addExtra({ name: 'Counter setup', charge: 'included', work: '8 counters', meal: '' });
    e = await ev('E');
    assert.equal(e.billing, 137150, 'included adds nothing');
    assert.deepEqual(e.extras.find(x => x.name === 'Counter setup'), { id: e.extras.find(x => x.name === 'Counter setup').id, name: 'Counter setup', charge: 'included', work: '8 counters' });
    const card = await p.locator('#extras-list').innerText();
    assert.match(card, /Thamboolam\n300 bags × ₹40\.50 · Dinner · 10:00 PM\nhand out at the exit\n₹12,150/);
    assert.match(card, /Nadaswaram\nFixed · 4 artists, 2 hours · Dinner · 7:00 PM\n₹25,000/);
    assert.match(card, /Counter setup\nIncluded in the package · 8 counters · Whole event\nIncluded/);
    assert.match(card, /Extras total\n₹37,150/);
    assert.match(await p.locator('#meal-plan').innerText(), /Extras \(2\)\s*₹37,150[\s\S]*Meals \+ extras\s*₹1,37,150/);
    assert.equal(await p.locator('#meal-plan .due').count(), 0, 'bill matches meals + extras');
    assert.equal(await p.locator('[data-bill-from]').innerText(), 'Calculated: meals + extras');
  });

  await test('money checks: 3 decimals, a zero quantity or no name are refused; nothing saved', async () => {
    const before = JSON.stringify((await ev('E')).extras);
    for (const f of [{ name: 'Bad rate', charge: 'piece', qty: 2, rate: 12.345 }, { name: 'Zero', charge: 'piece', qty: 0, rate: 10 }, { name: '', charge: 'fixed', amt: 100 }, { name: 'Huge', charge: 'fixed', amt: 1e15 }]) {
      await addExtra(f); assert.equal(await p.locator('#xt-modal.active').count(), 1, JSON.stringify(f) + ' refused');
      await p.locator('#xt-modal [data-action="close-modal"]').click(); await p.waitForTimeout(300);
      if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
    }
    assert.equal(JSON.stringify((await ev('E')).extras), before);
  });

  await test('a typed bill and an accepted quote are never changed by extras; the difference is pointed out', async () => {
    await openEvent('Sample Typed Bill'); await addExtra({ name: 'Bhatji package', charge: 'fixed', amt: 15000, work: '2 priests' });
    assert.equal((await ev('T')).billing, 60000);
    assert.match(await p.locator('#toast-msg').innerText(), /bill unchanged at ₹60,000; meals \+ extras come to ₹65,000/);
    assert.match(await p.locator('#meal-plan').innerText(), /Bill is ₹5,000 less than meals \+ extras/);
    await openEvent('Sample Quoted'); await addExtra({ name: 'Decoration', charge: 'fixed', amt: 5000 });
    assert.equal((await ev('Q')).billing, 80000);
    assert.match(await p.locator('#toast-msg').innerText(), /from the accepted quote/);
  });

  await test('usual extras: a name used before fills its last rate on another event, and can be changed', async () => {
    await openEvent('Sample Typed Bill');
    await p.locator('[data-action="extra-add"]').click(); await p.waitForSelector('#xt-modal.active');
    await p.locator('#xt-lib [data-xt-lib]', { hasText: 'Thamboolam' }).click();
    assert.deepEqual([await p.inputValue('#xt-name'), await p.inputValue('#xt-rate'), await p.inputValue('#xt-unit')], ['Thamboolam', '40.5', 'bags']);
    assert.match(await p.locator('#xt-hint').innerText(), /Last charged ₹40\.50 each/);
    await p.locator('#xt-modal [data-action="close-modal"]').click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
  });

  await test('quote: starts with the charged extras; quantity × rate with rates shown, amount only without; amounts exact', async () => {
    await openEvent('Sample Extras Wedding');
    await p.locator('[data-action="quote-open"]').click(); await p.waitForSelector('#quote-modal.active');
    const labels = await p.locator('#quote-lines [data-k="label"]').evaluateAll(i => i.map(x => x.value));
    assert.deepEqual(labels, ['Thamboolam', 'Nadaswaram'], 'included extras are not billed');
    assert.equal(await p.locator('#quote-lines [data-ql]').nth(1).locator('[data-k="qty"]').inputValue(), '300');
    await p.locator('[data-action="quote-save"]').click(); await p.waitForTimeout(500);
    const qt = (await ev('E')).quotes.at(-1);
    const thl = qt.lines.find(l => l.label === 'Thamboolam'), thx = (await ev('E')).extras.find(x => x.name === 'Thamboolam');
    assert.deepEqual(thl, { kind: 'item', xid: thx.id, label: 'Thamboolam', qty: 300, rate: 40.5, unit: 'bags', amt: 12150 }, 'the line names the extra it came from (6.3.2)');
    const text = await p.evaluate(() => document.querySelector('#quote-total').innerText);
    assert.match(text, /₹1,37,150/);
    // GST shortcut: meals + extras fills the taxable amount for the owner to check
    await p.locator('[data-gst-add]').click(); await p.locator('[data-gst-fill="meals"]').click();
    assert.equal(await p.locator('[data-g="taxable"]').inputValue(), '100000');
    await p.locator('[data-gst-fill="all"]').click(); assert.equal(await p.locator('[data-g="taxable"]').inputValue(), '137150');
    await p.locator('[data-gst-del]').click();
    // A quantity typed in the quote: the amount is quantity × rate
    await p.locator('#quote-lines [data-ql]').nth(2).locator('[data-k="qty"]').fill('2');
    await p.locator('#quote-lines [data-ql]').nth(2).locator('[data-k="rate"]').fill('12500');
    await p.locator('[data-action="quote-save"]').click(); await p.waitForTimeout(500);
    assert.deepEqual((await ev('E')).quotes.at(-1).lines.find(l => l.label === 'Nadaswaram'), { kind: 'item', xid: (await ev('E')).extras.find(x => x.name === 'Nadaswaram').id, label: 'Nadaswaram', qty: 2, rate: 12500, amt: 25000 });
    await p.locator('[data-action="quote-share"]').click(); await p.waitForSelector('#ask-modal.active');
    const shared = await p.locator('#wa-words').inputValue();
    assert.match(shared, /Thamboolam: 300 bags × ₹40\.50 = ₹12,150/); assert.match(shared, /Nadaswaram: 2 × ₹12,500 = ₹25,000/);
    await p.locator('#ask-modal [data-action="close-modal"], #ask-actions .btn-secondary').first().click().catch(() => {}); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) await p.keyboard.press('Escape');
    await p.locator('#quote-rates').uncheck(); await p.locator('[data-action="quote-share"]').click(); await p.waitForSelector('#ask-modal.active');
    const plain = await p.locator('#wa-words').inputValue();
    assert.match(plain, /Thamboolam: ₹12,150/); assert.doesNotMatch(plain, /300 bags × /);
  });

  await test('backups keep extras and quote quantities; malformed ones are refused', async () => {
    const d = await dump(); delete d.manifest;
    const r = await p.evaluate(async d => { const db = await import('./db.js'); await db.importAllData(d, 'replace'); return (await db.exportAllData()).events.find(e => e.id === 'E').extras.length; }, d);
    assert.equal(r, 3);
    const bad = async mut => p.evaluate(async ([d, m]) => { const x = structuredClone(d); new Function('d', m)(x); try { await (await import('./db.js')).inspectBackup?.(x); await (await import('./db.js')).importAllData(x, 'replace'); return 'accepted'; } catch (e) { return e.message; } }, [d, mut]);
    for (const m of ["d.events.find(e=>e.id==='E').extras[0].charge='maybe'", "d.events.find(e=>e.id==='E').extras[0].rate=12.345", "delete d.events.find(e=>e.id==='E').extras[0].qty",
      "d.events.find(e=>e.id==='E').extras[1].amt=-5", "d.events.find(e=>e.id==='E').quotes.at(-1).lines.find(l=>l.label==='Thamboolam').amt=99"])
      assert.match(await bad(m), /Invalid|money/, m);
    await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, d);
  });

  await test('function sheet: Kitchen copy has dishes by course and extras without rates or phones; Vendors copy has orders and contacts', async () => {
    await openEvent('Sample Extras Wedding');
    await p.locator('[data-action="fs-open"]').click(); await p.waitForSelector('#fs-modal.active');
    await p.locator('[data-fs-who="kitchen"]').click();
    const k = await p.locator('#fs-text').innerText();
    assert.match(k, /\(Kitchen copy\)/); assert.match(k, /🍳 Our kitchen: Paneer Lababdar, Dal Makhani/);
    assert.match(k, /🎁 Thamboolam · 300 bags · 10:00 PM · hand out at the exit/); assert.match(k, /🎁 Nadaswaram · 4 artists, 2 hours · 7:00 PM/);
    assert.match(k, /EXTRAS FOR THE WHOLE EVENT\*\n🎁 Counter setup · 8 counters · included/);
    assert.doesNotMatch(k, /₹|9000000001|Pani Puri|40\.5|25,000/, 'no prices, no vendor phones, no counters');
    await p.locator('[data-fs-who="vendors"]').click();
    const v = await p.locator('#fs-text').innerText();
    assert.match(v, /🧑‍🍳 Chaat: Pani Puri — Sample Chaat Stall · 180 plates · Sent/); assert.match(v, /\*CONTACTS\*\nSample Chaat Stall 9000000001/);
    assert.doesNotMatch(v, /Dal Makhani|Thamboolam|₹/);
    assert.match(v, /^\*FUNCTION SHEET · Sample Lawns, Vashi · /, 'the Vendors copy names the venue and date');
    assert.doesNotMatch(v, /Sample Extras Wedding/, 'never the client or event name (as vendor orders, 5.6.2)');
    await p.locator('[data-fs-who="all"]').click();
    const a = await p.locator('#fs-text').innerText();
    assert.match(a, /Timings: team reaches 5 pm/); assert.doesNotMatch(a, /₹|1,37,150|137150/);
  });

  await test('function sheet picture: made on the phone without the internet, numbered when long', async () => {
    await ctx.setOffline(true);
    await p.evaluate(() => { navigator.canShare = undefined; });
    const downloads = []; p.on('download', d => downloads.push(d.suggestedFilename()));
    await p.locator('[data-action="fs-picture"]').click(); await p.waitForTimeout(2500);
    const made = await p.evaluate(() => window.__fsPictures);
    assert.ok(made.length >= 1 && made.every(f => f.size > 10000), JSON.stringify(made));
    assert.equal(downloads.length, made.length);
    await ctx.setOffline(false);
    // A long sheet: many dishes make numbered pictures
    const many = await p.evaluate(async () => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; const e = d.events.find(x => x.id === 'E');
      for (let i = 0; i < 70; i++) e.dishes.push({ name: `Sample Dish ${i}`, meal: 'dinner', cat: 'main' }); delete e._rev; await db.importAllData(d, 'replace'); return true; });
    assert.ok(many);
    await openEvent('Sample Extras Wedding'); await p.locator('[data-action="fs-open"]').click(); await p.waitForSelector('#fs-modal.active');
    await p.evaluate(() => { navigator.canShare = undefined; });
    await p.locator('[data-action="fs-picture"]').click(); await p.waitForTimeout(3000);
    const long = await p.evaluate(() => window.__fsPictures.map(f => f.name));
    assert.ok(long.length >= 2 && long[0].endsWith(`-1-of-${long.length}.png`), long.join(', '));
  });

  await test('removing an extra: the app\'s bill follows back down', async () => {
    await p.locator('#fs-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    await p.locator('#extras-list [data-action="extra-edit"]', { hasText: 'Nadaswaram' }).click(); await p.waitForSelector('#xt-modal.active');
    await p.locator('#btn-del-extra').click(); await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: 'Remove' }).click(); await p.waitForTimeout(500);
    const e = await ev('E'); assert.equal(e.billing, 112150); assert.equal(e.extras.length, 2);
  });

  await test('owner\'s phone test: accepting the quote makes its items the event\'s extras, keeping their team details', async () => {
    await openEvent('Sample Extras Wedding');
    await p.locator('[data-action="quote-open"]').click(); await p.waitForSelector('#quote-modal.active');
    assert.match(await p.locator('#quote-body').innerText(), /When the client accepts this quote, its items become the event.s extras/);
    // Thamboolam goes to 350 in the quote; the client accepts it
    const th = p.locator('#quote-lines [data-ql]').filter({ has: p.locator('[data-k="label"][value="Thamboolam"]') });
    await th.locator('[data-k="qty"]').fill('350');
    await p.locator('[data-action="quote-sent"]').click(); await p.waitForTimeout(600);
    await p.selectOption('#quote-evidence', 'written'); await p.locator('[data-action="quote-accept"]').click(); await p.waitForSelector('#ask-modal.active');
    assert.match(await p.locator('#ask-msg').innerText(), /Client extras: Thamboolam 350 × ₹40\.50, Nadaswaram 2 × ₹12,500/);
    await p.locator('#ask-actions button', { hasText: 'Yes, use it' }).click(); await p.waitForTimeout(700);
    const e = await ev('E'), th2 = e.extras.find(x => x.name === 'Thamboolam');
    assert.deepEqual([th2.charge, th2.qty, th2.rate, th2.unit, th2.meal, th2.time, th2.note], ['piece', 350, 40.5, 'bags', 'dinner', '22:00', 'hand out at the exit'], 'team details kept');
    assert.deepEqual(e.extras.find(x => x.name === 'Counter setup').charge, 'included', 'included extras stay');
    assert.equal(e.billing, 100000 + 350 * 40.5 + 25000, 'the bill is the accepted quote');
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'client-extras FAIL' : 'client extras PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('client-extras FAIL'); process.exit(1); });
