// 6.3.0 design system (docs/DESIGN_SYSTEM.md): one type scale, one set of control sizes, no sideways overflow,
// money never cut, the second language never smaller, the Add action never over other controls.
// Checked at 320, 360 and 412 px in English and both languages (light), and once in dark. Synthetic sample data only:
// long names, crore-size amounts and many lines, as a busy caterer's phone would show.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const LONG = 'Sample Grand Wedding Reception and Sangeet Evening at the Riverside Lawns';
const COOK = 'Specialist Cook – स्पेशल आचारी';
const DATA = () => ({ version: 'ffv2', photos: [], vPays: [],
  vendors: [{ id: 'v1', name: 'Sample Wholesale Kirana and General Provision Stores', cat: 'Raw Material', specialty: 'Grocery – किराणा', phone: '9000000001' },
    { id: 'v2', name: 'Sample Live Dosa and Uttapam Counter Services', cat: 'Live Counter', specialty: 'Dosa – डोसा', phone: '9000000002' },
    { id: 'v3', name: 'Sample Labour Contractor', cat: 'Labour', specialty: 'Rojiya Labour – रोजीया मजूर', phone: '9000000003' }],
  events: [{ id: 'E', name: LONG, date: day(3), venue: 'Sample Banquet Lawn and Convention Hall', locality: 'Sample Nagar', type: 'Wedding – लग्न', guests: 900,
    billing: 12345678, billFrom: 'agreed', photoIds: [], meals: ['breakfast', 'lunch', 'hightea', 'dinner'],
    mealPlan: { breakfast: { guests: 300, rate: 250 }, lunch: { guests: 800, rate: 950 }, hightea: { guests: 400, rate: 300 }, dinner: { guests: 900, rate: 1400 } },
    dishes: [{ name: 'Kande Pohe', meal: 'breakfast', cat: 'snacks' }, { name: 'Dal Makhani', meal: 'dinner', cat: 'dal' }, { name: 'Hyderabadi Veg Dum Biryani with Mirchi ka Salan', meal: 'dinner', cat: 'rice' },
      { name: 'Masala Dosa', meal: 'dinner', head: 'Dosa – डोसा' }],
    orders: [{ id: 'o1', head: 'Dosa – डोसा', venId: 'v2', plates: 300, status: 'sent', date: day(3), time: '19:00', forDate: day(3), at: new Date().toISOString(), messages: [] }],
    extras: [{ id: 'x1', name: 'Nadaswaram and Shehnai Troupe with Traditional Welcome', charge: 'fixed', amt: 45000, work: '6 artists, 3 hours' },
      { id: 'x2', name: 'Thamboolam Bags with Coconut and Blouse Piece', charge: 'piece', qty: 900, rate: 85, unit: 'bags' }],
    labour: { rows: [{ id: 'r1', role: 'Rojiya Labour – रोजीया मजूर', venId: 'v3', rate: 700, counts: { m: 10, e: 25, n: 8 }, asked: 45 },
      { id: 'j1', job: true, role: COOK, meal: 'dinner', people: 2, rate: 6000, dishes: ['Dal Makhani'] }] } }],
  expenses: [{ id: 'X1', evId: 'E', cat: 'Raw Material', head: 'Grocery – किराणा', amt: 1234567, date: day(-1), pay: 'credit', mode: '', venId: 'v1', dueDate: '', notes: '', billIds: [] }],
  cPays: [{ id: 'P1', evId: 'E', amt: 5000000, date: day(-5), mode: 'Bank transfer', notes: '' }] });

