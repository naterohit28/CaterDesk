# CaterDesk v6.5.0 – Persistent labour order management: architecture (revision 3)

- **Status:** for the owner's approval. **No storage code is written until it is approved.**
- **Production baseline:** 6.4.0 (live 5 Dec 2026, merge `46ea193`). It stays live until the complete v6.5.0 is approved.
- **History of this document:**
  - Revision 2 applied the CTO review of 5 Dec 2026.
  - **Revision 3** applies the independent review of revision 2 (commit `f733c09`):
    - **CD-650-01** requirements exist before any order;
    - **CD-650-02** safe transfer of a shortfall;
    - **CD-650-03** attendance limits stated honestly;
    - **CD-650-04** structured, append-only history;
    - **CD-650-05** cancellation in steps;
    - **CD-650-06** wider change detection;
    - the additional engineering requirements.
- **Version:** v6.5.0 is *Persistent Labour Order Management*. CaterDesk Smart moves to a later release; its number is not fixed yet.
- **Out of scope:**
  - Kitchen Intelligence, analytics, automatic suggestions, broad stress testing, unrelated refactoring;
  - new database stores, a `DB_VERSION` increase, any change to money calculations;
  - any change to how attendance is recorded.

## 1. Decisions (accepted in both reviews; for the owner's approval)

| # | Question | Decision |
|---|---|---|
| 1 | Storage | On the event record (`ev.labourPlan`, `ev.labourOrders`). No new store; `DB_VERSION` stays 4. |
| 2 | Confirmation | Per order line, tied to the exact terms that were confirmed. |
| 3 | Alerts | **Pending** from the moment an order is prepared.<br>**Warning** within 48 h of the reporting time; **urgent** within 24 h.<br>After the reporting time, attendance status, within the limits in §8. |
| 4 | Cancellation | Previewed and sent by hand. Internal cancel, cancellation sent and contractor acknowledged stay distinct (§7). |
| 5 | Language | English or Marathi per order; English by default. |
| 6 | Delivery | Four stages on one feature branch, one commit series per stage, one release. |

## 2. Who owns each figure

**An order never creates or changes** an expense, attendance, a due, a payment or a rate.

| Figure | Owner (where it is stored) | Entered |
|---|---|---|
| **Required** (people needed per day and shift) | `ev.labourPlan.needs` (new, §3.1). The labour row's `asked` is kept as a mirror for 6.4.0. | Once, on the labour sheet's "Needed" box for each row (§10) |
| **Ordered** | Order line `qty` | In the order sheet |
| **Communicated** (what the contractor was told) | The order's message versions (`terms`) | Automatically, when WhatsApp opens or Copy is tapped |
| **Confirmed** | Append-only confirmation records in the order log | "Mark confirmed" |
| **Attended** | Labour row `counts` (unchanged from 6.4.0) | Labour sheet |
| **Agreed rate / final bill** | Labour row `rate`, `final`, bill total (unchanged) | Labour sheet |
| **Payments / dues** | `vPays`, and expenses with `pay: credit` (unchanged) | Payment screens |

**Rules for rollback compatibility:**
- **Labour rows get no new fields.** 6.4.0's `saveLabour` rebuilds each row from a fixed field list (app.js line 1914), so any new row field would be lost on a 6.4.0 save.
- **Both new lists are event fields.** 6.4.0's event and sheet saves keep unknown event fields (§9).
- **References use row ids.** Rows keep their ids on every save.

## 3. Schema

### 3.1 Requirements: `ev.labourPlan` (CD-650-01)

```js
ev.labourPlan = {
  needs: [{
    id:   'LN…',                  // stable; order lines point here
    row:  'labour row id',        // which worker type / sheet line this is for
    date: 'YYYY-MM-DD',           // reporting date (may be the day before the event)
    shift:'m'|'e'|'n'|'f'|'l'|'t',// the labour sheet's own shift keys
    time: 'HH:MM' | '',           // usual reporting time for this slot (a line may differ)
    req:  1–10000,                // people needed in this slot
    at: ISO, upd: ISO
  }],
  mirror: { [rowId]: n }          // the `asked` value 6.5.0 last wrote on each row (detects edits made on 6.4.0)
}
```

