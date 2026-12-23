/**
 * utils.js — Flavor Fusion v2
 * Helpers, validation, constants, and expense taxonomy
 */

/* ── APP CONSTANTS ───────────────────────────────── */
import { labourBlockers, labourSummary } from './labour-orders.js';   // v6.5.0 Stage 4: labour completeness joins reconciliation
export const EXPENSE_HEADS = {
  'Raw Material': [
    'Grocery – किराणा','Other Grocery – इतर किराणा','Vegetable – भाजी','Fruits',
    'Juice – ज्यूस','Water – पाणी','Milk & Dairy – दूध व दुग्धजन्य पदार्थ','Ice – बर्फ','Bread – ब्रेड',
    'Pickle – लोणचे','Sweet – मिठाई','Dry Fruits','Spices / Masala',
    'Oil / Ghee',
    'Banana Leaves – केळीची पाने','Coconut – नारळ','Papad / Fryums – पापड','Farsan / Namkeen – फरसाण',
    // 5.6.0 (owner's requirements: wider coverage, still six categories): food bought ready or frozen is purchased food
    'Non-veg (Chicken / Mutton / Fish) – मांसाहार','Eggs – अंडी','Bakery – बेकरी','Frozen / Ready Food – फ्रोझन / तयार अन्न'
  ],
  'Live Counter': [
    'Chaat – चाट','Starter – स्टार्टर','Dosa – डोसा','Chinese – चायनीज',
    'Ice Cream – आईस्क्रीम','Paan Mukhwas – पान मुखवास','Counter Setup – काउंटर',
    'Pav Bhaji Counter','Pizza / Italian Counter','Dessert Counter','Beverage Counter',
    'Soup Station – सूप','Barbeque / Tandoor – तंदूर','Kulfi / Ice Gola – कुल्फी','Fruit Counter – फळ काउंटर',
    'Salad Counter – सॅलड','Fusion Counter – फ्यूजन'
  ],
  'Labour': [
    'Rojiya Labour – रोजीया मजूर','Boys – बॉईज','Ghati – घाटी','Cook – स्वयंपाकी','Chinese Cook – चायनीज आचारी','Specialist Cook – स्पेशल आचारी',
    'Roti Cook (Puri / Phulka) – पोळी आचारी','Starter / Farsan Labour – स्टार्टर / फरसाण मजूर','Sweet Labour – मिठाई मजूर',
    'Helper Staff','Roti Labour – रोटी मजूर','Cleaner / Washing',
    'PRO – पी.आर.О.','Supervisor','Manager – मॅनेजर','House Keeping – हाउसकीपिंग','Security – सुरक्षा','Valet – व्हॅले पार्किंग','Loading / Unloading Labour',
    'Staff Tips – स्टाफ टीप','Vendor Staff Tips – विक्रेता स्टाफ टीप',
    'Contractor Fee – मुकादमगिरी','Other Labour Work – इतर काम'
  ],
  'Operations': [
    'Transport – वाहतूक','Fuel / Diesel','Gas / Cylinder – सिलिंडर',
    'Rented Material – भाड्याचे साहित्य','Disposable – डिस्पोजेबल',
    'Packaging Material','New Utensils – नवीन भांडी','Equipment Repair',
    'Generator / Power','Water Tanker','Outsourced Event – आउटसोर्स कार्यक्रम',
    'Nadaswaram / Music – सनई','Thamboolam / Return Gift Bags – तांबूलम',
    'Charcoal / Firewood – कोळसा / लाकूड','Flowers / Decoration – फुले / सजावट','Cleaning Material – स्वच्छता साहित्य','Laundry / Linen – कपडे धुलाई'
  ],
  'Admin': [
    'Royalty – रॉयल्टी','Office Expense','Phone / Internet',
    'Printing / Stationery','Permission / License','Commission',
    'Marketing Expense','Tips – टीप / बक्षीस','Misc – इतर खर्च','Unaccounted',
    'Rent – भाडे','Electricity Bill – वीज बिल','Bank Charges – बँक शुल्क','Accountant / CA Fees – सीए फी'
  ],
  'Adjustment': [
    'Damage / Breakage','Refund / Compensation','Staff Advance','Cash Difference'
  ]
};

/* 5.2.2 (owner): Ice and Milk & Dairy are separate items. Milk & Dairy covers milk, paneer, curd, cream, cheese, butter,
   mawa, khoya, basundi and buttermilk; Ice covers blocks, cubes, crushed ice and ladi. The items they replace are
   RETIRED: no longer offered for new entries, but old records keep them exactly (readable, editable, in reports and
   backups). An item with one clear successor ('now') counts towards it in suggestions; "Ice + Milk" has two, so it is
   never mapped to either one: its amounts are never split by guessing. */
export const MILK_DAIRY = 'Milk & Dairy – दूध व दुग्धजन्य पदार्थ', ICE = 'Ice – बर्फ';
export const RETIRED_HEADS = {
  'Ice + Milk – बर्फ + दूध': { cat: 'Raw Material', split: [MILK_DAIRY, ICE] },
  'Paneer / Dairy': { cat: 'Raw Material', now: MILK_DAIRY, nowCat: 'Raw Material' },
  'Ice Blocks': { cat: 'Operations', now: ICE, nowCat: 'Raw Material' },
};
/* 5.5.0 (owner's requirements): find an expense item by the word you use for it, in English, Hindi or Marathi
   ("paneer" → Milk & Dairy, "tempo" → Transport, "waiter" → Boys). The six categories and the items stay as they are;
   these are only other names. Keys are the English part of the item. Also reusable by v6 voice entry. */
export const HEAD_WORDS = {
  'Grocery': 'kirana किराणा rice tandul तांदूळ chawal atta flour wheat gahu गहू maida besan dal daal डाळ sugar sakhar साखर chini salt mith मीठ rava sooji poha',
  'Vegetable': 'sabzi sabji bhaji भाजी sabjee onion kanda कांदा pyaz potato batata बटाटा aloo tomato टोमॅटो coriander kothimbir कोथिंबीर dhaniya methi palak chilli mirchi मिरची ginger adrak aale garlic lasun लसूण cabbage cauliflower gobi',
  'Fruits': 'fruit phal फळ banana keli केळी apple mango amba आंबा grapes pineapple papaya',
  'Juice': 'juice ras',
  'Water': 'pani पाणी bisleri bottle jar mineral',
  'Milk & Dairy': 'milk doodh dudh दूध paneer पनीर curd dahi दही cream malai cheese butter makhan लोणी mawa khoya खवा basundi buttermilk chaas taak ताक shrikhand',
  'Ice': 'barf बर्फ ice cube ladi',
  'Bread': 'pav पाव bun bread',
  'Pickle': 'achar lonche लोणचे',
  'Sweet': 'mithai मिठाई gulab jamun jalebi pedha peda barfi ladoo laddu halwa',
  'Dry Fruits': 'kaju काजू cashew badam बदाम almond pista kishmish manuka raisin akrod walnut',
  'Spices / Masala': 'masala मसाला spice haldi turmeric jeera cumin garam elaichi velchi kesar saffron hing rai mohri',
  'Oil / Ghee': 'oil tel तेल ghee tup तूप vanaspati dalda',
  'Banana Leaves': 'patravali leaf leaves pan kelichi',
  'Coconut': 'naral नारळ khobra coconut',
  'Papad / Fryums': 'papad पापड fryums',
  'Farsan / Namkeen': 'farsan namkeen chivda sev mixture',
  'Chaat': 'pani puri panipuri bhel sev puri dahi puri ragda',
  'Chinese': 'noodles manchurian fried rice',
  'Dosa': 'dosa idli uttapa',
  'Paan Mukhwas': 'paan pan mukhwas supari',
  'Barbeque / Tandoor': 'tandoor tikka kebab bbq',
  'Rojiya Labour': 'rojiya daily wage',
  'Boys': 'waiter waiters serving boys service',
  'Cook': 'aachari आचारी maharaj swaypaki halwai bawarchi',
  'Cleaner / Washing': 'washing bhandi wash cleaning sweeper',
  'Supervisor': 'supervisor captain',
  'Security': 'guard watchman bouncer',
  'Valet': 'parking driver',
  'Contractor Fee': 'mukadam मुकादम',
  'Transport': 'tempo gaadi गाडी truck rickshaw auto bhade भाडे vahatuk tempo-fare loading',
  'Fuel / Diesel': 'diesel petrol fuel',
  'Gas / Cylinder': 'gas cylinder सिलिंडर lpg',
  'Rented Material': 'rent mandap tent chairs tables crockery shamiana',
  'Disposable': 'paper plate plates glass cup spoon tissue foil thermocol dona',
  'Packaging Material': 'packing parcel container cling wrap',
  'New Utensils': 'bhandi भांडी utensil vessel patila kadai tope',
  'Equipment Repair': 'repair servicing',
  'Generator / Power': 'generator genset light electricity power',
  'Water Tanker': 'tanker',
  'Nadaswaram / Music': 'sanai सनई band music dhol',
  'Phone / Internet': 'recharge mobile internet wifi',
  'Printing / Stationery': 'printing xerox stationery print',
  'Commission': 'commission dalali',
  'Tips': 'tip bakshish बक्षीस',
  'Non-veg (Chicken / Mutton / Fish)': 'chicken mutton fish machhi मासे मटण चिकन nonveg non-veg meat prawns',
  'Eggs': 'egg anda anda अंडी',
  'Bakery': 'cake pastry khari toast rusk',
  'Frozen / Ready Food': 'frozen ready readymade tayar तयार spring rolls nuggets samosa',
  'Charcoal / Firewood': 'charcoal koyla kolsa कोळसा firewood lakdi लाकूड',
  'Flowers / Decoration': 'flowers phool फुले decoration sajavat गजरा',
  'Cleaning Material': 'phenyl soap detergent broom jhadu cleaning',
  'Laundry / Linen': 'laundry dhobi linen napkin table cloth',
  'Rent': 'rent kiraya godown kitchen rent',
  'Electricity Bill': 'electricity bijli light bill वीज',
  'Bank Charges': 'bank charges fee',
  'Accountant / CA Fees': 'ca accountant audit',
};
export function findHeads(query, limit = 6) {
  const norm = v => String(v || '').normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
  const qy = norm(query); if (qy.length < 2) return [];
  const out = [];
  for (const [cat, heads] of Object.entries(EXPENSE_HEADS)) for (const head of heads) {
    const name = norm(head), en = name.split(' – ')[0], words = norm(HEAD_WORDS[head.split(' – ')[0]] || '');
    const rank = en.startsWith(qy) ? 0 : name.split(/[\s/()–-]+/).some(w => w.startsWith(qy)) ? 1 : words.split(' ').some(w => w.startsWith(qy)) || (' ' + words).includes(' ' + qy) ? 2 : -1;   // by the start of a word, so "ice" is not Juice
    if (rank >= 0) out.push({ cat, head, rank });
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, limit).map(({ cat, head }) => ({ cat, head }));
}
// The item a (possibly retired) item counts as today, and its category
export const headNow = head => RETIRED_HEADS[head]?.now || head;
export const catNow = (cat, head) => RETIRED_HEADS[head]?.nowCat || cat;

export const CAT_ICONS = {
  'Raw Material':'🥘','Live Counter':'🍽','Labour':'👷',
  'Operations':'🚚','Admin':'📋','Adjustment':'🔄'
};

export const EVENT_TYPES = [
  'Wedding – लग्न','Engagement – साखरपुडा','Reception – स्वागत समारंभ','Haldi – हळद',
  'Birthday – वाढदिवस','Anniversary – वर्धापनदिन','Corporate – कॉर्पोरेट','Pooja / religious – पूजा','Other – इतर'
];

/* ── PRICING ARITHMETIC (spec §6.3) ──────────────── */
/* Margin and markup are different things and are never interchanged:
     margin = contribution / price      markup = contribution / cost
   Price for a target margin m: cost / (1 − m). Price for a target markup u: cost × (1 + u).
   e.g. cost ₹700: 30% margin → ₹1,000; 30% markup → ₹910 (a 23.08% margin).
   No price is suggested without a positive cost, or when the margin is 100% or more. Amounts round up to the
   rupee for a price (never below the target) and percentages to two decimals. */
export function priceForMargin(cost, marginPct) {
  const c = Number(cost), m = Number(marginPct) / 100;
  if (!(c > 0) || !Number.isFinite(m) || m < 0 || m >= 1) return null;
  return Math.ceil(Math.round(c * 100) / (1 - m) / 100 - 1e-9);
}
export function priceForMarkup(cost, markupPct) {
  const c = Number(cost), u = Number(markupPct) / 100;
  if (!(c > 0) || !Number.isFinite(u) || u < 0) return null;
  return Math.ceil(Math.round(c * 100) * (1 + u) / 100 - 1e-9);
}
export const marginPct = (price, cost) => Number(price) > 0 ? Math.round((price - cost) / price * 10000) / 100 : null;
export const markupPct = (price, cost) => Number(cost) > 0 ? Math.round((price - cost) / cost * 10000) / 100 : null;

/* Per-meal pricing (§6.4, Q-01): each meal has its own guests and rate; totals add in paise. Guests of different
   meals are never added up as people (35 at breakfast and 900 at dinner are not 935 guests). */
export const MEAL_ORDER = ['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'];
/* ── CLIENT EXTRAS (6.2.0, owner 29 Nov 2026) ──
   What the client is charged besides the meals: counter setup, a bhatji package, nadaswaram, thamboolam, single items.
   ev.extras = [{ id, name, charge, qty?, unit?, rate?, amt?, work?, meal?, time?, note? }]
   - charge 'piece': qty × rate (e.g. 300 bags × ₹40); 'fixed': one amount; 'included': part of the package, no charge.
   - work, time, meal and note are what the team needs (4 artists, 2 hours · 7 PM): they never carry a price, and the
     work done is independent of how it is charged.
   Amounts are added in whole paise; the cost of providing an extra stays an ordinary expense. */
export const EXTRA_CHARGES = [['piece', 'Per piece', 'नगानुसार'], ['fixed', 'Fixed amount', 'ठरलेली रक्कम'], ['included', 'Included in the package', 'पॅकेजमध्ये']];
export const EXTRA_LIMITS = { qty: 100000, rate: 10000000, amt: 100000000 };
export function extraAmountP(x) {
  if (!x || x.charge === 'included') return 0;
  if (x.charge === 'piece') return Math.round(Math.round(Number(x.qty) * 100) * toPaise(x.rate) / 100);
  return toPaise(x.amt);
}
export const extrasTotalP = ev => (Array.isArray(ev?.extras) ? ev.extras : []).reduce((s, x) => s + extraAmountP(x), 0);
/* 6.2.2 (owner, 29 Nov 2026: "charge it on top"): a meal served again (e.g. a second dinner, 50 guests at ₹1,000 on
   another date) is charged on top of the main meals when it has guests and a rate, everywhere the bill is worked out:
   the event page, Edit event, extras and quotes. The main service of each meal is priced by the meal plan as before. */
export const repeatServices = ev => ev ? eventServices(ev).services.filter(s => !s.main && s.meal && Number(s.guests) > 0 && Number(s.rate) > 0) : [];
export const repeatTotalP = ev => repeatServices(ev).reduce((t, s) => t + Number(s.guests) * toPaise(s.rate), 0);
// What the event's bill is made of: the priced meals (main and repeated) and the charged extras (the bill itself may differ: it is the owner's)
export function billParts(ev) {
  const mainP = mealPlanTotal(ev?.mealPlan || {}).totalPaise, repeatP = repeatTotalP(ev), extrasP = extrasTotalP(ev);
  return { mealsP: mainP + repeatP, mainP, repeatP, extrasP, totalP: mainP + repeatP + extrasP };
}
/* 6.2.2 (owner: "remember it"): where the bill came from, so it is never guessed from a matching amount.
   'calc' = the app's figure, meals + extras (it follows them); 'agreed' = typed or changed by the owner;
   'quote' = an accepted quote. Older events have none: the app asks once when an extra would change the bill. */
export const BILL_FROM = ['calc', 'agreed', 'quote'];
// '' when the extra can be saved, else what to fix (the money checks are the shared ones: 2 decimals, a size cap)
export function checkExtra(x) {
  const two = v => Number.isFinite(Number(v)) && Math.abs(Number(v) * 100 - Math.round(Number(v) * 100)) < .001;
  if (!String(x?.name || '').trim()) return 'Name the extra';
  if (String(x.name).trim().length > 80) return 'Name: up to 80 letters';
  if (!EXTRA_CHARGES.some(([k]) => k === x.charge)) return 'Choose how it is charged';
  if (x.charge === 'piece') {
    const q = Number(x.qty), r = Number(x.rate);
    if (!(q > 0 && q <= EXTRA_LIMITS.qty && two(q))) return 'Quantity: more than 0, up to 2 decimals';
    if (!(r > 0 && r <= EXTRA_LIMITS.rate && two(r))) return 'Rate: more than 0, up to 2 decimals';
  }
  if (x.charge === 'fixed') { const a = Number(x.amt); if (!(a > 0 && a <= EXTRA_LIMITS.amt && two(a))) return 'Amount: more than 0, up to 2 decimals'; }
  if (x.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)) return 'Time not valid';
  for (const [k, n] of [['unit', 20], ['work', 120], ['note', 300]]) if (x[k] != null && String(x[k]).length > n) return `Too long: ${k}`;
  return '';
}
// The extras offered when adding one: a few common ones (no price assumed), then what was charged on earlier events
// (newest first, with its last rate), so the usual rate fills in and can be changed
export const STARTER_EXTRAS = [
  { name: 'Counter setup', charge: 'fixed' }, { name: 'Bhatji package', charge: 'fixed' }, { name: 'Nadaswaram', charge: 'fixed' },
  { name: 'Thamboolam', charge: 'piece', unit: 'bags' }, { name: 'Decoration', charge: 'fixed' }, { name: 'Welcome drink', charge: 'piece', unit: 'glasses' }];
export function usualExtras(events) {
  const seen = new Map();
  const dated = [...(events || [])].filter(e => Array.isArray(e?.extras)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const e of dated) for (const x of e.extras) {
    const k = String(x.name || '').trim().toLowerCase(); if (!k) continue;
    if (!seen.has(k)) seen.set(k, { name: String(x.name).trim(), charge: x.charge, ...(x.unit ? { unit: x.unit } : {}), ...(x.charge === 'piece' ? { rate: x.rate } : x.charge === 'fixed' ? { amt: x.amt } : {}), ...(x.work ? { work: x.work } : {}), used: 0, last: e.date || '' });
    seen.get(k).used++;
  }
  for (const x of STARTER_EXTRAS) { const k = x.name.toLowerCase(); if (!seen.has(k)) seen.set(k, { ...x, used: 0, starter: true }); }
  return [...seen.values()];
}

export function mealPlanTotal(plan) {
  const lines = MEAL_ORDER.filter(m => plan?.[m]).map(m => {
    const guests = Number(plan[m].guests) || 0, rate = Number(plan[m].rate) || 0;
    return { meal: m, guests, rate, ...(plan[m].menu ? { menu: plan[m].menu } : {}), totalPaise: guests * toPaise(rate) };
  }).filter(l => l.guests > 0 && l.rate > 0);
  const totalPaise = lines.reduce((s, l) => s + l.totalPaise, 0);
  return { lines: lines.map(l => ({ ...l, total: fromPaise(l.totalPaise) })), total: fromPaise(totalPaise), totalPaise };
}

/* Order message versions (G-10, G-26): every different message for an order is kept (`messages`, append-only), each
   with its own communication status: prepared (no phone), opened (WhatsApp opened: not proof it was sent), sent (you
   confirmed you sent it), confirmed (the vendor confirmed it). Opening the same text again adds no version. A message
   is never deleted or rewritten; marking sent/confirmed applies to the latest version only. */
// 6.4.0: messages no longer carry the vendor's name after Namaste. A message saved before with the name is the same
// order: no new version, and its history (text, version, time, status) is kept as it was. WhatsApp gets the name-free
// greeting (openWa). Any other change to the text is still a new version.
export const nameFreeGreeting = t => String(t ?? '').replace(/^Namaste[^!\n]*!/, 'Namaste!');
const sameOrderText = (a, b) => nameFreeGreeting(a) === nameFreeGreeting(b);
export function addOrderMessage(messages, text, opened, at) {
  const list = Array.isArray(messages) ? messages.map(m => ({ ...m })) : [];
  const last = list.at(-1);
  if (last && sameOrderText(last.text, text)) { if (opened) last.openedAt = at; return { messages: list, changed: false }; }
  list.push({ v: list.length + 1, at, text, status: opened ? 'opened' : 'prepared', ...(opened ? { openedAt: at } : {}) });
  return { messages: list, changed: !!last };
}
export function markOrderMessage(messages, status, at) {
  const list = Array.isArray(messages) ? messages.map(m => ({ ...m })) : [];
  if (list.length) Object.assign(list[list.length - 1], { status, [status + 'At']: at });
  return list;
}

// Order states: prepared (saved, not opened), opened (WhatsApp opened: not proof it was sent), sent (you
// confirmed you sent it), confirmed (the vendor confirmed), delivered, cancelled. Older orders are 'sent'.
export const ACTIVE_ORDER = ['prepared', 'opened', 'sent', 'confirmed'];
/* Menu changed after orders were sent (G-11): which active orders' counters had dishes added, removed or moved
   to another meal. Nothing is sent; the orders are only marked for the user to reissue. */
export function menuChangeImpact(before = [], after = [], orders = []) {
  const sig = (dishes, head) => dishes.filter(d => (d.head || '') === head).map(d => `${String(d.name).trim().toLowerCase()}|${d.meal || ''}`).sort().join('\n');
  return orders.filter(o => ACTIVE_ORDER.includes(o.status) && sig(before, o.head) !== sig(after, o.head)).map(o => o.id);
}

/* ── GUEST COUNT / EXTRA PLATES (spec §6.7, G-31–G-34, G-37) ── */
/* Per meal (or the whole event when it has no meals), four figures are kept apart and never merged into `guests`:
   contracted (the guarantee when counting began, kept unchanged), counted (the latest on-site tally; every tally and
   correction is appended, never overwritten), approved (what the client accepted for each extra-plate request; the
   rest of that request is disputed) and billed (approved plates the owner explicitly added to the bill). An extra over
   the contract is only a proposal until approved, and approved plates reach the bill only when the owner adds them.
   A request belongs to the count it was made for; after a new count it is marked as made for an older count, and a
   new extra needs a new request (G-37). Records are append-only. */
export const COUNT_MEALS = ['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'];
/* The counting method agreed with the client before the event (spec §11.5): plates issued, people present and
   billable plates may differ, so the method is part of the terms, not a post-event assumption. */