// What the page shows now, checked against the design system's rules
const CHECK = () => {
  const out = [], vw = innerWidth, sheet = document.querySelector('.modal-ov.active .sheet'), root = sheet || document.querySelector('main');
  const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const name = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const px = el => parseFloat(getComputedStyle(el).fontSize);
  // WCAG contrast of text against the first solid background behind it (4.5:1, or 3:1 for large text)
  const rgb = c => (c.match(/[\d.]+/g) || []).map(Number), lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] >= .95)) return c; } return rgb(getComputedStyle(document.body).backgroundColor); };
  const opac = el => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (!vis(el)) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own && px(el) < 13 && !el.closest('.bot-nav')) out.push(`text ${px(el)}px: ${name(el)}`);
    if (own && !el.closest(':disabled, [aria-disabled="true"], .bot-nav') && opac(el) > .9) {
      const fg = rgb(getComputedStyle(el).color), a = fg[3] ?? 1, bg = bgOf(el), mix = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
      const L1 = lum(mix), L2 = lum(bg), ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
      const large = px(el) >= 24 || (px(el) >= 18.66 && Number(getComputedStyle(el).fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) out.push(`contrast ${ratio.toFixed(2)}: ${name(el)} "${el.textContent.trim().slice(0, 20)}"`);
    }
  }
  const role = (sel, size, weight) => root.querySelectorAll(sel).forEach(el => { if (!vis(el)) return; const s = getComputedStyle(el);
    if (Math.abs(px(el) - size) > .1 || (weight && s.fontWeight !== String(weight))) out.push(`${sel} ${px(el)}px/${s.fontWeight} (want ${size}${weight ? '/' + weight : ''})`); });
  role('.sec-title', 16, 600); role('.title-sm', 14); role('.meta:not(.guide)', 13); role('.field > label', 14, 600); role('.s-title', 18, 700); role('.detail-name', 20, 700);
  // the second language is never smaller than the first
  root.querySelectorAll('.t-mr').forEach(m => { const en = m.previousElementSibling; if (vis(m) && en?.matches('.t-en') && px(m) + .1 < px(en)) out.push(`Marathi smaller: ${px(m)} < ${px(en)} in ${name(m.parentElement)}`); });
  // control sizes
  const h = el => el.getBoundingClientRect().height;
  root.querySelectorAll('.field input:not([type=checkbox]):not([type=radio]):not([type=file]), .field select').forEach(el => { if (vis(el) && h(el) < 47.5) out.push(`input ${Math.round(h(el))}px: ${name(el)}`); });
  root.querySelectorAll('.btn').forEach(el => { if (vis(el) && h(el) < 47.5) out.push(`button ${Math.round(h(el))}px: ${name(el)}`); });
  root.querySelectorAll('.btn-sm, .f-chip').forEach(el => { if (vis(el) && h(el) < 39.5 && !el.closest('.meal-tabs')) out.push(`compact ${Math.round(h(el))}px: ${name(el)}`); });
  root.querySelectorAll('.seg button').forEach(el => { if (vis(el) && h(el) < 43.5) out.push(`segment ${Math.round(h(el))}px`); });
  // a chip may wrap between words, never inside one ("Partial" once stood one letter per line): at most two lines per language
  root.querySelectorAll('.chip').forEach(el => { if (!vis(el)) return; const cs = getComputedStyle(el), lh = parseFloat(cs.lineHeight) || px(el) * 1.45;
    const lines = Math.round((el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / lh), parts = Math.max(1, [...el.children].filter(vis).length);
    if (lines > parts * 2) out.push(`chip broken: "${el.textContent.trim().slice(0, 20)}" ${lines} lines`); });
  // every meal card sits the same distance under the meal tabs
  const tabs = document.getElementById('meal-tabs'), shown = document.querySelector('#meal-menus .svc-card:not([hidden])');
  if (tabs && shown && root.contains(tabs) && vis(tabs)) { const g = Math.round(shown.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom); if (g !== 12) out.push(`meal card ${g}px under the tabs (want 12)`); }
  // no sideways overflow (on a phone a wider page makes the browser zoom out: the layout width grows); money never cut
  if (vw > window.__W + 1) out.push(`layout width ${vw}, screen ${window.__W}: something is wider than the screen`);
  if (document.documentElement.scrollWidth > vw) out.push(`page ${document.documentElement.scrollWidth}/${vw}`);
  if (sheet && sheet.scrollWidth > sheet.clientWidth) out.push(`sheet ${sheet.scrollWidth}/${sheet.clientWidth}`);
  root.querySelectorAll('.metric .amt-md, .metric .amt-sm, .amt-xl, .amt-lg, .row .amt-sm, .row-end .amt-sm, .lab-sum .amt-sm').forEach(el => { if (vis(el) && el.scrollWidth > el.clientWidth + 1) out.push(`money cut: ${el.textContent}`); });
  // 6.3.2: guidance and error text roles
  role('.guide', 14); role('.field-error', 14, 600);
  // 6.3.2: paired fields put their boxes on one line (within 1px)
  root.querySelectorAll('.f2, .pair').forEach(g => { if (!vis(g)) return; const rows = new Map();
    for (const f of g.children) { if (!f.matches('.field')) continue; const c = f.querySelector('input:not([type=checkbox]), select, textarea'); if (!c || !vis(c)) continue;
      const k = Math.round(f.getBoundingClientRect().top); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(c.getBoundingClientRect().top); }
    for (const r of rows.values()) if (r.length > 1 && Math.max(...r) - Math.min(...r) > 1) out.push(`paired boxes ${Math.round(Math.max(...r) - Math.min(...r))}px apart in ${name(g)}`); });
  // 6.3.2: no two tap targets overlap (one partly covering the other)
  const taps = [...root.querySelectorAll('button, a[href], [role="button"], input:not([type=hidden]), select, textarea')].filter(e => vis(e) && !e.closest('.bot-nav, .hdr, [hidden], .s-foot') && !(e.closest('details:not([open])') && !e.closest('summary')));   // the sticky sheet footer floats over the form by design
  const rects = taps.map(e => e.getBoundingClientRect());
  for (let i = 0; i < taps.length; i++) for (let j = i + 1; j < taps.length; j++) {
    if (taps[i].contains(taps[j]) || taps[j].contains(taps[i])) continue;
    const a = rects[i], b = rects[j], ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox > 2 && oy > 2) out.push(`tap targets overlap: ${name(taps[i])} / ${name(taps[j])}`); }
  return out;
};

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const page = async (width, lang, theme = 'light') => {
    const ctx = await browser.newContext({ viewport: { width, height: 780 }, isMobile: true, hasTouch: true });
    const p = await ctx.newPage(); p.setDefaultTimeout(10000); const errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(w => { window.__W = w; }, width);
    await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
    await p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA());
    await p.evaluate(([l, t]) => { localStorage.setItem('ffv2_lang', l); localStorage.setItem('ffv2_theme', t); }, [lang, theme]);
    await p.reload(); await p.waitForSelector('#kpi .card'); return { p, ctx, errors };
  };
  const close = async p => { await p.locator('.modal-ov.active [data-action="close-modal"]').first().click(); await p.waitForTimeout(350);
    if (await p.locator('#ask-modal.active').count()) { await p.locator('#ask-actions button').last().click(); await p.waitForTimeout(300); } };

  // 6.3.2: phone widths 320–430 and a desktop, each language mode at least once (English, both, Marathi only, Hinglish)
  for (const [width, lang] of [[320, 'both'], [360, 'en'], [360, 'both'], [390, 'mr'], [412, 'en'], [430, 'hi'], [1280, 'both']]) {
    await test(`${width} px, ${lang}: every screen and sheet follows the type scale, control sizes and widths`, async () => {
      const { p, ctx, errors } = await page(width, lang), found = [];
      const look = async where => { for (const f of await p.evaluate(CHECK)) found.push(`${where}: ${f}`); };
      await look('home');
      await p.locator('#n-events:visible').click(); await p.waitForTimeout(300); await look('events');
      await p.locator('#ev-list [data-action="evdetail"]').first().click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(400); await look('event'); await p.evaluate(() => document.querySelectorAll('details.fold').forEach(d => { d.open = true; })); await p.waitForTimeout(150); await look('event, folds open');
      for (const id of await p.locator('#meal-tabs [data-id]').evaluateAll(t => t.map(x => x.dataset.id))) { await p.locator(`#meal-tabs [data-id="${id}"]`).click(); await p.waitForTimeout(200); await look(`meal ${id}`); }
      for (const [sel, id] of [['[data-action="open-ev-edit"]', 'ev-modal'], ['[data-action="extra-add"]', 'xt-modal'], ['[data-action="quote-open"]', 'quote-modal'],
        ['[data-action="fs-open"]', 'fs-modal'], ['[data-action="lab-edit"]', 'lab-modal'], ['#fab', '']]) {
        await p.locator(sel).first().click(); await p.waitForSelector(id ? `#${id}.active` : '.modal-ov.active'); await p.waitForTimeout(350);
        await look(id || 'add expense'); await close(p);
      }
      await p.locator('#n-expenses:visible').click(); await p.waitForTimeout(300); await look('expenses');
      await p.locator('#n-vendors:visible').click(); await p.waitForTimeout(300); await look('vendors');
      await p.locator('#n-summary:visible').click(); await p.waitForTimeout(400); await look('reports');
      assert.deepEqual(found, []); assert.deepEqual(errors, []);
      await ctx.close();
    });
  }

  await test('larger text (125% and 150%, as phone text scaling does): nothing wider than the screen, no money cut, Add bar clear', async () => {
    for (const pct of [125, 150]) {
      const { p, ctx } = await page(364, 'both'), found = [];
      const big = async where => { await p.evaluate(pct => { document.documentElement.style.fontSize = pct + '%'; }, pct); await p.waitForTimeout(200);
        for (const f of await p.evaluate(CHECK)) if (/layout width|page |sheet |money cut/.test(f)) found.push(`${pct}% ${where}: ${f}`); };
      await big('home');
      await p.locator('#n-expenses:visible').click(); await p.waitForTimeout(300); await big('expenses');
      await p.locator('#n-events:visible').click(); await p.waitForTimeout(300); await p.locator('#ev-list [data-action="evdetail"]').first().click(); await p.waitForTimeout(400); await big('event');
      await p.locator('[data-action="lab-edit"]').first().click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300); await big('labour'); await close(p);
      assert.deepEqual(found, []);
      await ctx.close();
    }
  });

  await test('dark theme, both languages: the same rules hold on Home, the event, its labour sheet and Expenses', async () => {
    const { p, ctx } = await page(360, 'both', 'dark'), found = [];
    const look = async where => { for (const f of await p.evaluate(CHECK)) found.push(`${where}: ${f}`); };
    await look('home');
    await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]').first().click(); await p.waitForTimeout(400); await look('event');
    await p.locator('[data-action="lab-edit"]').first().click(); await p.waitForSelector('#lab-modal.active'); await p.waitForTimeout(300); await look('labour'); await close(p);
    await p.locator('#n-expenses:visible').click(); await p.waitForTimeout(300); await look('expenses');
    assert.deepEqual(found, []);
    await ctx.close();
  });

  await test('the Add action has its own strip: no control is ever under it, at any scroll position', async () => {
    const { p, ctx } = await page(360, 'both');
    await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"]').first().click(); await p.waitForTimeout(500);
    const H = await p.evaluate(() => document.documentElement.scrollHeight), under = [];
    for (let y = 0; y <= H; y += 100) under.push(...await p.evaluate(y => { scrollTo(0, y); const bar = document.querySelector('.fab-bar').getBoundingClientRect();
      // a control whose middle is inside the strip and is the topmost thing there would be covered by a floating button
      return [...document.querySelectorAll('main button, main [role="button"], main input, main select')].filter(e => { const r = e.getBoundingClientRect(), cy = r.top + r.height / 2;
        return r.height && cy > bar.top && cy < bar.bottom && document.elementFromPoint(r.left + r.width / 2, cy) === e; }).map(e => `${y}: ${(e.innerText || e.getAttribute('aria-label') || '').slice(0, 20)}`); }, y));
    assert.deepEqual(under, []);
    const end = await p.evaluate(() => { scrollTo(0, 1e6); const bar = document.querySelector('.fab-bar').getBoundingClientRect();
      return [...document.querySelectorAll('main button, main [role="button"]')].filter(e => e.getBoundingClientRect().height).every(e => e.getBoundingClientRect().bottom <= bar.top); });
    assert.equal(end, true, 'scrolled to the end, everything sits above the strip');
    await ctx.close();
  });

  await browser.close();
  console.log(failed ? 'design-system FAIL' : 'design system PASS');
  if (failed) process.exitCode = 1;
})().catch(e => { console.error(e); console.log('design-system FAIL'); process.exit(1); });
