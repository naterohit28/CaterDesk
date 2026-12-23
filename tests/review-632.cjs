// 6.3.2 (CTO review of #129): duplicate-named extras keep their own identity through quotes; an event with no costs is
// not shown as a 100% margin; the menu-review selectors each have their own field with the full value under them;
// paired fields line up; a focused control never sits under the Add bar. Synthetic sample data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const openLabourSheet = require('./open-labour-sheet.cjs');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const CHAAT = 'Chaat – चाट';
const DATA = () => ({ version: 'ffv2', photos: [], cPays: [], vPays: [], expenses: [],
  vendors: [{ id: 'cs', name: 'Sample Chaat Stall', cat: 'Live Counter', specialty: CHAAT, phone: '9000000001' }, { id: 'lc', name: 'Sample Labour Contractor', cat: 'Labour', specialty: 'Rojiya Labour – रोजीया मजूर', phone: '9000000002' }],
  events: [{ id: 'E', name: 'Sample Two Meals', date: day(8), venue: 'Sample Lawns', type: 'Wedding – लग्न', guests: 200, billing: 312000, billFrom: 'agreed', photoIds: [],
    meals: ['lunch', 'dinner'], mealPlan: { lunch: { guests: 200, rate: 700 }, dinner: { guests: 200, rate: 800 } },
    dishes: [{ name: 'Dal Tadka', meal: 'lunch', cat: 'dal' }, { name: 'Paneer Butter Masala', meal: 'dinner', cat: 'main' }, { name: 'Pani Puri', meal: 'dinner', head: CHAAT }],
    extras: [{ id: 'xa', name: 'Counter setup', charge: 'fixed', amt: 5000, meal: 'lunch', note: 'lunch: 4 counters' },
      { id: 'xb', name: 'Counter setup', charge: 'fixed', amt: 7000, meal: 'dinner', note: 'dinner: 6 counters' }] }] });

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => (await import('./db.js')).exportAllData());
  const ev = async () => (await dump()).events[0];
  const setData = mut => p.evaluate(async m => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; new Function('d', m)(d); d.events.forEach(e => delete e._rev); await db.importAllData(d, 'replace'); }, mut);
  const openEvent = async () => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]').first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300); };
  const sendAndAccept = async () => {
    await p.locator('[data-action="quote-sent"]').click(); await p.waitForTimeout(500);
    await p.selectOption('#quote-evidence', 'written'); await p.locator('[data-action="quote-accept"]').click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(700); };
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());

  await test('two extras with the same name keep their own id, meal and notes when a quote is accepted', async () => {
    await openEvent(); await p.locator('[data-action="quote-open"]').click(); await p.waitForSelector('#quote-modal.active');
    await sendAndAccept();
    const x = (await ev()).extras;
    assert.deepEqual(x.map(e => [e.id, e.name, e.amt, e.meal, e.note]), [['xa', 'Counter setup', 5000, 'lunch', 'lunch: 4 counters'], ['xb', 'Counter setup', 7000, 'dinner', 'dinner: 6 counters']]);
    assert.deepEqual((await ev()).quotes[0].lines.filter(l => l.kind === 'item').map(l => l.xid), ['xa', 'xb'], 'each quote line names its extra');
  });

  await test('a later quote without one of them: the other keeps its own id and details', async () => {
    await setData(`const e = d.events[0]; e.quotes = []; e.billFrom = 'agreed';`);
    await openEvent(); await p.locator('[data-action="quote-open"]').click(); await p.waitForSelector('#quote-modal.active');
    const lunchLine = await p.locator('#quote-lines [data-ql]').evaluateAll(ls => ls.findIndex(l => (l.querySelector('[data-k="amt"]') || {}).value === '5000'));
    assert.ok(lunchLine >= 0);
    await p.locator(`#quote-lines [data-ql-del="${lunchLine}"]`).click(); await p.waitForTimeout(300);
    await sendAndAccept();
    assert.deepEqual((await ev()).extras.map(e => [e.id, e.amt, e.meal, e.note]), [['xb', 7000, 'dinner', 'dinner: 6 counters']]);
  });

  await test('an older quote with two same-named lines and no extra ids: one extra is never given to both', async () => {
    await setData(`const e = d.events[0]; e.extras = [{ id: 'xa', name: 'Counter setup', charge: 'fixed', amt: 5000, meal: 'lunch', note: 'lunch: 4 counters' }];
      e.quotes = [{ v: 1, status: 'sent', at: new Date().toISOString(), sentAt: new Date().toISOString(), lines: [{ kind: 'meal', meal: 'lunch', guests: 200, rate: 700 }, { kind: 'meal', meal: 'dinner', guests: 200, rate: 800 },
        { kind: 'item', label: 'Counter setup', amt: 5000 }, { kind: 'item', label: 'Counter setup', amt: 7000 }] }];`);
    await openEvent(); await p.locator('[data-action="quote-open"]').click(); await p.waitForSelector('#quote-modal.active');
    await p.selectOption('#quote-evidence', 'written'); await p.locator('[data-action="quote-accept"]').click(); await p.waitForSelector('#ask-modal.active');
    await p.locator('#ask-actions button').first().click(); await p.waitForTimeout(700);
    const x = (await ev()).extras;
    assert.equal(x.length, 2); assert.notEqual(x[0].id, x[1].id, 'two extras, two ids');
    assert.deepEqual([x[0].id, x[0].meal, x[0].note], ['xa', 'lunch', 'lunch: 4 counters'], 'the existing one keeps its details once');
    assert.equal(x[1].note, undefined, 'the second does not copy the first one\'s notes');
  });

  await test('backups refuse a malformed extra reference on a quote line', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'); const d = await db.exportAllData(); delete d.manifest; d.events[0].quotes[0].lines[0].xid = 'x';
      try { await db.importAllData(d, 'replace'); return 'accepted'; } catch (e) { return e.message; } });
    assert.match(r, /Invalid quote/);
  });

  // Second review: quotation and extra-record integrity
  const TWO = `[{ id: 'xa', name: 'Counter setup', charge: 'fixed', amt: 5000, meal: 'lunch', note: 'lunch: 4 counters' }, { id: 'xb', name: 'Counter setup', charge: 'fixed', amt: 7000, meal: 'dinner', note: 'dinner: 6 counters' },
    { id: 'xi', name: 'Water bottles', charge: 'included', meal: 'lunch', note: 'in the package' }]`;
  const MEAL_LINES = `{ kind: 'meal', meal: 'lunch', guests: 200, rate: 700 }, { kind: 'meal', meal: 'dinner', guests: 200, rate: 800 }`;
  const sentQuote = items => `const e = d.events[0]; e.billFrom = 'agreed'; e.extras = ${TWO};
    e.quotes = [{ v: 1, status: 'sent', at: new Date().toISOString(), sentAt: new Date().toISOString(), lines: [${MEAL_LINES}, ${items}] }];`;
  const accept = async () => { await openEvent(); await p.locator('[data-action="quote-open"]').click(); await p.waitForSelector('#quote-modal.active');
    await p.selectOption('#quote-evidence', 'written'); await p.locator('[data-action="quote-accept"]').click(); await p.waitForSelector('#ask-modal.active'); };
  const askTitle = () => p.locator('#ask-title').innerText();
  const tap = async text => { await p.locator('#ask-actions button', { hasText: text }).first().click(); await p.waitForTimeout(500); };
  const shape = x => x.map(e => [e.id, e.name, e.charge, e.amt ?? null, e.meal, e.note]);

  await test('an older quote whose same-named lines could be either extra (reordered): the owner is asked, nothing is guessed', async () => {
    await setData(sentQuote(`{ kind: 'item', label: 'Counter setup', amt: 7000 }, { kind: 'item', label: 'Counter setup', amt: 5000 }`));
    await accept();
    assert.match(await askTitle(), /Which "Counter setup"/);
    const opts = await p.locator('#ask-actions button').allInnerTexts();
    assert.ok(opts.some(t => /Dinner/.test(t)) && opts.some(t => /Lunch/.test(t)) && opts.some(t => /new extra/.test(t)), opts.join(' | '));
    await tap('Dinner');                                   // the 7000 line is the dinner counters; the other line is then clear
    assert.match(await askTitle(), /Use quote v1/); await tap('Yes, use it');
    assert.deepEqual(shape((await ev()).extras), [['xi', 'Water bottles', 'included', null, 'lunch', 'in the package'],
      ['xb', 'Counter setup', 'fixed', 7000, 'dinner', 'dinner: 6 counters'], ['xa', 'Counter setup', 'fixed', 5000, 'lunch', 'lunch: 4 counters']]);
  });

  await test('cancelling that question changes nothing: the quote stays sent and the extras stay as they were', async () => {
    await setData(sentQuote(`{ kind: 'item', label: 'Counter setup', amt: 7000 }, { kind: 'item', label: 'Counter setup', amt: 5000 }`));
    const before = await ev(); await accept(); await tap('Cancel');
    const after = await ev(); assert.equal(await p.locator('#ask-modal.active').count(), 0);
    assert.equal(after.quotes[0].status, 'sent'); assert.deepEqual(after.extras, before.extras); assert.equal(after.billing, before.billing);
  });

  await test('"A new extra" makes a new record and leaves both existing extras for the other lines', async () => {
    await setData(sentQuote(`{ kind: 'item', label: 'Counter setup', amt: 9000 }, { kind: 'item', label: 'Counter setup', amt: 5000, xid: 'xa' }`));
    await accept(); assert.match(await askTitle(), /Use quote v1/, 'the second line names xa, so the first could only be xb: no question');
    await tap('Yes, use it');
    assert.deepEqual(shape((await ev()).extras).slice(1), [['xb', 'Counter setup', 'fixed', 9000, 'dinner', 'dinner: 6 counters'], ['xa', 'Counter setup', 'fixed', 5000, 'lunch', 'lunch: 4 counters']]);
    await setData(sentQuote(`{ kind: 'item', label: 'Counter setup', amt: 9000 }`));
    await accept(); await tap('A new extra'); await tap('Yes, use it');
    const x = (await ev()).extras; assert.equal(x.length, 2, 'included + the new one; the unquoted extras are no longer charged');
    assert.ok(!['xa', 'xb'].includes(x[1].id) && x[1].note === undefined && x[1].amt === 9000, JSON.stringify(x[1]));
  });

  await test('a stale reference (its extra was removed) falls back safely to the one extra of that name', async () => {
    await setData(sentQuote(`{ kind: 'item', label: 'Counter setup', amt: 5000, xid: 'gone' }`) + ` e.extras = e.extras.filter(x => x.id !== 'xb');`);
    await accept(); assert.match(await askTitle(), /Use quote v1/); await tap('Yes, use it');
    assert.deepEqual(shape((await ev()).extras).slice(1), [['xa', 'Counter setup', 'fixed', 5000, 'lunch', 'lunch: 4 counters']]);
  });

  await test('a renamed, re-priced line keeps its team details through its reference; included services stay as they were', async () => {
    await setData(sentQuote(`{ kind: 'item', label: 'Dinner counters (6)', qty: 6, rate: 1250, amt: 7500, xid: 'xb' }, { kind: 'item', label: 'Lunch counters', amt: 5500, xid: 'xa' }`));
    await accept(); await tap('Yes, use it');
    const x = (await ev()).extras;
    assert.deepEqual(shape(x), [['xi', 'Water bottles', 'included', null, 'lunch', 'in the package'], ['xb', 'Dinner counters (6)', 'piece', null, 'dinner', 'dinner: 6 counters'], ['xa', 'Lunch counters', 'fixed', 5500, 'lunch', 'lunch: 4 counters']]);
    assert.deepEqual([x[1].qty, x[1].rate], [6, 1250]);
  });

  await test('an earlier accepted quotation is kept exactly as it was when a later one is accepted', async () => {
    await setData(sentQuote(`{ kind: 'item', label: 'Counter setup', amt: 5000, xid: 'xa' }`) + `
      e.quotes[0].v = 2; e.quotes.unshift({ v: 1, status: 'accepted', at: '2026-11-01T10:00:00.000Z', acceptedAt: '2026-11-02T10:00:00.000Z', evidence: 'written', lines: [${MEAL_LINES}, { kind: 'item', label: 'Counter setup', amt: 4000 }, { kind: 'item', label: 'Counter setup', amt: 6000 }] });`);
    const old = (await ev()).quotes[0];
    await accept(); assert.match(await askTitle(), /Use quote v2/); await tap('Yes, use it');
    const q = (await ev()).quotes; assert.deepEqual(q.find(x => x.v === 1), old); assert.equal(q.find(x => x.v === 2).status, 'accepted');
  });

  await test('backups: an extra reference may be as long as an extra id (64), not longer, and two lines never share one', async () => {
    const r = await p.evaluate(async () => { const db = await import('./db.js'), out = [];
      for (const [id, lines] of [['x'.repeat(64), 1], ['x'.repeat(65), 1], ['xa', 2]]) { const d = await db.exportAllData(); delete d.manifest; d.events.forEach(e => delete e._rev);
        const it = d.events[0].quotes.at(-1).lines.filter(l => l.kind === 'item'); it.forEach(l => delete l.xid); it.slice(0, lines).forEach(l => { l.xid = id; });
        if (lines === 2 && it.length < 2) d.events[0].quotes.at(-1).lines.push({ kind: 'item', label: 'Copy', amt: 1, xid: id });
        try { await db.importAllData(d, 'replace'); out.push('ok'); } catch (e) { out.push(e.message); } }
      return out; });
    assert.equal(r[0], 'ok'); assert.match(r[1], /Invalid quote/); assert.match(r[2], /Invalid quote/);
  });

  await test('an event with no costs recorded is not shown as a 100% margin', async () => {
    await setData(`const e = d.events[0]; e.quotes = []; e.extras = [];`);
    await openEvent();
    assert.equal(await p.locator('[data-margin-unknown]').innerText(), '—');
    assert.equal(await p.locator('[data-no-costs]').count(), 1);
    assert.doesNotMatch(await p.locator('#tab-evdetail .metrics').nth(1).innerText(), /100%/);
  });

  await test('Home, Reports and the closing report: a billed event with no costs is not shown as established profit (figures unchanged)', async () => {
    await setData(`const e = d.events[0]; e.quotes = []; e.extras = []; d.expenses = [];`);
    await p.reload(); await p.waitForSelector('#kpi .card');
    const sub = await p.locator('#kpi .hero-sub').innerText();
    assert.match(sub, /margin not known until costs are in/); assert.doesNotMatch(sub, /100%/);
    assert.equal(await p.locator('#kpi [data-costless="1"]').innerText(), await p.evaluate(() => document.querySelector('#kpi [data-costless]').textContent), 'the amount itself is still shown');
    assert.match(await p.locator('#kpi [data-costless]').getAttribute('class'), /muted/);
    await p.locator('#n-summary:visible').click(); await p.waitForTimeout(400);
    assert.equal(await p.locator('#summary-content [data-margin-unknown]').innerText(), '—');
    assert.match(await p.locator('#contrib-costless').innerText(), /1 billed event has no costs yet/);
    assert.match(await p.locator('#summary-content .bar-row', { hasText: 'Sample Two Meals' }).innerText(), /no costs yet/);
    assert.doesNotMatch(await p.locator('#summary-content .metric-tiles').innerText(), /100%/);
    await openEvent(); await p.evaluate(() => document.querySelector('[data-action="close-open"]')?.click()); await p.waitForSelector('#closing-modal.active');
    const txt = await p.locator('#close-text').innerText();
    assert.match(txt, /Contribution \(no costs recorded yet\)/); assert.match(txt, /margin not known/); assert.doesNotMatch(txt, /margin 100%/);
    await p.locator('#closing-modal [data-action="close-modal"]').first().click();
    // once a cost is in, the usual figures come back
    await setData(`d.expenses = [{ id: 'X1', evId: 'E', date: '${day(-1)}', cat: 'Grocery – किराणा', amt: 100000, mode: 'Cash', desc: 'Sample groceries' }];`);
    await p.reload(); await p.waitForSelector('#kpi .card');
    assert.match(await p.locator('#kpi .hero-sub').innerText(), /^\d+% margin on/);
    assert.equal(await p.locator('#kpi [data-costless]').count(), 0);
  });

  await test('menu review: each selector in its own field; a cut value shows in full under it; they stack when narrow', async () => {
    for (const lang of ['en', 'both']) {
      await p.evaluate(l => localStorage.setItem('ffv2_lang', l), lang); await openEvent();
      await p.locator('[data-action="menu-edit"]').first().click(); await p.waitForSelector('#menu-modal.active');
      await p.fill('#menu-text', 'LUNCH\nVeg Hyderabadi Dum Biryani with Mirchi ka Salan\nDINNER\nPani Puri'); await p.waitForTimeout(800);
      const g = await p.evaluate(() => [...document.querySelectorAll('#menu-review .md-sels')].map(row => [...row.querySelectorAll('.md-sel')].map(f => {
        const s = f.querySelector('select'), r = s.getBoundingClientRect(), full = f.querySelector('.sel-full');
        return { w: Math.round(r.width), fs: parseFloat(getComputedStyle(s).fontSize), h: Math.round(r.height), full: !!full, fullBelow: full ? full.getBoundingClientRect().top >= r.bottom - 1 : null, cut: s.scrollWidth > s.clientWidth };
      })));
      assert.ok(g.length >= 2, lang);
      for (const row of g) for (const f of row) {
        assert.ok(f.w >= 120, `${lang}: selector ${f.w}px wide`); assert.equal(f.fs, 16, `${lang}: 16px`); assert.ok(f.h >= 47.5, `${lang}: ${f.h}px tall`);
        if (f.full) assert.equal(f.fullBelow, true, `${lang}: the full value sits under its own selector`);
      }
      await p.locator('#menu-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
      if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').last().click(); await p.waitForTimeout(300); }
    }
    await p.evaluate(() => localStorage.setItem('ffv2_lang', 'en'));
  });

  await test('paired fields line up within 1px: Worker / Rate in the labour sheet and the event form, in both languages', async () => {
    await setData(`d.events[0].labour = { rows: [{ id: 'r1', role: 'Rojiya Labour – रोजीया मजूर', venId: 'lc', rate: 700, counts: { e: 10 } }] };`);
    for (const lang of ['en', 'both']) {
      await p.evaluate(l => localStorage.setItem('ffv2_lang', l), lang); await openEvent();
      const pairs = async () => p.evaluate(() => [...document.querySelectorAll('.modal-ov.active .f2, .modal-ov.active .pair')].filter(g => g.getBoundingClientRect().height).flatMap(g => {
        const rows = new Map(); for (const f of g.children) { if (!f.matches('.field')) continue; const c = f.querySelector('input:not([type=checkbox]), select, textarea'); if (!c || !c.getBoundingClientRect().height) continue;
          const k = Math.round(f.getBoundingClientRect().top); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(Math.round(c.getBoundingClientRect().top)); }
        return [...rows.values()].filter(r => r.length > 1).map(r => Math.max(...r) - Math.min(...r)); }));
      await openLabourSheet(p); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(400);
      const lab = await pairs(); assert.ok(lab.length >= 1, `${lang}: pairs found`); assert.ok(lab.every(d => d <= 1), `${lang} labour: ${lab}`);
      await p.locator('#lab-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
      if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').last().click(); await p.waitForTimeout(300); }
      await p.locator('[data-action="open-ev-edit"]').first().dispatchEvent('click'); await p.waitForSelector('#ev-modal.active'); await p.waitForTimeout(400);
      const form = await pairs(); assert.ok(form.every(d => d <= 1), `${lang} event form: ${form}`);
      await p.locator('#ev-modal [data-action="close-modal"]').first().click(); await p.waitForTimeout(300);
      if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').last().click(); await p.waitForTimeout(300); }
    }
    await p.evaluate(() => localStorage.setItem('ffv2_lang', 'en'));
  });

  await test('a control reached by keyboard focus is never left under the Add bar or the header (360px and 1280px)', async () => {
    for (const vp of [{ width: 360, height: 780 }, { width: 1280, height: 800 }]) {
      await p.setViewportSize(vp); await openEvent();
      const hidden = await p.evaluate(async () => { const bar = document.querySelector('.fab-bar'), hdr = document.querySelector('.hdr'), out = [];
        const ctl = [...document.querySelectorAll('#tab-evdetail button, #tab-evdetail [role="button"], #tab-evdetail input, #tab-evdetail select')].filter(e => e.getBoundingClientRect().height && getComputedStyle(e).visibility !== 'hidden');
        for (const e of ctl) { e.focus(); await new Promise(r => requestAnimationFrame(r)); const r = e.getBoundingClientRect(), b = bar.getBoundingClientRect(), h = hdr.getBoundingClientRect();
          if (document.activeElement !== e) continue;
          if ((b.height && b.width && r.bottom > b.top + 1 && r.left < b.right && r.right > b.left) || r.top < h.bottom - 1) out.push(`${(e.innerText || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 20)} ${Math.round(r.top)}-${Math.round(r.bottom)}`); }
        return out; });
      assert.deepEqual(hidden, [], `${vp.width}px`);
    }
    await p.setViewportSize({ width: 360, height: 780 });
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'review-632 FAIL' : 'CTO review 6.3.2 PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('review-632 FAIL'); process.exit(1); });