- **A need is a slot.** One need = one row on one date and shift. It exists **before** any order, so a slot with nothing ordered still shows as short.
- **Slots are never added together.** Fri Evening 10 and Sat Evening 20 are two needs.
- **Cooks have no needs.** A specialist cook row already describes its job (meal, service, date, time, dishes) in 6.4.0 fields. Its requirement is "this job is covered", not a head count (§6.3).

**The `asked` mirror (one place to type, 6.4.0 still sensible):**
- 6.5.0 writes `row.asked` in the same save as the needs, set to the earliest need's `req`. 6.4.0's order preview fills its box from `asked`.
- `mirror[row]` records the value written.
- On opening, if `row.asked ≠ mirror[row]`, `asked` was changed on 6.4.0:
  - **Row with one need:** the need takes the new value (the owner's latest entry).
  - **Row with several needs:** the app shows "Needed was changed on an older version: check the days" and changes nothing.

**Events from before 6.5.0:**
- A row with `asked` and no need is an **unplaced requirement**: "Needed 20 – day and shift not set".
- If every order line for that row is on one date and shift, it counts against that slot.
- Otherwise the readiness table shows "set the day and shift" instead of a number. **No shortage is guessed.**
- The need is written the first time the owner confirms the day and shift. It is never invented silently.

### 3.2 Orders: `ev.labourOrders`

```js
LabourOrder = {
  id: 'LO…', venId: 'contractor id',
  lang: 'en' | 'mr',
  draft: {                               // the editable part; never sent as such
    note: '', rates: false, ingr: false,
    lines: [ Line ]
  },
  messages: [ Message ],                 // versions; frozen once exposed (below)
  log: [ LogEntry ],                     // append-only structured history (§3.3)
  cancel: null | { at, reason, comm: 'none' | 'prepared' | 'sent', ack: null | ISO },
  forDate: 'YYYY-MM-DD',                 // event / service date when made (moved-event check)
  seq: n,                                // last log sequence number
  at: ISO, upd: ISO
}

Line = {
  id: 'LL…',                             // stable for the life of the order
  kind: 'shift' | 'cook',
  need: 'LN…',                           // shift lines: the slot this fills
  row:  'labour row id',                 // cook lines: the cook job; shift lines: copy of need.row
  qty:  1–10000 | null,                  // shift lines: people (required); cook lines: team size if asked for, else null
  time: 'HH:MM' | '',                    // reporting time if different from the need's
  gone: null | ISO                       // taken out of the order (kept, never counted)
}

Message = {
  v: 1, 2, …,                            // never reused
  kind: 'order' | 'revision' | 'reduction' | 'cancel',
  lang, text,                            // the exact text, ≤ 4000
  terms: {                               // structured copy of what this text promises (§7)
    venue, note, ingr, rates,
    lines: [{ id, need, row, role, date, shift, time, qty, svc, meal, guests, dishes, items, people }]
  },
  status: 'prepared' | 'opened' | 'copied' | 'sent',
  at, openedAt?, copiedAt?, sentAt?
}
```

**Draft vs history (CD-650-04):**
- **A `prepared` message has not been shown outside the app.** The newest prepared message can be replaced by a newer draft.
- **Opening WhatsApp or tapping Copy freezes it** (`opened` / `copied`). From then on it may have reached the contractor, so it is never edited or replaced, even if never marked sent.
- **A later change** always adds a new version.

### 3.3 The order log (append-only)

```js
LogEntry = { n: seq, at: ISO, k: kind, line?: 'LL…', v?: msgVersion, from?, to?, by?: 'owner', note? }
```

| `k` | Records |
|---|---|
| `created` | The order was made (`to` = the first lines and quantities) |
| `qty` / `time` / `added` / `gone` | A draft change to a line (from → to) |
| `exposed` | Message `v` was opened in WhatsApp or copied |
| `sent` | Message `v` was marked sent |
| `confirmed` | The contractor confirmed `to` people (or accepted the cook job) **for message `v`** |
| `declined` | The contractor said no for message `v` |
| `transfer-out` / `transfer-in` | Part of a slot moved between contractors (`note` = transfer id, §6.2) |
| `cancel-prepared` / `cancel-sent` / `cancel-ack` | Cancellation steps (§7.2) |
| `reopened` | A cancellation was withdrawn before it was sent |

- **Nothing is overwritten.** The current confirmation of a line is worked out from the log: its latest `confirmed`/`declined` entry. Earlier ones stay, so "confirmed 16 on Tue, then 20 on Thu" remains visible.
- **No silent deletion (CD-650-04).** There is no cap that drops old entries.
- **Size limits:** an order may hold up to 200 messages and 2,000 log entries. At the limit, the app refuses further changes with "This order has a very long history: cancel it and make a new order". Nothing is trimmed.
- **Size check:** a typical event has fewer than 10 orders, each with fewer than 50 entries, which is small next to the bill photos.

## 4. Validation (db.js; normal saves **and** backup imports)

An event with an invalid `labourPlan` or `labourOrders` is refused as a whole with a plain message. Nothing is half-saved.

**Needs**
- `id` is unique in the event (≤ 40 characters); `row` is a string (≤ 40).
- `date` is a real date; `shift` is a sheet key; `time` is empty or HH:MM.
- `req` is a whole number from 1 to 10,000.
- At most one need per row + date + shift.

**Orders**
- `id` is unique in the event; `venId` is ≤ 40; `lang` is `en` or `mr`; `forDate` is a real date.
- Draft: `note` ≤ 500; `rates` and `ingr` are booleans; 1–60 lines.
- Line `id`s are unique in the order.
- Shift lines: `need` is set and `qty` is a whole number 1–10,000.
- Cook lines: `row` is set and `qty` is null or 1–10,000. **0, 2.5 and negative numbers are refused.**
- Messages:
  - `v` is unique and rising;
  - `text` is 1–4000 characters;
  - `kind`, `lang` and `status` come from their lists;
  - each line in `terms` refers to a line of the order.
- Log:
  - `n` is unique and rising, and `seq` equals the last `n`;
  - `k` comes from the table above;
  - `confirmed` / `declined` name an existing message `v` whose status is `opened`, `copied` or `sent`. **You cannot confirm what was never shown to the contractor.**
  - A confirmed number is a whole number from 0 to 10,000.

**History (checked against the stored record on every save):**
- A message that is `opened`, `copied` or `sent` keeps the same `text`, `terms` and `v`, and its status can only move forward: prepared → opened/copied → sent.
- Existing log entries are unchanged; new entries are only appended.
- `cancel.comm` only moves forward (none → prepared → sent), and `ack` is set only after `sent`.
- An import compares nothing with the device (there is no "before"). It checks the same shapes and orderings within the file.

**Not checked by the database (shown in the app instead, §11):**
- whether a `need`'s row, a cook line's row or an order's contractor still exists.

A rolled-back 6.4.0 can delete those, and the data must still load.

## 5. State: worked out, never stored twice

Every status is calculated by **pure functions** from the stored data. They are kept in `public/labour-orders.js`, with no screen code, so they can be unit-tested and give the same answer every time.

**Per order (in this order of priority):**

| Shown | Rule |
|---|---|
| **Cancelled** | `cancel` is set (the sub-state from §7.2 is shown beside it) |
| **Draft** | No message has been exposed yet |
| **Change not yet told** | The draft differs from the newest exposed message in a way that needs telling (§7.1) |
| **Opened / Copied** | The newest message is exposed but not marked sent ("press send there") |
| **Sent – awaiting reply** | Sent, and no line has a valid confirmation |
| **Partly confirmed** | At least one line has a valid confirmation and at least one active line is short of its ordered number or not yet accepted |
| **Confirmed** | Every active shift line is validly confirmed for at least its `qty`, and every active cook line is validly accepted |

**A confirmation is valid** only while every confirmation-relevant term of that line (§7.1) is the same in the current draft as in the message `v` it was given for.

**Cook lines (fixes the earlier inconsistency):**
- A cook line is a job: it is either **accepted** or not.
- The team size is extra information. It is never a head count in shortages, and never 0.
- "Confirmed" for an order requires each cook line to be accepted. Its team size may still be unknown.

## 6. Calculations

### 6.1 Readiness per slot (shift workers)

For each need **N** (row, date, shift):

| Figure | Formula |
|---|---|
| **Required** | `N.req` |
| **Ordered** | Σ `qty` over active lines (order not cancelled, line not `gone`) with `need = N` |
| **Confirmed** | Σ over those lines of `min(confirmed, qty)`, valid confirmations only |
| **Offered above order** | Σ `max(0, confirmed − qty)` over valid confirmations (CD-650-02: a contractor offering more than now ordered) |
| **Short** | `max(0, Required − Confirmed)` |
| **Not ordered yet** | `max(0, Required − Ordered)` |
| **Over-ordered** | `max(0, Ordered − Required)`: shown as "tell someone to send fewer" |
| **Over-committed** | `max(0, Confirmed + Offered above order − Required)`: shown as a warning, never fixed silently |
| **Still expected by a contractor** | For cancelled orders and reductions: the number they were last told and have not been told otherwise (§7.2). Shown, **never counted as Confirmed** |

- **No double counting:** each slot stands alone. The event summary never adds slots together, and a worker type's total is shown only when it has a single slot.
- **Unplaced requirements** from older events follow §3.1.

### 6.2 Moving a shortfall to another contractor (CD-650-02)

**"Give the rest to another contractor"** is one atomic operation:

1. Compute **Unfilled** = `Required − (Σ valid confirmations + Σ qty of lines still awaiting a reply)` for the slot. If it is 0 or less, nothing happens ("Nothing left to give").
2. In **one** checked event save (`commitChanges` with the expected event revision, as every event save does):
   - **The first contractor's line:** if A was ordered 20 and validly confirmed 16, A's draft quantity becomes 16. The log gets `qty 20 → 16` and `transfer-out` with a new transfer id.
     - A's confirmation of 16 **stays valid**: quantity is the only term that changed, and confirmations are counted up to `qty` (§7.1).
     - A's order now shows **"Reduced – tell A: send 16, not 20"** until a reduction message is exposed (internal → communicated). Once A replies to it, the owner marks it (acknowledged).
   - **The second contractor:** a new order to B, or a new line on B's existing draft, for the same need, `qty` = Unfilled. The log gets `transfer-in` with the same transfer id.
3. **Repeated taps, retries and two open screens:**
   - The save is checked against the event revision it was computed from. A second tap or another screen finds the event changed, recomputes Unfilled (now 0) and does nothing.
   - The transfer id is unique; a transfer id already in the log is never applied twice.
4. **If A later says all 20 can come:**
   - The owner records "confirmed 20" against the newest message A was shown.
   - If A was never told about the reduction, that message still says 20. The confirmation is accepted, so the slot shows Confirmed 16 (A, counted up to `qty`) + 4 (B) = 20, and **Offered above order 4 – Over-committed by 4: tell A to send 16, or tell B not to come**.
   - Nothing is dropped or changed automatically.

### 6.3 Cooks

- Per cook row (job): **Covered** (an active line is validly accepted), **Awaiting reply**, **Not ordered**, or **Declined**.
- Team size is shown if known: "3 people (told)" or "Team size not told".
- Cooks never appear in the people Short column.

**The 6.4.0 `confirmed` flag on the cook row:**
- In every save that changes a cook line's confirmation, cancellation or terms, 6.5.0 sets `row.confirmed` = **true if at least one active, not-cancelled line for that row has a valid acceptance**, otherwise false.
- This is recalculated from all contractors' orders, never copied from one.
- 6.4.0 uses this flag only for the cook's stage label and for keeping the row. It never makes an expense, a due or attendance.

### 6.4 Timing

**Reporting moment:**
- the line's `time` if set, otherwise its need's `time`, on the need's date, in the phone's local time (IST);
- with no time, the start of that date, so a warning is never late;
- for cook rows, the row's own date and time.

| Before the reporting moment | Shown |
|---|---|
| more than 48 h | Readiness table only (Pending starts once an order is prepared) |
| 48 h or less, Short > 0, or a cook job not covered | **Warning** in Pending work and Home |
| 24 h or less | **Urgent** |
| Afterwards | Attendance status, within the limits in §8 |

Tests use an injected clock, never the real one.

## 7. Changes, messages and cancellation

### 7.1 Which changes do what (CD-650-06)

The draft is compared with the `terms` of the newest exposed message, line by line, using a pure function.

| Change | Confirmation | Contractor must be told |
|---|---|---|
| People **increased** | Counts only up to the old confirmed number; the extra needs confirming | Yes (revision) |
| People **reduced** | Stays valid (counted up to the new `qty`) | Yes (reduction) |
| Reporting **date**, **shift** or **time** | Invalid | Yes |
| **Venue** (event) | Invalid for every line | Yes |
| Meal **service** identity (`svc`) or **meal** (cook) | Invalid | Yes |
| **Guest count** of the cook's service | Invalid (more or less food) | Yes |
| Cook **dishes**, **work items** or requested team size | Invalid | Yes |
| **Ingredient responsibility** (`ingr`) | Invalid for cook lines | Yes |
| **Instructions** (`note`) | Stays valid | Yes; "Instructions changed – not yet told" |
| Line **added** | New line, needs confirming | Yes |
| Line **removed** (`gone`) | Not counted | Yes, if it was ever exposed |
| Worker type renamed on the sheet (role) | Invalid | Yes |
| Contractor (`venId`) | Not editable: cancel this order and make a new one | – |
| Rates shown or not; language; greeting | Unchanged | No (shown in the next message only) |
| **Required** (`need.req`) changed | Orders untouched; readiness recalculated (may show Over-ordered or Short) | No (owner decides) |

**What is compared:** the line's **current** terms come from the draft and the live sheet and event: role, need date, shift and time; the cook row's meal, service, dishes, items and people; the service's guest count; venue; note; ingr. Changes made on a rolled-back 6.4.0 are therefore caught too.

### 7.2 Cancellation (CD-650-05)

| Step | Stored | Readiness |
|---|---|---|
| **Cancelled in the app** | `cancel = { at, comm: 'prepared' }` (or `'none'` if nothing was ever exposed to the contractor) and a `cancel-prepared` log entry | No longer counts as Ordered or Confirmed. If the contractor was ever told, the slot shows **"A still expects to send 16 – send the cancellation"** |
| **Cancellation sent** | The cancel message is exposed, then marked sent: `comm: 'sent'` | "Cancellation sent – waiting for A to acknowledge" |
| **Acknowledged** | `ack` set when the owner marks "A acknowledged" | Nothing outstanding |
| **Withdrawn** | Allowed only while `comm` is `none` or `prepared` (log `reopened`) | Counts again, with confirmations re-checked |

Cancelling a single line works the same way, through `gone` plus a revision message.

### 7.3 Message texts (exactly what is shown, then frozen)

**Revision**, listing only the changes:

```
Namaste! Revised labour order (replaces the earlier one)
Date: Sat 12 Dec · Venue: Sample Hall
Changed:
• Boys: 15 → 20 (Evening, report 3:00 pm)
• Ghati: report 4:00 pm → 3:30 pm
Unchanged: Rojiya 6 (Evening, 3:00 pm)
Please confirm the changes. Thank you!
```

**Reduction:**

```
Namaste! Change to your labour order for Sat 12 Dec:
• Boys: please send 16 (not 20), Evening, report 3:00 pm
Everything else is unchanged. Thank you!
```

**Cancellation:**

```
Namaste! The labour order for Sat 12 Dec at Sample Hall is cancelled. Sorry for the trouble. Thank you!
```

**Marathi revision (`lang: 'mr'`):**

```
नमस्कार! सुधारित कामगार ऑर्डर (आधीची ऑर्डर रद्द)
तारीख: शनि 12 डिसें · ठिकाण: Sample Hall
बदल:
• बॉईज: 15 → 20 (संध्याकाळ, हजर 3:00)
• घाटी: हजर 4:00 → 3:30
बदल नाही: रोजीया 6 (संध्याकाळ, 3:00)
कृपया बदल कळवा. धन्यवाद!
```

**Privacy, unchanged from 6.4.0:**
- no name after the greeting (`nameFreeGreeting` is extended to "नमस्कार");
- no client or event name, client phone, private notes, bill, profit, or other contractors;
- rates only when switched on.

### 7.4 Saving and opening WhatsApp (engineering requirement)

The existing safe pattern is used: `offerWhatsApp` / `openWa`.

1. **Save first:** the order is saved, with the new message `prepared`.
2. **Then a sheet offers "Send on WhatsApp".** WhatsApp opens **inside that new tap**, because a phone blocks a window opened after an `await`.
3. **Then the app records what happened:**
   - WhatsApp opened: `opened`, plus a log `exposed` entry.
   - Copy: `copied`, plus a log `exposed` entry.
   - A blocked window: an error, and the message stays `prepared`.
4. **"Sent" is only ever an explicit tap.**

## 8. Attendance: what 6.5.0 can and cannot say (CD-650-03)

The labour sheet is **not changed** in this release. Attendance is one count per row per shift (`counts.e`, `counts.n` …), with no date, and `saveLabour` drops counts of 0. So:

| Situation | Shown after the reporting moment |
|---|---|
| Row has one need for that shift and a count > 0 | "Attendance recorded: 15" (from the sheet) |
| Row has one need for that shift and no count | "Attendance not entered yet (if nobody came, nothing needs entering)". It is neutral, not a warning, because 0 cannot be told apart from not yet entered |
| Row has needs on **several dates for the same shift** | "Attendance for Fri and Sat is one count on the labour sheet", with the total shown as entered. **No per-day attendance is claimed** |

The labour sheet's attendance and the money worked out from it are exactly as in 6.4.0. Per-day attendance would be a later, separately approved change.

## 9. Other paths inspected (6.4.0 code, `46ea193`)

| Path | 6.4.0 today | v6.5.0 |
|---|---|---|
| **Event delete** | Refused while the event has expenses or payments. Otherwise the whole record goes, with its plan and orders, and **Undo restores them** (tested). | Unchanged. The prompt also says "and N labour orders". |
| **Contractor delete** | Refused only when the contractor has expenses or payments. A contractor used only on labour rows or in orders **can** be deleted. | Refused while the contractor has an order that is not cancelled, or a cancellation not yet sent. An order whose contractor is already gone (deleted on 6.4.0) shows "Contractor removed" and cannot be sent. |
| **Labour row deleted** | The row goes; other rows keep their ids. | Its needs show "Line removed from the labour sheet". Lines on it show "revise or cancel" and still count until changed, so nothing disappears silently. |
| **Row reassigned** | Only the row's `venId` changes. | Orders stay; they fill the need. The sheet shows "A has an order for 16 of these". |
| **Event or service moved** | `keepForDates` stamps vendor orders and purchases only. Labour plan and orders are unchanged (tested). | `forDate` against the new date shows "Event moved: check the days". Needs keep their own dates until the owner moves them. Each moved need is a material change for its lines (§7.1). |
| **Reconciliation** | Reads expenses and payments only. | Unchanged. Orders never block or change it. |
| **Backup checks** | Unknown event fields are accepted and covered by the backup checksum. A merge where the same event differs is **refused as a conflict**, so a 6.4.0 backup never silently removes orders (tested). | db.js checks both lists (§4). The backup format and `MANIFEST_VERSION` are unchanged. |
| **Atomic saves** | Every event change goes through `commitChanges` / `putChecked` against the stored revision. | All order actions use `patchEvent` / `commitChanges` with the revision check. A stale screen is refused with "This event changed: check again", never merged blindly. |

## 10. Rollback evidence (6.4.0, `46ea193`, synthetic data, Edge)

**What was tested:**
- An event carried both new lists:
  - a `labourPlan` with Fri 10 / Sat 20 needs and a mirror;
  - `labourOrders` with two orders (sent and cancelled), a Boys line confirmed for revision 2, a cook line with team size unknown, Marathi text, a change list and a history.
- After every step, both lists were compared **byte for byte** with the originals.
- First run 5 Dec 2026 with orders only; re-run 6 Dec 2026 with both lists.

| 6.4.0 operation | Result |
|---|---|
| Edit and save the event (venue) | kept |
| Reschedule (event date) | kept |
| Labour sheet: attendance and rates saved (expenses ₹8,400 and ₹2,400 created) | kept |
| A separate expense for the event | kept |
| Labour sheet saved again | kept |
| Readable backup (.json) | kept in the file |
| Restored (Replace) on a new device, then saved there | kept |
| The same backup merged into the same device | kept |
| An older backup without the lists merged on top | refused as a conflict; kept |
| Event with accounting: delete refused; event without: deleted, then Undo | kept / restored |
| Encrypted backup (.cdbk), 300 photos, restored on a new device with the recovery key | identical (13/13 checks; orders run) |
| Google Drive backup and restore, mocked Google | identical (18/18 checks; orders run) |
| Upgrade again | 6.5.0 gets back exactly what it wrote |
| Page errors | none |

**Committed tests (engineering requirement):**
- In Stage 1, these runs become committed, reproducible tests: `tests/labour-orders-rollback.cjs` and labour-plan cases in the encrypted and Drive tests.
- They run the **6.4.0 build** (from the `v6.4.0` tag) against data written by 6.5.0, then the 6.5.0 build against the result.
- They run in CI on every v6.5.0 commit.

## 11. Screens (no new tab; the Labour card stays the way in)

**Labour sheet** (the only place for Needed, attendance, rates and bills):
- **Needed** (was "Asked for"): one number per row on the event day by default, with a shift box.
- **+ another day or shift** adds a slot.
- A row from an older event shows "Needed 20 – choose the day and shift".

**Event → Labour card:**
- A compact line per contractor: worker types and numbers, and a status from §5. For example:

| Contractor | Order | Status |
|---|---|---|
| Contractor A | 16 Boys | 🟢 Confirmed |
| Contractor B | 4 Boys | 🟠 Awaiting reply |
| Contractor C | 8 Ghati, 10 Rojiya | 🟢 Confirmed |
| Chinese specialist | Dinner, 3 dishes | 🟢 Accepted (3 people) |

- Below it, **Labour readiness**, one line per slot:

| Labour | Required | Confirmed | Short |
|---|---:|---:|---:|
| Boys · Sat evening | 20 | 16 | 4 |
| Ghati · Sat evening | 8 | 8 | 0 |
| Rojiya · Sat evening | 10 | 10 | 0 |

> ⚠️ 4 Boys not yet confirmed. Reporting within 24 hours.

- Status always has words, not only colour: Confirmed, Awaiting reply, Short, Over-committed, "A still expects to send 16".

**Order sheet** (the 6.4.0 preview, now saved):
- Lines, numbers, time, instructions, rates and ingredients; **Language: English / मराठी**.
- **Save & send** (save, then the Send on WhatsApp tap), **Copy**, **Mark sent**, **Mark confirmed** (how many per line, or accepted for a cook), **Declined**.
- **Give the rest to another contractor** and **Cancel order**.
- **History** (collapsed): versions with exact texts, and the log as plain sentences ("Tue 10:05 – A confirmed 16 for v2").

**Pending work / Home:** warnings and urgent items (§6.4). Attendance notes follow §8 and are neutral, not warnings.

**Phone and language:** Android first, English and Marathi, 150% text, 360 px wide, no sideways scroll, and 48 px buttons as in the design system.

## 12. Worked examples

**1. A shortfall moved, then the first contractor changes their mind (CD-650-02)**
- Need: Boys Sat evening, 20. A is ordered 20 and confirms 16.
  - Readiness: Confirmed 16, Short 4.
- **Give the rest:** A's draft becomes 16 (its confirmation of 16 stays valid), and B gets an order for 4. This is one save.
  - A shows "Reduced – tell A: send 16, not 20". Required is still 20.
- B confirms 4: Confirmed 20, Short 0.
- **Before the reduction was sent, A says all 20 can come.** The owner marks confirmed 20 against v1 ("20 Boys").
  - Readiness: Confirmed 20, **Over-committed by 4 – tell A to send 16, or tell B not to come.** Nothing changes by itself.
- The owner sends A the reduction (16). A acknowledges, and the owner marks confirmed 16 for v2. The over-commitment clears.

**2. Two days with different numbers (CD-650-01)**
- Needs: Boys Fri evening 10, Sat evening 20. Both exist before any order.
  - Readiness: Fri Short 10, Sat Short 20.
- A's order: Fri 10, Sat 20 (two lines). A confirms Fri only.
  - Readiness: Fri 0 short, Sat 20 short. **The two days are never added together.**

**3. A shift change after confirmation**
- Sat Boys move from evening to night: the need's shift changes.
- A's line confirmation becomes invalid ("changed – confirm again"). Ghati on the same order is unchanged and stays confirmed.
- The revision message lists "Boys: Evening 3:00 pm → Night 7:00 pm".

**4. A specialist cook**
- Chinese cook row: dinner, Veg Manchurian and Hakka Noodles, 300 guests. The order line has team size not given.
  - The message asks "team size: please tell us how many".
- The contractor accepts with 3 people. The job shows Covered (3 people), and the row's 6.4.0 `confirmed` is set from that valid acceptance.
- **Guests rise to 400:** the acceptance becomes invalid ("guests changed – tell them"), and `confirmed` is cleared in the same save. No expense moves.

**5. Cancellation in steps (CD-650-05)**
- The event is called off. **Cancel order** → A no longer counts, and the slot shows "A still expects to send 16 – send the cancellation".
- Send it (WhatsApp, then mark sent) → "Cancellation sent – waiting for A".
- A replies OK → **Acknowledged**. Every version and log entry is kept.

**6. Revised numbers**
- Boys 15 → 20 and Rojiya 6 → 8. One revision message lists just those two changes.
- The Boys confirmation now counts up to the old 15 until A confirms 20. Rojiya's counts up to 6 until A confirms 8.

**7. An instruction change**
- Instructions change from "use the back gate" to "use the side gate". Confirmations stay valid.
- The order shows "Instructions changed – not yet told" until the next message is exposed.

**8. Ingredient responsibility**
- A cook line goes from "Ingredients: provided by us" to "Ingredients: bring your own". This is material: the acceptance becomes invalid.

## 13. Acceptance tests

Targeted tests run during the work; the full CI suite runs before the PR is ready.

1. **Pure functions** (`labour-orders.js`): readiness, shortage, over-commitment, change comparison and state derivation, with table-driven cases for every row of §5, §6.1 and §7.1.
2. **Needs before orders:** a slot with no order shows Short. Several dates and shifts are never added together.
3. **`asked` mirror:** one place to type. A 6.4.0 edit of `asked` is taken up for a row with one need and flagged for a row with several.
4. **Save first, then a fresh tap opens WhatsApp:** a failed save opens nothing; a blocked window leaves the message `prepared`.
5. **Freezing:** an opened or copied message can never be edited or replaced, by the app or by an imported file. History is append-only (validator tests).
6. **Confirmation tied to message `v`:** a message never exposed cannot be confirmed, and earlier confirmations stay in the log.
7. **Transfer:** atomic; a double tap, a retry or a second screen does nothing extra; Required stays 20 (example 1).
8. **Over-commitment** is shown, never fixed silently (example 1).
9. **Change matrix:** every row of §7.1, including guests, service, ingredients and instructions (examples 3, 4, 6, 7, 8).
10. **Cook acceptance** with unknown team size: never 0, never a head-count shortage. `row.confirmed` comes from all valid acceptances across contractors and cancellations.
11. **Cancellation steps:** internal, sent, acknowledged, withdrawn before sending; "still expects" is shown (example 5).
12. **Timing** with an injected clock: more than 48 h, 48 h, 24 h, after the reporting moment; no time given uses the start of the day.
13. **Attendance messages** exactly as in §8: count present, none entered, several dates on one shift.
14. **Validation:** every rule in §4, on normal saves and on imports.
15. **Missing row, need or contractor** (as after a rollback) shows a notice and still loads. A contractor with an open order cannot be deleted.
16. **Money untouched:** expenses, attendance, rates, dues and payments are compared before and after every order action.
17. **Rollback suite (§10), committed:** 6.4.0 build ↔ 6.5.0 data through every path, JSON, encrypted and Drive.
18. **English and Marathi messages:** no name after the greeting.
19. **Phone check** (Chrome, sample data): English and both languages, 150% text, 360 px, no sideways scroll, readable at a glance.

## 14. Delivery

**One feature branch, `feat/6.5.0-labour-orders`, one PR, one release.** v6.4.0 stays live until the whole release is approved.

| Stage | Contents | Ends with |
|---|---|---|
| **1. Storage and communication** | `labourPlan` (Needed per day and shift, `asked` mirror), `labourOrders` with drafts, frozen messages and the log, db.js validation, Save & send / Copy / Mark sent, committed rollback suite | Targeted tests + rollback suite |
| **2. Confirmations and changes** | Per-line confirmation and decline, the change matrix, revisions and reductions, transfer, cancellation steps, Marathi, cook acceptance with the `confirmed` sync | Targeted tests |
| **3. Readiness and alerts** | Readiness table, 48 h and 24 h alerts, attendance notes, contractor-delete guard, missing-reference notices | Targeted tests |
| **4. Release verification** | Version bump, What's new (English and Marathi), full CI, a phone check run by Claude on Chrome with sample data, owner approval, merge at the tested commit, live check | **Owner approval** before merge, tag or deploy |

- Each stage is a reviewable set of commits. The CTO may review after any stage.
- **Size:** about twice 6.4.0.
- **No `DB_VERSION` change, no new store, no migration, no change to money calculations or to attendance.**
