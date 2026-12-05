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

## Stage 2 (orders)
- Save & send, Copy, Mark sent are separate taps; only "Mark sent" makes a message sent (CD-651-01).
- The order sheet shows each order's review problems (CD-651-03) and offers "Check the days" (log `reviewed`, updates `forDate`), never moving needs or orders by itself.
- Transfers, cancellations and revisions go through one checked event save each.

## Stage 3 (plan, attendance, expenses)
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
