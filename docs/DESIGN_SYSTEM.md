# CaterDesk design system

The one reference for how CaterDesk looks. Every screen, sheet and component follows it. New UI uses these tokens and components; a local style is allowed only for a reason written next to it (see *Permitted exceptions*). Introduced in 6.3.0; checked by `tests/design-system.cjs` and `tests/ui-audit.cjs`.

**Principle:** one type scale, one spacing scale, one set of components, many screens. An expense row, a vendor row and an event row carry different facts but share padding, title, caption, icon and amount placement.

All tokens live at the top of `public/styles.css` (`:root`, then `html.light` / `html.dark` for colour).

## 1. Typography

One font stack: `--font` (Inter, then the system UI fonts, then Noto Sans Devanagari). Sizes are in `rem` on a 16px root; line height 1.45 for body text, about 1.1–1.25 for large figures.

| Role | Token | Size | Weight | Used by |
|---|---|---:|---:|---|
| Navigation label | `--fs-nav` | 12 | 600 | `.nav-it` (the only text below 13px) |
| Caption | `--fs-caption` | 13 | 400 | `.meta`, `.label`, `.chip`, metric labels, meal tabs |
| Label | `--fs-label` | 14 | 600 | `.field > label`, `.btn-sm`, `.seg button`, `.f-chip` |
| Card / list title | `--fs-label` | 14 | 600 | `.title-sm` |
| Operational guidance | `--fs-label` | 14 | 400 | body text, `.ask-msg`, notes, `.guide` (an instruction that must be read, e.g. the labour pay note and the menu tip: never at the caption size) |
| Validation error | `--fs-label` | 14 | 600 | `.field-error` |
| Inline money | `--fs-label` | 14 | 600 | `.amt-sm` |
| Section heading | `--fs-body` | 16 | 600 | `.sec-title` |
| Input and dropdown value | `--fs-body` | 16 | 500 | `.field input/select/textarea` (also stops iOS zoom) |
| Primary button | `--fs-body` | 16 | 600 | `.btn`, the Add bar |
| Secondary money | `--fs-body` | 16 | 650 | `.amt-md` |
| Page and sheet title | `--fs-sheet` | 18 | 700 | `.hdr-title`, `.s-title` |
| Event identity | `--fs-identity` | 20 | 700 | `.detail-name` |
| Money summary | `--fs-identity` | 20 | 700 | `.amt-lg` |
| Amount entry | `--fs-entry` | 24 | 700 | `.amt-input` |
| Major money total | `--fs-total` | 28 | 700 | `.amt-xl` |

The older names (`--fs-xs` … `--fs-2xl`) still exist and map onto this scale, so existing rules stay consistent: `--fs-xs` is the caption size, `--fs-sm` and `--fs-md` are the label size, `--fs-lg` is the body size, `--fs-xl` the identity size and `--fs-2xl` the total. Never type a pixel font size in a rule or an inline style.

## 2. Languages (English, मराठी, both)

- `tr(en, mr)` renders `<span class="t-en">` and `<span class="t-mr">`. In *both* mode the Marathi line sits under the English at **the same size** (`1em`), only quieter (`--text-3`). Never shrink it: a nested `.92em` used to compound down to 10px.
- A bilingual label may take two lines; the container grows. Never shrink text to make it fit.
- Compact controls whose label must stay on one line (segmented choices, the Add bar) show one language in *both* mode, as today.
- User-typed text (names, menus, notes) carries `data-nl` so interface translation never touches it.
- Inside a button, chip or coloured status, the second language takes that control's own text colour (grey would fail contrast on a filled button).

## 3. Spacing

Scale: `--s1` 4 · `--s2` 8 · `--s3` 12 · `--s4` 16 · `--s5` 20 · `--s6` 24 · `--s8` 32 px.

| Where | Value |
|---|---|
| Page side margin | `--s4` (16) |
| Card padding | `--s4` (16) (`.card.pad`) |
| Bottom-sheet padding | `--s5` (20) |
| Gap between buttons in a group | `--s2` (8) |
| Icon to text | `--s2` (8) |
| Grid gap | `--s3` (12) for cards and tiles, `--s2` (8) for paired fields |
| Section heading to content | `--s3` (12) |
| Label to input | 6px |
| Between form fields | `--s4` (16) (`.field`) |
| Between page sections | `--s6` (24) (`.sec`) |

