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

## Stage 3 (plan, attendance, expenses): done
The labour sheet is now one workspace with four views: **Plan**, **Orders**, **Attendance** and **Costs**. Costs is the 6.4.0 sheet. The rules are pure functions in `labour-orders.js` §8. Plan actions save the plan alone, in one checked event save. Attendance, packages and Correct contractor go through the existing sheet save (`saveLabour`), so the plan, the sheet lines and every expense change are **one** transaction. No new store, no new tab, no new money calculation; `DB_VERSION` stays 4.

| Requirement | How | Tests (`tests/labour-stage3.cjs`, 78 checks; `tests/labour-cd653.cjs`, 21 checks) |
|---|---|---|
| K. One order, several dates and shifts | Each order line has its own day; "+ Another day" adds the same sheet line on the next day. Each line is one need (worker type + day + shift); re-saving keeps every line id. With several days the message has no single date: each day heads its own lines, and each line gives worker type, how many, shift and reporting time, with "ends after midnight" for a planned overnight shift. | 4 lines on 4 needs; one Ghati line on three days through the order sheet (12 Dec evening and night, 13 Dec morning, 14 Dec loading at 12:30 AM), message checked line by line; re-save logs nothing |
| Lunch and dinner workflows | Schedule templates (§10): lunch = day before evening + night, event day morning, service, packing; dinner = morning, evening, night ending after midnight, next-day loading. Slots only: never people, rates or attendance. | scenarios 1, 2; second apply adds nothing |
| Attendance by day, shift, contractor and line | Attendance view: per need, one box per line of that worker type; "Same as confirmed", "Nobody came", "+ Another contractor or rate". A dated line's shift totals are the sum of its entries, written in the same save. | the ₹68,650 through the screens, with every shift line's rate typed by the operator on the Costs screen |
| A. Explicit 0 | `n: 0` is kept as an entry; blank removes it. The line is kept by the sheet save. | after save, reload and backup restore; shown as 0 |
| Split by day | A line with totals typed on the sheet is placed by day only through Split by day, which must add up exactly. | refused unless exact |
| F. Older-version changes | A line 6.4.0 changed is not counted as attendance by day (`unverified`) until placed again; recording on it is refused until then. | readiness shows it apart; not overwritten |
| I. History kept | A need with work keeps its day, shift and worker type; it can be called off (totals unchanged, S-A) but not removed. | edit refused ×3; call off changes no total |
| B, C. Packages | Made from the by-order price line ("Make it a package"): needs that line's contractor and a charge; covers only that contractor's own shift lines; one shift on one line in one package only; one price line per package. | 9 refusals; covered workers need no rate; cost check has no gap |
| E. Correct contractor | Lines with attendance by day **or an expense** lock their contractor (CD-653-01); Correct contractor is allowed only when every touched expense is unpaid, not part-paid, not allocated and not shared. The expense this line alone fed keeps its id under the right contractor; every other expense is recomputed by the same save. Each correction is recorded in the event (CD-653-04). | moves line, dated record and expense; refused on paid, part-paid and shared |
| One expense-key function | `app.js` uses `LO.labExpKey` / `LO.labBaseKey`. | every key shape; source check |
| Quick way for small events | An event with no planned shifts opens on Costs; nothing changes for it. Needs made only by sending an order do not change where the sheet opens. | requirement 12; all 6.4.0 labour tests unchanged |
| Every cost on its event | Expenses carry the event id and event date, whatever day the work was done. | scenario 14 |
| Atomicity | A forced failure (another window changed an expense) refuses the whole save: plan, counts and expenses unchanged; typed values kept. | §15.16 |
| J. Money elsewhere | Other events, payments and dues compared before and after each operation. | throughout |

