# CaterDesk product roadmap

**Status (5 Dec 2026):** live version **6.4.0** (labour contractor orders, PR #133, live 5 Dec 2026). **6.4.1** (even section spacing; status labels that no longer look like buttons) is prepared as a small UI maintenance release and goes live only with the owner's approval. **v6.5.0 is labour deployment management** (architecture revision 5, approved and merged in PR #134; built in five stages on draft PR #135): Stage 1 storage foundation done, Stage 2 saved contractor orders approved by the CTO (5 Dec 2026), Stage 3 plan, attendance and expenses authorised; Stages 4 (readiness and cost completeness) and 5 (release checks) follow. No v6.5.0 merge, tag or deployment until all five stages pass and the owner approves. **Deferred:** CaterDesk Smart (the eight work packages below, including Smart Quote 6.5-H) moves to a later release whose number is not fixed; Play Store preparation; the broad UI/UX stress test. Each release adds one plain-language line to the in-app "What's new" (`WHATS_NEW` in app.js). Engineering rules: [AGENTS.md](../AGENTS.md).

## Objective
Make CaterDesk a compact, reliable catering operations and money app that cuts paperwork, admin time, repeated entry and forgotten transactions for independent Indian caterers (operators aged 40–70, coming from paper, Excel and WhatsApp).

**Capture once. Reuse information. Verify before saving.**

A feature is a priority only if it:
- makes recording faster or easier;
- prevents wrong or duplicate entries; or
- finds missing records before they distort the reports.

## What already exists (improve it, don't rebuild it)
- **Events and menus:** events, venues, meal-wise guests and menus; client-approved menu versions.
- **Quotes:** quotations with options, revisions, discounts, extras, acceptance and GST.
- **Menu library:** packages; the owner's 47-section dish card is in the library.
- **Orders:** counter orders per meal and counter (prepared, opened, sent, confirmed, delivered); purchases; WhatsApp messages with no client data; reminders.
- **Vendors:** vendors with categories and specialities, one-time vendors, ledgers, bills to pay, payments and credit notes.
- **Labour:** sheets by worker type and shift, a contractor per line, rates that arrive later with the bill, a Pay button per contractor.
- **Expenses:**
  - quick add on Home;
  - **Snap a bill** creates a bill-photo draft to fill later;
  - shared bills split across events, plus common stock;
  - one bill can cover several orders.
- **Client money:** receipts, advances and payment plans (milestones).
- **Event closing:** guest-count changes with evidence and approval, settlement, reconciliation with history, the books check, cost per plate and learning from past events.
- **Safety:** works offline, encrypted backup and restore, recovery key.

## Lessons from the owner's planning spreadsheet
The owner's spreadsheet was checked read-only, outside this repository, in Nov 2026. No figures or names from it are recorded here. It shows patterns CaterDesk must handle:
1. **English and Marathi copies of an event disagree on critical numbers,** such as a meal's guest count.
   - These may be revisions rather than mistakes.
   - So: one confirmed number per meal, with every language text generated from it or flagged when it differs.
2. **Final amounts are hand-adjusted inside formulas.**
   - Extra guests are added into a meal line; extras are summed by hand.
   - A tax line is typed as a figure rather than calculated.
   - Advances are summed by hand.
   - So: quoted, extra, negotiated and final amounts stay separate and recorded, and a payment plan is never treated as money received.
3. **The production sheet** carries:
   - per-meal guest counts;
   - who supplies each item, with counter quantities below the guest count;
   - shorthand quantities (for example `5+2`, `1 1/2 ladi`, `500pcs`);
   - equipment and buffet notes.
   So: free-text quantities and units are kept exactly as written, and orders are drafts until sent or confirmed.
4. **The cost sheet compares several events side by side,** and some costs never reach the event totals:
   - one is typed straight into the total column, against no event;
   - another is entered per event but sits outside the event-total formula's range.
   - So: every cost must appear in the business total; unallocated and common costs are shown, never dropped; a shared bill is counted once.
5. **Several events often fall on the same date**, with common suppliers and contractors.

## Roadmap (version numbers are directional)

| Version | Priority | Notes |
|---|---|---|
| **5.2.0** | Faster recording: quick add, shorter expense entry, photo-first capture | Small steps, each shipped on its own. **Shipped:** one-tap "Usual items" in the expense form (5.2.0) |
| 5.2.x | Meals, menus and sourcing as caterers actually work (owner's additional requirements, 26 Nov) | In order, each step its own small PR (details below). **Shipped:** meal headings (5.2.1), Ice and Milk & Dairy (5.2.2), dish sourcing never guessed from the name (5.3.1) |
| 5.2.x | Category-wise multi-item supplier orders (grocery, vegetables, dairy…) | Item, quantity and free unit (kg, litre, packet, box, dozen, ladi); one WhatsApp message per order; prepared → sent → confirmed → delivered/cancelled; revisions, shortages, an estimated then actual bill; one invoice may cover several orders or events. Keep counter orders as they are. No recipe costing |
| **5.3.0** | Home = today's work | **Shipped (5.3.0, 5.6.0):** 5.6.0 adds Pending work (cooks and orders to confirm, labour without a rate, events to reconcile). **First step (5.3.0):** a Today card (today's and tomorrow's events with orders to confirm, no labour list, balance to collect), then the quick actions and to-do cards; the money overview moved below. Later steps: Today's and tomorrow's events, orders to confirm, deliveries, unfinished photos, expected costs not recorded, labour to complete, collections due, payments due, events to reconcile, backup reminder. Built from real records only |
| **5.4.0** | Suppliers and labour contractors easier to use | **Shipped first step (5.4.0):** Suppliers \| Contractors lists with their own totals, contractors grouped by worker type, the owner's labour types added. **5.4.1:** cooking labour (Chinese, sweets, starters, roti, cooks) by order: people, labour for the job and transport, no shifts; Rojiya, Ghati, Boys stay by shift. | Tell vendors and contractors apart; worker types with usual rates; requested vs actual attendance; extras and transport; searchable ledgers. Keep the current contractor accounting. No payroll or HR |
| **5.6.0** | Event Financial Closure Report (done in 5.6.0: per event, provisional until reconciled) and consolidated reports | Printable report built on the existing calculations: final bill, receipts, costs by category and supplier, labour by contractor, payables, shared and unallocated costs, estimated vs actual, cost per plate, contribution (not company profit), reconciliation status |
| 5.6.2 | Same layout on Events, Expenses and Vendors (search on top); event pickers and WhatsApp messages by venue and date | Shipped (5.6.1 folded in) |
| **6.0.0** | **CaterDesk Voice: voice and typed natural-language entry** | **Shipped 28 Nov 2026** ("Speak or type"). Speak or type → interpret → review → confirm → save. Stages below; rules in the next section. Still open: the microphone inside the installed app (6.0-C) |
| **6.1.0** | **One Menu & orders section with meal tabs** (owner, 29 Nov 2026) | **Shipped.** Menu by meal, Menu & orders and To buy merged on the event page; guests and price per plate in the meal menu sheet; package picker names the packages for the meal. Screen only, no data change. A first step towards 6.5-C (compact event workspace) |
| **6.2.0** | **Client extras and a function sheet for each reader** (owner, 29 Nov 2026; CTO go) | **Shipped 29 Nov 2026 (live).** Extras charged besides the meals (per piece, fixed, or included in the package) on the bill, quotes and function sheet; function sheet as Everything / Kitchen / Vendors, all meals or one, text or pictures made on the phone. Builds on the quote and money engine (whole paise); no parallel calculation |
| 6.2.1 | Labour and order maintenance (owner's findings, CTO review) | PR #127: orders and purchases remember the date they were made for (`forDate`: the meal service's own date, else the event's), so early deliveries are not flagged and moves are; compact labour sheet for big events; voice-added labour lines open for a check |
| 6.2.2 | Money fixes from the CTO review | Bill origin remembered (calculated / agreed / quote); repeated meals charged on top everywhere; quotes keep repeated meals and extras in step; `checkQuote()` limits; last extra removed leaves no amount |
| 6.3.0 | Design system (owner, 3 Dec 2026) | **Shipped (PR #129).** One type scale, spacing, control sizes and components for every screen (`docs/DESIGN_SYSTEM.md`), checked by `tests/design-system.cjs`. Screen only, no data change |
| 6.3.1 | Partly outsourced events (owner, 4 Dec 2026) | **Shipped (PR #130, live).** An outside caterer can make part of an event's food while our counters run beside it (plan below) |
| 6.3.2 | Corrections from the CTO reviews of #129 and 6.3.1 | **Shipped (PR #131, live 4 Dec 2026).** Quote lines remember which extra they came from (`xid`), so same-named extras keep their own team details; an unclear older quote asks the owner instead of guessing; events with no costs show "margin not known" on the event page, Home, Reports and the closing report (figures unchanged); menu-review selectors, paired fields, guidance and error text sizes; the Add bar never covers a focused control; wider design checks (390, 430, 1280 px, Marathi-only, Hinglish, dark theme) |
| 6.4.0 | Labour orders (owner, 4 Dec 2026; stress testing deferred for it) | **Shipped (PR #133, live 5 Dec 2026).** Order beside each contractor on the labour card opens a preview of one WhatsApp order with only that contractor's workers: people needed ("Asked for", or typed), never attendance; shift, reporting time, date, instructions and ingredients for the message only; rates off unless switched on; Copy or WhatsApp, opening WhatsApp not counted as sent. Nothing saved, no money changes. Messages to vendors and contractors start "Namaste!" without the saved name. Saved orders follow in 6.5.0 |
| 6.4.1 | UI maintenance (owner, 5 Dec 2026) | **In review (PR #136).** 24px above every section heading and 12px between cards on every tab (an empty Reports heading removed); a status you cannot tap is a squarer tag with a dot, buttons stay round. Screen only, no data change |
| **6.5.0** | **Labour deployment management** (architecture revision 5, `docs/LABOUR_ORDERS_DESIGN.md`; register `docs/LABOUR_STAGE_REGISTER.md`) | Five stages on draft PR #135: 1 storage foundation (done) · 2 saved contractor orders (approved) · 3 plan, dated attendance and expenses, multi-date orders (authorised) · 4 readiness and cost completeness · 5 release checks |
| Open maintenance package | Small fixes (listed below) | Function-sheet export completeness, recipient privacy, diet notes, the bilingual unpaid-bill layout and two phone findings; each small and separately tested, scheduled when the owner directs it |
| Later (number not fixed) | **CaterDesk Smart: an app that understands how you work** (approved direction, deferred 5 Dec 2026) | One public release built from eight work packages (below). **Smart Quote & Cost Intelligence (6.5-H)** is a proposed package, subject to the owner's approval. The first commercial pilot milestone |
| 7.0 (proposed) | CaterDesk Intelligence: one assistant | Questions answered from the caterer's own confirmed records and the existing calculations ("Aaj kya kaam baaki hai?", lowest-margin events, supplier price rises, quotation from similar past events) |
| 7.5 (proposed) | Reading bills and documents | Optional, with the owner's approval for any outside service |
| 8.0 (proposed) | Business intelligence and analytics | |
| 8.5 (proposed) | Multi-device sync, multi-user accounts and permissions | Real owner / manager / staff access control lives here, not in Simple/Pro mode |
| 9.0 (future) | Mature commercial product | |
| Parallel | Commercial: Play Store, licensing, customer onboarding, pilot with other caterers | Play Store kit in draft PR #91 |

Versions after 6.5 are directional. v5.6.x stays limited to genuine maintenance and usability corrections while v6 is developed.

### v6.0 stages
| Stage | Scope |
|---|---|
| 6.0-A | One shared vocabulary (English, Hindi, Marathi, Hinglish), intent recognition, Indian numbers (hazaar, lakh, dedh, adhai, sade, "8:30 hajar") |
| 6.0-B | Typed natural-language entry (Quick entry box → "I understood" review → the normal form) |
| 6.0-C | Microphone, after the separate `Permissions-Policy` PR; tested inside the installed app on Android |
| 6.0-D | Expenses, client receipts and supplier payments (settlement vs new expense) |
| 6.0-E | Quick events, suppliers, labour needs, cooking assignments, multi-item orders, guest-count changes for approval |
| 6.0-F | Ambiguity handling, review screen polish, release testing (the test matrix below) |

**Multilingual corpora (permanent regression assets, owner's CTO, 28 Nov 2026):** two sets, both scored in every CI run by `tests/voice-corpus.cjs`, and kept unchanged:
- `tests/corpus/voice-corpus.json`: the development set, 104 synthetic sentences each in English, Hindi, Marathi and Hinglish (416; built by `build-voice-corpus.py`), scored per language and per field;
- `tests/corpus/independent-140.json`: the reviewer's own 140 commands (35 per language), scored by their own notes.

All 556 pass with zero safety violations (independently re-run by the CTO on PR #127). They test the text understanding, not the accuracy of real microphone transcription. Gates: at least 95% fully right per language and zero safety violations (completed money where none may be made, wrong amount, wrong paid/credit, an event or vendor picked that was not meant, a phone number as money, planned workers treated as attended). Every later intelligence release (v6.5, v7…) must keep it green; add new real-world misunderstandings to it as they are found. Self-written sentences are not proof on their own: the physical Android tests (100 spoken commands, 25 per language) are still required before release.

Target sentences (become regression tests): "Sabzi ka 4500 cash diya" (paid vegetables), "Bay of Snacks ka 2490 udhaar hai" (credit with that supplier), "Client ne 50 thousand advance diya" (client receipt), "Ramesh ko 10 hazaar diye" (possible settlement: ask), "Kal Vashi mein 100 plates ka birthday hai" (quick event), "Dinner ke liye 15 boys bulana" (labour need), "Chinese ke liye noodles aur Manchurian, 2 log" (cooking assignment), "Kirana wale ko 25 kilo rice aur 10 kilo sugar" (multi-item order), "Dinner 350 se 400 plates ho gaya" (guest change for approval), "Naya vegetable supplier add karo" (vendor form).

### CaterDesk Smart: one release, eight work packages (owner, 28 Nov 2026; F–H reorganised 4 Dec 2026; deferred to a later release 5 Dec 2026)
The package names 6.5-A to 6.5-H are kept as labels only; the release number is not fixed, because v6.5.0 is now labour deployment management.
Built and tested as separate work packages, each in its own commits and reviewable PRs (never one oversized change), and released together as one release. **v6.5 work starts only after v6.0 has passed its release requirements.** No merge or deployment without the owner's authorisation.

| Package | Scope |
|---|---|
| **6.5-A** Mistake detection | Connect and strengthen the existing checks: duplicate expenses and invoices, unusual amounts, likely wrong event or supplier, misspelt names and aliases, settlement vs new expense, missing labour and expected costs, incomplete event accounts, guest-count changes against cooks and orders, inconsistent quantities, dates and paid/credit. **Never silently correct a financial record:** suggest, then confirm |
| **6.5-B** Business memory | Local only, from confirmed records and corrections: regular suppliers and name variants, sourcing habits, contractor rates, purchases, menu combinations, venue needs, past costs. Editable, explainable and resettable. No outside AI, no model training |
| **6.5-C** Compact event workspace | Planning, menus, cooks, orders, deliveries, labour, expenses, billing, payments and closure connected in one place, with fewer screens, taps and repeats. Reuses the existing records, components and financial engine |
| **6.5-D** Multi-event coordination | Same-day view across events: supplier needs, contractors and attendance, deliveries, shortages, shared bills, collections, payments, unfinished work. Each event keeps its own identity and money. No compulsory inventory or production system |
| **6.5-E** Simple and Pro mode | Simple: everyday work (quick entry and voice, expenses, orders, labour, deliveries, receipts, pending work). Pro: everything (quotes, ledgers, contribution, reconciliation, closing reports, recommendations). Same database, rules and money engine; switching changes no record. An interface preference, not a permission |
| **6.5-F** Connectivity preferences | What works offline and what needs the internet, and the owner's choices about it (named in the CTO review of 4 Dec 2026). **Scope to be written in from the owner's earlier decisions before work starts** |
| **6.5-G** Performance and commercial readiness | (was 6.5-F) The backlog below, performance work backed by benchmarks, accessibility and Android usability, onboarding, and a controlled pilot with real catering operators (not only synthetic examples) |
| **6.5-H** Smart Quote & Cost Intelligence (**proposed, subject to owner approval**) | Estimate what an event will cost us before quoting, then recommend a price for a target margin; learn from every reconciled event. Details below. Developed and tested on its own; starts only after the maintenance package is closed and the owner approves it and directs v6.5. Nothing of it is in 6.3.2 |

Must be preserved throughout: event and vendor IDs, offline use, encrypted backups, historical records, integer-paise accounting, reconciliation and the transaction safeguards.

### 6.5-H Smart Quote & Cost Intelligence (owner's original quotation vision, 10 Nov 2026; brought back 4 Dec 2026)
**Why:** CaterDesk manages an event well once the price is decided. The original aim was to help decide the price: predict costs, protect the contribution before booking, and learn from completed events. Avoiding one underquoted wedding can pay for the app for years.

**Where it starts from (verified in the 6.3.0 source, 4 Dec 2026):**
- `updateQuote()` (Edit event): the reconciled cost per plate of past events with the same menu, else the same event type; the margin at the current bill; the minimum price for a 30% margin (`priceForMargin`).
- `pastSuggestions()`: expected costs, past selling prices, usual suppliers, labour rates and venue costs from earlier events.
- `nextQuoteDraft()`: a quote from the event's meals, guests, rates, repeated meals and extras.
- Venue logistics are recorded on the event, but only as reminders.
- Limits today: past events are matched only by menu or event type; cost per guest uses the largest meal's guests (`eventGuests`), so breakfast, lunch and dinner are not costed separately; venue, service type, menu complexity, live counters, labour, equipment and transport do not enter the estimate.

**What it has to understand (each an input, kept separate):**
- **Venue and infrastructure:** banquet hall, lawn, open ground, house, office, society, hotel; kitchen, power, water, access, royalty (from the existing venue logistics).
- **Service type** (new, independent of venue): pickup, parcel delivery, delivery with setup, standard buffet, full service, premium, traditional sit-down, outsourced, hybrid.
- **Menu spread, at category level:** courses, premium items, live counters, specialist cooking, how each dish is sourced. No recipe costing or inventory.
- **Who provides what:** own ingredients plus hired specialist labour (Chinese, roti) is costed differently from vendor counters paid per plate (chaat, dosa). Live counters are never treated as one kind.
- **Each meal on its own,** including repeated meals.

**Cost estimate (an internal worksheet, filled from the event):** grocery, vegetables, dairy, starters, counters, cooking labour, service labour, transport, equipment and setup, gas and utilities, disposables and cleaning, venue royalty, extras, contingency (owner-set). Each line says where its figure comes from: past reconciled events (which ones, how many), a supplier's usual rate, a labour rate, or the owner's own estimate. **With too little history the line asks for an estimate; it never invents a rate.**

**Price:** selling price = estimated cost ÷ (1 − target margin), shown for several margins (e.g. 20–40%) with the per-plate figure; the owner picks the commercial price. GST stays with the existing quote controls. A change (guests, a counter removed, paneer instead of vegetables, another venue, parcel instead of full service, an extra breakfast) recalculates the affected lines, not the whole bill × guests.

**Learning:** every reconciled event improves the estimate: venue patterns, supplier per-plate rates, staffing for similar events, menu combinations that cost more than the package, fixed costs on small events, past selling prices, recent price rises. Every recommendation shows its sources, sample size, assumptions and what is missing.

**Quote page:** keep today's editor and add a preparation layer: **Build** (guests, menu, venue, service type, infrastructure, sourcing; prefilled from the event) → **Cost & Price** (estimate, breakdown, margin target, comparable events, missing-cost warnings, recommended price, scenarios) → **Client Quote** (today's quote, annexure, extras, discounts, GST, share or PDF, acceptance). Two paths: **Quick Quote** (package, guests, card rate, manual price) and **Smart Quote** (full estimate, reviewed before generating).

**How it is built:** business rules, local business memory (6.5-B), a deterministic costing engine on the existing whole-paise money code, and the existing language layer (`nl.js`) to read a typed or spoken enquiry ("300 people, lawn in Thane, premium veg buffet with chaat and Chinese, full service, 30% margin"). Offline; no paid AI service. The owner confirms every figure.

**Rules:** recommendations only; a quote's money changes only when the owner confirms. New event fields (such as service type) need the owner's approval before the database changes. Test with synthetic events; check the estimate against real reconciled events only on the owner's device.

Product names: v5 CaterDesk (manage your catering business) · v6.0 CaterDesk Voice (speak instead of typing) · v6.5 CaterDesk Smart · v7 CaterDesk Intelligence (your business assistant) · v8 CaterDesk Business Intelligence.

### v6.2.x maintenance backlog (CTO review of PR #127, 29 Nov 2026)
Pre-existing issues, not regressions of 6.2.1. Close these before v6.5 work starts; each fix small, reviewable and tested on its own. Keep offline use, encrypted backup compatibility, the money safeguards and all 556 language cases.

**Money** (done in 6.2.2, PR stacked on #127; owner chose: remember where the bill came from; charge repeated meals on top)
- Record where a bill came from (calculated from meals and extras, or agreed by hand), or ask the owner; never infer it from a matching amount, so adding an extra cannot change an agreed bill.
- The same calculation in Edit event, Extras and quotes.
- Repeated priced meal services (e.g. a second dinner) counted the same way everywhere (today `billParts()` leaves the second service out).
- An accepted quote's extras kept in step with the event's extras.
- `checkQuote()` itself refuses an item amount that does not match quantity × rate, and unreasonably large amounts and totals.
- Removing the last charged extra leaves no unintended revenue.
- Keep the GST, payment, reconciliation and historical-quote safeguards.

**Partly outsourced events** (built in 6.3.1, PR stacked on #129; owner, 4 Dec 2026, from a real corporate event: an outside caterer made the main food while our own counters ran beside it). Today an event is either all ours or all outsourced, so the caterer's dishes showed as "Our kitchen" and the past event still said "6 to order". Plan (mockup shown 4 Dec 2026):
- A new "who makes it" choice for a dish: **Outside caterer (part of the event)**, next to Our kitchen, at the venue, buy ready-made and the counters. No change to stored data: such a dish is grouped under the existing outsourced head, like a counter.
- The menu shows one row **Outside caterer · name · N dishes** (with its order and bill), while our counters keep their own rows and Order buttons, and Our kitchen lists only what we cook.
- One tap on Our kitchen: **"Outside caterer makes these N"** moves all its dishes at once (the usual way to set up such an event).
- The caterer's order lists only their dishes; their bill is an ordinary expense linked to that order; the event's contribution counts it like any cost (not "commission").
- The function sheet lists the caterer's dishes apart from ours (Kitchen and Vendors copies).
- After the event date, the menu no longer says "N to order": it says "Event over · N orders not recorded"; the menu-approval reminder is hidden.
- Fully outsourced events stay as they are.

**Maintenance package still open (recorded 4 Dec 2026, CTO review of 6.3.1/6.3.2; not in 6.3.2; kept from PR #132 on 5 Dec 2026)**
- **Found on the phone during 6.3.2 acceptance:** on the event page the Expenses figure sits lower than the Contribution figure beside it; in both-languages mode the "Bill is ₹… more than meals + extras" note mixes English and Marathi lines.
- **Tests and checks:** a contribution-per-plate case (₹2,25,000 bill, 300 guests, ₹90,000 costs → ₹450 a plate); larger text checked with the phone's own Android text-size setting, not only simulated in the browser.
- **Function-sheet export completeness:** text and pictures carry the same content; long fields wrap and continue across pages.
- **Recipient privacy:** each reader's copy carries only what that reader needs (the Vendors copy without the event name, client details or rates); share titles and file names per reader.
- **Diet notes:** diet instructions reach the kitchen and vendors; private notes never do.
- **Bilingual unpaid-bill layout:** the unpaid-bill list readable in both languages at phone widths and larger text, amounts never cut.

**Function sheets** (details)
- The text and the pictures say the same things.
- Long timings, titles, venues and instructions wrap and continue across pages in pictures (today only the first line of some header fields is drawn).
- Share titles and file names per reader (the Vendors sheet must not carry the event name).
- Instructions meant for the kitchen and vendors (including diet) kept apart from private notes.
- Check on a second phone that a received sheet is complete and readable.

**Usability**
- Bilingual layouts that overflow; new Marathi labels for checks and decisions.
- Exact money amounts stay readable; incomplete costs and provisional margins shown neutrally (done in 6.3.2 for events with no costs: event page, Home, Reports, closing report).

**Performance and scale (6.5-G unless needed earlier):** page-by-page unpaid bills, reports and backups benchmarked with large data and many bill photos, entry-level Android phones, larger fonts.

### Smaller items still open (go into 6.5-G unless fixed earlier)
Simpler payment entry (with v6) · wider Hinglish vocabulary (from phone feedback) · outsourced charge status: agreed, incurred, paid, unpaid (with quick events and voice) · multi-event closing report (6.5) · check supplier-order revisions and partial deliveries, and free-form quantities, against real catering lists before v6 orders · Excel export (after the voice MVP), import later · page-by-page unpaid-bill list (before commercial scale) · Google Drive sync, multi-device and staff use (commercial) · licensing and subscriptions (before launch).

### 5.2.x: meals, menus and sourcing (owner's additional requirements, 26 Nov 2026)
Principle: CaterDesk must follow how a caterer works, not make the caterer follow the software's assumptions. Keep historical records readable and editable, keep the financial engine, keep the interface compact.
1. **Meal headings (done in 5.2.1).**
   - English, Hindi and Marathi headings with short forms, guest counts, times and descriptors are recognised.
   - A heading that can't be read is flagged, and its dishes are never silently added to the meal above.
2. **Ice and Milk & Dairy as separate expense items (done in 5.2.2)** (Milk & Dairy: milk, paneer, curd, cream, cheese, butter, mawa, khoya, basundi, buttermilk; Ice: blocks, cubes, crushed, ladi).
   - Old "Ice + Milk" records stay as they are: readable, editable, reportable. Their amounts are never split by guessing.
   - The combined item leaves new-entry suggestions.
   - Drinking water, water tankers and oil/ghee stay separate.
3. **Sourcing is never decided by the dish name alone (first step done in 5.3.1:** no keyword guessing; confirmed choices of every kind remembered; Specialist Cook labour type).
   - A starter is a menu course, not automatically a live counter.
   - Each dish supports:
     - our kitchen;
     - our staff cooking at the venue;
     - bought ready-made;
     - bought semi-prepared or frozen and finished by us;
     - part bought, part ours;
     - an outsourced counter or service.
   - Remember confirmed choices and suggest them later; a suggestion stays editable.
   - With no reliable preference, don't assume "outsourced" from a keyword. Review `DISH_WORDS`, `dishCounter()`, `learnedDishes()` and the supplier suggestions.
   - Money follows what actually happened:
     - starter ingredients are raw material;
     - frozen or semi-prepared starters are purchased food;
     - a specialist starter cook is labour (Starter cook);
     - Live Counter only when genuinely outsourced.
   - Keep existing Starter-counter records and supplier links.
4. **All five meals equal:** breakfast, lunch, high tea, dinner and late night each support:
   - guests, date and time;
   - a menu, plus adding and removing dishes;
   - every sourcing method and specialist labour;
   - vendor orders, delivery status and amendment history.
   Reuse the existing meal-service model; one workflow for every meal.
5. **(Done in 5.5.0: preview marked, then straight on to kitchen and orders.) Menu selection:** make the difference between previewing a library menu and the event's saved dishes obvious, and let the user confirm and go straight to kitchen and orders in few taps. Never create supplier commitments from an unconfirmed menu.
6. **(Done in 5.5.0.) Meal-wise kitchen and function sheet:** for each meal, show:
   - time and guests;
   - our kitchen, cooking at the venue, specialist cooks;
   - ready-made purchases, frozen or semi-prepared to finish;
   - outsourced counters, supplier orders and delivery status.
   No automatic labour costs, no production or recipe database.
7. **(Search by everyday names done in 5.5.0.) Expense items:** keep 6 primary categories, with aliases, search and progressive disclosure for wider coverage. Keep expense heads, supplier specialities, labour roles, menu courses and procurement items distinct. No ingredient-level money categories.
8. **Optional, editable menu templates** (**breakfast and high tea done in 5.3.2** from the owner's rate card; late night, Punjabi and fasting added in 5.5.0 without a price; Maharashtrian and South Indian were already there), with no fixed prices or compulsory rules.
9. **(Several items in one supplier order done in 5.5.0.) Connect to the multi-item supplier orders** (one frozen-food supplier, several starter items, one order) and to v6 voice.

**An order is not an expense, and an assigned cook is not a confirmed labour cost.** Raw ingredients, purchased prepared food, specialist labour, outsourced services, orders, bills and settlements stay distinct.

**Known maintenance issue:** the Expenses tab's **To pay** list draws every unpaid bill at once. A stress audit measured about 15 s at 5,000 expenses; the slowdown grows with the number of **unpaid** bills. It is deferred because the owner's real volume is far below that. Fix it with a page-by-page list (totals still from all data) if real volume grows.

## v6 voice and typed entry: agreed rules
- **The foundation is a Quick entry text box** (typing or the keyboard's 🎤). A microphone button appears where the browser supports speech.
- **Voice is online-first;** offline speech is a fallback only. Phone tests in Nov 2026:
  - Chrome and Brave both recognise English, Hindi and Marathi online;
  - offline, only English works with the page microphone;
  - Hindi and Marathi offline work through the keyboard 🎤, in English letters.
- **Every result goes to review,** and the existing forms save it.
  - Never auto-save or auto-send.
  - **Speech never decides the payment status on its own.**
    - A clear word such as उधार or "credit" may pre-select it.
    - A possibly misheard word such as उधर, or no word at all, leaves paid/credit unanswered and asks.
    - The user always confirms before saving.
  - An advance is a client payment, never the bill.
  - "N waiters…" opens the labour sheet.
  - **"paid X to <vendor>" can mean two things,** and the app must tell them apart by context and confirmation:
    - settling an existing unpaid bill;
    - a new expense paid on the spot.
    If the vendor has unpaid bills, propose the settlement and offer "new expense" as one tap. If not, propose a new paid expense. Always confirm.
  - Two events on one date, or two vendors with the same name, are always asked about.
- **Amounts may arrive as** digits, words, "साडेआठ हजार", "dedh hazaar" or "8:30 hajar" (= ₹8,500).
- **No paid speech or AI service without the owner's approval.** Tell the user once that online speech goes to the browser's speech service.
- **The live site blocks the microphone** (`Permissions-Policy: microphone=()` in `vercel.json`). Change it to `microphone=(self)` in its own reviewed PR, then test inside the installed app.

## Building towards AI (owner, 26 Nov 2026)
Every release should lay a little of the foundation for later intelligence, without adding complexity now:
reusable business rules, personal sourcing and supplier preferences learned from confirmed choices, one set of
English / Hindi / Marathi terms, and checks that catch a wrong or incomplete entry before it is saved. A later
"CaterDesk Intelligence" stage (v7+) is proposed, not planned.

**Owner request (26 Nov 2026), done in 5.3.3:** an event must not look finished or profitable while its costs are
incomplete. Reconciling should warn when the usual costs (from `costChecklist`) or the labour cost are missing, and the
event and its contribution should say "costs incomplete", not only "provisional".

## Explicitly deferred
Recipe-level costing; compulsory inventory; automatic procurement; payroll and HR; CRM pipelines; universal spreadsheet import; automatic WhatsApp sending; cloud and multi-user before there is demand; large visual redesigns; AI features without a clear recording benefit.

## Decisions on earlier conflicts (settled by the owner, 26 Nov 2026)
1. **Offline audio recordings: deferred** until structured voice entry is working. CaterDesk keeps no audio until then.
2. **Home = today's work: approved for 5.3.0.**
3. **The Google AI Studio prototype:**
   - reuse its UX and voice-processing ideas;
   - do not reuse its accounting engine, its "reconciled profit" rule, its labour save or its database.
