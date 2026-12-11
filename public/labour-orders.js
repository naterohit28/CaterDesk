/* labour-orders.js — v6.5.0 labour deployment: plan, order, attend, cost (design: docs/LABOUR_ORDERS_DESIGN.md, rev 5).
   Pure functions only: no screen code, no storage, no clock of its own (every time-dependent function takes `now`).
   Stored data lives on the event, as two fields every 6.4.0 save keeps:
     ev.labourPlan   = { needs, att, dated, pkgs, review }
     ev.labourOrders = [ LabourOrder ]
   Money is never calculated here. Expenses are still made only by the labour sheet's existing save (saveLabour); this
   module only works out the totals that save is given, and what is still unresolved. */
import { eventServices, toPaise, labourDuplicates } from './utils.js';

export const SHIFT_KEYS = ['m', 'e', 'n', 'f', 'l', 't'];
export const EXTRA_KINDS = ['travel', 'fee', 'other'];
export const REVIEW_D = ['final', 'na', 'nocharge', 'included', 'expected', 'paiddirect', 'extra', 'recorded', 'distinct', 'undated'];
export const REASON_NEEDED = ['na', 'nocharge', 'expected', 'paiddirect', 'distinct', 'undated'];
export const LOG_KINDS = ['created', 'qty', 'time', 'added', 'gone', 'exposed', 'sent', 'confirmed', 'declined',
  'transfer-out', 'transfer-in', 'cancel-prepared', 'cancel-sent', 'cancel-ack', 'reopened', 'reviewed', 'removal-ack'];
export const MSG_KINDS = ['order', 'revision', 'reduction', 'cancel'];
export const MSG_STATUS = ['prepared', 'opened', 'copied', 'sent'];
// Message languages: English, Marathi and (6.6.0, owner) Hindi
export const MSG_LANGS = ['en', 'mr', 'hi'];
const EXPOSED = new Set(['opened', 'copied', 'sent']);
const STATUS_RANK = { prepared: 0, opened: 1, copied: 1, sent: 2 };
const COMM_RANK = { none: 0, prepared: 1, sent: 2 };
export const LIMITS = { needs: 500, att: 5000, pkgs: 100, review: 5000, orders: 100, lines: 60, messages: 200, log: 2000, people: 10000 };

/* ───────────── small helpers ───────────── */
const isStr = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max;
const optStr = (v, max) => v === undefined || isStr(v, max);
const isIso = v => isStr(v, 40, 1) && !Number.isNaN(Date.parse(v));
const optIso = v => v === undefined || v === null || isIso(v);
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const isTime = v => v === '' || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
const isWhole = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const isHalf = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi && Number.isInteger(v * 2);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const plain = v => isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, plain(v[k])])) : Array.isArray(v) ? v.map(plain) : v;
export const stable = v => JSON.stringify(plain(v) ?? null);
// A short, deterministic fingerprint (two FNV-1a 32-bit passes): records exactly what a decision was made on (S-F)
export function fingerprint(v) {
  const s = stable(v);
  let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c ^ (i & 255), 0x5bd1e995) >>> 0; }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
const fail = msg => { throw new Error(msg + '. Nothing was saved.'); };

/* ───────────── labour sheet lines (6.4.0 shapes, read only) ───────────── */
export const isExtraRow = r => r?.kind === 'x';
export const isJobRow = r => !isExtraRow(r) && r?.job === true;
export const rowHeads = r => isJobRow(r) ? Number(r.people) || 0 : Object.values(r?.counts || {}).reduce((s, n) => s + (Number(n) || 0), 0);
export const sheetRows = ev => Array.isArray(ev?.labour?.rows) ? ev.labour.rows : [];
const rowById = (ev, id) => sheetRows(ev).find(r => r.id === id) || null;
const money = n => Math.round(n * 100) / 100;
/* The expense key 6.4.0's sheet save uses for a line (app.js labExpKey): worker type + contractor (+ the line itself for a
   by-order cook). Extras are keyed by their own category; only the two shapes used here are needed. */
const EXTRA_KEYS = { travel: 'Operations|Transport – वाहतूक', fee: 'Labour|Contractor Fee – मुकादमगिरी', other: 'Labour|Other Labour Work – इतर काम' };
export const labBaseKey = r => isExtraRow(r) ? EXTRA_KEYS[r.extra] || '' : `Labour|${r.role}`;
export const labExpKey = r => labBaseKey(r) + (r.venId ? '|' + r.venId : '') + (isJobRow(r) ? '|' + r.id : '');
/* The expense keys a line feeds: a by-order cook line feeds its own labour expense and the contractor's transport */
const rowExpKeys = r => isJobRow(r) ? [labExpKey(r), ...(!r.fareIn && Number(r.fare) > 0 ? [labExpKey({ kind: 'x', extra: 'travel', venId: r.venId })] : [])] : [labExpKey(r)];
const expIdOf = (ev, key, r) => ev?.labour?.expIds?.[key] || (r?.venId && !isJobRow(r) ? ev?.labour?.expIds?.[labBaseKey(r)] : '') || '';

/* ───────────── plan accessors ───────────── */
export const planOf = ev => isObj(ev?.labourPlan) ? ev.labourPlan : null;
export const hasPlan = ev => !!planOf(ev) && ((planOf(ev).needs || []).length > 0 || (planOf(ev).att || []).length > 0);
const needsOf = ev => planOf(ev)?.needs || [];
const attOf = ev => planOf(ev)?.att || [];
const pkgsOf = ev => planOf(ev)?.pkgs || [];
const reviewOf = ev => planOf(ev)?.review || [];
export const ordersOf = ev => Array.isArray(ev?.labourOrders) ? ev.labourOrders : [];
const needById = (ev, id) => needsOf(ev).find(n => n.id === id) || null;

/* ═════════════ 1. Validation (db.js calls these on every event save and on backup imports) ═════════════
   Shapes only. Whether a referenced line, need or contractor still exists is shown in the app, never refused here:
   a rolled-back 6.4.0 may have removed them and the data must still load (design §4). */
export function checkLabourPlan(p) {
  if (p === undefined || p === null) return;
  if (!isObj(p)) fail('Invalid labour plan');
  for (const k of ['needs', 'att', 'pkgs', 'review']) if (p[k] !== undefined && !Array.isArray(p[k])) fail('Invalid labour plan');
  const needs = p.needs || [], att = p.att || [], pkgs = p.pkgs || [], review = p.review || [];
  if (needs.length > LIMITS.needs || att.length > LIMITS.att || pkgs.length > LIMITS.pkgs || review.length > LIMITS.review) fail('The labour plan is too large');
  const ids = new Set(), slots = new Set();
  for (const n of needs) {
    if (!isObj(n) || !isStr(n.id, 40, 1) || ids.has(n.id)) fail('Invalid labour need: missing or repeated id');
    ids.add(n.id);
    if (!isStr(n.role, 80, 1) || !isDate(n.date) || !SHIFT_KEYS.includes(n.shift) || !(n.time === undefined || isTime(n.time))
      || !(n.ends === undefined || ['same', 'next'].includes(n.ends)) || !optStr(n.purpose, 80) || !optStr(n.svc, 40)
      || !(n.req === null || n.req === undefined || isWhole(n.req, 1, LIMITS.people))
      || !(n.cancel === undefined || n.cancel === null || (isObj(n.cancel) && isIso(n.cancel.at) && optStr(n.cancel.reason, 200)))
      || !(n.extra === undefined || typeof n.extra === 'boolean') || !(n.planned === undefined || typeof n.planned === 'boolean') || !optIso(n.at) || !optIso(n.upd)) fail('Invalid labour need');
    if (!n.cancel) { const slot = `${n.role}|${n.date}|${n.shift}`; if (slots.has(slot)) fail('The same worker type, day and shift is planned twice'); slots.add(slot); }
  }
  const aIds = new Set(), pairs = new Set();
  for (const a of att) {
    if (!isObj(a) || !isStr(a.id, 40, 1) || aIds.has(a.id)) fail('Invalid attendance entry: missing or repeated id');
    aIds.add(a.id);
    if (!isStr(a.need, 40, 1) || !isStr(a.row, 40, 1) || !isHalf(a.n, 0, LIMITS.people) || !optStr(a.note, 120) || !optIso(a.at) || !optIso(a.upd)) fail('Invalid attendance entry');
    const pair = a.need + '|' + a.row; if (pairs.has(pair)) fail('Attendance is entered twice for the same line and shift'); pairs.add(pair);
  }
  if (p.dated !== undefined) {
    if (!isObj(p.dated)) fail('Invalid dated attendance');
    for (const [k, d] of Object.entries(p.dated)) {
      if (!isStr(k, 40, 1) || !isObj(d) || !isObj(d.counts) || Object.entries(d.counts).some(([s, v]) => !SHIFT_KEYS.includes(s) || !(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000))
        || !optStr(d.venId, 40) || !optStr(d.role, 80) || !(d.rate === undefined || (typeof d.rate === 'number' && Number.isFinite(d.rate) && d.rate >= 0))
        || !(d.job === undefined || typeof d.job === 'boolean')) fail('Invalid dated attendance');
    }
  }
  const pIds = new Set();
  for (const k of pkgs) {
    if (!isObj(k) || !isStr(k.id, 40, 1) || pIds.has(k.id)) fail('Invalid package: missing or repeated id');
    pIds.add(k.id);
    if (!isStr(k.row, 40, 1) || !isStr(k.venId, 40) || !Array.isArray(k.covers) || k.covers.length > 500
      || k.covers.some(c => !isObj(c) || !isStr(c.need, 40, 1) || !isStr(c.row, 40, 1))
      || new Set(k.covers.map(c => c.need + '|' + c.row)).size !== k.covers.length
      || !(k.incl === undefined || (Array.isArray(k.incl) && k.incl.every(x => EXTRA_KINDS.includes(x)) && new Set(k.incl).size === k.incl.length))
      || !optStr(k.note, 200) || !optIso(k.at) || !optIso(k.upd)) fail('Invalid package');
  }
  // CD-653-04: Correct contractor history (append-only): which line, from and to whom, when, and the expenses it touched
  if (p.fixes !== undefined) {
    if (!Array.isArray(p.fixes) || p.fixes.length > 500) fail('Invalid contractor corrections');
    for (const f of p.fixes) if (!isObj(f) || !isStr(f.id, 40, 1) || !isStr(f.row, 40, 1) || !isStr(f.from, 40) || !isStr(f.to, 40, 1) || !isIso(f.at)
      || !Array.isArray(f.exp) || f.exp.length > 20 || f.exp.some(x => !isStr(x, 40, 1))) fail('Invalid contractor correction');
  }
  for (const r of review) {
    if (!isObj(r) || !isStr(r.key, 120, 1) || !REVIEW_D.includes(r.d) || !optStr(r.reason, 200) || !isStr(r.fp, 64) || !isIso(r.at)
      || !(r.exp === undefined || (Array.isArray(r.exp) && r.exp.length >= 1 && r.exp.length <= 20 && r.exp.every(x => isStr(x, 40, 1))))
      || (REASON_NEEDED.includes(r.d) && !String(r.reason || '').trim())) fail('Invalid labour cost decision');
  }
}

/* The structured copy of what a message promised: the order-level terms and one entry per line, of the line's own kind */
function termsOk(t, lines) {
  if (!isObj(t) || !Array.isArray(t.lines) || !optStr(t.venue, 200) || !optStr(t.note, 500) || !(t.evDate === undefined || t.evDate === '' || isDate(t.evDate))
    || !(t.ingr === undefined || typeof t.ingr === 'boolean') || !(t.rates === undefined || typeof t.rates === 'boolean')) return false;
  if (new Set(t.lines.map(x => x?.id)).size !== t.lines.length) return false;
  return t.lines.every(x => {
    const l = isObj(x) && lines.find(y => y.id === x.id);
    if (!l || x.kind !== l.kind || !optStr(x.role, 80) || !(x.date === undefined || x.date === '' || isDate(x.date)) || !(x.time === undefined || isTime(x.time))) return false;
    if (x.kind === 'shift') return x.need === l.need && isWhole(x.qty, 1, LIMITS.people) && (x.shift === undefined || x.shift === '' || SHIFT_KEYS.includes(x.shift))
      && (x.ends === undefined || ['same', 'next'].includes(x.ends));
    return x.row === l.row && (x.qty === null || x.qty === undefined || isWhole(x.qty, 1, LIMITS.people)) && optStr(x.meal, 20) && optStr(x.svc, 40)
      && (x.guests === undefined || isWhole(x.guests, 0, 1000000)) && optStr(x.items, 200) && (x.svcDate === undefined || x.svcDate === '' || isDate(x.svcDate))
      && (x.dishes === undefined || (Array.isArray(x.dishes) && x.dishes.length <= 40 && x.dishes.every(d => isStr(d, 80))));
  });
}