export const COUNT_METHODS = [
  { id: 'tokens',  en: 'Plate tokens issued',         mr: 'ताट टोकन' },
  { id: 'tally',   en: 'Service-line tally',          mr: 'रांगेत मोजणी' },
  { id: 'gate',    en: 'Gate entry count',            mr: 'प्रवेशद्वारावर मोजणी' },
  { id: 'coupons', en: 'Meal coupons',                mr: 'जेवण कूपन' },
  { id: 'joint',   en: 'Counted jointly with client', mr: 'ग्राहकासोबत मोजणी' },
  { id: 'other',   en: 'Other (see rules)',           mr: 'इतर' }
];
// Agreed = a method is chosen and you have recorded that the client agreed to it
export const countPolicyAgreed = p => !!(p && p.method && p.confirmed);
export const countKey = (ev, meal) => (ev.meals?.length ? meal : 'all');
export function contractedFor(ev, meal) {
  const g = meal !== 'all' && Number(ev.mealPlan?.[meal]?.guests) || 0;
  const rate = meal !== 'all' && Number(ev.mealPlan?.[meal]?.rate) || 0;
  const guests = Number(ev.guests) || 0;
  return { contracted: g || guests, rate: rate || (guests > 0 ? Math.round(toPaise(ev.billing) / guests) / 100 : 0) };
}
export function guestCountStatus(ev, key) {
  const c = ev.guestCounts?.[key];
  if (!c) { const d = contractedFor(ev, key); return { started: false, contracted: d.contracted, rate: d.rate, counted: null, counts: [], extra: 0, requests: [], requested: 0, accepted: 0, disputed: 0, billed: 0, unbilled: 0, unrequested: 0 }; }
  const counts = c.counts || [], last = counts.at(-1) || null;
  const counted = last ? last.n : null;
  const extra = counted == null ? 0 : Math.max(0, counted - c.contracted);
  const requests = (c.requests || []).map(r => {
    const decided = r.status === 'approved';
    const accepted = decided ? r.accepted : 0;
    return { ...r, accepted, disputed: decided ? r.qty - r.accepted : 0, forOlderCount: !!last && r.countAt !== last.at, unbilled: decided && !r.billedAt ? r.accepted : 0 };
  });
  const sum = (k, f = () => true) => requests.filter(f).reduce((s, r) => s + (r[k] || 0), 0);
  const current = requests.filter(r => !r.forOlderCount);
  return { started: true, contracted: c.contracted, rate: c.rate, counted, last, counts, extra, requests,
    requested: sum('qty', r => r.status === 'requested'), accepted: sum('accepted'), disputed: sum('disputed'),
    billed: requests.filter(r => r.billedAt).reduce((s, r) => s + r.accepted, 0), unbilled: sum('unbilled'),
    unrequested: Math.max(0, extra - current.reduce((s, r) => s + r.qty, 0)) };
}

/* ── LABOUR SHEET OVERLAP (spec §9.1, G-14) ── */
/* A contractor's bill entered through the labour sheet already includes its staff and any travel/fee lines. An expense
   typed by hand for the same event and the same item (a labour role, or transport when the sheet has travel) would
   count that cost twice, unless it is genuinely on top of the sheet; then it is kept and marked `additional`.
   Returns the sheet expense that already covers this item, or null. */
export function labourCovers(ev, expenses, cat, head, excludeId = '') {
  const ids = ev?.labour?.expIds; if (!ids) return null;
  // 5.1.0: a worker type can have one expense per contractor ("cat|head|contractor")
  const id = Object.entries(ids).find(([k, v]) => (k === `${cat}|${head}` || k.startsWith(`${cat}|${head}|`)) && v !== excludeId)?.[1]; if (!id) return null;
  return expenses.find(x => x.id === id) || null;
}
// Hand-typed expenses on this event that a sheet saved now would duplicate (not the sheet's own, not marked extra)
export function labourDuplicates(ev, expenses, keys) {
  const sheetIds = new Set(Object.values(ev?.labour?.expIds || {}));
  return expenses.filter(x => x.evId === ev.id && !x.draft && !x.additional && !sheetIds.has(x.id) && keys.includes(`${x.cat}|${x.head}`));
}

/* ── SHARED BILLS (spec §6.2 shared resources, G-13) ── */
/* One bill (e.g. transport ₹8,000 for two events) is entered once and split into parts, one per event. Each part is
   an expense on its event carrying `split: { id, total }`; the parts always add up to the bill, so the cost is counted
   once in every total and the vendor is owed it once. Vendor, item, date and payment are the same on every part. */
export const splitParts = (expenses, splitId) => expenses.filter(x => x.split?.id === splitId);
export function checkSplit(rows, totalRupees) {
  const totalP = toPaise(totalRupees);
  if (rows.length < 1) return 'Add at least one event';
  if (new Set(rows.map(r => r.evId)).size !== rows.length || rows.some(r => !r.evId)) return 'Each event can appear only once';
  if (rows.some(r => !(Number(r.amt) > 0) || Math.abs(Number(r.amt) * 100 - Math.round(Number(r.amt) * 100)) > .001)) return 'Each part needs an amount';
  const sumP = rows.reduce((s, r) => s + toPaise(r.amt), 0);
  if (sumP !== totalP) return `The parts add up to ${fromPaise(sumP)}, not the bill's ${fromPaise(totalP)}`;
  return '';
}
/* ── SUPPLIER BILLS: COMMON STOCK AND BILL NUMBERS (spec §10.1–10.2, scenario I-01, G-07) ── */
/* A bill part can go to common stock (bought for the store, not yet used by any event) instead of an event. It is an
   expense with no event and `stock: true`: the vendor is owed it like any other part, but it is never an event's cost
   until it is moved to an event by changing the split (the bill total never changes). */
