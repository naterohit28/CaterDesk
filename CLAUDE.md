# Claude Code notes for CaterDesk

Follow [AGENTS.md](AGENTS.md) (shared rules), [docs/PRODUCT_ROADMAP.md](docs/PRODUCT_ROADMAP.md) (what to build next) and [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) (how every screen looks). This file adds only what is specific to Claude Code sessions.

## Working setup
- Work in a git worktree on its own branch; never on `main`.
- Run single tests against an isolated local server: `npm test` runs everything; for one file, serve `public/` on `127.0.0.1` and set `TEST_BASE_URL` (tests refuse any other URL). Tests use Playwright with Edge (`channel: 'msedge'`).
- Don't run the full suite locally unless asked. GitHub runs it (about 25 min). Run the tests related to your change locally.
- Stacked PRs: after the lower one merges, retarget the next to `main` and merge `main` into it (a new commit starts its CI).

## Environments (CTO, Stage 3 review)
| Environment | Purpose | Writes allowed |
|---|---|---|
| Production (the owner's installed app, Brave) | Real business data | Never touched by development or tests |
| Local preview on port 8793 | Demonstration and owner evaluation | Only loading the demo dataset when the owner asks |
| Local preview on port 8792 | Development preview | Synthetic data only |
| Automated tests | Disposable browser profiles, synthetic data, a server on a random `127.0.0.1` port | Their own profile only |

- Tests never point at 8792, 8793 or the live site (`TEST_BASE_URL` must be a `127.0.0.1` address the runner started).
- In the browser pane, every script that writes data names its tab (`tabId`) and checks the page's origin first. A tab used for the owner's demonstration is only read.

## Version bump (app releases only)
Update every pinned version:
- `public/app.js` (`APP_BUILD`), `public/db.js` (`APP_VERSION`);
- `public/error-reporter.js` (`RELEASE`), `public/sw.js` (`RELEASE` and `CACHE_NAME` cache number +1);
- `package.json`, `package-lock.json` (2 places);
- `desktop/FlavorFusionDesktop.cs` (4), `desktop/README.txt` (3);
- `tests/diagnostics-redaction.cjs`, `tests/release-update.cjs` (3, including the `'vX.Y.Z'` app-build check on line 14);
- README version lines, plus a changelog row.
- One plain-language entry (version, release date, English and Marathi, no technical terms; `intro: true` only for a notable change) at the top of `WHATS_NEW` in `public/app.js`: the owner sees it under What's new.
After a release, add the previous version's tag to `tests/update-from-4313.cjs`.

## The owner's phone
- The installed app runs in **Brave** and holds the real records: never drive or test in Brave.
- Phone checks use **Chrome** with synthetic sample data, or a local server reached through `adb reverse`.
- Change phone settings only with the owner's OK.

## Privacy
- The owner's name, contact details, client names, real invoices and backups never go into the repo, tests, CI artifacts or external services.
- Dish names from the owner's menu card may be used as examples.