export function checkLabourOrders(list) {
  if (list === undefined || list === null) return;
  if (!Array.isArray(list) || list.length > LIMITS.orders) fail('Invalid labour orders');
  const ids = new Set();
  for (const o of list) {
    if (!isObj(o) || !isStr(o.id, 40, 1) || ids.has(o.id)) fail('Invalid labour order: missing or repeated id');
    ids.add(o.id);
    if (!isStr(o.venId, 40, 1) || !MSG_LANGS.includes(o.lang) || !(o.forDate === undefined || isDate(o.forDate)) || !optIso(o.at) || !optIso(o.upd)) fail('Invalid labour order');
    const dr = o.draft;
    if (!isObj(dr) || !optStr(dr.note, 500) || !(dr.rates === undefined || typeof dr.rates === 'boolean') || !(dr.ingr === undefined || typeof dr.ingr === 'boolean')
      || !Array.isArray(dr.lines) || dr.lines.length < 1 || dr.lines.length > LIMITS.lines) fail('Invalid labour order lines');
    const lineIds = new Set();
    for (const l of dr.lines) {
      if (!isObj(l) || !isStr(l.id, 40, 1) || lineIds.has(l.id)) fail('Invalid labour order line: missing or repeated id');
      lineIds.add(l.id);
      const shapeOk = l.kind === 'shift' ? isStr(l.need, 40, 1) && isWhole(l.qty, 1, LIMITS.people)
        : l.kind === 'cook' ? isStr(l.row, 40, 1) && (l.qty === null || l.qty === undefined || isWhole(l.qty, 1, LIMITS.people)) : false;
      if (!shapeOk || !(l.time === undefined || isTime(l.time)) || !optIso(l.gone)) fail('Invalid labour order line');
    }
    const msgs = o.messages || [], log = o.log || [];
    if (!Array.isArray(msgs) || !Array.isArray(log)) fail('Invalid labour order history');
    if (msgs.length > LIMITS.messages || log.length > LIMITS.log) fail('This labour order has a very long history: cancel it and make a new order');
    let lastV = 0;
    for (const m of msgs) {
      if (!isObj(m) || !Number.isSafeInteger(m.v) || m.v <= lastV || !MSG_KINDS.includes(m.kind) || !MSG_LANGS.includes(m.lang)
        || !isStr(m.text, 4000, 1) || !MSG_STATUS.includes(m.status) || !isIso(m.at) || !termsOk(m.terms, dr.lines)
        || (m.kind !== 'cancel' && !m.terms.lines.length)
        || ['openedAt', 'copiedAt', 'sentAt'].some(k => !optIso(m[k])) || (m.status === 'sent' && m.sentAt !== undefined && !isIso(m.sentAt))) fail('Invalid labour order message');
      lastV = m.v;
    }
    let lastN = 0;
    for (const e of log) {
      if (!isObj(e) || !Number.isSafeInteger(e.n) || e.n <= lastN || !LOG_KINDS.includes(e.k) || !isIso(e.at)
        || !(e.line === undefined || lineIds.has(e.line)) || !optStr(e.note, 200)) fail('Invalid labour order log');
      if (['confirmed', 'declined'].includes(e.k)) {
        // A reply answers a message the contractor was shown (an order, revision or reduction, never a cancellation)
        // that contained this very line: Ghati cannot be confirmed against a message that only asked for Boys
        const m = msgs.find(x => x.v === e.v);
        if (!e.line || !m || !EXPOSED.has(m.status) || m.kind === 'cancel' || !m.terms.lines.some(t => t.id === e.line)) fail('A confirmation must answer a message the contractor was shown, for a line it contained');
        const line = dr.lines.find(l => l.id === e.line);
        if (e.k === 'confirmed' && !(line.kind === 'cook' ? e.to === null || e.to === undefined || isWhole(e.to, 1, LIMITS.people) : isWhole(e.to, 0, LIMITS.people))) fail('Invalid confirmed number');
      }
      if (e.k === 'removal-ack') {
        const m = msgs.find(x => x.v === e.v), line = dr.lines.find(l => l.id === e.line);
        if (!line?.gone || !m || m.status !== 'sent' || m.kind === 'cancel' || m.terms.lines.some(t => t.id === e.line)) fail('An acknowledgement of a removed line must answer the sent message that removed it');
      }
      lastN = e.n;
    }
    if (!Number.isSafeInteger(o.seq) || o.seq !== lastN) fail('Invalid labour order log');
    const c = o.cancel;
    if (!(c === undefined || c === null || (isObj(c) && isIso(c.at) && optStr(c.reason, 200) && c.comm in COMM_RANK
      && (c.ack === undefined || c.ack === null || (isIso(c.ack) && c.comm === 'sent'))))) fail('Invalid labour order cancellation');
    // "Sent" is only ever the owner's tap on a cancellation message that was actually sent
    if (c?.comm === 'sent' && !msgs.some(m => m.kind === 'cancel' && m.status === 'sent')) fail('A cancellation can be marked sent only after its message is sent');
  }
}

/* What a save may not change in what was already stored (checked inside the save's own transaction, against the record
   as it is on the device): exposed messages are frozen, history is append-only, cancellation moves forward only. */
export function labourHistoryProblem(before, after) {
  const prev = ordersOf(before), next = new Map(ordersOf(after).map(o => [o.id, o]));
  for (const o of prev) {
    const n = next.get(o.id), wasExposed = (o.messages || []).some(m => EXPOSED.has(m.status));
    // 11 Dec (owner): a cancelled order may be deleted; one still running never disappears in a save
    if (!n) { if (wasExposed && !o.cancel) return 'A labour order the contractor was told about cannot be removed: cancel it instead'; continue; }
    if (n.venId !== o.venId) return 'The contractor of a labour order cannot be changed: cancel it and make a new order';
    const nm = n.messages || [];
    for (const m of o.messages || []) {
      const m2 = nm.find(x => x.v === m.v);
      if (EXPOSED.has(m.status)) {
        if (!m2 || m2.text !== m.text || m2.kind !== m.kind || m2.lang !== m.lang || m2.at !== m.at || stable(m2.terms) !== stable(m.terms)) return 'A message already shown to the contractor cannot be changed';
        if (STATUS_RANK[m2.status] < STATUS_RANK[m.status]) return 'A message cannot go back to an earlier status';
        // When it was opened, copied and sent are facts: once recorded they never change
        if (['openedAt', 'copiedAt', 'sentAt'].some(k => m[k] !== undefined && m2[k] !== m[k])) return 'A message already shown to the contractor cannot be changed';
      } else if (m2 && STATUS_RANK[m2.status] < STATUS_RANK[m.status]) return 'A message cannot go back to an earlier status';
    }
    if (nm.length < (o.messages || []).filter(m => EXPOSED.has(m.status)).length) return 'A message already shown to the contractor cannot be removed';
    // A line the contractor was shown keeps what it is for: its kind, its need or its cook line never change
    const shown = new Set((o.messages || []).filter(m => EXPOSED.has(m.status)).flatMap(m => (m.terms?.lines || []).map(t => t.id)));
    for (const l of o.draft?.lines || []) {
      if (!shown.has(l.id)) continue;
      const l2 = (n.draft?.lines || []).find(x => x.id === l.id);
      if (!l2 || l2.kind !== l.kind || l2.need !== l.need || l2.row !== l.row) return 'A line the contractor was shown cannot be removed or re-pointed: mark it gone instead';
      if (l.gone && l2.gone !== l.gone) return 'A removed line stays removed';
    }
    if (n.at !== o.at) return 'The labour order history can only be added to';
    const ol = o.log || [], nl = n.log || [];
    if (nl.length < ol.length || ol.some((e, i) => stable(e) !== stable(nl[i]))) return 'The labour order history can only be added to';
    if (o.cancel && n.cancel && COMM_RANK[n.cancel.comm] < COMM_RANK[o.cancel.comm]) return 'A cancellation cannot go back a step';
    if (o.cancel?.comm === 'sent' && !n.cancel) return 'A cancellation already sent cannot be withdrawn';
    if (o.cancel?.ack && n.cancel?.ack !== o.cancel.ack) return 'An acknowledged cancellation cannot be undone';
    if (o.cancel && n.cancel && o.cancel.comm === 'sent' && n.cancel.at !== o.cancel.at) return 'A cancellation already sent cannot be changed';
  }
  const rb = reviewOf(before), ra = planOf(after)?.review || [];
  if (ra.length < rb.length || rb.some((r, i) => stable(r) !== stable(ra[i]))) return 'Labour cost decisions can only be added to';
  const fb = planOf(before)?.fixes || [], fa = planOf(after)?.fixes || [];
  if (fa.length < fb.length || fb.some((f, i) => stable(f) !== stable(fa[i]))) return 'Contractor corrections can only be added to';
  return lineIntegrityProblem(before, after);
}
/* CD-653-02 (CTO Stage 3 review): the sheet line that holds recorded attendance by day, and a package's price and
   covered lines, keep what they are. Checked as a change (a problem already there before, e.g. from a 6.4.0 rollback,
   never blocks an unrelated save), inside the same transaction as the save. */
function lineFacts(ev) {
  const out = new Map(), add = (k, msg) => out.set(k, msg);
  for (const a of attOf(ev)) {
    const r = rowById(ev, a.row), need = needById(ev, a.need);
    if (!r) add('gone:' + a.row, 'A worker line with attendance by day cannot be removed');
    else if (isExtraRow(r) || isJobRow(r)) add('kind:' + a.row, 'A worker line with attendance by day cannot become a by-order or extra line');
    else if (need && r.role !== need.role) add('role:' + a.row, 'A worker line with attendance by day keeps its worker type: add a new line instead');
  }
  for (const p of planOf(ev)?.pkgs || []) {
    const price = rowById(ev, p.row);
    if (!price || !isJobRow(price)) add('pkgprice:' + p.id, 'A package’s price line cannot be removed: remove the package first');
    else if ((price.venId || '') !== p.venId) add('pkgven:' + p.id, 'A package’s price line keeps its contractor: change the package first');
    for (const c of p.covers || []) { const r = rowById(ev, c.row);
      if (!r || (r.venId || '') !== p.venId) add('pkgcover:' + p.id + ':' + c.row, 'A line in a package cannot be removed or given to another contractor: change the package first'); }
  }
  return out;
}
export function lineIntegrityProblem(before, after) {
  const was = lineFacts(before), now = lineFacts(after);
  for (const [k, msg] of now) if (!was.has(k)) return msg;
  // A dated line's contractor changes only through Correct contractor, which records the change in the same save
  const fixed = new Set((planOf(after)?.fixes || []).slice((planOf(before)?.fixes || []).length).map(f => f.row + '>' + f.to));
  for (const a of attOf(after)) {
    const r0 = rowById(before, a.row), r1 = rowById(after, a.row);
    if (r0 && r1 && (r0.venId || '') !== (r1.venId || '') && !fixed.has(a.row + '>' + (r1.venId || ''))) return 'The contractor of a line with attendance by day is changed only through Correct contractor';
  }
  return '';
}

/* ═════════════ 2. Dated attendance (design §3.3, S-A, S-B) ═════════════ */
const attOfRow = (ev, rowId) => attOf(ev).filter(a => a.row === rowId);
/* A dated line's shift totals: Σ n of ALL its entries per shift, cancelled needs included (S-A: a cancellation stops
   future readiness, never actual cost). An entry whose need is gone cannot be placed on a shift and is listed apart. */
export function datedTotals(ev, rowId) {
  const counts = {}, unplaced = [];
  for (const a of attOfRow(ev, rowId)) {
    const need = needById(ev, a.need);
    if (!need) { unplaced.push(a.id); continue; }
    counts[need.shift] = money((counts[need.shift] || 0) + a.n);
  }
  return { counts: Object.fromEntries(Object.entries(counts).filter(([, v]) => v > 0)), unplaced };
}
const rowFp = r => ({ counts: Object.fromEntries(Object.entries(r.counts || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, money(Number(v))])),
  venId: r.venId || '', role: r.role || '', rate: Number(r.rate) || 0, job: r.job === true });
/* Lines that 6.4.0 changed after 6.5.0 last wrote them (counts, contractor, worker type, rate or by-order setting), and
   dated lines it deleted. Such a line is treated as undated until the owner reviews it: its current counts and expense
   stay the truth, and nothing is overwritten (design §3.3). */
export function datedDrift(ev) {
  const out = [], dated = planOf(ev)?.dated || {};
  for (const [rowId, was] of Object.entries(dated)) {
    const r = rowById(ev, rowId);
    if (!r) { out.push({ row: rowId, gone: true, fields: [] }); continue; }
    const now = rowFp(r), fields = ['counts', 'venId', 'role', 'rate', 'job'].filter(k => stable(now[k]) !== stable(k === 'counts' ? was.counts : k === 'rate' ? Number(was.rate) || 0 : k === 'job' ? was.job === true : was[k] || ''));
    if (fields.length) out.push({ row: rowId, gone: false, fields, from: { ...was }, to: now });
  }
  return out;
}
export const isDated = (ev, rowId) => !!planOf(ev)?.dated?.[rowId] && !datedDrift(ev).some(d => d.row === rowId);

/* The sheet lines and plan to save, with every dated line's counts written from its entries (design §8). The caller
   puts both into the SAME checked save as the expense changes from the existing sheet save (atomicity, §17).
   `rowIds`: lines to date now (Split by day, or a first entry); lines already dated stay dated unless they drifted. */
export function applyDatedAttendance(ev, rowIds = [], driftFrom = ev) {
  // `driftFrom`: the event as stored. Unsaved edits on the open sheet (a new rate) are not an older version's change.
  const plan = planOf(ev) || {}, dated = { ...(plan.dated || {}) }, drift = new Set(datedDrift(driftFrom).map(d => d.row));
  const want = new Set([...Object.keys(dated).filter(id => !drift.has(id)), ...rowIds]);
  const rows = sheetRows(ev).map(r => {
    if (!want.has(r.id) || isExtraRow(r) || isJobRow(r)) return r;
    const { counts, unplaced } = datedTotals(ev, r.id);
    if (unplaced.length) throw new Error('Some attendance for ' + (r.role || 'a line') + ' is on a day that no longer exists. Nothing was saved.');
    const next = { ...r, counts };
    dated[r.id] = rowFp(next);
    return next;
  });
  for (const id of Object.keys(dated)) if (!rows.some(r => r.id === id) && !drift.has(id)) delete dated[id];
  return { rows, labourPlan: { ...plan, dated } };
}
/* Split by day: dated entries for an undated line must add up exactly to its existing counts per shift. */
export function splitAddsUp(ev, rowId) {
  const r = rowById(ev, rowId);
  if (!r) return false;
  return stable(rowFp(r).counts) === stable(datedTotals(ev, rowId).counts);
}