export const STOCK = '__stock';
export const isStock = x => !!x?.stock;
export const stockTotal = expenses => sumRupees(expenses.filter(x => x.stock && !x.draft));
const billKey = no => String(no || '').toLowerCase().replace(/[\s\-\/#.]/g, '');
/* The same vendor's bill number recorded on another bill within a year: probably the same bill entered twice.
   Only a warning – bill numbers can repeat across financial years or on informal bills. */
export function duplicateBill(expenses, { id, venId, billNo, date, splitId }) {
  const k = billKey(billNo); if (!k || !venId) return null;
  const t = Date.parse(date);
  return expenses.find(x => x.id !== id && (!splitId || x.split?.id !== splitId) && x.venId === venId && billKey(x.billNo) === k
    && !(Math.abs(Date.parse(x.date) - t) > 365 * 864e5)) || null;
}
/* 5.3.3 (owner's phone, 27 Nov 2026): a new bill whose amount equals what is already recorded from the same vendor
   for the same event (one entry, or two to four entries added together, within 7 days) is probably the same bill
   entered again, e.g. a bill photo filled in after its items were entered one by one. Returns every such combination
   (up to `limit`), each oldest first, so the person can choose the right one. A warning only: the person decides.
   Drafts, order-price estimates and the parts of this entry's own shared bill are skipped. Bills beyond these limits
   (more than 12 nearby entries or 4 parts) are not searched: matching them by hand is a later step. */
export function repeatBills(expenses, { id, venId, evId, amt, date, splitId }, limit = 5) {
  const target = toPaise(amt); if (!venId || !evId || !(target > 0)) return [];
  const t = Date.parse(date), near = x => !(Math.abs(Date.parse(x.date) - t) > 7 * 864e5);
  // Confirmed expenses only: never drafts (bill photos still to fill in) or an order's price estimate (`fromOrder`)
  const pool = expenses.filter(x => x.id !== id && !x.draft && !x.fromOrder && (!splitId || x.split?.id !== splitId) && x.venId === venId && x.evId === evId && near(x) && toPaise(x.amt) > 0)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id.localeCompare(b.id)).slice(0, 12);
  const out = pool.filter(x => toPaise(x.amt) === target).map(x => [x]);
  const pick = (start, left, chosen) => {
    if (out.length >= limit) return;
    if (left === 0 && chosen.length >= 2) { out.push(chosen); return; }
    if (chosen.length === 4 || left <= 0) return;
    for (let i = start; i < pool.length; i++) pick(i + 1, left - toPaise(pool[i].amt), [...chosen, pool[i]]);
  };
  pick(0, target, []);
  return out.slice(0, limit);
}
/* 5.5.0 (owner's requirements): when the automatic check finds nothing (amounts differ, more than 4 entries, more than
   7 days apart), the owner ticks the entries a bill photo covers. These are the confirmed entries from the same vendor
   (with no vendor chosen: for the same event) within 60 days, nearest first; never drafts, order estimates, split
   parts or entries already on another bill photo. */
export function billCandidates(expenses, { id, venId, evId, date }, limit = 30) {
  if (!venId && !evId) return [];
  const t = Date.parse(date) || Date.now(), gap = x => Math.abs((Date.parse(x.date) || t) - t);
  return expenses.filter(x => x.id !== id && !x.draft && !x.fromOrder && !x.billOn && !x.split && toPaise(x.amt) > 0
      && (venId ? x.venId === venId : x.evId === evId) && gap(x) <= 60 * 864e5)
    .sort((a, b) => gap(a) - gap(b) || (b.date || '').localeCompare(a.date || '') || a.id.localeCompare(b.id)).slice(0, limit);
}
// The first match only (kept for callers that need one answer)
export function repeatBill(expenses, bill) { return repeatBills(expenses, bill, 1)[0] || null; }
// Equal parts in paise; the last part takes any leftover paise so the parts add up exactly
export function equalSplit(totalRupees, n) {
  const totalP = toPaise(totalRupees), each = Math.floor(totalP / n);
  return Array.from({ length: n }, (_, i) => fromPaise(i === n - 1 ? totalP - each * (n - 1) : each));
}

/* ── QUOTATIONS (spec §6.1, §6.3–6.6, Q-01, G-03) ── */
/* A quote is a numbered version on the event: meal lines (guests × rate, each meal on its own rate), extra items and
   discounts. A draft can be edited; once sent it is frozen and a change is a new version, so no sent or accepted quote
   is ever overwritten. Amounts are before any applicable GST: tax is not calculated here until the owner's GST rules
   are approved (O-01/O-02). Accepting a version changes nothing by itself: the owner confirms it as the event's bill. */
export const QUOTE_STATUS = { draft: ['Draft', 'मसुदा', 'due'], sent: ['Sent', 'पाठवले', ''], accepted: ['Accepted', 'मान्य', 'pos'], declined: ['Declined', 'नाकारले', 'neg'] };
export function quoteTotal(q) {
  const lines = (q?.lines || []).map(l => {
    const totalP = l.kind === 'meal' ? (Number(l.guests) || 0) * toPaise(l.rate || 0) : l.kind === 'discount' ? -toPaise(l.amt || 0) : toPaise(l.amt || 0);
    return { ...l, totalP, total: fromPaise(totalP) };
  });
  const totalP = lines.reduce((s, l) => s + l.totalP, 0);
  // GST is optional and entirely the owner's: their rate on their chosen taxable amount (no rate is ever assumed)
  const g = q?.gst, gstP = g && Number(g.rate) > 0 ? Math.round(toPaise(g.taxable || 0) * Number(g.rate) / 100) : 0;
  return { lines, totalP, total: fromPaise(totalP), gstP, gst: fromPaise(gstP), grandP: totalP + gstP, grand: fromPaise(totalP + gstP) };
}
/* 6.2.2 (CTO review of #127): the shared check itself refuses what does not add up, whichever screen or backup it
   comes from: an item charged per piece must cost exactly quantity × rate, and no line, rate or total may be beyond
   what a catering quote can be (the same caps as client extras; a whole quote up to ₹100 crore). */
export const QUOTE_LIMITS = { guests: 100000, rate: EXTRA_LIMITS.rate, amt: EXTRA_LIMITS.amt, total: 1e9 };
// A repeated meal's name on a quote, as the event page names it: "Dinner 2 · 11 Dec 2026"
const MEAL_WORD = { breakfast: 'Breakfast', lunch: 'Lunch', hightea: 'High Tea', dinner: 'Dinner', latenight: 'Late Night' };
export function repeatLabel(ev, s) {
  const same = eventServices(ev).services.filter(x => x.meal === s.meal), n = same.findIndex(x => x.id === s.id) + 1, d = s.date || ev.date;
  const dd = /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return `${MEAL_WORD[s.meal] || s.meal}${n > 1 ? ' ' + n : ''}${dd ? ' · ' + dd : ''}`;
}
export function checkQuote(q) {
  const lines = q?.lines || [];
  if (!lines.some(l => l.kind === 'meal' || l.kind === 'item')) return 'Add at least one meal or item';
  for (const l of lines) {
    if (l.kind === 'meal' && !(Number.isSafeInteger(Number(l.guests)) && Number(l.guests) > 0 && Number(l.rate) > 0)) return 'Each meal needs guests and a rate';
    if (l.kind !== 'meal' && !(String(l.label || '').trim() && Number(l.amt) > 0)) return 'Each item or discount needs a name and an amount';
    const perPiece = l.kind === 'item' && l.qty != null && String(l.qty).trim() !== '';
    if (perPiece && !(Number(l.qty) > 0 && Number(l.qty) <= 100000 && Math.abs(Number(l.qty) * 100 - Math.round(Number(l.qty) * 100)) < .001)) return 'Quantity: more than 0, up to 2 decimals';
    if ([l.rate, l.amt].some(v => v != null && v !== '' && Math.abs(Number(v) * 100 - Math.round(Number(v) * 100)) > .001)) return 'Use at most two decimals';
    if (l.kind === 'meal' && Number(l.guests) > QUOTE_LIMITS.guests) return `Guests: up to ${QUOTE_LIMITS.guests.toLocaleString('en-IN')}`;
    if ((l.kind === 'meal' || perPiece) && Number(l.rate) > QUOTE_LIMITS.rate) return 'Rate too large: check it';
    if (l.kind !== 'meal' && Number(l.amt) > QUOTE_LIMITS.amt) return 'Amount too large: check it';
    if (perPiece && !(Number(l.rate) > 0)) return 'An item charged per piece needs its rate';
    if (perPiece && toPaise(l.amt) !== extraAmountP({ charge: 'piece', qty: Number(l.qty), rate: Number(l.rate) })) return `${String(l.label).trim()}: the amount must be quantity × rate`;
  }
  if (quoteTotal(q).totalP > QUOTE_LIMITS.total * 100) return 'The quote total is too large: check the amounts';
  if (new Set(lines.filter(l => l.kind === 'meal').map(l => l.meal + '|' + (l.svc || ''))).size !== lines.filter(l => l.kind === 'meal').length) return 'Each meal can appear only once';
  if (quoteTotal(q).totalP <= 0) return 'The discount is more than the quote';
  if (q.gst) {
    const r = Number(q.gst.rate), tP = toPaise(q.gst.taxable || 0);
    if (!(r > 0 && r <= 100) || Math.abs(r * 100 - Math.round(r * 100)) > .001) return 'Enter the GST % (e.g. 5)';
    if (!(tP > 0)) return 'Enter the amount GST is charged on';
    if (tP > quoteTotal(q).totalP) return 'GST is charged on more than the quote';
  }
  return '';
}
// Quotes can offer the client several options side by side (A, B, C…); each option has its own versions
export const quoteOption = q => q?.option || 'A';
export const quoteOptions = ev => [...new Set((ev.quotes || []).map(quoteOption))].sort();
// The next draft: a revision of the given version (default: the latest), or a new option copied from it,
// or the event's meal plan when there is no quote yet
export function nextQuoteDraft(ev, { from = null, newOption = false } = {}) {
  const qs = ev.quotes || [];
  const last = from || qs.at(-1);
  const option = newOption ? 'ABCDEFGH'.split('').find(l => !quoteOptions(ev).includes(l)) || 'H' : quoteOption(last);
  // A first quote starts from the event's own meals: each with its booked guests, and its rate where one is known (4.28.2)
  const meals = MEAL_ORDER.filter(m => (ev.meals || []).includes(m) || ev.mealPlan?.[m]?.guests > 0);
  const lines = last ? structuredClone(last.lines)
    : [...meals.map(m => { const mp = ev.mealPlan?.[m] || {};
      return { kind: 'meal', meal: m, guests: mp.guests > 0 ? mp.guests : Number(ev.guests) || '', rate: mp.rate > 0 ? mp.rate : '', ...(mp.menu ? { menu: mp.menu } : {}) }; }),
      // 6.2.2: each repeated meal service with guests, as its own line (label e.g. "Dinner · 12 Dec")
      ...eventServices(ev).services.filter(s => !s.main && s.meal && Number(s.guests) > 0).map(s => ({ kind: 'meal', meal: s.meal, svc: s.id, label: repeatLabel(ev, s),
        guests: s.guests, rate: Number(s.rate) > 0 ? s.rate : '', ...(s.template?.id ? { menu: s.template.id } : {}) })),
      // 6.2.0: and the event's charged extras, each as an item (quantity × rate when charged per piece); included ones are not billed
      ...(Array.isArray(ev.extras) ? ev.extras : []).filter(x => x.charge !== 'included').map(x => x.charge === 'piece'
        ? { kind: 'item', xid: x.id, label: x.name, qty: x.qty, rate: x.rate, ...(x.unit ? { unit: x.unit } : {}), amt: extraAmountP(x) / 100 }
        : { kind: 'item', xid: x.id, label: x.name, amt: x.amt })];   // 6.3.2: xid = the extra it came from (two extras may share a name)
  // 6.8.5: a first quote for an event with a bill already set and one meal takes its rate from that bill, when it divides exactly
  if (!last && Number(ev.billing) > 0) {
    const ls = lines.length ? lines : (lines.push({ kind: 'meal', meal: 'dinner', guests: Number(ev.guests) || '', rate: '' }), lines), ms = ls.filter(l => l.kind === 'meal');
    const restP = toPaise(ev.billing) - ls.filter(l => l.kind === 'item').reduce((s, l) => s + toPaise(l.amt), 0);
    if (ms.length === 1 && ms[0].rate === '' && ms[0].guests > 0 && restP > 0 && restP % ms[0].guests === 0) ms[0].rate = restP / ms[0].guests / 100;
  }
  return { v: Math.max(0, ...qs.map(x => x.v)) + 1, status: 'draft', ...(option !== 'A' || newOption ? { option } : {}), lines: lines.length ? lines : [{ kind: 'meal', meal: 'dinner', guests: Number(ev.guests) || '', rate: '' }],
    showRates: last ? last.showRates !== false : true, terms: last?.terms || '', ...(last?.gst ? { gst: { ...last.gst } } : {}),
    ...(latestApproved(ev) ? { annex: latestApproved(ev).id } : last?.annex === 'draft' ? { annex: 'draft' } : {}) };
}
/* 6.8.5: changing a quote the client already accepted. The new version starts from the event as it stands now (its meals,
   guests, extras and the extra plates already billed), with the accepted quote's discounts, terms and GST. */
export function nextRevision(ev, accepted) {
  const fresh = nextQuoteDraft({ ...ev, quotes: [] }), base = nextQuoteDraft(ev, { from: accepted });
  const old = quoteTotal(accepted), mealsP = ls => ls.filter(l => l.kind === 'meal').reduce((s, l) => s + (Number(l.guests) || 0) * toPaise(l.rate || 0), 0);
  // an accepted meal the event no longer prices keeps the quoted line; a line hidden behind no rate is never sent as 0
  const lines = fresh.lines.filter(l => l.kind !== 'meal' || Number(l.rate) > 0);
  const use = lines.some(l => l.kind === 'meal') || !accepted.lines.some(l => l.kind === 'meal') ? lines : [...accepted.lines.filter(l => l.kind === 'meal'), ...lines];
  for (const k of Object.keys(ev.guestCounts || {})) {
    const s = guestCountStatus(ev, k); if (!(s.billed > 0) || !(s.rate > 0)) continue;
    const label = `Extra plates${k === 'all' ? '' : ' · ' + (MEAL_WORD[k] || k)}`, has = use.find(l => l.kind === 'item' && l.label === label);
    if (has && Number(has.qty) >= s.billed) continue;
    const line = { ...(has || { kind: 'item', label }), qty: s.billed, rate: s.rate, amt: s.billed * toPaise(s.rate) / 100 };
    if (has) use[use.indexOf(has)] = line; else use.push(line);
  }
  const all = [...use, ...accepted.lines.filter(l => l.kind === 'discount')].map(l => structuredClone(l));
  const g = accepted.gst, nowP = quoteTotal({ lines: all }).totalP;
  const taxP = !g ? 0 : toPaise(g.taxable) === old.totalP ? nowP : toPaise(g.taxable) === mealsP(accepted.lines) ? mealsP(all) : Math.min(toPaise(g.taxable), nowP);
  return { ...base, lines: all, ...(g ? { gst: { rate: g.rate, taxable: fromPaise(taxP) } } : {}) };
}
/* 6.8.5: the final bill for the client. Its lines always add up to the event's bill: the meals and extras as priced,
   extra plates billed, the accepted quote's discounts, what was agreed at settlement, and (only if something is still
   unexplained) one line for it. A bill agreed as one amount shows as one line. Costs and margins are never in it. */
export function clientBill(ev, cPays) {
  const billP = toPaise(ev.billing || 0), qt = acceptedQuote(ev), rows = [];
  const add = (label, amtP, detail = '') => { if (amtP) rows.push({ label, detail, amtP, amt: fromPaise(amtP) }); };
  for (const m of MEAL_ORDER) { const p = ev.mealPlan?.[m]; if (p?.guests > 0 && p.rate > 0) add(MEAL_WORD[m] || m, p.guests * toPaise(p.rate), `${p.guests} × ${fmtCurrency(p.rate)}`); }
  for (const s of repeatServices(ev)) add(repeatLabel(ev, s), s.guests * toPaise(s.rate), `${s.guests} × ${fmtCurrency(s.rate)}`);
  const meals = rows.length > 0;
  for (const x of ev.extras || []) if (x.charge !== 'included') add(x.name, extraAmountP(x), x.charge === 'piece' ? `${x.qty}${x.unit ? ' ' + x.unit : ''} × ${fmtCurrency(x.rate)}` : '');
  const settled = (ev.billChanges || []).filter(c => SETTLE_KINDS[c.kind]);
  if (meals) {
    for (const k of Object.keys(ev.guestCounts || {})) { const s = guestCountStatus(ev, k), label = `Extra plates${k === 'all' ? '' : ' · ' + (MEAL_WORD[k] || k)}`;
      if (s.billed > 0 && s.rate > 0 && !rows.some(r => r.label === label)) add(label, s.billed * toPaise(s.rate), `${s.billed} × ${fmtCurrency(s.rate)}`); }
    if (qt && ev.billFrom !== 'calc') for (const l of qt.lines) if (l.kind === 'discount') add(l.label || 'Discount', -toPaise(l.amt));
  }
  const sum = () => rows.reduce((s, r) => s + r.amtP, 0);
  const settleP = settled.filter(c => !qt?.acceptedAt || c.at >= qt.acceptedAt).reduce((s, c) => s + toPaise(c.to) - toPaise(c.from), 0);
  if (!meals) { const restP = billP - settleP - sum(); if (restP > 0) rows.unshift({ label: 'Catering, as agreed', detail: Number(ev.guests) > 0 ? `${ev.guests} guests` : '', amtP: restP, amt: fromPaise(restP) }); }
  if (settleP) add('Reduction agreed', settleP);
  const offP = billP - sum(); if (offP) add(offP > 0 ? 'Other charges, as agreed' : 'Adjustment, as agreed', offP);
  const pays = cPays.filter(p => p.evId === ev.id).sort((a, b) => String(a.date).localeCompare(String(b.date)) || (enteredAt(a.id) || 0) - (enteredAt(b.id) || 0));
  const st = settlementStatus(ev, cPays);
  return { rows, showRates: qt ? qt.showRates !== false : true, bill: fromPaise(billP), gst: ev.gst?.amount ? { rate: ev.gst.rate, taxable: ev.gst.taxable, amount: ev.gst.amount } : null,
    total: st.billed, pays, received: st.received, balance: st.outstanding, over: st.over };
}
// 6.8.5: an accepted quote can be changed by accepting a newer version. The earlier one stays exactly as it was (its date
// and proof are history); the newest accepted version is the one the event follows.
export const acceptedQuote = ev => (ev?.quotes || []).filter(x => x.status === 'accepted').reduce((a, x) => !a || x.v > a.v ? x : a, null);
// A sent version is 'replaced' by a later sent/accepted version of the same option, and 'notchosen' once the client
// accepted another option; '' while it is still open
export function quoteSuperseded(ev, q) {
  const qs = ev.quotes || [];
  if (qs.some(o => o.status === 'accepted' && o.v !== q.v && quoteOption(o) !== quoteOption(q))) return 'notchosen';
  return qs.some(o => o.v > q.v && quoteOption(o) === quoteOption(q) && ['sent', 'accepted'].includes(o.status)) ? 'replaced' : '';
}

/* ── GST ON THE EVENT ── */
/* The event's bill is the business's income before GST. GST (from an accepted quote) is added to what the client owes,
   never to income or contribution. */
export const gstPaise = ev => toPaise(ev?.gst?.amount || 0);
/* 6.8.2: when the bill changes after the quote was accepted (extra plates, a new total), its GST changes with it, at
   the rate and on the part of the bill the owner chose in that quote. GST on the whole quote stays on the whole bill;
   GST on a part (say meals only) keeps the same untaxed amount. A discount, waiver or write-off at settlement never
   changes GST by itself (the accountant reviews it), so it is not taken off here either.
   Returns { gst } to save with the new bill, or {} when nothing changes. Events are never changed by just opening them. */
export function gstForBill(ev, to) {
  const g = ev?.gst, toP = toPaise(to || 0), fromP = toPaise(ev?.billing || 0);
  if (!g || !(Number(g.rate) > 0) || !(toP > 0) || toP === fromP) return {};
  const quote = (ev.quotes || []).find(x => x.status === 'accepted' && x.gst && `Quote v${x.v}` === g.from);
  const quoteP = quote ? quoteTotal(quote).totalP : 0, taxedP = toPaise(g.taxable || 0);
  let nextP;
  if (quote ? toPaise(quote.gst.taxable || 0) === quoteP : taxedP === fromP) {
    const waivedP = (ev.billChanges || []).filter(c => SETTLE_KINDS[c.kind] && (!quote?.acceptedAt || c.at >= quote.acceptedAt))
      .reduce((s, c) => s + toPaise(c.from) - toPaise(c.to), 0);
    nextP = toP + waivedP;
  } else if (fromP > 0) nextP = taxedP + toP - fromP;
  else if (quote) nextP = toPaise(quote.gst.taxable || 0) + toP - quoteP;   // the bill was cleared and is set again
  else return {};
  nextP = Math.max(0, nextP);
  return { gst: { ...g, taxable: fromPaise(nextP), amount: fromPaise(Math.round(nextP * Number(g.rate) / 100)) } };
}
// A bill of 0 means "not set yet" (4.28.2): the form refuses 0 and every bill before 4.28.2 was at least ₹1, so a set
// bill is never 0. An event without a bill has no contribution, margin, settlement or payment plan until it is set.
// A bill brought to 0 by a recorded change (a full waiver or write-off at settlement) is a known ₹0 bill: its loss
// counts and its settlement stands. Only a 0 with no such history means "not set" (Codex P2 on #68).
// The current state wins over history: a bill cleared by hand on the event form after that change (billClearedAt) is
// "not set" again, while the waiver itself stays in billChanges for the record (Codex P2 on c00549c).
export const billSet = ev => {
  if (Number(ev?.billing) > 0) return true;
  const last = (ev?.billChanges || []).at(-1);
  if (Number(ev?.billing) !== 0 || !last || Number(last.to) !== 0) return false;
  return !(ev.billClearedAt && Date.parse(ev.billClearedAt) >= Date.parse(last.at || 0));
};
/* One population for money summaries (Home, Reports): contribution, margin and receivables use only events whose bill
   is set. Costs of events without a bill stay recorded and visible, counted apart as "awaiting billing"; their
   payments stay in Received but never reduce what billed events still owe. Pending is added up event by event. Expenses on no event (common stock,
   overheads) count as before. All in paise.
   Unset bill vs complimentary (docs/BILLING_STATES.md): today billing 0 always means "not set". A free event would
   need its own explicit marker (e.g. complimentary: true with billing 0), so the two can be told apart later. */
export function billingSplit(events, expenses, cPays) {
  const unbilled = new Set(events.filter(e => !billSet(e)).map(e => e.id));
  const billed = events.filter(billSet);
  const sumP = (rows, f) => rows.reduce((s, r) => s + toPaise(f(r) || 0), 0);
  const expP = sumP(expenses, x => x.amt);
  const awaitP = sumP(expenses.filter(x => unbilled.has(x.evId)), x => x.amt);
  const billP = sumP(billed, e => e.billing);
  const recP = sumP(cPays, p => p.amt);
  const advP = sumP(cPays.filter(p => unbilled.has(p.evId)), p => p.amt);
  const dueP = billed.reduce((s, e) => s + clientDueP(e), 0);
  const contribP = billP - (expP - awaitP);
  return { billed, unbilled: unbilled.size, billP, expP, awaitP, contribP, recP, advP, dueP,
    // what each billed event still owes, added up: one client's overpayment never cancels another's balance
    pendingP: billed.reduce((s, e) => s + Math.max(0, clientDueP(e) - sumP(cPays.filter(p => p.evId === e.id), p => p.amt)), 0),
    margin: billP > 0 ? Math.round(contribP / billP * 100) : null };
}
// What the client owes in all (bill + recorded GST). Nothing while the bill is not set: GST recorded from an earlier
// quote stays on the event for the record, but is never asked for, reminded about or shown as overdue (4.28.2, Codex P2).
// A bill waived to ₹0 is a known bill, so its GST still counts as before.
export const clientDueP = ev => billSet(ev) ? toPaise(ev?.billing || 0) + gstPaise(ev) : 0;
export const clientDue = ev => fromPaise(clientDueP(ev));

/* ── FINAL SETTLEMENT (spec §6.7, §10.3, G-35) ── */
/* What the client was billed, what they paid, and what is still owed are kept apart. A lower payment never
   changes the bill by itself: the balance stays outstanding (optionally marked disputed) until the owner
   agrees a discount, waiver or write-off. That lowers the bill with a logged reason and is flagged for the
   accountant's tax/document review; receipts are never edited. */
export const SETTLE_KINDS = { discount: ['Discount agreed', 'सवलत'], waiver: ['Waived', 'माफ'], writeoff: ['Written off (will not be paid)', 'बुडीत'] };
export function settlementStatus(ev, cPays) {
  const changes = ev.billChanges || [];
  const billedP = clientDueP(ev), recP = cPays.filter(p => p.evId === ev.id).reduce((s, p) => s + toPaise(p.amt), 0);
  const adjustments = changes.filter(c => SETTLE_KINDS[c.kind]);
  // An unknown bill (not set) owes nothing yet and is never overpaid: its payments are advances (4.28.2)
  const outstandingP = billSet(ev) ? billedP - recP : 0;
  const disputedP = ev.dispute && outstandingP > 0 ? Math.min(toPaise(ev.dispute.amt), outstandingP) : 0;
  return { original: changes.length ? changes[0].from : ev.billing, changes, adjustments,
    adjusted: fromPaise(adjustments.reduce((s, c) => s + toPaise(c.from) - toPaise(c.to), 0)),
    billed: fromPaise(billedP), received: fromPaise(recP), outstanding: fromPaise(Math.max(0, outstandingP)), over: fromPaise(Math.max(0, -outstandingP)),
    disputed: fromPaise(disputedP), taxReview: adjustments.some(c => c.taxReview), gst: fromPaise(gstPaise(ev)) };
}

/* ── CLIENT PAYMENT MILESTONES (spec §11.2, scenario P-01, G-09) ── */
/* A schedule (`payPlan`) splits the bill into milestones: on booking, on a date, N days before the event or N days
   after it; each an amount or a % of the bill. Five figures are kept apart: billed, received, outstanding (billed −
   received), due now (milestones whose time has come, less what is received) and overdue (milestones past their
   date and still unpaid). Payments are applied to milestones in order. A part of the bill not on the schedule is due
   after the event, as for events without a schedule. Outstanding is never shown as overdue just because it is unpaid. */
export const PAY_WHEN = ['booking', 'date', 'before', 'after'];
export function paymentSchedule(ev, cPays, now = today()) {
  const billP = clientDueP(ev);   // instalments are of what the client pays (GST included when recorded)
  const recP = cPays.filter(p => p.evId === ev.id).reduce((s, p) => s + toPaise(p.amt), 0);
  const outstandingP = Math.max(0, billP - recP);
  const plan = Array.isArray(ev.payPlan) ? ev.payPlan : [];
  const out = (o) => ({ ...o, billed: fromPaise(billP), received: fromPaise(recP), outstanding: fromPaise(outstandingP) });
  // Bill not set (e.g. cleared after a plan was made): nothing is due or overdue; a plan is kept, paused (4.28.2)
  if (!billSet(ev)) return { ...out({ scheduled: false, rows: [], dueNow: 0, overdue: 0, unscheduled: 0, overScheduled: 0 }), outstanding: 0, paused: plan.length > 0 };
  if (!plan.length) {   // no schedule: everything is due once the event is over (as before)
    const late = daysSince(ev.date) > 0;
    return out({ scheduled: false, rows: [], dueNow: late ? fromPaise(outstandingP) : 0, overdue: late ? fromPaise(outstandingP) : 0, unscheduled: 0, overScheduled: 0 });
  }
  const dueDateOf = m => m.when === 'booking' ? '' : m.when === 'date' ? m.date : m.when === 'before' ? addDays(ev.date, -(m.days || 0)) : addDays(ev.date, m.days || 0);
  // A % milestone gets round(bill × running %) minus the previous running total, so % milestones never gain or lose a paisa
  let cumPct = 0;
  let rows = plan.map(m => {
    let amtP;
    if (m.pct != null) { const before = Math.round(billP * cumPct / 100); cumPct += Number(m.pct); amtP = m.fixedAmt != null ? toPaise(m.fixedAmt) : Math.round(billP * cumPct / 100) - before; }
    else amtP = toPaise(m.amt);
    return { id: m.id, label: m.label || '', when: m.when, pct: m.pct, fixed: m.pct != null && m.fixedAmt != null, amtP, dueDate: dueDateOf(m) };
  });
  // The bill went down after a % milestone was paid: the open % milestones, last first, give up the difference
  let excessP = rows.reduce((s, r) => s + r.amtP, 0) - billP;
  if (excessP > 0 && rows.some(r => r.fixed)) {
    for (let i = rows.length - 1; i >= 0 && excessP > 0; i--) if (rows[i].pct != null && !rows[i].fixed) { const cut = Math.min(rows[i].amtP, excessP); rows[i].amtP -= cut; excessP -= cut; }
    rows = rows.filter(r => r.amtP > 0 || r.pct == null || r.fixed);
  }
  const plannedP = rows.reduce((s, r) => s + r.amtP, 0);
  if (plannedP < billP) rows.push({ id: '__rest', label: 'Balance', when: 'after', unscheduled: true, amtP: billP - plannedP, dueDate: addDays(ev.date, 1) });
  rows.sort((a, b) => (a.dueDate === '' ? -1 : b.dueDate === '' ? 1 : a.dueDate.localeCompare(b.dueDate)));
  let left = recP, dueP = 0, overP = 0;
  rows = rows.map(r => {
    const paidP = Math.min(left, r.amtP); left -= paidP;
    const restP = r.amtP - paidP;
    // A booking advance is due from booking, but only overdue once the event date has passed (owner's rule, F4)
    const reached = r.dueDate === '' || r.dueDate <= now, past = r.dueDate !== '' ? r.dueDate < now : (ev.date || '') < now;
    if (reached) dueP += restP;
    if (past) overP += restP;
    const state = restP === 0 ? 'paid' : past ? 'overdue' : reached ? 'due' : 'upcoming';
    return { id: r.id, label: r.label, when: r.when, pct: r.pct, fixed: !!r.fixed, unscheduled: !!r.unscheduled, amount: fromPaise(r.amtP), paid: fromPaise(paidP), rest: fromPaise(restP), dueDate: r.dueDate, state };
  });
  return out({ scheduled: true, rows, dueNow: fromPaise(Math.min(dueP, outstandingP)), overdue: fromPaise(Math.min(overP, outstandingP)),
    unscheduled: fromPaise(Math.max(0, billP - plannedP)), overScheduled: fromPaise(Math.max(0, plannedP - billP)) });
}

/* Owner's rule (4.31.17): when the bill changes, a % milestone the client has already paid in full keeps the amount
   it had (stored as `fixedAmt`); the milestones still open are worked out on the new bill, and whatever the change
   leaves over is the balance after the event. Nothing is written unless the bill (what the client pays) changed. */
export function keepPaidMilestones(before, after, cPays) {
  const plan = after?.payPlan;
  if (!before || !Array.isArray(plan) || !plan.some(m => m.pct != null && m.fixedAmt == null && m.id)) return after;
  if (!billSet(before) || clientDueP(before) === clientDueP(after)) return after;
  const paid = new Map(paymentSchedule(before, cPays).rows.filter(r => r.state === 'paid' && r.pct != null && !r.unscheduled && r.id).map(r => [r.id, r.amount]));
  if (!paid.size) return after;
  return { ...after, payPlan: plan.map(m => m.pct != null && m.fixedAmt == null && paid.has(m.id) ? { ...m, fixedAmt: paid.get(m.id) } : m) };
}

/* ── COUNTER PLANNING (spec §5.4, scenarios C-01 / C-02, G-06) ── */
/* Portions for one counter are planned from the guests of the meal it serves, not the event total, times the share
   of guests expected at that counter (take-up). Take-up is the owner's figure for this counter: nothing is assumed,
   and counters' take-ups need not add up to 100% (one guest may visit both chaat and dosa). A vendor minimum lifts the
   proposal (C-02). The ordered quantity stays the owner's choice; what was actually served stays unknown until
   recorded, and is never taken from the order. */
export function counterGuests(ev, head) {
  const meals = [...new Set((ev.dishes || []).filter(d => (d.head || '') === head && d.meal).map(d => d.meal))];
  const g = meals.length === 1 ? Number(ev.mealPlan?.[meals[0]]?.guests) || 0 : 0;
  return g > 0 ? { guests: g, meal: meals[0] } : { guests: Number(ev.guests) || 0, meal: '' };
}
export function counterSuggestion(guests, takeUpPct, minimum = 0) {
  const g = Number(guests) || 0, t = Number(takeUpPct), m = Math.max(0, Math.floor(Number(minimum) || 0));
  if (!(g > 0) || !(t > 0) || t > 100) return null;
  const forecast = Math.ceil(g * t / 100 - 1e-9);
  return { forecast, proposed: Math.max(forecast, m), minimumApplied: m > forecast };
}
// The plan used for this counter at the latest other event, offered as a starting point only
export function lastCounterPlan(events, head, excludeId = '') {
  const e = events.filter(x => x.id !== excludeId && x.counterPlan?.[head]).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  return e ? { ...e.counterPlan[head], from: e.id } : null;
}

/* ── VENUE DETAILS (CD5-VEN-01) ──────────────────── */
/* The occasion (event `type`) and the physical venue (`venueType`) are separate. Venue type and logistics are
   stored as fixed ids, independent of the English/Marathi labels, and only when the user picks them. Nothing
   is inferred from the occasion or the venue name. */
export const VENUE_TYPES = [
  { id: 'hall',       en: 'Banquet / marriage hall', mr: 'हॉल / मंगल कार्यालय' },
  { id: 'lawn',       en: 'Lawn',                    mr: 'लॉन' },
  { id: 'ground',     en: 'Open ground',             mr: 'मैदान' },
  { id: 'residence',  en: 'Residence / house party', mr: 'घर' },
  { id: 'society',    en: 'Society / clubhouse',     mr: 'सोसायटी / क्लबहाऊस' },
  { id: 'hotel',      en: 'Hotel / resort',          mr: 'हॉटेल / रिसॉर्ट' },
  { id: 'office',     en: 'Corporate office',        mr: 'ऑफिस' },
  { id: 'school',     en: 'School / college',        mr: 'शाळा / कॉलेज' },
  { id: 'community',  en: 'Community hall',          mr: 'समाज मंदिर' },
  { id: 'terrace',    en: 'Terrace / rooftop',       mr: 'टेरेस' },
  { id: 'restaurant', en: 'Restaurant / private dining', mr: 'रेस्टॉरंट' },
  { id: 'other',      en: 'Other',                   mr: 'इतर' }
];
export function venueTypeLabel(ev) {
  if (!ev?.venueType) return '';
  if (ev.venueType === 'other') return ev.venueTypeOther || 'Other';
  return VENUE_TYPES.find(v => v.id === ev.venueType)?.en || '';
}

// Optional logistics; a key that is absent means "unknown" (never recorded, never assumed)
export const LOGISTICS = [
  { id: 'kitchen',   en: 'Kitchen',            mr: 'किचन',      opts: [['available', 'Available', 'आहे'], ['temporary', 'Temporary needed', 'तात्पुरते लागेल'], ['none', 'None', 'नाही']] },
  { id: 'gas',       en: 'Cooking at venue',   mr: 'स्वयंपाक',  opts: [['allowed', 'Gas allowed', 'गॅस चालेल'], ['induction', 'Induction only', 'फक्त इंडक्शन'], ['none', 'No cooking', 'स्वयंपाक नाही']] },
  { id: 'power',     en: 'Electricity',        mr: 'वीज',       opts: [['venue', 'Venue provides', 'ठिकाणी आहे'], ['generator', 'Generator required', 'जनरेटर लागेल']] },
  { id: 'water',     en: 'Water',              mr: 'पाणी',      opts: [['venue', 'Venue provides', 'ठिकाणी आहे'], ['arrange', 'Arrange separately', 'वेगळे आणावे']] },
  { id: 'equipment', en: 'Equipment',          mr: 'साहित्य',   opts: [['venue', 'Venue', 'ठिकाणचे'], ['own', 'Own', 'आपले'], ['rental', 'Rental', 'भाड्याचे'], ['mixed', 'Mixed', 'मिश्र']] },
  { id: 'access',    en: 'Parking & loading',  mr: 'पार्किंग',  opts: [['easy', 'Easy', 'सोपे'], ['restricted', 'Restricted', 'अडचणीचे']] },
  { id: 'cover',     en: 'Setting',            mr: 'जागा',      opts: [['indoor', 'Indoor', 'आत'], ['covered', 'Covered outdoor', 'छताखाली बाहेर'], ['open', 'Open air', 'उघड्यावर']] }
];

/* Costing reminders from the logistics recorded for an event (G-41). They are prompts only: nothing is added
   as an expense. `recorded` is true once the event has an expense under the matching item. */
const LOGISTIC_PROMPTS = [
  { key: 'generator', when: l => l.power === 'generator',  en: 'Generator required: add its rent and diesel',          mr: 'जनरेटर लागेल: भाडे व डिझेल नोंदवा', head: 'Generator / Power' },
  { key: 'kitchen', when: l => l.kitchen === 'temporary', en: 'Temporary kitchen: add setup and hired material',      mr: 'तात्पुरते किचन: साहित्य भाडे नोंदवा', head: 'Rented Material – भाड्याचे साहित्य' },
  { key: 'transport', when: l => l.gas === 'none',          en: 'No cooking at the venue: add transport of cooked food', mr: 'ठिकाणी स्वयंपाक नाही: वाहतूक नोंदवा', head: 'Transport – वाहतूक' },
  { key: 'water', when: l => l.water === 'arrange',     en: 'Water to arrange: add tanker or cans',                 mr: 'पाणी आणावे: टँकर नोंदवा', head: 'Water Tanker' },
  { key: 'equipment', when: l => ['rental', 'mixed'].includes(l.equipment), en: 'Hired equipment: add the rental',      mr: 'भाड्याचे साहित्य: भाडे नोंदवा', head: 'Rented Material – भाड्याचे साहित्य' },
  { key: 'access', when: l => l.access === 'restricted', en: 'Restricted parking/loading: allow extra transport or loading', mr: 'पार्किंग अडचण: जास्त वाहतूक/हमाली', head: 'Transport – वाहतूक' }
];
/* Each requirement needs its own expense: one added from a reminder carries that reminder's key (`logi`); an
   expense entered by hand under the same item counts for one reminder only, so one generator bill can never also
   mark the hired equipment as recorded. */
export function logisticsPrompts(ev, expenses) {
  const l = ev?.logistics; if (!l || typeof l !== 'object') return [];
  const mine = expenses.filter(x => x.evId === ev.id && !x.draft && x.cat === 'Operations');
  const active = LOGISTIC_PROMPTS.filter(p => p.when(l));
  const tagged = new Set(mine.filter(x => x.logi).map(x => x.logi));
  const spare = new Map();   // untagged expenses per item, handed out one per reminder
  for (const x of mine) if (!x.logi || !active.some(p => p.key === x.logi)) spare.set(x.head, (spare.get(x.head) || 0) + 1);
  return active.map(p => {
    let recorded = tagged.has(p.key);
    if (!recorded && spare.get(p.head) > 0) { spare.set(p.head, spare.get(p.head) - 1); recorded = true; }
    return { key: p.key, en: p.en, mr: p.mr, cat: 'Operations', head: p.head, recorded };
  });
}

// Repeat venue (G-42): details from the latest other event at the same venue name, to *suggest* only
export function venueSuggestion(events, venue, excludeId = '') {
  const key = String(venue || '').trim().toLowerCase(); if (!key) return null;
  const past = events.filter(e => e.id !== excludeId && String(e.venue || '').trim().toLowerCase() === key && (e.venueType || e.locality || (e.logistics && Object.keys(e.logistics).length)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  if (!past) return null;
  return { from: past.id, date: past.date, venueType: past.venueType || '', venueTypeOther: past.venueTypeOther || '', locality: past.locality || '', logistics: { ...(past.logistics || {}) } };
}

/* Menu packages from the rate card. A slab's rate applies from `min` guests up; below the
   smallest slab the smallest slab's rate is used. The bill stays editable on every event. */
export const MENUS = [
  { id: 'party', name: 'Party Special', slabs: [{ min: 100, rate: 750 }], items: [
    '1 Mocktail, 1 Fruit Juice', '2 Starters', '1 Chaat Counter', 'Any 1 (Paav Bhaji / Puri & Vegetable Gravy)',
    '1 South Indian Live Counter', 'Any 1 Live Counter (Pasta or Chinese or Pizza)', '1 Dessert (Cold / Ice Gola / Kulfi Candy)',
    'Russian Salad / Corn Salad, Papad', 'Water Bottles', 'Mukhwas'] },
  { id: 'standard', name: 'Standard', slabs: [{ min: 101, rate: 600 }], items: [
    '2 Flavoured Drinks', '2 Starters', '2 Veg Preparation', '(Any 1) Puri, Rumali, Phulka, Tawa Paratha', '1 Rice, 1 Dal',
    '1 Basic Sweet', 'Ice Cream (V / S / P)', 'Koshimbir, Papad, Pickle, Chutney', 'Water Bottles', 'Mukhwas'] },
  { id: 'silver', name: 'Silver', slabs: [{ min: 101, rate: 775 }, { min: 301, rate: 675 }], items: [
    '1 Mocktail, 1 Fruit Juice', '2 Starters', '2 Veg Preparation', '(Any 2) Puri, Rumali, Phulka, Tawa Paratha', '1 Rice, 1 Dal',
    '2 Indian Sweet (Basic, Milk)', 'Ice Cream (V / S / P)', 'Green Salad, Papad, Pickle, Chutney', 'Water Bottles', 'Mukhwas'] },
  { id: 'golden', name: 'Golden', slabs: [{ min: 101, rate: 900 }, { min: 301, rate: 800 }], items: [
    '1 Mocktail, 1 Fruit Juice', '2 Starters', '2 Veg Preparation', '(Any 2) Puri, Rumali, Phulka, Tawa Paratha', '1 Rice, 1 Dal',
    '2 Indian Sweet (Basic, Milk)', '(Any 2 Live) 1 Chaat / 2 Chinese / 2 Dakshin', '1 Special Ice Cream',
    'Green Salad, Papad, Pickle, Chutney', 'Water Bottles', 'Mukhwas'] },
  { id: 'platinum', name: 'Platinum', slabs: [{ min: 101, rate: 1100 }, { min: 301, rate: 1000 }], items: [
    '1 Mocktail, 2 Fruit Juice', '3 Starters', '1 Soup Station (Standard)', '3 Veg Preparation',
    '3 Roti (Puri, Rumali, Tawa Paratha, Tandoor Basket)', '2 Rice, 1 Dal', '3 Indian Sweets (1 Basic, 2 Milk)',
    '(Any 3 Live) 2 Chat / 2 Pasta / 2 Wok / 2 Dakshin', 'Sundae Ice Cream', 'Raita, Special Mix Salad, Papad, Pickle, Chutney',
    'Branded Water Bottles', 'Mukhwas Counter'] },
  { id: 'diamond', name: 'Diamond', slabs: [{ min: 101, rate: 1400 }, { min: 301, rate: 1300 }], items: [
    '2 Mocktail, 2 Fruit Juice', '4 Starters or Barbeque', '2 Soup Station (Standard & Special)', '3 Veg Preparation (Live Setup)',
    '3 Roti (Puri, Ulta Tawa Roti, Tandoor Basket)', '2 Rice, 2 Dal', '3 Indian Sweets (1 Basic, 1 Milk, 1 Special)',
    '(Any 4 Live) 2 Chat / 2 Dakshin / 2 Wok / 2 Fusion', '3 Types Ice Cream Parlour', 'Fruit Counter 5 Indian or 3 Dessert Station',
    'Special Salad Counter (5 items), PPC', 'Branded Water Bottles', 'Special Paan / Mukhwas Counter'] },
  // Traditional menus served on banana leaf: 50–150 and 151–300 pax slabs
  { id: 'udupi', leaf: true, name: 'Udupi (Basic)', slabs: [{ min: 50, rate: 700 }, { min: 151, rate: 650 }], items: [
    '1 Mocktail, 1 Fruit Juice', 'Payasa (Kadle Bele / Hesaru Bele)', '1 Dry Veg, 1 Ghasi', '1 Dry Veg, 1 Ghasi', '1 Flavored Rice',
    '1 Plain Rice', 'Tove (Dal), Ghee', 'Saaru (Rasam)', 'Huli (Sambar)', 'Papad', 'Menaskai (Sweet & Sour)',
    'Holige (Puranpoli) or Boondi Laddoo', 'Butter Milk', 'Water Bottles'] },
  { id: 'udupi-special', leaf: true, name: 'Udupi (Special)', slabs: [{ min: 50, rate: 775 }, { min: 151, rate: 725 }], items: [
    '1 Mocktail, 1 Fruit Juice', 'Payasa (Kadle Bele / Hesaru Bele)', 'Salt, Pickle, Chutney, Kosambari', 'Raita', '1 Dry Veg, 1 Ghasi',
    '1 Flavored Rice', '1 Plain Rice', 'Tove (Dal), Ghee', 'Tambuli or Udina Hittu', 'Saaru (Rasam)', 'Huli (Sambar)',
    'Menaskai (Sweet & Sour)', 'Papad, 2 Khara Item', 'Any 2 Basic Sweets', 'Curd & Butter Milk', 'Pan Supari or Beeda',
    'Water Bottles', 'Puri or Chapati (Optional)'] },
  { id: 'onam', leaf: true, name: 'Onam Sadhya', slabs: [{ min: 50, rate: 750 }, { min: 151, rate: 700 }], items: [
    '1 Mocktail, 1 Fruit Juice', 'Salt, Pickle', 'Puli Inji', 'Thair Pachadi, Sweet Pachadi', 'Kalan, Olan', 'Thoran', 'Avial',
    'Erissery or Kootu Curry', 'Banana Cut Chips, Jaggery Chips', 'Plain Rice', 'Sambhar', 'Paruppu, Ghee', 'Rasam', 'Papadam',
    'Pal Ada Payasam or Ada Pradhaman', 'Butter Milk', 'Yellow Banana', 'Water Bottles'] },
  { id: 'tamil', leaf: true, name: 'Tamil (Special)', slabs: [{ min: 50, rate: 750 }, { min: 151, rate: 700 }], items: [
    '1 Mocktail, 1 Fruit Juice', 'Pickle, Chutney', 'Sweet Pachadi, Thair Pachadi', 'Aviyal', 'Vatha Kuzhambu', 'Mor Kulambu', 'Rasam',
    'Kadamba Sambhar', 'Plain Rice, Paruppu, Ghee', 'Appalam', 'Pal Payasam', '1 Sweet Item', '1 Fried Item', '1 Flavored Rice',
    'Curd & Butter Milk', 'Mor Milagai (Curd Chilly)', 'Beeda, Water Bottles'] },
  { id: 'hubli', leaf: true, name: 'Hubli / Dharwad', slabs: [{ min: 50, rate: 750 }, { min: 151, rate: 700 }], items: [
    '1 Mocktail, 1 Fruit Juice', 'Salt, Pickle, Chutney, Kosambari', 'Kayirasa', 'Raita', 'Mudde Palya', 'Palya', 'Rice, Tove, Ghee',
    'Huli (Sambhar)', 'Saaru (Rasam)', '1 Flavored Rice', 'Holige (Puranpoli Gud), Milk, Ghee', 'Mix Bhajiya (Burburi)', 'Payasa',
    'Butter Milk', 'Ambika Appalam', 'Pan Supari, Water Bottles', 'Puri or Chapati (Optional)'] },
  { id: 'gsb', leaf: true, name: 'GSB', slabs: [{ min: 50, rate: 750 }, { min: 151, rate: 700 }], items: [
    '1 Mocktail, 1 Fruit Juice', 'Salt, Pickle, Chutney, Raita', '1 Upkari', '1 Ghasi', 'Fruit Saasam', 'Puri', 'Rice', 'Dali Toy, Ghee',
    'Saaru (Rasam)', 'Fried Papad', '1 Basic Sweet, Laddoo', 'Mix Bhajiya / Fodi', 'Butter Milk', 'Beeda or Mukhwas', 'Water Bottles',
    'Optional: Saat, Boondi Laddoo, Mixture Packet, Kaju Kadi'] },
  { id: 'maharashtrian', leaf: true, name: 'Maharashtrian', slabs: [{ min: 50, rate: 800 }, { min: 151, rate: 750 }], items: [
    '1 Mocktail, 1 Fruit Juice', 'Salt, Pickle, 2 Chutney (Sweet, Spicy)', 'Koshimbir, Papad, Kurdya', 'Any 1 (Mix Bhajya, Vadi)',
    'Any 2 (Puri, Phulka, Bhakri, Vade)', '1 Usal (Gravy Bhaji)', '1 Dry Veg, 1 Kurma / Mix Bhaji', 'Sadha Bhaat', 'Varan, Tup or Amti',
    'Masale Bhaat / Pulav', 'Tomato Saar / Kadhi', '2 Sweet (Basic, Milk)', 'Chaas or Mattha or Solkadhi', 'Water Bottles'] },
  // 5.3.2 (owner's rate card): Breakfast or High-Tea combinations, offered first for breakfast and high tea. Dishes
  // only, editable once chosen; who makes each dish and its diet marks are set per event like any other meal. The card
  // price is only an indicator: it fills a blank price per plate and can be changed.
  { id: 'bf-any1', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Any 1 snack', slabs: [{ min: 1, rate: 90 }], items: [
    'Any 1 (Upma, Kande Pohe, Sabudana Khichdi, Misal Pav)', 'Tea', 'Coffee'] },
  { id: 'bf-upma-pohe', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Upma & Kande Pohe', slabs: [{ min: 1, rate: 120 }], items: [
    'Upma', 'Kande Pohe', 'Tea', 'Coffee'] },
  { id: 'bf-upma-vada', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Upma & Batata Vada', slabs: [{ min: 1, rate: 120 }], items: [
    'Upma', 'Any 1 (Batata Vada, Upwas Snack, Misal Pav)', 'Tea', 'Coffee'] },
  { id: 'bf-upma-idli', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Upma & Idli', slabs: [{ min: 1, rate: 140 }], items: [
    'Upma', 'Idli', 'Chutney', 'Sambhar', 'Tea', 'Coffee'] },
  { id: 'bf-idli-vada', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Idli & Medu Vada', slabs: [{ min: 1, rate: 150 }], items: [
    'Idli', 'Medu Vada', 'Chutney', 'Sambhar', 'Tea', 'Coffee'] },
  { id: 'bf-sheera-dosa', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Sheera & Dosa', slabs: [{ min: 1, rate: 170 }], items: [
    'Pineapple Sheera', 'Any 1 (Assorted Dosa, Idli & Medu Vada)', 'Chutney', 'Sambhar', 'Tea', 'Coffee'] },
  { id: 'bf-jalebi-fafda', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Jalebi & Fafda', slabs: [{ min: 1, rate: 170 }], items: [
    'Jalebi', 'Fafda', 'Papaya Mirchi', 'Khaman Dhokla', 'Bread Butter', 'Tea', 'Coffee'] },
  { id: 'bf-buffet', meals: ['breakfast', 'hightea'], name: 'Breakfast / High Tea – Buffet (4 items)', slabs: [{ min: 1, rate: 250 }], items: [
    'Any 4 breakfast / high-tea items', 'Assorted Cookies', 'Tea', 'Coffee', 'Milk'] },
  // 5.5.0 (owner's requirements): more starting points, dishes only and editable. No price (rate 0): the rate card has
  // none for them, so the price per plate is left for you to fill in; nothing is ever priced by guessing.
  { id: 'latenight', meals: ['latenight'], name: 'Late Night Snacks', slabs: [{ min: 1, rate: 0 }], items: [
    'Pav Bhaji', 'Masala Maggi', 'Hot Soup', 'Cutting Chai', 'Coffee', 'Kulfi'] },
  { id: 'punjabi', meals: ['lunch', 'dinner'], name: 'Punjabi', slabs: [{ min: 1, rate: 0 }], items: [
    'Welcome Drink', 'Green Salad, Onion, Pickle', 'Paneer Butter Masala', 'Dal Makhani', 'Chole', 'Mix Veg', 'Jeera Rice / Veg Pulao',
    'Butter Naan / Tandoori Roti', 'Boondi Raita', 'Papad', 'Gulab Jamun', 'Water Bottles'] },
  { id: 'fasting', name: 'Fasting (Upwas)', slabs: [{ min: 1, rate: 0 }], items: [
    'Sabudana Khichdi', 'Sabudana Vada', 'Upwas Batata Bhaji', 'Bhagar (Vari Rice)', 'Shengdana Amti', 'Rajgira Puri', 'Upwas Chutney',
    'Shrikhand / Basundi', 'Fruit Salad', 'Taak (Buttermilk)'] }
];