**Attribution after changes (CTO item 9):** after a package is narrowed, removed and made again, after the order is cancelled post-work, after Correct contractor and after repeated saves, every expense keeps its id, event, contractor and amount (except the corrected line's own expense, which moves to the right contractor).

**Issues found while building Stage 3 that would have broken the 6.4.0 quick sheet (fixed before the commit):**
1. *Plan-less saves crashed.* The refactored `saveLabour` called `LO.pkgPriceRow`, `labErr`, `labReload` and `labDatedText` before they existed. Cause: the save was refactored before its helpers were written. Fix: the helpers were added. Regression: every 6.4.0 labour test (`labour-contractors`, `job-labour`, `labour-money`, `shared-labour`, `labour-no-duplicates`, …) saves through the sheet.
2. *Contractor box locked on ordinary lines.* The S-B lock used `contractorLocked`, which also locks a line that only has a 6.4.0 expense, so the quick sheet could no longer change a contractor. Cause: the lock did not distinguish attendance by day from a plain expense. Fix: lock only lines with attendance by day. Regression: `labour-contractors.cjs` (4 checks had failed, all pass unchanged).
3. *Sheets with an order opened on Attendance.* Sending an order creates needs, so an event with orders but no planned shifts opened on Attendance, where Save does something else. Cause: "has a plan" counted needs made by orders. Fix: open on Attendance only after shifts were planned or attendance by day was recorded. Regression: `labour-contractors.cjs` (the bill-total and paid-directly checks); requirement 12 in `labour-stage3.cjs`.

**The four failing Stage 3 checks (first runs) were test mistakes, fixed without weakening any assertion:** an id containing `#` used as a CSS selector (now `[id="…"]`); a backup comparison that included the export time stamp (now removed from both sides); a comparison that included the expense notes, which the sheet save rewrites by design (now compares id, event, category, head, contractor, amount, payment and split); a test-only database call replaced by the same two checked writes. The other failures on the way were test setup (opening a section that was already open; one order line left without a shift; dates read from the line instead of its need). Every money and data assertion stayed as written or was made stricter (for example, the message checks).

**18 scenarios** (design §14) in this file: 1–14, 16, 17 (no money change after cancellation) and 18. Scenario 15 (late bill after reconciling) and the cost-check question in 17 belong to Stage 4.

**Deviations from design §13:**
- An event with no planned shifts or attendance opens on **Costs**, not Plan, so the quick way stays one tap. *Approved in the independent Stage 3 review.*
- *(Withdrawn after the review, CD-653-01.)* The earlier rule "a line with only a 6.4.0 expense keeps a plain contractor change" is gone: such a line changes contractor only through Correct contractor.
- *(Withdrawn after the review, CD-653-04.)* Correct contractor no longer saves the sheet as it stands on screen: it refuses while the sheet has unsaved edits.

### Corrections after the independent Stage 3 review (CD-653)
| Item | Fix | Tests |
|---|---|---|
| CD-653-01 Contractor identity | A line with attendance by day **or an expense** shows its contractor locked, with Correct contractor. The sheet save itself refuses a contractor change on such a line unless it is that line's correction (the stored contractor of a sheet saved before 5.1.0 is the sheet's one contractor, so opening and saving it is not a change). A fresh line (nothing recorded) stays freely editable. Correct contractor is refused on paid, part-paid, allocated and shared expenses, and on a bill-total sheet when it would leave two contractors (the reason is shown). Old keys (`cat|head`), transport lines and bill-total sheets are covered. | `labour-cd653`: unpaid moves (same expense id, event total unchanged); paid, part-paid and shared refused with nothing changed; transport; a sheet saved before 5.1.0; bill total (refused for one of two lines; kept with its adjustment for the one contractor). `labour-contractors` now expects Correct contractor (not a plain box) on a line with an expense. |
| CD-653-02 Line integrity | A line with attendance by day cannot be deleted, change worker type or become a by-order/extra line; a package's price line cannot be deleted or change contractor; a packaged line cannot be deleted or change contractor; a dated line's contractor changes only through a recorded correction. On screen: no delete (a "kept" note instead), worker type and by-order switch disabled, no "copy from another event" once there is attendance or a package. At save level: `lineIntegrityProblem` runs inside the database transaction (`labourHistoryProblem`), and refuses only **new** problems, so a problem left by an older version never blocks an unrelated save. | `labour-cd653`: the screen; 7 changes written straight to the database are each refused and the stored event is unchanged |
| CD-653-03 Same as confirmed | `confirmedFor` splits a contractor's confirmed people for a shift into those confirmed on order lines made from this sheet line (offered to that line) and those with no line named (shared: offered less what their other lines already have). It is recomputed as boxes change. More people entered than confirmed is shown as extra workers and saved as entered. | `labour-cd653`: three Boys rate lines of one contractor (10 for one line, 6 unassigned): 10 / 6 / 6, then 0 once the 6 are taken, then 2 after a partial 4; explicit 0; partial; "4 more than they confirmed (16) – extra workers" |
| CD-653-04 Correction history | Correct contractor refuses while the sheet has unsaved edits ("save the sheet first, or close it without saving"). Each correction adds `labourPlan.fixes` {line, from, to, time, expenses touched}, saved in the same transaction; the history can only be added to. | `labour-cd653`: dirty sheet refused (nothing saved); fixes recorded (from = the sheet's contractor for a pre-5.1.0 sheet); a failure inside the transaction records nothing |
| CD-653-05 Exact messages | Order, revision and reduction text is built from the terms stored with the message (`currentTerms`): day, shift, the line's time or else the planned time, the overnight mark and quantity. Removed lines and cancellations name the day and shift, and now the overnight mark. | `labour-cd653`: first order equals its stored terms (planned time used when the line has none); reduction in English and Marathi, each day heading its lines; cancellation in Marathi and in English over two days. `labour-orders-650` updated for the shift in cancellation lines. |

**Found by the new tests and fixed:** a "Same as confirmed" button that reached 0 was mistaken for "Nobody came" and never updated again; a pre-5.1.0 sheet's correction recorded the original contractor as blank; cancellation lines dropped "ends after midnight"; a refused database save could raise a second, unhandled "transaction has finished" error (and replace the real reason) while linked-record checks were still pending: the first reason is now kept and a second abort is ignored (`db.js`, no change to what is saved).

**Left for Stage 4:** alerts, readiness on Home, the cost check and reconciliation items (D, G, H).

### Stage 3 register items (as recorded)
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
