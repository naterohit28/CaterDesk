// 6.7 Stage 2b: Add cook (owner: "Yes, start 2b", 11 Dec 2026). One form: main or specialist cook, cook (optional), meal,
// team, day, reporting time, a specialist's dishes from that meal, an agreed charge (optional). No charge makes no
// expense; a charge makes the one expense the labour sheet has always made. Nothing is filled in or sent by itself, and a
// specialist is never sent the whole menu. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const CK = 'Cook – स्वयंपाकी', CC = 'Chinese Cook – चायनीज आचारी', SC = 'Specialist Cook – स्पेशल आचारी', BOYS = 'Boys – बॉईज';
const dish = (name, meal, x = {}) => ({ name, meal, head: '', ...x });
const ev = (id, date, extra = {}) => ({ id, name: 'Sample ' + id, date, venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 200000, guests: 300, photoIds: [], meals: ['lunch', 'dinner'],
  mealPlan: { lunch: { guests: 120, rate: 300 }, dinner: { guests: 250, rate: 400 } },
  dishes: [dish('Puri Bhaji', 'lunch'), dish('Veg Manchurian', 'lunch'), dish('Hakka Noodles', 'dinner'), dish('Veg Manchurian', 'dinner'), dish('Paneer Tikka', 'dinner'), dish('Pani Puri', 'dinner', { head: 'Chaat – चाट' })], ...extra });
