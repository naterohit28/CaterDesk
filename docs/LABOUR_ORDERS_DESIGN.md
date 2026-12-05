# CaterDesk v6.5.0 – Saved labour orders: architecture (revision 2)

- **Status:** proposal for the owner's approval. **No storage code is written until it is approved.**
- **Builds on:** 6.4.0, live since 5 Dec 2026 (merge `46ea193`). In 6.4.0 the order sheet only reads the labour sheet and saves nothing.
- **Revision 2** applies the CTO review of 5 Dec 2026:
  - the five decisions taken;
  - the business-data separation;
  - structured order lines;
  - several contractors per requirement;
  - revisions and cancellations;
  - full rollback evidence.
- **Out of scope:** Kitchen Intelligence, analytics, automatic recommendations, broad stress testing.

## 1. Decisions taken (CTO recommendation, for the owner to approve)

| # | Question | Decision |
|---|---|---|
| 1 | Where orders are stored | On the event record, as `ev.labourOrders`. No new store, `DB_VERSION` stays 4. |
| 2 | How confirmation is recorded | **Per line**: "12 of 16 Boys confirmed". The order's own confirmed / partly confirmed state is worked out from its lines. |
| 3 | When shortages show | **Pending** shows from the moment an order is prepared.<br>**Shortage warning** shows within 48 h of the line's reporting time.<br>**Urgent** shows within 24 h.<br>After the reporting time, **Attendance pending** shows instead. |
| 4 | Cancellation | A cancellation message is shown as a preview and sent by hand through WhatsApp, as orders are. History is kept. |
| 5 | Language | English or Marathi, chosen per order. English is the default. |

## 2. Business data: who owns what

Each figure has exactly one owner. **An order never creates or changes:**
- an expense;
- attendance;
- a due;
- a payment;
- a rate.

| Figure | Owner (where it is stored) | Changed by | Read by orders? |
|---|---|---|---|
| **Required** (people needed) | Labour sheet row: `asked` (6.4.0 field) | The owner on the labour sheet | Yes |
| **Ordered** | Order line: `qty` | The owner in the order sheet | – |
| **Confirmed** | Order line: `conf` | The owner, when the contractor replies ("Mark confirmed") | – |
| **Attended** | Labour sheet row: `counts` | The owner on the labour sheet | Only to show "Attendance pending" |
| **Agreed rate** | Labour sheet row: `rate` (cooks: agreed `rate`) | The labour sheet | Only when "Show agreed rates" is on, as in 6.4.0 |
| **Final bill** | Labour sheet: `final` / bill total, which make the expenses | The labour sheet | No |
| **Payments / dues** | `vPays`, and expenses with `pay: credit` | The payment screens | No |

**One more rule:** labour rows get **no new fields**.

6.4.0's labour sheet save rebuilds every row from a fixed list of fields (`saveLabour`, app.js line 1914). Any new field on a row would therefore be lost the first time the sheet was saved on 6.4.0. Everything new lives in `ev.labourOrders`.

Rows keep their `id`, so order lines refer to rows by id. That reference survives a rollback; the round-trip tests below prove it.

## 3. Schema