/* ═════════════ 3. Order terms, the change matrix and confirmations (design §5, §7.1) ═════════════ */
const svcDate = (ev, svcId) => { const s = svcId ? eventServices(ev).services.find(x => x.id === svcId) : null; return s?.date || ev?.date || ''; };
const svcGuests = (ev, svcId) => { if (!svcId) return Number(ev?.guests) || 0; const s = eventServices(ev).services.find(x => x.id === svcId); return s ? Number(s.guests) || 0 : Number(ev?.guests) || 0; };
/* What a line promises right now, from the draft and the live sheet and event (so a change made on 6.4.0 is caught too) */
export function lineTerms(ev, order, line) {
  if (line.kind === 'shift') {
    const n = needById(ev, line.need);
    return { id: line.id, kind: 'shift', need: line.need, role: n?.role || '', date: n?.date || '', shift: n?.shift || '', time: line.time || n?.time || '', ends: n?.ends || 'same', qty: line.qty };
  }
  const r = rowById(ev, line.row);
  return { id: line.id, kind: 'cook', row: line.row, role: r?.role || '', date: r?.date || '', time: line.time || r?.time || '', meal: r?.meal || '', svc: r?.svc || '',
    svcDate: svcDate(ev, r?.svc), guests: svcGuests(ev, r?.svc), dishes: [...(r?.dishes || [])].sort(), items: r?.items || '', qty: line.qty ?? null };
}
export function currentTerms(ev, order) {
  return { venue: ev?.venue || '', evDate: ev?.date || '', note: order.draft?.note || '', ingr: !!order.draft?.ingr, rates: !!order.draft?.rates,
    lines: (order.draft?.lines || []).filter(l => lineActive(ev, order, l, true)).map(l => lineTerms(ev, order, l)) };
}
const SHIFT_INVALID = ['need', 'role', 'date', 'shift', 'time', 'ends'];
const COOK_INVALID = ['row', 'role', 'date', 'time', 'meal', 'svc', 'svcDate', 'guests', 'dishes', 'items', 'qty'];
const COOK_OPTIONAL = new Set(['svcDate']);   // not in terms written before this field existed: compared only when recorded
/* One line, then vs now: does a confirmation stay valid, and must the contractor be told? (§7.1) */
export function compareLine(was, now, wasOrder = {}, nowOrder = {}) {
  if (!was) return { invalid: true, tell: true, changes: ['added'] };
  if (!now) return { invalid: true, tell: true, changes: ['gone'] };
  const fields = now.kind === 'cook' ? COOK_INVALID : SHIFT_INVALID;
  const changes = fields.filter(k => !(COOK_OPTIONAL.has(k) && was[k] === undefined) && stable(was[k] ?? '') !== stable(now[k] ?? ''));
  let invalid = changes.length > 0;
  if (now.kind === 'shift' && was.qty !== now.qty) changes.push(now.qty > was.qty ? 'more' : 'fewer');   // never invalidates: counted up to qty
  if ((wasOrder.venue ?? '') !== (nowOrder.venue ?? '')) { changes.push('venue'); invalid = true; }
  // The event moved: every line needs its days checked and confirming again, even if its own dates did not change
  if (wasOrder.evDate && nowOrder.evDate && wasOrder.evDate !== nowOrder.evDate) { changes.push('event-moved'); invalid = true; }
  if (now.kind === 'cook' && !!wasOrder.ingr !== !!nowOrder.ingr) { changes.push('ingr'); invalid = true; }
  return { invalid, tell: changes.length > 0, changes };
}
const exposedMsgs = order => (order.messages || []).filter(m => EXPOSED.has(m.status));
const newestExposed = order => exposedMsgs(order).filter(m => m.kind !== 'cancel').slice(-1)[0] || null;
/* A line counts while its order is not cancelled, the line is not gone and (shift lines) its need is not cancelled */
export function lineActive(ev, order, line, ignoreOrderCancel = false) {
  if (line.gone || (!ignoreOrderCancel && order.cancel)) return false;
  if (line.kind === 'shift') { const n = needById(ev, line.need); return !n || !n.cancel; }
  return true;
}
/* What is wrong with an order as a CURRENT commitment (CD-651-03). A rolled-back 6.4.0 may delete a sheet line or a
   contractor, and the data must still load and keep its history; such a line is kept, flagged for review and never
   counted as ordered or confirmed. `vendors` (optional): the contractor list, to spot a removed contractor. */
export function lineProblem(ev, order, line, vendors = null) {
  if (vendors && !vendors.some(v => v.id === order.venId)) return 'contractor-removed';
  if (line.kind === 'shift' && !needById(ev, line.need)) return 'need-removed';
  if (line.kind === 'cook' && !rowById(ev, line.row)) return 'line-removed';
  return '';
}
/* The event (or a cook line's service) moved since the order was made or last reviewed: the days must be checked */
export const eventMoved = (ev, order) => !!(order.forDate && ev?.date && order.forDate !== ev.date);
export function orderProblems(ev, order, vendors = null) {
  const out = [];
  if (eventMoved(ev, order)) out.push({ line: null, problem: 'event-moved', from: order.forDate, to: ev.date });
  for (const l of order.draft?.lines || []) { if (l.gone) continue; const p = lineProblem(ev, order, l, vendors); if (p) out.push({ line: l.id, problem: p }); }
  return out;
}
// Counts toward readiness: active, with every reference present, on an order not waiting for the moved-event check
const lineCounts = (ev, order, line, vendors) => lineActive(ev, order, line) && !lineProblem(ev, order, line, vendors) && !eventMoved(ev, order);
/* A line's current confirmation, from the log (latest confirmed / declined entry). It is valid only while every
   confirmation-relevant term is unchanged since the message it answered. */
export function lineConfirmation(ev, order, line) {
  const last = (order.log || []).filter(e => e.line === line.id && (e.k === 'confirmed' || e.k === 'declined')).slice(-1)[0];
  if (!last) return { state: 'none' };
  if (last.k === 'declined') return { state: 'declined', v: last.v };
  const msg = (order.messages || []).find(m => m.v === last.v && EXPOSED.has(m.status));
  const was = msg?.terms?.lines?.find(t => t.id === line.id);
  const cmp = compareLine(was, lineTerms(ev, order, line), msg?.terms || {}, currentTerms(ev, order));
  return { state: cmp.invalid ? 'changed' : 'valid', v: last.v, to: last.to ?? null, changes: cmp.changes };
}
/* What has changed since the contractor was last told (any line, the instructions, lines added or removed) */
export function untoldChanges(ev, order) {
  const msg = newestExposed(order);
  if (!msg) return [];
  const now = currentTerms(ev, order), out = [];
  if (now.note !== (msg.terms.note || '')) out.push({ line: null, changes: ['note'] });
  if (now.venue !== (msg.terms.venue || '')) out.push({ line: null, changes: ['venue'] });
  if (msg.terms.evDate && now.evDate !== msg.terms.evDate) out.push({ line: null, changes: ['event-moved'] });
  if (now.ingr !== !!msg.terms.ingr && now.lines.some(l => l.kind === 'cook')) out.push({ line: null, changes: ['ingr'] });
  const ids = new Set([...msg.terms.lines.map(t => t.id), ...now.lines.map(t => t.id)]);
  for (const id of ids) {
    const was = msg.terms.lines.find(t => t.id === id), cur = now.lines.find(t => t.id === id);
    const cmp = compareLine(was, cur, {}, {});
    if (cmp.tell) out.push({ line: id, changes: cmp.changes });
  }
  return out;
}
/* Order state (§5), in priority order */
export function orderState(ev, order, vendors = null) {
  if (order.cancel) return { state: 'cancelled', comm: order.cancel.comm, ack: !!order.cancel.ack };
  const problems = orderProblems(ev, order, vendors);
  if (problems.length) return { state: 'review', problems };   // never counted, never silently moved or reconfirmed
  const msg = newestExposed(order);
  if (!msg) return { state: 'draft' };
  const untold = untoldChanges(ev, order);
  if (untold.length) return { state: 'untold', untold };
  const active = (order.draft.lines || []).filter(l => lineActive(ev, order, l));
  const conf = active.map(l => ({ l, c: lineConfirmation(ev, order, l) }));
  const ok = ({ l, c }) => c.state === 'valid' && (l.kind === 'cook' || (c.to ?? 0) >= l.qty);
  /* CTO Stage 2 review, case 1: the contractor may reply to a message that was opened or copied but never marked
     sent. The reply is a real commitment and counts; the message stays "not marked sent" (`unsent`), because
     WhatsApp delivery was never recorded and is never assumed. */
  const unsent = msg.status !== 'sent';
  if (conf.length && conf.every(({ c }) => c.state === 'declined')) return { state: 'declined', unsent };   // answered: nobody is coming, not "awaiting reply"
  if (!conf.some(({ c }) => c.state === 'valid')) return unsent ? { state: msg.status } : { state: 'sent' };
  // Case 2: a reduction was sent after they confirmed more: still waiting for them to accept the smaller number
  if (active.some(l => reductionAck(order, l).pending)) return { state: 'ack', unsent };
  return conf.every(ok) ? { state: 'confirmed', unsent } : { state: 'partly', unsent };
}

/* ═════════════ 4. Readiness per need (§6.1) and cook jobs (§6.3) ═════════════ */
export function needReadiness(ev, need, vendors = null) {
  const out = { need: need.id, required: need.req ?? null, cancelled: !!need.cancel, ordered: 0, confirmed: 0, offeredAbove: 0, short: null, overCommitted: 0,
    stillExpected: [], ackPending: [], review: [], actual: 0, recorded: false, byContractor: {} };
  for (const order of ordersOf(ev)) for (const line of order.draft?.lines || []) {
    if (line.kind !== 'shift' || line.need !== need.id) continue;
    // What the contractor is known to expect: the figure last SENT, or the number they themselves confirmed (a reply
    // to a message only opened or copied is a real commitment too), whichever is larger
    const told = Math.max(toldQty(order, line), commitQty(order, line)), counts = lineCounts(ev, order, line, vendors);
    if (!line.gone && lineActive(ev, order, line) && !counts) out.review.push({ order: order.id, venId: order.venId, line: line.id, problem: lineProblem(ev, order, line, vendors) || 'event-moved' });
    if (counts) {
      out.ordered += line.qty;
      const c = lineConfirmation(ev, order, line);
      const by = out.byContractor[order.venId] ||= { ordered: 0, confirmed: 0, actual: 0 };
      by.ordered += line.qty;
      if (c.state === 'valid' || c.state === 'declined') by.replied = true;
      if (c.state === 'changed') by.stale = true;   // a confirmation of terms that changed since: not a reply of 0
      if (c.state === 'declined') by.declined = (by.declined || 0) + line.qty;
      if (c.state === 'valid') { const to = c.to ?? 0; out.confirmed += Math.min(to, line.qty); out.offeredAbove += Math.max(0, to - line.qty); by.confirmed += Math.min(to, line.qty); }
      // A reduction counts as told only once its message is marked sent: until then the contractor still expects more
      const ack = reductionAck(order, line);
      if (ack.pending) out.ackPending.push({ order: order.id, venId: order.venId, line: line.id, told: ack.confirmed, now: line.qty, kind: 'reduction' });
      else if (told > line.qty) out.stillExpected.push({ order: order.id, venId: order.venId, line: line.id, told, now: line.qty, step: pendingStep(order) });
    } else if (told > 0 && !toldGone(order, line)) {
      // Cancelled (order, line or need) after the contractor was told: still expected until the news is marked sent
      out.stillExpected.push({ order: order.id, venId: order.venId, line: line.id, told, now: 0, step: pendingStep(order) });
    } else if (told > 0 && order.cancel?.comm === 'sent' && !order.cancel.ack) {
      out.ackPending.push({ order: order.id, venId: order.venId, line: line.id, told, kind: 'cancel' });
    } else if (removalAck(order, line).pending) {
      // Removed after they confirmed it; the removal was sent; they have not accepted it yet (CTO Stage 2 review)
      out.ackPending.push({ order: order.id, venId: order.venId, line: line.id, told, kind: 'removal' });
    }
  }
  const unverified = new Set(datedDrift(ev).map(d => d.row));
  out.unverified = 0;
  for (const a of attOf(ev).filter(a => a.need === need.id)) {
    // Register F: entries on a line an older version changed are not verified per-day attendance until placed again
    if (unverified.has(a.row)) { out.unverified = money(out.unverified + a.n); continue; }
    out.actual = money(out.actual + a.n); out.recorded = true;
    const venId = rowById(ev, a.row)?.venId || '';
    const by = out.byContractor[venId] ||= { ordered: 0, confirmed: 0, actual: 0 };
    by.actual = money(by.actual + a.n); by.att = true;
  }
  if (out.required !== null && !out.cancelled) {
    out.short = Math.max(0, out.required - out.confirmed);
    out.overCommitted = Math.max(0, out.confirmed + out.offeredAbove - out.required);
  }
  return out;
}
/* CD-651-01: the contractor knows only what was SENT. Opening WhatsApp or copying freezes a message (it may have left
   the phone) but is not proof it was sent: the earlier sent figure stays the contractor's understanding until the owner
   marks the newer message sent. `pendingStep`: where the news stands now (not yet prepared, prepared, opened, copied). */
const sentMsgs = order => (order.messages || []).filter(m => m.status === 'sent');
function toldQty(order, line) {
  const m = sentMsgs(order).filter(m => m.kind !== 'cancel').slice(-1)[0];
  const t = m?.terms?.lines?.find(x => x.id === line.id);
  return t ? Number(t.qty) || 0 : 0;
}
// Told that a line is no longer needed: the newest SENT message is a cancellation (with the order's cancellation marked
// sent), or a newer sent order message leaves the line out
function toldGone(order, line) {
  const m = sentMsgs(order).slice(-1)[0];
  if (!m) return false;
  if (m.kind === 'cancel') return order.cancel?.comm === 'sent' || !order.cancel;
  return !m.terms?.lines?.some(x => x.id === line.id);
}
/* The number of people the contractor last said can come on this line (any message they were shown); 0 after a decline */
function commitQty(order, line) {
  const last = (order.log || []).filter(e => e.line === line.id && (e.k === 'confirmed' || e.k === 'declined')).slice(-1)[0];
  return last?.k === 'confirmed' ? Number(last.to) || (line.kind === 'cook' ? 1 : 0) : 0;
}
const repliedSince = (order, line, v) => (order.log || []).some(e => e.line === line.id && (e.k === 'confirmed' || e.k === 'declined') && e.v >= v);
/* CTO Stage 2 review, case 2: they confirmed 20, the order was cut to 16 and the reduction was SENT. The sheet shows 16,
   but until they reply to that reduction (or a later message) they may still send 20: the acknowledgement is pending.
   Being sent is communication; their reply is acknowledgement; the two are never merged. */
export function reductionAck(order, line) {
  if (line.kind !== 'shift' || line.gone || order.cancel) return { pending: false };
  const confirmed = commitQty(order, line), told = toldQty(order, line);
  if (!(confirmed > line.qty) || told > line.qty) return { pending: false, confirmed };   // nothing reduced below their word, or not yet sent
  const v = sentMsgs(order).filter(m => m.kind !== 'cancel' && (m.terms?.lines || []).some(t => t.id === line.id && t.qty === line.qty)).slice(-1)[0]?.v || 0;
  return { pending: !!v && !repliedSince(order, line, v), confirmed, now: line.qty, v };
}
/* A line removed from the order (not the whole order cancelled) after the contractor had confirmed it: once a message
   leaving it out is SENT, their acceptance of the removal is pending until recorded. The acknowledgement is logged
   against the removed line; the line stays removed and nothing else (attendance, expenses) changes. */
const removalMsg = (order, line) => sentMsgs(order).filter(m => m.kind !== 'cancel' && !(m.terms?.lines || []).some(t => t.id === line.id)
  && (order.messages || []).some(p => p.v < m.v && EXPOSED.has(p.status) && (p.terms?.lines || []).some(t => t.id === line.id))).slice(-1)[0] || null;
export function removalAck(order, line) {
  if (!line.gone || order.cancel) return { pending: false };
  const confirmed = commitQty(order, line), m = removalMsg(order, line);
  if (!(confirmed > 0) || !m) return { pending: false, confirmed };
  const done = (order.log || []).some(e => e.k === 'removal-ack' && e.line === line.id && e.v >= m.v);
  return { pending: !done, confirmed, v: m.v };
}
function pendingStep(order) {
  const lastSent = sentMsgs(order).slice(-1)[0]?.v || 0;
  const newer = (order.messages || []).filter(m => m.v > lastSent).slice(-1)[0];
  return newer ? newer.status : 'not-prepared';
}
export function cookJob(ev, rowId, vendors = null) {
  let state = 'not-ordered', team = null, anyDeclined = false, anyAwaiting = false;
  for (const order of ordersOf(ev)) for (const line of order.draft?.lines || []) {
    if (line.kind !== 'cook' || line.row !== rowId || !lineCounts(ev, order, line, vendors)) continue;
    const c = lineConfirmation(ev, order, line);
    if (c.state === 'valid') { state = 'covered'; team = c.to ?? team; }
    else if (c.state === 'declined') anyDeclined = true; else anyAwaiting = true;
  }
  if (state !== 'covered') state = anyAwaiting ? 'awaiting' : anyDeclined ? 'declined' : 'not-ordered';
  return { state, team };
}
/* 6.4.0's `confirmed` flag on a cook line: true while at least one active order line for it has a valid acceptance.
   Recalculated from all orders in the same save; it never makes an expense. */