/* The menu library: the starter menus above, overridden by your own saved copy of any of them (same id), plus menus
   you created. `hidden` menus drop out of pickers but still resolve for events that use them. */
let SAVED_MENUS = [];
export function setSavedMenus(list) { SAVED_MENUS = Array.isArray(list) ? list : []; }
export function allMenus({ hidden = false } = {}) {
  const saved = new Map(SAVED_MENUS.map(m => [m.id, m]));
  const list = [...MENUS.map(m => saved.has(m.id) ? { ...saved.get(m.id), starter: true } : { ...m, starter: true }), ...SAVED_MENUS.filter(m => !MENUS.some(b => b.id === m.id))];
  return hidden ? list : list.filter(m => !m.hidden);
}
export const isEditedStarter = id => MENUS.some(m => m.id === id) && SAVED_MENUS.some(m => m.id === id);
export function menuById(id) {
  if (!id) return null;
  return SAVED_MENUS.find(m => m.id === id) || MENUS.find(m => m.id === id) || null;
}
/* ── MEAL SERVICES (meal-by-meal menus) ── */
/* A service is one meal served at the event: lunch on the 14th, dinner on the 14th, a second lunch on the 15th.
   The older fields stay the record every screen, backup and older app version uses, and keep their meaning:
   - `dishes` is the one list of dishes. A dish's `meal` says which meal it is for (none = every meal); `svc` names
     the service when a meal has more than one; `id`, `cat` (course), `type` (veg / egg / non-veg) and `diet`
     (restrictions such as Jain) are optional details. An older app version keeps these details when it edits a menu.
   - `meals` and `mealPlan` hold each meal's main service: its guests, rate and library menu.
   `services` (saved only once an event is edited meal by meal) adds what the older fields cannot hold: each
   service's id, its own date (only when it differs from the event date) and time, and for a further service of the
   same meal its own guests, rate and menu. Service ids are not meal names: `svc-<meal>` is only the id a main
   service gets when it is first read from older fields, and later services get new ids.
   A dish whose meal is no longer one of the event's meals is never moved to other meals: it is kept as it is and
   listed as not in any meal until you choose a meal for it. `servicesSig` notes the older fields as this app last
   saved them, so a change made by an older app version can be pointed out. */
export const DISH_CATS = [['starter', 'Starter'], ['soup', 'Soup'], ['salad', 'Salad'], ['snacks', 'Snacks / chaat'], ['main', 'Main course'],
  ['bread', 'Bread'], ['rice', 'Rice'], ['dal', 'Dal'], ['accompaniment', 'Accompaniment'], ['dessert', 'Dessert'], ['beverage', 'Beverage'], ['other', 'Other']];
export const FOOD_TYPES = [['veg', 'Veg'], ['egg', 'Egg'], ['nonveg', 'Non-veg']];
export const DIET_TAGS = [['jain', 'Jain'], ['no_onion_garlic', 'No onion-garlic'], ['vegan', 'Vegan'], ['gluten_free', 'Gluten-free'], ['nut_free', 'Nut-free']];
const VEG_ONLY = ['jain', 'no_onion_garlic', 'vegan'];
/* A dish's details are only ever what you chose; nothing here guesses a type or a diet from the dish name.
   One food type per dish. A course is one of the usual ones or your own (up to 40 characters).
   Jain, no onion-garlic and vegan are restrictions an egg or non-veg dish cannot meet, so they are refused on one;
   a dish with no food type set may carry them (nothing is assumed either way). */
export function dishProblem(d) {
  if (d.cat !== undefined && (typeof d.cat !== 'string' || !d.cat.trim() || d.cat.length > 40)) return 'Course name must be 1–40 characters';
  if (d.type !== undefined && !FOOD_TYPES.some(([k]) => k === d.type)) return 'Choose one food type: veg, egg or non-veg';
  if (d.diet !== undefined && (!Array.isArray(d.diet) || d.diet.some(x => !DIET_TAGS.some(([k]) => k === x)) || new Set(d.diet).size !== d.diet.length)) return 'Unknown diet mark';
  if ((d.diet || []).some(x => VEG_ONLY.includes(x)) && (d.type === 'egg' || d.type === 'nonveg')) return 'Jain, no onion-garlic and vegan cannot be on an egg or non-veg dish';
  return '';
}
function hashText(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0; return h.toString(36); }
export function servicesSig(ev) {
  const plan = Object.fromEntries(MEAL_ORDER.filter(m => ev.mealPlan?.[m]).map(m => [m, [ev.mealPlan[m].guests, ev.mealPlan[m].rate, ev.mealPlan[m].menu || '']]));
  return hashText(JSON.stringify([MEAL_ORDER.filter(m => (ev.meals || []).includes(m)), plan, (ev.dishes || []).map(d => [d.name, d.meal || '', d.head || '', d.svc || ''])]));
}
const activeMeals = ev => MEAL_ORDER.filter(m => (ev?.meals || []).includes(m));
// A dish for a meal the event no longer has (or never had): kept, not served at any meal until you choose one
export const isUnassigned = (ev, d) => !!d.meal && !activeMeals(ev).includes(d.meal);
/* The event's services, each with its dishes (`ref` is the dish's place in ev.dishes; `shared` means served at every
   meal; `preview` means shown from the chosen library menu because the service has no dishes of its own yet, never
   saved). Also the dishes not in any meal, and whether an older app version changed the menu since this app saved it. */
export function eventServices(ev) {
  const meals = activeMeals(ev), stored = Array.isArray(ev?.services) ? ev.services : [];
  // A main service's menu is the meal price's menu; a meal without a price yet keeps its chosen menu with the service
  const mainOf = (m, plan, s) => ({ guests: plan?.guests ?? (m ? 0 : Number(ev.guests) || 0), rate: plan?.rate ?? 0, template: plan?.menu || s?.template?.id || (!m && ev.menu) || '' });
  const when = s => ({ ...(s.date && s.date !== ev.date ? { date: s.date } : {}), ...(s.time ? { time: s.time } : {}) });
  const list = [];
  for (const m of meals.length ? meals : ['']) {
    const own = stored.filter(s => s.meal === m), plan = m ? ev.mealPlan?.[m] : null;
    if (!own.length) list.push({ id: m ? `svc-${m}` : 'svc-all', meal: m, main: true, ...mainOf(m, plan) });
    own.forEach((s, i) => list.push(i === 0 ? { id: s.id, meal: m, main: true, ...when(s), ...mainOf(m, plan, s) }
      : { id: s.id, meal: m, main: false, ...when(s), guests: s.guests || 0, rate: s.rate || 0, template: s.template?.id || '' }));
  }
  const dishes = ev?.dishes || [];
  for (const s of list) {
    const ids = new Set(list.filter(x => x.meal === s.meal).map(x => x.id));
    const mainId = list.find(x => x.meal === s.meal).id;
    s.dishes = [];
    dishes.forEach((d, ref) => {
      if (!d.meal) { s.dishes.push(s.meal ? { ...d, ref, shared: true } : { ...d, ref }); return; }
      if (d.meal !== s.meal) return;
      if ((d.svc && ids.has(d.svc) ? d.svc : mainId) === s.id) s.dishes.push({ ...d, ref });   // unknown service: the meal's main one
    });
    const tpl = s.template ? menuById(s.template) : null;
    s.template = s.template ? { id: s.template, name: tpl?.name || s.template } : null;
    if (tpl?.items?.length && !s.dishes.some(d => !d.shared)) {
      s.dishes = [...tpl.items.map(name => ({ name, head: '', preview: true })), ...s.dishes];
      s.fromTemplate = true;
    }
  }
  const unassigned = dishes.map((d, ref) => ({ ...d, ref })).filter(d => isUnassigned(ev, d));
  return { services: list, unassigned, changedElsewhere: Array.isArray(ev?.services) && !!ev.servicesSig && ev.servicesSig !== servicesSig(ev) };
}
/* Services as edited (each with its dishes, as eventServices gives them) → the fields to save. Main services go to
   meals/mealPlan as before; further services and dates/times go to `services`. Previewed library dishes are not
   saved (the chosen menu is, so they show again). Dishes not in any meal are kept exactly as they were, and so are
   the details of services for a meal the event no longer has. */
export function applyServices(ev, services) {
  const tplOf = (tpl, s) => ({ id: tpl, name: s.template?.name || menuById(tpl)?.name || tpl });
  const mealPlan = {}, dishes = [], seen = new Set(), stored = [];
  const meals = MEAL_ORDER.filter(m => services.some(s => s.meal === m));
  for (const m of [...meals, '']) {
    services.filter(s => s.meal === m).forEach((s, i) => {
      const main = i === 0, tpl = s.template?.id || s.template || '';
      // A meal's guests are kept even before it is priced (rate 0); only priced meals add to the bill
      if (main && m && s.guests > 0) mealPlan[m] = { guests: s.guests, rate: s.rate > 0 ? s.rate : 0, ...(tpl ? { menu: tpl } : {}) };
      stored.push({ id: s.id, meal: m, ...(s.date && s.date !== ev.date ? { date: s.date } : {}), ...(s.time ? { time: s.time } : {}),
        ...(main ? (tpl && !mealPlan[m] ? { template: tplOf(tpl, s) } : {}) : { guests: s.guests || 0, rate: s.rate || 0, ...(tpl ? { template: tplOf(tpl, s) } : {}) }) });
      for (const d of s.dishes || []) {
        if (d.preview) continue;
        const { ref, shared, preview, meal, svc, ...x } = d;
        if (shared || !m) { const k = String(d.name).toLowerCase(); if (!seen.has(k)) { seen.add(k); dishes.push(x); } continue; }
        dishes.push({ ...x, meal: m, ...(main ? {} : { svc: s.id }) });
      }
    });
  }
  const unassigned = (ev.dishes || []).filter(d => d.meal && !meals.includes(d.meal));
  const keptServices = (Array.isArray(ev.services) ? ev.services : []).filter(s => s.meal && !meals.includes(s.meal) && !stored.some(x => x.id === s.id));
  const best = Object.entries(mealPlan).filter(([, v]) => v.menu).sort((a, b) => b[1].guests * b[1].rate - a[1].guests * a[1].rate)[0];
  const noMeal = services.find(s => !s.meal && s.template);
  const out = { meals, mealPlan, dishes: [...dishes, ...unassigned], services: [...stored, ...keptServices],
    ...(best ? { menu: best[1].menu } : noMeal ? { menu: noMeal.template.id || noMeal.template } : {}) };
  out.servicesSig = servicesSig({ ...ev, ...out });
  return out;
}
// After this app saved the older fields (event form, menu sheet): note them as current. Events without services are left as they are.
export function syncServices(record) {
  if (!Array.isArray(record?.services) || record.servicesSig === servicesSig(record)) return record;
  return { ...record, servicesSig: servicesSig(record) };
}

/* ── CLIENT-APPROVED MENU VERSIONS ── */
/* When the client approves the menu, a copy of every meal's menu is kept in `menuApproved` (numbered 1, 2, …), with
   how it was approved (written or verbal) and by whom. A kept version is never changed or removed; a later change to
   the menu is approved as a new version. A copy has only real dishes: a library menu shown but not yet used for a
   meal is listed under `pending`. The kitchen or counter for each dish is kept with it (for vendor orders), never shown
   to the client. Each meal keeps the date it was approved for (its own date, else the event's), so a later
   change of the event date shows as a change. */
