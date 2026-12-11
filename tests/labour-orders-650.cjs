// v6.5.0 Stage 2: saved labour orders (design rev 5 §3.2, §5, §6.2, §7; CTO review of Stage 1, CD-651-01 to 04).
// Part 1 drives the order actions in labour-orders.js with a fixed clock and fixed ids; part 2 drives the real order
// sheet. Each action is one checked event save; only "Mark sent" makes a message sent; a reply answers a sent message;
// "Give the rest" is applied once; cancellation steps are kept apart; nothing changes an expense, a payment or the
// labour sheet's counts. Synthetic data only.
const BASE_URL = process.env.TEST_BASE_URL; if (!BASE_URL || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE_URL)) throw new Error('Use npm test to run against the isolated local test server.');
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');

const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const BOYS = 'Boys – बॉईज', GHATI = 'Ghati – घाटी', CHINESE = 'Chinese Cook – चायनीज आचारी';
const DATA = { version: 'ffv2', photos: [], cPays: [], vPays: [{ id: 'vp1', venId: 'ka', amt: 500, date: day(-1), mode: 'Cash' }],
  vendors: [{ id: 'ka', name: 'Sample Kaka Contractor', cat: 'Labour', phone: '9000000201' }, { id: 'kb', name: 'Sample Second Boys', cat: 'Labour', phone: '9000000202' }],
  expenses: [{ id: 'x1', evId: 'E', cat: 'Labour', head: GHATI, amt: 4200, date: day(8), pay: 'credit', venId: 'ka', billIds: [], notes: 'Labour sheet: Evening 6 @ ₹700' }],
  events: [{ id: 'E', name: 'Sample Secret Gala', date: day(8), venue: 'Sample Hall', locality: 'Sample Area', mobile: '9111111111', notes: 'SECRET-NOTE', type: 'Wedding – लग्न',
    billing: 300000, guests: 300, photoIds: [], meals: ['dinner'], mealPlan: { dinner: { guests: 300, rate: 900 } },
    dishes: [{ name: 'Hakka Noodles', meal: 'dinner', cat: 'chinese' }, { name: 'Veg Manchurian', meal: 'dinner', cat: 'chinese' }],
    labour: { rows: [
      { id: 'b1', role: BOYS, rate: 600, counts: {}, asked: 20, venId: 'ka' },
      { id: 'g1', role: GHATI, rate: 700, counts: { e: 6 }, asked: 8, venId: 'ka' },
      { id: 'c1', job: true, role: CHINESE, meal: 'dinner', people: 3, rate: 7500, dishes: ['Hakka Noodles', 'Veg Manchurian'], note: 'PRIVATE-COOK-NOTE', venId: 'ka' },
      { id: 'b2', role: BOYS, rate: 550, counts: {}, asked: 10, venId: 'kb' }],
      expIds: { [`Labour|${GHATI}|ka`]: 'x1' } } }] };

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const ctx = await browser.newContext({ ...devices['Pixel 5'], viewport: { width: 360, height: 780 }, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  let failed = 0;
  const test = async (name, fn) => { try { await fn(); console.log(name + ' PASS'); } catch (e) { failed++; console.error(e); console.log(name + ' FAIL'); } };
  const dump = () => p.evaluate(async () => { const d = await (await import('./db.js')).exportAllData(); delete d.manifest; return d; });
  const reset = () => p.evaluate(async d => { await (await import('./db.js')).importAllData(d, 'replace'); }, DATA);
  await p.goto(BASE_URL); await p.waitForSelector('#kpi', { state: 'attached' });
  await reset();
  const before = await dump();

  /* ───────── Part 1: the order actions, fixed clock and ids ───────── */
  const unit = await p.evaluate(async ({ BOYS, GHATI, evDate, moved }) => {
    const LO = await import('./labour-orders.js'), db = await import('./db.js');
    const out = []; const ok = (c, m) => out.push([!!c, m]);
    let n = 0; const mk = pre => `${pre}${++n}`; let t = 0; const at = () => new Date(Date.UTC(2026, 11, 1, 10, t++)).toISOString();
    const throws = (fn, re, m) => { try { fn(); ok(false, m + ' (did not refuse)'); } catch (e) { ok(re.test(e.message), `${m}: ${e.message}`); } };
    const apply = (ev, r) => ({ ...ev, ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}), ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}) });
    const base = JSON.parse(JSON.stringify((await db.getAll('events'))[0]));
    const form = (lines, extra = {}) => ({ venId: 'ka', lang: 'en', note: '', rates: false, ingr: false, lines, ...extra });
    const boys = (qty, shift = 'e', time = '15:00', date = evDate) => ({ kind: 'shift', src: 'b1', role: BOYS, date, shift, time, qty });
    const ghati = (qty, shift = 'm') => ({ kind: 'shift', src: 'g1', role: GHATI, date: evDate, shift, time: '', qty });
    const send = (ev, oid, how = 'opened') => { const m = LO.prepareMessage(ev, oid, 'Namaste! Labour order:\nsample', at()); ev = apply(ev, m); ev = apply(ev, LO.exposeMessage(ev, oid, m.v, how, at())); return { ev, v: m.v }; };
    const o0 = ev => LO.ordersOf(ev)[0];

    // Saving a draft: an order, its lines, and a need for each worker type + day + shift (requirement not decided)
    let r = LO.saveOrderDraft(base, form([boys(20), ghati(8), { kind: 'cook', row: 'c1', qty: 3 }]), mk, at());
    let ev = apply(base, r);
    ok(LO.ordersOf(ev).length === 1 && o0(ev).draft.lines.length === 3, 'one order with three lines');
    ok(ev.labourPlan.needs.length === 2 && ev.labourPlan.needs.every(x => x.req === null), 'two needs made, requirement left undecided (never 0)');
    ok(o0(ev).log.map(e => e.k).join() === 'created,added,added,added' && o0(ev).seq === 4, 'made and each line added, logged');
    ok(o0(ev).forDate === evDate, 'the order remembers the event date it was made for');
    LO.checkLabourOrders(ev.labourOrders); LO.checkLabourPlan(ev.labourPlan); ok(true, 'what it stores passes the save checks');
    ok(LO.orderState(ev, o0(ev)).state === 'draft' && LO.messageKind(ev, o0(ev)) === 'order', 'a draft: the first message is the order');
    const same = LO.saveOrderDraft(ev, form([boys(20), ghati(8), { kind: 'cook', row: 'c1', qty: 3 }]), mk, at());
    ok(same.labourOrders[0].log.length === 4, 'saving the same draft again logs nothing new');
    throws(() => LO.saveOrderDraft(ev, form([]), mk, at()), /at least one line/, 'an order with no line is refused');
    throws(() => LO.saveOrderDraft(ev, form([boys(20, '')]), mk, at()), /day and a shift/, 'a line without a shift is refused');
    throws(() => LO.saveOrderDraft(ev, form([boys(2.5)]), mk, at()), /whole number/, 'people must be whole');

    // Delete a draft never shown: the order and the needs only it used go
    const del = apply(ev, LO.deleteOrder(ev, o0(ev).id));
    ok(LO.ordersOf(del).length === 0 && del.labourPlan.needs.length === 0, 'a never-shown draft is deleted with its unused needs');

    // CD-651-01: prepared, opened, copied and sent are kept apart; only Mark sent makes it sent
    const oid = o0(ev).id;
    const prep = LO.prepareMessage(ev, oid, 'Namaste! Labour order:\nsample', at());
    ev = apply(ev, prep);
    ok(o0(ev).messages[0].status === 'prepared' && LO.orderState(ev, o0(ev)).state === 'draft', 'prepared: saved, not shown');
    throws(() => LO.markSent(ev, oid, prep.v, at()), /WhatsApp or copy it first/, 'a prepared message cannot be marked sent');
    ev = apply(ev, LO.exposeMessage(ev, oid, prep.v, 'opened', at()));
    ok(o0(ev).messages[0].status === 'opened' && !!o0(ev).messages[0].openedAt && LO.orderState(ev, o0(ev)).state === 'opened', 'opened: frozen, not sent');
    const again = LO.exposeMessage(ev, oid, prep.v, 'opened', at());
    ok(again.changed === false, 'opening again records nothing new');
    ev = apply(ev, LO.exposeMessage(ev, oid, prep.v, 'copied', at()));
    ok(o0(ev).messages[0].status === 'opened' && !!o0(ev).messages[0].copiedAt, 'copied too: still not sent');
    throws(() => LO.recordReply(apply(base, r), LO.ordersOf(apply(base, r))[0].id, LO.ordersOf(apply(base, r))[0].draft.lines[0].id, { k: 'confirmed', to: 20 }, at()), /Send the order first/, 'no reply to an order never shown');
    ev = apply(ev, LO.markSent(ev, oid, prep.v, at()));
    ok(o0(ev).messages[0].status === 'sent' && LO.orderState(ev, o0(ev)).state === 'sent', 'Mark sent: sent, awaiting reply');
    ok(LO.markSent(ev, oid, prep.v, at()).changed === false, 'marking sent twice changes nothing');
    ok(LO.messageKind(ev, o0(ev)) === '', 'nothing new to tell');

    // Replies against the sent message; a cook acceptance ticks 6.4.0's confirmed flag on its line
    const [lb, lg, lc] = o0(ev).draft.lines;
    ev = apply(ev, LO.recordReply(ev, oid, lb.id, { k: 'confirmed', to: 16 }, at()));
    ev = apply(ev, LO.recordReply(ev, oid, lg.id, { k: 'confirmed', to: 8 }, at()));
    ok(LO.orderState(ev, o0(ev)).state === 'partly' && LO.lineUnfilled(ev, o0(ev), lb) === 4, 'Boys 16 of 20: partly confirmed, 4 left to fill');
    throws(() => LO.recordReply(ev, oid, lb.id, { k: 'confirmed', to: -1 }, at()), /whole number/, 'a negative reply is refused');
    let rows = LO.syncCookFlags(ev, ev.labourOrders);
    ok(rows === null, 'cook not answered yet: its confirmed tick is not touched');
    ev = apply(ev, LO.recordReply(ev, oid, lc.id, { k: 'confirmed' }, at()));
    rows = LO.syncCookFlags(ev, ev.labourOrders);
    ok(rows && rows.find(x => x.id === 'c1').confirmed === true && rows.filter(x => x.id !== 'c1').every((x, i) => x === ev.labour.rows.filter(y => y.id !== 'c1')[i]), 'cook accepted: the line is ticked confirmed, other lines untouched');
    LO.checkLabourOrders(ev.labourOrders); ok(true, 'replies pass the save checks');

    // Give the rest (§6.2): A keeps 16 (told by a reduction), B gets 4 on the SAME need; applied once only
    const before4 = JSON.stringify(ev.labourOrders);
    throws(() => LO.transferRest(ev, oid, lb.id, 'ka', 'XF1', mk, at()), /another contractor/, 'not to the same contractor');
    const tr1 = LO.transferRest(ev, oid, lb.id, 'kb', 'XF1', mk, at());
    ok(JSON.stringify(ev.labourOrders) === before4, 'the action does not change what it was given');
    ev = apply(ev, tr1);
    const B = LO.ordersOf(ev).find(o => o.venId === 'kb'), bl = B.draft.lines[0];
    ok(o0(ev).draft.lines[0].qty === 16 && bl.qty === 4 && bl.need === lb.need, 'A 16, B 4 on the same need');
    ok(LO.ordersOf(ev).length === 2 && LO.orderState(ev, B).state === 'draft', 'B has a draft order to send');
    ok(LO.transferRest(ev, oid, lb.id, 'kb', 'XF1', mk, at()).changed === false, 'the same transfer again changes nothing');
    ok(LO.lineConfirmation(ev, o0(ev), o0(ev).draft.lines[0]).state === 'valid', 'A\'s 16 stays valid');
    ok(LO.messageKind(ev, o0(ev)) === 'reduction', 'A must be told: a reduction');
    const need = ev.labourPlan.needs.find(x => x.id === lb.need);
    let rd = LO.needReadiness(ev, need);
    ok(rd.ordered === 20 && rd.confirmed === 16, 'readiness: 20 ordered (16 + 4), 16 confirmed');
    ok(rd.stillExpected.length === 1 && rd.stillExpected[0].told === 20 && rd.stillExpected[0].step === 'not-prepared', 'A still expects 20 until the reduction is sent');
    LO.checkLabourOrders(ev.labourOrders); ok(true, 'the transfer passes the save checks');

    // CD-651-01: the reduction is prepared, opened, then sent; A expects 20 until it is marked sent
    let s1 = send(ev, oid); ev = s1.ev;
    rd = LO.needReadiness(ev, need);
    ok(rd.stillExpected.length === 1 && rd.stillExpected[0].step === 'opened', 'reduction opened, not sent: A still expects 20');
    ok(o0(ev).messages.at(-1).kind === 'reduction', 'the message is a reduction');
    ev = apply(ev, LO.markSent(ev, oid, s1.v, at()));
    rd = LO.needReadiness(ev, need);
    ok(rd.stillExpected.length === 0 && rd.confirmed === 16, 'reduction marked sent: nobody expects more');
    // Over-committed (§6.2): with 20 required, A later says 20 can come and B confirms 4
    ev = { ...ev, labourPlan: { ...ev.labourPlan, needs: ev.labourPlan.needs.map(x => x.id === need.id ? { ...x, req: 20 } : x) } };
    const Bid = B.id; let s2 = send(ev, Bid); ev = apply(s2.ev, LO.markSent(s2.ev, Bid, s2.v, at()));
    ev = apply(ev, LO.recordReply(ev, Bid, bl.id, { k: 'confirmed', to: 4 }, at()));
    ev = apply(ev, LO.recordReply(ev, oid, lb.id, { k: 'confirmed', to: 20 }, at()));
    rd = LO.needReadiness(ev, ev.labourPlan.needs.find(x => x.id === need.id));
    ok(rd.confirmed === 20 && rd.offeredAbove === 4 && rd.overCommitted === 4 && rd.short === 0, 'A says 20 can come: over-committed by 4, shown, never fixed silently');

    // Changes after sending: more people is a revision; a new shift re-points nothing (old line gone, new line added)
    let more = apply(ev, LO.saveOrderDraft(ev, form([boys(18), ghati(8), { kind: 'cook', row: 'c1', qty: 3 }]), mk, at()));
    ok(LO.messageKind(more, o0(more)) === 'revision', 'more people: a revision');
    let resh = apply(ev, LO.saveOrderDraft(ev, form([boys(16, 'n'), ghati(8), { kind: 'cook', row: 'c1', qty: 3 }]), mk, at()));
    const ol = o0(resh).draft.lines;
    ok(ol.find(x => x.id === lb.id).gone && ol.some(x => x.kind === 'shift' && !x.gone && x.src === 'b1' && x.need !== lb.need), 'new shift: the shown line is marked gone and a new line is added');
    ok(LO.messageKind(resh, o0(resh)) === 'revision' && LO.labourHistoryProblem(ev, resh) === '', 'a revision, and history is only added to');
    let less = apply(ev, LO.saveOrderDraft(ev, form([boys(16), { kind: 'cook', row: 'c1', qty: 3 }]), mk, at()));
    ok(o0(less).draft.lines.find(x => x.id === lg.id).gone && LO.messageKind(less, o0(less)) === 'reduction', 'Ghati left out after it was shown: gone, a reduction');

    // Cancellation steps (§7.2): never-shown orders are deleted instead; told contractors expect the people until sent
    const fresh = apply(base, LO.saveOrderDraft(base, form([boys(5)]), mk, at()));
    throws(() => LO.cancelOrder(fresh, o0(fresh).id, '', at()), /never sent/, 'a never-shown order is not cancelled but deleted');
    let cx = apply(ev, LO.cancelOrder(ev, oid, 'Function postponed', at()));
    ok(o0(cx).cancel.comm === 'none' && LO.orderState(cx, o0(cx)).state === 'cancelled', 'cancelled in the app: not told yet');
    rd = LO.needReadiness(cx, cx.labourPlan.needs.find(x => x.id === need.id));
    ok(rd.ordered === 4 && rd.stillExpected.some(x => x.venId === 'ka' && x.now === 0), 'A no longer counts but still expects the people');
    cx = apply(cx, LO.prepareMessage(cx, oid, 'Namaste! Labour order cancelled.', at(), 'cancel'));
    ok(o0(cx).cancel.comm === 'prepared' && o0(cx).log.at(-1).k === 'cancel-prepared', 'cancellation prepared');
    throws(() => LO.ackCancel(cx, oid, at()), /sent first/, 'cannot be acknowledged before it is sent');
    const cv = o0(cx).messages.at(-1).v;
    cx = apply(cx, LO.exposeMessage(cx, oid, cv, 'opened', at()));
    rd = LO.needReadiness(cx, cx.labourPlan.needs.find(x => x.id === need.id));
    ok(rd.stillExpected.some(x => x.venId === 'ka' && x.step === 'opened'), 'cancellation opened, not sent: still expected (abandoned WhatsApp)');
    const wd = apply(cx, LO.withdrawCancel(cx, oid, at()));
    ok(!o0(wd).cancel && o0(wd).log.at(-1).k === 'reopened' && o0(wd).messages.at(-1).kind === 'cancel', 'taken back before sending; the opened cancellation stays in history');
    ok(LO.labourHistoryProblem(cx, wd) === '', 'taking it back passes the history check');
    cx = apply(cx, LO.markSent(cx, oid, cv, at()));
    ok(o0(cx).cancel.comm === 'sent' && o0(cx).log.at(-1).k === 'cancel-sent', 'cancellation marked sent');
    rd = LO.needReadiness(cx, cx.labourPlan.needs.find(x => x.id === need.id));
    ok(!rd.stillExpected.some(x => x.venId === 'ka') && rd.ackPending.some(x => x.venId === 'ka'), 'sent: no longer expected, acknowledgement pending');
    throws(() => LO.withdrawCancel(cx, oid, at()), /already sent/, 'a sent cancellation cannot be taken back');
    cx = apply(cx, LO.ackCancel(cx, oid, at()));
    ok(!!o0(cx).cancel.ack && LO.needReadiness(cx, cx.labourPlan.needs.find(x => x.id === need.id)).ackPending.length === 0, 'acknowledged');
    LO.checkLabourOrders(cx.labourOrders); ok(LO.labourHistoryProblem(ev, cx) === '', 'the whole cancellation passes the save and history checks');
    throws(() => LO.recordReply(cx, oid, lb.id, { k: 'confirmed', to: 1 }, at()), /cancelled/, 'no reply on a cancelled order');
    // A new order for the same contractor after a cancellation is a separate order
    const again2 = apply(cx, LO.saveOrderDraft(cx, form([boys(10)]), mk, at()));
    ok(LO.ordersOf(again2).filter(o => o.venId === 'ka').length === 2 && LO.openOrderFor(again2, 'ka').id !== oid, 'a new order after a cancellation');

    // CD-651-03: the event moved. Review first; "I have checked the days" moves nothing and needs a new confirmation
    let mv = { ...ev, date: moved };
    ok(LO.orderState(mv, o0(mv)).state === 'review', 'event moved: the order is in review');
    mv = apply(mv, LO.checkDays(mv, oid, at()));
    ok(o0(mv).forDate === moved && o0(mv).log.at(-1).k === 'reviewed', 'days checked: logged, forDate updated');
    ok(mv.labourPlan.needs.every(x => x.date === evDate), 'no need was moved by itself');
    ok(LO.lineConfirmation(mv, o0(mv), o0(mv).draft.lines[0]).state === 'changed' && LO.messageKind(mv, o0(mv)) === 'revision', 'confirmations no longer count: a revision must be sent and confirmed');
    ok(LO.checkDays(mv, oid, at()).changed === false, 'checking again changes nothing');

    /* CTO Stage 2 review, case 1: the order was copied (or opened) and the contractor confirmed before the owner tapped
       Mark sent. The reply is a real commitment; WhatsApp delivery is still not recorded. */
    {
      let c = apply(base, LO.saveOrderDraft(base, form([boys(20)]), mk, at()));
      const id = o0(c).id, l = o0(c).draft.lines[0];
      const s0 = send(c, id, 'copied'); c = s0.ev;
      c = apply(c, LO.recordReply(c, id, l.id, { k: 'confirmed', to: 20 }, at()));
      const m = o0(c).messages[0];
      ok(m.status === 'copied' && m.sentAt === undefined && !o0(c).log.some(e => e.k === 'sent'), 'case 1: the reply does not mark the message sent');
      const st1 = LO.orderState(c, o0(c));
      ok(st1.state === 'confirmed' && st1.unsent === true, 'case 1: confirmed, flagged "message not marked sent"');
      const nd = c.labourPlan.needs[0];
      ok(LO.needReadiness(c, nd).confirmed === 20, 'case 1: the 20 count as confirmed');
      LO.checkLabourOrders(c.labourOrders); ok(true, 'case 1: passes the save checks');
      // A reduction prepared and opened but not sent: they still expect the 20 they confirmed (nothing was ever sent)
      let red = apply(c, LO.saveOrderDraft(c, form([boys(16)]), mk, at()));
      red = send(red, id, 'opened').ev;
      let rd1 = LO.needReadiness(red, nd);
      ok(rd1.stillExpected.length === 1 && rd1.stillExpected[0].told === 20 && rd1.stillExpected[0].now === 16, 'case 1: reduction opened, not sent: 20 still expected from their own confirmation');
      // Cancelled instead: the confirmed 20 stay expected until the cancellation is marked sent
      let cc = apply(c, LO.cancelOrder(c, id, '', at()));
      rd1 = LO.needReadiness(cc, nd);
      ok(rd1.ordered === 0 && rd1.stillExpected.length === 1 && rd1.stillExpected[0].told === 20, 'case 1: cancelled: their confirmed 20 still expected, though nothing was marked sent');
      cc = apply(cc, LO.prepareMessage(cc, id, 'Namaste! Labour order cancelled.', at(), 'cancel'));
      const cv2 = o0(cc).messages.at(-1).v;
      cc = apply(cc, LO.exposeMessage(cc, id, cv2, 'opened', at()));
      ok(LO.needReadiness(cc, nd).stillExpected.length === 1, 'case 1: cancellation opened, not sent: still expected');
      cc = apply(cc, LO.markSent(cc, id, cv2, at()));
      rd1 = LO.needReadiness(cc, nd);
      ok(rd1.stillExpected.length === 0 && rd1.ackPending.length === 1 && rd1.ackPending[0].told === 20, 'case 1: cancellation sent: acknowledgement of the 20 pending');
    }
    /* Case 2: they confirmed 20; the order is cut to 16 and the reduction is SENT. 16 is required from them, but their
       acceptance of the smaller number is pending until they reply to that reduction. */
    {
      let c = apply(base, LO.saveOrderDraft(base, form([boys(20)]), mk, at()));
      const id = o0(c).id, l = o0(c).draft.lines[0], nd = c.labourPlan.needs[0];
      let s0 = send(c, id); c = apply(s0.ev, LO.markSent(s0.ev, id, s0.v, at()));
      c = apply(c, LO.recordReply(c, id, l.id, { k: 'confirmed', to: 20 }, at()));
      c = apply(c, LO.saveOrderDraft(c, form([boys(16)]), mk, at()));
      ok(LO.messageKind(c, o0(c)) === 'reduction', 'case 2: a reduction');
      s0 = send(c, id); c = s0.ev;
      let rd2 = LO.needReadiness(c, nd);
      ok(rd2.stillExpected.length === 1 && rd2.stillExpected[0].told === 20 && rd2.ackPending.length === 0, 'case 2: reduction opened, not sent: 20 still expected');
      c = apply(c, LO.markSent(c, id, s0.v, at()));
      rd2 = LO.needReadiness(c, nd);
      const ln = o0(c).draft.lines[0];
      ok(ln.qty === 16 && rd2.ordered === 16 && rd2.confirmed === 16, 'case 2: 16 required from them and counted');
      ok(rd2.stillExpected.length === 0 && rd2.ackPending.length === 1 && rd2.ackPending[0].told === 20 && rd2.ackPending[0].now === 16 && rd2.ackPending[0].kind === 'reduction', 'case 2: sent is not acknowledged: they confirmed 20, acceptance of 16 pending');
      ok(LO.reductionAck(o0(c), ln).pending && LO.orderState(c, o0(c)).state === 'ack', 'case 2: the order shows the acknowledgement pending, not Confirmed');
      c = apply(c, LO.recordReply(c, id, l.id, { k: 'confirmed', to: 16 }, at()));
      rd2 = LO.needReadiness(c, nd);
      ok(rd2.ackPending.length === 0 && !LO.reductionAck(o0(c), ln).pending && LO.orderState(c, o0(c)).state === 'confirmed', 'case 2: they accept 16: resolved, Confirmed');
      ok(o0(c).log.at(-1).v === s0.v, 'case 2: the acceptance answers the reduction message');
      LO.checkLabourOrders(c.labourOrders); ok(true, 'case 2: passes the save checks');
      // They insist on 20 against the reduction: no longer pending, shown as more than asked (over-commitment), never hidden
      let c3 = apply(c, LO.recordReply(c, id, l.id, { k: 'confirmed', to: 20 }, at()));
      ok(!LO.reductionAck(o0(c3), ln).pending && LO.needReadiness(c3, nd).offeredAbove === 4, 'case 2: 20 again after the reduction: 4 above the order, shown');
    }

    /* CTO Stage 2 review update: a line removed after they confirmed it. The removal, once SENT, waits for their
       acceptance, recorded against the removed line, which stays removed. */
    {
      let c = apply(base, LO.saveOrderDraft(base, form([boys(20), ghati(8)]), mk, at()));
      const id = o0(c).id, [lb2, lg2] = o0(c).draft.lines, ng = c.labourPlan.needs.find(x => x.id === lg2.need);
      let s0 = send(c, id); c = apply(s0.ev, LO.markSent(s0.ev, id, s0.v, at()));
      c = apply(c, LO.recordReply(c, id, lg2.id, { k: 'confirmed', to: 8 }, at()));
      c = apply(c, LO.saveOrderDraft(c, form([boys(20)]), mk, at()));
      const gl = o0(c).draft.lines.find(x => x.id === lg2.id);
      ok(!!gl.gone && LO.messageKind(c, o0(c)) === 'reduction', 'removal: Ghati marked gone, a reduction');
      throws(() => LO.ackRemoval(c, id, lg2.id, at()), /Send the message that removes this line first/, 'removal: cannot be accepted before the removal is sent');
      s0 = send(c, id); c = s0.ev;
      let rr = LO.needReadiness(c, ng);
      ok(rr.stillExpected.length === 1 && rr.stillExpected[0].told === 8 && rr.ackPending.length === 0, 'removal opened, not sent: 8 still expected');
      c = apply(c, LO.markSent(c, id, s0.v, at()));
      rr = LO.needReadiness(c, ng);
      ok(rr.stillExpected.length === 0 && rr.ackPending.length === 1 && rr.ackPending[0].kind === 'removal' && rr.ackPending[0].told === 8, 'removal sent: acceptance pending');
      throws(() => LO.recordReply(c, id, lg2.id, { k: 'confirmed', to: 8 }, at()), /no longer on the order/, 'removal: a removed line takes no confirmation');
      const before5 = JSON.stringify({ lines: o0(c).draft.lines, plan: c.labourPlan });
      c = apply(c, LO.ackRemoval(c, id, lg2.id, at()));
      rr = LO.needReadiness(c, ng);
      ok(rr.ackPending.length === 0 && !LO.removalAck(o0(c), o0(c).draft.lines.find(x => x.id === lg2.id)).pending, 'removal accepted: nothing pending');
      ok(JSON.stringify({ lines: o0(c).draft.lines, plan: c.labourPlan }) === before5, 'removal accepted: the line stays removed; lines and plan unchanged');
      ok(o0(c).log.at(-1).k === 'removal-ack' && o0(c).log.at(-1).v === s0.v && o0(c).log.at(-1).line === lg2.id, 'removal accepted: logged against the removed line, answering the removal');
      ok(LO.ackRemoval(c, id, lg2.id, at()).changed === false, 'removal accepted twice: no change');
      LO.checkLabourOrders(c.labourOrders); ok(LO.labourHistoryProblem(base, c) === '', 'removal accepted: passes the save and history checks');
      const forged = JSON.parse(JSON.stringify(c.labourOrders)); const fo = forged.find(o => o.id === id);
      fo.seq += 1; fo.log.push({ n: fo.seq, at: at(), k: 'removal-ack', line: lb2.id, v: s0.v });
      throws(() => LO.checkLabourOrders(forged), /must answer the sent message that removed it/, 'removal: an acceptance on a line still on the order is refused');
    }

    // Saved through the database: the checked save and the history rule
    const st = (await db.getAll('events'))[0];
    const good = { ...st, labourOrders: ev.labourOrders, labourPlan: ev.labourPlan }; delete good._rev;
    await db.putChecked('events', good, st);
    const got = await db.getOne('events', 'E');
    ok(got.labourOrders.length === 2 && got.labourPlan.needs.length === 2, 'the orders and plan are saved');
    const bad = JSON.parse(JSON.stringify(got)); delete bad._rev; bad.labourOrders[0].messages[0].text = 'Namaste! Changed later';
    let msg = ''; try { await db.putChecked('events', bad, got); } catch (e) { msg = e.message; }
    ok(/cannot be changed/.test(msg) && /Nothing was saved/.test(msg), 'a sent message cannot be rewritten: ' + msg);
    const stale = JSON.parse(JSON.stringify(got)); delete stale._rev;
    await db.putChecked('events', { ...stale, notes: 'SECRET-NOTE' }, got);
    msg = ''; try { await db.putChecked('events', stale, got); } catch (e) { msg = e.message; }
    ok(!!msg, 'a save from a stale copy is refused: ' + msg);
    return out;
  }, { BOYS, GHATI, evDate: day(8), moved: day(10) });
  for (const [pass, m] of unit) await test(m, async () => assert.ok(pass, m));

  /* ───────── Part 2: the order sheet ───────── */
  await reset();
  const openEvent = async () => { await p.reload(); await p.waitForSelector('#kpi', { state: 'attached' }); await p.locator('#n-events:visible').click(); await p.waitForTimeout(300);
    await p.locator('#ev-list [data-action="evdetail"][data-id="E"]:visible').click(); await p.waitForSelector('#tab-evdetail.active'); await p.waitForTimeout(300);
    await p.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return {}; };
      window.__copied = []; navigator.clipboard.writeText = t => { window.__copied.push(t); return Promise.resolve(); }; }); };
  const order = async id => { await p.locator(`#lab-send [data-action="lab-send"][data-id="${id}"]`).click(); await p.waitForSelector('#lo-modal.active'); await p.waitForTimeout(250); };
  const ask = async label => { await p.waitForSelector('#ask-modal.active'); await p.locator('#ask-actions button', { hasText: label }).first().click(); await p.waitForTimeout(450); };
  const status = () => p.locator('#lo-status').innerText();
  const stored = async () => (await dump()).events[0];
  const opened = () => p.evaluate(() => window.__opened.map(u => decodeURIComponent(u.split('text=')[1] || '')));

  await test('Save & send saves first, then a separate tap opens WhatsApp; it is "opened", not sent', async () => {
    await openEvent(); await order('ka');
    await p.selectOption('#lo-s-b1', 'e'); await p.fill('#lo-t-b1', '15:00'); await p.selectOption('#lo-s-g1', 'm'); await p.waitForTimeout(150);
    assert.match(await p.locator('#lo-text').inputValue(), /^Namaste! Staff booking:\n/);
    await p.locator('#lo-wa').click(); await p.waitForSelector('#ask-modal.active');
    let e = await stored();
    assert.equal(e.labourOrders.length, 1, 'saved before WhatsApp opens'); assert.equal(e.labourOrders[0].messages[0].status, 'prepared');
    assert.equal((await opened()).length, 0, 'nothing opened yet');
    await ask('Send on WhatsApp');
    assert.equal((await opened()).length, 1);
    e = await stored();
    assert.equal(e.labourOrders[0].messages[0].status, 'opened'); assert.equal(e.labourOrders[0].messages[0].text, (await opened())[0]);
    assert.match(await status(), /WhatsApp opened – not marked sent/);
    assert.equal(await p.locator('[data-action="lo-reply"]').count(), 3, 'a reply can be recorded once the contractor could have seen it (CTO case 1)');
    assert.doesNotMatch((await opened())[0], /Sample Kaka|Sample Secret|9111111111|SECRET-NOTE|PRIVATE-COOK-NOTE|₹/);
  });

  await test('Mark sent is its own tap; then each line can be answered', async () => {
    await p.locator('#lo-status [data-action="lo-sent"]').click(); await p.waitForTimeout(400);
    assert.match(await status(), /Sent – awaiting reply/);
    assert.equal((await stored()).labourOrders[0].messages[0].status, 'sent');
    assert.equal(await p.locator('[data-action="lo-reply"]').count(), 3, 'a Reply for Boys, Ghati and the cook');
  });

  await test('a reply of 16 of 20 shows partly confirmed and offers to give the other 4', async () => {
    const lines = (await stored()).labourOrders[0].draft.lines, boys = lines.find(l => l.src === 'b1');
    await p.locator(`[data-action="lo-reply"][data-id="${boys.id}"]`).click(); await p.waitForSelector('#rp-modal.active');
    const line = p.locator(`[data-rp-line="${boys.id}"]`); await line.locator('[data-v="some"]').click(); await line.locator('input').fill('16'); await p.locator('#rp-save').click(); await p.waitForTimeout(600);
    assert.match(await p.locator(`[data-lo-reply="${boys.id}"]`).innerText(), /Confirmed 16 of 20/);
    assert.match(await status(), /Partly confirmed/);
    assert.equal(await p.locator(`[data-action="lo-give"][data-id="${boys.id}"]`).innerText(), 'Give the other 4 to another contractor');
  });

  await test('the cook accepts: 6.4.0\'s confirmed tick follows, with no expense', async () => {
    const cook = (await stored()).labourOrders[0].draft.lines.find(l => l.kind === 'cook');
    await p.locator(`[data-action="lo-reply"][data-id="${cook.id}"]`).click(); await p.waitForSelector('#rp-modal.active');
    await p.locator(`[data-rp-line="${cook.id}"] [data-v="all"]`).click(); await p.locator('#rp-save').click(); await p.waitForTimeout(600);
    const e = await stored();
    assert.equal(e.labour.rows.find(r => r.id === 'c1').confirmed, true);
    assert.deepEqual((await dump()).expenses, before.expenses);
  });

  await test('Give the other 4: one save; A keeps 16, B gets 4 as a draft; A is told by a reduction', async () => {
    const boys = (await stored()).labourOrders[0].draft.lines.find(l => l.src === 'b1');
    await p.locator(`[data-action="lo-give"][data-id="${boys.id}"]`).click(); await p.waitForSelector('#ask-modal.active');
    await p.selectOption('#lo-give-to', 'kb'); await ask('Give');
    const e = await stored(), A = e.labourOrders.find(o => o.venId === 'ka'), B = e.labourOrders.find(o => o.venId === 'kb');
    assert.equal(A.draft.lines.find(l => l.id === boys.id).qty, 16); assert.equal(B.draft.lines[0].qty, 4); assert.equal(B.draft.lines[0].need, boys.need);
    assert.equal(B.messages.length, 0, 'B is not told anything yet');
    assert.match(await status(), /Change not yet told/);
    assert.match(await p.locator('#lo-text').inputValue(), /^Namaste! Fewer people needed\. Updated staff booking \(this replaces the earlier one\):[\s\S]*• Boys – 16 \(Evening, report 3:00 PM\)/);
    assert.equal(await p.locator(`[data-action="lo-give"][data-id="${boys.id}"]`).count(), 0, 'nothing left to give');
  });

  await test('the reduction in Marathi: नमस्कार with no name; A still expects 20 until marked sent', async () => {
    await p.selectOption('#lo-lang', 'mr'); await p.waitForTimeout(150);
    const t = await p.locator('#lo-text').inputValue();
    assert.match(t, /^नमस्कार! कमी लोक हवेत\./); assert.match(t, /• बॉईज – 16 \(संध्याकाळ, हजर 3:00 PM\)/); assert.match(t, /कृपया उपलब्धता व संख्या कळवा/);
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(500);
    assert.equal((await p.evaluate(() => window.__copied)).at(-1), t);
    const e = await stored(), A = e.labourOrders.find(o => o.venId === 'ka'), m = A.messages.at(-1);
    assert.equal(m.kind, 'reduction'); assert.equal(m.lang, 'mr'); assert.equal(m.status, 'copied');
    const rd = await p.evaluate(async () => { const LO = await import('./labour-orders.js'), db = await import('./db.js'); const ev = (await db.getAll('events'))[0];
      const l = LO.ordersOf(ev)[0].draft.lines.find(x => x.src === 'b1'); return LO.needReadiness(ev, ev.labourPlan.needs.find(n => n.id === l.need)); });
    assert.equal(rd.stillExpected.length, 1, 'copied is not sent'); assert.equal(rd.stillExpected[0].told, 20); assert.equal(rd.stillExpected[0].step, 'copied');
    await p.locator('#lo-status [data-action="lo-sent"]').click(); await p.waitForTimeout(400);
    assert.equal((await stored()).labourOrders[0].messages.at(-1).status, 'sent');
  });

  await test('B\'s order: the 4 are on B\'s sheet with the same day and shift; sent like any order', async () => {
    await p.locator('#lo-who').selectOption('kb'); await p.waitForTimeout(250);
    const B = (await stored()).labourOrders.find(o => o.venId === 'kb');
    const key = B.draft.lines[0].id;
    assert.equal(await p.locator(`#lo-q-${key}`).inputValue(), '4'); assert.equal(await p.locator(`#lo-s-${key}`).inputValue(), 'e');
    assert.match(await status(), /Saved, not sent yet/);
    await p.locator('#lo-wa').click(); await ask('Send on WhatsApp');
    assert.match((await opened()).at(-1), /^Namaste! Staff booking:[\s\S]*• Boys – 4 \(Evening, report 3:00 PM\)/);
    assert.doesNotMatch((await opened()).at(-1), /– 10/, 'the line B had on the sheet was not added by itself');
  });

  await test('Cancel order: cancelled in the app, then the cancellation is sent and acknowledged, each its own tap', async () => {
    await p.locator('#lo-who').selectOption('ka'); await p.waitForTimeout(250);
    await p.locator('#lo-status [data-action="lo-cancel"]').click(); await p.waitForSelector('#ask-modal.active');
    await p.fill('#lo-cxl-why', 'Postponed'); await ask('Cancel order');
    let A = (await stored()).labourOrders.find(o => o.venId === 'ka');
    assert.equal(A.cancel.comm, 'prepared'); assert.equal(A.cancel.reason, 'Postponed');
    await ask('Send on WhatsApp');
    const msg = (await opened()).at(-1);
    // The order's language is Marathi since the reduction: the cancellation is too, listing what A was last told
    assert.match(msg, /^नमस्कार! स्टाफ बुकिंग रद्द\.\n[\s\S]*कृपया पाठवू नका:\n• बॉईज – 16 \(संध्याकाळ, हजर 3:00 PM\)\n• घाटी – 8 \(सकाळ\)\n• चायनीज आचारी\n/);
    assert.doesNotMatch(msg, /Sample Kaka|Postponed/);
    assert.match(await status(), /cancellation opened – not marked sent/);
    await p.locator('#lo-status [data-action="lo-sent"]').click(); await p.waitForTimeout(400);
    assert.match(await status(), /cancellation sent – not acknowledged yet/);
    assert.equal(await p.locator('#lo-status [data-action="lo-withdraw"]').count(), 0, 'no taking back once sent');
    await p.locator('#lo-status [data-action="lo-cxl-ack"]').click(); await p.waitForTimeout(400);
    assert.match(await status(), /cancellation acknowledged/);
    A = (await stored()).labourOrders.find(o => o.venId === 'ka');
    assert.equal(A.cancel.comm, 'sent'); assert.ok(A.cancel.ack);
    assert.deepEqual(A.log.map(e => e.k).filter(k => k.startsWith('cancel')), ['cancel-prepared', 'cancel-sent', 'cancel-ack']);
  });

  await test('History lists what happened, newest first', async () => {
    await p.locator('#lo-status [data-action="lo-history"]').click(); await p.waitForSelector('#ask-modal.active');
    const h = await p.locator('[data-lo-history]').innerText();
    assert.match(h, /Cancellation acknowledged[\s\S]*Given to another contractor[\s\S]*Confirmed · Boys · 16[\s\S]*Order made/);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  });

  await test('no expense, payment or labour count changed; only orders, needs and the cook\'s tick were saved', async () => {
    const after = await dump();
    assert.deepEqual(after.expenses, before.expenses); assert.deepEqual(after.vPays, before.vPays); assert.deepEqual(after.cPays, before.cPays);
    const strip = e => ({ ...e, _rev: undefined, labourOrders: undefined, labourPlan: undefined, labour: { ...e.labour, rows: e.labour.rows.map(({ confirmed, ...r }) => r) } });
    assert.deepEqual(strip(after.events[0]), strip(before.events[0]));
  });

  await test('the event moves: the order asks for the days to be checked, and nothing moves by itself', async () => {
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
    await p.evaluate(async d => { const db = await import('./db.js'); const ev = (await db.getAll('events'))[0]; const x = { ...ev, date: d }; delete x._rev; await db.putChecked('events', x, ev); }, day(10));
    await openEvent(); await order('kb');
    assert.match(await status(), /Check this order: The event date changed: check the days/);
    await p.locator('#lo-status [data-action="lo-days"]').click(); await p.waitForTimeout(400);
    const e = await stored(), B = e.labourOrders.find(o => o.venId === 'kb');
    assert.equal(B.forDate, day(10)); assert.equal(B.log.at(-1).k, 'reviewed');
    assert.ok(e.labourPlan.needs.every(n => n.date === day(8)), 'the needs keep their day until the owner changes them');
    assert.match(await status(), /Change not yet told/);
  });

  await test('CTO cases on the sheet: a reply before Mark sent, and a sent reduction not yet accepted', async () => {
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await reset();
    await p.evaluate(async ({ BOYS, d }) => {
      const LO = await import('./labour-orders.js'), db = await import('./db.js'); const ev = (await db.getAll('events'))[0];
      let n = 0; const mk = x => x + 'u' + (++n), now = () => new Date().toISOString();
      const ap = (e, r) => ({ ...e, ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}), ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}) });
      const f = (q, ven, src) => ({ venId: ven, lang: 'en', lines: [{ kind: 'shift', src, role: BOYS, date: d, shift: 'e', time: '', qty: q }] });
      let x = ap(ev, LO.saveOrderDraft(ev, f(20, 'ka', 'b1'), mk, now()));
      const a = x.labourOrders.find(o => o.venId === 'ka'); let m = LO.prepareMessage(x, a.id, 'Namaste! Labour order:\nsample', now()); x = ap(x, m);
      x = ap(x, LO.exposeMessage(x, a.id, m.v, 'opened', now())); x = ap(x, LO.markSent(x, a.id, m.v, now()));
      x = ap(x, LO.recordReply(x, a.id, a.draft.lines[0].id, { k: 'confirmed', to: 20 }, now()));
      x = ap(x, LO.saveOrderDraft(x, f(16, 'ka', 'b1'), mk, now()));
      m = LO.prepareMessage(x, a.id, 'Namaste! Fewer people needed.\nsample', now()); x = ap(x, m);
      x = ap(x, LO.exposeMessage(x, a.id, m.v, 'opened', now())); x = ap(x, LO.markSent(x, a.id, m.v, now()));
      x = ap(x, LO.saveOrderDraft(x, f(10, 'kb', 'b2'), mk, now()));
      const b = x.labourOrders.find(o => o.venId === 'kb'); m = LO.prepareMessage(x, b.id, 'Namaste! Labour order:\nsample', now()); x = ap(x, m);
      x = ap(x, LO.exposeMessage(x, b.id, m.v, 'copied', now()));
      x = ap(x, LO.recordReply(x, b.id, b.draft.lines[0].id, { k: 'confirmed', to: 10 }, now()));
      const rec = { ...ev, labourOrders: x.labourOrders, labourPlan: x.labourPlan }; delete rec._rev; await db.putChecked('events', rec, ev);
    }, { BOYS, d: day(8) });
    await openEvent(); await order('ka');
    assert.match(await status(), /Fewer people told – waiting for them to accept/);
    assert.match(await p.locator('[data-lo-ack]').innerText(), /Told 16; they had confirmed 20: not accepted yet/);
    await p.locator('#lo-who').selectOption('kb'); await p.waitForTimeout(250);
    assert.match(await status(), /Confirmed · they replied, but the message is not marked sent/);
    assert.equal(await p.locator('#lo-status [data-action="lo-sent"]').count(), 1, 'Mark sent is still offered');
    assert.equal((await stored()).labourOrders.find(o => o.venId === 'kb').messages[0].status, 'copied');
  });

  await test('Copy safety: a failed save copies nothing and keeps what was typed', async () => {
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await reset(); await openEvent(); await order('ka');
    await p.selectOption('#lo-s-b1', 'e'); await p.selectOption('#lo-s-g1', 'm'); await p.fill('#lo-note', 'Uniform please'); await p.waitForTimeout(150);
    // Another tab saves the event behind this sheet's back: this sheet's copy is stale and its save is refused
    await p.evaluate(async () => { const db = await import('./db.js'); const ev = (await db.getAll('events'))[0]; const x = { ...ev, notes: 'changed elsewhere' }; delete x._rev; await db.putChecked('events', x, ev); });
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(600);
    assert.equal((await p.evaluate(() => window.__copied)).length, 0, 'nothing reached the clipboard');
    assert.equal((await stored()).labourOrders, undefined, 'no order or message stored');
    assert.ok(await p.locator('#lo-err').isVisible(), 'the failure is said');
    assert.equal(await p.locator('#lo-note').inputValue(), 'Uniform please', 'what was typed is kept');
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  });

  await test('Copy safety: the message is saved and frozen before the clipboard; a refused copy can be repeated', async () => {
    await openEvent(); await order('ka');
    await p.selectOption('#lo-s-b1', 'e'); await p.selectOption('#lo-s-g1', 'm'); await p.waitForTimeout(150);
    await p.evaluate(() => { navigator.clipboard.writeText = async t => { const db = await import('./db.js'); const ev = (await db.getAll('events'))[0];
      window.__atCopy = ev.labourOrders?.[0]?.messages?.at(-1)?.status || 'none'; throw new Error('denied'); }; });
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => window.__atCopy), 'copied', 'when the clipboard was asked, the message was already saved and frozen');
    assert.match(await p.locator('#lo-err').innerText(), /Saved, but your phone did not copy it/);
    const m = (await stored()).labourOrders[0].messages;
    assert.equal(m.length, 1); assert.equal(m[0].status, 'copied'); assert.equal(m[0].sentAt, undefined, 'never counted as sent');
    await p.evaluate(() => { window.__copied = []; navigator.clipboard.writeText = t => { window.__copied.push(t); return Promise.resolve(); }; });
    await p.locator('[data-action="lo-copy"]').click(); await p.waitForTimeout(500);
    assert.deepEqual(await p.evaluate(() => window.__copied), [m[0].text], 'Copy again copies the same saved words');
    assert.equal((await stored()).labourOrders[0].messages.length, 1, 'no second message');
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  });

  await test('a removed line awaiting acceptance shows on the sheet; "They accepted" records it', async () => {
    await p.evaluate(async ({ BOYS, GHATI, d }) => {
      const LO = await import('./labour-orders.js'), db = await import('./db.js'); const ev = (await db.getAll('events'))[0];
      let n = 0; const mk = x => x + 'r' + (++n), now = () => new Date().toISOString();
      const ap = (e, r) => ({ ...e, ...(r.labourOrders ? { labourOrders: r.labourOrders } : {}), ...(r.labourPlan ? { labourPlan: r.labourPlan } : {}) });
      const o = LO.ordersOf(ev)[0], lines = o.draft.lines; let x = ev;
      x = ap(x, LO.markSent(x, o.id, o.messages[0].v, now()));
      x = ap(x, LO.recordReply(x, o.id, lines.find(l => l.src === 'g1').id, { k: 'confirmed', to: 8 }, now()));
      x = ap(x, LO.saveOrderDraft(x, { venId: 'ka', lang: 'en', lines: [{ kind: 'shift', src: 'b1', role: BOYS, date: d, shift: 'e', time: '', qty: 20 }, { kind: 'cook', row: 'c1', qty: 3 }] }, mk, now()));
      const m = LO.prepareMessage(x, o.id, 'Namaste! Fewer people needed.\nsample', now()); x = ap(x, m);
      x = ap(x, LO.exposeMessage(x, o.id, m.v, 'opened', now())); x = ap(x, LO.markSent(x, o.id, m.v, now()));
      const rec = { ...ev, labourOrders: x.labourOrders, labourPlan: x.labourPlan }; delete rec._rev; await db.putChecked('events', rec, ev);
    }, { BOYS, GHATI, d: day(8) });
    const exp0 = (await dump()).expenses;
    await openEvent(); await order('ka');
    assert.match(await p.locator('[data-lo-removed]').innerText(), /Ghati: removed \(they had confirmed 8\) – not accepted yet/);
    await p.locator('[data-action="lo-ack-rm"]').click(); await p.waitForTimeout(400);
    assert.equal(await p.locator('[data-lo-removed]').count(), 0);
    const o = (await stored()).labourOrders[0];
    assert.equal(o.log.at(-1).k, 'removal-ack'); assert.ok(o.draft.lines.find(l => l.src === 'g1').gone, 'the line stays removed');
    assert.deepEqual((await dump()).expenses, exp0, 'no expense changed');
  });

  await test('the sheet fits a 360px phone with its status and replies', async () => {
    assert.equal(await p.evaluate(() => { const s = document.querySelector('#lo-modal .sheet'); return s.scrollWidth <= s.clientWidth + 1; }), true);
    await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  });

  await test('no page errors', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  console.log(failed ? 'labour-orders-650 FAIL' : 'Labour orders 6.5.0 Stage 2 PASS');
  process.exit(failed ? 1 : 0);
})();