export const cookConfirmedFlag = (ev, rowId, vendors = null) => cookJob(ev, rowId, vendors).state === 'covered';

/* ═════════════ 5. Timing (§6.4): injected clock ═════════════ */
export function reportingMoment(date, time) {
  if (!isDate(date)) return null;
  const [y, m, d] = date.split('-').map(Number), [h, mi] = isTime(time) && time ? time.split(':').map(Number) : [0, 0];
  return new Date(y, m - 1, d, h, mi);
}
/* CD-651-04: the deadline is the earliest reporting moment of anything still not covered: a contractor's line that is
   not fully confirmed reports at its own time (line.time, else the need's); the part not yet ordered at the need's time.
   Afterwards: 'after' once every reporting moment for the need (need and contractor lines) has passed. */
const lineMoment = (need, line) => reportingMoment(need.date, line?.time || need.time || '');
export function needTimingDetail(ev, need, now, vendors = null) {
  const at = reportingMoment(need.date, need.time || '');
  if (!at || need.cancel) return { state: 'later', at: null };
  const r = needReadiness(ev, need, vendors), gaps = [], all = [at];
  for (const order of ordersOf(ev)) for (const line of order.draft?.lines || []) {
    if (line.kind !== 'shift' || line.need !== need.id || !lineCounts(ev, order, line, vendors)) continue;
    const m = lineMoment(need, line); all.push(m);
    const c = lineConfirmation(ev, order, line);
    if (!(c.state === 'valid' && (c.to ?? 0) >= line.qty)) gaps.push({ at: m, venId: order.venId, line: line.id });
  }
  if (r.required === null || r.required > r.ordered) gaps.push({ at, venId: '', line: null });   // not decided, or not yet ordered
  if (all.every(m => m <= now)) return { state: 'after', at: new Date(Math.max(...all)) };
  if (r.short === 0 && r.required !== null) return { state: 'later', at: null };
  const next = gaps.filter(g => g.at > now).sort((a, b) => a.at - b.at)[0] || gaps.sort((a, b) => a.at - b.at)[0];
  if (!next) return { state: 'later', at: null };
  const hours = (next.at - now) / 3600000;
  return { state: hours <= 24 ? 'urgent' : hours <= 48 ? 'warning' : 'later', at: next.at, venId: next.venId, line: next.line };
}
export const needTiming = (ev, need, now, vendors = null) => needTimingDetail(ev, need, now, vendors).state;

/* ═════════════ 6. Labour cost check (§9, S-A to S-F; Stage 4: register D, G, H and labour meals) ═════════════
   Lists every labour cost item; each is resolved by data or by the owner's decision in labourPlan.review. A decision
   resolves its item only while it is still allowed for the facts now (`allow`) and its fingerprint is unchanged (S-F).
   Nothing here creates an expense. Stage 4:
   - D: transport, loading/unloading, overtime, mukadam fee and other work are five items per contractor, each resolved
     on its own (a line of that kind, a valid package that includes it, or a decision); one never resolves another.
   - G: "Final amount confirmed" (and "Paid directly") needs that contractor's labour cost recorded on the event;
     otherwise only "Bill expected" or an explained "No charge" are offered.
   - Packages count only while valid (price line present, by order with a charge, same contractor, covering that
     contractor's own shift lines, no line in two packages, one package per price line). An invalid one reopens
     everything it was covering.
   - Labour meals: recorded separately (linked to the existing expenses they were recorded under), included in the
     event's food costs (needs food costs on the event), or not applicable. Never an automatic expense.
   - H: each item's fingerprint holds the facts its decision rests on. */
export const EXTRA_CATS = ['travel', 'loading', 'overtime', 'fee', 'other'];
const NO_LINE_CATS = ['loading', 'overtime'];   // no sheet line of their own: recorded on an "other work" line, or decided
const EXTRA_EN = { travel: 'Transport', loading: 'Loading and unloading', overtime: 'Overtime', fee: 'Mukadam or contractor fee', other: 'Other work' };
const ALLOWED = { need: [], ord: [], rate: ['nocharge'], cook: ['nocharge'], exp: ['expected', 'nocharge'], bill: ['final', 'paiddirect', 'expected', 'nocharge'], extra: ['included', 'na', 'recorded', 'expected'],
  pkg: [], pkgrate: ['extra'], pkgincl: ['extra'], pkgover: ['extra', 'included'], cxl: ['nocharge', 'expected', 'recorded', 'included'], meals: ['recorded', 'included', 'na'], drift: ['undated'], dup: ['distinct'] };
const latestDecision = (ev, key) => reviewOf(ev).filter(r => r.key === key).slice(-1)[0] || null;
const labourExpensesOf = (ev, expenses) => {
  const ids = new Set(Object.values(ev?.labour?.expIds || {}));
  return expenses.filter(x => x.evId === ev.id && !x.draft && (ids.has(x.id) || x.cat === 'Labour'));
};
/* CD-654-01: the recorded expense behind a priced sheet line. The sheet's own expense for the line's key (the
   authoritative labExpKey, or an older sheet's key), saved, with an amount; else an expense typed by hand for the
   same item and contractor (a shared-bill part counts with its own amount). Never another contractor's or another
   item's expense. */