const named = d => String(d.name ?? '').trim() !== '';
const snapDish = d => ({ name: d.name, head: d.head || '', ...(d.src ? { src: d.src } : {}), ...(d.cat ? { cat: d.cat } : {}), ...(d.type ? { type: d.type } : {}), ...(d.diet?.length ? { diet: [...d.diet] } : {}) });
export function menuSnapshot(ev) {
  const { services } = eventServices(ev);
  const shared = (services[0]?.dishes || []).filter(d => d.shared && named(d)).map(snapDish);
  return {
    services: services.map(s => ({ id: s.id, meal: s.meal, ...((s.date || ev.date) ? { date: s.date || ev.date } : {}), ...(s.time ? { time: s.time } : {}), guests: s.guests || 0, rate: s.rate || 0,
      ...(s.template ? { template: { id: s.template.id, name: s.template.name } } : {}), dishes: s.dishes.filter(d => !d.shared && !d.preview && named(d)).map(snapDish) })),
    shared,
    pending: services.filter(s => s.fromTemplate).map(s => s.id)
  };
}
export const approvedMenus = ev => Array.isArray(ev?.menuApproved) ? ev.menuApproved : [];
export const latestApproved = ev => approvedMenus(ev).at(-1) || null;
/* What changed between two menu copies (older may be null: everything is new), meal by meal: dishes added and
   removed, a dish's kitchen/counter, diet marks, food type or course changed, and the meal's date, time, guests or rate. `count` is the
   number of differences. */
export function menuDiff(older, newer) {
  const out = [], key = d => String(d.name).trim().toLowerCase();
  const sig = d => JSON.stringify([d.head || '', d.src || '', (d.diet || []).join(), d.type || '', d.cat || '']);
  // Dishes are matched by name; two dishes with the same name (plain Rice and Jain Rice) are matched one by one, an
  // identical one first, so adding, removing or changing either is still seen.
  const sides = (a = [], b = []) => {
    const added = [], removed = [], changed = [], pairs = [], byName = new Map();
    for (const d of a) { const k = key(d); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(d); }
    const rest = [];
    for (const d of b) { const olds = byName.get(key(d)) || [], i = olds.findIndex(o => sig(o) === sig(d));
      if (i >= 0) olds.splice(i, 1); else rest.push(d); }
    for (const d of rest) { const olds = byName.get(key(d)) || []; if (olds.length) pairs.push([olds.shift(), d]); else added.push(d.name); }
    const left = new Set([...byName.values()].flat()); for (const o of a) if (left.has(o)) removed.push(o.name);
    for (const [o, d] of pairs) {
      // Sourcing (kitchen, counter, bought) is internal: listed, but not a change the client approves
      const srcOf = x => x.src || (x.head ? 'counter' : 'kitchen');
      if (srcOf(o) !== srcOf(d)) changed.push({ name: d.name, what: 'source', from: srcOf(o), to: srcOf(d), internal: true });
      else if ((o.head || '') !== (d.head || '')) changed.push({ name: d.name, what: 'counter', from: o.head || '', to: d.head || '', internal: true });
      if ((o.diet || []).join() !== (d.diet || []).join()) changed.push({ name: d.name, what: 'diet', from: (o.diet || []).join(', '), to: (d.diet || []).join(', ') });
      // Food type (veg / egg / non-veg) and course matter to the client: either change needs approval again
      if ((o.type || '') !== (d.type || '')) changed.push({ name: d.name, what: 'type', from: o.type || '', to: d.type || '' });
      if ((o.cat || '') !== (d.cat || '')) changed.push({ name: d.name, what: 'course', from: o.cat || '', to: d.cat || '' }); }
    return { added, removed, changed };
  };
  const olds = new Map((older?.services || []).map(s => [s.id, s])), news = new Map((newer?.services || []).map(s => [s.id, s]));
  for (const s of newer?.services || []) {
    const o = olds.get(s.id), d = sides(o?.dishes, s.dishes), facts = [];
    if (o) for (const k of ['date', 'time', 'guests', 'rate']) if ((o[k] ?? '') !== (s[k] ?? '')) facts.push({ what: k, from: o[k] ?? '', to: s[k] ?? '' });
    if (!o || d.added.length || d.removed.length || d.changed.length || facts.length) out.push({ id: s.id, meal: s.meal, isNew: !o, ...d, facts });
  }
  for (const o of older?.services || []) if (!news.has(o.id)) out.push({ id: o.id, meal: o.meal, gone: true, added: [], removed: o.dishes.map(d => d.name), changed: [], facts: [] });
  const shared = sides(older?.shared, newer?.shared);
  if (shared.added.length || shared.removed.length || shared.changed.length) out.push({ id: '', meal: '', shared: true, ...shared, facts: [] });
  const count = out.reduce((n, x) => n + x.added.length + x.removed.length + x.changed.filter(c => !c.internal).length + x.facts.length + (x.isNew && !x.added.length ? 1 : 0) + (x.gone && !x.removed.length ? 1 : 0), 0);
  return { meals: out, count };
}
// The current menu compared with the last approved version (or with nothing, before any approval)
export function menuSinceApproved(ev) {
  const last = latestApproved(ev), now = menuSnapshot(ev);
  return { last, now, ...menuDiff(last ? { services: last.services, shared: last.shared } : null, now) };
}
// A new approved version to add (the earlier ones are kept exactly as they are)
export function approvedVersion(ev, { by, who = '', at = new Date().toISOString(), id }) {
  const snap = menuSnapshot(ev), n = (latestApproved(ev)?.n || 0) + 1;
  return { id: id || `MA${n}-${Date.now().toString(36)}`, n, at, by, ...(who ? { who } : {}), services: snap.services, shared: snap.shared, ...(snap.pending.length ? { pending: snap.pending } : {}) };
}

// Which menus suit a meal: those marked for it first, then menus not marked for any meal, then the rest
export function menusForMeal(meal) {
  const list = allMenus(), fits = m => (m.meals || []).includes(meal), open = m => !(m.meals || []).length;
  return { suited: list.filter(fits), general: list.filter(m => !fits(m) && open(m)), other: list.filter(m => !fits(m) && !open(m)) };
}
// Turn the slab rows of the editor into clean slabs, lowest guest count first
export function cleanSlabs(rows) {
  return rows.filter(r => r.rate !== '' && r.rate != null).map(r => ({ min: Math.max(0, Math.floor(Number(r.min) || 0)), rate: Math.round(Number(r.rate) * 100) / 100 }))
    .filter(r => r.rate > 0).sort((a, b) => a.min - b.min);
}

// Per-plate rate of a menu for a guest count
export function menuRate(menu, guests) {
  if (!menu) return 0;
  const slabs = [...menu.slabs].sort((a, b) => a.min - b.min);
  let rate = slabs[0].rate;
  for (const s of slabs) if ((Number(guests) || 0) >= s.min) rate = s.rate;
  return rate;
}

export const PAY_MODES =['Cash – रोख','UPI','NEFT','Cheque – चेक','Bank – बँक'];