## 4. Shape, colour and depth

- Radius: `--r-sm` 8 (small controls, thumbnails), `--r-md` 12 (inputs, buttons, tiles), `--r-lg` 16 (cards), `--r-xl` 22 (sheet top), `--r-full` (compact actions, choice chips). A status you cannot tap (`.chip` that is not a button) is a squarer tag (6px) with a dot in its own colour, so it never looks like a button.
- Borders are 1px `--line` (`--line-strong` for secondary buttons and chips). No thick accent borders on rounded cards.
- Shadows: `--shadow-1` on cards, `--shadow-2` on sheets only.
- Colour carries meaning only: `--pos` money in or settled, `--due` still to collect or pay, `--neg` loss, overdue or destructive, `--brand` the primary action and the selected tab. Costs and totals stay neutral (`--text`). Every colour has a light and a dark value; status is never shown by colour alone (a word or icon goes with it).

## 5. Controls

| Control | Height | Notes |
|---|---:|---|
| Input, dropdown, text area | `--h-control` 48 | text area from 88 |
| Button (`.btn`) | `--h-control` 48 | grows when the label wraps |
| Compact action (`.btn-sm`), chip (`.f-chip`) | `--h-compact` 40 | 48px tall hit area through `::before` |
| Segmented choice (`.seg button`) | `--h-seg` 44 | |
| Icon button (`.icon-btn`) | `--tap` 44 | |
| Delete (`.del-btn`) | 32 visible | 44px hit area; kept small and at the row's end so it is not tapped by accident |
| List row (`.row`) | from 60 | extras list from 56 |

Button hierarchy: `.btn-primary` for the one main action of a screen or sheet; `.btn-secondary` for the alternatives; `.btn-ghost` for low-emphasis actions; `.btn-danger` / `.btn-ghost.danger` for removing; `.btn-sm` for actions inside a card or section header; `.btn-wa` only for opening WhatsApp. Save, Add, Edit, Share and Remove look and behave the same everywhere. Pressed: a small scale (`--press`); disabled: 45% opacity; focus: a 2px `--brand-text` outline.

## 6. Components

- **Card** (`.card`, `.card.pad`): one surface, one border, one radius and one shadow everywhere.
- **List row** (`.row`): an optional icon or avatar, `.row-body` with a `.title-sm` and one or two `.meta` lines, then the amount (`.amt-sm`, right-aligned) or a status chip, then a chevron or action. A name in a row shows on up to two lines before it is cut.
- **Section** (`.sec`): `.sec-title` on the left, at most one or two `.btn-sm` on the right.
- **Metrics** (`.metrics`): equal columns at least 7.5rem wide (two per row on a phone, three on a wider screen). Money in them is never cut.
- **Summary tiles** (`.metric-tiles`): equal tiles side by side; a tile whose amount needs more room (a crore figure, larger text) takes its own row.
- **Meal price table** (`.meal-table`): one set of columns for all rows (subgrid); the amount column is as wide as its widest figure, and "guests × rate" wraps if it must.
- **Section header** (`.sec`): with larger text, its buttons move under the title instead of off the screen.
- **Meal cards** (Menu & orders): every meal sits 12px under the meal tabs and has the same parts in the same order: title and Edit, facts, one status chip, then a list of rows. A package not confirmed yet is one of those rows ("Package dishes", its dishes, Use these dishes), not a different layout.
- **Bilingual words inside a line** (`.t-in`, summaries, "Our kitchen · 3 dishes"): the Marathi follows on the same line; a stand-alone label keeps Marathi under the English.
- **Bottom sheet** (`.modal-ov` > `.sheet`): handle, `.s-head` with `.s-title` and a close button, content, and a sticky `.s-foot` that keeps Save in reach while the keyboard is up.
- **Add bar** (`.fab-bar`): the page's Add action, full width in its own strip above the navigation. It never floats over meal tabs, rows or buttons, and the page keeps room below its last item.
- **Paired fields** (`.f2` in forms, `.pair` in compact sheets such as labour): two fields side by side share one label row and one box row (subgrid), so the boxes line up within 1px even when one label takes two lines; each box can shrink (a date never spills into its neighbour). Checked by `tests/review-632.cjs` and the design test.
- **Menu-review selectors** (`.md-sels`): each selector in its own field at the standard size (16px, 48px), with its full value under it when cut; two side by side only when both are at least 9.5rem wide, otherwise stacked.
- **Chips** (`.chip` for status, `.f-chip` for choices): a long or bilingual chip wraps inside the screen. Round = you can tap it; a 6px tag with a dot = information only. A status chip that opens something (order or purchase status) is a `<button>` and keeps the pill.
- **Notes** (`.note`): an icon, the text (`.note-text`), and an optional action that moves under the text when space is short.
- **Expandable lines** (compact labour sheet, menu lists): one summary row each; tapping opens one at a time; missing details in `--due`.

