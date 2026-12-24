// 6.10: unfinished entries are offered back after the app closes, and words fill the Workers form. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium } = require('playwright');
const openLabourSheet = require('./open-labour-sheet.cjs');
const assert = require('node:assert/strict');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const E = day(5), B = day(4), GH = 'Ghati – घाटी';
const seed = () => ({ version: 'ffv2', photos: [], menus: [], events: [
  { id: 'K', name: 'Kulkarni Wedding', date: E, type: 'Wedding – लग्न', venue: 'Sample Hall', billing: 100000, guests: 100, photoIds: [], meals: ['lunch', 'dinner'] },
  { id: 'P', name: 'Pandey Pooja', date: day(20), type: 'Pooja / religious – पूजा', venue: 'Other Hall', billing: 0, guests: 50, photoIds: [] }],
  vendors: [{ id: 'g', name: 'Mahadev Group', cat: 'Labour', specialty: GH, phone: '' }, { id: 's', name: 'Sample Stores', cat: 'Raw Material', phone: '' }],
  expenses: [{ id: 'x1', evId: 'K', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 5000, date: day(-1), pay: 'credit', mode: '', venId: 's', dueDate: '', notes: '', billIds: [] }], cPays: [], vPays: [] });
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true }), errors = []; let failed = 0;
  const boot = async (data = seed()) => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kolkata' }), p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message));
    await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
    await p.evaluate(async d => { localStorage.setItem('ffv2_lang', 'en'); await (await import('/db.js')).importAllData(d, 'replace'); }, data); await reopen(p); return p; };
  const reopen = async p => { await p.waitForTimeout(80); await p.reload(); await p.waitForSelector('#kpi .card'); await p.waitForTimeout(350); };
  const test = async (name, fn, data) => { let p; try { p = await boot(data); await fn(p); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } await p?.context().close(); };
  const rows = (p, store) => p.evaluate(async s => (await import('/db.js')).getAll(s), store);
  const toast = p => p.locator('#toast').innerText();
  const openEv = async (p, name = 'Kulkarni') => { await p.locator('#n-events').click(); await p.locator('#ev-list [data-action="evdetail"]', { hasText: name }).first().click(); await p.waitForSelector('#tab-evdetail.active'); };
  const workers = async p => { await openEv(p); await p.locator('[data-action="lab-new"]').first().click(); await p.locator('[data-action="sl-add"]').click(); await p.waitForSelector('#sl-modal.active'); };
  const cont = async (p, re, modal) => { assert.match(await toast(p), re); await p.locator('#toast-action').click(); await p.waitForSelector(`#${modal}.active`); await p.waitForTimeout(120); };
  const shut = async p => { await p.locator('.modal-ov.active [data-action="close-modal"]').first().click(); const d = p.locator('#ask-modal.active button', { hasText: 'Discard' }); if (await d.count()) await d.first().click(); await p.waitForFunction(() => !document.querySelector('.modal-ov.active')); };
  const none = async p => { await reopen(p); assert.doesNotMatch(await toast(p), /not finished/); };
  const cell = (d, s, g = 0) => `#sl-modal [data-k="${d}|${s}"] >> nth=${g}`;
  const say = async (p, text) => { await p.locator('#n-home').click(); await p.locator('[data-action="quick"][data-id="say"]').click();
    await p.waitForSelector('#say-modal.active'); await p.fill('#say-text', text); await p.locator('#btn-say').click(); await p.waitForTimeout(350); };

  const T = [];
  const add = (...a) => T.push(() => test(...a));

  add('Workers form: closed half filled, offered back filled in, saved once, then not offered again', async p => {
    await workers(p); await p.selectOption('#sl-ven', 'g'); await p.fill(cell(E, 'm'), '10'); await p.fill('#sl-bill', '30000');
    await reopen(p); assert.equal((await rows(p, 'expenses')).length, 1, 'nothing saved by itself');
    await cont(p, /Workers \(Kulkarni Wedding\): not finished/, 'sl-modal');
    assert.deepEqual([await p.inputValue('#sl-ven'), await p.inputValue(cell(E, 'm')), await p.inputValue('#sl-bill')], ['g', '10', '30000']);
    await p.locator('#sl-save').click(); await p.waitForFunction(() => !document.querySelector('#sl-modal.active'));
    assert.equal((await rows(p, 'expenses')).filter(x => x.cat === 'Labour' && x.amt === 30000).length, 1); await none(p);
  });
  add('Workers entry opened again for its bill is kept too; closing on purpose removes the copy', async p => {
    await workers(p); await p.selectOption('#sl-ven', 'g'); await p.fill(cell(E, 'm'), '10'); await p.locator('#sl-save').click(); await p.waitForFunction(() => !document.querySelector('#sl-modal.active'));
    const id = (await rows(p, 'events')).find(e => e.id === 'K').labourBills[0].id;
    await p.evaluate(i => document.querySelector(`[data-action^="sl-"][data-id="${i}"]`).click(), id); await p.waitForSelector('#sl-modal.active'); await p.fill('#sl-bill', '9000');
    await reopen(p); await cont(p, /Workers/, 'sl-modal'); assert.equal(await p.inputValue('#sl-bill'), '9000'); await shut(p);
    assert.equal((await rows(p, 'events')).find(e => e.id === 'K').labourBills.length, 1); await none(p);
  });
  add('Client payment comes back; saved once', async p => {
    await openEv(p); await p.evaluate(() => [...document.querySelectorAll('#tab-evdetail [data-action]')].find(b => /cpay/.test(b.dataset.action)).click()).catch(() => {});
    if (!await p.locator('#cpay-modal.active').count()) throw new Error('payment form: ' + await p.evaluate(() => [...new Set([...document.querySelectorAll('#tab-evdetail [data-action]')].map(b => b.dataset.action))].join()));
    await p.fill('#cpay-amt', '7000'); await p.selectOption('#cpay-mode', 'UPI'); await reopen(p);
    await cont(p, /Payment received \(Kulkarni Wedding\)/, 'cpay-modal'); assert.deepEqual([await p.inputValue('#cpay-amt'), await p.inputValue('#cpay-mode')], ['7000', 'UPI']);
    await p.locator('#btn-save-cpay').click(); await p.waitForFunction(() => !document.querySelector('#cpay-modal.active')); assert.deepEqual((await rows(p, 'cPays')).map(x => [x.evId, x.amt]), [['K', 7000]]); await none(p);
  });
  add('Vendor payment comes back for the same bill', async p => {
    await p.locator('#n-vendors').click(); await p.locator('[data-action="vendetail"]', { hasText: 'Sample Stores' }).first().click(); await p.waitForSelector('#tab-vendetail.active'); await p.locator('#fab').click(); await p.waitForSelector('#vpay-modal.active');
    await p.fill('#vpay-amt', '3000'); await p.fill('#vpay-notes', 'part'); const bill = await p.inputValue('#vpay-bill'); assert.equal(bill, 'x1'); await reopen(p);
    await cont(p, /Payment \(Sample Stores\)/, 'vpay-modal'); assert.deepEqual([await p.inputValue('#vpay-amt'), await p.inputValue('#vpay-notes'), await p.inputValue('#vpay-bill'), await p.inputValue('#vpay-ev')], ['3000', 'part', 'x1', 'K']);
    await p.locator('#btn-save-vpay').click(); await p.waitForFunction(() => !document.querySelector('#vpay-modal.active')); assert.deepEqual((await rows(p, 'vPays')).map(x => [x.venId, x.amt, x.billKey]), [['s', 3000, 'x1']]);
  });
  add('New event: meals, guests and a typed bill come back', async p => {
    await p.locator('#n-events').click(); await p.locator('#fab').click(); await p.waitForSelector('#ev-modal.active');
    await p.fill('#ev-name', 'Joshi Reception'); await p.fill('#ev-date', E); await p.locator('#ev-meals [data-meal="dinner"]').click(); await p.fill('#ev-mp-dinner-g', '250'); await p.fill('#ev-billing', '90000'); await p.fill('#ev-venue', 'New Lawn'); await reopen(p);
    await cont(p, /New event \(Joshi Reception\)/, 'ev-modal');
    assert.deepEqual(await p.evaluate(() => ['ev-name', 'ev-date', 'ev-mp-dinner-g', 'ev-billing', 'ev-venue'].map(i => document.getElementById(i).value)), ['Joshi Reception', E, '250', '90000', 'New Lawn']);
    assert.equal(await p.locator('#ev-meals [data-meal="dinner"]').getAttribute('aria-pressed'), 'true');
  });
  add('New vendor comes back with its speciality', async p => {
    await p.locator('#n-vendors').click(); await p.locator('#fab').click(); await p.waitForSelector('#ven-modal.active'); await p.fill('#ven-name', 'Nila Traders'); await p.selectOption('#ven-cat', 'Labour'); await p.selectOption('#ven-specialty', GH); await reopen(p);
    await cont(p, /New vendor \(Nila Traders\)/, 'ven-modal'); assert.deepEqual([await p.inputValue('#ven-name'), await p.inputValue('#ven-cat'), await p.inputValue('#ven-specialty')], ['Nila Traders', 'Labour', GH]);
  });
  add('The detailed labour sheet comes back', async p => {
    await openEv(p); await openLabourSheet(p); await p.waitForSelector('#lab-modal.active'); await p.fill('#lab-bill', '4400'); await reopen(p);
    await cont(p, /Labour sheet \(Kulkarni Wedding\)/, 'lab-modal'); assert.equal(await p.inputValue('#lab-bill'), '4400');
  });
  add('The offer is in the language in use, with the event named', async p => {
    await workers(p); await p.fill(cell(E, 'm'), '4'); await p.waitForTimeout(60);
    // The event's name sits right under the line, no empty line between, in Marathi too
    await p.evaluate(() => localStorage.setItem('ffv2_lang', 'mr')); await reopen(p); await workers(p); await p.waitForSelector('.draft-offer'); assert.ok(await p.evaluate(() => { const s = document.querySelector('.draft-offer > span'); return s.getBoundingClientRect().height < 2.6 * parseFloat(getComputedStyle(s).lineHeight); })); await p.locator('#sl-modal [data-action="close-modal"]').first().click(); await p.waitForFunction(() => !document.querySelector('#sl-modal.active'));
    for (const [lang, want] of [['mr', 'मजूर (Kulkarni Wedding): अपूर्ण'], ['both', 'Workers (Kulkarni Wedding): not finished – मजूर: अपूर्ण'], ['hd', 'Workers (Kulkarni Wedding): not finished']]) {
      await p.evaluate(l => localStorage.setItem('ffv2_lang', l), lang); await reopen(p); assert.equal(await p.locator('#toast-msg').innerText(), want); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
  });
  add('A form opened and not touched is not offered; a missed copy is offered when the same form is opened again', async p => {
    await workers(p); await none(p);
    await workers(p); await p.fill(cell(E, 'e'), '8'); await reopen(p); await workers(p); await p.waitForTimeout(200);
    assert.doesNotMatch(await p.evaluate(() => document.querySelector('#toast').className), /show/, 'the notice on Home never covers an open form');
    assert.match(await p.locator('#sl-modal .draft-offer').innerText(), /Not finished earlier\s+Kulkarni Wedding/); await p.locator('#sl-modal .draft-offer button').click(); await p.waitForFunction(() => !document.querySelector('.draft-offer')); await p.waitForSelector('#sl-modal.active'); assert.equal(await p.inputValue(cell(E, 'e')), '8'); await shut(p); await none(p);
  });
  add('A copy overtaken by a saved record, for a removed event, or older than a day is never offered', async p => {
    const put = async change => { await workers(p); await p.fill(cell(E, 'm'), '6'); await p.waitForTimeout(60); const d = await p.evaluate(() => localStorage.getItem('ffv2_drafts')); assert.ok(JSON.parse(d)['sl-modal']); await p.reload(); await p.waitForSelector('#kpi .card'); await p.evaluate(change, d); await none(p); assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('ffv2_drafts') || '{}')['sl-modal']), undefined); };
    await put(async () => { const db = await import('/db.js'), ev = (await db.getAll('events')).find(e => e.id === 'K'); await db.putOne('events', { ...ev, labourBills: [{ id: 'LB1', role: 'Ghati – घाटी', lines: [{ role: 'Ghati – घाटी', date: ev.date, shift: 'm', n: 6 }], expId: 'EXnone' }] }); });
    await put(d => { const x = JSON.parse(d); x['sl-modal'].at -= 25 * 3600e3; localStorage.setItem('ffv2_drafts', JSON.stringify(x)); });
    await put(async () => { const db = await import('/db.js'); await db.deleteOne('expenses', 'x1'); await db.deleteOne('events', 'K'); });
  });

  add('Words: loading and night before, morning to night on the day, bill and paid → the Workers form, saved as one bill and payment', async p => {
    await say(p, 'Kulkarni Mahadev ghati loading 5 night 5 morning 10 evening 12 night 5 bill 30000 paid 31000 cash'); await p.waitForSelector('#sl-modal.active');
    assert.deepEqual([await p.inputValue('#sl-ven'), ...await Promise.all([[B, 'l'], [B, 'n'], [E, 'm'], [E, 'e'], [E, 'n']].map(([d, s]) => p.inputValue(cell(d, s)))), await p.inputValue('#sl-bill'), await p.inputValue('#sl-paid')], ['g', '5', '5', '10', '12', '5', '30000', '31000']);
    assert.equal((await rows(p, 'expenses')).length, 1, 'nothing saved before the check'); await p.locator('#sl-save').click(); await p.waitForFunction(() => !document.querySelector('#sl-modal.active'));
    const x = (await rows(p, 'expenses')).find(e => e.cat === 'Labour'), v = await rows(p, 'vPays'); assert.deepEqual([x.amt, x.adj, v.length, v[0].amt], [31000, 1000, 1, 31000]);
  });
  add('Words: a day said once, first or last, places every shift by the event: its own day, or the day before', async p => {
    const said = d => `${+d.slice(8)} ${['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][+d.slice(5, 7) - 1]}`, S5 = 'ghati loading 5 night 5 morning 10 evening 12 night 6 bill 30000';
    for (const words of [`${S5} ${said(E)}`, `${said(E)} ${S5}`, `${said(B)} ${S5}`]) {
      await say(p, 'Kulkarni ' + words); if (await p.locator('#say-modal.active #btn-say-go').count()) await p.locator('#btn-say-go').click(); await p.waitForSelector('#sl-modal.active');
      assert.deepEqual(await Promise.all([[B, 'l'], [B, 'n'], [E, 'm'], [E, 'e'], [E, 'n']].map(([d, s]) => p.inputValue(cell(d, s)))), ['5', '5', '10', '12', '6'], words); await shut(p);
    }
  });
  add('Words fill a form that is itself kept when the app closes', async p => {
    await say(p, 'Kulkarni 10 ghati morning, bill 30000'); await p.waitForSelector('#sl-modal.active'); await reopen(p); await cont(p, /Workers/, 'sl-modal');
    assert.deepEqual([await p.inputValue(cell(E, 'm')), await p.inputValue('#sl-bill')], ['10', '30000']);
  });
  add('Words complete the workers already entered, instead of a second entry', async p => {
    await workers(p); await p.selectOption('#sl-ven', 'g'); await p.fill(cell(E, 'm'), '10'); await p.locator('#sl-save').click(); await p.waitForFunction(() => !document.querySelector('#sl-modal.active'));
    await say(p, 'Kulkarni ghati bill 30000 paid 30000'); if (await p.locator('#btn-say-go').count() && await p.locator('#say-modal.active').count()) await p.locator('#btn-say-go').click(); await p.waitForSelector('#sl-modal.active');
    assert.equal(await p.inputValue(cell(E, 'm')), '10'); await p.locator('#sl-save').click(); await p.waitForFunction(() => !document.querySelector('#sl-modal.active')); assert.equal((await rows(p, 'events')).find(e => e.id === 'K').labourBills.length, 1);
  });
  add('Words: a repeated sentence is used once and says so; a coming day is the event, not last year; boxes are not rupees; a reminder is not an event', async p => {
    await say(p, 'Kulkarni grocery 500 cash Kulkarni grocery 500 cash'); assert.match(await p.locator('#say-result').innerText(), /heard more than once/); assert.match(await p.locator('#say-result').innerText(), /₹500/); await shut(p);
    const [y, m, d] = E.split('-').map(Number), said = `${d} ${['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][m - 1]}`;
    await say(p, `${said} water 700 cash`); assert.match(await p.locator('#say-result').innerText(), /still to come/); assert.equal(await p.inputValue('#say-ev'), 'K'); await p.locator('#btn-say-go').click(); await p.waitForSelector('#exp-modal.active'); assert.equal(await p.inputValue('#exp-date'), day(0)); await shut(p);
    await say(p, `55 water boxes for ${said.replace(' ', 'th ')} event`); assert.equal(await p.locator('#exp-modal.active').count(), 0); assert.equal(await p.locator('#buy-modal.active').count() || /Supplier order/.test(await p.locator('#say-result').innerText()) ? 1 : 0, 1); await shut(p);
    await say(p, `remind every contractor about ${said} event`); assert.match(await p.locator('#say-result').innerText(), /Reminders are not sent from here/); assert.equal(await p.locator('#btn-say-go').count(), 0);
  });
  // four at a time: each has its own browser profile, so they do not share records
  const next = async () => { while (T.length) await T.shift()(); }; await Promise.all([next(), next(), next(), next()]);
  try { assert.deepEqual(errors, []); console.log('no page errors PASS'); } catch (e) { failed++; console.error(e); console.log('no page errors FAIL'); }
  await browser.close(); console.log(failed ? 'unfinished-voice-610 FAIL' : 'Unfinished entries and voice: all passed'); if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('unfinished-voice-610 FAIL'); process.exit(1); });