/* ── ID / DATE ───────────────────────────────────── */
export function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2,6)}`;
}

// Local date, not UTC — toISOString() returns yesterday before 05:30 IST
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// The local calendar day (YYYY-MM-DD) of a saved timestamp. Timestamps are kept in UTC, so cutting the text would give
// the previous day for anything saved before 05:30 in India.
export function localDay(ts) {
  if (typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;   // already a calendar day: keep it as written
  const d = new Date(ts);
  if (isNaN(d)) return String(ts ?? '').slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// The local clock time (HH:MM) of a saved timestamp; '' if it is not a time.
export function localTime(ts) {
  if (typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ts)) return '';   // a calendar day has no time
  const d = new Date(ts);
  return isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// Local date and time for file names: YYYY-MM-DD-HHMM.
export function localStamp(d = new Date()) {
  return `${localDay(d)}-${localTime(d).replace(':', '')}`;
}

export function daysSince(d) {
  if (!d) return 0;
  return Math.floor((new Date(today()) - new Date(d)) / 86400000);
}

/* ── HTML ESCAPING ───────────────────────────────── */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);
}

export function fmtDate(d) {
  if (!d) return '—';
  // A plain YYYY-MM-DD is a calendar day: read it as local, not UTC midnight (which is the day before west of UTC)
  const ymd = typeof d === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  const date = ymd ? new Date(+ymd[1], ymd[2] - 1, +ymd[3]) : new Date(d);
  if (isNaN(date) || (ymd && date.getDate() !== +ymd[3])) return '—';   // 2026-02-31 is not a day
  return date.toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });
}

export function fmtCurrency(n) {
  const v = Number(n || 0);
  // Paise show as two digits (₹2,500.50, not ₹2,500.5); whole rupees stay without decimals
  const a = Math.abs(v), frac = Math.round(a * 100) % 100 !== 0;
  return (v < 0 ? '-₹' : '₹') + a.toLocaleString('en-IN', frac ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 2 });
}

/* ── VALIDATION ──────────────────────────────────── */
export function validate(rules, data) {
  const errors = {};

  for (const [field, checks] of Object.entries(rules)) {
    const val = data[field];

    if (checks.required && (val === undefined || val === null || String(val).trim() === '')) {
      errors[field] = checks.requiredMsg || `${field} is required`;
      continue;
    }

    if (checks.numeric && val !== undefined && val !== '') {
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0 || num > 1e12 || Math.abs(num * 100 - Math.round(num * 100)) > .001) {
        errors[field] = checks.numericMsg || 'Write a number, 0 or more, with up to 2 decimals – योग्य रक्कम लिहा';
        continue;
      }
      if (checks.min !== undefined && num < checks.min) {
        errors[field] = checks.minMsg || `${field} must be at least ${checks.min}`;
        continue;
      }
      if (checks.max !== undefined && num > checks.max) {
        errors[field] = checks.maxMsg || `${field} must be at most ${checks.max}`;
        continue;
      }
      if (checks.integer && !Number.isSafeInteger(num)) {
        errors[field] = `${field} must be a whole number`;
      }
    }

    if (checks.phone && val && val.trim()) {
      const digits = val.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 13) {
        errors[field] = 'Enter a valid mobile number';
      }
    }

    if (checks.date && val) {
      const d = new Date(val);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val) || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== val) {
        errors[field] = 'Enter a valid date';
      }
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export const EVENT_RULES = {
  name:    { required: true, requiredMsg: 'Event name – नाव आवश्यक आहे' },
  date:    { required: true, date: true, requiredMsg: 'Date – दिनांक आवश्यक आहे' },
  venue:   { required: true, requiredMsg: 'Venue – ठिकाण आवश्यक आहे' },
  billing: { numeric: true, min: 1, minMsg: 'Leave it empty if the bill is not known yet – माहीत नसल्यास रिकामे ठेवा' },   // optional (4.28.2): often not known when the event is booked
  budget:  { numeric: true, min: 0 },
  guests:  { numeric: true, integer: true, min: 0 },
  mobile:  { phone: true }
};

export const EXPENSE_RULES = {
  evId: { required: true, requiredMsg: 'Select an event – कार्यक्रम निवडा' },
  amt:  { required: true, numeric: true, min: 1, requiredMsg: 'Amount – रक्कम आवश्यक आहे', minMsg: 'Amount must be > 0' },
  date: { required: true, date: true, requiredMsg: 'Date – दिनांक आवश्यक आहे' }
};

export const PAYMENT_RULES = {
  evId: { required: true, requiredMsg: 'Select an event – कार्यक्रम निवडा' },
  amt:  { required: true, numeric: true, min: 1, requiredMsg: 'Amount – रक्कम आवश्यक आहे', minMsg: 'Amount must be > 0' },
  date: { required: true, date: true, requiredMsg: 'Date – दिनांक आवश्यक आहे' }
};

export const VENDOR_RULES = {
  name:   { required: true, requiredMsg: 'Vendor name – विक्रेत्याचे नाव आवश्यक आहे' },
  phone:  { phone: true }
};

/* A vendor's GSTIN (optional; unregistered vendors have none): 15 characters, typed with or without spaces, in any
   case. Two-digit state code, the business PAN, an entity number, the letter Z, then a check character computed from
   the first 14, so a mistyped character is caught. It is only kept and shown; tax on bills is never changed by it. */
export const normGstin = s => String(s ?? '').toUpperCase().replace(/[\s-]/g, '');
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export function gstinValid(g) {
  if (typeof g !== 'string' || !GSTIN_SHAPE.test(g)) return false;
  const C = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) { const p = C.indexOf(g[i]) * (i % 2 ? 2 : 1); sum += Math.floor(p / 36) + (p % 36); }
  return C[(36 - (sum % 36)) % 36] === g[14];
}

export const VPAY_RULES = {
  venId: { required: true, requiredMsg: 'Select a vendor – विक्रेता निवडा' },
  amt:   { required: true, numeric: true, min: 1, requiredMsg: 'Amount – रक्कम आवश्यक आहे', minMsg: 'Amount must be > 0' },
  date:  { required: true, date: true, requiredMsg: 'Date – दिनांक आवश्यक आहे' }
};

/* ── MONEY IN PAISE ──────────────────────────────── */
// Amounts are stored in rupees (up to two decimals, as validated on import and entry). Totals are added
// in whole paise so they are exact (no 0.1 + 0.2 drift). One rounding rule: half a paisa or more rounds
// away from zero.
export function toPaise(rupees) {
  const n = Number(rupees);
  if (!Number.isFinite(n)) return 0;
  const [whole, frac] = Math.abs(n).toFixed(6).split('.');
  const p = Number(whole) * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
  return n < 0 ? -p : p;
}
export const fromPaise = p => p / 100;
export const sumRupees = (list, get = x => x.amt) => fromPaise(list.reduce((s, x) => s + toPaise(get(x)), 0));

/* ── BUSINESS CALCULATIONS ───────────────────────── */
// When a record was entered, from its own id (`CP_1797879963000_ab12`); 0 when the id does not say (older imports)
export const enteredAt = id => Number(/_(\d{13})_/.exec(String(id || ''))?.[1]) || 0;
/* What the client had paid once `p` was recorded, for its receipt (6.8.2): every payment entered up to then, whatever
   date is written on it, so the newest receipt always agrees with the event page. An older payment's receipt still
   leaves out later ones. Records that do not say when they were entered go by their date, as before. */
export function receivedUpTo(p, cPays) {
  const at = enteredAt(p.id);
  return sumRupees(cPays.filter(x => x.id === p.id || (x.evId === p.evId && (at && enteredAt(x.id) ? enteredAt(x.id) <= at
    : x.date < p.date || (x.date === p.date && x.id <= p.id)))));
}
export function calcEventReceived(eventId, cPays) {
  return sumRupees(cPays.filter(p => p.evId === eventId));
}

// Every recorded expense counts, paid or still on credit: an unpaid bill is a recorded cost (D-4)
export function calcEventExpenses(eventId, expenses) {
  return sumRupees(expenses.filter(x => x.evId === eventId && !x.draft));
}

// `profit` is the event's contribution (bill − its recorded costs), before company overheads
export function calcEventPL(ev, cPays, expenses) {
  const received = calcEventReceived(ev.id, cPays);
  const expTotal = calcEventExpenses(ev.id, expenses);
  const pending  = fromPaise(clientDueP(ev) - toPaise(received));   // GST included; contribution below is not
  const profit   = fromPaise(toPaise(ev.billing) - toPaise(expTotal));
  const margin   = ev.billing > 0 ? Math.round(profit / ev.billing * 100) : 0;
  const pctPaid  = clientDueP(ev) > 0 ? Math.min(100, toPaise(received) / clientDueP(ev) * 100) : 0;
  // Per-plate figures need a guest count; budget figures need an expected cost
  const guests   = eventGuests(ev);   // the meals' own guest numbers when set (4.31.18)
  const budget   = Number(ev.budget) || 0;
  const plates   = eventPlates(ev);   // every meal's plates (6.8.2)
  const perPlate = n => plates ? Math.round(n / plates) : null;
  return {
    received, expTotal, pending, profit, margin, pctPaid,
    guests, plates, billPerPlate: perPlate(ev.billing), costPerPlate: perPlate(expTotal), profitPerPlate: perPlate(profit),
    budget, budgetUsed: budget ? Math.round(expTotal / budget * 100) : null, overBudget: budget ? expTotal - budget : 0
  };
}

/* Cost per plate by category for an event, against its usual: the same categories averaged
   over the other events on the same menu (else the same type) that have guests and costs.
   `costs` is a Map evId → Map cat → amount, built once by the caller. */
export function costByCategory(events, expenses) {
  const costs = new Map();
  for (const x of expenses) {
    if (x.draft) continue;
    if (!costs.has(x.evId)) costs.set(x.evId, new Map());
    const m = costs.get(x.evId);
    m.set(x.cat || 'Other', fromPaise(toPaise(m.get(x.cat || 'Other') || 0) + toPaise(x.amt)));
  }
  return costs;
}

// "Usual" comes only from reconciled events (`done`: their ids), whose costs are known to be complete
export function costVsUsual(ev, events, costs, done = new Set()) {
  const own = eventPlates(ev);
  const mine = costs.get(ev.id);
  if (ev.outsourced || !own || !mine) return null;
  const usable = e => e.id !== ev.id && !e.outsourced && eventPlates(e) > 0 && costs.has(e.id) && done.has(e.id);
  let peers = ev.menu ? events.filter(e => usable(e) && e.menu === ev.menu) : [];
  let basis = peers.length ? 'menu' : 'type';
  if (!peers.length) peers = events.filter(e => usable(e) && e.type === ev.type);
  if (!peers.length) return null;
  const plates = peers.reduce((s, e) => s + eventPlates(e), 0);
  const usual = new Map();
  for (const e of peers) for (const [cat, amt] of costs.get(e.id)) usual.set(cat, (usual.get(cat) || 0) + amt);
  const cats = new Set([...mine.keys(), ...usual.keys()]);
  const rows = [...cats].map(cat => {
    const m = Math.round((mine.get(cat) || 0) / own), u = Math.round((usual.get(cat) || 0) / plates);
    return { cat, mine: m, usual: u, diff: m - u, pct: u ? Math.round((m - u) / u * 100) : null };
  }).sort((a, b) => b.diff - a.diff);
  return { basis, n: peers.length, plates: own, rows };
}

/* Vendor spend per guest: for each vendor and item, what you paid per plate at their latest event against
   their average per plate at earlier events. This is spend per guest, not the vendor's unit price: a
   change of menu, quantity or service also moves it. Reconciled events only (a half-entered event would
   look like a change); outsourced events and events without guests are left out. Flags rises of 8%+. */
export function priceCreep(expenses, events, minPct = 8) {
  const done = reconciledIds(events, expenses);
  const evs = new Map(events.filter(e => eventPlates(e) > 0 && !e.outsourced && done.has(e.id)).map(e => [e.id, e]));
  const sums = new Map();   // venId|head → Map evId → amount
  for (const x of expenses) {
    if (!x.venId || !x.head || !evs.has(x.evId)) continue;
    const k = x.venId + '|' + x.head;
    if (!sums.has(k)) sums.set(k, new Map());
    const m = sums.get(k); m.set(x.evId, (m.get(x.evId) || 0) + (Number(x.amt) || 0));
  }
  const out = [];
  for (const [k, byEv] of sums) {
    const rows = [...byEv].map(([evId, amt]) => ({ ev: evs.get(evId), pp: amt / eventPlates(evs.get(evId)) }))
      .sort((a, b) => a.ev.date.localeCompare(b.ev.date));
    if (rows.length < 2) continue;
    const latest = rows.at(-1), before = rows.slice(0, -1);
    const avg = before.reduce((s, r) => s + r.pp, 0) / before.length;
    const pct = Math.round((latest.pp - avg) / avg * 100);
    if (pct >= minPct) {
      const [venId, head] = k.split('|');
      out.push({ venId, head, latest: Math.round(latest.pp), avg: Math.round(avg), pct, n: before.length, ev: latest.ev });
    }
  }
  return out.sort((a, b) => b.pct - a.pct);
}

/* What a menu has actually cost per plate: reconciled events on that menu with a guest count. Events whose
   costs are still pending would understate the cost (G-22). */
export function menuCostPerPlate(menuId, events, expenses, excludeId = '') {
  const done = reconciledIds(events, expenses);
  const spent = new Map();
  for (const x of expenses) if (!x.draft) spent.set(x.evId, (spent.get(x.evId) || 0) + toPaise(x.amt));
  let guests = 0, cost = 0, n = 0;
  for (const e of events) {
    if (e.menu !== menuId || e.id === excludeId || e.outsourced || !(eventPlates(e) > 0) || !spent.get(e.id) || !done.has(e.id)) continue;
    guests += eventPlates(e); cost += spent.get(e.id); n++;
  }
  return n ? { n, perPlate: Math.round(fromPaise(cost) / guests) } : null;
}

// The vendor orders a bill is for: its order (`order`) and, for one bill covering several orders, the others
// (`alsoOrders`, 5.1.1). An order's own price (`fromOrder`) is an estimate, not a bill (audit of #102, F-01).
export const billOrderIds = x => x.fromOrder ? [] : [x.order, ...(x.alsoOrders || [])].filter(Boolean);

/* Delivered vendor orders and purchases whose bill is not in. Only a bill linked to that order or purchase counts
   (5.1.1, due-diligence finding F-COM-01): any other bill from the same vendor – transport, an older bill entered
   before links existed, a bill for something else – no longer clears it, since nothing says it is this delivery's
   bill. Such an item is marked `toLink` (a bill from that vendor is on the event, not linked to anything): the owner
   links it from the order, or records the bill. One bill can be linked to several orders of its vendor. A purchase
   with no vendor needs its linked bill. An outsourced event's charge was recorded at booking. */
export function deliveredWithoutBill(ev, expenses) {
  if (ev.outsourced) return [];
  const live = expenses.filter(x => !x.draft);
  const linked = new Set(live.flatMap(x => [...billOrderIds(x), x.purchase].filter(Boolean)));
  const unlinkedFrom = new Set(live.filter(x => x.evId === ev.id && x.venId && !x.order && !x.purchase).map(x => x.venId));
  return [...(ev.orders || []).map(o => ({ ...o, kind: 'order' })), ...(ev.purchases || []).map(p => ({ ...p, kind: 'purchase' }))]
    .filter(o => o.status === 'delivered' && !linked.has(o.id))
    .map(o => o.venId && unlinkedFrom.has(o.venId) ? { ...o, toLink: true } : o);
}


/* ── LEARNING FROM YOUR PAST EVENTS (spec §12.1, G-22) ── */
/* Suggestions for an event, worked out each time from your own records – nothing is stored but the "Ignore" choices.
   Only reconciled events count (their costs are known to be complete); each suggestion carries its sources (which
   events, how many, the date range). With fewer than 2 comparable events it says so instead of guessing. */
const median = xs => { const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const normVenue = v => String(v || '').toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').trim();
/* The event's guests for per-plate figures. Once meals are chosen the form asks each meal's guests and no longer
   shows the event's own number, which keeps whatever was typed before (an event first saved for 10 guests, then
   given dinner for 300, still holds 10). So the meals' own guests win when set: the largest meal, as people, not
   plates added across meals. Without meal guests, the event's number as before. (Phone test, 4.31.18) */
export const eventGuests = ev => {
  const plan = ev?.mealPlan || {};
  const meals = Array.isArray(ev?.meals) && ev.meals.length ? ev.meals : Object.keys(plan);
  const own = meals.map(m => Number(plan[m]?.guests) || 0).filter(g => g > 0);
  return own.length ? Math.max(...own) : Number(ev?.guests) || 0;
};
/* The plates an event served, for every per-plate figure (6.8.2, owner 22 Dec 2026): each meal's own guests added up
   (lunch 800 + dinner 500 = 1,300 plates), a meal served again, and extra plates the client approved. How many people
   came is still eventGuests(). Without meal guests, the event's own number as before. */
export const eventPlates = ev => {
  const plan = ev?.mealPlan || {};
  const meals = Array.isArray(ev?.meals) && ev.meals.length ? ev.meals : Object.keys(plan);
  const own = meals.reduce((s, m) => s + (Number(plan[m]?.guests) || 0), 0);
  const base = own || Number(ev?.guests) || 0; if (!base) return 0;
  const again = own ? eventServices(ev).services.filter(s => !s.main && s.meal).reduce((s, x) => s + (Number(x.guests) || 0), 0) : 0;
  const extra = Object.entries(ev.guestCounts || {}).filter(([k]) => ev.meals?.length ? ev.meals.includes(k) : k === 'all')
    .reduce((s, [k]) => s + guestCountStatus(ev, k).accepted, 0);
  return base + again + extra;
};
function sources(list) {
  const ds = list.map(e => e.date).filter(Boolean).sort();
  return { n: list.length, from: ds[0] || '', to: ds.at(-1) || '', ids: list.map(e => e.id), names: [...list].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(e => e.name) };
}
export function pastSuggestions(ev, events, expenses) {
  const done = reconciledIds(events, expenses);
  const pool = events.filter(e => e.id !== ev.id && done.has(e.id) && !e.outsourced);
  const costOf = id => expenses.filter(x => x.evId === id && !x.draft).reduce((s, x) => s + toPaise(x.amt), 0) / 100;
  const out = [], guests = eventGuests(ev), plates = eventPlates(ev);
  // 1–2: comparable events – same menu, else same type; a similar size (half to double the guests)
  const sized = e => { const g = eventGuests(e); return g > 0 && (!guests || (g >= guests / 2 && g <= guests * 2)); };
  let basis = 'menu', comps = ev.menu ? pool.filter(e => e.menu === ev.menu && sized(e)) : [];
  if (comps.length < 2) { basis = 'type'; comps = pool.filter(e => e.type === ev.type && sized(e)); }
  if (comps.length >= 2) {
    const cpp = comps.map(e => costOf(e.id) / eventPlates(e));
    const perPlate = Math.round(median(cpp));
    out.push({ key: 'cost', kind: 'cost', basis, perPlate, total: plates ? perPlate * plates : 0, src: sources(comps) });
    // The selling price learns only from events sold at their price: a bill lowered at settlement by a waiver, an
    // agreed discount or a write-off is not what the event sells for (owner's rule, 19 Nov audit). Their costs above
    // still count. A discount written into the quote is part of the agreed price, so that event still counts.
    const sold = comps.filter(e => !(e.billChanges || []).some(c => SETTLE_KINDS[c.kind]));
    if (sold.length >= 2) {
      const bpp = sold.map(e => Number(e.billing) / eventPlates(e));
      const margins = sold.filter(e => e.billing > 0).map(e => (e.billing - costOf(e.id)) / e.billing * 100);
      out.push({ key: 'price', kind: 'price', basis, perPlate: Math.round(median(bpp)), margin: margins.length ? Math.round(median(margins)) : null, src: sources(sold) });
    }
  } else out.push({ key: 'cost', kind: 'insufficient', basis: ev.menu ? 'menu' : 'type', n: comps.length });
  // 3: who usually does each counter on this event, and what they charged per plate ordered
  const heads = [...new Set([...(ev.dishes || []).map(d => d.head), ...(ev.orders || []).map(o => o.head)].filter(Boolean))];
  for (const h of heads) {
    const uses = new Map();
    // A vendor's bills for one counter on one event are added up before dividing by the plates: two bills of ₹6,000
    // and ₹4,000 for 100 plates are ₹100 a plate, not ₹50 (19 Nov audit).
    for (const e of pool) {
      const billed = new Map();
      for (const x of expenses) if (x.evId === e.id && x.head === h && x.venId && !x.draft) billed.set(x.venId, (billed.get(x.venId) || 0) + toPaise(x.amt));
      for (const [venId, amtP] of billed) {
        const plates = (e.orders || []).filter(o => o.head === h && o.venId === venId && o.status !== 'cancelled').reduce((s, o) => s + (Number(o.plates) || 0), 0);
        const u = uses.get(venId) || { venId, events: new Map(), rates: [] };
        u.events.set(e.id, e); if (plates > 0) u.rates.push(amtP / 100 / plates); uses.set(venId, u);
      }
    }
    const best = [...uses.values()].sort((a, b) => b.events.size - a.events.size || [...b.events.values()].map(e => e.date).sort().at(-1).localeCompare([...a.events.values()].map(e => e.date).sort().at(-1)))[0];
    if (best) out.push({ key: 'counter:' + h, kind: 'counter', head: h, venId: best.venId, perPlate: best.rates.length ? Math.round(median(best.rates)) : null, src: sources([...best.events.values()]) });
  }
  // 4: labour rates by role, the most recent reconciled rate (with how many events used that role)
  const roles = new Map();
  for (const e of [...pool].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) for (const r of e.labour?.rows || []) {
    if (!r.role || !(Number(r.rate) > 0)) continue;
    const x = roles.get(r.role) || { role: r.role, events: [] }; x.rate = Number(r.rate); x.events.push(e); roles.set(r.role, x);
  }
  if (roles.size) out.push({ key: 'labour', kind: 'labour', roles: [...roles.values()].map(x => ({ role: x.role, rate: x.rate, n: x.events.length, last: x.events.at(-1).date })), src: sources([...new Map([...roles.values()].flatMap(x => x.events).map(e => [e.id, e])).values()]) });
  // 5: charges at the same venue before (generator, cleaning, royalty…)
  const v = normVenue(ev.venue), same = v ? pool.filter(e => normVenue(e.venue) === v) : [];
  if (same.length) {
    const byHead = new Map();
    for (const e of same) for (const x of expenses) if (x.evId === e.id && !x.draft && (x.logi || x.cat === 'Operations')) {
      const k = x.head || x.cat, a = byHead.get(k) || { head: k, amts: [], events: new Set() }; a.amts.push(Number(x.amt)); a.events.add(e.id); byHead.set(k, a); }
    if (byHead.size) out.push({ key: 'venue', kind: 'venue', charges: [...byHead.values()].map(a => ({ head: a.head, amt: Math.round(median(a.amts)), n: a.events.size })), src: sources(same) });
  }
  const hidden = new Set(ev.hiddenTips || []);
  return out.filter(s => !hidden.has(s.key));
}

/* ── BOOKS CHECK (spec §10, Phase 4 exit gate) ── */
/* The owner's one-look check that the money adds up, all time: every bill rupee sits on exactly one event or in
   common stock; every shared bill's parts add up to it; what vendors are owed and what clients owe, with
   advances, credit notes, agreed reductions and disputes shown apart (never netted away). */
export function booksCheck(events, expenses, cPays, vPays) {
  const P = x => toPaise(x || 0), evIds = new Set(events.map(e => e.id)), real = expenses.filter(x => !x.draft);
  const spentP = real.reduce((s, x) => s + P(x.amt), 0);
  const eventP = real.filter(x => evIds.has(x.evId)).reduce((s, x) => s + P(x.amt), 0);
  const stockP = real.filter(x => x.stock).reduce((s, x) => s + P(x.amt), 0);
  const groups = new Map();
  for (const x of real) if (x.split) { const g = groups.get(x.split.id) || { total: P(x.split.total), sum: 0 }; g.sum += P(x.amt); groups.set(x.split.id, g); }
  const badSplits = [...groups.values()].filter(g => g.sum !== g.total).length;
  let owedP = 0, advanceP = 0;
  for (const venId of new Set([...real.filter(x => x.venId).map(x => x.venId), ...vPays.map(p => p.venId)])) {
    const b = P(calcVendorBalance(venId, real, vPays).balance); if (b > 0) owedP += b; else advanceP -= b;
  }
  const creditNotesP = vPays.filter(p => p.kind === 'credit').reduce((s, p) => s + P(p.amt), 0);
  let receivableP = 0, overP = 0, disputedP = 0, adjustedP = 0;
  for (const e of events) { const st = settlementStatus(e, cPays); receivableP += P(st.outstanding); overP += P(st.over); disputedP += P(st.disputed); adjustedP += P(st.adjusted); }
  const unbilled = events.reduce((n, e) => n + deliveredWithoutBill(e, real).length, 0);
  const f = fromPaise;
  return { spent: f(spentP), eventCosts: f(eventP), stock: f(stockP), unplaced: f(spentP - eventP - stockP), splits: groups.size, badSplits,
    owed: f(owedP), advance: f(advanceP), creditNotes: f(creditNotesP), receivable: f(receivableP), overReceived: f(overP), disputed: f(disputedP), adjusted: f(adjustedP), unbilled,
    ok: spentP === eventP + stockP && !badSplits };
}

/* ── RECONCILIATION (D-4, P1-B) ──────────────────── */
/* Two separate things:
   - Operational status, from the date only: upcoming, today or held. Never stored.
   - Financial reconciliation, stored on the event as `recon` when the owner confirms that every cost is in
     (the checks below). Until then the event's contribution is provisional. `recon` keeps a snapshot of
     everything that decides the contribution: each cost (id and paise), the bill and the guest count. If any
     of them changes afterwards, the event is "reopened": provisional again, with what changed shown, and
     nothing rewritten. Each reconcile and reopen is appended to `reconHistory`, which is never edited.
   Paid or unpaid makes no difference: an unpaid bill is a recorded cost. Old events have no `recon` and are
   simply pending; no existing record is changed. */
export const RECON_CHECKS = [
  { id: 'bills',  en: 'All supplier and vendor bills for this event are entered, paid or not', mr: 'या कार्यक्रमाची सर्व विक्रेता बिले नोंदवली (भरलेली असो वा नसो)' },
  { id: 'shared', en: 'Shared purchases (stock or one bill for several events) have this event’s share entered', mr: 'एकत्र खरेदीचा (साठा / अनेक कार्यक्रमांचे एक बिल) या कार्यक्रमाचा वाटा नोंदवला' },
  { id: 'final',  en: 'Final guest count, extra plates and bill adjustments with the client are entered', mr: 'अंतिम पाहुणे, जास्त ताटे व ग्राहकाशी बिलातील बदल नोंदवले' }
];

export function eventStage(ev) {
  const d = daysSince(ev.date);
  return d < 0 ? 'upcoming' : d === 0 ? 'today' : 'held';
}

function costRows(evId, expenses) { return expenses.filter(x => x.evId === evId && !x.draft); }
const fnv = keys => { let h = 2166136261; for (const ch of keys.join('|')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
function snapshotOf(ev, rows, lab = labourSummary(ev, rows)) {
  // sig: each cost's id and amount (reconciliations made by 4.2–4.4 hold only this one)
  // sig2: also its vendor, category and item, so a cost moved to another vendor or item with the same amount is caught
  // labSig (v6.5.0 Stage 4): what the labour cost check rested on (each item and the decision that resolved it), so a
  // changed labour decision reopens the event even when no amount changed. Only events with a labour plan or orders.
  const labSig = lab.sig;
  return { n: rows.length, costPaise: rows.reduce((s, x) => s + toPaise(x.amt), 0),
    sig: fnv(rows.map(x => `${x.id}:${toPaise(x.amt)}`).sort()),
    sig2: fnv(rows.map(x => `${x.id}:${toPaise(x.amt)}:${x.venId || ''}:${x.cat || ''}:${x.head || ''}`).sort()),
    billPaise: toPaise(ev.billing), guests: Number(ev.guests) || 0, ...(labSig ? { labSig } : {}) };
}
export function reconSnapshot(ev, expenses) { return snapshotOf(ev, costRows(ev.id, expenses)); }

function compare(ev, snap, lab) {
  const r = ev.recon;
  if (!r || typeof r !== 'object') return { state: 'pending', changes: [] };
  const changes = [];
  /* v6.5.0 Stage 4: labour cost completeness. A labour item open again (a late bill expected, a stale decision, a package
     that stopped counting, attendance not recorded) or a changed labour decision makes the event "changed after
     reconciling", whatever the amounts. A reconciliation from before Stage 4 has no labSig: only open items count. */
  if (lab.blockers.length || (r.labSig !== undefined && (snap.labSig || '') !== r.labSig)) changes.push({ what: 'labour' });
  if (snap.sig !== r.sig || snap.n !== r.n || snap.costPaise !== r.costPaise) changes.push({ what: 'costs', from: fromPaise(r.costPaise || 0), to: fromPaise(snap.costPaise) });
  else if (r.sig2 && snap.sig2 !== r.sig2) changes.push({ what: 'details' });   // same amounts, but a vendor, category or item changed
  if (snap.billPaise !== r.billPaise) changes.push({ what: 'bill', from: fromPaise(r.billPaise || 0), to: fromPaise(snap.billPaise) });
  if (snap.guests !== r.guests) changes.push({ what: 'guests', from: r.guests || 0, to: snap.guests });
  return changes.length ? { state: 'reopened', changes, at: r.at } : { state: 'reconciled', changes, at: r.at };
}
// { state: 'pending' | 'reconciled' | 'reopened', changes: [{ what: 'costs'|'bill'|'guests', from, to }], at }
export function reconStatus(ev, expenses) { const rows = costRows(ev.id, expenses), lab = labourSummary(ev, rows); return compare(ev, snapshotOf(ev, rows, lab), lab); }

export function reconciledIds(events, expenses) {
  const by = new Map();
  for (const x of expenses) { if (x.draft) continue; if (!by.has(x.evId)) by.set(x.evId, []); by.get(x.evId).push(x); }
  // Only reconciled events with no open labour item feed usual costs, cost checklists, benchmarks and quote suggestions
  return new Set(events.filter(e => { if (!e.recon) return false; const rows = by.get(e.id) || [], lab = labourSummary(e, rows); return compare(e, snapshotOf(e, rows, lab), lab).state === 'reconciled'; }).map(e => e.id));
}

// What stops an event being reconciled right now (shown in the checklist; the ticks are the owner's to give)
export function reconBlockers(ev, expenses, drafts = []) {
  const out = [];
  if (!billSet(ev)) out.push({ en: 'The bill is not set yet', mr: 'बिल अजून ठरलेले नाही' });
  if (eventStage(ev) === 'upcoming') out.push({ en: 'The event has not happened yet', mr: 'कार्यक्रम अजून झालेला नाही' });
  if (!costRows(ev.id, expenses).length) out.push({ en: 'No costs are recorded for this event', mr: 'या कार्यक्रमाचा खर्च नोंदवलेला नाही' });
  // v6.5.0 Stage 4: an event with a labour plan or orders waits for its labour cost check (an unpaid recorded bill never does)
  out.push(...labourBlockers(ev, costRows(ev.id, expenses)));
  const open = drafts.filter(d => d.evId === ev.id).length;
  if (open) out.push({ en: `${open} bill photo${open > 1 ? 's' : ''} for this event still to be filled in`, mr: `या कार्यक्रमाची ${open} बिले भरायची बाकी` });
  const all = deliveredWithoutBill(ev, expenses), toLink = all.filter(o => o.toLink);
  const missing = all.filter(o => !o.toLink), unbilled = missing.length, buys = missing.filter(o => o.kind === 'purchase').length;
  // A bill from that vendor is on the event but not linked to the delivery: the owner says which delivery it is for (F-COM-01)
  if (toLink.length) { const n = toLink.length, what = toLink.some(o => o.kind === 'purchase') ? 'order or purchase' : 'order';
    out.push({ en: `${n} delivered ${what}${n > 1 ? 's need their bills' : ' needs its bill'} linked: a bill from that vendor is on this event but not linked to it`, mr: `${n} आलेल्या ऑर्डरचे बिल जोडायचे बाकी` }); }
  if (unbilled) out.push(buys
    ? { en: `${unbilled} delivered order${unbilled > 1 ? 's or purchases have' : ' or purchase has'} no bill recorded yet`, mr: `${unbilled} आलेल्या ऑर्डर / खरेदीचे बिल नोंदवले नाही` }
    : { en: `${unbilled} delivered order${unbilled > 1 ? 's have' : ' has'} no bill from that vendor yet`, mr: `${unbilled} आलेल्या ऑर्डरचे बिल नोंदवले नाही` });
  return out;
}

// The record fields to save when the owner reconciles: a new snapshot, and the history with this entry added
export function reconcileFields(ev, expenses, checks, at = new Date().toISOString()) {
  const rows = costRows(ev.id, expenses), lab = labourSummary(ev, rows), snap = snapshotOf(ev, rows, lab);
  const prior = compare(ev, snap, lab);
  const history = Array.isArray(ev.reconHistory) ? [...ev.reconHistory] : [];
  if (prior.state === 'reopened') history.push({ action: 'reopened', at, since: prior.at, changes: prior.changes });
  history.push({ action: 'reconciled', at, checks: [...checks], costPaise: snap.costPaise, billPaise: snap.billPaise, guests: snap.guests });
  return { recon: { at, checks: [...checks], ...snap }, reconHistory: history };
}

// The owner reopens a reconciled event by hand (e.g. a late bill is expected): the snapshot is removed, the history kept
export function reopenFields(ev, reason = 'manual', at = new Date().toISOString()) {
  const history = Array.isArray(ev.reconHistory) ? [...ev.reconHistory] : [];
  history.push({ action: 'reopened', at, since: ev.recon?.at || '', reason });
  return { recon: null, reconHistory: history };
}

/* Usual costs for an event, taken from the latest other event with costs on the same menu
   (else of the same type): one line per item, with what it cost there and whether this
   event has it recorded yet. Catches costs that were forgotten. */
export function costChecklist(ev, events, expenses) {
  if (ev.outsourced) return null;
  const norm = v => String(v || '').split(' – ')[0].trim().toLowerCase();
  // The reference is the latest *reconciled* event: its costs are known to be complete
  const done = reconciledIds(events, expenses);
  const others = events.filter(e => e.id !== ev.id && !e.outsourced && done.has(e.id)).sort((a, b) => b.date.localeCompare(a.date));
  const ref = (ev.menu && others.find(e => e.menu === ev.menu)) || others.find(e => e.type === ev.type);
  if (!ref) return null;
  const items = new Map();
  // A retired item counts as its successor (5.2.2); "Ice + Milk" stays one line, done once either Milk & Dairy or Ice is in
  for (const x of expenses.filter(x => x.evId === ref.id).sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
    const head = headNow(x.head), key = norm(head || x.cat);
    const it = items.get(key) || { cat: catNow(x.cat, x.head), head, amt: 0, venId: '', ...(RETIRED_HEADS[x.head]?.split ? { split: RETIRED_HEADS[x.head].split } : {}) };
    it.amt += Number(x.amt) || 0;
    if (x.venId) it.venId = x.venId;
    items.set(key, it);
  }
  const mine = new Map();
  for (const x of expenses.filter(x => x.evId === ev.id)) {
    const key = norm(headNow(x.head) || x.cat);
    mine.set(key, (mine.get(key) || 0) + (Number(x.amt) || 0));
  }
  const doneFor = (key, it) => (mine.get(key) || 0) + (it.split || []).reduce((s, h) => s + (mine.get(norm(h)) || 0), 0);
  const list = [...items].map(([key, it]) => ({ ...it, done: doneFor(key, it) }))
    .sort((a, b) => (!!a.done - !!b.done) || (b.amt - a.amt));
  return { ref, list, missing: list.filter(i => !i.done).length };
}

/* 5.3.3 (owner, 26 Nov 2026): what makes an event's costs look incomplete, so it is not called finished or
   profitable too early. Warnings only (a cost may genuinely not have been spent); nothing here changes an amount.
   - usual costs from the last similar reconciled event not recorded here (costChecklist);
   - no labour cost at all on an event we cater ourselves;
   - labour lines with no rate yet and no labour bill total. */
/* A labour line with no charge yet (review of #121): a shift or extra line needs its rate; a cooking assignment by
   order counts once it has an agreed or a final charge. One rule for the cost warnings, Pending work and the report. */
export const labourUnpriced = r => r?.job === true ? !(Number(r.rate) > 0 || Number(r.final) > 0) : !(Number(r?.rate) > 0);
export function costGaps(ev, events, expenses) {
  if (!ev || ev.outsourced) return [];
  const out = [], mine = expenses.filter(x => x.evId === ev.id);
  const cl = costChecklist(ev, events, expenses);
  const usual = cl ? cl.list.filter(i => !i.done) : [];
  if (usual.length) {
    const names = usual.map(i => String(i.head || i.cat).split(' – ')[0]);
    out.push({ kind: 'usual', n: usual.length,
      en: `${usual.length} usual cost${usual.length > 1 ? 's' : ''} not recorded (from ${cl.ref.name}): ${names.join(', ')}`,
      mr: `${usual.length} नेहमीचे खर्च नोंदवले नाहीत: ${names.join(', ')}` });
  }
  const labourMissing = !mine.some(x => x.cat === 'Labour') && !usual.some(i => i.cat === 'Labour');
  if (labourMissing) out.push({ kind: 'labour', n: 1, en: 'No labour cost recorded', mr: 'मजुरीचा खर्च नोंदवलेला नाही' });
  // v6.5.0 Stage 4: with a labour plan or orders, the labour cost check decides about rates (a valid package or an explained
  // "No charge" resolves a line); this older warning stays for quick sheets only
  const rows = labourSummary(ev, mine).applies ? [] : ev.labour?.rows || [], noRate = rows.filter(labourUnpriced).length;
  if (noRate && !(Number(ev.labour?.billTotal) > 0)) out.push({ kind: 'rates', n: noRate,
    en: `${noRate} labour line${noRate > 1 ? 's have' : ' has'} no rate yet`, mr: `${noRate} मजूर ओळींचा दर बाकी` });
  return out;
}

/* ── PENDING WORK (5.6.0, owner's requirements: Today's work) ──
   The actions still open that Home did not list yet, from the records as they are; nothing is stored. Each item:
   kind, count, the events concerned (soonest or oldest first) and plain words. Deliveries, bill photos, payments,
   collections, missing costs and backups keep their own Home cards; these complete them. Reusable for v6 voice. */
export function pendingWork(events, expenses, now = today()) {
  const byEv = new Map(); for (const x of expenses) { if (!byEv.has(x.evId)) byEv.set(x.evId, []); byEv.get(x.evId).push(x); }
  const labMemo = new Map(), labOf = e => labMemo.get(e.id) || labMemo.set(e.id, labourSummary(e, (byEv.get(e.id) || []).filter(x => !x.draft))).get(e.id);
  const out = [], name = e => e.name, up = events.filter(e => e.date >= now).sort((a, b) => a.date.localeCompare(b.date));
  const past = events.filter(e => e.date < now).sort((a, b) => a.date.localeCompare(b.date));
  const add = (kind, list, n, en, mr) => { if (n) out.push({ kind, n, evIds: list.map(e => e.id), names: list.map(name), en, mr }); };
  // Cooking assignments not yet confirmed by the contractor, for coming events
  const cooks = up.filter(e => (e.labour?.rows || []).some(r => r.job === true && jobStage(r) === 'requested'));
  const nc = cooks.reduce((s, e) => s + e.labour.rows.filter(r => r.job === true && jobStage(r) === 'requested').length, 0);
  add('cooks', cooks, nc, `${nc} cooking job${nc > 1 ? 's' : ''} to confirm`, `${nc} आचारी काम पक्के करायचे`);
  // Supplier orders and purchases sent or prepared but not confirmed, for coming events
  const open = e => [...(e.orders || []), ...(e.purchases || [])].filter(o => ['prepared', 'opened', 'sent'].includes(o.status));
  const ords = up.filter(e => !e.outsourced && open(e).length), no = ords.reduce((s, e) => s + open(e).length, 0);
  add('orders', ords, no, `${no} supplier order${no > 1 ? 's' : ''} to confirm`, `${no} ऑर्डर पक्क्या करायच्या`);
  // Labour lines of past events with no rate (and no contractor's bill total) — their cost is not counted yet
  const noRate = e => labOf(e).applies ? 0 : (e.labour?.rows || []).filter(labourUnpriced).length;   // Stage 4: checked below instead
  const lab = past.filter(e => !(Number(e.labour?.billTotal) > 0) && noRate(e)), nl = lab.reduce((s, e) => s + noRate(e), 0);
  add('labour', lab, nl, `${nl} labour cost${nl > 1 ? 's' : ''} without a rate`, `${nl} मजुरीचा दर बाकी`);
  // v6.5.0 Stage 4: events whose labour cost check is still open (attendance, rates, final amounts, extras, packages, meals)
  const chk = events.filter(e => e.date <= now && labOf(e).blockers.some(b => !b.later)).sort((a, b) => a.date.localeCompare(b.date));
  add('labourcheck', chk, chk.length, `${chk.length} event${chk.length > 1 ? 's' : ''} with labour costs to check`, `${chk.length} कार्यक्रमांचा मजुरी खर्च तपासायचा`);
  // Past events with a bill, not reconciled (or reopened by a change)
  const rec = past.filter(e => billSet(e) && reconStatus(e, byEv.get(e.id) || []).state !== 'reconciled');
  add('recon', rec, rec.length, `${rec.length} event${rec.length > 1 ? 's' : ''} to reconcile`, `${rec.length} कार्यक्रमांचा हिशोब बाकी`);
  return out;
}

/* ── EVENT CLOSING REPORT (5.6.0, owner's requirements) ──
   One event's money in one place, built only from the existing calculations (calcEventPL, settlementStatus,
   reconStatus, costGaps, deliveredWithoutBill, calcVendorBalance): no second accounting engine and no stored figures.
   Event costs are this event's own entries (its part of a shared bill only). Whole supplier balances (all events),
   common stock and expenses on no event are listed apart, for reference, never added to the event. While the event is
   not reconciled, or something below "Still open" remains, the contribution is provisional. All sums in paise. */
export function closureReport(ev, { events = [], expenses = [], cPays = [], vPays = [], vendors = [] } = {}) {
  const P = toPaise, R = fromPaise, ven = id => vendors.find(v => v.id === id);
  const pl = calcEventPL(ev, cPays, expenses), st = settlementStatus(ev, cPays), recon = reconStatus(ev, expenses);
  const mine = expenses.filter(x => x.evId === ev.id && !x.draft);
  const group = (list, keyOf) => { const m = new Map(); for (const x of list) { const k = keyOf(x); m.set(k, (m.get(k) || 0) + P(x.amt)); }
    return [...m].map(([k, p]) => ({ key: k, amt: R(p) })).sort((a, b) => b.amt - a.amt); };
  const byCat = group(mine, x => x.cat || 'Other');
  const withVen = mine.filter(x => x.venId && ven(x.venId));
  const isCon = v => v?.cat === 'Labour';
  /* Per supplier or contractor, this event's part only (review of #121): what was recorded, what of it was bought on
     credit (isOnCredit, so older entries with a vendor and no payment field count as credit), what of that is still
     unpaid after payments and credit notes (unpaidCredit: the existing bill-by-bill allocation, shared bills
     included), and so what was settled. */
  const leftOf = new Map();
  for (const u of unpaidCredit(expenses.filter(x => !x.draft), vPays)) if (u.x.evId === ev.id) leftOf.set(u.x.id, (leftOf.get(u.x.id) || 0) + P(u.left));
  const parties = kind => group(withVen.filter(x => kind === 'con' ? isCon(ven(x.venId)) : !isCon(ven(x.venId))), x => x.venId)
    .map(r => { const xs = withVen.filter(x => x.venId === r.key), creditP = xs.filter(isOnCredit).reduce((s, x) => s + P(x.amt), 0);
      const leftP = xs.reduce((s, x) => s + (leftOf.get(x.id) || 0), 0);
      return { venId: r.key, name: ven(r.key).name, amt: r.amt, credit: R(creditP), settled: R(Math.max(0, creditP - leftP)), outstanding: R(leftP) }; });
  const accepted = acceptedQuote(ev) || [...(ev.quotes || [])].reverse().find(q => q.status === 'sent') || null;
  const qt = accepted ? quoteTotal(accepted) : null;
  const estimates = mine.filter(x => x.fromOrder);
  const purchaseEst = (ev.purchases || []).filter(x => x.status !== 'cancelled' && Number(x.estCost) > 0).reduce((s, x) => s + P(x.estCost), 0);
  const drafts = expenses.filter(x => x.draft && x.evId === ev.id).length;
  const open = [
    ...costGaps(ev, events, expenses).map(g => ({ kind: g.kind, en: g.en, mr: g.mr })),
    ...deliveredWithoutBill(ev, expenses).map(o => ({ kind: 'nobill', en: `Delivered, bill not recorded: ${o.kind === 'purchase' ? o.item : String(o.head || '').split(' – ')[0]}${ven(o.venId) ? ` (${ven(o.venId).name})` : ''}`, mr: 'माल आला, बिल नोंदवले नाही' })),
    ...(estimates.length ? [{ kind: 'estimate', en: `${estimates.length} order price${estimates.length > 1 ? 's are' : ' is'} still an estimate, not a final bill`, mr: 'ऑर्डरची किंमत अंदाजे' }] : []),
    ...(drafts ? [{ kind: 'drafts', en: `${drafts} bill photo${drafts > 1 ? 's' : ''} not filled in`, mr: 'बिल फोटो भरायचे बाकी' }] : []),
    ...labourBlockers(ev, mine).map(b => ({ kind: b.pending ? 'labourpending' : 'labourcheck', en: b.en, mr: b.mr })),
  ];
  const usedVendors = [...new Set(withVen.map(x => x.venId))];
  const balances = usedVendors.map(id => ({ venId: id, name: ven(id).name, balance: calcVendorBalance(id, expenses, vPays).balance })).filter(b => b.balance > 0);
  const live = expenses.filter(x => !x.draft);
  return {
    ev: { id: ev.id, name: ev.name, date: ev.date, venue: [ev.venue, ev.locality].filter(Boolean).join(', '), guests: pl.guests, outsourced: !!ev.outsourced },
    quote: qt ? { v: accepted.v, option: accepted.option || 'A', status: accepted.status, total: qt.total, gst: qt.gst, grand: qt.grand } : null,
    billSet: billSet(ev), bill: Number(ev.billing) || 0, gst: R(gstPaise(ev)), due: R(clientDueP(ev)),
    received: st.received, payments: cPays.filter(p => p.evId === ev.id).length, outstanding: st.outstanding, over: st.over, disputed: st.disputed,
    adjustments: st.adjustments.map(c => ({ kind: c.kind, amt: R(P(c.from) - P(c.to)) })),
    costs: R(mine.reduce((s, x) => s + P(x.amt), 0)), byCat, suppliers: parties('sup'), contractors: parties('con'),
    payable: R([...leftOf.values()].reduce((s, p) => s + p, 0)),
    noVendor: R(mine.filter(x => !x.venId || !ven(x.venId)).reduce((s, x) => s + P(x.amt), 0)),
    shared: mine.filter(x => x.split).map(x => ({ head: x.head || x.cat, part: Number(x.amt) || 0, total: Number(x.split.total) || 0 })),
    budget: Number(ev.budget) || 0, purchaseEst: R(purchaseEst), estimates: R(estimates.reduce((s, x) => s + P(x.amt), 0)),
    perPlate: { bill: pl.billPerPlate, cost: pl.costPerPlate, contribution: pl.profitPerPlate },
    contribution: pl.profit, margin: pl.margin, recon: recon.state, reconAt: recon.at || '',
    open, provisional: recon.state !== 'reconciled' || open.length > 0 || !billSet(ev),
    context: { balances, stock: R(live.filter(x => x.stock).reduce((s, x) => s + P(x.amt), 0)),
      unallocated: R(live.filter(x => !x.evId && !x.stock).reduce((s, x) => s + P(x.amt), 0)) },
  };
}

/* ── WHAT IS STILL OWED, BILL BY BILL (spec §10.3, G-08) ── */
/* A bill is one credit purchase, or every part of one shared bill (same `split.id`), owed once. A vendor payment
   marked for a bill (`billKey`) settles that bill first; anything over it, and every unmarked payment or credit
   note, settles that vendor's oldest bills first. Overpaying leaves an advance (balance below zero), never a
   hidden negative bill.
   6.8.2: a payment settles the bills that were entered when it was made, and stays there. A bill entered later, even
   with an earlier date, only takes what was still left over as an advance; it never takes a payment away from a bill
   (and event) already settled. Records that do not say when they were entered count as before: bills as known all
   along, payments as made last. */
export const billKeyOf = x => x.split?.id || x.id;
function settle(expenses, vPays) {
  const byVendor = new Map();
  for (const x of expenses) {
    if (!isOnCredit(x) || !x.venId) continue;
    const vId = String(x.venId).trim(), k = billKeyOf(x);
    if (!byVendor.has(vId)) byVendor.set(vId, new Map());
    const bills = byVendor.get(vId);
    if (!bills.has(k)) bills.set(k, { key: k, venId: vId, parts: [], owedP: 0, date: x.date || '', at: Infinity });
    const b = bills.get(k); b.parts.push(x); b.owedP += toPaise(x.amt || 0); if ((x.date || '') < b.date) b.date = x.date || ''; b.at = Math.min(b.at, enteredAt(x.id));
  }
  const out = [];
  for (const [venId, bills] of byVendor) {
    const list = [...bills.values()].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
    for (const b of list) b.leftP = b.owedP;
    const steps = list.map(b => ({ at: b.at, b }));
    for (const p of vPays) {
      if (String(p.venId ?? '').trim() !== venId) continue;
      let amtP = toPaise(Number(p.amt) || 0);
      const target = p.billKey && bills.get(p.billKey);
      if (target) { const use = Math.min(amtP, target.leftP); target.leftP -= use; amtP -= use; }
      if (amtP > 0) steps.push({ at: enteredAt(p.id) || Infinity, amtP });
    }
    // In the order they were entered (a bill before a payment of the same moment)
    steps.sort((x, y) => x.at === y.at ? (x.b ? 0 : 1) - (y.b ? 0 : 1) : x.at - y.at);
    let pool = 0; const known = new Set();
    for (const s of steps) {
      if (s.b) known.add(s.b); else pool += s.amtP;
      for (const b of list) if (known.has(b)) { const use = Math.min(pool, b.leftP); b.leftP -= use; pool -= use; }
    }
    out.push(...list);
  }
  return out;
}
// One row per bill still (partly) unpaid: { key, venId, x: first part, parts, owed, left }
export function unpaidBills(expenses, vPays) {
  return settle(expenses, vPays).filter(b => b.leftP > 0).map(b => {
    const parts = [...b.parts].sort((a, c) => (c.billIds || []).length - (a.billIds || []).length);
    return { key: b.key, venId: b.venId, x: parts[0], parts, owed: fromPaise(b.owedP), left: fromPaise(b.leftP) };
  });
}
// Each credit part with what is left on it (a bill's unpaid amount is spread over its parts in order)
export function unpaidCredit(expenses, vPays) {
  const out = [];
  for (const b of settle(expenses, vPays)) {
    let paidP = b.owedP - b.leftP;
    for (const x of b.parts) { const xp = toPaise(x.amt || 0), cover = Math.min(paidP, xp); paidP -= cover; if (xp - cover > 0) out.push({ x, left: fromPaise(xp - cover) }); }
  }
  return out;
}

/* 6.9.0 Simple labour (owner, 23 Dec 2026): one contractor's bill and what was paid for it. `bill` is their bill, `already`
   what earlier payments cover, `now` what is paid now, `adv` an advance of theirs that will cover the rest.
   Paid more or less than the bill: 'adj' = full and final, the cost becomes what was really paid and the difference is
   kept as the adjustment; 'open' = the difference stays with them (an advance) or stays to pay. */
export function labourBillMoney({ bill = 0, already = 0, now = 0, adv = 0, close = '' } = {}) {
  const b = toPaise(bill), paid = toPaise(already) + toPaise(now), overP = b ? Math.max(0, paid - b) : 0, shortP = b ? Math.max(0, b - paid - toPaise(adv)) : 0;
  const how = close || (overP ? 'adj' : 'open'), costP = how === 'adj' && paid > 0 && (overP || shortP) ? paid + (shortP ? toPaise(adv) : 0) : b;
  return { over: fromPaise(overP), short: fromPaise(shortP), close: how, cost: fromPaise(costP), adj: fromPaise(costP - b), left: how === 'adj' && paid > 0 ? 0 : fromPaise(shortP) };
}

// Days from today until a YYYY-MM-DD date (negative = past)
export function daysUntil(d) {
  return -daysSince(d);
}

export function addDays(iso, n) {
  const d = new Date(iso);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* An expense is either paid on the spot (pay: 'paid') or taken on credit from
   its vendor (pay: 'credit'). Older records have no `pay` field; a vendor-linked
   one was always treated as owed, so it stays credit. */
/* ── EVENT MENU → COUNTER ORDERS ─────────────────── */
const dishKey = name => String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();

/* 5.3.1 (owner's requirements, step 3): who supplies a dish is never guessed from its name ("Paneer Tikka" is a
   starter, not automatically a live counter). A new dish starts in our kitchen unless you have confirmed how it is
   supplied before: you chose it yourself (tap a dish → made by), or its counter order was sent, confirmed or delivered.
   The latest confirmed choice wins, and it is only a starting point you can change. Every way is remembered: a vendor
   counter, cooked at the venue, bought ready-made, bought and finished, part bought. Saved dishes are never changed. */
const SENT_ORDER = ['sent', 'confirmed', 'delivered'];
const sourcing = d => ({ head: d.head || '', ...(d.src ? { src: d.src } : {}), ...(d.at ? { at: d.at } : {}), ...(d.part ? { part: d.part } : {}) });
export function learnedDishes(events) {
  const map = new Map();
  for (const e of [...events].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
    const ordered = new Set((e.orders || []).filter(o => SENT_ORDER.includes(o.status)).map(o => o.head));
    for (const d of e.dishes || []) if (d.manual || (d.head && ordered.has(d.head))) map.set(dishKey(d.name), sourcing(d));
  }
  return map;
}
// How a new dish is supplied: the confirmed choice for that name, else our kitchen
export function dishSource(name, learned) {
  return { head: '', ...(learned?.get(dishKey(name)) || {}) };
}
export function dishCounter(name, learned) {
  return dishSource(name, learned).head;
}

/* A meal heading in pasted text → its meal key, else ''. English, Hindi and Marathi, with common short forms
   ("BF", "Hi-tea", "Eve tea/coffee", "नाश्ता", "दुपारचे जेवण"). Guest counts ("100 pax", "२५० पाहुणे"), times
   ("9am - 11pm"), rates ("@ ₹120/-") and descriptors ("Maharashtrian Menu") around the meal word are allowed
   (5.2.1, owner's requirements: "Breakfast - 100 pax" and "High Tea 100 pax" were missed before). */
const MEAL_WORDS = [
  ['breakfast', /^(breakfast|break fast|bf|b\/f|nashta|nasta|naashta|नाश्ता|नाष्टा|सकाळचा नाश्ता|सकाळचे नाश्ता|morning (tea|snacks?))$/],
  ['lunch', /^(lunch|दुपारचे जेवण|दुपारचं जेवण|दुपारचे भोजन|दोपहर का (खाना|भोजन))$/],
  ['hightea', /^((high|hi)[ -]?tea|eve(ning)?( tea| snacks?)?( ?(\/|&|and) ?coffee)?|tea time|(सायंकाळ|संध्याकाळ)(चा)?( चहा( (व|आणि|&) कॉफी)?)?|शाम की चाय)$/],
  ['dinner', /^(dinner|रात्रीचे जेवण|रात्रीचं जेवण|रात्रीचे भोजन|रात का (खाना|भोजन))$/],
  ['latenight', /^(late[ -]?night|midnight|मध्यरात्री)( snacks?)?$/]];
const DEV_DIGITS = '०१२३४५६७८९';
// The heading words without counts, times, rates or brackets; separators kept as ' | ' to tell the meal from descriptors
function headingCore(text) {
  return String(text || '').toLowerCase().replace(/[०-९]/g, c => DEV_DIGITS.indexOf(c))
    .replace(/\([^)]*\)/g, ' ')
    .replace(/@\s*₹?\s*[\d,]+(\.\d+)?\s*(\/-)?/g, ' ')
    .replace(/\d{1,2}([:.]\d{2})?\s*(am|pm)(\s*(-|–|to)\s*\d{1,2}([:.]\d{2})?\s*(am|pm))?/g, ' ')
    .replace(/\d+\s*(pax|guests?|people|persons?|plates?|पाहुणे|लोक|व्यक्ती)/g, ' ')
    .replace(/\s*[:\-–—|]+\s*/g, ' | ').replace(/\s+/g, ' ').replace(/^[\s|]+|[\s|]+$/g, '').trim();
}
// Descriptors after the meal word ("Platinum Menu", "महाराष्ट्रीयन मेनू"); spaces, not \b, since \b ignores Devanagari
const DECOR = /(^|\s)(menu|मेनू|मेन्यू|buffet|बुफे)(\s|$)/;
export function mealHeading(text) {
  const core = headingCore(text);
  const find = t => (MEAL_WORDS.find(([, re]) => re.test(t.replace(/\s+menu$/, '').trim())) || [''])[0];
  const whole = find(core.replace(/ \| /g, ' '));
  if (whole) return whole;
  // "Lunch - Maharashtrian Menu" / "दुपारचे जेवण - महाराष्ट्रीयन मेनू": the meal, then only descriptors
  const [first, ...rest] = core.split(' | ');
  const m = find(first || '');
  return m && rest.every(r => !r || DECOR.test(r)) ? m : '';
}
// A line that looks like a meal heading but names no meal we know ("Special Menu - 200 pax", "संध्याकाळचे जेवण")
const looksLikeHeading = text => /(\d|[०-९])\s*(pax|guests?|पाहुणे)|(^|\s)(menu|मेनू)(\s|:|$)|जेवण|भोजन|खाना/i.test(String(text || '')) && !/:./.test(String(text || ''));
/* Pasted menu text (WhatsApp message, Google Lens copy, a typed list) → dishes, each with the meal whose heading it
   follows ('' before any heading). The same dish may be served at two meals, so a repeat is dropped only within the
   same meal. "Lunch: Jeera Rice, Dal" and a "Dinner" line on its own both count as headings.
   A line that looks like a heading but is not recognised stops the previous meal (its dishes are never silently added
   to the meal above) and is listed in `unsure`, so the screen can ask which meal it is (5.2.1). */
export function parseMenu(text) {
  const seen = new Set(), out = [];
  out.unsure = [];
  let meal = '';
  for (let line of String(text || '').split(/\n|,|;|•|·|\|/)) {
    line = line.replace(/^\s*(\d+[.)]|[-*–>]+)\s*/, '').replace(/\s+/g, ' ').trim();
    const m = mealHeading(line);
    if (m) { meal = m; continue; }
    if (looksLikeHeading(line)) { meal = ''; out.unsure.push(line); continue; }
    if (/:./.test(line)) {
      const lead = mealHeading(line.slice(0, line.indexOf(':')));
      if (lead) meal = lead;
      line = line.slice(line.lastIndexOf(':') + 1).trim();   // "Welcome drink: Mango mojito"
    }
    if (line.length < 2 || line.length > 60 || line.endsWith(':')) continue;
    const k = meal + '|' + dishKey(line);
    if (!seen.has(k)) { seen.add(k); out.push({ name: line, meal }); }
  }
  return out;
}
/* Dishes back to editable text: dishes for every meal first, then each meal's dishes under its own heading, then
   dishes for a meal the event doesn't have, under that meal's heading marked "not in this event" (kept, never moved) */
export function menuText(dishes, meals, names) {
  const own = m => dishes.filter(d => (d.meal || '') === m).map(d => d.name);
  const parts = [own('')];
  for (const m of meals) if (own(m).length) parts.push([`${names[m] || m}:`, ...own(m)]);
  for (const m of MEAL_ORDER) if (!meals.includes(m) && own(m).length) parts.push([`${names[m] || m} (not in this event):`, ...own(m)]);
  return parts.filter(p => p.length).map(p => p.join('\n')).join('\n\n');
}

/* The vendors store also holds people who aren't suppliers — a friend, relative or
   financier who lent money or paid a bill for you (kind: 'person'). They share the
   vendors' credit and repayment records but never appear as suggested suppliers. */
export function isPerson(v) {
  return v?.kind === 'person';
}

export function isOnCredit(x) {
  return x.pay ? x.pay === 'credit' : !!x.venId;
}

export function calcVendorBalance(vendorId, expenses, vPays) {
  const vIdStr   = String(vendorId ?? '').trim();
  const mine     = expenses.filter(x => String(x.venId ?? '').trim() === vIdStr);
  const pays     = vPays.filter(p => String(p.venId ?? '').trim() === vIdStr);
  const supplied = sumRupees(mine);
  const credit   = sumRupees(mine.filter(isOnCredit));
  const paidNow  = fromPaise(toPaise(supplied) - toPaise(credit));
  // A credit note (`kind: 'credit'`) lowers what is owed, but no money was paid
  const credits  = sumRupees(pays.filter(p => p.kind === 'credit'));
  const paid     = fromPaise(toPaise(paidNow) + toPaise(sumRupees(pays.filter(p => p.kind !== 'credit'))));
  return {
    supplied, credit, paid, credits,
    credited: supplied,              // kept for older callers
    balance: fromPaise(toPaise(credit) - (toPaise(paid) - toPaise(paidNow)) - toPaise(credits)),
    entries: mine.length + pays.length
  };
}

/* ── PERIODS ─────────────────────────────────────── */
export const PERIODS = {
  month: 'This month – हा महिना',
  '3m':  '3 months – ३ महिने',
  fy:    'This FY – हे आर्थिक वर्ष',
  all:   'All time – सर्व'
};
// The period switch's button labels: short and similar in length so the four buttons look even
export const PERIOD_SHORT = { month: 'Month – महिना', '3m': '3 months – ३ महिने', fy: 'FY – आर्थिक वर्ष', all: 'All time – सर्व' };

// Start date (YYYY-MM-DD) of a period, or '' for all time. FY runs April–March.
// Both read the local clock directly: new Date('YYYY-MM-DD') is UTC midnight, which is the previous day (and so the
// previous month on the 1st) in any time zone behind UTC.
export function periodStart(period) {
  const d = new Date();
  const y = d.getFullYear(), m = d.getMonth();
  const iso = (yy, mm) => `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
  if (period === 'month') return iso(y, m);
  if (period === '3m')    { const s = new Date(y, m - 2, 1); return iso(s.getFullYear(), s.getMonth()); }
  if (period === 'fy')    return iso(m >= 3 ? y : y - 1, 3);
  return '';
}
// The first day after the period (exclusive end): next month for "This month" and "3 months", 1 April for "This FY".
// Without it, an event booked for a later month or year counted in this period's totals.
export function periodEnd(period) {
  const d = new Date();
  const y = d.getFullYear(), m = d.getMonth();
  const iso = (yy, mm) => `${yy}-${String(mm + 1).padStart(2, '0')}-01`;
  if (period === 'month' || period === '3m') { const e = new Date(y, m + 1, 1); return iso(e.getFullYear(), e.getMonth()); }
  if (period === 'fy') return iso(m >= 3 ? y + 1 : y, 3);
  return '';
}