const DATA = { version: 'ffv2', photos: [], cPays: [], vPays: [],
  vendors: [['mc', 'Sample Main Cook'], ['cc', 'Sample Chinese Team'], ['kb', 'Sample Boys Team']].map(([id, name], i) => ({ id, name, cat: 'Labour', phone: '900000040' + i })),
  expenses: [{ id: 'x1', evId: 'W', cat: 'Labour', head: BOYS, amt: 1800, date: day(8), pay: 'credit', venId: 'kb', billIds: [], notes: 'Labour sheet: Evening 3 @ ₹600' }],
  events: [ev('OLD', day(-20), { labour: { mode: '', expIds: {}, rows: [{ id: 'o1', role: CC, venId: 'cc', job: true, people: 2, rate: 8000, fare: 0, meal: 'dinner' }] } }),
    ev('E', day(8)), ev('ONE', day(9), { meals: ['dinner'], mealPlan: { dinner: { guests: 250, rate: 400 } } }),
    ev('W', day(8), { labour: { mode: '', expIds: { [`Labour|${BOYS}|kb`]: 'x1' }, rows: [{ id: 'w1', role: BOYS, venId: 'kb', rate: 600, counts: { e: 3 } }, { id: 'w2', role: SC, venId: 'cc', job: true, people: 1, rate: 0, fare: 0, meal: 'dinner', dishes: ['Paneer Tikka'] }] } })] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; delete d.exportedAt; return d; });
  const evOf = async id => (await dump()).events.find(e => e.id === id);
  const jobs = async id => ((await evOf(id)).labour?.rows || []).filter(r => r.job);
  const expOf = async id => (await dump()).expenses.filter(x => x.evId === id);
  const openEvent = async id => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator(`#ev-list [data-action="evdetail"][data-id="${id}"]:visible`).click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const addCook = async () => { await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-cook"]').click(); await p.waitForSelector('#ck-modal.active'); await p.waitForTimeout(200); if (await p.locator('#ck-role').count()) await p.selectOption('#ck-role', CC); };
  const kind = main => p.locator(`[data-ck-act="kind"][data-v="${main}"]`).click();
  const chips = () => p.locator('#ck-dishes [data-ck-dish]').evaluateAll(els => els.map(e => e.dataset.name));
  const tick = n => p.locator(`#ck-dishes [data-name="${n}"]`).click();
  const closeForm = async () => { await p.locator('#ck-modal [data-action="close-modal"]').click(); await p.waitForTimeout(300); if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button', { hasText: 'Discard' }).click(); await p.waitForTimeout(400); };
  const save = async () => { await p.locator('#ck-save').click(); await p.waitForFunction(() => !document.getElementById('ck-modal').classList.contains('active')); await p.waitForTimeout(500); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);

  await test('opens on Main cook with nothing filled in; last time\'s cook is only offered; just looking saves nothing', async () => {
    const was = JSON.stringify(await dump());
    await openEvent('E'); await addCook();
    assert.equal(await p.locator('[data-ck-act="kind"][data-v="true"]').getAttribute('aria-pressed'), 'true');
    for (const id of ['ck-ven', 'ck-people', 'ck-time', 'ck-rate']) assert.equal(await p.locator('#' + id).inputValue(), '', id);
    assert.equal(await p.locator('#ck-date').inputValue(), day(8)); assert.equal(await p.locator('#ck-dishes').count(), 0, 'the main cook has no dish picker');
    await kind(false);
    assert.equal(await p.locator('#ck-role').inputValue(), SC, '6.8.5: never a Chinese cook unless chosen'); await p.selectOption('#ck-role', CC); assert.match(await p.locator('[data-ck-act="use-ven"]').innerText(), /Sample Chinese Team/);
    assert.equal(await p.locator('#ck-ven').inputValue(), '', 'not applied'); assert.match(await p.locator('[data-ck-act="use-rate"]').innerText(), /8,000/); assert.equal(await p.locator('#ck-rate').inputValue(), '');
    await closeForm(); assert.equal(JSON.stringify(await dump()), was);
  });

  await test('entries are not lost by Back: it asks first', async () => {
    await addCook(); await p.fill('#ck-people', '4'); await p.goBack(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: 'Keep' }).click(); await p.waitForTimeout(400);
    assert.equal(await p.locator('#ck-people').inputValue(), '4'); await closeForm();
    assert.equal((await jobs('E')).length, 0);
  });

  await test('an event with one meal: that meal is chosen', async () => {
    await openEvent('ONE'); await addCook(); assert.equal(await p.locator('#ck-meal').inputValue(), 'dinner'); assert.match(await p.locator('#ck-body').innerText(), /250 guests/); await closeForm();
  });

  await test('main cook, whole event, with a name only: saved, no expense, nothing confirmed; a later sheet save keeps it', async () => {
    await openEvent('E'); await addCook(); await p.selectOption('#ck-ven', 'mc'); await save();
    const [r] = await jobs('E');
    assert.deepEqual([r.role, r.venId, r.people, r.rate, r.confirmed, r.meal, r.date], [CK, 'mc', 0, 0, undefined, undefined, day(8)]);
    assert.equal((await expOf('E')).length, 0); assert.equal((await evOf('E')).labourOrders, undefined, 'no booking'); assert.equal((await evOf('E')).sentLog, undefined);
    await p.locator('[data-action="lab-edit"]').click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300);
    await p.locator('#btn-save-lab').click(); await p.waitForTimeout(900);
    if (await p.locator('#lab-modal.active').count()) await p.locator('#btn-save-lab').click();
    await p.waitForTimeout(400); assert.deepEqual((await jobs('E')).map(x => x.id), [r.id], 'kept');
  });

  await test('specialist: only the dishes of the chosen meal that we cook; another meal drops the ones not on it', async () => {
    await openEvent('E'); await addCook();
    assert.equal(await p.locator('[data-ck-act="kind"][data-v="false"]').getAttribute('aria-pressed'), 'true', 'this event has a main cook already');
    await p.selectOption('#ck-meal', 'dinner'); assert.deepEqual(await chips(), ['Hakka Noodles', 'Veg Manchurian', 'Paneer Tikka'], 'not the outsourced Pani Puri, not lunch');
    assert.match(await p.locator('#ck-body').innerText(), /250 guests/);
    await tick('Hakka Noodles'); await tick('Veg Manchurian'); await p.selectOption('#ck-meal', 'lunch');
    assert.deepEqual(await chips(), ['Puri Bhaji', 'Veg Manchurian']); assert.equal(await p.locator('#ck-dishes [aria-pressed="true"]').count(), 1);
    await p.selectOption('#ck-meal', 'dinner'); await tick('Hakka Noodles');
    await p.selectOption('#ck-ven', 'cc'); await p.fill('#ck-people', '3'); await p.fill('#ck-time', '15:00'); await save();
    const r = (await jobs('E'))[1];
    assert.deepEqual([r.role, r.venId, r.meal, r.dishes, r.people, r.time, r.rate], [CC, 'cc', 'dinner', ['Veg Manchurian', 'Hakka Noodles'], 3, '15:00', 0]);
    assert.equal((await expOf('E')).length, 0);
    const t = await p.locator('#labour-card').innerText(); assert.match(t, /Sample Chinese Team/); assert.match(t, /Hakka Noodles/);
  });

  await test('another cook sees who already has a dish; Save & send menu asks for dishes before saving anything', async () => {
    await addCook(); await p.selectOption('#ck-meal', 'dinner');
    assert.match(await p.locator('#ck-dishes [data-name="Hakka Noodles"]').innerText(), /Chinese Cook/);
    await p.locator('#ck-send').click(); assert.match(await p.locator('#ck-err').innerText(), /Choose their dishes first/);
    assert.equal((await jobs('E')).length, 2, 'nothing saved'); await closeForm();
  });

  await test('Send menu for a specialist with no dishes asks for them, then sends only those', async () => {
    await addCook(); await p.selectOption('#ck-role', SC); await p.selectOption('#ck-meal', 'dinner'); await p.selectOption('#ck-ven', 'cc'); await save();
    const r = (await jobs('E'))[2]; assert.equal(r.dishes, undefined);
    await p.locator(`[data-action="cook-menu"][data-id="${r.id}"]`).click(); await p.waitForSelector('#ask-modal.active');
    assert.match(await p.locator('#ask-modal').innerText(), /no dishes yet/); assert.equal(await p.locator('#cm-modal.active').count(), 0);
    await p.locator('#ask-actions button').first().click(); await p.waitForSelector('#ck-modal.active'); await p.waitForTimeout(200);
    assert.equal(await p.locator('#ck-rate').count() + await p.locator('#ck-ven').count(), 0, 'dishes only');
    await tick('Paneer Tikka'); await p.locator('#ck-send').click(); await p.waitForSelector('#cm-modal.active'); await p.waitForTimeout(300);
    await p.selectOption('#cm-lang', 'en'); const t = await p.locator('#cm-preview').innerText();
    assert.match(t, /Your dishes to cook/); assert.match(t, /• Paneer Tikka/); assert.doesNotMatch(t, /Hakka Noodles|Puri Bhaji/); assert.equal(await p.locator('#cm-what').isVisible(), false);
    const now = (await jobs('E')).find(x => x.id === r.id); assert.deepEqual({ ...now, dishes: 0 }, { ...r, dishes: 0 }, 'only its dishes changed'); assert.deepEqual(now.dishes, ['Paneer Tikka']);
    assert.equal((await evOf('E')).sentLog, undefined, 'opening the menu sends nothing');
    await p.locator('#cm-modal [data-action="close-modal"]').click(); await p.waitForTimeout(400);
  });

  await test('a charge needs the cook; with one it is a single expense owed to them, and recorded work is unchanged', async () => {
    await openEvent('W'); const was = await evOf('W'), x1 = (await expOf('W'))[0];
    await addCook(); await p.fill('#ck-rate', '12000'); await p.locator('#ck-save').click(); await p.waitForTimeout(200);
    assert.match(await p.locator('#ck-err').innerText(), /Choose the cook/); assert.equal((await jobs('W')).length, 1);
    await p.selectOption('#ck-ven', 'mc'); assert.equal(await p.locator('#ck-rate').inputValue(), '12000'); await save();
    const xs = await expOf('W'), c = xs.find(x => x.venId === 'mc');
    assert.equal(xs.length, 2); assert.deepEqual([c.amt, c.head, c.pay, c.cat], [12000, CK, 'credit', 'Labour']);
    const still = xs.find(x => x.id === 'x1'); for (const k of ['amt', 'head', 'venId', 'pay', 'date']) assert.equal(still[k], x1[k], k);
    const rows = (await evOf('W')).labour.rows; assert.deepEqual(rows.find(r => r.id === 'w1').counts, was.labour.rows[0].counts); assert.deepEqual(rows.find(r => r.id === 'w2').dishes, ['Paneer Tikka']);
    assert.equal(rows.filter(r => r.job).length, 2);
  });

  await test('the form fits a phone: no sideways scroll, boxes 44 px or taller', async () => {
    await addCook(); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const s = document.querySelector('#ck-modal .sheet'); return { wide: s.scrollWidth - s.clientWidth, small: [...s.querySelectorAll('input,select,.btn')].filter(x => x.offsetParent && x.getBoundingClientRect().height < 43.5).map(x => x.id) }; });
    assert.ok(r.wide <= 0, 'sideways ' + r.wide); assert.deepEqual(r.small, []); await closeForm();
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'add cook 6.7 FAIL' : 'add cook 6.7 PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('add cook 6.7 FAIL'); process.exit(1); });