```js
ev.labourOrders = [ LabourOrder ]          // absent or [] = no orders (every older event)

LabourOrder = {
  id:      'LO…',                          // uid, ≤ 40 chars, never reused
  venId:   'contractor id',                // the vendor this order goes to (≤ 40)
  lang:    'en' | 'mr',                    // message language, default 'en'
  state:   'prepared' | 'opened' | 'sent' | 'cancelled',   // stored send state (see §5 for what is shown)
  rev:     1,                              // order revision; +1 on every material change after the first send
  forDate: 'YYYY-MM-DD',                   // the event (or meal service) date when made: a moved event is flagged
  note:    '',                             // instructions, ≤ 500, sent to this contractor only
  rates:   false,                          // show agreed rates in the message (off by default, as 6.4.0)
  ingr:    false,                          // "Ingredients: provided by us" (cook lines only)
  lines:   [ OrderLine ],                  // 1–60
  messages:[ Message ],                    // immutable versions, newest last, ≤ 40 kept
  cancel?: { at: ISO, reason: '' },        // only when cancelled; reason ≤ 200, optional
  at:      ISO, upd: ISO                   // created, last changed
}

OrderLine = {
  id:    'LL…',                            // stable for the life of the order
  row:   'labour row id',                  // the requirement this line helps fill (may be another contractor's row: §6.1)
  kind:  'shift' | 'cook',
  snap:  { role, meal?, dishes?, venId },  // the row as it was when this line was last sent: detects sheet changes (§7)
  date:  'YYYY-MM-DD',                     // reporting date (may be before the event)
  time:  'HH:MM' | '',                     // reporting time, 24 h
  shift: 'm'|'e'|'n'|'f'|'l'|'t',          // shift lines only: the labour sheet's own shift keys
  meal?: 'breakfast'|'lunch'|'hightea'|'dinner'|'latenight',   // cook lines: the meal / service they cook for
  qty:   1–10000 | null,                   // people ordered; null only for a cook line = team size unknown (never 0)
  conf:  null | { n: 0–10000, rev: 2, at: ISO },    // confirmed people, for line revision `rev`
  rev:   1,                                // line revision; +1 when this line changes materially
  gone?: { at: ISO, rev: n }               // line taken out of the order (kept for history, never counted)
}

Message = {
  v:       1, 2, …,                        // version number, never reused
  kind:    'order' | 'revision' | 'cancel',
  lang:    'en' | 'mr',
  text:    '…',                            // exactly what was put in WhatsApp, ≤ 4000; never edited afterwards
  rev:     n,                              // the order revision this text describes
  changes?:[ { line, k, from, to } ],      // revision messages: what changed (k = qty|date|time|shift|meal|dishes|role|gone|added)
  status:  'prepared' | 'opened' | 'sent',
  at: ISO, openedAt?: ISO, sentAt?: ISO
}
```

**Why `conf` sits on the line and records `rev`:**
- A confirmation counts only while `conf.rev === line.rev`.
- When a line changes, only that line needs confirming again. Lines that did not change keep their confirmation (see §7).

**Cook confirmation in step with 6.4.0:**
- 6.4.0 shows the cook stage from the row's own `confirmed` flag.
- When 6.5.0 marks a cook line confirmed, the same save sets that row's `confirmed`. A cook-line revision clears it.
- This keeps a rolled-back 6.4.0 showing the true state. It is the only labour-sheet field an order touches, and it is an existing, non-financial field.
- `people` on a cook row (team size) is set **only** by the owner, never from an order.

## 4. Validation (db.js, in the same transaction as the event)

An event with invalid `labourOrders` is refused as a whole, with a plain message. Nothing is half-saved.

**Order**
- `id` and `venId` are non-empty strings of at most 40 characters.
- `lang` is `en` or `mr`.
- `state` is one of the four stored states.
- `rev` is an integer of at least 1.
- `forDate` is a real date (strict ISO round-trip).
- `note` is at most 500 characters.
- `rates` and `ingr` are booleans.
- `lines` has 1–60 entries; `messages` has at most 40.
- Order `id`s are unique within the event.

**Line**
- `id` is unique within the order. `row` is a string of at most 40 characters.
- `kind` is `shift` or `cook`.
- `date` is a real date; `time` is empty or a valid HH:MM.
- `shift` is a labour-sheet shift key, required for shift lines.
- `qty` is a whole number from 1 to 10,000. `null` is allowed **only** for cook lines. 0, 2.5 and negative numbers are refused.
- `conf.n` is a whole number from 0 to 10,000, and `conf.rev` is at most `line.rev`.
  - With `qty` set, `conf.n` may not exceed `qty`.
  - With `qty` null, `conf.n` is the team size the contractor gave, and `conf.n > 0` is required.
- `rev` is at least 1.

**Message**
- `v` values are unique and rising. `text` is 1–4000 characters.
- `status` is `prepared`, `opened` or `sent`. `kind` and `lang` are from their lists.
- Dates are ISO.

**Cross-checks**
- A cancelled order needs `cancel.at`.
- Once a message is `sent`, its `text` never changes. The app only ever appends a new version.

**Not checked by the database:**
- whether `row` still exists on the sheet;
- whether `venId` still exists.

Both are shown in the app (§8). A rolled-back 6.4.0 can remove a row or contractor, and the restored data must still load.

