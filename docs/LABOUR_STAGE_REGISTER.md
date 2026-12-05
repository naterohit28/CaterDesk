# v6.5.0 labour: mandatory register for Stages 2 to 5

Recorded from the independent CTO review of Stage 1 (PR #135, `d03eac1`). Each item must be implemented **and** covered by a committed test before its stage is reported. Design: [`LABOUR_ORDERS_DESIGN.md`](https://github.com/naterohit28/CaterDesk/blob/ff47fea/docs/LABOUR_ORDERS_DESIGN.md) revision 5.

## Corrected in the Stage 1 follow-up

| Finding | Correction | Tests (`tests/labour-plan-unit.cjs`) |
|---|---|---|
| CD-651-01 Communication | The contractor is taken to know only what was **marked sent**. A prepared, opened or copied cancellation or reduction leaves "still expects" visible, with its step. A sent cancellation shows the acknowledgement as pending until marked. A cancellation can be marked sent only after its message is sent. | `CD-651-01 …` (3) |
| CD-651-02 History | A reply must answer an order, revision or reduction message (never a cancellation) that **contained that line**. Message terms are checked line by line (kind, need or cook line, people, dates, shifts, times, event date). When a message was made, opened, copied and sent, when the order was made and when a cancellation was acknowledged never change. A shown line cannot be removed, re-pointed or brought back. | `CD-651-02 …` (21), on save and import |
| CD-651-03 References and moved events | A line whose need or cook line was removed, or whose contractor was removed, is kept and flagged (`orderProblems`, order state "review") and never counted. A moved event (`forDate` ≠ event date) puts the order in review; confirmations stop counting; nothing moves or reconfirms by itself; after the owner checks the days it must be told and confirmed again. A cook's service moved to another day invalidates the acceptance. | `CD-651-03 …` (5) |
| CD-651-04 Reporting times | Alerts use the earliest reporting moment of whatever is not covered: each contractor line at its own time, the unordered part at the need's time. "After" only once every reporting moment has passed. Attendance reminders per contractor follow that contractor's own time. | `CD-651-04 …` (4) |

**Product decisions applied:** the "It is extra" decision; labour meals resolved as **Recorded separately**, **Included in food costs** or **Not applicable** (no meal expense is ever created, no new expense head).

## Stage 2 (orders): done
The 6.4.0 order sheet now saves. Actions are pure functions in `labour-orders.js` §7 (fixed clock and ids under test). The app stores each result with **one checked event save** (`patchEvent` → `putChecked`, with `labourHistoryProblem` in the same transaction).

| Requirement | How | Tests (`tests/labour-orders-650.cjs`) |
|---|---|---|
| Save & send, Copy and Mark sent are separate taps; only Mark sent makes a message sent (CD-651-01) | Save & send saves the order with its message `prepared`, then a fresh tap opens WhatsApp (`opened`). Copy saves and copies (`copied`). Opening or copying again records nothing new. | prepared / opened / copied / sent steps; Mark sent refused before opening or copying |
| Frozen messages, append-only log | A message prepared but never shown is replaced by the next one; shown ones are never changed. Every change is logged (`created`, `added`, `qty`, `time`, `gone`, `exposed`, `sent`, …). | rewrite of a sent message refused by the database; stale copy refused |
| Replies per line, against a sent message | `recordReply` answers the newest **sent** order, revision or reduction that contained the line. Shift lines take how many can come (0 or more); cooks are accepted or declined. | no reply before Mark sent; 16 of 20 → Partly confirmed |
| Revisions and reductions | `messageKind`: first message is the order; fewer people or lines left out are a reduction; anything else a revision. A shown line whose day or shift changes is marked gone and a new line added (never re-pointed). | more → revision; new shift → gone + added; Ghati left out → reduction |
| Cancellation steps | Cancel (in the app) → cancellation prepared → opened/copied → Mark sent → acknowledged. It can be taken back until marked sent. A never-shown draft is deleted instead. Attendance and expenses are untouched. | still expected while opened; ack pending after sent; taken back before sent only |
| Give the rest to another contractor (§6.2) | `transferRest`: rest = ordered − validly confirmed (whole line if declined), worked out from the stored order. A keeps its confirmed number (told by the next reduction). B gets a line on the **same need**, saved as a draft. The transfer id makes a second tap a no-op. | A 16 / B 4 on one need; repeated id changes nothing; over-committed by 4 when A later says 20 |
| Review problems and "Check the days" (CD-651-03) | The sheet shows the order's problems. "I have checked the days" logs `reviewed` and updates `forDate`. It moves no need and confirms nothing: a revision must be sent and confirmed again. | event moved → review → checked → revision needed |
| Cook `confirmed` tick (§6.3) | `syncCookFlags` recalculates 6.4.0's tick, in the same save, for cook lines an order names. Lines no order names keep the owner's tick. It never makes an expense. | accepted → ticked; other lines untouched |
| Marathi messages, no name after the greeting | Each order has a message language (English / मराठी). Revision, reduction and cancellation texts come in both. | Marathi reduction and cancellation texts |
| No money change | Expenses, payments and the sheet's counts are compared before and after the whole flow | before/after comparison (J) |

**CTO Stage 2 review, two cases (tests `case 1 …`, `case 2 …` and the sheet check):**
1. A reply to an order that was opened or copied but never marked sent is recorded and counts as the contractor's commitment. The message stays "not marked sent" (no `sentAt`, no `sent` log). The order shows "they replied, but the message is not marked sent", and Mark sent is still offered. That confirmed number stays expected through a later reduction or cancellation until that news is marked sent.
2. They confirmed 20, the order was cut to 16 and the reduction was sent. 16 is required and counted, but `ackPending` (kind `reduction`) and the order state "Fewer people told – waiting for them to accept" stay until they reply to that reduction. If they reply 20 again, that shows as 4 above the order (over-commitment), never hidden.

**CTO Stage 2 review update:**
- **Copy safety.** Copy first saves the order and freezes the exact message as "copied" in one checked save. Only then does it write the words to the clipboard. A failed save copies nothing and keeps what the owner typed. If the phone refuses the copy, the saved message stays frozen (never counted as sent), and Copy again copies the same words. Tests: forced save failure, refused clipboard.
- **Removed-line acknowledgement.** A line removed after the contractor confirmed it shows "removed – not accepted yet" once the message leaving it out is sent (`ackPending` kind `removal`). "They accepted" logs `removal-ack` against the removed line, answering that sent message. The line stays removed, and attendance and expenses do not change. The database refuses an acknowledgement that does not answer the sent message which removed the line.

**Changed 6.4.0 behaviour** (`tests/labour-orders-640.cjs` updated to match):
- Every line now needs a shift, because an order line is for one day and shift (a need).
- WhatsApp opens from the "Send on WhatsApp" tap after the save.
- Orders and their needs are now saved; nothing else in the event changes.

**Left for later stages:**
- One date per order in the sheet (multi-day ordering comes with the Plan view, Stage 3).
- Needs made by an order have no requirement decided (`req: null`), so readiness shows "not decided" until the Plan sets it (Stage 3).
- The 48 h / 24 h alerts are Stage 4.

## Stage 3 (plan, attendance, expenses)
- **K. Multi-date orders (CTO Stage 2 review).** One contractor's order must hold several independent dates and shifts. This includes the same worker type, and the same sheet line, on several dates (e.g. 12 Dec Ghati Evening 6 and Night 8; 13 Dec Ghati Morning 8, Boys Morning 20, PRO Morning 3).
  - The order sheet's single date (Stage 2) is replaced by a date per line.
  - Line identities stay stable. Reopening, editing, copying or resending never overwrites a line's date, loses a line or merges separate shifts.
  - Tests cover the owner's lunch and dinner workflows: previous-day evening and night preparation, event-day morning and evening labour, overnight shifts (`ends: 'next'`) and next-day loading.
- **A.** An explicit 0 survives the labour sheet's row filtering (a line with nothing counted is otherwise dropped by the 6.4.0 save) and stays distinct from "not recorded".
- **B.** Package coverage suppresses the missing-rate check only when the package has a valid price line (by-order, a charge set), of the same contractor, covering that contractor's own lines.
- **C.** Overlapping packages (one need + line in two packages) are refused or flagged, so they cannot hide a missing or duplicate cost.
- **E.** Correct contractor recomputes every affected aggregated expense through the existing sheet save; another line's cost is never moved because it shares an expense key.
- **F.** Dated attendance that conflicts with an older version's totals is not shown as verified per-day attendance (or used in readiness actuals) until reviewed.
- **I.** Once work is recorded on a need, changing its date, worker type or shift is refused (or creates a new need); recorded attendance and its cost never move with a schedule change.
- **Consolidation:** one authoritative labour expense-key function (`labExpKey`) used by the app and the module, with compatibility tests for every existing key shape (plain, per contractor, per cook line, the older `cat|head` keys).

## Stage 4 (readiness, cost check, reconciliation)
- **D.** Transport, loading, overtime, mukadam fee and other extras are reviewed **one by one** per contractor; recording one never resolves the others.
- **G.** "Final amount confirmed" needs recorded labour cost for that contractor, or an explicit No charge / Paid directly disposition; it cannot hide a contractor with work and no expense.
- **H.** Every fingerprint covers the facts its decision depends on: cancellation charges (order, messages sent, attendance), package coverage and price, attendance, and labour meals (event food expenses) where applicable.
- **Labour meals:** the "Recorded separately" decision is linked to the existing expense category it was recorded under.
- Every reconciliation and historical-costing consumer respects open labour items: `reconBlockers`, `reconciledIds` and its users (usual costs, cost checklist, benchmarks, reports).

## Throughout
- **J.** Paid expenses, credit balances, payment allocations, shared bills and historical costs are preserved; checked with before/after comparisons in every money test.
