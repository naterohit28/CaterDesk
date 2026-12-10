// 6.6.0 (owner, 6 Dec 2026): Hindi (Devanagari) as a fifth interface language, with English, Marathi, both and Hinglish
// all kept; Hindi as a labour order message language; and "Send menu" to a cook from the labour sheet: the main cook
// gets the whole menu, a specialist cook only their dishes, in English, Marathi or Hindi. Sending a menu saves nothing.
// Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const R = 'Rojiya Labour – रोजीया मजूर', B = 'Boys – बॉईज', SC = 'Specialist Cook – स्पेशल आचारी', CK = 'Cook – स्वयंपाकी';
const LUNCH = ['Paneer Butter Masala', 'Dal Tadka', 'Jeera Rice', 'Sample Thali'], DINNER = ['Veg Biryani', 'Hakka Noodles', 'Rasmalai'];
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'rj', name: 'Sample Rojiya Mukadam', cat: 'Labour', specialty: R, phone: '9000000001' }, { id: 'by', name: 'Sample Boys Team', cat: 'Labour', specialty: B },
    { id: 'mc', name: 'Sample Main Cook', cat: 'Labour', specialty: CK, phone: '9000000004' }, { id: 'sp', name: 'Sample Biryani Specialist', cat: 'Labour', specialty: SC, phone: '9000000005' }],
  events: [{ id: 'W', name: 'Sample Client Wedding', date: day(5), venue: 'Sample Hall', type: 'Wedding – लग्न', billing: 300000, guests: 400, photoIds: [], meals: ['lunch', 'dinner'],
    mealPlan: { lunch: { guests: 300, rate: 450 }, dinner: { guests: 400, rate: 600 } },
    dishes: [...LUNCH.map(name => ({ name, head: '', meal: 'lunch' })), ...DINNER.map(name => ({ name, head: '', meal: 'dinner' })), { name: 'Pani Puri', head: 'Chaat – चाट', meal: 'dinner' }],
    labour: { rows: [{ id: 'r1', role: R, venId: 'rj', rate: 700, asked: 6, counts: { m: 6 } }, { id: 'r2', role: B, venId: 'by', rate: 500, counts: { e: 20 } },
      { id: 'r4', role: SC, venId: 'sp', job: true, people: 2, meal: 'dinner', dishes: ['Veg Biryani'], time: '17:00', rate: 5000 }] } }] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } })).newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const setLang = async l => { await p.locator('#drawer-toggle').click(); await p.locator(`[data-lang-set="${l}"]`).click(); await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(300); };
  const openEvent = async () => { await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]', { hasText: 'Sample Client Wedding' }).first().click(); await p.waitForSelector('#tab-evdetail.active'); };
  // 6.6.2: the words open in the check sheet first; its Send opens WhatsApp
  const opened = () => p.evaluate(() => new Promise(res => { setTimeout(() => res(''), 4000); window.open = u => { res(decodeURIComponent(u)); return {}; }; document.getElementById('btn-cm-wa').click();
    const go = () => { const b = document.querySelector('#ask-modal.active #ask-actions .btn-wa'); if (document.getElementById('wa-words') && b) b.click(); else setTimeout(go, 50); }; setTimeout(go, 50); }));
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());
  await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' });
  const before = JSON.stringify((await dump()).events);

  await test('Hindi interface: everyday words in Devanagari Hindi; typed names and stored values untouched', async () => {
    await setLang('hd');
    assert.equal(await p.evaluate(() => document.documentElement.dataset.lang), 'hd');
    const qa = await p.locator('.qa-grid').innerText();
    assert.match(qa, /नया इवेंट/); assert.match(qa, /खर्चा जोड़ें/);
    assert.doesNotMatch(qa, /नवीन कार्यक्रम/, 'no Marathi shown');
    assert.match(await p.locator('nav').innerText(), /होम[^]*इवेंट/);
    await openEvent();
    assert.match(await p.locator('#tab-evdetail').innerText(), /Sample Client Wedding/, 'typed name unchanged');
  });

  await test('the Hindi choice is kept after a reload; English, Marathi, both and Hinglish all still work', async () => {
    await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' });
    assert.equal(await p.evaluate(() => document.documentElement.dataset.lang), 'hd');
    for (const [l, re] of [['hi', /Naya event/], ['mr', /नवीन कार्यक्रम/], ['en', /New event/], ['both', /New event[^]*नवीन कार्यक्रम/]]) { await setLang(l); assert.match(await p.locator('.qa-grid').innerText(), re, l); }
    assert.equal(await p.locator('[data-lang-set]').count(), 5, 'five language choices');
  });

  await test('specialist cook: Send menu on the labour card gives only their dishes, with their people and time, to their phone', async () => {
    await openEvent();
    await p.locator('[data-action="cook-menu"][data-id="r4"]').click(); await p.waitForSelector('#cm-modal.active');
    assert.equal(await p.locator('[data-cm-what="mine"]').getAttribute('aria-pressed'), 'true');
    await p.selectOption('#cm-lang', 'en');
    const t = await p.locator('#cm-preview').innerText();
    assert.match(t, /^Namaste! Your dishes to cook:/); assert.match(t, /Dinner · 400 guests:\n• Veg Biryani/);
    assert.match(t, /Your team: 2 people, report 5:00 PM/i);
    for (const n of [...LUNCH, 'Hakka Noodles', 'Sample Client Wedding', '5,000', '₹']) assert.ok(!t.includes(n), `not sent: ${n}`);
    const url = await opened(); assert.match(url, /^https:\/\/wa\.me\/919000000005\?text=Namaste! Your dishes/);
  });

  await test('whole menu: every meal, with the other cook and outside items marked; Hindi and Marathi words', async () => {
    await p.locator('[data-cm-what="whole"]').click();
    let t = await p.locator('#cm-preview').innerText();
    assert.match(t, /Lunch · 300 guests:\n• Paneer Butter Masala\n• Dal Tadka\n• Jeera Rice/);
    assert.match(t, /• Veg Biryani\n/, 'their own dish unmarked'); assert.match(t, /• Pani Puri \(comes ready, not to cook\)/);
    await p.selectOption('#cm-lang', 'hi'); t = await p.locator('#cm-preview').innerText();
    assert.match(t, /^नमस्ते! खाना बनाने के लिए मेनू:/); assert.match(t, /दोपहर का खाना · 300 मेहमान:/); assert.match(t, /कृपया पक्का करें/);
    // dish names in Devanagari, spelled as said; a name with a word not in the list is sent as typed
    assert.match(t, /दोपहर का खाना · 300 मेहमान:\n• पनीर बटर मसाला\n• दाल तड़का\n• जीरा राइस\n• Sample Thali/);
    assert.match(t, /• वेज बिरयानी\n• हक्का नूडल्स/); assert.match(t, /• पानी पूरी \(तैयार आएगा, बनाना नहीं\)/);
    await p.selectOption('#cm-lang', 'mr'); t = await p.locator('#cm-preview').innerText();
    assert.match(t, /^नमस्कार! स्वयंपाकासाठी मेनू:/); assert.match(t, /रात्रीचे जेवण · 400 पाहुणे:/); assert.match(t, /• डाळ तडका\n• जीरा राईस/);
    await p.locator('#cm-modal [data-action="close-modal"]').click(); await p.waitForTimeout(300);
  });

  await test('+ Cook adds a main cook line; its menu is the whole menu by default, with the specialist dish marked', async () => {
    await p.locator('[data-action="lab-new"]').click(); await p.locator('[data-action="lab-cook"]').click();   // 6.7: + Add, then Cook
    await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(500);
    const open = p.locator('#lab-rows .lab-line.open');
    assert.equal(await open.locator('[data-k="role"]').inputValue(), CK);
    assert.equal(await open.locator('[data-k="venId"]').inputValue(), 'mc', 'the main cook contractor picked');
    assert.equal(await open.locator('[data-no-dishes]').count(), 0, 'not flagged'); assert.equal(await open.locator('[data-whole-menu]').count(), 1);
    await open.locator('[data-lab-menu]').click(); await p.waitForSelector('#cm-modal.active');
    assert.equal(await p.locator('[data-cm-what="whole"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await p.locator('[data-cm-what="mine"]').isDisabled(), true, 'no own dishes to send');
    await p.selectOption('#cm-lang', 'en');
    const t = await p.locator('#cm-preview').innerText();
    assert.match(t, /^Namaste! Menu for cooking:/); assert.match(t, /• Veg Biryani \(by Specialist Cook\)/); assert.match(t, /• Hakka Noodles\n/);
    assert.match(await opened(), /^https:\/\/wa\.me\/919000000004\?/);
    await p.locator('#cm-modal [data-action="close-modal"]').click(); await p.waitForTimeout(300);
  });

  await test('sending a menu changed nothing but the kept copy of what was given (6.6.2)', async () => {
    await p.waitForTimeout(500);
    const now = (await dump()).events.map(({ sentLog, _rev, ...e }) => e), was = JSON.parse(before).map(({ sentLog, _rev, ...e }) => e);
    assert.deepEqual(now, was);
    assert.ok((await dump()).events.some(e => (e.sentLog || []).every(x => x.kind === 'menu' && x.how === 'wa')));
    await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
    if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    await p.waitForTimeout(300);
  });

  await test('labour order in Hindi: Hindi words and worker names; saved with language hi', async () => {
    if (await p.locator('#ask-modal.active').count()) await p.locator('#ask-actions button').last().click();
    await p.locator('[data-action="lab-send"][data-id="rj"]').first().click(); await p.waitForSelector('#lo-modal.active');
    await p.selectOption('#lo-s-r1', 'm'); await p.selectOption('#lo-lang', 'hi'); await p.waitForTimeout(200);
    const t = await p.locator('#lo-text').inputValue();
    assert.match(t, /^नमस्ते! स्टाफ बुकिंग:/); assert.match(t, /• रोजिया टीम – 6 \(सुबह\)/); assert.match(t, /कृपया उपलब्धता और संख्या बताएँ/);
    await p.evaluate(() => { navigator.clipboard.writeText = async () => {}; });
    await p.locator('#lo-modal [data-action="lo-copy"]').click(); await p.waitForTimeout(800);
    const o = (await dump()).events.find(e => e.id === 'W').labourOrders?.find(x => x.venId === 'rj');
    assert.equal(o?.lang, 'hi'); assert.equal(o.messages.at(-1).lang, 'hi'); assert.match(o.messages.at(-1).text, /रोजिया टीम/);
  });

  await test('a cook labour order in Hindi names their dishes in Devanagari; the saved dish names stay as typed', async () => {
    await p.locator('#lo-modal [data-action="close-modal"]').click(); await p.waitForTimeout(400);
    await p.locator('[data-action="lab-send"][data-id="sp"]').first().click(); await p.waitForSelector('#lo-modal.active');
    await p.selectOption('#lo-lang', 'hi'); await p.waitForTimeout(200);
    const t = await p.locator('#lo-text').inputValue();
    assert.match(t, /• स्पेशल रसोइया – 2 लोग · रात का खाना · वेज बिरयानी · 5:00 PM/i);
    await p.selectOption('#lo-lang', 'en'); await p.waitForTimeout(200);
    assert.match(await p.locator('#lo-text').inputValue(), /• Specialist Cook – 2 people · Dinner · Veg Biryani/);
    assert.deepEqual((await dump()).events.find(e => e.id === 'W').labour.rows.find(r => r.id === 'r4').dishes, ['Veg Biryani']);
    await p.locator('#lo-modal [data-action="close-modal"]').click(); await p.waitForTimeout(300);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'hindi-cook-menu FAIL' : 'Hindi and cook menu PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('hindi-cook-menu FAIL'); process.exit(1); });