const lineEvidence = (ev, expenses, r) => {
  const live = expenses.filter(x => x.evId === ev.id && !x.draft && toPaise(x.amt) > 0), key = labExpKey(r), id = expIdOf(ev, key, r);
  const [cat, head] = key.split('|');
  // Stage 5 R1: the id the sheet keeps is evidence only while that expense is still this event's, this item's and this
  // contractor's (an expense edited to another contractor or head no longer proves this line)
  const sheet = id ? live.filter(x => x.id === id && x.cat === cat && x.head === head && (x.venId || '') === (r.venId || '')) : [];
  if (sheet.length) return sheet;
  const sheetIds = new Set(Object.values(ev?.labour?.expIds || {}));
  return live.filter(x => !sheetIds.has(x.id) && x.cat === cat && x.head === head && (x.venId || '') === (r.venId || ''));
};
const evidenceFp = xs => xs.map(x => [x.id, toPaise(x.amt), x.cat, x.head || '', x.venId || '', x.split?.total ?? null]).sort();
const venCostP = (ev, expenses, venId) => labourExpensesOf(ev, expenses).filter(x => (x.venId || '') === venId).reduce((s, x) => s + toPaise(x.amt), 0);
/* Why each package does not count (package id → reason); a package not listed is valid */
export function packageProblems(ev) {
  const pkgs = pkgsOf(ev), out = new Map(), uses = new Map();
  for (const p of pkgs) for (const c of p.covers || []) { const k = c.need + '|' + c.row; uses.set(k, (uses.get(k) || 0) + 1); }
  for (const p of pkgs) {
    const price = rowById(ev, p.row);
    let why = '';
    if (!price) why = 'price-removed';
    else if (!isJobRow(price) || !(Number(price.rate) > 0 || Number(price.final) > 0)) why = 'no-price';
    else if (!p.venId || (price.venId || '') !== p.venId) why = 'contractor';
    else if (!(p.covers || []).length) why = 'empty';
    else if (p.covers.some(c => { const r = rowById(ev, c.row); return !r || !needById(ev, c.need) || isExtraRow(r) || isJobRow(r) || (r.venId || '') !== p.venId; })) why = 'cover';
    else if (p.covers.some(c => uses.get(c.need + '|' + c.row) > 1) || pkgs.filter(o => o.row === p.row).length > 1) why = 'overlap';
    if (why) out.set(p.id, why);
  }
  return out;
}
export function contractorFp(ev, expenses, venId) {
  const rows = sheetRows(ev).filter(r => (r.venId || '') === venId);
  const ids = new Set(rows.map(r => r.id)), bad = packageProblems(ev);
  return fingerprint({
    rows: rows.map(r => ({ ...r })), att: attOf(ev).filter(a => ids.has(a.row)).map(a => [a.need, a.row, a.n]),
    pkgs: pkgsOf(ev).filter(p => p.venId === venId).map(p => [p.row, p.covers, p.incl || [], bad.get(p.id) || '']), bill: ev?.labour?.billTotal || 0,
    exp: labourExpensesOf(ev, expenses).filter(x => (x.venId || '') === venId).map(x => [x.id, toPaise(x.amt), x.split?.total ?? null]).sort()
  });
}
export function labourCostCheck(ev, expenses = [], now = new Date()) {
  const items = [];
  expenses = expenses.filter(x => x.evId === ev?.id);   // every item is about this event's own costs (and Home calls this per event)
  // Stage 4: an event with labour orders is checked too, even before any shift was planned (quick sheets stay as they are)
  if (!hasPlan(ev) && !ordersOf(ev).length) return { applies: false, items, open: [], pending: [], stale: [] };
  const rows = sheetRows(ev), att = attOf(ev), pkgs = pkgsOf(ev), bad = packageProblems(ev), good = pkgs.filter(p => !bad.has(p.id));
  const add = (key, kind, data, en, extra = {}) => items.push({ key, kind, data, en, fp: extra.fp ?? fingerprint([key, extra.basis ?? null]), ...extra });
  const covered = new Set(good.flatMap(p => p.covers.map(c => c.need + '|' + c.row)));
  const pastNeed = n => { const at = reportingMoment(n.date, n.time || ''); return at && at <= now; };
  const held = (reportingMoment(ev.date, '') || now) <= now;
  // 1. A need whose reporting moment has passed with no attendance entry at all, order or not (S-E)
  for (const n of needsOf(ev)) {
    const entries = att.filter(a => a.need === n.id);
    if (n.cancel && !entries.length) continue;   // called off before any work: nothing to record
    const venMoment = v => { const ms = ordersOf(ev).filter(o => o.venId === v && !o.cancel).flatMap(o => (o.draft?.lines || []).filter(l => l.kind === 'shift' && l.need === n.id && !l.gone)).map(l => lineMoment(n, l)).filter(Boolean);
      return ms.length ? new Date(Math.min(...ms)) : null; };
    const anyPast = pastNeed(n) || ordersOf(ev).some(o => !o.cancel && (o.draft?.lines || []).some(l => l.kind === 'shift' && l.need === n.id && !l.gone && lineMoment(n, l) <= now));
    // CD-654-02: once the event has started, work still to come (the overnight shift, next-day loading) stays open until
    // its attendance is recorded or it is called off, so the event cannot be called complete before that work is done
    if (!anyPast) { if (held && !n.cancel) add('need:' + n.id, 'need', entries.length > 0, 'Work still to come: record its attendance, or call it off', { need: n.id, later: true, basis: entries.map(a => [a.row, a.n]) }); continue; }
    if (pastNeed(n))
    add('need:' + n.id, 'need', entries.length > 0, 'Attendance not recorded', { need: n.id, basis: entries.map(a => [a.row, a.n]) });
    // 2. A contractor with an order or confirmation on this need, but no entry on any of their lines
    const vens = new Set();
    for (const o of ordersOf(ev)) if ((o.draft?.lines || []).some(l => l.kind === 'shift' && l.need === n.id && !l.gone) && !o.cancel) vens.add(o.venId);
    for (const v of vens) {
      const when = venMoment(v); if (!when) continue;
      const has = entries.some(a => (rowById(ev, a.row)?.venId || '') === v);
      // Stage 5 R1: each contractor at their own reporting time. One contractor's attendance never covers another who has
      // not reported yet: after the event started, that contractor's work is open as still to come.
      if (when > now) { if (held) add(`ord:${n.id}:${v}`, 'ord', has, 'Work still to come: record its attendance, or call it off', { need: n.id, venId: v, later: true, basis: has }); continue; }
      add(`ord:${n.id}:${v}`, 'ord', has, 'Ordered from this contractor, attendance not recorded', { need: n.id, venId: v, basis: has });
    }
  }
  // 3. Attended worker-shifts on a line with no rate, no valid package and no bill total
  for (const r of rows.filter(r => !isExtraRow(r) && !isJobRow(r))) {
    const worked = att.filter(a => a.row === r.id && a.n > 0);
    const heads = worked.length ? worked.reduce((s, a) => s + a.n, 0) : rowHeads(r);
    if (!heads || Number(r.rate) > 0 || ev.labour?.billTotal) continue;
    if (worked.length && worked.every(a => covered.has(a.need + '|' + r.id))) continue;
    if (!worked.length && good.some(p => p.covers.some(c => c.row === r.id))) continue;
    add('rate:' + r.id, 'rate', false, 'Workers recorded with no rate', { row: r.id, venId: r.venId || '', basis: [r.role, r.venId || '', heads, [...covered].filter(k => k.endsWith('|' + r.id))] });
  }
  // 4. A cook job done with no agreed or final charge
  for (const r of rows.filter(isJobRow)) {
    const due = r.date ? (reportingMoment(r.date, r.time || '') || now) <= now : (reportingMoment(ev.date, '') || now) <= now;
    if (!due || Number(r.rate) > 0 || Number(r.final) > 0 || !(Number(r.people) > 0 || r.confirmed || (r.dishes || []).length || r.items)) continue;
    add('cook:' + r.id, 'cook', false, 'Cook job with no charge', { row: r.id, venId: r.venId || '', basis: [r.role, r.venId || '', r.people || 0] });
  }
  // 4b. CD-654-01: a priced line is a cost only once its expense is recorded. One item per expense key with a charge and
  //     no recorded expense (deleted, never saved, a package price not saved): Bill expected later, or an explained No charge.
  const charged = r => isExtraRow(r) ? Number(r.count) > 0 && Number(r.rate) > 0 : isJobRow(r) ? Number(r.rate) > 0 || Number(r.final) > 0
    : Number(r.rate) > 0 && (att.some(a => a.row === r.id && a.n > 0) || rowHeads(r) > 0);
  // Stage 5 R1: a by-order cook's separately charged transport (fare, not included) is saved on the contractor's transport
  // expense, so it needs that expense too, and it is a transport line of that contractor for the extras check
  const fares = rows.filter(r => isJobRow(r) && !r.fareIn && Number(r.fare) > 0).map(r => ({ id: r.id + '~fare', kind: 'x', extra: 'travel', label: '', count: 1, rate: Number(r.fare), ...(r.venId ? { venId: r.venId } : {}) }));
  const byKey = new Map(); for (const r of [...rows, ...fares].filter(charged)) { const k = labExpKey(r); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(r); }
  const hasEvidence = new Map([...byKey].map(([k, rs]) => [k, lineEvidence(ev, expenses, rs[0]).length > 0]));
  for (const [k, rs] of byKey) if (!hasEvidence.get(k))
    add('exp:' + k, 'exp', false, 'Priced, but no expense recorded', { venId: rs[0].venId || '', row: rs[0].id, basis: [k, rs.map(r => [r.id, r.rate || 0, r.final || 0, r.count || 0, rowHeads(r)])] });
  // A line counts as recorded with its expense: priced lines by the check above; a line with no amount on the sheet only
  // when an expense for that item and contractor was recorded (by hand, or an older sheet's expense it kept)
  const recordedLine = r => !!r && (charged(r) ? hasEvidence.get(labExpKey(r)) : lineEvidence(ev, expenses, r).length > 0);
  // 5 & 6. Per contractor with labour on the event: the final amount (G) and each kind of extra (D)
  const vens = new Set();
  for (const r of rows) if (isExtraRow(r) ? Number(r.count) > 0 : rowHeads(r) > 0 || (isJobRow(r) && (Number(r.rate) > 0 || Number(r.final) > 0))) vens.add(r.venId || '');
  for (const a of att) if (a.n > 0) vens.add(rowById(ev, a.row)?.venId || '');
  for (const v of vens) {
    const fp = contractorFp(ev, expenses, v), recP = venCostP(ev, expenses, v);
    add('bill:' + (v || '-'), 'bill', false, v ? 'Final amount from this contractor' : 'Final amount for workers paid directly',
      { venId: v, fp, recorded: recP / 100, allow: recP > 0 ? ['final', 'paiddirect', 'expected', 'nocharge'] : ['expected', 'nocharge'] });
    // CD-654-01: an extra line counts only with its expense recorded (a rate and the sheet's or a hand-typed expense, or
    // this contractor's bill total recorded); a count with no amount, or a deleted expense, leaves the extra open.
    const billed = Number(ev.labour?.billTotal) > 0 && venCostP(ev, expenses, v) > 0;
    const extraRows = k => [...rows, ...fares].filter(r => isExtraRow(r) && (r.venId || '') === v && r.extra === k && Number(r.count) > 0);
    const lines = k => extraRows(k).map(r => [r.id, r.count, r.rate || 0, recordedLine(r) || billed]);
    const other = lines('other');
    for (const k of EXTRA_CATS) {
      const own = NO_LINE_CATS.includes(k) ? [] : lines(k);
      const inPkg = good.some(p => p.venId === v && (p.incl || []).includes(k) && recordedLine(rowById(ev, p.row)));   // the package's price recorded
      add(`extra:${k}:${v || '-'}`, 'extra', (own.length > 0 && own.every(l => l[3])) || inPkg, EXTRA_EN[k], { venId: v, cat: k, inPkg,
        allow: NO_LINE_CATS.includes(k) && other.length ? ['included', 'na', 'recorded', 'expected'] : ['included', 'na', 'expected'],
        basis: [k, own, inPkg, NO_LINE_CATS.includes(k) ? other : null] });
    }
  }
  // 7. Packages: an invalid one is an item of its own (fix or remove it); valid ones keep the double-charge guards (S-C)
  for (const p of pkgs) {
    if (bad.has(p.id)) { add('pkg:' + p.id, 'pkg', false, 'This package no longer counts', { venId: p.venId, pkg: p.id, why: bad.get(p.id), basis: [p.row, bad.get(p.id)] }); continue; }
    const price = rowById(ev, p.row);
    for (const c of p.covers) {
      const r = rowById(ev, c.row);
      if (r && Number(r.rate) > 0 && att.some(a => a.need === c.need && a.row === c.row && a.n > 0))
        add(`pkgrate:${p.id}:${c.need}:${c.row}`, 'pkgrate', false, 'Covered by the package but also charged a rate', { venId: p.venId, basis: [r.rate, att.filter(a => a.need === c.need && a.row === c.row).map(a => a.n)] });
    }
    for (const k of p.incl || []) {
      const dup = rows.filter(r => isExtraRow(r) && r.extra === k && (r.venId || '') === p.venId && Number(r.count) > 0);
      if (dup.length) add(`pkgincl:${p.id}:${k}`, 'pkgincl', false, 'Included in the package but also entered', { venId: p.venId, basis: dup.map(r => [r.id, r.count, r.rate]) });
    }
    const agreed = Number(price?.people) || 0;
    if (agreed) for (const needId of new Set(p.covers.map(c => c.need))) {
      const n = att.filter(a => a.need === needId && p.covers.some(c => c.need === needId && c.row === a.row)).reduce((s, a) => s + a.n, 0);
      if (n > agreed) add(`pkgover:${p.id}:${needId}`, 'pkgover', false, `More than the package (${agreed}): extra charge?`, { venId: p.venId, need: needId, agreed, actual: n, basis: [agreed, n, price.rate || 0, price.final || 0] });
    }
  }
  // 8. Work cancelled after the contractor was told: any charge? (S-A: cancelling never deletes cost). "Charge recorded"
  //    needs that contractor's cost on the event. The fingerprint holds the cancellation, the messages shown and attendance.
  // CD-654-04: a charge is Recorded separately or Included in an existing expense only by naming that contractor's
  // expenses on this event (their amounts are in the fingerprint: a change or deletion reopens it), else No charge or
  // Bill expected later. Some other cost of that contractor is not proof the charge was counted.
  const sentOf = o => exposedMsgs(o).map(m => [m.v, m.kind, m.status]);
  const venLinkable = v => expenses.filter(x => !x.draft && (x.venId || '') === v && toPaise(x.amt) > 0).map(x => x.id);
  const linkedFp = ids => (ids || []).map(id => { const x = expenses.find(y => y.id === id && !y.draft); return x ? evidenceFp([x])[0] : [id, null]; });
  const cxlItem = (key, o, en, basis, extra = {}) => { const linkable = venLinkable(o.venId);
    add(key, 'cxl', false, en, { venId: o.venId, linkable, link: ['recorded', 'included'], allow: ['nocharge', 'expected', ...(linkable.length ? ['recorded', 'included'] : [])],
      fpFor: dec => fingerprint([key, basis, ['recorded', 'included'].includes(dec?.d) ? linkedFp(dec.exp) : null]), ...extra }); };
  const everTold = (o, l) => sentMsgs(o).some(m => m.kind !== 'cancel' && m.terms?.lines?.some(x => x.id === l.id && Number(x.qty) > 0));
  const attOn = (v, needIds) => att.filter(a => needIds.includes(a.need) && (rowById(ev, a.row)?.venId || '') === v).map(a => [a.need, a.row, a.n]);
  for (const o of ordersOf(ev)) {
    const told = exposedMsgs(o).some(m => m.kind !== 'cancel');
    const needIds = (o.draft?.lines || []).filter(l => l.kind === 'shift').map(l => l.need);
    if (o.cancel && told) cxlItem('cxl:' + o.id, o, 'Cancelled after the contractor was told: any charge?', [o.cancel.at, sentOf(o), attOn(o.venId, needIds)]);
    else if (!o.cancel && told) for (const l of o.draft?.lines || []) {
      const n = l.kind === 'shift' ? needById(ev, l.need) : null;
      if (n?.cancel && toldQty(o, l) > 0) cxlItem(`cxl:${o.id}:${l.id}`, o, 'Shift cancelled after the contractor was told: any charge?', [n.cancel.at, toldQty(o, l), sentOf(o), attOn(o.venId, [n.id])], { need: n.id });
      else if (l.gone && everTold(o, l)) cxlItem(`cxl:${o.id}:${l.id}`, o, 'Removed from the order after the contractor was told: any charge?', [l.gone, sentOf(o), l.kind === 'shift' ? attOn(o.venId, [l.need]) : null], l.kind === 'shift' ? { need: l.need } : {});
    }
  }
  // 9. Labour meals: recorded separately (linked to their expenses), included in the event's food costs, or not applicable
  if ((reportingMoment(ev.date, '') || now) <= now) {
    const evExp = expenses.filter(x => x.evId === ev.id && !x.draft);
    const food = evExp.filter(x => x.cat === 'Raw Material').map(x => [x.id, toPaise(x.amt)]).sort();
    const linkable = evExp.filter(x => x.cat !== 'Labour').map(x => x.id);
    const linked = ids => (ids || []).map(id => { const x = evExp.find(y => y.id === id); return x ? [id, toPaise(x.amt), x.cat, x.head || ''] : [id, null]; });
    add('meals', 'meals', false, 'Meals for labour', { linkable, link: ['recorded'], allow: ['na', ...(food.length ? ['included'] : []), ...(linkable.length ? ['recorded'] : [])],
      fpFor: dec => fingerprint(['meals', dec?.d === 'recorded' ? linked(dec.exp) : dec?.d === 'included' ? food : null]) });
  }
  // 10. A hand-typed expense the labour sheet may already cover (G-14): explained, or marked additional on the expense
  const keys = [...new Set(rows.map(labBaseKey).filter(Boolean))];
  for (const x of labourDuplicates(ev, expenses, keys))
    add('dup:' + x.id, 'dup', false, 'May duplicate the labour sheet', { venId: x.venId || '', exp: x.id, basis: [x.id, toPaise(x.amt), x.cat, x.head || '', x.venId || ''] });
  // Lines a rolled-back 6.4.0 changed after 6.5.0 last wrote them: to review (§3.3)
  for (const d of datedDrift(ev)) add('drift:' + d.row, 'drift', false, d.gone ? 'A dated line was removed in an older version' : 'Changed in an older version: ' + d.fields.join(', '), { row: d.row, undated: true, basis: [d.to || null, d.from || null] });

  // Resolve each item: data, or the latest decision for its key, still allowed now, with the same fingerprint (S-F)
  const seen = new Set();
  const list = items.filter(i => !seen.has(i.key) && seen.add(i.key)).map(i => {
    const dec = latestDecision(ev, i.key), allow = i.allow || ALLOWED[i.kind] || [];
    const fp = i.fpFor ? i.fpFor(dec) : i.fp;
    const allowed = !!dec && allow.includes(dec.d), current = allowed && dec.fp === fp;
    const pending = !i.data && current && dec.d === 'expected';
    return { ...i, fp, allow, decision: dec, resolved: i.data || (current && !pending), pending, stale: !i.data && !!dec && !current };
  });
  return { applies: true, items: list, open: list.filter(i => !i.resolved), pending: list.filter(i => i.pending), stale: list.filter(i => i.stale) };
}
/* A decision record for an item, ready to append (the caller saves it through a checked event save). `exp`: for labour
   meals recorded separately, the existing expenses on this event they were recorded under. */
export function decide(item, d, reason = '', at = new Date().toISOString(), { exp = [] } = {}) {
  if (!(item.allow || ALLOWED[item.kind] || []).includes(d)) throw new Error('This decision does not apply here');
  if (REASON_NEEDED.includes(d) && !String(reason).trim()) throw new Error('Please give a reason');
  const ids = [...new Set(exp)];
  const linked = (item.link || []).includes(d);
  if (linked && (!ids.length || ids.some(id => !(item.linkable || []).includes(id)))) throw new Error(item.kind === 'meals' ? 'Choose the expenses the labour meals were recorded under' : 'Choose the expenses the charge is recorded in');
  const rec = { key: item.key, d, reason: String(reason).trim().slice(0, 200), at, ...(linked ? { exp: ids } : {}) };
  return { ...rec, fp: item.fpFor ? item.fpFor(rec) : item.fp };
}
/* For reconciliation (Stage 4: joined into reconBlockers and reconciledIds): an event with a v6.5.0 labour plan or orders
   cannot be reconciled while any labour cost item is open; "Bill expected later" keeps it cost-pending (S-D). */
export function labourBlockers(ev, expenses, now = new Date()) { return labourSummary(ev, expenses, now).blockers; }
function blockersOf(chk) {
  if (!chk.applies || !chk.open.length) return [];
  // CD-654-02: shifts still to come after the event started block reconciliation under their own words; Home's pending
  // work does not list an event for them alone (it is not a cost to check yet)
  const pending = chk.pending.length, later = chk.open.filter(i => i.later).length, rest = chk.open.length - pending - later;
  return [...(rest ? [{ en: `${rest} labour cost item${rest > 1 ? 's' : ''} to resolve`, mr: `मजुरीच्या खर्चाच्या ${rest} बाबी बाकी`, labour: true }] : []),
    ...(later ? [{ en: `Labour work still to come (${later} shift${later > 1 ? 's' : ''})`, mr: `मजुरीचे काम अजून बाकी (${later})`, later: true, labour: true }] : []),
    ...(pending ? [{ en: 'Costs pending – labour bill expected', mr: 'खर्च बाकी – मजुरीचे बिल यायचे आहे', pending: true, labour: true }] : [])];
}
/* What a reconciliation of the labour costs rested on: each item, whether it was resolved, and the decision that did it.
   Stored in the reconciliation snapshot, so a changed decision reopens the event even when no amount changed. */
export function labourReconSig(ev, expenses, now = new Date()) { return sigOf(labourCostCheck(ev, expenses, now)); }
const sigOf = chk => chk.applies ? fingerprint(chk.items.map(i => [i.key, i.resolved, i.resolved && !i.data && i.decision ? [i.decision.d, i.decision.fp] : null])) : '';
// Both at once, from one run of the check (reconciliation needs both for every event it looks at)
/* Home, Reports and reconciliation ask this for every event on each screen. The answer is remembered only while the
   facts are the same: the stamp is the full content of the event record and of every one of its expenses, plus the
   minute. Any change to either (attendance, a package, an order, a decision, an expense field, a restored backup, an
   Undo, another window's save) or a new minute gives a fresh answer; nothing about the record's identity is trusted.
   The check runs at the start of the minute (every labour time is to the minute, so this is the same answer the
   check gives at any moment in that minute), so a remembered answer is always the one a fresh check would give.
   One answer per event record object, held weakly: records that are replaced or deleted are released with them.
   `{ fresh: true }` skips the memory (tests compare the two). Events with no labour plan or orders answer at once. */
const summaryMemo = new WeakMap();
export function labourSummary(ev, expenses, now = new Date(), { fresh = false } = {}) {
  if (!ev || (!hasPlan(ev) && !ordersOf(ev).length)) return { applies: false, blockers: [], sig: '' };
  const mine = expenses.filter(x => x.evId === ev.id), minute = Math.floor(+now / 60000);
  const stamp = minute + '|' + stable(ev) + '|' + stable(mine);
  const hit = !fresh && summaryMemo.get(ev); if (hit && hit.stamp === stamp) return hit.out;
  const chk = labourCostCheck(ev, mine, new Date(minute * 60000)), out = { applies: chk.applies, blockers: blockersOf(chk), sig: sigOf(chk) };
  if (!fresh) summaryMemo.set(ev, { stamp, out });
  return out;
}

