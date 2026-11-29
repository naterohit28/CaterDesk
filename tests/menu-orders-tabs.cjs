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
    orders: [{ id: 'o1', head: CHAAT, svc: 'svc-dinner', venId: 'cs', plates: 300, status: 'sent', date: day(6), time: '19:30', at: new Date().toISOString(), messages: [], basis: { guests: 400, from: 'meal' } },
      { id: 'o2', head: CHAAT, svc: 'svc-lunch', venId: 'cs', plates: 250, status: 'confirmed', date: day(6), time: '12:00', at: new Date().toISOString(), messages: [], basis: { guests: 300, from: 'meal' } }],
    labour: { rows: [{ id: 'j1', job: true, role: 'Cook – स्वयंपाकी', meal: 'dinner', people: 2, dishes: ['Paneer Lababdar', 'Veg Kolhapuri'] }] },
    purchases: [{ id: 'p1', item: 'Spring Rolls', src: 'buy', svc: 'svc-dinner', venId: 'ff', qty: 400, unit: 'pcs', date: day(6), time: '18:00', status: 'confirmed', at: new Date().toISOString(), messages: [] }] },
  { id: 'C', name: 'Sample Counted Lunch', date: day(-1), venue: 'Sample Hall', type: 'Birthday – वाढदिवस', billing: 60000, guests: 100, photoIds: [],
    meals: ['lunch'], mealPlan: { lunch: { guests: 100, rate: 600 } }, dishes: [D('Dal Tadka', 'lunch', 'dal')],
    guestCounts: { lunch: { contracted: 100, rate: 600, counts: [{ n: 104, at: new Date().toISOString() }], requests: [] } } },
  { id: 'X', name: 'Sample Two Dinners', date: day(8), venue: 'Sample Club', type: 'Wedding – लग्न', billing: 180000, guests: 200, photoIds: [],
    meals: ['dinner'], mealPlan: { dinner: { guests: 200, rate: 700 } },
    services: [{ id: 'svc-dinner', meal: 'dinner', time: '20:00' }, { id: 'svc-d2', meal: 'dinner', date: day(9), time: '20:30', guests: 80, rate: 500 }],
    dishes: [D('Dal Makhani', 'dinner', 'dal'), D('Pani Puri', 'dinner', 'snacks', { head: CHAAT }), D('Veg Pulao', 'dinner', 'rice', { svc: 'svc-d2' }), D('Sev Puri', 'dinner', 'snacks', { head: CHAAT, svc: 'svc-d2' })],
    orders: [{ id: 'x1', head: CHAAT, svc: 'svc-dinner', venId: 'cs', plates: 200, status: 'confirmed', date: day(8), time: '19:30', at: new Date().toISOString(), messages: [], basis: { guests: 200, from: 'meal' } },
      { id: 'x2', head: CHAAT, svc: 'svc-d2', venId: 'cs', plates: 80, status: 'sent', date: day(9), time: '20:00', at: new Date().toISOString(), messages: [], basis: { guests: 80, from: 'meal' } }] }] });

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
    // Phone test (29 Nov): a kitchen-only meal has the same parts as the others: a progress line and the kitchen heading
    assert.match(await card('svc-breakfast').innerText(), /^Breakfast\nEdit\n08:00 · 100 guests · 2 dishes\nNothing to order: all from our kitchen\nOur kitchen · 2 dishes\n/);
  });

  await test('a dot marks only the meals with something still to do (dinner: Dosa not ordered)', async () => {
    assert.equal(await tab('svc-dinner').locator('xpath=self::*[@data-todo]').count(), 1);
    assert.equal(await tab('svc-lunch').locator('xpath=self::*[@data-todo]').count(), 0, 'lunch chaat is ordered');
    assert.equal(await tab('svc-breakfast').locator('xpath=self::*[@data-todo]').count(), 0);
    assert.equal(await tab('svc-dinner').getAttribute('aria-label'), 'Dinner, needs action');
  });

  await test('dinner: each dish once, under who makes it; counters with their orders; the bought item with its purchase', async () => {
    await tab('svc-dinner').click();
    assert.equal(await card('svc-dinner').isVisible(), true); assert.equal(await card('svc-breakfast').isVisible(), false);
    const t = await card('svc-dinner').innerText();
    assert.match(t, /^Dinner/); assert.match(t, /20:00 · 400 guests · 13 dishes/); assert.doesNotMatch(t, /₹|\/ plate/, 'no price per plate here');
    assert.match(t, /1 to order · 1 sent · 1 confirmed/, 'what is only sent is not shown as confirmed (6.1.0 review)');
    for (const n of ['Sev Puri', 'Mini Dosa', 'Spring Rolls']) assert.equal(t.split(n).length - 1, 1, n + ' listed once');
    assert.match(await card('svc-dinner').locator(`[data-counter="svc-dinner|${CHAAT}"]`).innerText(), /Chaat · Sample Chaat Stall[\s\S]*Sent · 300[\s\S]*Sev Puri/);
    assert.equal(await card('svc-dinner').locator(`[data-counter="svc-dinner|${DOSA}"] [data-action="order-new"]`).count(), 1);
    assert.match(await card('svc-dinner').locator('[data-buy="svc-dinner|spring rolls"]').innerText(), /Spring Rolls[\s\S]*Confirmed[\s\S]*Sample Frozen Foods · 400 pieces/);
  });

  await test('our kitchen: more than 8 dishes fold to one line with course counts and dishes no cook has; opened, a line per course; stays open', async () => {
    const k = card('svc-dinner').locator('[data-kitchen]');
    assert.equal(await k.innerText(), 'Our kitchen · 10 dishes\nMain course 3 · Bread 2 · Rice 2 · Dal 1 · Dessert 2\n8 not given to a cook yet');
    await k.locator('summary').click();
    const t = await k.innerText();
    assert.match(t, /Main course: Paneer Lababdar, Veg Kolhapuri, Mix Veg Handi/); assert.match(t, /Dessert: Gulab Jamun, Rasmalai/);
    assert.match(t, /8 not given to a cook yet/, 'still shown when open');
    await openEvent('Sample Four Meal Wedding'); await tab('svc-dinner').click();
    assert.equal(await card('svc-dinner').locator('details.mo-fold').evaluate(d => d.open), true, 'kept open after leaving and coming back');
    assert.equal(await card('svc-breakfast').locator('[data-no-cook]').count(), 0, 'no cooks given dishes for breakfast: nothing said');
    await tab('svc-lunch').click();
    assert.equal(await card('svc-lunch').locator('[data-kitchen]').innerText(), 'Our kitchen · 2 dishes\nRice 1 · Dal 1', '6.2.0 phone test: every meal folded the same way, with its course counts');
    assert.match(await card('svc-lunch').locator('[data-progress]').innerText(), /1 confirmed/);
    // Tabs: one even row, the same width each; the dot does not change a tab's width
    const widths = await p.locator('#meal-tabs [data-action="meal-tab"]').evaluateAll(b => b.map(x => Math.round(x.getBoundingClientRect().width)));
    assert.equal(new Set(widths).size, 1, widths.join(','));
    const tops = await p.locator('#meal-tabs [data-action="meal-tab"]').evaluateAll(b => b.map(x => Math.round(x.getBoundingClientRect().top)));
    assert.equal(new Set(tops).size, 1, 'one row');
  });

  await test('every-meal dishes are listed once below the meals; the tip is shown once', async () => {
    assert.match(await p.locator('#meal-menus .svc-shared').innerText(), /^Every meal: Mineral Water$/);
    assert.equal(await p.locator('.mo-tip').count(), 1);
  });

  await test('tapping a dish still changes where it comes from', async () => {
    await tab('svc-hightea').click(); await card('svc-hightea').locator('details.mo-fold summary').click();   // the kitchen list opens first
    await card('svc-hightea').locator('[data-action="dish-assign"]', { hasText: 'Fafda' }).click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button', { hasText: 'Chaat' }).first().click(); await p.waitForTimeout(400);
    const ev = (await dump()).events.find(e => e.id === 'E');
    assert.equal(ev.dishes.find(d => d.name === 'Fafda').head, CHAAT);
    assert.equal(await card('svc-hightea').isVisible(), true, 'the same meal stays on screen');
    assert.equal(await card('svc-hightea').locator(`[data-counter="svc-hightea|${CHAAT}"] [data-action="order-new"]`).count(), 1);
    assert.equal(await tab('svc-hightea').locator('xpath=self::*[@data-todo]').count(), 1, 'a counter not ordered: dot');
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
    // The lunch Chaat order was made for 300 guests: kept as it was, flagged to check its plates
    assert.match(await card('svc-lunch').locator(`[data-counter="svc-lunch|${CHAAT}"] [data-guests-moved]`).innerText(), /^Ordered for 300 guests, now 320: check the plates$/);
    assert.match(await card('svc-lunch').locator('[data-progress]').innerText(), /1 confirmed · 1 to check \(guests changed\)/);
    assert.equal(await tab('svc-lunch').locator('xpath=self::*[@data-todo]').count(), 1);
    const o2 = ev.orders.find(o => o.id === 'o2'); assert.deepEqual([o2.plates, o2.status, o2.basis.guests], [250, 'confirmed', 300], 'the order is not changed');
  });

  await test('meal sheet: prices like 10.12 and 1.13 are kept to the paisa; too large or not a number is refused (shared money check)', async () => {
    const save = async v => { await card('svc-lunch').locator('[data-action="svc-edit"]').click(); await p.waitForSelector('#svc-modal.active');
      await p.locator('#svc-rate').fill(v); await p.locator('#btn-save-svc').click(); await p.waitForTimeout(500); };
    for (const [v, want] of [['10.12', 10.12], ['1.13', 1.13], ['2490.29', 2490.29]]) {
      await save(v); assert.equal(await p.locator('#svc-modal.active').count(), 0, v + ' saved');
      assert.equal((await dump()).events.find(e => e.id === 'E').mealPlan.lunch.rate, want, v);
    }
    for (const v of ['100001', '1e15', '12.345']) {
      await save(v); assert.equal(await p.locator('#svc-modal.active').count(), 1, v + ' refused');
      await p.locator('#svc-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
      if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(300); }
      assert.equal((await dump()).events.find(e => e.id === 'E').mealPlan.lunch.rate, 2490.29, v + ' not saved');
    }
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

  await test('a second dinner keeps its own guests and price; the first dinner, the bill and the other order stay as they were', async () => {
    await openEvent('Sample Two Dinners');
    assert.equal(await p.locator('#meal-tabs [data-action="meal-tab"]').count(), 2);
    await tab('svc-d2').click();
    await card('svc-d2').locator('[data-action="svc-edit"]').click(); await p.waitForSelector('#svc-modal.active');
    assert.deepEqual([await p.inputValue('#svc-guests'), await p.inputValue('#svc-rate')], ['80', '500']);
    await p.locator('#svc-guests').fill('90'); await p.locator('#svc-rate').fill('525.50');
    await p.locator('#btn-save-svc').click(); await p.waitForTimeout(600);
    const x = (await dump()).events.find(e => e.id === 'X'), d2 = x.services.find(s => s.id === 'svc-d2');
    assert.deepEqual([d2.guests, d2.rate], [90, 525.5]);
    assert.deepEqual(x.mealPlan.dinner, { guests: 200, rate: 700 }, 'the first dinner is unchanged');
    assert.equal(x.billing, 180000, 'the bill is unchanged');
    assert.deepEqual(x.orders.map(o => [o.id, o.plates, o.status]), [['x1', 200, 'confirmed'], ['x2', 80, 'sent']], 'orders kept as they were');
    assert.equal(await card('svc-d2').locator('[data-guests-moved]').innerText(), 'Ordered for 80 guests, now 90: check the plates');
    await tab('svc-dinner').click();
    assert.equal(await card('svc-dinner').locator('[data-guests-moved]').count(), 0, 'the order for the first dinner is not flagged');
  });

  await test('360px: nothing in the section is wider than the screen', async () => {
    await openEvent('Sample Four Meal Wedding'); await tab('svc-dinner').click();
    const wide = await p.evaluate(() => [...document.querySelectorAll('#menu-orders *')].filter(el => el.offsetParent && el.getBoundingClientRect().right > innerWidth + 1).map(el => el.className || el.tagName).slice(0, 5));
    assert.deepEqual(wide, [], 'every meal tab is in view: tabs wrap, none hidden off the edge');
    assert.deepEqual(wide, []);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'menu-orders-tabs FAIL' : 'menu & orders tabs PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('menu-orders-tabs FAIL'); process.exit(1); });