// Events dated in the period (from its start up to, not including, its end), plus the payments and expenses that belong to them
export function sliceByPeriod(D, period) {
  const start = periodStart(period);
  // Common stock is no event's cost: it stays out of event and period totals (shown on its own)
  if (!start) return { ...D, expenses: D.expenses.filter(x => !x.stock) };
  const end = periodEnd(period);
  const events = D.events.filter(e => (e.date || '') >= start && (e.date || '') < end);
  const ids = new Set(events.map(e => e.id));
  return {
    ...D, events,
    expenses: D.expenses.filter(x => ids.has(x.evId)),
    cPays:    D.cPays.filter(p => ids.has(p.evId))
  };
}

// Past events with no expense recorded — their profit figure is not real yet
export function eventsMissingCosts(events, expenses) {
  const withCosts = new Set(expenses.map(x => x.evId));
  return events.filter(e => isOverdue(e) && !withCosts.has(e.id) && !e.outsourced)
               .sort((a, b) => b.date.localeCompare(a.date));
}

/* ── INSIGHTS ────────────────────────────────────── */
export function generateInsights(events, cPays, expenses, vendors, vPays = []) {
  if (!events.length) return [];
  const insights = [];

  const evPL = events.map(ev => ({
    ev,
    ...calcEventPL(ev, cPays, expenses)
  }));

  // Each insight carries an English and a Marathi sentence (HTML-escaped; <b> marks names/amounts)
  const b = t => `<b>${t}</b>`;

  // Costing gaps first — without expenses an event's profit is overstated
  const missing = eventsMissingCosts(events, expenses);
  if (missing.length) {
    insights.push({ type: 'alert', icon: 'receipt',
      en: `${b(missing.length)} past event${missing.length > 1 ? 's have' : ' has'} no expenses recorded — profit is overstated`,
      mr: `${b(missing.length)} मागील कार्यक्रमांचा खर्च नोंदवलेला नाही — नफा जास्त दिसतो` });
  }

  // Best event: reconciled events only, whose contribution is final (a provisional figure can look best)
  const done = reconciledIds(events, expenses);
  const costed = evPL.filter(r => done.has(r.ev.id));
  const best = costed.length ? costed.reduce((a, c) => a.profit > c.profit ? a : c, costed[0]) : null;
  if (best && best.profit > 0) {
    const n = b(esc(best.ev.name)), amt = b(fmtCurrency(best.profit));
    insights.push({ type: 'success', icon: 'trophy',
      en: `Best reconciled event: ${n} with ${amt} contribution`,
      mr: `सर्वोत्तम जुळवलेला कार्यक्रम: ${n} — ${amt} योगदान` });
  }

  // Loss-making events
  const losses = evPL.filter(r => r.profit < 0 && billSet(r.ev)).sort((a, c) => a.profit - c.profit).slice(0, 3);
  if (losses.length) {
    const names = losses.map(r => b(esc(r.ev.name))).join(', ');
    insights.push({ type: 'alert', icon: 'warn',
      en: `${losses.length} event${losses.length > 1 ? 's' : ''} made a loss: ${names}`,
      mr: `तोट्यातील कार्यक्रम (${losses.length}): ${names}` });
  }

  // Highest expense category
  const byCat = {};
  expenses.forEach(x => { byCat[x.cat] = (byCat[x.cat] || 0) + x.amt; });
  const topCat = Object.entries(byCat).sort((a, c) => c[1] - a[1])[0];
  if (topCat) {
    const amt = b(fmtCurrency(topCat[1]));
    insights.push({ type: 'info', icon: 'chart',
      en: `Biggest cost: ${b(esc(topCat[0]))} at ${amt}`,
      mr: `सर्वाधिक खर्च: ${b(esc(topCat[0]))} — ${amt}` });
  }

  // Overdue collections — only events whose date has passed
  const overdue = evPL.filter(r => r.pending > 0 && isOverdue(r.ev));
  if (overdue.length) {
    const amt = b(fmtCurrency(overdue.reduce((s, r) => s + r.pending, 0)));
    insights.push({ type: 'alert', icon: 'alert',
      en: `${amt} overdue from ${overdue.length} event${overdue.length > 1 ? 's' : ''}`,
      mr: `${overdue.length} कार्यक्रमांची ${amt} थकीत वसुली` });
  }

  // Events that have spent more than their expected cost
  const over = evPL.filter(r => r.budget && r.overBudget > 0).sort((a, c) => c.overBudget - a.overBudget);
  if (over.length) {
    const top = over[0];
    const n = b(esc(top.ev.name)), amt = b(fmtCurrency(top.overBudget));
    insights.push({ type: 'alert', icon: 'warn',
      en: over.length > 1 ? `${over.length} events are over budget — ${n} by ${amt}` : `${n} is ${amt} over budget`,
      mr: over.length > 1 ? `${over.length} कार्यक्रम बजेटपेक्षा जास्त — ${n} ${amt} ने` : `${n} बजेटपेक्षा ${amt} जास्त` });
  }

  // Vendor dues — net of payments made; advances to one vendor don't offset dues to another
  const totalVenBal = vendors.reduce((s, v) => {
    const { balance } = calcVendorBalance(v.id, expenses, vPays);
    return s + Math.max(0, balance);
  }, 0);
  if (totalVenBal > 0) {
    const amt = b(fmtCurrency(totalVenBal));
    insights.push({ type: 'warning', icon: 'store',
      en: `You owe vendors ${amt}`,
      mr: `विक्रेत्यांची थकबाकी: ${amt}` });
  }

  return insights;
}