/* ═════════════ 6b. Readiness before the event (Stage 4A) ═════════════
   One list of what still needs doing about the labour of an event, worked out from the stored plan and orders at `now`.
   Timing (48 h / 24 h) is from each working day and the contractor's own reporting time (CD-651-04), so preparation the
   day before, overnight shifts and next-day loading are each warned about on their own day. One issue per kind and
   need (need issues) or per kind and order (contractor issues), so the same problem is never listed twice. Nothing is
   sent, confirmed or recorded here. `target` says where in the Labour workspace the issue is fixed. */
export const READY_EN = {
  'not-decided': 'How many is not decided', 'not-ordered': 'Needed but not ordered', 'not-sent': 'Order prepared but not sent',
  untold: 'Changes not sent to the contractor', awaiting: 'Waiting for the contractor’s reply', partly: 'Partly confirmed', short: 'Short of people',
  over: 'More people confirmed than needed', ack: 'Waiting for them to accept a change', 'still-expected': 'Contractor still expects the old numbers',
  review: 'Order to check', 'att-missing': 'Attendance not recorded', 'att-unverified': 'Attendance changed in an older version: place it again' };
const DUE_RANK = { urgent: 0, warning: 1, later: 2, after: 3 };
const dueOf = (at, now) => { if (!at) return 'later'; const h = (at - now) / 3600000; return h <= 0 ? 'after' : h <= 24 ? 'urgent' : h <= 48 ? 'warning' : 'later'; };
export function labourReadiness(ev, now, vendors = null) {
  const issues = [], seen = new Set(), unver = unverifiedRows(ev);
  const push = (kind, o) => { const k = [kind, o.order || '', o.order ? '' : o.need || ''].join('|'); if (seen.has(k)) return; seen.add(k); issues.push({ kind, en: READY_EN[kind], ...o }); };
  const view = { 'not-decided': 'plan', 'not-ordered': 'plan', short: 'plan', over: 'plan', 'att-missing': 'att', 'att-unverified': 'att' };
  for (const n of needsOf(ev)) {
    const rd = needReadiness(ev, n, vendors), at = reportingMoment(n.date, n.time || '');
    const lineAt = (o, l) => lineMoment(n, l) || at, started = !!at && at <= now;
    /* Told but no longer wanted (or fewer), cancellations and removals waiting for their reply: also on called-off shifts,
       until the shift starts (afterwards any charge is the cost check's question). A contractor who only offered more
       than was ever sent is over-committed, reported once as such, not as "still expects". */
    if (!started) {
      for (const e of rd.stillExpected) { const o = ordersOf(ev).find(x => x.id === e.order), l = o?.draft?.lines?.find(x => x.id === e.line);
        if (e.now > 0 && o && l && toldQty(o, l) <= e.now) continue;
        push('still-expected', { order: e.order, venId: e.venId, need: n.id, at }); }
      for (const e of rd.ackPending) push('ack', { order: e.order, venId: e.venId, need: n.id, at, sub: e.kind });
    }
    if (n.cancel) continue;
    if (started) {
      if (!attOf(ev).some(a => a.need === n.id && !unver.has(a.row))) push('att-missing', { need: n.id, at });
      if (rd.unverified > 0) push('att-unverified', { need: n.id, at });
      continue;   // the shift has started: ordering warnings are over
    }
    for (const e of rd.review) push('review', { order: e.order, venId: e.venId, need: n.id, at });
    const waiting = new Set();
    for (const o of ordersOf(ev)) {
      if (o.cancel) continue;
      const ls = (o.draft?.lines || []).filter(l => l.kind === 'shift' && l.need === n.id && lineCounts(ev, o, l, vendors));
      if (!ls.length) continue;
      const st = orderState(ev, o, vendors).state, when = new Date(Math.min(...ls.map(l => lineAt(o, l))));
      const kind = ['draft', 'prepared', 'opened', 'copied'].includes(st) ? 'not-sent' : st === 'untold' ? 'untold' : st === 'sent' ? 'awaiting' : st === 'partly' ? 'partly' : st === 'ack' ? 'ack' : '';
      if (kind) { push(kind, { order: o.id, venId: o.venId, need: n.id, at: when }); if (kind !== 'partly') waiting.add(o.id); }
    }
    if (rd.required === null) { if (!rd.ordered) push('not-decided', { need: n.id, at }); }
    else if (rd.required > rd.ordered) push('not-ordered', { need: n.id, at, n: rd.required - rd.ordered });
    else if (rd.short > 0 && !waiting.size) push('short', { need: n.id, at, n: rd.short });
    if (rd.overCommitted > 0) push('over', { need: n.id, at, n: rd.overCommitted });
  }
  // An order issue keeps the earliest reporting moment among its needs (it was pushed once, at the first need seen)
  for (const i of issues) if (i.order) {
    const o = ordersOf(ev).find(x => x.id === i.order);
    const ms = (o?.draft?.lines || []).filter(l => l.kind === 'shift' && !l.gone).map(l => { const n = needById(ev, l.need); return n && !n.cancel ? lineMoment(n, l) : null; }).filter(m => m && m > now);
    if (ms.length) i.at = new Date(Math.min(...ms));
  }
  for (const i of issues) { i.due = i.kind.startsWith('att-') ? 'after' : dueOf(i.at, now); i.target = { view: view[i.kind] || 'orders', need: i.need || '', venId: i.venId || '' }; }
  issues.sort((a, b) => DUE_RANK[a.due] - DUE_RANK[b.due] || (a.at || 0) - (b.at || 0));
  return { issues, due: issues.filter(i => i.due !== 'after').map(i => i.due)[0] || (issues.length ? 'after' : '') };
}

/* ═════════════ 7. Contractor identity is historical (S-B) ═════════════ */
const lineExpenses = (ev, expenses, r) => rowExpKeys(r).map(key => ({ key, x: expenses.find(e => e.id === expIdOf(ev, key, r)) || null })).filter(e => e.x);
// Reassigning a line to another contractor is refused once it has attendance or an expense (a payment needs an expense)
export function contractorLocked(ev, expenses, rowId) {
  const r = rowById(ev, rowId);
  if (!r) return '';
  if (attOfRow(ev, rowId).length) return 'Attendance is already recorded on this line. Add a new line for the other contractor';
  if (lineExpenses(ev, expenses, r).length) return 'Work is already recorded for this contractor. Add a new line for the other contractor';
  return '';
}
// A line's contractor: its own, else (a sheet saved before 5.1.0) the sheet's one contractor
const rowVen = (ev, r) => r?.venId || ev?.labour?.venId || '';
/* Correct contractor (a genuine mistake): allowed only when every expense the change touches is unpaid, not part-paid,
   not allocated and not shared (split). An expense another line also feeds is never moved: it is re-saved by the
   existing sheet save, which recomputes it without this line (requirement 7). `unpaid` = utils.unpaidCredit(). */
export function correctContractorCheck(ev, expenses, unpaid, rowId, toVenId) {
  const r = rowById(ev, rowId);
  if (!r) return { ok: false, reason: 'This line cannot be corrected' };
  if (!toVenId || toVenId === rowVen(ev, r)) return { ok: false, reason: 'Choose the right contractor' };
  const leftOf = x => { const u = unpaid.find(e => e.x?.id === x.id); return u ? toPaise(u.left) : 0; };
  const blocked = x => x.pay === 'paid' ? 'is already paid' : x.split ? 'is a shared bill: change the split first'
    : (x.allocLog || []).length ? 'is allocated across events: change that first' : leftOf(x) < toPaise(x.amt) ? 'is partly paid: correct the payment first' : '';
  const touched = [];
  for (const { key, x } of lineExpenses(ev, expenses, r)) {
    const why = blocked(x); if (why) return { ok: false, reason: `This line's expense ${why}` };
    const others = sheetRows(ev).filter(o => o.id !== r.id && rowExpKeys(o).includes(key)).map(o => o.id);
    touched.push({ id: x.id, key, mode: others.length ? 'resave' : 'move', others });
  }
  // The expense it will join under the right contractor must be just as free to change
  const moved = { ...r, venId: toVenId };
  for (const key of rowExpKeys(moved)) {
    const x = expenses.find(e => e.id === ev?.labour?.expIds?.[key]);
    if (x) { const why = blocked(x); if (why) return { ok: false, reason: `The right contractor's expense ${why}` }; touched.push({ id: x.id, key, mode: 'resave', others: [] }); }
  }
  return { ok: true, touched };
}

/* ═════════════ 7. Order actions (Stage 2: design §3.2, §6.2, §7) ═════════════
   Each action takes the event as stored and returns the fields to save ({ labourOrders, labourPlan?, rows? }), never
   touching its input. The app saves the result in ONE checked event save (patchEvent → putChecked, with
   labourHistoryProblem inside the same transaction), so an action either happens completely or not at all.
   `now` is an ISO time and `mk(prefix)` makes ids: both injected, so every action is deterministic under test.
   Money is never touched here. */
const clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
const isExposed = m => EXPOSED.has(m?.status);
const addLog = (o, now, k, extra = {}) => { o.seq = (o.seq || 0) + 1; (o.log ||= []).push({ n: o.seq, at: now, k, ...extra }); };
const findOrder = (orders, id) => { const o = orders.find(x => x.id === id); if (!o) fail('This labour order is no longer here: close it and open it again'); return o; };
/* Messages still only prepared at the end of the list were never shown: a newer draft or message replaces them */
const dropPrepared = o => { while ((o.messages || []).length && !isExposed(o.messages.at(-1))) o.messages.pop(); };
/* The contractor's open order (one per contractor at a time; a cancelled order stays as history) */
export const openOrderFor = (ev, venId) => ordersOf(ev).find(o => o.venId === venId && !o.cancel) || null;
/* The newest message the contractor was shown, and whether it is still waiting for "Mark sent" */
export const lastShown = order => (order?.messages || []).filter(isExposed).slice(-1)[0] || null;
export const awaitingSent = order => (order?.messages || []).filter(m => isExposed(m) && m.status !== 'sent').slice(-1)[0] || null;
export const wasShown = order => (order?.messages || []).some(isExposed);
const shownLineIds = order => new Set((order.messages || []).filter(isExposed).flatMap(m => (m.terms?.lines || []).map(t => t.id)));

/* A need for a worker type on one day and shift: the one already planned (not cancelled), else a new one with the
   requirement left undecided (null, never 0): ordering does not decide how many are required (§3.1, §6.1) */
function needFor(plan, role, date, shift, time, mk, now) {
  const found = plan.needs.find(n => !n.cancel && n.role === role && n.date === date && n.shift === shift);
  if (found) return found.id;
  const n = { id: mk('LN'), role, date, shift, time: time || '', ends: 'same', purpose: '', svc: '', req: null, cancel: null, extra: false, at: now };
  plan.needs.push(n);
  return n.id;
}
/* A need made only for an order, never decided, never worked and no longer ordered by anyone is removed again */
function dropUnusedNeeds(plan, orders) {
  const used = new Set(orders.flatMap(o => (o.draft?.lines || []).filter(l => l.kind === 'shift').map(l => l.need)));
  const worked = new Set([...(plan.att || []).map(a => a.need), ...(plan.pkgs || []).flatMap(k => (k.covers || []).map(c => c.need))]);
  plan.needs = plan.needs.filter(n => n.req !== null && n.req !== undefined || n.cancel || n.planned || used.has(n.id) || worked.has(n.id) || n.purpose);
}
const emptyPlan = () => ({ needs: [], att: [], pkgs: [], review: [] });

/* Save the order sheet's draft for one contractor (§3.2). `form`:
     { venId, lang, note, rates, ingr, lines: [{ kind:'shift', src, role, date, shift, time, qty } | { kind:'cook', row, qty }] }
   A line is matched to the order's existing line for the same sheet line (shift: and the same need; cook: the same
   cook line). Changing a shown line's day or shift marks the old line gone and adds a new one (a shown line is never
   re-pointed). A line left out is marked gone if the contractor was shown it, else simply removed. Every change is
   logged. A message prepared but never shown is dropped: the next Save & send prepares a fresh one. */
export function saveOrderDraft(ev, form, mk, now) {
  if (!form || !form.venId) fail('Choose a contractor');
  const lines = (form.lines || []).filter(Boolean);
  if (!lines.length) fail('Give at least one line for this contractor');
  const orders = clone(ordersOf(ev)), plan = clone(planOf(ev)) || emptyPlan();
  plan.needs ||= [];
  let o = orders.find(x => x.venId === form.venId && !x.cancel);
  if (!o) {
    if (orders.length >= LIMITS.orders) fail('This event has too many labour orders');
    o = { id: mk('LO'), venId: form.venId, lang: MSG_LANGS.includes(form.lang) ? form.lang : 'en', draft: { note: '', rates: false, ingr: false, lines: [] }, messages: [], log: [], cancel: null, forDate: ev.date, seq: 0, at: now };
    orders.push(o);
    addLog(o, now, 'created');
  }
  const shown = shownLineIds(o), keep = new Set();
  for (const f of lines) {
    if (f.kind === 'cook') {
      const qty = Number.isSafeInteger(f.qty) && f.qty >= 1 ? f.qty : null;
      let l = o.draft.lines.find(x => x.kind === 'cook' && x.row === f.row && !x.gone);
      if (!l) { l = { id: mk('OL'), kind: 'cook', row: f.row, qty, time: '', gone: null }; o.draft.lines.push(l); addLog(o, now, 'added', { line: l.id }); }
      else if (l.qty !== qty) { addLog(o, now, 'qty', { line: l.id, from: l.qty ?? 0, to: qty ?? 0 }); l.qty = qty; }
      keep.add(l.id); continue;
    }
    if (!isWhole(f.qty, 1, LIMITS.people)) fail('Give how many people: a whole number from 1 to 10,000');
    if (!isDate(f.date) || !SHIFT_KEYS.includes(f.shift) || !isTime(f.time || '') || !isStr(f.role, 80, 1)) fail('Give each line a day and a shift');
    const need = needFor(plan, f.role, f.date, f.shift, f.time, mk, now);
    let l = o.draft.lines.find(x => x.kind === 'shift' && !x.gone && !keep.has(x.id) && x.need === need && (x.src || '') === (f.src || ''));
    if (!l) { l = { id: mk('OL'), kind: 'shift', need, src: f.src || '', qty: f.qty, time: f.time || '', gone: null }; o.draft.lines.push(l); addLog(o, now, 'added', { line: l.id, to: f.qty }); }
    else {
      if (l.qty !== f.qty) { addLog(o, now, 'qty', { line: l.id, from: l.qty, to: f.qty }); l.qty = f.qty; }
      if ((l.time || '') !== (f.time || '')) { addLog(o, now, 'time', { line: l.id, note: `${l.time || '-'} → ${f.time || '-'}` }); l.time = f.time || ''; }
    }
    keep.add(l.id);
  }
  for (const l of o.draft.lines) {
    if (keep.has(l.id) || l.gone) continue;
    if (shown.has(l.id)) { l.gone = now; addLog(o, now, 'gone', { line: l.id }); }
    else l.drop = true;
  }
  o.draft.lines = o.draft.lines.filter(l => !l.drop);
  if (!o.draft.lines.some(l => !l.gone)) fail('Give at least one line for this contractor');
  if (o.draft.lines.length > LIMITS.lines) fail('This order has too many lines: cancel it and make a new order');
  o.draft.note = String(form.note || '').trim().slice(0, 500);
  o.draft.rates = !!form.rates; o.draft.ingr = !!form.ingr;
  if (MSG_LANGS.includes(form.lang)) o.lang = form.lang;
  o.upd = now;
  dropPrepared(o);
  dropUnusedNeeds(plan, orders);
  return { labourOrders: orders, labourPlan: plan, orderId: o.id };
}