## 5. States and transitions

Stored `state` covers sending. What the owner sees is worked out from `state`, the lines and the revision:

| Shown | Rule |
|---|---|
| **Prepared** | `state = prepared` (saved, WhatsApp not opened yet) |
| **WhatsApp opened** | `state = opened` (never counted as sent; "press send there") |
| **Sent** | `state = sent` and no active line confirmed for its current revision |
| **Partly confirmed** | `state = sent`, some active lines confirmed for their current revision, and either some lines not confirmed or confirmed fewer than ordered ("12 of 16") |
| **Confirmed** | `state = sent`, every active line confirmed for its current revision, with `conf.n ≥ qty` (a cook line with `qty` null: `conf.n > 0`) |
| **Revised – send again** | `rev > 1` and the newest message for `rev` is not yet `sent` |
| **Cancelled** | `state = cancelled` |

**Transitions:**

```
            Save                Open WhatsApp            Mark sent
  (none) ──────────▶ prepared ───────────────▶ opened ───────────▶ sent ──▶ (Mark confirmed per line: partly / confirmed)
                        ▲                         │                  │
                        │   material change       │ material change  │ material change (rev+1, new message version)
                        └─────────────────────────┴──────────────────┘
  any state except cancelled ── Cancel order (preview, send by hand) ──▶ cancelled   (final: a new order is made instead)
```

- **A material change before the first send:** it simply updates the prepared text (still v1). No revision is counted.
- **A material change after a send:** `rev + 1`, a new `revision` message (prepared), and `state = prepared`. Changed lines get `rev + 1`, so their confirmation no longer counts. Unchanged lines keep theirs.
- **Not a change:**
  - Greeting-only differences (as 6.4.0).
  - Switching the message language.
  - Turning rates on or off. This makes a new message version without resetting any confirmation.
- **Instructions edited after sending:** a new message version, with no reset of confirmations. It is shown as "Instructions changed – send again".
- **Marking:**
  - "Mark sent" and "Mark confirmed" are explicit taps. The app never guesses them.
  - Marking confirmed asks "how many" for each line. It defaults to the ordered number and can be lowered.

## 6. Calculation rules

### 6.1 Slots

A **slot** is one labour-sheet row on one reporting date and shift. For a cook line, the slot is the row on its date and meal.

Within a slot:
- **Required** = `row.asked`. If it is missing, Required is *not set* and no shortage is ever shown for that row.
- **Ordered** = the sum of `qty` over active lines (order not cancelled, line not `gone`) with that `row`, `date` and shift. The lines may be in **different contractors' orders**; that is how one requirement is shared.
- **Confirmed** = the sum of `min(conf.n, qty)` over those lines where `conf.rev = line.rev`.
- **Not ordered yet** = max(0, Required − Ordered).
- **Waiting for reply** = max(0, min(Ordered, Required) − Confirmed).
- **Short** (pending) = max(0, Required − Confirmed) = Not ordered yet + Waiting for reply.
- **Over-ordered** = max(0, Ordered − Required). It is shown as information, never as an error.

**No double counting:**
- **Slots are never added together.** The same 20 Boys on Evening and Night are two slots, each needing 20; the summary never shows 40.
- Totals appear only where each worker type has one slot, as in 6.4.0.
- A requirement shared between contractors is still **one** row and one Required.

**Cook lines:**
- With `qty = null`, Ordered and Confirmed are *unknown*. The line is never counted as short, and never as 0.
- Instead it shows "Team size not told", until the owner records the number the contractor gives.

### 6.2 When it shows (reporting time)

