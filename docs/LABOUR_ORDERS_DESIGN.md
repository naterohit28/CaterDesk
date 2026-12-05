# CaterDesk v6.5.0 – Labour deployment: plan, order, attend, cost (architecture revision 4)

- **Status:** for the owner's approval. **No storage code is written until revision 4 is approved.**
- **Production baseline:** 6.4.0 (live 5 Dec 2026, merge `46ea193`). It stays live until the whole of v6.5.0 is approved.

**Revisions:**

| Rev | Applied |
|---|---|
| 2 | CTO review of 5 Dec 2026 |
| 3 | Independent review of rev 2 (`f733c09`), CD-650-01 to 06: requirements before orders, safe transfer, attendance limits, append-only history, cancellation steps, change detection |
| **4** | Owner requirement and review of rev 3 (`1a5f2d0`), CD-650-07 to 12: labour **before and after** the event day, date-specific attendance, labour cost completeness and post-event reconciliation. v6.5.0 now covers the **whole labour cycle**, not only ordering |

**Revision 3 text:** where this document says "as revision 3" (order messages, sample texts, the full change rules), the full text is at [`1a5f2d0`](https://github.com/naterohit28/CaterDesk/blob/1a5f2d081395291d3f413d090315b477f555aa5e/docs/LABOUR_ORDERS_DESIGN.md).

**Version:** v6.5.0 = Persistent Labour Order Management, now including dated attendance and cost completeness. CaterDesk Smart moves to a later release, number not fixed.

**Out of scope:** Kitchen Intelligence, analytics, contractor reliability, AI quantity suggestions, broad stress testing, unrelated refactoring, a new store, a `DB_VERSION` change, a new main tab, and any **new** money calculation.

## 0. Can dated attendance be done safely inside the storage limits? (CD-650-12)

**Yes.** The answer was checked on 6.4.0 itself, not assumed.

**The one rule that makes it safe:**
- **The money engine does not change.** Every labour expense is still made by the labour sheet's existing calculation (`saveLabour`): worker-shifts × rate per line; by-order charge + transport; extras; one bill total; shared bills. It runs unchanged, and v6.5.0 adds no second calculation.
- **Dated attendance is the single place where actual numbers are typed** (for a line that uses it). The line's 6.4.0 shift `counts` become a *total written from it in the same save*: Σ of that line's dated entries per shift. `counts` is therefore never a second editable copy.
- Because `counts` is exactly what 6.4.0 prices, a rolled-back 6.4.0 shows and charges the **same money**.

**Checked on 6.4.0 (`46ea193`, 6 Dec 2026).** A sheet was written this way:
- one contractor's Ghati at ₹700 (12 Dec evening 6, 13 Dec morning 8) and ₹800 (12 Dec night 8);
- Rojiya 9, with an explicit 0 on the next day;
- Boys 18 from A + 2 from B;
- the same 8 Ghati on three payable shifts;
- a package contractor (₹9,000, transport included) with no-rate attendance lines;
- a Chinese cook per job + transport, overtime and a tempo.

**Result:**
- 6.4.0's own sheet save produced **every expense exactly as worked out by hand**: Ghati ₹16,200; 8 × 3 shifts = 24 worker-shifts = ₹16,800; package ₹9,000 with nothing extra for its attendance; **total ₹68,650**.
- Two more saves created **no duplicate** and changed no amount.
- The dated entries were kept.
- Every expense stayed on the event, whatever the working date.

**The one rollback risk, and how it is handled:**
- On 6.4.0 the owner can still type a line's totals directly, so they no longer match the dated entries.
- 6.5.0 detects this (§3.3). It treats that line's 6.4.0 totals as the truth, which is also what the money already reflects, and asks the owner to re-place them by day.
- It never reinterprets them silently.

## 1. Decisions (for the owner's approval)

| # | Question | Decision |
|---|---|---|
| 1 | Storage | On the event: `ev.labourPlan` (needs, dated attendance, packages, reviews) and `ev.labourOrders`. No new store; `DB_VERSION` stays 4 |
| 2 | Confirmation | Per order line, tied to the exact terms confirmed |
| 3 | Alerts | Pending from preparation; warning within 48 h of the reporting time; urgent within 24 h |
| 4 | Cancellation | Previewed and sent by hand; internal, sent and acknowledged kept apart |
| 5 | Language | English or Marathi per order; English by default |
| 6 | **Dates** | Event date, working date, reporting date/time and expense date are separate. **Every labour expense belongs to the event**, whatever day the work was done |
| 7 | **Attendance** | Recorded per working date and shift, through the dated grid, for lines that use it. Older lines keep their shift totals until the owner places them by day |
| 8 | **Money** | Only the existing labour-sheet calculation makes expenses. Orders and confirmations never do |
| 9 | **Completeness** | An event with labour planned in v6.5.0 cannot be reconciled while a labour cost item is unresolved. The owner resolves each one (recorded, not applicable, no charge, included in a package, or bill expected later), with a reason where needed |
| 10 | **Templates** | Optional schedule templates fill days, shifts and times only. Never quantities, rates, attendance, expenses or commitments |
| 11 | Delivery | One feature branch in five stages, one release |

## 2. Who owns each figure

| Figure | Single owner | Typed in |
|---|---|---|
| **Required** | `labourPlan.needs[].req`, per worker type + working date + shift | Labour sheet → Plan |
| **Ordered / communicated / confirmed** | `labourOrders` (lines, frozen messages, append-only log) | Order sheet |
| **Actual attendance** (dated lines) | `labourPlan.att` entries: line × need × number | Labour sheet → Attendance by day |
| **Actual attendance** (older, undated lines) | Line `counts` (as 6.4.0) | Labour sheet (as today) |
| **Rate, by-order charge, final charge, extras, bill total** | Labour line (unchanged) | Labour sheet |
| **Expenses** | `expenses`, made only by `saveLabour` (unchanged) or by hand | Labour sheet save / Add expense |
| **Packages** | `labourPlan.pkgs` (what a package covers) + a by-order line (its price) | Labour sheet → Package |
| **Cost review decisions** | `labourPlan.review` | Labour cost check |
| **Payments and dues** | `vPays`, credit expenses (unchanged) | Payment screens |

**Rollback rules:**
- **No new fields on labour lines.** 6.4.0's sheet save rebuilds each line from a fixed field list.
- `ev.labourPlan` and `ev.labourOrders` are event fields, which every 6.4.0 save keeps (tested, §12).
- Lines keep their ids, so the plan refers to them by id.

## 3. Schema

### 3.1 Needs: what is required, by day and shift (CD-650-01, 07)

```js
ev.labourPlan = {
  needs: [{
    id:      'LN…',                    // stable; order lines and attendance point here
    role:    'Ghati – घाटी',           // worker type (the sheet's own names)
    date:    'YYYY-MM-DD',             // working date = reporting date (may be before or after the event date)
    shift:   'm'|'e'|'n'|'f'|'l'|'t',  // Morning, Evening, Night, Full day, Loading, Late
    time:    'HH:MM' | '',             // reporting time
    ends:    'same' | 'next',          // the shift ends after midnight: information only, never a second shift
    purpose: '',                       // e.g. "Unloading and setup" (≤ 80)
    svc:     '' ,                      // the meal service it supports, if any
    req:     1–10000 | null,           // people required; null = not decided yet (a template slot), never counted as 0
    cancel:  null | { at, reason },    // this work was called off
    extra:   false,                    // added after the event (unplanned shift)
    at, upd
  }],
  att:    [ … ],   // §3.3
  dated:  { … },   // §3.3
  pkgs:   [ … ],   // §3.4
  review: { … }    // §3.5
}
```

- **A need is a worker type on one working date and shift, not a contractor.**
  - Several contractors can fill one need through their orders (§6).
  - The same worker type and shift on two dates is two needs.
- **Overnight work:**
  - `ends: 'next'` only says the shift runs past midnight. It is one shift and one charge unless the owner adds another need (another shift), an overtime extra, or a package.
  - Work that *starts* after midnight (e.g. 00:30 loading) is a need on the next date.
- **Cooks per job:** a by-order cook line already carries its own job (meal, service, date, time, dishes) and is **not** a need. Its requirement is "job covered" (§6.3).

**Older sheets: the `asked` field.**
- A line with `asked` and no need is shown as "Needed 20 (older sheet) – choose the day and shift".
- When the owner places it, the need is created and, **in the same save**, that line's `asked` is cleared, so there is one source.
- `asked` is planning only; clearing it changes no money.

### 3.2 Orders

As revision 3, with one change: **a shift line names a need** (worker type + date + shift), and the contractor is the order's.

```js
LabourOrder = { id, venId, lang, draft: { note, rates, ingr, lines: [Line] }, messages: [Message], log: [LogEntry],
                cancel: null | { at, reason, comm: 'none'|'prepared'|'sent', ack }, forDate, seq, at, upd }
Line    = { id, kind: 'shift'|'cook', need?: 'LN…', row?: 'cook line id', qty: 1–10000 | null, time: '', gone: null | ISO }
Message = { v, kind: 'order'|'revision'|'reduction'|'cancel', lang, text, terms, status: 'prepared'|'opened'|'copied'|'sent', at, … }
LogEntry= { n, at, k, line?, v?, from?, to?, note? }   // append-only
```

- **Messages and the log:** frozen once WhatsApp opens or Copy is tapped. The draft is separate. History is append-only, with no silent trimming (limit 200 messages / 2,000 log entries; at the limit "make a new order").
- **Log entry kinds:** `created`, `qty`, `time`, `added`, `gone`, `exposed`, `sent`, `confirmed`, `declined`, `transfer-out`, `transfer-in`, `cancel-prepared`, `cancel-sent`, `cancel-ack`, `reopened`.
- **Confirmations** name the message version `v` they answer. A message never shown cannot be confirmed.

### 3.3 Dated attendance: the actual numbers (CD-650-09, 12)

```js
labourPlan.att = [{
  id:   'LA…',
  need: 'LN…',                 // which working date + shift + worker type
  row:  'labour line id',      // which sheet line (= contractor + rate) the workers came under
  n:    0–10000, step 0.5,     // worker-shifts actually worked; 0 = explicitly nobody (half shifts as 6.4.0 allows)
  note: '',                    // e.g. "2 left early" (≤ 120)
  at, upd
}]
labourPlan.dated = { [rowId]: { e: 14, n: 8, … } }   // the counts 6.5.0 last wrote on that line
```

**Rules:**
- **A line is "dated" once it has an entry in `dated`.** Its `counts` = per shift, Σ `n` of its entries on non-cancelled needs. They are written in the same save as the entries, and its counts box on the sheet is read-only ("from Attendance by day").
- **A line with no `dated` entry is "undated":** its `counts` are typed as in 6.4.0.
- **There is never both for one line.**
- **Placing an undated line by day** ("Split by day") requires the dated entries to add up **exactly** to its existing counts per shift. The owner places them; the app proposes nothing. Historical lines are never reinterpreted on their own.
- **Recorded vs not recorded:**
  - No entry = **not recorded**.
  - `n: 0` = **explicitly nobody**. It is stored here, although 6.4.0's `counts` drop zeros.
- **One entry per need + line.** Partial, full and extra attendance are just numbers compared with what was confirmed (§6.1).
- **Additional shift:** a need marked `extra: true`, added afterwards.
- **Work done by another contractor:** an entry on that contractor's line against the same need.
- **Worker-shifts, never people.** The sum of `n` is always called worker-shifts. "8 workers × 3 shifts = 24 worker-shifts" is shown when the owner says it was the same people. The app never claims a count of unique people.

**Rollback detection:**
- On opening, a dated line whose `counts ≠ dated[row]` was changed on 6.4.0. 6.5.0:
  1. Shows "Attendance for Ghati (A) was changed in an older version: 22 → 24 worker-shifts. Place the difference by day".
  2. Treats that line as **undated until resolved**: its current `counts` and its existing expense stay the truth, and nothing is overwritten.
- A dated entry whose line was deleted on 6.4.0 is shown as "line removed", and nothing is charged for it, since 6.4.0 already removed the expense.

**Expense text:**
- When v6.5.0 saves a dated line, the existing expense's *notes* list the dates, e.g. "Labour sheet: 12 Dec Evening 6, 13 Dec Morning 8 @ ₹700".
- The expense **date stays the event date** (as 6.4.0), so every labour cost belongs to the event and its profit, whatever the working date.

### 3.4 Packages (CD-650-10)

```js
labourPlan.pkgs = [{
  id:     'LP…',
  row:    'by-order labour line id',      // its price: agreed `rate`, `final` when billed, transport in or out (6.4.0 fields)
  covers: ['LN…'],                        // the needs (working dates + shifts) the package covers
  incl:   ['travel', 'fee', 'other'],     // which extras the package already includes
  note:   '', at, upd
}]
```

- **The price** is an existing by-order line (`job: true`, agreed then final charge, transport in or out). 6.4.0 already makes exactly one expense from it (tested).
- **Attendance** under the package is recorded on that contractor's shift lines **with no rate**. 6.4.0 makes no expense from lines with no rate (tested). The workers are still counted for readiness and completeness.
- **Double-charge guard:** the cost check (§9) flags:
  - a covered need whose attendance sits on a line **with** a rate;
  - an extra (transport, mukadam fee, other) of a kind in `incl` recorded for the same contractor.
  Each flag needs a decision: "it is extra" or "remove it". This uses the existing duplicate check (`labourDuplicates`) for hand-entered items.
- **Charges outside the package** (overtime, extra loading) are ordinary extras on the sheet, as today.

### 3.5 Cost review decisions

```js
labourPlan.review = [{ key: 'att:LN12:B1' | 'extras:ka' | …, d: 'recorded'|'na'|'nocharge'|'included'|'expected', reason: '', at }]
```

- **Append-only:** the latest entry for a `key` is the current decision, and earlier ones stay as history.
- `key` names one item of the cost check (§9).
- `reason` (≤ 200) is required for `na`, `nocharge` and `expected`.

## 4. Validation (db.js: normal saves and backup imports)

An invalid `labourPlan` or `labourOrders` refuses the whole event with a plain message. Nothing is half-saved.

**Needs**
- `id` unique in the event; `role` ≤ 80; `date` a real date; `shift` a sheet key; `time` empty or HH:MM.
- `ends` is `same` or `next`; `purpose` ≤ 80; `req` null or a whole number 1–10,000.
- At most one non-cancelled need per role + date + shift.

**Attendance**
- `id` unique; `need` and `row` strings ≤ 40.
- `n` is a number from 0 to 10,000 in steps of 0.5.
- At most one entry per need + row; `note` ≤ 120.

**Dated**
- Keys ≤ 40; values are shift-key → number maps (as `counts`).

**Packages**
- `id` unique; `row` ≤ 40; `covers` is a list of strings; `incl` is a subset of the sheet's extra kinds.

**Review**
- An append-only list; `d` from its list; a reason where required.

**Orders (as revision 3)**
- shapes, quantities and ids;
- messages frozen once exposed;
- log append-only;
- confirmations only of exposed versions;
- cancellation moves forward only.

**Not checked by the database:** whether a referenced line, need or contractor still exists. This is shown in the app, because a rolled-back 6.4.0 may delete them and the data must still load.

**Checked by the app when saving**
- An attendance entry's line has the need's worker type.
- A dated line's `counts` equal the sum of its entries.
- A package's covered attendance is on lines with no rate, or flagged.

## 5. Order states

The state is worked out by pure functions in `public/labour-orders.js`, never stored twice.

| Shown | Rule |
|---|---|
| **Cancelled** | `cancel` set; the step from §7.2 is shown beside it |
| **Draft** | No message exposed yet |
| **Change not yet told** | The draft differs from the newest exposed message in a way that must be told (§7.1) |
| **Opened / Copied** | Exposed, not marked sent |
| **Sent – awaiting reply** | No line validly confirmed |
| **Partly confirmed** | Some lines validly confirmed, and some short or not accepted |
| **Confirmed** | Every active shift line validly confirmed for at least its `qty`, and every active cook line validly accepted |

- **A confirmation is valid** while every confirmation-relevant term (§7.1) is unchanged since the message it answered.
- **Cook lines** are jobs: accepted or not. Their team size is information and never a head count.

## 6. Calculations (pure functions, injected clock)

### 6.1 Readiness and actuals, per need

| Figure | Formula |
|---|---|
| **Required** | `need.req` (null = "not decided", shown, never 0) |
| **Ordered** | Σ `qty` of active lines on this need (any contractor; order not cancelled, line not gone) |
| **Confirmed** | Σ `min(confirmed, qty)` of valid confirmations |
| **Offered above order** | Σ `max(0, confirmed − qty)` |
| **Short** | `max(0, Required − Confirmed)` |
| **Over-committed** | `max(0, Confirmed + Offered above order − Required)`: a warning, never fixed silently |
| **Still expected** | Numbers a contractor was told and not yet told otherwise (reductions, cancellations): shown, never counted as Confirmed |
| **Actual** (after the work) | Σ `att.n` on this need |
| **Actual vs confirmed** | Per contractor: fewer, same, or more (additional workers) than confirmed. Information for the bill check, never a charge |

- **Needs are never added together.** Worker-shift totals appear only where the owner reads cost, labelled "worker-shifts".
- **Unplaced `asked`** from older sheets follows §3.1.

### 6.2 Moving a shortfall (CD-650-02)

This works as in revision 3.
- It is one checked save against the event revision; **Unfilled** is recomputed at save time; the transfer id is never applied twice.
- A's confirmed 16 stays valid, with "tell A: 16, not 20" until a reduction is exposed.
- B gets a line on the **same need**.
- A later "20 can come" from A is accepted and shows **Over-committed by 4**.

### 6.3 Cooks per job

- **States:** Covered (valid acceptance), Awaiting reply, Not ordered, Declined.
- Team size is shown when known.
- The cook line's 6.4.0 `confirmed` = true while at least one active, not-cancelled order line for it has a valid acceptance, recalculated from all orders in the same save. It never makes an expense.
- **Money:** the existing by-order charge (agreed, then final) + transport. **Never per shift.**

### 6.4 Timing

**Reporting moment:**
- the line's time, else the need's time, on the need's working date, in the phone's local time;
- with no time, the start of that date;
- for a cook, its own date and time.

| Before the reporting moment | Shown |
|---|---|
| more than 48 h | Readiness table only |
| 48 h or less, Short > 0 or a cook job not covered | **Warning** (Pending work, Home) |
| 24 h or less | **Urgent** |
| afterwards | **Attendance not recorded** (neutral) until an entry exists, explicit zero included; then the cost check (§9) |

## 7. Changes, messages, cancellation

### 7.1 Which changes do what (CD-650-06)

| Change | Confirmation | Must be told |
|---|---|---|
| People increased | Counts up to the old confirmed number | Yes |
| People reduced | Stays valid (counted up to the new `qty`) | Yes (reduction) |
| Working date, shift, reporting time, `ends` | Invalid | Yes |
| Venue | Invalid for every line | Yes |
| Meal service or meal (cook) | Invalid | Yes |
| Guest count of the cook's service | Invalid | Yes |
| Cook dishes, work items or requested team size | Invalid | Yes |
| Ingredient responsibility | Invalid for cook lines | Yes |
| Instructions | Stays valid | Yes ("not yet told") |
| Need cancelled | Line no longer counts | Yes (cancellation of that line) |
| Line added / removed | New line needs confirming / not counted | Yes, if exposed |
| Worker type renamed | Invalid | Yes |
| Contractor | Not editable: cancel and make a new order | – |
| Rates shown, language, greeting | Unchanged | No |
| Required changed | Orders untouched; readiness recalculated | No (owner decides) |

### 7.2 Cancellation

The steps are kept apart:
1. **Cancelled in the app:** stops counting, and shows "A still expects to send 16" if A was told.
2. **Cancellation sent.**
3. **Acknowledged.**

**Rules:**
- Withdrawal is allowed only before the cancellation is sent.
- **Cancelling an order or a need deletes nothing:**
  - attendance already recorded stays;
  - expenses stay;
  - "Cancelled after A was told: any charge?" becomes a cost check item (§9).

### 7.3 Texts and sending

- Revision, reduction and cancellation texts in English and Marathi, as in revision 3. Working dates are always written out, e.g. "Fri 12 Dec, Night, report 10:00 pm (ends after midnight)".
- **Privacy:** as 6.4.0, with no name after the greeting ("Namaste!" / "नमस्कार!").
- **Sending:** save first, then a fresh "Send on WhatsApp" tap opens WhatsApp (`offerWhatsApp` / `openWa`). Opening or copying freezes the version. "Sent" is only ever a tap.

## 8. Recording attendance by day (CD-650-09)

**Labour sheet → Attendance by day:** one compact card per working date, in date order, e.g. "Fri 12 Dec (day before)" and "Sat 13 Dec (event day)".

Each card lists:
- its needs (worker type · shift · reporting time);
- under each need, one row per contractor line that was ordered on it or already has an entry.

| Ghati · Night · 10:00 pm | Ordered | Confirmed | Came |
|---|---:|---:|---|
| Contractor A (₹800) | 8 | 8 | [ 8 ] |
| + Another contractor or rate | | | |

**Entering numbers:**
- "Came" is typed by the owner.
- A **"Same as confirmed"** tap fills the confirmed number **as a visible suggestion**, which the owner then saves. Nothing is recorded by itself.
- **"Nobody came"** records an explicit 0.

**Other cases:**
- **Extra workers:** type more than confirmed; the difference is shown.
- **Additional shift:** "+ Add a shift on this day", stored as `extra: true`.
- **Work by another contractor:** "+ Another contractor or rate" adds an entry on that contractor's line. If the line does not exist yet, a new sheet line is created for it, with a rate box.

**Saving:**
- Saving writes the entries and the dated lines' `counts` totals, then runs the **existing** sheet save, so the existing expense path does the money.
- Repeated saves update the same expenses (existing expense ids per line, tested).

**Unchanged:** shift lines that have never been dated (all older events) keep the 6.4.0 counts boxes, with a "Split by day" link.

## 9. Labour cost check and reconciliation (CD-650-10, 11)

A pure function `labourCostCheck(ev, expenses, vendors)` lists items. Each item is **resolved**:
- by data (the cost is recorded); or
- by a decision in `labourPlan.review`.

| Item | Resolved when |
|---|---|
| A need whose reporting moment has passed, with no attendance entry for a contractor ordered on it | An entry exists (0 counts) or the need is cancelled |
| Attended worker-shifts on a line with no rate, no package and no bill total | A rate, a package or a bill total; or **No charge** + reason |
| A cook job done with no agreed or final charge | A charge; or **No charge** + reason |
| A contractor with labour on the event whose final bill is not in yet (no bill photo on their labour expense, no final charge, no bill total) | Bill photo / final recorded; or **Paid by rates, no bill** + reason; or **Bill expected later** + reason |
| Extras per contractor: transport, mukadam fee, overtime, loading | Recorded on the sheet; or **Included** (in a package / bill); or **Not applicable** (one tap for all four) |
| Package double-charge flags (§3.4) and hand-entered duplicates (`labourDuplicates`) | "It is extra" or removed |
| Cancelled work after the contractor was told | **No charge**; or the charge recorded (extra / other work) |
| Staff meals for labour | Recorded through its usual expense category; or **Not applicable** |

**Not an item:**
- **Unpaid is not missing.** A recorded expense owed to a contractor is complete. Settlement ("₹10,800 owed to A") is shown beside the check, never as a gap.

**How it joins reconciliation:**
- **Events with a v6.5.0 labour plan:** unresolved items are added to `reconBlockers`, so the event cannot be reconciled until each is resolved. There is no blanket "reconcile anyway" for these; each item needs its own decision.
- **Bill expected later:** this decision allows reconciliation, and the event shows "Reconciled – 1 labour bill expected".
- **When a late bill arrives:** recording it changes the costs, so the **existing** snapshot comparison marks the event "Changed after reconciling – check again". This reuses the current reconciliation safeguards.
- **Older events without a labour plan:** they keep today's warnings (`costGaps`) unchanged. Old events are never newly blocked.
- **On a rolled-back 6.4.0:** the labour items are not checked, which is less strict but not wrong. The decisions are kept and apply again on v6.5.0.
- **Nothing here creates an expense.**

## 10. Schedule templates (CD-650-08, P1)

"Plan from a template" on the Plan step fills days, shifts, times and purposes as **slots with "how many?" empty** (`req: null`). Every slot can be edited, moved or removed.

| Template | Slots (day relative to the event · shift · time · purpose) |
|---|---|
| Breakfast | −1 Evening 4:00 pm unloading, setup · −1 Night 10:00 pm cutting, prep · 0 Morning 4:00 am cooking, service |
| Lunch | −1 Evening 4:00 pm unloading, setup · −1 Night 10:00 pm cutting, prep · 0 Morning 5:00 am cooking · 0 Full day 8:00 am service · 0 Loading 4:00 pm cleaning, packing |
| Dinner | 0 Morning 7:00 am material, prep · 0 Evening 3:00 pm cooking, buffet, service · 0 Night 9:00 pm service, cleaning (ends after midnight) · +1 Loading 12:30 am equipment, return |
| Full day | −1 Evening setup · 0 Morning · 0 Full day service · 0 Night cleanup |
| Multi-day | One empty day per event service date |
| Corporate | 0 Morning setup · 0 Full day service · 0 Evening dismantling |
| House catering | 0 Morning prep · 0 Evening service |
| Outdoor | −1 Evening loading, transport · 0 Morning setup · 0 Full day service · 0 Night dismantling |
| Custom | Empty |

**Rules:**
- Templates are code constants (not stored). Applying one never sets people, rates, attendance, expenses or orders.
- Times are examples to be edited.
- Applying a template to a day that already has slots only adds the missing ones.

## 11. Other paths inspected (6.4.0, `46ea193`)

| Path | 6.4.0 | v6.5.0 |
|---|---|---|
| Event delete | Refused with expenses or payments; otherwise plan and orders go with it, and Undo restores them (tested) | Unchanged; the prompt counts orders and attendance entries |
| Contractor delete | Blocked only by expenses or payments | Also blocked by an order not cancelled, or a cancellation not yet sent |
| Labour line deleted | Line and its expense go | Its attendance shows "line removed"; orders on its needs stay |
| Line reassigned (contractor changed) | Only `venId` changes | Attendance stays on the line (now that contractor's); shown for review |
| Event moved | `keepForDates` touches vendor orders only; plan and orders unchanged (tested) | "Event moved: check the working days". Needs keep their dates until the owner moves them (each move is a change, §7.1) |
| Reconciliation | Snapshot of costs, bill, guests; reopens on change | Labour items join `reconBlockers` for planned events (§9) |
| Shared bills (split) | A sheet expense shared with other events keeps the parts adding up | Unchanged: dated lines go through the same save |
| Backup checks | Unknown event fields kept and checksummed; a differing same-id merge is refused (tested) | db.js checks both lists (§4); format unchanged |
| Atomic saves | `commitChanges` / `putChecked` with revision checks | Every plan, order and attendance save goes through them |

## 12. Evidence on 6.4.0 (`46ea193`, synthetic data, Edge)

**A. Data kept** (5–6 Dec 2026). `labourPlan` and `labourOrders` came through **byte for byte**:
- event edit and reschedule;
- labour sheet saves with attendance and rates;
- a separate expense;
- JSON backup restore and merge (an older backup merged on top is refused as a conflict);
- event delete and Undo;
- encrypted backup with 300 photos on a new device (13/13);
- Google Drive backup and restore, mocked (18/18).

**B. Money correct** (6 Dec 2026, §0). 6.4.0's own sheet save priced a v6.5.0-written sheet exactly as worked out by hand:

| Line | Hand-worked | 6.4.0 |
|---|---:|---:|
| Ghati, contractor A: 12 Dec Evening 6 × ₹700, 13 Dec Morning 8 × ₹700, 12 Dec Night 8 × ₹800 | ₹16,200 | ₹16,200 |
| Rojiya, B: 12 Dec Night 9 × ₹650 (13 Dec explicit 0) | ₹5,850 | ₹5,850 |
| Boys, A: 18 × ₹600 | ₹10,800 | ₹10,800 |
| Boys, C (filling the shortage): 2 × ₹600 | ₹1,200 | ₹1,200 |
| Ghati, X: same 8 workers × 3 payable shifts = 24 worker-shifts × ₹700 | ₹16,800 | ₹16,800 |
| Package (transport included), attendance on lines with no rate | ₹9,000 | ₹9,000 |
| Chinese cook per job + transport | ₹4,500 + ₹600 | ₹4,500 + ₹600 |
| Overtime 2 × ₹600; tempo | ₹1,200; ₹2,500 | ₹1,200; ₹2,500 |
| **Total** | **₹68,650** | **₹68,650** |

- Two further saves: no duplicate, no change.
- All expenses are on the event.

**Committed tests:** both runs become committed tests in Stage 1:
- `tests/labour-plan-rollback.cjs`, which runs the **v6.4.0 tag's build** against v6.5.0-written data and back;
- `tests/labour-money.cjs`, with all 18 owner scenarios (§14) and hand-worked totals.

## 13. Screens (the Labour card stays the way in; no new tab)

**Event → Labour card** (compact):
- One status line per contractor (Confirmed / Awaiting reply / Short / Over-committed / "still expects").
- **Labour readiness** per working day: "Fri 12 Dec (day before) · Ghati Night 8 of 8 · Rojiya Night 9 of 10 short 1".
- After the event, **Labour cost check: 3 to resolve** opens §9.

**Labour sheet** (the only place for labour numbers and money), in three steps on one sheet:
1. **Plan:** days, shifts, times, purposes and "how many"; "Plan from a template".
2. **Attendance by day:** §8.
3. **Rates and bills:** the existing lines, rates, by-order charges, extras and bill total, plus **Package**.

**Order sheet:** as revision 3 (Save & send, Copy, Mark sent, Mark confirmed per line, Declined, Give the rest, Cancel, History).

**For every screen:** Android first, English and Marathi, 150% text, 360 px wide, 48 px buttons, statuses always in words.

## 14. The owner's 18 scenarios (each a committed test with hand-worked totals)

| # | Scenario | How v6.5.0 handles it |
|---|---|---|
| 1 | Lunch: day-before evening and night, event-day morning | Lunch template → 3+ needs on two dates; orders and attendance per need; all expenses on the event |
| 2 | Dinner: morning, evening, night, next-day 12:30 am loading | Needs on the event date + a Loading need on the next date; Night `ends: next` |
| 3 | Same worker type and shift on two dates | Two needs; never added together |
| 4 | Same workers, three payable shifts | Three needs, 8 each = 24 worker-shifts × rate (₹16,800, tested) |
| 5 | Overnight shift, no duplicate charge | `ends: next` is information only; one need, one charge |
| 6 | Contractor sends fewer than confirmed | Actual < Confirmed shown; the charge is the actual × rate |
| 7 | Another contractor fills the shortage | Transfer (§6.2) or a direct order; their attendance on their own line (tested: ₹1,200) |
| 8 | Explicit zero vs not entered | `n: 0` vs no entry; the cost check treats them differently |
| 9 | Cooks per job | By-order line: charge + transport, never per shift (tested) |
| 10 | Package with transport and several shifts | `pkgs` + a by-order line; attendance on lines with no rate (tested: ₹9,000 only) |
| 11 | Overtime or loading outside the package | An extra on the sheet; `incl` decides whether it is flagged |
| 12 | One contractor bill covering several dates | One expense per contractor line, the dates listed in its notes; or the bill total |
| 13 | One contractor bill shared across events | The existing Share bill (split) on that expense |
| 14 | Day-before labour in the event's profit | Expenses carry the event id and event date (tested) |
| 15 | Late bill after reconciling | "Bill expected later", then the existing snapshot reopens the event |
| 16 | Repeated attendance saves | Same expense ids, no duplicates (tested) |
| 17 | Order cancelled after work or charge | Cancellation deletes nothing; the cost check asks about any charge |
| 18 | Backup and rollback | Byte-for-byte rollback suite; money identical on 6.4.0 (tested) |

## 15. Acceptance tests

1. The 18 scenarios (§14), with hand-worked totals and integer-paise checks.
2. Pure functions: readiness, over-commitment, change matrix, states, cost check, template application. Table-driven, with an injected clock.
3. Dated attendance: `counts` always equal the sum of the dated entries. Split by day must add up exactly. A 6.4.0 edit is detected and the line falls back to undated; nothing is reinterpreted.
4. Orders: save first and fresh tap; freezing; append-only log; confirmations of exposed versions only; transfer idempotent; cancellation steps.
5. Cost check: every item and decision. Unpaid ≠ missing. Old events never newly blocked. A late bill reopens the event through the existing snapshot.
6. Validation of every rule in §4, on saves and imports.
7. Money untouched by orders: expenses, payments and dues compared before and after every order action.
8. Rollback suite: the v6.4.0 build ↔ v6.5.0 data, JSON, encrypted and Drive; a shared bill and a payment allocation kept.
9. Phone check (Chrome, sample data): English and both languages, 150% text, 360 px.

## 16. Delivery and estimate

**One branch, `feat/6.5.0-labour`; one PR; one release.** v6.4.0 stays live until the owner approves the whole release.

| Stage | Contents | Ends with |
|---|---|---|
| **1. Storage foundation** | `labourPlan` (needs, att, dated, pkgs, review) and `labourOrders`; db.js validation; pure-function module; committed rollback and money suites | Targeted tests |
| **2. Orders** | Save & send, frozen messages, log, confirmations, changes, transfer, cancellation steps, Marathi | Targeted tests |
| **3. Plan and attendance by day** | Plan step, templates, Attendance by day, dated totals into the existing sheet save, Split by day, packages, 6.4.0-edit detection | Targeted tests + the 18 scenarios |
| **4. Readiness and cost check** | Readiness by working day, 48 h / 24 h alerts, labour cost check, joining `reconBlockers`, contractor-delete guard | Targeted tests |
| **5. Release verification** | Version, What's new, full CI, phone check by Claude (Chrome, sample data), **owner approval**, merge at the tested commit, live check | Owner approval |

**Estimate:**
- About **four times the size of 6.4.0** (revision 3 was about twice).
- Stage 3 is the largest, because it changes the labour sheet screen. The money calculation itself does not change.
- If time presses, the P1 items (templates, Marathi messages) can move to 6.5.1 **only with the owner's decision**. The P0 items are not split.

**Unchanged throughout:** no `DB_VERSION` change, no new store, no migration, no new money calculation, no new main tab.