/* What the next message must be (§7.1): the first order; a reduction when the only news is fewer people or lines no
   longer needed; otherwise a revision. '' when there is nothing new to tell. */
export function messageKind(ev, order) {
  if (order.cancel) return 'cancel';
  if (!(order.messages || []).some(m => isExposed(m) && m.kind !== 'cancel')) return 'order';
  const untold = untoldChanges(ev, order);
  if (!untold.length) return '';
  return untold.every(u => u.line && u.changes.every(c => c === 'fewer' || c === 'gone')) ? 'reduction' : 'revision';
}
/* Prepare the message (saved, not yet shown): its text is written by the app from the same terms, frozen with them */
export function prepareMessage(ev, orderId, text, now, kind = null) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId);
  dropPrepared(o);
  const k = kind || messageKind(ev, o);
  if (!k) fail('Nothing has changed since the contractor was last told');
  if (k === 'cancel' && !o.cancel) fail('Cancel the order first');
  if (k !== 'cancel' && o.cancel) fail('This order is cancelled');
  if ((o.messages || []).length >= LIMITS.messages) fail('This labour order has a very long history: cancel it and make a new order');
  if (!isStr(String(text || ''), 4000, 1)) fail('The message is empty or too long');
  const terms = currentTerms(ev, o);
  if (k !== 'cancel' && !terms.lines.length) fail('Give at least one line for this contractor');
  const v = Math.max(0, ...(o.messages || []).map(m => m.v)) + 1;
  o.messages.push({ v, kind: k, lang: o.lang, text, terms, status: 'prepared', at: now });
  if (k === 'cancel') { o.cancel.comm = 'prepared'; addLog(o, now, 'cancel-prepared', { v }); }
  o.upd = now;
  return { labourOrders: orders, v };
}
/* WhatsApp opened or the text copied: the message is frozen from now on (it may have left the phone), but it is not
   "sent" until the owner says so. Opening again or copying again records nothing new beyond the first time. */
export function exposeMessage(ev, orderId, v, how, now) {
  if (how !== 'opened' && how !== 'copied') fail('Unknown step');
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId), m = (o.messages || []).find(x => x.v === v);
  if (!m) fail('This message is no longer here');
  const stamp = how === 'opened' ? 'openedAt' : 'copiedAt';
  if (m[stamp]) return { labourOrders: ordersOf(ev), changed: false };
  m[stamp] = now;
  if (m.status === 'prepared') { m.status = how; addLog(o, now, 'exposed', { v, note: how }); }
  o.upd = now;
  return { labourOrders: orders, changed: true };
}
/* "Mark sent" (only ever the owner's tap, CD-651-01). A cancellation message marked sent moves the cancellation on. */
export function markSent(ev, orderId, v, now) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId), m = (o.messages || []).find(x => x.v === v);
  if (!m) fail('This message is no longer here');
  if (m.status === 'sent') return { labourOrders: ordersOf(ev), changed: false };
  if (!isExposed(m)) fail('Open it in WhatsApp or copy it first');
  m.status = 'sent'; m.sentAt = now;
  addLog(o, now, 'sent', { v });
  if (m.kind === 'cancel' && o.cancel) { o.cancel.comm = 'sent'; addLog(o, now, 'cancel-sent', { v }); }
  o.upd = now;
  return { labourOrders: orders, changed: true };
}
/* The contractor's reply for one line, against the newest SENT message that contained it (never a cancellation).
   Shift lines: how many can come (0 = none; more than asked is kept and shown as over-committed). Cook lines: accepted,
   with the team size if given. Declined is its own entry. */
export function recordReply(ev, orderId, lineId, reply, now) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId);
  if (o.cancel) fail('This order is cancelled');
  const l = (o.draft?.lines || []).find(x => x.id === lineId);
  if (!l || l.gone) fail('This line is no longer on the order');
  // The newest message the contractor could have seen (opened, copied or sent) that contained the line. A reply to a
  // message never marked sent is still a reply (CTO Stage 2 review, case 1); its status is NOT changed by it.
  const m = (o.messages || []).filter(x => isExposed(x) && x.kind !== 'cancel' && (x.terms?.lines || []).some(t => t.id === lineId)).slice(-1)[0];
  if (!m) fail('Send the order first: a reply answers a message the contractor was shown');
  if (reply?.k === 'declined') addLog(o, now, 'declined', { line: lineId, v: m.v });
  else if (reply?.k === 'confirmed') {
    const to = reply.to === null || reply.to === undefined || reply.to === '' ? (l.kind === 'cook' ? null : l.qty) : Number(reply.to);
    if (l.kind === 'cook' ? !(to === null || isWhole(to, 1, LIMITS.people)) : !isWhole(to, 0, LIMITS.people)) fail('Give how many can come: a whole number from 0 to 10,000');
    addLog(o, now, 'confirmed', { line: lineId, v: m.v, to });
  } else fail('Unknown reply');
  o.upd = now;
  return { labourOrders: orders };
}
/* The contractor accepted that a line was removed (CTO Stage 2 review): recorded against the removed line, which stays
   removed; no attendance, expense or other line changes */
export function ackRemoval(ev, orderId, lineId, now) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId), l = (o.draft?.lines || []).find(x => x.id === lineId);
  if (!l || !l.gone) fail('This line was not removed from the order');
  const st = removalAck(o, l);
  if (!st.v) fail('Send the message that removes this line first');
  if (!st.pending) return { labourOrders: ordersOf(ev), changed: false };
  addLog(o, now, 'removal-ack', { line: l.id, v: st.v });
  o.upd = now;
  return { labourOrders: orders, changed: true };
}
/* Cancel an order the contractor was shown (a draft never shown is simply deleted: deleteOrder). Nothing else is
   deleted: attendance and expenses stay, and the contractor still expects the people until the cancellation is sent. */
export function cancelOrder(ev, orderId, reason, now) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId);
  if (o.cancel) fail('This order is already cancelled');
  if (!wasShown(o)) fail('This order was never sent: delete the draft instead');
  dropPrepared(o);
  o.cancel = { at: now, reason: String(reason || '').trim().slice(0, 200), comm: 'none' };
  o.upd = now;
  return { labourOrders: orders };
}
/* Take a cancellation back: only before its message is marked sent (§7.2). A cancellation message already opened or
   copied stays in the history. */
export function withdrawCancel(ev, orderId, now) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId);
  if (!o.cancel) fail('This order is not cancelled');
  if (o.cancel.comm === 'sent') fail('The cancellation was already sent: make a new order instead');
  if (orders.some(x => x.id !== o.id && x.venId === o.venId && !x.cancel)) fail('This contractor already has another open order');
  dropPrepared(o);
  o.cancel = null;
  addLog(o, now, 'reopened');
  o.upd = now;
  return { labourOrders: orders };
}
export function ackCancel(ev, orderId, now) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId);
  if (o.cancel?.comm !== 'sent') fail('Mark the cancellation sent first');
  if (o.cancel.ack) return { labourOrders: ordersOf(ev), changed: false };
  o.cancel.ack = now;
  addLog(o, now, 'cancel-ack');
  o.upd = now;
  return { labourOrders: orders, changed: true };
}
/* Delete an order: a draft the contractor never saw, or one already cancelled. The plan, attendance and expenses stay. */
export function deleteOrder(ev, orderId) {
  const o = ordersOf(ev).find(x => x.id === orderId);
  if (!o) return { labourOrders: ordersOf(ev) };
  if (wasShown(o) && !o.cancel) fail('The contractor was shown this order: cancel it first');
  const orders = clone(ordersOf(ev)).filter(x => x.id !== orderId), plan = clone(planOf(ev));
  if (plan) { plan.needs ||= []; dropUnusedNeeds(plan, orders); }
  return { labourOrders: orders, ...(plan ? { labourPlan: plan } : {}) };
}
/* What is left to fill on a line: ordered minus validly confirmed (a decline leaves the whole line) */
export function lineUnfilled(ev, order, line) {
  if (line.kind !== 'shift' || line.gone || order.cancel) return 0;
  const c = lineConfirmation(ev, order, line);
  if (c.state === 'declined') return line.qty;
  if (c.state !== 'valid') return 0;   // not answered yet (or changed since): nothing to move until the contractor replies
  return Math.max(0, line.qty - Math.min(c.to ?? 0, line.qty));
}
/* "Give the rest to another contractor" (§6.2): one action, one save. A keeps a line for what A confirmed (A's
   confirmation stays valid; A is told "16, not 20" by the next reduction); a declined line is marked gone. B gets a
   line on the SAME need for the rest, on B's open order (made if needed, as a draft to send). Applied once only:
   `xferId` is written into both log entries, and a second call with the same id changes nothing. */
export function transferRest(ev, fromOrderId, lineId, toVenId, xferId, mk, now) {
  const done = ordersOf(ev).some(o => (o.log || []).some(e => e.k === 'transfer-out' && e.note === 'x:' + xferId));
  if (done) return { labourOrders: ordersOf(ev), changed: false };
  const orders = clone(ordersOf(ev)), a = findOrder(orders, fromOrderId);
  const l = (a.draft?.lines || []).find(x => x.id === lineId);
  if (!l || l.kind !== 'shift' || l.gone) fail('This line is no longer on the order');
  if (!toVenId || toVenId === a.venId) fail('Choose another contractor');
  const fromOrder = ordersOf(ev).find(x => x.id === fromOrderId), fromLine = fromOrder.draft.lines.find(x => x.id === lineId);
  const rest = lineUnfilled(ev, fromOrder, fromLine);   // worked out now, from the stored order, not from what the screen showed
  if (!(rest > 0)) fail('Nothing is left to give: the contractor confirmed every person, or has not replied yet');
  const keepQty = l.qty - rest;
  if (keepQty > 0) { addLog(a, now, 'qty', { line: l.id, from: l.qty, to: keepQty }); l.qty = keepQty; }
  else { l.gone = now; addLog(a, now, 'gone', { line: l.id }); }
  addLog(a, now, 'transfer-out', { line: l.id, to: rest, note: 'x:' + xferId });
  dropPrepared(a); a.upd = now;
  let b = orders.find(x => x.venId === toVenId && !x.cancel);
  if (!b) {
    if (orders.length >= LIMITS.orders) fail('This event has too many labour orders');
    b = { id: mk('LO'), venId: toVenId, lang: a.lang, draft: { note: '', rates: false, ingr: false, lines: [] }, messages: [], log: [], cancel: null, forDate: ev.date, seq: 0, at: now };
    orders.push(b); addLog(b, now, 'created');
  }
  const same = b.draft.lines.find(x => x.kind === 'shift' && !x.gone && x.need === l.need);
  let bl;
  if (same) { addLog(b, now, 'qty', { line: same.id, from: same.qty, to: same.qty + rest }); same.qty += rest; bl = same; }
  else {
    if (b.draft.lines.length >= LIMITS.lines) fail('That contractor\'s order has too many lines');
    bl = { id: mk('OL'), kind: 'shift', need: l.need, src: '', qty: rest, time: l.time || '', gone: null };
    b.draft.lines.push(bl);
  }
  addLog(b, now, 'transfer-in', { line: bl.id, to: rest, from: a.venId, note: 'x:' + xferId });
  dropPrepared(b); b.upd = now;
  return { labourOrders: orders, changed: true, toOrderId: b.id };
}
/* "Check the days" after the event moved (CD-651-03): the owner has looked at the order's lines against the new date.
   Nothing is moved or reconfirmed: the order is taken off review and must be told and confirmed again. */
export function checkDays(ev, orderId, now) {
  const orders = clone(ordersOf(ev)), o = findOrder(orders, orderId);
  if (!eventMoved(ev, o)) return { labourOrders: ordersOf(ev), changed: false };
  addLog(o, now, 'reviewed', { note: `${o.forDate} → ${ev.date}` });
  o.forDate = ev.date; o.upd = now;
  return { labourOrders: orders, changed: true };
}
/* 6.4.0's `confirmed` tick on cook lines follows the orders (§6.3): for every cook line some order names, it is true
   while one of those orders has a valid acceptance. Lines no order names keep the owner's own tick. Never money. */
export function syncCookFlags(ev, orders, vendors = null) {
  const next = { ...ev, labourOrders: orders }, named = new Set(orders.flatMap(o => (o.draft?.lines || []).filter(l => l.kind === 'cook').map(l => l.row)));
  let changed = false;
  const rows = sheetRows(ev).map(r => {
    if (!isJobRow(r) || !named.has(r.id)) return r;
    const flag = cookConfirmedFlag(next, r.id, vendors);
    if (!!r.confirmed === flag) return r;
    changed = true;
    const { confirmed, ...rest } = r;
    return flag ? { ...rest, confirmed: true } : rest;
  });
  return changed ? rows : null;
}

/* ═════════════ 8. Plan, attendance by day, packages, contractor correction (Stage 3: design §3, §8, §10, §17) ═════════════
   Same rules as §7: each function takes the event as stored and returns the fields to save, never touching its input;
   the app stores them in ONE checked save. Attendance and packages never make money here: the app runs the existing
   labour-sheet save (one calculation) on the rows these functions return, in the same transaction. */