## 7. Money

- Always `fmtCurrency` (Indian grouping, ₹). Tabular figures are on for the whole app.
- A contractual amount, bill or total is never cut with "…"; its container wraps or stacks instead.
- Bill, received, pending, expenses, vendor payments, provisional contribution and reconciled profit keep their own labels and colours. Incomplete costs are shown as such, never as settled profit.
- A billed event with no cost recorded yet (upcoming or past) shows its contribution muted ("before any costs") and its margin as "—" / "not known until costs are in", on the event page, Home, Reports and the closing report; a period with some such events says "so far".
- An extra that came from a quote keeps its own record (`xid`); the app asks the owner when an older quote cannot be matched without guessing.
- Visual changes never change a calculation.

## 8. Responsive behaviour and accessibility

- Supported widths: 320, 360, 390, 412, 430 px phones and desktop up to 1280 px (content max 640 px). No sideways scrolling in normal use: a wider page makes a phone zoom out, and the design test fails on it.
- Larger text: every size is in `rem`, so the phone's text scaling grows the whole interface. At 125% and 150% nothing may become wider than the screen or cut an amount (checked by the design test, and on the owner's phone on 3 Dec 2026).
- Wrap and stack before shrinking. Paired fields (`.f2`) stack when they cannot both fit.
- A focused or scrolled-to control stops above the Add bar and below the header (`scroll-padding` on the page), on phones and desktop.
- Text contrast meets WCAG AA (4.5:1 body, 3:1 large text and controls) in both themes.
- Motion is short and purposeful, and respects `prefers-reduced-motion`.
- Nothing says *saved*, *paid*, *backed up* or *sent* before it actually happened.

## 9. Permitted exceptions

| Where | Why |
|---|---|
| Navigation labels at 12px, ending in "…" only if a label cannot fit its tab | Five tabs with two languages must fit 320px; at very large text the icons still say which tab |
| Header title one line with "…" | The full name is on the page card right below it |
| Meal tabs at the caption size | Four meals must fit side by side on 320px |
| Dish names in the menu as inline text links | They read as a sentence of dishes; the whole line is the tap area |
| `.del-btn` 32px visible | Deliberately quiet to avoid accidental removal; 44px hit area |
| Print and PDF styles in `pt` | Paper sizes, not screens |
| PIN pad keys 72px with 24px digits | A keypad, not a form |
| The sheet footer (`.s-foot`) floats over the form while it scrolls | Save stays in reach with the keyboard up; the form scrolls clear of it |
| Transport / fare tick boxes in the labour sheet keep their inline two-column grid | Tick boxes with short labels, not paired input boxes |

## 10. Checks

- `tests/design-system.cjs`: type roles (including `.guide` and `.field-error`), the bilingual size rule, WCAG text contrast, control heights, no overflow or zoom-out, money not cut (also in list rows), paired boxes aligned, no overlapping tap targets, and the Add bar, on every main screen and sheet at 320, 360, 390, 412, 430 and 1280 px, in English, Marathi, both and Hinglish (one language set per width, not every combination), and in the dark theme on Home, the event, its labour sheet and Expenses.
- `tests/review-632.cjs`: menu-review selector geometry, paired fields within 1px, focus never under the Add bar (360 and 1280 px), the no-cost margin on every screen that shows it, and quote/extra integrity.
- `tests/ui-audit.cjs`: symmetry (equal widths and heights in grids, segmented choices and button rows) in both themes.
- A new screen or sheet is added to `tests/design-system.cjs`.
