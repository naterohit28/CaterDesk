// 6.8.5 (owner, 22 Dec 2026): the other points of the ten-caterer test. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright'); const assert = require('node:assert/strict');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const T = 1797000000000, id = (p, n) => `${p}_${T + n * 60000}_t${n}`;   // entered in this order
const quote = (gst, extra = {}) => ({ v: 1, status: 'accepted', acceptedAt: '2026-12-01T10:00:00.000Z', lines: [{ kind: 'meal', meal: 'lunch', guests: 150, rate: 350 }], gst, ...extra });
const EV = () => ({ id: 'E', name: 'Sample Office Lunch', date: day(5), venue: 'Sample Hall', type: 'Other', mobile: '9000000001', billing: 52500, billFrom: 'quote', guests: 150, photoIds: [], meals: ['lunch'],
  mealPlan: { lunch: { guests: 150, rate: 350 } }, quotes: [quote({ rate: 5, taxable: 52500 })], gst: { rate: 5, taxable: 52500, amount: 2625, from: 'Quote v1' } });
(async () => {
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await b.newContext({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } })).newPage(); p.setDefaultTimeout(8000);
  const errors = []; p.on('pageerror', e => errors.push(e.message)); let failed = 0;
  const test = async (n, fn) => { try { await fn(); console.log(n + ' PASS'); } catch (e) { failed++; console.error(e); console.log(n + ' FAIL'); } };
  const U = (fn, a) => p.evaluate(`(async a => { const u = await import('./utils.js'); return (${fn})(u, a); })(${JSON.stringify(a ?? null)})`);
  const load = async d => { await p.evaluate(async d => { const db = await import('./db.js'); await db.importAllData({ version: 'ffv2', photos: [], events: [], vendors: [], expenses: [], cPays: [], vPays: [], ...d }, 'replace'); localStorage.setItem('ffv2_intro_seen', JSON.stringify(db.APP_VERSION)); }, d); await p.reload(); await p.waitForSelector('#kpi .card'); };
  const openEv = async () => { await p.locator('#n-events:visible').click(); await p.locator('#ev-list [data-action="evdetail"]:visible').first().click(); await p.waitForSelector('#tab-evdetail .detail-name'); await p.waitForTimeout(300); };
  const setBill = async v => { await p.locator('#hdr-edit').click(); await p.waitForSelector('#ev-modal.active'); await p.fill('#ev-billing', String(v)); await p.locator('#btn-save-event').click(); await p.waitForTimeout(700); };
  const ev = () => p.evaluate(async () => (await import('./db.js')).getOne('events', 'E'));
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });

  const all = store => p.evaluate(async s => (await import('./db.js')).getAll(s), store);
  const ask = async re => { await p.waitForSelector('#ask-modal.active'); const t = await p.locator('#ask-modal').innerText(); if (re) assert.match(t, re); return t; };
  const tap = async sel => { await p.locator(sel).first().click(); await p.waitForTimeout(600); };
  const askTap = async text => { await p.locator('#ask-actions button', { hasText: text }).first().click(); await p.waitForTimeout(700); };
  const pay = (n, amt, x = {}) => ({ id: id('CP', n), evId: 'E', amt, date: day(0), mode: 'Cash – रोख', ...x });
  const PLAIN = x => ({ ...EV(), quotes: undefined, gst: undefined, billFrom: 'calc', ...x });
  const openAll = () => p.evaluate(() => document.querySelectorAll('#tab-evdetail details').forEach(d => { d.open = true; }));

  await test('speak or type: a cook advance is a cost; digits in a name are not money; workers with an amount keep it; a new event', async () => {
    const r = await p.evaluate(async () => { const { understand: u } = await import('./nl.js');
      const c = { events: [{ id: 'e', name: 'Sample Client 8 Birthday', venue: 'Test Hall', date: '2026-12-22' }], vendors: [{ id: 'v', name: 'Test Grocer', cat: 'Raw Material' }], today: '2026-12-22' };
      return ['cook advance 5000', 'advance 5000', 'Sample Client 8 ne 5000 diya cash', '3 boys 1500', 'gas 900 cash Sample Client 8', '15 boys bulana dinner', 'new event for Sample Client 9 on 10 Jan 60 plates'].map(t => { const x = u(t, c); return [x.kind, x.amount ?? null]; }); });
    assert.deepEqual(r.slice(0, 5), [['expense', 5000], ['cpay', 5000], ['cpay', 5000], ['expense', 1500], ['expense', 900]]);
    assert.equal(r[6][0], 'event'); assert.ok(!['expense', 'cpay'].includes(r[5][0]));
  });
  await test('new event: Lunch does not add Breakfast', async () => {
    await load({ events: [EV()] }); await p.locator('#n-events:visible').click(); await p.locator('#fab').click(); await p.waitForSelector('#ev-modal.active');
    await p.locator('#ev-meals [data-meal="lunch"]').click();
    assert.deepEqual(await p.locator('#ev-meals [aria-pressed="true"]').evaluateAll(b => b.map(x => x.dataset.meal)), ['lunch']);
  });
  await test('refund: ticked in the payment form, never more than received; overpaid is said; deleting asks first', async () => {
    await load({ events: [PLAIN({ billing: 52500 })], cPays: [pay(1, 60000)] }); await openEv(); await openAll(); assert.match(await p.locator('#ev-over').innerText(), /₹7,500 more than the bill/);
    await tap('[data-action="open-cpay"]:visible'); await p.locator('#cpay-refund').check(); await p.fill('#cpay-amt', '70000'); await tap('#btn-save-cpay');
    assert.equal((await all('cPays')).length, 1, 'more than was received is refused');
    await p.fill('#cpay-amt', '7500'); await tap('#btn-save-cpay');
    const back = (await all('cPays')).find(x => x.refund); assert.deepEqual([back.amt, back.refund], [-7500, true]);
    assert.equal(await U('(u, [e, c]) => u.settlementStatus(e, c).received', [await ev(), await all('cPays')]), 52500);
    await openAll(); assert.match(await p.locator('#tab-evdetail').innerText(), /Refund · /);
    await p.locator('[data-action="delete"][data-type="cPays"]').first().click(); await ask(); assert.equal((await all('cPays')).length, 2);
    await p.locator('#ask-actions .btn-ghost').click(); await p.waitForTimeout(500); assert.equal((await all('cPays')).length, 2, 'Cancel keeps it');
  });
  await test('client bill: rows add up to the bill; GST, payments and balance; nothing internal', async () => {
    const e = { ...EV(), billing: 60000, gst: { rate: 5, taxable: 60000, amount: 3000 }, billFrom: 'agreed', quotes: [] };
    const B = await U('(u, [e, c]) => u.clientBill(e, c)', [e, [pay(1, 20000)]]);
    assert.equal(B.rows.reduce((s, r) => s + r.amtP, 0), 6000000); assert.deepEqual([B.total, B.received, B.balance], [63000, 20000, 43000]);
    await load({ events: [e], cPays: [pay(1, 20000)], expenses: [{ id: 'x', evId: 'E', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 777, date: day(0), pay: 'paid', billIds: [] }] }); await openEv();
    await p.locator('[data-action="bill-open"]').click(); const t = await ask(/₹63,000/); assert.match(t, /₹43,000/); assert.doesNotMatch(t, /777|contribution|margin/i);
    await askTap('Send on WhatsApp'); await p.waitForSelector('#wa-words'); assert.match(await p.locator('#wa-words').inputValue(), /₹63,000[\s\S]*₹43,000/);
    await p.selectOption('#wa-lang', 'hi'); assert.match(await p.locator('#wa-words').inputValue(), /नमस्ते/); await p.evaluate(() => localStorage.removeItem('ffv2_msglang'));
  });
  await test('accepted quote: a new version starts from the event as it is now, with its GST; the earlier one is replaced', async () => {
    const q = quote({ rate: 5, taxable: 52500 }), e = { ...EV(), mealPlan: { lunch: { guests: 170, rate: 350 } }, billing: 59500 };
    const n = await U('(u, [e, q]) => { const d = u.nextRevision(e, q); return [d.lines[0].guests, d.gst.taxable, d.gst.rate]; }', [e, q]); assert.deepEqual(n, [170, 59500, 5]);
    await load({ events: [e] }); await openEv(); await p.locator('[data-action="quote-open"]').click(); await p.waitForTimeout(500);
    assert.match(await p.locator('[data-action="quote-new"]').innerText(), /Change this quote/);
    await p.locator('[data-action="quote-new"]').click(); await p.waitForTimeout(300); await p.locator('[data-action="quote-share"]').click(); await p.waitForTimeout(700);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions .btn-ghost').click(); await p.waitForTimeout(400); }
    await p.locator('[data-action="quote-sent"]').click(); await p.waitForTimeout(600); await p.selectOption('#quote-evidence', 'written'); await p.locator('[data-action="quote-accept"]').click(); await ask(/Use quote v2/); await askTap('Yes, use it');
    const g = await ev(), old = g.quotes.find(x => x.v === 1); assert.deepEqual(old, e.quotes[0], 'the earlier accepted quote is untouched'); assert.deepEqual([g.billing, g.gst.amount, g.gst.from, await U('(u, e) => u.acceptedQuote(e).v', g)], [59500, 2975, 'Quote v2', 2]);
    await p.locator('[data-action="quote-open"]').click(); await p.waitForTimeout(400); assert.match(await p.locator('#quote-versions').innerText(), /v1 ·\s*Replaced[\s\S]*v2 ·\s*Accepted/);
  });
  await test('receipt and reminder: your business name, one language chosen, also without a saved mobile', async () => {
    await p.evaluate(() => localStorage.setItem('ffv2_profile', JSON.stringify({ name: 'Sample Caterers', phone: '9000000002' })));
    await load({ events: [PLAIN({ mobile: '', date: day(-2) })], cPays: [pay(1, 20000)] });
    await p.evaluate(() => localStorage.setItem('ffv2_profile', JSON.stringify({ name: 'Sample Caterers', phone: '9000000002' })));
    await openEv(); await openAll(); await p.locator('a[aria-label="Send receipt on WhatsApp"]').click(); await p.waitForSelector('#wa-words');
    let t = await p.locator('#wa-words').inputValue(); assert.match(t, /Received: ₹20,000/); assert.match(t, /Sample Caterers/); assert.doesNotMatch(t, /CaterDesk|[ऀ-ॿ]/);
    await p.selectOption('#wa-lang', 'mr'); t = await p.locator('#wa-words').inputValue(); assert.match(t, /नमस्कार/); assert.match(t, /₹20,000/);
    await p.evaluate(() => localStorage.removeItem('ffv2_msglang'));
  });
  await test('expense: a vendor usually on credit never turns Paid now into credit; the event is named; an unknown item keeps its name; a slip of a zero is asked', async () => {
    const V = { id: 'v', name: 'Sample Grocer', cat: 'Raw Material', phone: '' }, cr = n => ({ id: id('EX', n), evId: 'E', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 100 * n, date: day(-n), pay: 'credit', venId: 'v', billIds: [] });
    await load({ events: [PLAIN(), PLAIN({ id: 'E2', name: 'Sample Second Party' })], vendors: [V], expenses: [cr(1), cr(2), cr(3)] });
    await openEv(); await p.locator('#fab').click(); await p.waitForSelector('#exp-modal.active');
    const opts = await p.locator('#exp-ev option').allInnerTexts(); assert.ok(opts.some(o => /Sample Second Party/.test(o)) && opts.some(o => /Sample Office Lunch/.test(o)), opts.join('|'));
    await p.evaluate(() => { const s = document.querySelector('#exp-vendor'); s.value = 'v'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(200);
    assert.equal(await p.locator('#exp-pay').getAttribute('data-value'), 'paid');
    await p.evaluate(() => { const s = document.querySelector('#exp-vendor'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await p.fill('#exp-find', 'nariyal pack'); await p.locator('#exp-find-res [data-qnote]').click(); await p.fill('#exp-amt', '2500000'); await tap('#btn-save-exp'); await ask(/more than this event's whole bill/);
    await p.locator('#ask-actions .btn-ghost').click(); await p.waitForTimeout(500); assert.equal((await all('expenses')).length, 3);
    await p.fill('#exp-amt', '250'); await tap('#btn-save-exp'); const x = (await all('expenses')).find(y => y.amt === 250); assert.deepEqual([x.head, x.notes, x.pay], ['Misc – इतर खर्च', 'nariyal pack', 'paid']);
  });
  await test('meals: another day of the same event has its own date, guests and price, joins the bill, and can be removed', async () => {
    await load({ events: [PLAIN()] }); await openEv();
    await p.locator('[data-action="svc-open"]:visible, [data-action="menu-add"]:visible, [data-action^="svc"]:visible').first().click(); await p.waitForSelector('#svc-modal.active');
    await p.selectOption('#svc-meal', '__more'); await ask(/Which meal/); await askTap('Lunch');
    assert.equal(await p.locator('#svc-date').inputValue(), day(6)); assert.equal(await p.locator('#svc-guests').inputValue(), '150');
    await p.fill('#svc-guests', '100'); await p.fill('#svc-add', 'Puri Bhaji, Poha'); await tap('#btn-save-svc');
    let e = await ev(); const s = e.services.find(x => x.date === day(6)); assert.deepEqual([s.meal, s.guests, s.rate, e.billing], ['lunch', 100, 350, 87500]);
    assert.equal(e.dishes.filter(d => d.svc === s.id).length, 2); assert.equal(await U('(u, e) => u.eventPlates(e)', e), 250);
    await p.locator('[data-action^="svc"]:visible').first().click(); await p.waitForSelector('#svc-modal.active'); await p.selectOption('#svc-meal', s.id); await p.waitForTimeout(200);
    await p.locator('#btn-svc-remove').click(); await ask(/Remove/); await askTap('Remove');
    e = await ev(); assert.deepEqual([e.services.length, e.billing, (e.dishes || []).length], [1, 52500, 0]);
  });
  await test('payment plan divides the amount with GST and shows what is already in', async () => {
    await load({ events: [{ ...EV() }], cPays: [pay(1, 10000)] }); await openEv(); await openAll(); await p.locator('[data-action="plan-edit"]:visible').first().click(); await p.waitForSelector('#plan-modal.active');
    assert.match(await p.locator('#plan-sum').innerText(), /^Bill ₹55,125 with GST · scheduled .* · ₹10,000 already received$/);
  });
  await test('bill that no longer matches the meals: one asked step puts it right; not offered on an accepted quote', async () => {
    await load({ events: [PLAIN({ billing: 50000, billFrom: 'agreed' })] }); await openEv(); await openAll(); await p.locator('[data-action="bill-match"]').click(); await ask(/₹50,000 → ₹52,500/); await askTap('Yes, change it');
    assert.equal((await ev()).billing, 52500);
    await load({ events: [{ ...EV(), billing: 50000 }] }); await openEv(); await openAll(); assert.equal(await p.locator('[data-action="bill-match"]').count(), 0);
  });
  await test('cook: a new cook can be added from Add cook and comes back chosen; vendor page adds a bill and names who is paid', async () => {
    await load({ events: [PLAIN()] }); await openEv(); await openAll(); await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-cook"]').click(); await p.waitForSelector('#ck-modal.active');
    await p.locator('#ck-modal [data-ck-f="venId"]').selectOption('__new'); await p.waitForSelector('#ven-modal.active'); await p.fill('#ven-name', 'Sample New Cook'); await tap('#btn-save-ven');
    const v = (await all('vendors'))[0]; assert.equal(v.cat, 'Labour'); assert.equal(await p.locator('#ck-modal [data-ck-f="venId"]').inputValue(), v.id);
    await load({ events: [PLAIN()], vendors: [{ id: 'v', name: 'Sample Grocer', cat: 'Raw Material' }] }); await p.locator('#n-vendors:visible').click(); await p.locator('#ven-list [data-action="vendetail"]:visible').first().click(); await p.waitForTimeout(400);
    await p.locator('[data-action="ven-bill"]').click(); await p.waitForSelector('#exp-modal.active'); assert.deepEqual([await p.locator('#exp-vendor').inputValue(), await p.locator('#exp-pay').getAttribute('data-value')], ['v', 'credit']);
  });
  await test('vendor order message: chosen language, same facts', async () => {
    await load({ events: [PLAIN({ dishes: [{ name: 'Masala Dosa', meal: 'lunch', head: 'Dosa – डोसा' }] })], vendors: [{ id: 'v', name: 'Sample Dosa', cat: 'Live Counter', specialty: 'Dosa – डोसा', phone: '9000000003' }] }); await openEv(); await openAll();
    await p.locator('[data-action="order-open"]:visible, [data-action="ord-new"]:visible, [data-action^="order"]:visible').first().click(); await p.waitForSelector('#ord-modal.active');
    assert.match(await p.locator('#ord-text').inputValue(), /^Namaste! New order:/); await p.selectOption('#ord-lang', 'hi'); await p.waitForTimeout(200);
    const t = await p.locator('#ord-text').inputValue(); assert.match(t, /^नमस्ते! नया ऑर्डर:/); assert.match(t, /150 प्लेट/); assert.doesNotMatch(t, /Counter|Ready by|undefined/);
  });
  await test('6.8.6 display: today card on its lines in Marathi; Hindi words on the bill; GST button level', async () => {
    const shot = n => process.env.OUT ? p.screenshot({ path: `${process.env.OUT}/686-${n}.png` }) : null;
    await load({ events: [{ ...EV(), date: day(0) }] });
    for (const l of ['mr', 'both', 'hd']) {
      await p.evaluate(l => localStorage.setItem('ffv2_lang', l), l); await p.reload(); await p.waitForSelector('#n-home:visible'); await p.locator('#n-home:visible').click(); await p.waitForSelector('#today-list .today-ev'); await p.waitForTimeout(400); await shot('home-' + l);
      const h = await p.locator('#today-list').evaluate(e => ['.title-sm', '.today-open'].map(s => { const x = e.querySelector(s); return [x.innerText.split('\n').length, x.getBoundingClientRect().height / parseFloat(getComputedStyle(x).lineHeight)]; }));
      assert.equal(h[0][0], 1, l + ' name line'); assert.equal(h[1][0], 1, l + ' no dot on its own line'); if (l !== 'both') assert.ok(h[1][1] < 1.6, l + ' one line');
    }
    await openEv(); await p.locator('[data-action="bill-open"]').click(); const t = await ask(/ग्राहक का फ़ाइनल बिल/); assert.match(t, /उप-योग/); assert.doesNotMatch(t, /Subtotal|Print|Final bill/); await shot('bill-hd');
    await p.locator('#ask-actions .btn-wa').click(); await p.waitForSelector('#wa-words'); assert.match(await p.locator('#ask-modal').innerText(), /संदेश की भाषा/); await shot('send-hd'); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
    await p.evaluate(() => { localStorage.setItem('ffv2_lang', 'en'); localStorage.removeItem('ffv2_msglang'); }); await load({ events: [EV()] }); await openEv(); await p.locator('[data-action="quote-open"]').click(); await p.locator('[data-action="quote-new"]').click(); await p.waitForTimeout(500);
    const mid = await p.locator('.q-gst-fill').evaluate(r => [...r.children].map(x => { const b = x.getBoundingClientRect(); return b.top + b.height / 2; })); assert.ok(Math.abs(mid[0] - mid[1]) <= 1.5, 'level: ' + mid); await shot('quote');
  });
  await test('no page errors', async () => assert.deepEqual(errors, []));
  await b.close(); console.log(failed ? 'ten-caterers-685 FAIL' : 'the 6.8.5 fixes hold PASS'); if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('ten-caterers-685 FAIL'); process.exitCode = 1; });