// Schedule templates (§10): days relative to the event, shift, time, purpose, ends. Slots only: never people, rates,
// attendance, expenses or orders. Applying one to a day that already has a slot only adds the missing ones.
export const TEMPLATES = {
  breakfast: [[-1, 'e', '16:00', 'Unloading, setup'], [-1, 'n', '22:00', 'Cutting, prep'], [0, 'm', '04:00', 'Cooking, service']],
  lunch: [[-1, 'e', '16:00', 'Unloading, setup'], [-1, 'n', '22:00', 'Cutting, prep'], [0, 'm', '05:00', 'Cooking'], [0, 'f', '08:00', 'Service'], [0, 'l', '16:00', 'Cleaning, packing']],
  dinner: [[0, 'm', '07:00', 'Material, prep'], [0, 'e', '15:00', 'Cooking, buffet, service'], [0, 'n', '21:00', 'Service, cleaning', 'next'], [1, 'l', '00:30', 'Equipment, return']],
  fullday: [[-1, 'e', '', 'Setup'], [0, 'm', '', 'Preparation'], [0, 'f', '', 'Service'], [0, 'n', '', 'Cleanup']],
  corporate: [[0, 'm', '', 'Setup'], [0, 'f', '', 'Service'], [0, 'e', '', 'Dismantling']],
  house: [[0, 'm', '', 'Preparation'], [0, 'e', '', 'Service']],
  outdoor: [[-1, 'e', '', 'Loading, transport'], [0, 'm', '', 'Setup'], [0, 'f', '', 'Service'], [0, 'n', '', 'Dismantling']]
};
export const addDays = (date, k) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const planCopy = ev => { const p = clone(planOf(ev)) || emptyPlan(); p.needs ||= []; p.att ||= []; p.pkgs ||= []; p.review ||= []; return p; };
const slotTaken = (plan, role, date, shift, exceptId = '') => plan.needs.some(n => !n.cancel && n.id !== exceptId && n.role === role && n.date === date && n.shift === shift);
const needWorked = (plan, id) => plan.att.some(a => a.need === id);
const needOrdered = (ev, id) => ordersOf(ev).some(o => (o.draft?.lines || []).some(l => l.kind === 'shift' && l.need === id));
function needFields(f) {
  const role = String(f.role || '').trim(), purpose = String(f.purpose || '').trim(), time = f.time || '';
  if (!isStr(role, 80, 1)) fail('Choose the worker type');
  if (!isDate(f.date)) fail('Choose a real day');
  if (!SHIFT_KEYS.includes(f.shift)) fail('Choose a shift');
  if (!isTime(time)) fail('Not a real time');
  if (purpose.length > 80) fail('Keep the purpose under 80 letters');
  const req = f.req === '' || f.req === null || f.req === undefined ? null : Number(f.req);
  if (req !== null && !isWhole(req, 1, LIMITS.people)) fail('How many: a whole number from 1 to 10,000, or leave it empty');
  return { role, date: f.date, shift: f.shift, time, ends: f.ends === 'next' ? 'next' : 'same', purpose, req };
}
/* Add one need (worker type + working day + shift). It is planned by the owner, so it stays even before anyone is ordered. */
export function addNeed(ev, f, mk, now) {
  const plan = planCopy(ev), v = needFields(f);
  if (slotTaken(plan, v.role, v.date, v.shift)) fail('This worker type is already planned for that day and shift');
  if (plan.needs.length >= LIMITS.needs) fail('The labour plan is too large');
  const n = { id: mk('LN'), ...v, svc: String(f.svc || '').slice(0, 40), cancel: null, extra: !!f.extra, planned: true, at: now };
  plan.needs.push(n);
  return { labourPlan: plan, needId: n.id };
}
/* Change a need. Once work is recorded on it, its day, shift and worker type are fixed (register item I): recorded
   attendance and its cost never move with a schedule change; a new need is added instead. A need that an order names
   may change: the order then shows the change as not yet told, and its confirmation stops counting (§7.1). */
export function editNeed(ev, id, f, now) {
  const plan = planCopy(ev), n = plan.needs.find(x => x.id === id);
  if (!n) fail('This shift is no longer in the plan');
  const v = needFields({ ...n, ...f });
  if ((v.role !== n.role || v.date !== n.date || v.shift !== n.shift) && needWorked(plan, id))
    fail('Work is already recorded on this shift, so its day, shift and worker type stay. Add a new shift instead');
  if (!n.cancel && slotTaken(plan, v.role, v.date, v.shift, id)) fail('This worker type is already planned for that day and shift');
  Object.assign(n, v, { planned: true, upd: now });
  return { labourPlan: plan };
}
/* Call a need off. Nothing recorded is deleted (S-A): attendance on it still counts in its line's totals. */
export function cancelNeed(ev, id, reason, now) {
  const plan = planCopy(ev), n = plan.needs.find(x => x.id === id);
  if (!n) fail('This shift is no longer in the plan');
  if (n.cancel) return { labourPlan: plan, changed: false };
  n.cancel = { at: now, reason: String(reason || '').trim().slice(0, 200) }; n.upd = now;
  return { labourPlan: plan };
}
export function restoreNeed(ev, id, now) {
  const plan = planCopy(ev), n = plan.needs.find(x => x.id === id);
  if (!n) fail('This shift is no longer in the plan');
  if (!n.cancel) return { labourPlan: plan, changed: false };
  if (slotTaken(plan, n.role, n.date, n.shift, id)) fail('This worker type is already planned again for that day and shift');
  n.cancel = null; n.upd = now;
  return { labourPlan: plan };
}
/* Remove a need typed by mistake: only while nothing refers to it (no order line, no attendance, no package). */
export function removeNeed(ev, id) {
  const plan = planCopy(ev);
  if (!plan.needs.some(x => x.id === id)) fail('This shift is no longer in the plan');
  if (needWorked(plan, id) || needOrdered(ev, id) || plan.pkgs.some(p => p.covers.some(c => c.need === id)))
    fail('This shift is used by an order, attendance or a package: call it off instead');
  plan.needs = plan.needs.filter(x => x.id !== id);
  return { labourPlan: plan };
}
/* Plan from a template, for one worker type: missing slots only, "how many?" left empty. */
export function applyTemplate(ev, key, role, mk, now) {
  const slots = TEMPLATES[key];
  if (!slots) fail('Choose a template');
  if (!isStr(String(role || ''), 80, 1)) fail('Choose the worker type');
  if (!isDate(ev?.date)) fail('The event has no date');
  const plan = planCopy(ev); let added = 0;
  for (const [d, shift, time, purpose, ends] of slots) {
    const date = addDays(ev.date, d);
    if (slotTaken(plan, role, date, shift)) continue;
    if (plan.needs.length >= LIMITS.needs) fail('The labour plan is too large');
    plan.needs.push({ id: mk('LN'), role, date, shift, time, ends: ends || 'same', purpose, svc: '', req: null, cancel: null, extra: false, planned: true, at: now });
    added++;
  }
  return { labourPlan: plan, added };
}

/* Attendance by day (§8). `entries`: [{ need, row, n, note }]; n = a number (0 = explicitly nobody, kept as 0) or
   null/'' (not recorded: the entry is removed). Returns the plan and the sheet lines with every dated line's counts
   written from its entries (applyDatedAttendance), for the existing sheet save in the same transaction.
   An undated line that already has typed shift totals is placed by day only through Split by day (exact sum). */
const attLine = (ev, rowId) => { const r = rowById(ev, rowId); if (!r) fail('This worker line is no longer on the sheet'); if (isExtraRow(r) || isJobRow(r)) fail('Attendance by day is for shift workers'); return r; };
export function setAttendance(ev, entries, mk, now, { split = '', driftFrom = ev } = {}) {
  const plan = planCopy(ev), touched = new Set(), drift = new Set(datedDrift(driftFrom).map(d => d.row));
  for (const e of entries || []) {
    const need = plan.needs.find(n => n.id === e.need); if (!need) fail('This shift is no longer in the plan');
    const r = attLine(ev, e.row);
    if (r.role !== need.role) fail(`${String(r.role).split(' – ')[0]} cannot be recorded on a ${String(need.role).split(' – ')[0]} shift`);
    if (drift.has(r.id) && split !== r.id) fail('This line was changed in an older version of the app: place it by day again first');
    const blank = e.n === null || e.n === undefined || e.n === '';
    const n = blank ? null : Number(e.n);
    if (!blank && !isHalf(n, 0, LIMITS.people)) fail('Came: a number from 0 to 10,000 (halves allowed)');
    const note = String(e.note || '').trim();
    if (note.length > 120) fail('Keep the note under 120 letters');
    const i = plan.att.findIndex(a => a.need === e.need && a.row === e.row);
    if (blank) { if (i >= 0) { plan.att.splice(i, 1); touched.add(r.id); } continue; }
    if (i >= 0) { const a = plan.att[i]; if (a.n !== n || (a.note || '') !== note) { a.n = n; if (note) a.note = note; else delete a.note; a.upd = now; touched.add(r.id); } }
    else { if (plan.att.length >= LIMITS.att) fail('Too many attendance entries'); plan.att.push({ id: mk('LA'), need: e.need, row: e.row, n, ...(note ? { note } : {}), at: now }); touched.add(r.id); }
  }
  const next = { ...ev, labourPlan: plan };
  for (const id of touched) {
    const r = rowById(ev, id), datedAlready = !!planOf(ev)?.dated?.[id] && !drift.has(id);
    if (!r) continue;
    if (!datedAlready && split !== id && rowHeads(r) > 0) fail(`${String(r.role).split(' – ')[0]} already has shift totals on the sheet: use Split by day`);
  }
  if (split) { const r = attLine(next, split); if (!splitAddsUp(next, split)) fail(`The days must add up to the sheet's ${shiftSummary(r.counts)} exactly`); }
  const out = applyDatedAttendance(next, [...touched, ...(split ? [split] : [])], driftFrom);
  return { labourPlan: out.labourPlan, rows: out.rows, touched: [...touched] };
}
const shiftSummary = c => Object.entries(c || {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k}:${v}`).join(' ') || '0';
/* Lines whose attendance by day a rolled-back 6.4.0 changed are not verified per-day attendance until placed again
   (register F): their entries are left out of readiness actuals and shown apart. */
export const unverifiedRows = ev => new Set(datedDrift(ev).map(d => d.row));

/* Packages (§3.4, S-C). `f`: { id?, row: the by-order price line, covers: [{ need, row }], incl: ['travel', …], note }.
   Coverage is exact allocations of the package contractor's own shift lines. One allocation is never in two packages
   (register C: overlapping coverage could hide a missing or a duplicate cost). */
export function setPackage(ev, f, mk, now) {
  const plan = planCopy(ev), price = rowById(ev, f?.row);
  if (!price || !isJobRow(price)) fail('A package needs its price: a by-order line on the sheet');
  if (!price.venId) fail('Choose the contractor on the package\'s price line first');
  if (!(Number(price.rate) > 0 || Number(price.final) > 0)) fail('Give the package its agreed price on its line first');
  const covers = (f.covers || []).map(c => ({ need: String(c.need || ''), row: String(c.row || '') }));
  if (!covers.length) fail('Choose the shifts the package covers');
  const seen = new Set();
  for (const c of covers) {
    const need = plan.needs.find(n => n.id === c.need), r = rowById(ev, c.row);
    if (!need) fail('A covered shift is no longer in the plan');
    if (!r || isExtraRow(r) || isJobRow(r)) fail('A package covers shift worker lines');
    if ((r.venId || '') !== price.venId) fail('A package covers only its own contractor\'s lines');
    if (r.role !== need.role) fail('A covered line must be the shift\'s worker type');
    const k = c.need + '|' + c.row; if (seen.has(k)) fail('The same shift is chosen twice'); seen.add(k);
    if (plan.pkgs.some(p => p.id !== f.id && p.covers.some(x => x.need === c.need && x.row === c.row))) fail('This shift is already covered by another package');
  }
  const incl = [...new Set((f.incl || []).filter(x => EXTRA_KINDS.includes(x)))], note = String(f.note || '').trim().slice(0, 200);
  let p = f.id ? plan.pkgs.find(x => x.id === f.id) : null;
  if (f.id && !p) fail('This package is no longer here');
  if (plan.pkgs.some(x => x.id !== f.id && x.row === price.id)) fail('This price line already belongs to another package');
  if (!p) { if (plan.pkgs.length >= LIMITS.pkgs) fail('Too many packages'); p = { id: mk('LP'), at: now }; plan.pkgs.push(p); }
  Object.assign(p, { row: price.id, venId: price.venId, covers, incl, note, upd: now });
  return { labourPlan: plan, pkgId: p.id };
}
export function removePackage(ev, id) {
  const plan = planCopy(ev);
  if (!plan.pkgs.some(p => p.id === id)) fail('This package is no longer here');
  plan.pkgs = plan.pkgs.filter(p => p.id !== id);
  return { labourPlan: plan };
}

/* Correct contractor (S-B, register E), after correctContractorCheck allowed it: the line, its dated record and its
   packages' contractor follow; the app re-runs the existing sheet save on these rows in the same transaction, which
   recomputes every expense key the line fed (an expense another line also feeds is re-saved without it). */
export function correctContractor(ev, rowId, toVenId, mk = null, now = '', exp = []) {
  const r = rowById(ev, rowId); if (!r) fail('This worker line is no longer on the sheet');
  const plan = planCopy(ev);
  // CD-653-04: recorded in the event's history (original and corrected contractor, the line, when, the expenses touched)
  if (mk && now) (plan.fixes ||= []).push({ id: mk('LF'), row: rowId, from: rowVen(ev, r), to: toVenId, at: now, exp: [...new Set(exp)].slice(0, 20) });
  const rows = sheetRows(ev).map(x => x.id === rowId ? { ...x, venId: toVenId } : x);
  if (plan.dated?.[rowId]) plan.dated = { ...plan.dated, [rowId]: { ...plan.dated[rowId], venId: toVenId } };
  if (plan.pkgs.some(p => p.covers.some(c => c.row === rowId) || p.row === rowId)) fail('This line is in a package: change the package first');
  return { rows, labourPlan: plan, from: rowVen(ev, r), to: toVenId };
}
/* A by-order line that is a package's price keeps its place on the sheet even before it has people (register B) */
export const pkgPriceRow = (plan, rowId) => !!plan && (plan.pkgs || []).some(p => p.row === rowId);
/* CD-653-03 (CTO Stage 3 review): what "Same as confirmed" may suggest for one sheet line on one need. `own`: confirmed
   on order lines made from this very sheet line (allocation known). `loose`: confirmed on this contractor's order lines
   for the need that name no line of theirs of this worker type: shared by those lines, never offered to each in full. */
export function confirmedFor(ev, needId, rowId, vendors = null) {
  const r = rowById(ev, rowId); if (!r) return { own: 0, loose: 0 };
  const mine = new Set(sheetRows(ev).filter(x => !isExtraRow(x) && !isJobRow(x) && (x.venId || '') === (r.venId || '') && x.role === r.role).map(x => x.id));
  let own = 0, loose = 0;
  for (const o of ordersOf(ev)) {
    if ((o.venId || '') !== (r.venId || '')) continue;
    for (const l of o.draft?.lines || []) {
      if (l.kind !== 'shift' || l.need !== needId || !lineCounts(ev, o, l, vendors)) continue;
      const c = lineConfirmation(ev, o, l); if (c.state !== 'valid') continue;
      const q = Math.min(c.to ?? 0, l.qty);
      if (l.src === rowId) own += q; else if (!mine.has(l.src)) loose += q;
    }
  }
  return { own, loose };
}
