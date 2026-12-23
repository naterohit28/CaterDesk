// 6.6.1 (owner, 6 Dec 2026, phone test of 6.6.0, with the owner's safeguards):
// - the staff booking starts from the labour sheet (people and shift), never changing a saved order or a confirmation;
// - the WhatsApp message can be edited: a check before it goes, an edit made before the order changed is not sent
//   until looked at again, "Use CaterDesk's words" rebuilds it, the exact words are saved;
// - a new message language on an order the contractor already has is a new message, confirmations stay valid;
// - messages say "Staff booking" / "Team needed" / "Rojiya team", never labour; the app screens keep their names;
// - a comma typed at the end of the venue shows once (the stored venue is unchanged);
// - extras and other items (counter setup, rented utensils…) are ordered from their vendor with the same message
//   features; nothing becomes an expense by itself. Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const openLabourSheet = require('./open-labour-sheet.cjs');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const B = 'Boys – बॉईज', G = 'Ghati – घाटी', R = 'Rojiya Labour – रोजीया मजूर', L = 'Loading / Unloading Labour – लोडिंग / अनलोडिंग मजूर', SC = 'Specialist Cook – स्पेशल आचारी';
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [],
  expenses: [{ id: 'xe', evId: 'W', cat: 'Labour', head: 'Supervisor', amt: 2400, date: day(6), pay: 'credit', venId: 'rj', billIds: [], notes: 'Labour sheet: Morning 4 @ ₹600' }],
  vendors: [{ id: 'by', name: 'Sample Boys Team', cat: 'Labour', specialty: B, phone: '9000000002' }, { id: 'b2', name: 'Sample Second Boys', cat: 'Labour', specialty: B, phone: '9000000003' },
    { id: 'rj', name: 'Sample Rojiya Mukadam', cat: 'Labour', specialty: R, phone: '9000000001' }, { id: 'sp', name: 'Sample Biryani Specialist', cat: 'Labour', specialty: SC, phone: '9000000005' },
    { id: 'rent', name: 'Sample Rentals', cat: 'Operations', phone: '9000000040' }],
  events: [{ id: 'W', name: 'Sample Client Wedding', date: day(6), venue: 'Sample Hall,', locality: 'Sample Area', type: 'Wedding – लग्न', billing: 300000, guests: 400, photoIds: [], meals: ['lunch', 'dinner'],
    mealPlan: { lunch: { guests: 300, rate: 450 }, dinner: { guests: 400, rate: 600 } },
    dishes: [{ name: 'Dal Tadka', head: '', meal: 'lunch' }, { name: 'Veg Biryani', head: '', meal: 'dinner' }],
    extras: [{ id: 'x1', name: 'Chafing Dish', charge: 'piece', qty: 12, unit: 'pcs', rate: 150, time: '11:00' }, { id: 'x2', name: 'Counter Setup', charge: 'fixed', amt: 5000 }],
    labour: { rows: [{ id: 'r1', role: B, venId: 'by', rate: 0, counts: { m: 18 } }, { id: 'r2', role: G, venId: 'by', rate: 600, counts: { m: 10, e: 8 } },
      { id: 'r3', role: B, venId: 'b2', rate: 0, counts: { e: 5 } }, { id: 'r4', role: L, venId: 'by', rate: 0, counts: { l: 6 } },
      { id: 'r5', role: R, venId: 'rj', rate: 700, asked: 9, counts: { m: 6 } }, { id: 'r7', role: 'Supervisor', venId: 'rj', rate: 600, counts: { m: 4 } },   // r7: its cost is recorded
      { id: 'r6', role: SC, venId: 'sp', job: true, people: 2, meal: 'dinner', dishes: ['Veg Biryani'], time: '17:00', rate: 5000 }] } }] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  // After a failed step, close what it left open so the next test starts clean
  const tidy = async () => { for (let i = 0; i < 4; i++) { if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').last().click().catch(() => {}); await p.waitForTimeout(250); continue; }
    const m = p.locator('.modal-ov.active [data-action="close-modal"]').first(); if (!(await m.count())) break; await m.click().catch(() => {}); await p.waitForTimeout(300); } };
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); await tidy(); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const ev = async () => (await dump()).events.find(e => e.id === 'W');
  const order = async (ven = 'by') => (await ev()).labourOrders?.find(x => x.venId === ven);
  const text = () => p.locator('#lo-text').inputValue();
  const yes = async () => { await p.waitForTimeout(250); if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').first().click(); };
  const copy = async (edited = false) => { await p.locator('#lo-modal [data-action="lo-copy"]').click(); if (edited) { await p.waitForSelector('#ask-modal.active'); await yes(); } await p.waitForTimeout(800); };
  const openOrder = async (ven = 'by') => { await p.locator(`[data-action="lab-send"][data-id="${ven}"]`).first().click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(250); };
  const closeOrder = async () => { await p.locator('#lo-modal [data-action="close-modal"]').click(); await p.waitForTimeout(400); };
  // Change the stored event the way the app does (a checked save), for set-up steps the screens reach only over days
  const setEv = (step, oid = '') => p.evaluate(async ({ step, oid }) => { const db = await import('./db.js'), LO = await import('./labour-orders.js'), e0 = (await db.getAll('events')).find(x => x.id === 'W');
    const { _rev, ...e } = structuredClone(e0), now = new Date().toISOString();
    if (step === 'reply') { const line = e.labourOrders.find(x => x.id === oid).draft.lines.find(l => l.qty === 18);
      e.labourOrders = LO.markSent(e, oid, 1, now).labourOrders; e.labourOrders = LO.recordReply(e, oid, line.id, { k: 'confirmed', to: 12 }, now).labourOrders;
      e.labour.rows.find(r => r.id === 'r1').counts = { m: 25 }; }   // the sheet changes after the booking
    if (step === 'po-confirmed') e.purchases = e.purchases.map(x => x.item === 'Chafing Dish' ? { ...x, status: 'confirmed' } : x);
    await db.putChecked('events', e, e0); }, { step, oid });
  const openEvent = async () => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.evaluate(() => { navigator.clipboard.writeText = async () => {}; window.__wa = []; window.open = u => { window.__wa.push(decodeURIComponent(u)); return {}; }; });
    await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]', { hasText: 'Sample Client Wedding' }).first().click(); await p.waitForSelector('#tab-evdetail.active'); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());
  await openEvent();
  const before = await ev();

  await test('one type, one shift: Morning 18 comes from the sheet; the message says Staff booking and Team needed, never labour', async () => {
    await openOrder();
    assert.equal(await p.locator('#lo-q-r1').inputValue(), '18'); assert.equal(await p.locator('#lo-s-r1').inputValue(), 'm');
    const t = await text();
    assert.match(t, /^Namaste! Staff booking:\n/); assert.match(t, /\nTeam needed:\n/); assert.match(t, /• Boys – 18 \(Morning/);
    assert.doesNotMatch(t, /labour|\?/i);
    assert.match(await p.locator('#lo-mtitle').innerText(), /Labour order/, 'the screen keeps its name');
  });

  await test('one type, two shifts: two lines; Loading 6 is a loading line', async () => {
    assert.equal(await p.locator('#lo-q-r2').inputValue(), '10'); assert.equal(await p.locator('#lo-s-r2').inputValue(), 'm');
    assert.equal(await p.locator('[id="lo-q-r2#se"]').inputValue(), '8'); assert.equal(await p.locator('[id="lo-s-r2#se"]').inputValue(), 'e');
    assert.match(await p.locator('[data-lo-line="r2#se"]').innerText(), /Remove this shift/);
    assert.equal(await p.locator('#lo-s-r4').inputValue(), 'l'); assert.equal(await p.locator('#lo-q-r4').inputValue(), '6');
    const t = await text();
    assert.match(t, /Ghati – 10 \(Morning/); assert.match(t, /Ghati – 8 \(Evening/); assert.match(t, /Loading \/ Unloading team – 6 \(Loading/);
  });

  await test('another working day and the day before: each its own line, with its own day', async () => {
    await p.locator('[data-action="lo-add-day"][data-id="r1"]').click(); await p.waitForTimeout(200);
    const extra = p.locator('[data-lo-line^="r1#n"]').first(), k = await extra.getAttribute('data-lo-line');
    await p.locator(`[id="lo-q-${k}"]`).fill('12'); await p.selectOption(`[id="lo-s-${k}"]`, 'f'); await p.waitForTimeout(150);
    await p.locator(`[id="lo-d-r4"]`).fill(day(5)); await p.waitForTimeout(150);   // loading the day before
    assert.match(await text(), /Boys – 12/);
  });

  await test('a comma typed at the end of the venue shows once; the stored venue is unchanged', async () => {
    assert.match(await text(), /Venue: Sample Hall, Sample Area\n/); assert.doesNotMatch(await text(), /,,/);
    assert.equal((await ev()).venue, 'Sample Hall,');
  });

  await test('Copy saves the booking with the sheet numbers; no attendance or expense is made', async () => {
    await copy();
    const o = await order(), e = await ev();
    assert.equal(o.messages.length, 1);
    assert.deepEqual(o.messages[0].terms.lines.map(l => l.qty).sort((a, b) => a - b), [6, 8, 10, 12, 18]);
    assert.deepEqual(e.labour.rows.map(r => r.counts), before.labour.rows.map(r => r.counts), 'attendance counts untouched');
    assert.deepEqual((await dump()).expenses.map(x => x.id), ['xe'], 'no new expense');
  });

  await test('two contractors for the same worker type: each gets only their own Boys', async () => {
    await closeOrder(); await openOrder('b2');
    assert.equal(await p.locator('#lo-q-r3').inputValue(), '5'); assert.equal(await p.locator('#lo-s-r3').inputValue(), 'e');
    assert.equal(await p.locator('#lo-q-r1').count(), 0);
    assert.match(await text(), /• Boys – 5 \(Evening/); await closeOrder();
  });

  await test('a legacy line with Asked for keeps it: the booking uses it; the sheet shows the box only for that line', async () => {
    await openOrder('rj');
    assert.equal(await p.locator('#lo-q-r5').inputValue(), '9');
    assert.equal(await p.locator('#lo-q-r7').inputValue(), '', 'its cost is recorded: Morning 4 is who came, never booked from');
    assert.match(await text(), /• Rojiya team – 9 \(Morning/);
    await p.selectOption('#lo-lang', 'mr'); await p.waitForTimeout(150); assert.match(await text(), /^नमस्कार! स्टाफ बुकिंग:[\s\S]*• रोजीया टीम – 9/);
    await p.selectOption('#lo-lang', 'hi'); await p.waitForTimeout(150); assert.match(await text(), /^नमस्ते! स्टाफ बुकिंग:[\s\S]*ज़रूरी टीम:[\s\S]*• रोजिया टीम – 9/);
    assert.doesNotMatch(await text(), /मजूर|मज़दूर/);
    await closeOrder();
    await openLabourSheet(p); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300);
    await p.locator('#lab-view [data-lab-view="costs"]').click(); await p.waitForTimeout(200);
    const asks = []; for (const i of [0, 4]) { await p.locator(`[data-lab-open="${i}"]`).click(); await p.waitForTimeout(150); asks.push(await p.locator('#lab-rows [data-k="asked"]').count()); }
    assert.deepEqual(asks, [0, 1], 'only the legacy line has the box');
    await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300); if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    await p.waitForTimeout(300);
  });

  await test('specialist cook by order: the cook line is on its own booking, in Hindi with the dish in Devanagari', async () => {
    await openOrder('sp');
    await p.selectOption('#lo-lang', 'hi'); await p.waitForTimeout(150);
    const t = await text();
    assert.match(t, /^नमस्ते! रसोई टीम बुकिंग:/); assert.match(t, /• स्पेशल रसोइया – 2 लोग · रात का खाना · वेज बिरयानी/);
    await p.selectOption('#lo-lang', 'en'); await p.waitForTimeout(150); assert.match(await text(), /^Namaste! Cooking team booking:/);
    await closeOrder();
  });

  await test('a saved booking is not changed when the sheet changes; a partial confirmation stays', async () => {
    const o = await order();
    await setEv('reply', o.id);
    await openEvent(); await openOrder();
    assert.equal(await p.locator('#lo-q-r1').inputValue(), '18', 'the saved booking keeps 18');
    assert.match(await p.locator('[data-lo-reply]').first().innerText(), /Confirmed 12 of 18/);
    assert.equal(await p.locator('#lo-nothing').isVisible(), true, 'nothing new to tell');
  });

  await test('a new language on a booking they already have: a new message in Hindi, same terms, confirmation still valid', async () => {
    await p.selectOption('#lo-lang', 'hi'); await p.waitForTimeout(200);
    assert.match(await text(), /^नमस्ते! स्टाफ बुकिंग:/); assert.equal(await p.locator('#lo-nothing').isVisible(), false);
    await copy();
    const o = await order(), m = o.messages.at(-1);
    assert.equal(o.messages.length, 2); assert.equal(m.lang, 'hi'); assert.equal(m.kind, 'order');
    assert.deepEqual(m.terms.lines, o.messages[0].terms.lines, 'same people, days, shifts and times');
    assert.equal(o.messages[0].text.startsWith('Namaste! Staff booking:'), true, 'the earlier message is kept as it was');
    await closeOrder(); await openOrder();
    assert.match(await p.locator('[data-lo-reply]').first().innerText(), /Confirmed 12 of 18/);
  });

  await test('edited words: shown as edited, checked before they go, saved exactly; the numbers kept come from the boxes', async () => {
    const mine = (await text()) + '\nGate 2 se aana.';
    await p.locator('#lo-text').fill(mine); await p.waitForTimeout(200);
    assert.equal(await p.locator('#lo-edited').isVisible(), true);
    await p.locator('#lo-modal [data-action="lo-copy"]').click(); await p.waitForSelector('#ask-modal.active');
    assert.match(await p.locator('#ask-modal').innerText(), /keeps the people, days, shifts and reporting times from the boxes/);
    await p.locator('#ask-actions button', { hasText: 'Check again' }).click(); await p.waitForTimeout(400);
    assert.equal((await order()).messages.length, 2, 'Check again: nothing saved');
    await copy(true);
    const o = await order(), m = o.messages.at(-1);
    assert.equal(o.messages.length, 3); assert.equal(m.text, mine.trim()); assert.deepEqual(m.terms.lines, o.messages[0].terms.lines);
  });

  await test('the order changes after an edit: not sent until looked at again; Use CaterDesk’s words rebuilds it', async () => {
    await closeOrder(); await openOrder();
    await p.selectOption('#lo-lang', 'en'); await p.waitForTimeout(150);
    await p.locator('#lo-text').fill('Namaste! Sample words'); await p.waitForTimeout(150);
    await p.locator('#lo-q-r1').fill('20'); await p.waitForTimeout(200);
    assert.equal(await text(), 'Namaste! Sample words', 'the edit is kept'); assert.equal(await p.locator('[data-lo-stale]').count(), 1);
    const n = (await order()).messages.length;
    await p.locator('#lo-modal [data-action="lo-copy"]').click(); await p.waitForTimeout(500);
    assert.match(await p.locator('#lo-err').innerText(), /A box changed after you edited the message/); assert.equal((await order()).messages.length, n);
    await p.locator('[data-action="lo-reset-text"]').click(); await p.waitForTimeout(200);
    assert.match(await text(), /Boys – 20 \(Morning/); assert.equal(await p.locator('#lo-edited').isVisible(), false);
  });

  await test('a real change is still an update the contractor must accept; an emptied message is refused', async () => {
    await copy();
    const o = await order(), m = o.messages.at(-1);
    assert.equal(m.kind, 'revision'); assert.match(m.text, /^Namaste! Updated staff booking \(this replaces the earlier one\):/);
    await closeOrder(); await openOrder();
    assert.match(await p.locator('[data-lo-reply]').first().innerText(), /Confirmed 12 of 20/, 'more people never undoes their 12');
    await p.locator('#lo-t-r1').fill('07:00'); await p.waitForTimeout(150); await copy();   // a new reporting time: they must confirm again
    await closeOrder(); await openOrder();
    assert.match(await p.locator('[data-lo-reply]').first().innerText(), /Changed since they confirmed/);
    const n = (await order()).messages.length;
    await p.locator('#lo-text').fill('   '); await p.waitForTimeout(150); await copy(true);
    assert.match(await p.locator('#lo-err').innerText(), /message is empty/i); assert.equal((await order()).messages.length, n);
    await closeOrder();
  });

  await test('cancellation and reduction messages in Hindi say staff booking, not labour', async () => {
    await openOrder('b2'); await p.selectOption('#lo-lang', 'hi'); await copy();
    await p.locator('#lo-q-r3').fill('3'); await p.waitForTimeout(200);
    assert.match(await text(), /^नमस्ते! कम लोग चाहिए\. बदली हुई स्टाफ बुकिंग/);
    await closeOrder(); await openOrder('b2');
    await p.locator('#lo-status [data-action="lo-cancel"]').click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { const r = p.locator('#ask-modal textarea, #ask-modal input[type="text"]'); if (await r.count()) await r.first().fill('Sample reason'); await p.locator('#ask-actions button').first().click(); }
    await p.waitForTimeout(800);
    const o = await order('b2'), c = o.messages.find(m => m.kind === 'cancel');
    assert.ok(c, 'a cancellation message is prepared'); assert.match(c.text, /^नमस्ते! स्टाफ बुकिंग रद्द\./); assert.doesNotMatch(c.text, /मज़दूर/);
    await p.keyboard.press('Escape').catch(() => {}); if (await p.locator('#lo-modal.active').count()) await closeOrder();
  });

  await test('Delete order: warns first, Keep changes nothing, Delete removes it for good; plan and staff lines stay', async () => {
    const at = async () => p.evaluate(async () => { const d = await (await import('/db.js')).exportAllData(), e = d.events[0]; return { ids: (e.labourOrders || []).map(o => o.venId + (o.cancel ? ':x' : '')).sort(), rows: e.labour.rows, exp: d.expenses.length, att: e.labourPlan?.att?.length || 0 }; });
    const b = await at(), live = b.ids.find(x => !x.endsWith(':x'));
    assert.ok(live, 'an order that is running'); await openOrder(live);
    const del = () => p.locator('#lo-status [data-action="lo-delete"]').click();
    await del(); await p.waitForSelector('#ask-modal.active');
    assert.match(await p.locator('#ask-modal').innerText(), /will not be told[\s\S]*cannot be brought back/);
    await p.locator('#ask-modal button', { hasText: 'Keep it' }).click(); await p.waitForTimeout(500); assert.deepEqual(await at(), b);
    await del(); await p.locator('#ask-actions button', { hasText: 'Delete order' }).click(); await p.waitForTimeout(1200);
    const a = await at(); assert.equal(a.ids.length, b.ids.length - 1); assert.ok(!a.ids.includes(live));
    assert.deepEqual([a.rows, a.exp, a.att], [b.rows, b.exp, b.att]);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400); await p.reload(); await p.waitForTimeout(900);
    assert.deepEqual((await at()).ids, a.ids, 'gone after reopening');
  });

  await test('an extra is ordered from its vendor: quantity, time and item filled in; Hindi with the item in Devanagari; edited words saved', async () => {
    await openEvent();
    await p.locator('[data-action="extra-order"][data-id="x1"]').click(); await p.waitForSelector('#buy-modal.active'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#buy-name-f').isVisible(), false);
    assert.equal(await p.locator('#buy-qty').inputValue(), '12'); assert.equal(await p.locator('#buy-time').inputValue(), '11:00');
    await p.selectOption('#buy-ven', 'rent'); await p.waitForTimeout(150);
    assert.match(await p.locator('#buy-text').inputValue(), /^Namaste! Purchase order:\nItem: Chafing Dish\nQuantity: 12 pieces\n/);
    await p.selectOption('#buy-lang', 'hi'); await p.waitForTimeout(150);
    const hi = await p.locator('#buy-text').inputValue();
    assert.match(hi, /^नमस्ते! खरीद ऑर्डर:\nसामान: /); assert.match(hi, /मात्रा: 12 नग/);
    await p.locator('#buy-text').fill(hi + '\nसाफ़ होने चाहिए.'); await p.waitForTimeout(150);
    assert.equal(await p.locator('#buy-edited').isVisible(), true);
    await p.locator('#btn-send-buy').click(); await p.waitForSelector('#ask-modal.active'); await yes(); await p.waitForTimeout(900);
    if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    const e = await ev(), po = e.purchases.find(x => x.item === 'Chafing Dish');
    assert.equal(po.extra, true); assert.equal(po.venId, 'rent'); assert.equal(po.qty, 12); assert.equal(po.status, 'prepared');
    assert.equal(po.messages.at(-1).text, (hi + '\nसाफ़ होने चाहिए.').trim()); assert.equal(po.messages.at(-1).lang, 'hi');
    assert.deepEqual((await dump()).expenses.map(x => x.id), ['xe'], 'nothing becomes an expense by itself');
    await p.waitForTimeout(300);
    assert.match(await p.locator('[data-xt-order="x1"]').innerText(), /Sample Rentals · 12 pieces/);
  });

  await test('Order items: any item from any vendor (rented utensils), several in one message; Marathi', async () => {
    await p.locator('[data-action="items-order"]').click(); await p.waitForSelector('#buy-modal.active'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#buy-name-f').isVisible(), true);
    await p.locator('#btn-send-buy').click(); await p.waitForTimeout(300);
    assert.match(await p.locator('#buy-modal').innerText(), /Write the item/);
    await p.locator('#buy-name').fill('Tope'); await p.locator('#buy-qty').fill('4');
    await p.selectOption('#buy-ven', 'rent');
    await p.locator('#btn-buy-other').click(); await p.waitForTimeout(150);
    const row = p.locator('#buy-more [data-bm]').last(); await row.locator('[data-bk="name"]').fill('Kadhai'); await row.locator('[data-bk="qty"]').fill('2');
    await p.locator('#buy-time-t').fill('9'); await p.locator('#buy-time-am').click();
    await p.selectOption('#buy-lang', 'mr'); await p.waitForTimeout(200);
    const t = await p.locator('#buy-text').inputValue();
    assert.match(t, /^नमस्कार! खरेदी ऑर्डर:\nवस्तू:\n1\. टोप – 4 नग\n2\. कढई – 2 नग\n/);
    await p.locator('#btn-send-buy').click(); await p.waitForTimeout(900);
    if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    const ps = (await ev()).purchases.filter(x => ['Tope', 'Kadhai'].includes(x.item));
    assert.equal(ps.length, 2); assert.ok(ps.every(x => x.extra && x.grp && x.venId === 'rent'));
    assert.equal(ps[0].messages.at(-1).text, t);
  });

  await test('the same purchase in another language keeps its confirmed status; a new quantity needs sending again', async () => {
    await setEv('po-confirmed');
    await openEvent();
    const id = (await ev()).purchases.find(x => x.item === 'Chafing Dish').id;
    await p.locator('[data-xt-order="x1"] button').first().click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: /Edit \/ send again/ }).click(); await p.waitForSelector('#buy-modal.active'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#buy-lang').inputValue(), 'hi', 'opens in the language it was sent in');
    await p.selectOption('#buy-lang', 'en'); await p.waitForTimeout(150);
    await p.locator('#btn-send-buy').click(); await p.waitForTimeout(900); if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    let po = (await ev()).purchases.find(x => x.id === id);
    assert.equal(po.status, 'confirmed', 'words only: still confirmed'); assert.match(po.messages.at(-1).text, /^Namaste! Purchase order:/); assert.equal(po.messages.length, 2);
    await p.locator('[data-xt-order="x1"] button').first().click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: /Edit \/ send again/ }).click(); await p.waitForSelector('#buy-modal.active'); await p.waitForTimeout(200);
    await p.locator('#buy-qty').fill('14'); await p.waitForTimeout(150);
    await p.locator('#btn-send-buy').click(); await p.waitForTimeout(900); if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    po = (await ev()).purchases.find(x => x.id === id);
    assert.equal(po.status, 'prepared', 'a new quantity is sent again'); assert.match(po.messages.at(-1).text, /Quantity: 14 pieces/);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'order-ux-661 FAIL' : 'Staff booking from the sheet, editable messages, languages, item orders PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('order-ux-661 FAIL'); process.exit(1); });
