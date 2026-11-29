// 6.1.0 (owner, 29 Nov 2026): "Menu by meal", "Menu & orders" and "To buy" are one Menu & orders section. Meal tabs
// show one meal at a time, a dot marks a meal with something still to do, and each dish is listed once, under our
// kitchen (by course, folded past 8 dishes), a counter with its order, or a bought item with its purchase. The meal
// menu sheet edits that meal's guests and price per plate (same numbers as Edit event; never the bill; locked once
// guests are counted), and the library picker names the packages that suit the meal. Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const CHAAT = 'Chaat – चाट', DOSA = 'Dosa – डोसा';
const D = (name, meal, cat, x = {}) => ({ name, meal, cat, type: 'veg', ...x });
const dinnerKitchen = ['Paneer Lababdar', 'Veg Kolhapuri', 'Mix Veg Handi', 'Puri', 'Tandoor Roti', 'Jeera Rice', 'Veg Biryani', 'Dal Makhani', 'Gulab Jamun', 'Rasmalai'];
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'cs', name: 'Sample Chaat Stall', cat: 'Live Counter', specialty: CHAAT, phone: '9000000001' }, { id: 'ds', name: 'Sample Dosa Co', cat: 'Live Counter', specialty: DOSA, phone: '9000000002' },
    { id: 'ff', name: 'Sample Frozen Foods', cat: 'Raw Material', phone: '9000000003' }],
  events: [{ id: 'E', name: 'Sample Four Meal Wedding', date: day(6), venue: 'Sample Lawns', locality: 'Vashi', type: 'Wedding – लग्न', billing: 500000, guests: 400, photoIds: [],
    meals: ['breakfast', 'lunch', 'hightea', 'dinner'],
    mealPlan: { breakfast: { guests: 100, rate: 150 }, lunch: { guests: 300, rate: 600 }, hightea: { guests: 150, rate: 150 }, dinner: { guests: 400, rate: 750 } },
    services: [{ id: 'svc-breakfast', meal: 'breakfast', time: '08:00' }, { id: 'svc-lunch', meal: 'lunch', time: '12:30' }, { id: 'svc-hightea', meal: 'hightea', time: '17:00' }, { id: 'svc-dinner', meal: 'dinner', time: '20:00' }],
    dishes: [D('Upma', 'breakfast', 'snacks'), D('Tea', 'breakfast', 'beverage'),
      D('Dal Tadka', 'lunch', 'dal'), D('Jeera Rice', 'lunch', 'rice'), D('Pani Puri', 'lunch', 'snacks', { head: CHAAT }),
      D('Jalebi', 'hightea', 'dessert'), D('Fafda', 'hightea', 'snacks'),
      ...dinnerKitchen.map((n, i) => D(n, 'dinner', ['main', 'main', 'main', 'bread', 'bread', 'rice', 'rice', 'dal', 'dessert', 'dessert'][i])),
      D('Sev Puri', 'dinner', 'snacks', { head: CHAAT }), D('Mini Dosa', 'dinner', 'snacks', { head: DOSA }), D('Spring Rolls', 'dinner', 'starter', { src: 'buy' }),
      { name: 'Mineral Water', cat: 'beverage', type: 'veg' }],
    orders: [{ id: 'o1', head: CHAAT, svc: 'svc-dinner', venId: 'cs', plates: 300, status: 'sent', date: day(6), time: '19:30', at: new Date().toISOString(), messages: [] },
      { id: 'o2', head: CHAAT, svc: 'svc-lunch', venId: 'cs', plates: 250, status: 'confirmed', date: day(6), time: '12:00', at: new Date().toISOString(), messages: [] }],
    purchases: [{ id: 'p1', item: 'Spring Rolls', src: 'buy', svc: 'svc-dinner', venId: 'ff', qty: 400, unit: 'pcs', date: day(6), time: '18:00', status: 'confirmed', at: new Date().toISOString(), messages: [] }] },
  { id: 'C', name: 'Sample Counted Lunch', date: day(-1), venue: 'Sample Hall', type: 'Birthday – वाढदिवस', billing: 60000, guests: 100, photoIds: [],
    meals: ['lunch'], mealPlan: { lunch: { guests: 100, rate: 600 } }, dishes: [D('Dal Tadka', 'lunch', 'dal')],
    guestCounts: { lunch: { contracted: 100, rate: 600, counts: [{ n: 104, at: new Date().toISOString() }], requests: [] } } }] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const load = async () => { await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA()); await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); };
  const openEvent = async name => { await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]:visible', { hasText: name }).first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const tab = id => p.locator(`#meal-tabs [data-id="${id}"]`);
  const card = id => p.locator(`.svc-card[data-svc="${id}"]`);
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await load(); await openEvent('Sample Four Meal Wedding');

  await test('one section: no separate "Menu by meal" or "To buy" titles; four meal tabs, one meal shown', async () => {
    const titles = await p.locator('#tab-evdetail .sec-title').allInnerTexts();
    assert.ok(titles.some(t => /^Menu & orders/.test(t)));
    assert.ok(!titles.some(t => /Menu by meal|^To buy/.test(t)), titles.join(' | '));
    assert.equal(await p.locator('#buy-list').count(), 0);
    assert.deepEqual((await p.locator('#meal-tabs [data-action="meal-tab"]').allInnerTexts()).map(t => t.split('\n')[0].trim()), ['Breakfast', 'Lunch', 'High tea', 'Dinner']);
    assert.equal(await p.locator('.svc-card:visible').count(), 1);
    assert.equal(await card('svc-breakfast').isVisible(), true);
    assert.equal(await tab('svc-breakfast').getAttribute('aria-selected'), 'true');
  });

  await test('a dot marks only the meals with something still to do (dinner: Dosa not ordered)', async () => {
    assert.equal(await tab('svc-dinner').locator('.tab-dot').count(), 1);
    assert.equal(await tab('svc-lunch').locator('.tab-dot').count(), 0, 'lunch chaat is ordered');
    assert.equal(await tab('svc-breakfast').locator('.tab-dot').count(), 0);
    assert.equal(await tab('svc-dinner').locator('.tab-dot').getAttribute('aria-label'), 'needs action');
  });

  await test('dinner: each dish once, under who makes it; counters with their orders; the bought item with its purchase', async () => {
    await tab('svc-dinner').click();
    assert.equal(await card('svc-dinner').isVisible(), true); assert.equal(await card('svc-breakfast').isVisible(), false);
    const t = await card('svc-dinner').innerText();
    assert.match(t, /^Dinner/); assert.match(t, /20:00 · 400 guests · 13 dishes/); assert.doesNotMatch(t, /₹|\/ plate/, 'no price per plate here');
    assert.match(t, /2 of 3 ordered/);
    for (const n of ['Sev Puri', 'Mini Dosa', 'Spring Rolls']) assert.equal(t.split(n).length - 1, 1, n + ' listed once');
    assert.match(await card('svc-dinner').locator(`[data-counter="svc-dinner|${CHAAT}"]`).innerText(), /Chaat · Sample Chaat Stall[\s\S]*Sent · 300[\s\S]*Sev Puri/);
    assert.equal(await card('svc-dinner').locator(`[data-counter="svc-dinner|${DOSA}"] [data-action="order-new"]`).count(), 1);
    assert.match(await card('svc-dinner').locator('[data-buy="svc-dinner|spring rolls"]').innerText(), /Spring Rolls[\s\S]*Confirmed[\s\S]*Sample Frozen Foods · 400 pieces/);
  });

  await test('our kitchen: more than 8 dishes fold to one line; opened, a line per course', async () => {
    const k = card('svc-dinner').locator('[data-kitchen]');
    assert.match(await k.innerText(), /^Our kitchen · 10 dishes$/);
    await k.locator('summary').click();
    const t = await k.innerText();
    assert.match(t, /Main course: Paneer Lababdar, Veg Kolhapuri, Mix Veg Handi/); assert.match(t, /Dessert: Gulab Jamun, Rasmalai/);
    await tab('svc-lunch').click();
    assert.match(await card('svc-lunch').locator('[data-kitchen]').innerText(), /Our kitchen\n.*Dal Tadka/s, 'two dishes: not folded');
  });

  await test('every-meal dishes are listed once below the meals; the tip is shown once', async () => {
    assert.match(await p.locator('#meal-menus .svc-shared').innerText(), /^Every meal: Mineral Water$/);
    assert.equal(await p.locator('.mo-tip').count(), 1);
  });

  await test('tapping a dish still changes where it comes from', async () => {
    await tab('svc-hightea').click();
    await card('svc-hightea').locator('[data-action="dish-assign"]', { hasText: 'Fafda' }).click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: 'Chaat' }).first().click(); await p.waitForTimeout(400);
    const ev = (await dump()).events.find(e => e.id === 'E');
    assert.equal(ev.dishes.find(d => d.name === 'Fafda').head, CHAAT);
    assert.equal(await card('svc-hightea').isVisible(), true, 'the same meal stays on screen');
    assert.equal(await card('svc-hightea').locator(`[data-counter="svc-hightea|${CHAAT}"] [data-action="order-new"]`).count(), 1);
    assert.equal(await tab('svc-hightea').locator('.tab-dot').count(), 1, 'a counter not ordered: dot');
  });

  await test('meal sheet: guests and price per plate edit the meal plan; the bill stays as it was', async () => {
    await tab('svc-lunch').click();
    await card('svc-lunch').locator('[data-action="svc-edit"]').click(); await p.waitForSelector('#svc-modal.active');
    assert.equal(await p.locator('#svc-guests').inputValue(), '300'); assert.equal(await p.locator('#svc-rate').inputValue(), '600');
    assert.match(await p.locator('label[for="svc-tpl"]').innerText(), /Package from the menu library/);
    await p.locator('#svc-guests').fill('320'); await p.locator('#svc-rate').fill('650');
    await p.locator('#btn-save-svc').click(); await p.waitForTimeout(600);
    const ev = (await dump()).events.find(e => e.id === 'E');
    assert.deepEqual([ev.mealPlan.lunch.guests, ev.mealPlan.lunch.rate], [320, 650]);
    assert.equal(ev.billing, 500000, 'the bill is never changed from the meal sheet');
    assert.deepEqual(ev.mealPlan.dinner, { guests: 400, rate: 750 }, 'other meals untouched');
    assert.equal(ev.dishes.filter(d => d.meal === 'lunch').length, 3, 'dishes untouched');
    assert.match(await card('svc-lunch').innerText(), /12:30 · 320 guests/);
  });

  await test('meal sheet: guests must be a whole number; clearing them is refused', async () => {
    await card('svc-lunch').locator('[data-action="svc-edit"]').click(); await p.waitForSelector('#svc-modal.active');
    await p.locator('#svc-guests').fill(''); await p.locator('#btn-save-svc').click(); await p.waitForTimeout(300);
    assert.equal(await p.locator('#svc-modal.active').count(), 1, 'not saved');
    await p.locator('#svc-guests').fill('12.5'); await p.locator('#btn-save-svc').click(); await p.waitForTimeout(300);
    assert.equal(await p.locator('#svc-modal.active').count(), 1, 'not saved');
    assert.equal((await dump()).events.find(e => e.id === 'E').mealPlan.lunch.guests, 320);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button', { hasText: /Discard|Leave|Close/ }).first().click(); await p.waitForTimeout(300); }
  });

  await test('high tea: the package picker names the packages for the meal', async () => {
    await p.locator('.modal-ov.active [data-action="close-modal"]').first().click().catch(() => {}); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
    await tab('svc-hightea').click();
    await card('svc-hightea').locator('[data-action="svc-edit"]').click(); await p.waitForSelector('#svc-modal.active');
    const first = await p.locator('#svc-tpl option').first().innerText();
    assert.match(first, /^Choose a package · 8 for High tea/);
    assert.equal(await p.locator('#svc-tpl optgroup[label="For High tea"] option').count(), 8);
    await p.locator('.modal-ov.active [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
  });

  await test('guests already counted: guests and price are fixed in the meal sheet', async () => {
    await openEvent('Sample Counted Lunch');
    await p.locator('.svc-card [data-action="svc-edit"]').click(); await p.waitForSelector('#svc-modal.active');
    assert.equal(await p.locator('#svc-guests').isDisabled(), true); assert.equal(await p.locator('#svc-rate').isDisabled(), true);
    assert.match(await p.locator('#svc-gr-note').innerText(), /being counted/);
    await p.locator('.modal-ov.active [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
  });

  await test('360px: nothing in the section is wider than the screen', async () => {
    await openEvent('Sample Four Meal Wedding'); await tab('svc-dinner').click();
    const wide = await p.evaluate(() => [...document.querySelectorAll('#menu-orders *')].filter(el => el.offsetParent && el.getBoundingClientRect().right > innerWidth + 1 && !el.closest('#meal-tabs')).map(el => el.className || el.tagName).slice(0, 5));
    assert.deepEqual(wide, []);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'menu-orders-tabs FAIL' : 'menu & orders tabs PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('menu-orders-tabs FAIL'); process.exit(1); });