- **Reporting moment** = the line's `date` + `time`, in the phone's local time (IST).
- With no time, the start of that date is used. This is earlier, so warnings are never late.
- For a row with Required set but no line yet, the moment is the start of the event date (or of the meal service's own date).

| Time to the reporting moment | What shows |
|---|---|
| More than 48 h | The event's **Labour readiness** table only: Required / Ordered / Confirmed / Short |
| 48 h or less, Short > 0 | **Shortage warning** in Pending work and on Home: "Labour short for <venue, date>: 4 Boys (evening)" |
| 24 h or less, Short > 0 | The same, marked **Urgent** |
| Reporting moment passed | No shortage alert. **Attendance pending** shows until the labour sheet has a count for that row and shift (attendance always comes from the sheet) |

Cancelled orders and `gone` lines count nowhere, and none of this creates any financial record.

## 7. Revisions and messages

**Material change to a line:**
- `qty`, `date`, `time`, `shift`, `meal`;
- for cooks, `dishes`;
- the row's role (compared with `snap.role`);
- the line being added or taken out.

**Material change to the whole order** (every line gets `rev + 1`):
- the event venue;
- the contractor (`venId`). In practice this is a new order: the old one is cancelled.

**Detecting changes on the sheet:**
- On opening, each line's `snap` is compared with the current row. A difference shows "The labour sheet changed since this was sent: revise".
- The order is never edited silently.

**Messages are immutable:**
- A sent version is kept exactly as it was put in WhatsApp.
- A revision adds a short message that lists **only the changes**, plus a one-line reminder of what is unchanged.

**Example of a revision (English):**

```
Namaste! Revised labour order (replaces the earlier one)
Date: Sat 12 Dec · Venue: Sample Hall
Changed:
• Boys: 15 → 20 (Evening, report 3:00 pm)
• Ghati: report 4:00 pm → 3:30 pm
Unchanged: Rojiya 6 (Evening, 3:00 pm)
Please confirm the changes. Thank you!
```

**The same in Marathi** (`lang: 'mr'`; role names use the Marathi half of the sheet's bilingual name):

```
नमस्कार! सुधारित कामगार ऑर्डर (आधीची ऑर्डर रद्द)
तारीख: शनि 12 डिसें · ठिकाण: Sample Hall
बदल:
• बॉईज: 15 → 20 (संध्याकाळ, हजर 3:00)
• घाटी: हजर 4:00 → 3:30
बदल नाही: रोजीया 6 (संध्याकाळ, 3:00)
कृपया बदल कळवा. धन्यवाद!
```

**Cancellation (preview, sent by hand):**

```
Namaste! The labour order for Sat 12 Dec at Sample Hall is cancelled. Sorry for the trouble. Thank you!
```

**Privacy** is unchanged from 6.4.0:
- no name after the greeting (`nameFreeGreeting` is extended to "नमस्कार");
- no client or event name, client phone, private notes, bill, profit, or other contractors;
- rates only when switched on.

## 8. Other paths inspected (6.4.0 code, `46ea193`)

| Path | What 6.4.0 does | What v6.5.0 does |
|---|---|---|
| **Event delete** | Refused while the event has expenses or payments. Otherwise the whole record goes, so its orders go with it, and **Undo brings them back** (tested). | Unchanged. The delete prompt also says "and N labour orders". |
| **Contractor delete** | Refused only when the contractor has expenses or payments. A contractor used only on labour rows or in orders **can** be deleted. | Deleting a contractor with an order that is not cancelled is refused ("cancel their order first"). An order whose contractor is already gone (deleted on 6.4.0) shows "Contractor removed" and cannot be sent. |
| **Labour row deleted** (sheet) | The row goes; row ids are otherwise kept on every save. | Its lines show "Line removed from the labour sheet: revise or cancel". They still count as ordered until revised, so nothing disappears silently. |
| **Row given to another contractor** | Only the row's `venId` changes. | Existing orders stay valid; they still fill that row. The sheet shows "Sample A has an order for 16 of these" so the owner can revise or cancel. |
| **Event or service moved** | `keepForDates` stamps vendor orders and purchases only. `labourOrders` is left unchanged (tested). | `forDate` against the new date shows "Event moved: revise the reporting dates". |
| **Reconciliation** | Reads expenses and payments only. | Unchanged. Orders never block or change reconciliation. |
| **Backup checks** | Unknown event fields are accepted. The backup checksum covers them. A merge where the same event differs is **refused as a conflict** ("Current data was kept"), so a 6.4.0 backup can never silently remove orders (tested). | 6.5.0's db.js validates `labourOrders` (§4). The backup format and `MANIFEST_VERSION` are unchanged. |

## 9. Rollback evidence (run 5 Dec 2026 against 6.4.0, `46ea193`)

**Method:**
- The tests used synthetic data and Edge, against a local server.
- Events carried a v6.5.0-shaped `labourOrders` list containing:
  - two orders, one sent and one cancelled;
  - a Boys line confirmed 12 for revision 2;
  - a cook line with team size unknown (`qty: null`);
  - a Marathi note and message;
  - a change list and a history.
- After every step, the event's `labourOrders` was compared **byte for byte** with the original.
- The tests are temporary and are not committed. They become part of the v6.5.0 test suite.

**Results:**

| 6.4.0 operation | Result |
|---|---|
| Edit and save the event (venue changed) | kept |
| Reschedule (event date moved) | kept |
| Labour sheet: attendance and rates saved (two labour expenses created) | kept; expenses correct (₹8,400 and ₹2,400) |
| A separate expense recorded for the event | kept |
| Labour sheet saved again (attendance edited) | kept |
| Readable backup (.json) downloaded | kept in the file |
| That backup restored (Replace) on a new device, then the event saved there | kept |
| The same backup merged into the device that already had it | kept |
| An older backup (event without orders) merged on top | refused as a conflict; orders kept |
| Event with accounting: delete refused; event without: deleted, then Undo | kept / restored |
| Encrypted backup (.cdbk): create, then restore on a new device with the recovery key (with 300 bill photos, ~120 MB) | identical (all 13 encrypted-backup checks pass) |
| Google Drive backup (mocked Google): back up, restore on a new device, Replace onto a device with data | identical (all 18 Drive checks pass) |
| Upgrading again to 6.5.0 | 6.5.0 gets back exactly the list it wrote (compared byte for byte at the end) |
| Page errors | none |

**What a rollback can and cannot do:**
- 6.4.0 does not show saved orders. It keeps them untouched.
- Changes made on 6.4.0 while rolled back (a row deleted, a contractor reassigned or deleted, the event moved) are detected by 6.5.0 on upgrade through the line snapshots, `forDate` and the missing-reference checks (§7, §8).

## 10. Screens (no new tab, no second place to type numbers)

**Event → Labour card (the entry point, as in 6.4.0):**
- Each contractor shows their order state, for example "Sent · 12 of 16 confirmed" or "Revised – send again".
- The **Order** button opens the saved order. If the contractor has none yet, it opens a new one, as in 6.4.0.

**Order sheet** (the 6.4.0 preview, now saved):
- Lines, numbers, shift, time, date, instructions, rates and ingredients, plus a **Language: English / मराठी** switch.
- **Save & send:** saves first; WhatsApp opens only after a successful save. **Copy** also saves.
- **Mark sent**, and **Mark confirmed** (how many, per line).
- **Give the rest to another contractor** (§11, example 1).
- **Cancel order** (preview → WhatsApp by hand).
- **History:** v1, v2 … with what changed. Opening an old version shows its exact text.

**Event → Labour readiness:**
- A small table per slot: Labour | Required | Ordered | Confirmed | Short.
- It sits on the event page, under the Labour card.

**Pending work / Home:**
- Shortage warnings and urgent alerts (§6.2) and "Attendance pending".

**Labour sheet:**
- It stays the only place for Required (`asked`), attendance, rates and bills. Nothing is typed twice.

## 11. Worked examples

**1. Two contractors fill one requirement**
- **Sheet:** Boys, contractor A, Asked for 20 (row R1).
- **Order to A:** a line on R1, 20 Boys, Evening, report 3 pm. A replies that only 16 can come: Mark confirmed, 16.
  - Slot: Required 20, Ordered 20, Confirmed 16, Short 4.
- **Give the rest to another contractor:**
  - A's line is revised from 20 to 16. A's 16 stays confirmed, because confirmed 16 ≥ ordered 16; no re-confirmation is needed.
  - A new order goes to B: a line on **R1**, 4 Boys.
  - Required stays **20**, never 24. Ordered is 16 + 4 = 20. Confirmed is 16 + B's reply.
- **On the day:** B's 4 are recorded on B's own labour row, as today. Their attendance and expense come from that row.
  - If the owner also types Asked for on that row, the sheet warns: "4 Boys from B are already ordered for line 1; Asked for here adds 4 more".

**2. Partial confirmation**
- A's order: Boys 16 and Ghati 3. A confirms 12 Boys and 3 Ghati.
- The order shows **Partly confirmed**: Boys 12 of 16, Ghati 3 of 3.
- The Boys slot is Short 4. At 48 h before 3 pm it becomes a warning; at 24 h, urgent.

**3. Shift changed after confirmation**
- Boys move from Evening (report 3 pm) to Night (report 7 pm).
- The Boys line goes to revision 2 and its confirmation no longer counts. Ghati is unchanged and stays confirmed.
- Message v2 lists "Boys: Evening 3:00 pm → Night 7:00 pm" and "Unchanged: Ghati 3".

**4. Specialist cook with unknown team size**
- A Chinese cook line: dinner, dishes Veg Manchurian and Hakka Noodles, people not given.
- `qty = null`, and the message says "team size: please tell us how many".
- The readiness table shows "Team size not told", never 0 and never a shortage.
- When the contractor says 3, Mark confirmed records 3. The same save sets the row's 6.4.0 `confirmed`.

**5. Cancellation**
- The event is called off. Cancel order shows the cancellation text, and WhatsApp opens on request; the owner presses send there.
- `state` becomes cancelled, with `cancel.at`. All versions are kept.
- The order counts nowhere. No expense, due or payment is touched.

**6. Revised numbers**
- The client adds guests, so Boys go from 15 to 20 and Rojiya from 6 to 8.
- Order revision 2 has a message with only the changes:
  - "Boys: 15 → 20"
  - "Rojiya: 6 → 8"
- It is marked Revised – send again until Mark sent.

**7. Two days, no double counting**
- Haldi on Friday and the wedding on Saturday. The same 20 Boys work both evenings: one row, Asked for 20.
- A's order has two lines on that row: Fri Evening 20 and Sat Evening 20. These are two slots, each Required 20.
- If A confirms Friday only, Friday shows Short 0 and Saturday Short 20.
- The event never shows "40 Boys": slots are never added together.
- **Different numbers per day** (Fri 10, Sat 20): use two rows on the sheet (Asked for 10 and 20).

## 12. Acceptance tests (targeted tests during work; full CI suite before merge)

1. **Save first:** WhatsApp opens only after a successful save. A failed save opens nothing and keeps the form.
2. **Lifecycle:** prepared → opened → sent → partly confirmed → confirmed. Opening WhatsApp is never counted as sent.
3. **Per-line confirmation** with a lowered number. Confirmed can never exceed ordered.
4. **Revision:**
   - Each material change makes a new version that lists only the changes.
   - Unchanged lines keep their confirmation.
   - Greeting, language or rate switches reset nothing.
5. **Immutability:** sent message texts never change. Versions only grow.
6. **Two contractors, one requirement:** Required stays 20 (example 1).
7. **Slots:** two shifts and two dates are never added together (examples 3 and 7).
8. **Cook team size unknown:** never 0 and never short (example 4). Cook confirmation is kept in step with the row's `confirmed`.
9. **Shortage timing** with a fixed clock: more than 48 h, 48 h, 24 h, and after the reporting moment (attendance pending until a count exists). No time given uses the start of the day.
10. **Cancellation:** preview, manual send, history kept, nothing counted.
11. **Marathi and English messages:** no name after the greeting in either.
12. **Validation:** 0, 2.5, 10,001, `conf.n > qty`, bad dates and times, an unknown state, a duplicate id. The event is refused whole.
13. **Missing row or contractor** (as after a 6.4.0 rollback) shows the right notice and still loads.
14. **Contractor with an open order** cannot be deleted. Event delete and Undo bring orders back.
15. **Money untouched:** expenses, attendance, `asked`, rates, dues and payments are compared before and after every order action.
16. **Rollback suite (§9) as a permanent test:** a 6.5.0 record through every 6.4.0 path, plus JSON, encrypted and Drive round-trips.
17. **Older backups** restore unchanged. A merge conflict is refused, not resolved silently.
18. **Phone check** (Chrome, sample data): English, both languages, 150% text, 360 px, no sideways scroll.

## 13. Size and release

- **One release (6.5.0) with its own PR**, about 1.5 times the size of 6.4.0.
- **No `DB_VERSION` change, no new store, no migration, and no change to money calculations.**
- **To be approved by the owner:** sections 1–3 and 6. Implementation starts only after that approval.