// An event's balance is overdue once the event date has passed
export function isOverdue(ev) {
  return daysSince(ev.date) > 0;
}

/* ── PIN HELPERS ─────────────────────────────────── */
// Old format (v2.0): a 32-bit string hash. Kept only to verify PINs set before v2.1.
function legacyHash(pin) {
  let h = 0;
  for (let i = 0; i < pin.length; i++) {
    h = ((h << 5) - h) + pin.charCodeAt(i);
    h = h & h;
  }
  return `ffpin_${Math.abs(h).toString(36)}_${pin.length}`;
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Salted SHA-256, stored as "sha256$<salt>$<hex>". A 4-digit PIN is still guessable
// offline by someone with the device's storage; this stops casual reading of the hash.
export async function hashPin(pin) {
  if (!crypto?.subtle) return legacyHash(pin); // non-secure context (e.g. file://)
  const salt = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
  return `sha256$${salt}$${await sha256Hex(salt + pin)}`;
}

export async function verifyPin(input, stored) {
  if (!stored) return false;
  if (stored.startsWith('sha256$')) {
    const [, salt, hex] = stored.split('$');
    return crypto?.subtle ? (await sha256Hex(salt + String(input))) === hex : false;
  }
  return legacyHash(String(input)) === stored;
}

export function isLegacyPinHash(stored) {
  return !!stored && !stored.startsWith('sha256$');
}


/* 5.4.3 (owner's requirements, 27 Nov): menu-linked cooking assignments. A cooking contractor (e.g. a Chinese cook) is
   given several of the meal's dishes in one assignment; the ingredients stay ours, so it is not an outsourced counter
   and no order is made per dish. These read the event's menu as it is; nothing here saves or counts money.
   An assignment moves: requested (dishes and people asked for) → confirmed (the contractor said yes, still no charge)
   → agreed (a charge, which the labour sheet saves as an amount owed) → final (the final charge). Paying it is the
   contractor's payment, kept apart. */
// The dishes our own kitchen cooks for a meal ('' = every meal), as named on the menu, each once
/* Which dishes a cook can be given (5.6.0, owner's review): our own cooking only. Left out: an outsourced counter's
   dishes (`head`), dishes bought ready-made (`src: 'buy'`) and a library menu only previewed. Kept: frozen or
   semi-prepared food we finish (`src: 'finish'`) and part-bought dishes (`part`: our part is cooked). With a service
   (`svc`, e.g. the second dinner on another date) only that service's dishes; with a meal, every service of it. */
export function kitchenDishes(ev, meal, svc = '') {
  const out = [], seen = new Set();
  for (const s of eventServices(ev).services) {
    if (svc ? s.id !== svc : meal && s.meal && s.meal !== meal) continue;
    for (const d of s.dishes) {
      const k = dishKey(d.name);
      if ((d.head && !d.part) || d.preview || d.src === 'buy' || !k || seen.has(k)) continue;   // part bought (a counter's or a supplier's), part ours: our part is assignable
      seen.add(k); out.push(String(d.name).trim());
    }
  }
  return out;
}
// Where an assignment applies: its service, else its meal, else the whole event ('*')
export const jobScope = r => r?.svc || r?.meal || '*';
/* Dishes already in another assignment → that line's worker type, per service or meal: the same dish name at lunch and
   at dinner (or at two dinners) can go to different cooks. A whole-event assignment counts for every meal. */
export function dishesTaken(rows, exceptId) {
  const m = new Map();
  for (const r of rows || []) if (r?.job === true && r.id !== exceptId)
    for (const n of r.dishes || []) { const k = `${jobScope(r)}|${dishKey(n)}`; if (!m.has(k)) m.set(k, r.role || ''); }
  return { get: (r, name) => { const k = dishKey(name); return m.get(`${jobScope(r)}|${k}`) || m.get(`*|${k}`)
      || (jobScope(r) === '*' ? [...m].find(([key]) => key.endsWith(`|${k}`))?.[1] : '') || ''; }, size: m.size };
}
export const JOB_STAGES = { requested: ['Requested', 'मागितले'], confirmed: ['Confirmed', 'ठरले'], agreed: ['Charge agreed', 'मजुरी ठरली'], final: ['Final charge', 'अंतिम मजुरी'] };
export function jobStage(r) {
  return Number(r?.final) > 0 ? 'final' : Number(r?.rate) > 0 ? 'agreed' : r?.confirmed ? 'confirmed' : 'requested';
}
/* 5.5.0 (owner's requirements): the usual rate for a worker type paid by shift (or for an extra): the most used of the
   last 6 rates on earlier sheets, this contractor's own first. Only offered as a tap; never filled in by itself. */
export function usualLabourRate(events, { role = '', extra = '', venId = '', exceptEv = '' } = {}) {
  const mine = [], all = [];
  for (const e of [...(events || [])].filter(e => e.id !== exceptEv).sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))))
    for (const r of e.labour?.rows || []) {
      if (!(Number(r.rate) > 0) || r.job === true) continue;
      if (extra ? !(r.kind === 'x' && r.extra === extra) : (r.kind === 'x' || r.role !== role)) continue;
      if (venId && r.venId === venId) mine.push(Number(r.rate));
      all.push(Number(r.rate));
    }
  const pick = list => { const last = list.slice(0, 6), n = new Map(); for (const x of last) n.set(x, (n.get(x) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || last.indexOf(a[0]) - last.indexOf(b[0]))[0]?.[0] || 0; };
  return pick(mine) || pick(all);
}
// Guests for the assignment's meal (its main service), else the event's guests
export function jobGuests(ev, r) {
  const all = eventServices(ev).services;
  const s = r?.svc ? all.find(x => x.id === r.svc) : r?.meal ? all.find(x => x.meal === r.meal && x.main) : null;
  return Number(s?.guests) || Number(ev?.guests) || 0;
}

/* 6.6.0 (owner, 6 Dec 2026): dish and item names in Devanagari for Hindi and Marathi messages to cooks and contractors.
   Names are typed in English letters ("Paneer Butter Masala"); a cook reading Hindi or Marathi gets "पनीर बटर मसाला".
   Spelled as said, word by word, never translated. A name is written in Devanagari only when every word in it is
   known; otherwise it is sent exactly as typed, so a name is never half-converted. Stored names never change. */
const DEV_WORDS = {
  // 6.6.1 (owner): rented items and setup ordered from vendors
  chafing: 'चाफिंग', dish: 'डिश', dishes: 'डिश', counter: 'काउंटर', setup: 'सेटअप', tent: 'टेंट', table: 'टेबल', tables: 'टेबल', chair: 'चेयर', chairs: 'चेयर',
  plate: 'प्लेट', plates: 'प्लेट', glass: 'ग्लास', glasses: 'ग्लास', spoon: 'चम्मच', spoons: 'चम्मच', bowl: 'बाउल', bowls: 'बाउल', tray: 'ट्रे', trays: 'ट्रे',
  tope: 'टोप', kadhai: 'कढ़ाई', patila: 'पतीला', handi: 'हांडी', tawa: 'तवा', bhatti: 'भट्टी', burner: 'बर्नर', gas: 'गैस', cylinder: 'सिलेंडर', stall: 'स्टॉल',
  cloth: 'कपड़ा', cover: 'कवर', covers: 'कवर', stand: 'स्टैंड', lights: 'लाइट', light: 'लाइट', sound: 'साउंड', decoration: 'डेकोरेशन', water: 'वॉटर', cooler: 'कूलर',
  // dishes, breads and rice
  paneer: 'पनीर', butter: 'बटर', masala: 'मसाला', masale: 'मसाले', dal: 'दाल', daal: 'दाल', tadka: 'तड़का', tadaka: 'तड़का', fry: 'फ्राय', fried: 'फ्राइड',
  jeera: 'जीरा', rice: 'राइस', pulao: 'पुलाव', pulav: 'पुलाव', biryani: 'बिरयानी', biriyani: 'बिरयानी', khichdi: 'खिचड़ी', bhaat: 'भात', bhat: 'भात',
  puri: 'पूरी', poori: 'पूरी', roti: 'रोटी', chapati: 'चपाती', phulka: 'फुलका', naan: 'नान', nan: 'नान', kulcha: 'कुलचा', paratha: 'पराठा', parotha: 'पराठा',
  rumali: 'रुमाली', tandoori: 'तंदूरी', tandoor: 'तंदूर', bhakri: 'भाकरी', thalipeeth: 'थालीपीठ', pav: 'पाव', paav: 'पाव', bun: 'बन', kulche: 'कुलचे', missi: 'मिस्सी', lachha: 'लच्छा',
  makhani: 'मखनी', makhanwala: 'मखनवाला', tikka: 'टिक्का', kadai: 'कढ़ाई', kadhai: 'कढ़ाई', palak: 'पालक', matar: 'मटर', mutter: 'मटर', mattar: 'मटर', malai: 'मलाई',
  kofta: 'कोफ्ता', korma: 'कोरमा', kurma: 'कुर्मा', shahi: 'शाही', handi: 'हांडी', lababdar: 'लबाबदार', bhurji: 'भुर्जी', chilli: 'चिली', chilly: 'चिली', chili: 'चिली',
  aloo: 'आलू', alu: 'आलू', gobi: 'गोभी', gobhi: 'गोभी', bhindi: 'भिंडी', baingan: 'बैंगन', bharta: 'भरता', bharwa: 'भरवा', dum: 'दम', methi: 'मेथी',
  chana: 'चना', chole: 'छोले', chhole: 'छोले', rajma: 'राजमा', kadhi: 'कढ़ी', kadi: 'कढ़ी', pakoda: 'पकोड़ा', pakora: 'पकोड़ा', pakode: 'पकोड़े', bhaji: 'भाजी', bhajiya: 'भजिया',
  bhajji: 'भज्जी', vada: 'वड़ा', vade: 'वड़े', wada: 'वड़ा', batata: 'बटाटा', usal: 'उसळ', misal: 'मिसळ', pohe: 'पोहे', poha: 'पोहा', upma: 'उपमा', sheera: 'शीरा', sabudana: 'साबूदाना',
  idli: 'इडली', dosa: 'डोसा', uttapam: 'उत्तपम', sambar: 'सांबर', sambhar: 'सांभर', rasam: 'रसम', chutney: 'चटनी', raita: 'रायता', salad: 'सलाद', papad: 'पापड़', pickle: 'अचार', achar: 'अचार',
  curd: 'दही', dahi: 'दही', chaas: 'छाछ', taak: 'ताक', lassi: 'लस्सी', buttermilk: 'छाछ', soup: 'सूप', sweet: 'स्वीट', corn: 'कॉर्न', tomato: 'टमाटर', veg: 'वेज', mix: 'मिक्स', mixed: 'मिक्स',
  vegetable: 'वेजिटेबल', vegetables: 'वेजिटेबल', sabji: 'सब्ज़ी', sabzi: 'सब्ज़ी', green: 'ग्रीन', dry: 'ड्राय', gravy: 'ग्रेवी', curry: 'करी', plain: 'प्लेन', steamed: 'स्टीम्ड',
  hakka: 'हक्का', noodles: 'नूडल्स', manchurian: 'मंचूरियन', schezwan: 'शेज़वान', szechwan: 'शेज़वान', spring: 'स्प्रिंग', roll: 'रोल', rolls: 'रोल', triple: 'ट्रिपल',
  pasta: 'पास्ता', pizza: 'पिज़्ज़ा', sandwich: 'सैंडविच', burger: 'बर्गर', momos: 'मोमोज़', momo: 'मोमो', crispy: 'क्रिस्पी', honey: 'हनी', garlic: 'गार्लिक', lemon: 'लेमन',
  chaat: 'चाट', chat: 'चाट', pani: 'पानी', sev: 'सेव', bhel: 'भेल', ragda: 'रगड़ा', pattice: 'पैटीस', tikki: 'टिक्की', samosa: 'समोसा', kachori: 'कचौरी', dhokla: 'ढोकला',
  khandvi: 'खांडवी', farsan: 'फरसाण', starter: 'स्टार्टर', starters: 'स्टार्टर', kebab: 'कबाब', kabab: 'कबाब', seekh: 'सीख', hara: 'हरा', bhara: 'भरा', cutlet: 'कटलेट', cheese: 'चीज़',
  // sweets
  gulab: 'गुलाब', jamun: 'जामुन', rasmalai: 'रसमलाई', rasgulla: 'रसगुल्ला', jalebi: 'जलेबी', rabdi: 'रबड़ी', rabri: 'रबड़ी', kheer: 'खीर', halwa: 'हलवा', halva: 'हलवा', gajar: 'गाजर',
  moong: 'मूंग', basundi: 'बासुंदी', shrikhand: 'श्रीखंड', amrakhand: 'आम्रखंड', puranpoli: 'पूरणपोळी', puran: 'पूरण', poli: 'पोळी', modak: 'मोदक', laddoo: 'लड्डू', ladoo: 'लड्डू',
  ladu: 'लाडू', barfi: 'बर्फ़ी', burfi: 'बर्फ़ी', peda: 'पेड़ा', kaju: 'काजू', katli: 'कतली', malpua: 'मालपुआ', imarti: 'इमरती', phirni: 'फिरनी', payasam: 'पायसम', kulfi: 'कुल्फ़ी',
  ice: 'आइस', cream: 'क्रीम', icecream: 'आइसक्रीम', fruit: 'फ्रूट', fruits: 'फ्रूट', custard: 'कस्टर्ड', angoori: 'अंगूरी', kesar: 'केसर', badam: 'बादाम', pista: 'पिस्ता',
  mango: 'मैंगो', aam: 'आम', ras: 'रस', aamras: 'आमरस', gud: 'गुड़', ghee: 'घी', boondi: 'बूंदी', motichoor: 'मोतीचूर', sheer: 'शीर', khurma: 'खुरमा', dessert: 'डेज़र्ट',
  // drinks and others
  tea: 'चाय', chai: 'चाय', coffee: 'कॉफ़ी', milk: 'दूध', water: 'पानी', juice: 'जूस', mocktail: 'मॉकटेल', cold: 'कोल्ड', drink: 'ड्रिंक', drinks: 'ड्रिंक्स', welcome: 'वेलकम',
  jaljeera: 'जलजीरा', sharbat: 'शरबत', nimbu: 'नींबू', paan: 'पान', pan: 'पान', mukhwas: 'मुखवास', supari: 'सुपारी', onion: 'प्याज़', kanda: 'कांदा', mirchi: 'मिर्ची',
  koshimbir: 'कोशिंबीर', amti: 'आमटी', varan: 'वरण', zunka: 'झुणका', pithla: 'पिठलं', solkadhi: 'सोलकढी', kurdya: 'कुरडया', shengdana: 'शेंगदाणा', upwas: 'उपवास', rajgira: 'राजगिरा',
  and: 'और', with: 'के साथ', special: 'स्पेशल', punjabi: 'पंजाबी', chinese: 'चाइनीज़', south: 'साउथ', indian: 'इंडियन', maharashtrian: 'महाराष्ट्रीयन', jain: 'जैन', live: 'लाइव', counter: 'काउंटर',
};
// Marathi spellings where they differ from Hindi
const DEV_MR = { dal: 'डाळ', daal: 'डाळ', rice: 'राईस', puri: 'पुरी', poori: 'पुरी', and: 'आणि', with: 'सह', pakoda: 'पकोडा', pakode: 'पकोडे', vada: 'वडा', vade: 'वडे', wada: 'वडा',
  papad: 'पापड', curd: 'दही', tadka: 'तडका', tadaka: 'तडका', kadhi: 'कढी', kadi: 'कढी', kadai: 'कढई', kadhai: 'कढई', onion: 'कांदा', water: 'पाणी', pani: 'पाणी', tea: 'चहा', chai: 'चहा',
  milk: 'दूध', pickle: 'लोणचे', achar: 'लोणचे', chaas: 'ताक', buttermilk: 'ताक', khichdi: 'खिचडी', ragda: 'रगडा', peda: 'पेढा', rabdi: 'रबडी', rabri: 'रबडी', gud: 'गूळ', tomato: 'टोमॅटो' };
export function devName(name, lang) {
  const text = String(name ?? '');
  if (!['hi', 'mr'].includes(lang) || !text.trim() || /[ऀ-ॿ]/.test(text)) return text;
  const parts = text.split(/([A-Za-z]+)/), word = w => { const k = w.toLowerCase(); return (lang === 'mr' && DEV_MR[k]) || DEV_WORDS[k] || ''; };
  if (!parts.some((p, i) => i % 2 && p)) return text;
  if (parts.some((p, i) => i % 2 && p && !word(p))) return text;   // an unknown word: the name as typed
  return parts.map((p, i) => i % 2 ? word(p) : p).join('');
}
