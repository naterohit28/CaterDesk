/**
 * app.js — CaterDesk v2
 * UI logic: rendering, sheets, navigation, events
 * Imports from db.js, utils.js, icons.js and i18n.js
 */

import {
  getAll, putOne, putChecked, commitChanges, deleteOne, getMeta, setMeta,
  savePhoto, saveEventPhotos, getPhotosForEvent, deletePhoto, saveBill, getBillsForExpense,
  exportAllData, importAllData, inspectBackup, checkAndMigrate, migrateLegacyMenus, withoutPurchaseLink, REPAIR_REASONS
} from './db.js';

import {
  EXPENSE_HEADS, RETIRED_HEADS, headNow, catNow, EVENT_TYPES, VENUE_TYPES, LOGISTICS, venueTypeLabel, logisticsPrompts, venueSuggestion, PAY_MODES, PERIODS, PERIOD_SHORT, MENUS, allMenus, setSavedMenus, menusForMeal, cleanSlabs, isEditedStarter, menuById, menuRate, menuCostPerPlate, costChecklist, costGaps,
  uid, today, localDay, localTime, localStamp, daysSince, fmtDate, fmtCurrency, esc,
  validate, EVENT_RULES, EXPENSE_RULES, PAYMENT_RULES, VENDOR_RULES, VPAY_RULES,
  calcEventReceived, receivedUpTo, clientBill, nextRevision, gstForBill, eventPlates, labourBillMoney, calcEventPL, toPaise, EXTRA_CHARGES, extraAmountP, extrasTotalP, billParts, repeatServices, repeatTotalP, BILL_FROM, checkExtra, usualExtras, billSet, billingSplit, calcVendorBalance, normGstin, gstinValid, isOnCredit, isPerson, unpaidCredit, unpaidBills, billKeyOf, daysUntil, addDays,
  sliceByPeriod, eventsMissingCosts, costByCategory, costVsUsual, priceCreep, sumRupees,
  RECON_CHECKS, ACTIVE_ORDER, COUNT_MEALS, COUNT_METHODS, countPolicyAgreed, countKey, contractedFor, guestCountStatus, addOrderMessage, nameFreeGreeting, markOrderMessage, labourCovers, billOrderIds, deliveredWithoutBill, labourDuplicates, splitParts, checkSplit, equalSplit, pastSuggestions, eventGuests, gstPaise, clientDue, clientDueP, quoteOption, quoteOptions, QUOTE_STATUS, quoteTotal, checkQuote, nextQuoteDraft, acceptedQuote, quoteSuperseded, settlementStatus, SETTLE_KINDS, booksCheck, STOCK, duplicateBill, repeatBill, repeatBills, billCandidates, findHeads, closureReport, pendingWork, paymentSchedule, keepPaidMilestones, PAY_WHEN, counterGuests, counterSuggestion, lastCounterPlan, priceForMargin, priceForMarkup, marginPct, mealPlanTotal, MEAL_ORDER, menuChangeImpact, eventStage, reconStatus, reconciledIds, reconBlockers, reconcileFields, reopenFields, parseMenu, menuText, dishCounter, dishSource, learnedDishes, kitchenDishes, dishesTaken, devName, JOB_STAGES, jobStage, jobGuests, jobScope, usualLabourRate, syncServices, isUnassigned, eventServices, applyServices, dishProblem, DISH_CATS, FOOD_TYPES, DIET_TAGS, menuSinceApproved, menuDiff, approvedMenus, approvedVersion, menuSnapshot,
  generateInsights, isOverdue, hashPin, verifyPin, isLegacyPinHash
} from './utils.js';

import { icon, hydrateIcons, CAT_ICON } from './icons.js';
import { initLang, getLang, setLang, L } from './i18n.js';
import { understand } from './nl.js';
import { newRecoveryKey, parseRecoveryKey, differingGroups, keyIdOf, importBackupKey, encryptBackup, decryptBackup, readHeader, checkEnds } from './backup-crypto.js';
import * as drive from './drive-backup.js';
import * as LO from './labour-orders.js';
import { DRIVE_CLIENT_ID, DRIVE_ORIGINS } from './drive-config.js';

// Shown in Settings; bump with each release so the phone can confirm which code it runs
const APP_BUILD = '6.10.0';

/* ── STATE ───────────────────────────────────────── */
// drafts: bills snapped but not filled in yet. Stored in the expenses store with
// draft: true, but kept out of D.expenses so they never touch totals or costing.
let D = { events: [], expenses: [], drafts: [], vendors: [], cPays: [], vPays: [] };
let CT = 'home';
let curRef = null;          // id shown on a detail page (event / vendor)
let launched = false;
let pendingPhotoEvId = null;
let lightboxState    = { evId: null, photoIds: [], idx: 0 };
let pinBuffer        = '';
let pinFails = 0, pinLockedUntil = 0;
let pinBusy = false, hasPin = false, hiddenAt = 0;
let expensePage = 1; const PAGE_SIZE = 100;
const activeSaves = new Set();
const changesChannel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('ff-data') : null;
let reloadPending = false;
let overlayTrigger = null;
document.addEventListener('click', e => { overlayTrigger = e.target.closest('button, [role="button"], a[href]'); }, true);
let lastExport = null;      // ISO time of the last backup export
let pickVendorForExpense = null;  // set while "+ New vendor" is opened from the expense sheet
let pickVendorForEvent = false;   // ... or from an outsourced event's "Done by"
let pickVendorForOrder = '';      // ... or from a vendor order ('ord') or purchase ('buy'): "+ New vendor" / "One-time vendor"
let newVendorOneTime = false;     // the vendor being added is a one-time vendor (kept for its bills and payments, not suggested again)
let billTarget = 'sheet';         // where the next bill photo goes: the open expense sheet, or a new draft ('snap')
let lbOnDelete = null;            // what the lightbox Delete button does for the photo on show

// The expense being edited in the sheet. Bills are saved to storage as soon as they're
// taken (under this id); `added` are discarded if the sheet is closed without saving,
// `removed` are only deleted from storage once the expense is saved.
let expWork = { id: '', bills: [], added: [], removed: [], saved: false };

// List filters (kept while the app is open)
const F = { evQ: '', ev: 'all', expQ: '', exp: 'all', expEv: '', venQ: '', ven: 'all', venSort: 'pay', venKind: 'sup' };
let period = 'all';

/* ── SMALL HELPERS ───────────────────────────────── */
function q(id)  { return document.getElementById(id); }
function qv(id) { return q(id).value.trim(); }
function qf(id) { return Number(q(id).value) || (q(id).value.trim() ? NaN : 0); }

// A phrase in both languages, shown per the language setting (see i18n.js)
function tr(en, mr) { return `<span class="t-en">${en}</span><span class="t-mr">${mr}</span>`; }
// Same, from a stored "English – मराठी" pair
function trPair(pair) { const [en, mr] = pair.split(' – '); return mr ? tr(en, mr) : pair; }

function catIcon(cat, size = 18) { return icon(CAT_ICON[cat] || 'receipt', size); }

function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
}

function emptyState({ ic, text, action, tone = '', compact = false }) {
  return `<div class="empty${compact ? ' compact' : ''}">
    <div class="empty-ic ${tone}">${icon(ic, 26)}</div>
    <div class="empty-tx">${text}</div>
    ${action || ''}
  </div>`;
}

function rowsOrEmpty(rows, text) {
  return rows || `<div class="list-empty">${text}</div>`;
}

/* Edit forms keep the exact record they were opened with. Saving applies only the fields the
   form controls on top of that record, so anything else on it (menu, orders, labour sheet,
   photos, fields added by newer versions) is kept; `drop` removes fields the form turned off.
   The same snapshot is the save's expected version, so a record changed elsewhere since the
   form opened is refused instead of overwritten. It is an independent copy: the in-memory
   record can be updated in place later (a save stamps its new revision on it), and a shared
   reference would follow those changes and let a stale form through. */
const formBase = { ev: null, exp: null, cpay: null, ven: null, vpay: null };
const snapshot = rec => rec ? structuredClone(rec) : null;
function editedRecord(base, fields, drop = []) {
  const record = { ...(base || {}), ...fields };
  for (const k of drop) delete record[k];
  delete record._rev;   // the database assigns the next revision
  return record;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); showToast('Copied – कॉपी केले'); } catch { showToast('Could not copy – कॉपी झाले नाही', 'error'); }
}

function readPref(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writePref(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

function matches(query, ...fields) {
  if (!query) return true;
  const hay = fields.join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).every(w => hay.includes(w));
}

// Indian mobile → digits for tel:/wa.me (10-digit numbers get the 91 country code)
function phoneDigits(p) {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 10 ? '91' + d : d;
}


async function runSave(key, task) {
  if (activeSaves.has(key)) return;
  activeSaves.add(key);
  const buttons = [...document.querySelectorAll('[id^="btn-save-"]')];
  buttons.forEach(b => b.disabled = true);
  try {
    // The database transaction owns cancellation. Releasing this lock before
    // the task settles would allow a second write and a late completion.
    await task();
    changesChannel?.postMessage('changed');
  } catch (e) {
    console.error(e);
    const msg = e.message?.includes('changed in another')
      ? e.message
      : (e.message && e.message !== 'full'
          ? 'Could not save: ' + e.message + ' – जतन झाले नाही'
          : 'Could not save. Your entry is still here. Check free storage and try again. – जतन झाले नाही');
    showToast(msg, 'error');
  } finally {
    activeSaves.delete(key);
    if (!activeSaves.size) buttons.forEach(b => b.disabled = false);
  }
}
window.addEventListener('ffdb-update-needed', () => showToast('A storage update is available. Finish your entry, then close and reopen the app.', 'error'));
window.addEventListener('pageshow', syncOverlayAccessibility);
window.addEventListener('focus', syncOverlayAccessibility);
window.addEventListener('ff-migration-error', e => showToast('Legacy data could not be migrated. Originals were kept. ' + e.detail, 'error'));
window.addEventListener('ff-link-repair', e => showToast(`${e.detail} bill${e.detail > 1 ? 's were' : ' was'} linked to a purchase on another event. The link was removed; the bill, amount and photos are unchanged. Open the bill to see the note.`, 'error'));
window.addEventListener('unhandledrejection', e => {
  e.preventDefault(); console.error(e.reason); showLoading(false);
  showToast(e.reason?.message || 'Operation failed. Your data has not been confirmed saved.', 'error');
});
changesChannel?.addEventListener('message', async () => {
  if (!launched || overlays.length || activeSaves.size || q('pin-screen').classList.contains('active')) {
    reloadPending = true; return;
  }
  await loadAll(); refreshCurrent();
});

/* ── BOOT ────────────────────────────────────────── */
/* The field being typed in stays in view above the phone keyboard (owner's phone review, 4.31.21): when a field in a
   sheet gets focus, and again when the keyboard has finished opening (the visible area shrinks), it is scrolled to the
   middle of what can still be seen. */
function keepFocusVisible() {
  const typing = el => el && el.closest?.('.sheet, .modal-ov') && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== 'hidden';
  const reveal = () => { const el = document.activeElement; if (typing(el)) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  document.addEventListener('focusin', e => { if (typing(e.target)) setTimeout(reveal, 350); });
  window.visualViewport?.addEventListener('resize', () => setTimeout(reveal, 60));
}

async function boot() {
  q('app-build').textContent = 'v' + APP_BUILD;
  initTimePickers(); keepFocusVisible();
  let readyRelease = null;
  q('check-app-update').addEventListener('click', async () => {
    const button = q('check-app-update'), status = q('app-update-status');
    if (readyRelease) {
      if (activeSaves.size || document.querySelector('.modal-ov.active, #lightbox.active') || q('pin-screen').classList.contains('active')) {
        status.textContent = 'Save or close your entry and unlock the app before reloading.';
        return;
      }
      location.reload(); return;
    }
    button.disabled = true; status.textContent = 'Checking for updates…';
    try {
      const release = await window.caterDeskUpdate();
      if (release !== APP_BUILD) {
        readyRelease = release; button.textContent = 'Reload saved app';
        status.textContent = `v${release} is ready. Save or close any entry, then reload.`;
      } else status.textContent = `You are using CaterDesk v${APP_BUILD}.`;
    } catch (error) { status.textContent = error.message || 'Cannot check updates. Try again online.'; }
    finally { button.disabled = false; }
  });
  hydrateIcons();
  initTheme();
  initLang();
  syncSettingsUI();
  period = readPref('ffv2_period', 'all');
  { const s = readPref('ffv2_ven_sort', 'pay'); F.venSort = typeof s === 'string' && Object.hasOwn(VEN_SORTS, s) ? s : 'pay'; }
  if (!PERIODS[period]) period = 'all';
  // Storage normally opens in well under a second. If it hasn't after 4s, an older copy
  // of the app is holding it (the browser only signals "blocked" to the first waiter),
  // so explain what to do instead of spinning silently.
  const explainStuck = () => {
    q('loading-text').innerHTML = 'Updating the app…<br>Close any other open CaterDesk tab or app window, then reopen this one.' +
      '<br><span lang="mr">अ‍ॅप अपडेट होत आहे… इतर उघडे CaterDesk टॅब/विंडो बंद करा आणि हे पुन्हा उघडा.</span>';
  };
  window.addEventListener('ffdb-blocked', explainStuck);
  const stuckTimer = setTimeout(explainStuck, 4000);
  showLoading(true);
  try {
    await checkAndMigrate();
    try { await migrateLegacyMenus(); } catch {}   // menus made in v4.18.0 move into the settings store once
    clearTimeout(stuckTimer);
    window.removeEventListener('ffdb-blocked', explainStuck);
    await loadAll();
    lastExport = await getMeta('last_export');

    const pin = await getMeta('pin_hash');
    hasPin = !!pin;
    pinLockedUntil = Number(await getMeta('pin_locked_until')) || 0;
    if (pin) {
      showPinScreen('unlock');
      syncOverlayAccessibility();
    } else {
      launchApp();
    }
  } catch (err) {
    clearTimeout(stuckTimer);
    console.error('[Boot]', err);
    showToast('App failed to start. Please refresh.', 'error');
  } finally {
    clearTimeout(stuckTimer);
    showLoading(false);
  }
  autoUpdateOnStart();
}

/* A newer release found while the app is starting is switched to at once, so the phone never
   keeps showing the old version. Only in the first seconds and only with nothing open or
   saving; otherwise it waits for Settings › Reload or the next start, as before. */
async function autoUpdateOnStart() {
  let release;
  try { release = await window.caterDeskUpdate?.(); } catch { return; }
  if (!release || release === APP_BUILD) return;
  const key = 'ff_autoupdate_' + release;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { return; }  // never loop
  const busy = activeSaves.size || document.querySelector('.modal-ov.active, #lightbox.active') || history.state?.depth > 0;
  if (busy || performance.now() > 20000) {   // 20s after the page opened
    showToast(`CaterDesk v${release} is ready. It opens next time, or reload from Settings.`);
    return;
  }
  location.reload();
}

/* Reload every record from storage (entries made in another window or tab) and check for an
   app update; a newer release is switched to when nothing is open. */
let refreshing = false;
async function refreshNow() {
  if (refreshing) return;
  refreshing = true;
  try {
    if (!overlays.length && !activeSaves.size) { await loadAll(); refreshCurrent(); }
    let release = null;
    try { release = await window.caterDeskUpdate?.(); } catch {}
    // Quiet when nothing changed; a new release is announced with an Update button (nothing reloads behind your back)
    if (release && release !== APP_BUILD) announceUpdate(release);
  } finally { refreshing = false; }
}
let announced = '';
function announceUpdate(release) {
  if (announced === release) return;
  announced = release;
  showToast(`New version v${release} is ready – नवीन आवृत्ती`, 'success', { label: 'Update – अपडेट', run: () => {
    if (overlays.length || activeSaves.size) { announced = ''; showToast('Save or close your entry first, then update – आधी नोंद जतन करा', 'error'); return; }
    location.reload(); } });
}
// Coming back to the app (or every 30 minutes while open): reload entries made elsewhere and look for a new version
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshNow(); });
setInterval(() => { if (document.visibilityState === 'visible') refreshNow(); }, 30 * 60 * 1000);

function initPullToRefresh() {
  const ind = q('ptr');
  let start = null, pull = 0;
  const show = (y, text) => { ind.style.transform = `translate(-50%, ${y}px)`; if (text) ind.textContent = text; };
  window.addEventListener('touchstart', e => {
    start = window.scrollY <= 0 && !overlays.length && e.touches.length === 1 ? e.touches[0].clientY : null; pull = 0;
  }, { passive: true });
  window.addEventListener('touchmove', e => {
    if (start === null) return;
    pull = e.touches[0].clientY - start;
    if (pull > 10) show(Math.min(pull, 110) * .6 - 40, pull > 80 ? '↻ Release to refresh – सोडा' : '↓ Pull to refresh – ओढा');
  }, { passive: true });
  window.addEventListener('touchend', () => {
    if (start !== null && pull > 80) { show(16, '↻ Refreshing… – रिफ्रेश'); refreshNow().finally(() => setTimeout(() => show(-60), 600)); }
    else show(-60);
    start = null; pull = 0;
  });
}

async function loadAll() {
  const [events, allExpenses, vendors, cPays, vPays, menus] = await Promise.all([
    getAll('events'), getAll('expenses'), getAll('vendors'),
    getAll('cPays'), getAll('vPays'), getAll('menus')
  ]);
  setSavedMenus(menus);
  const expenses = allExpenses.filter(x => !x.draft);
  const drafts   = allExpenses.filter(x => x.draft).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  D = { events, expenses, drafts, vendors, cPays, vPays, menus };
  if (typeof window !== 'undefined') window.D = D;
}

// Drafts are "expenses" in storage but a separate list in memory
function storeOf(type) { return type === 'drafts' ? 'expenses' : type; }

/* Reopen the screen used last (within 12 hours) above Home, so Back still returns Home,
   and offer to continue an expense that was being typed when the app was closed. */
/* Opening the app starts on Home. Only when the installed app is reopened within a few minutes (Android closed it in
   the background, e.g. while the camera was open for a bill photo) does it go back to the screen you were on.
   In a browser tab a reload is just a refresh of Home. */
const RESUME_WINDOW = 10 * 60e3;
function resumeWhereLeft(last) {
  const installed = window.matchMedia?.('(display-mode: standalone)').matches;
  if (installed && last && last.tab !== 'home' && Date.now() - (last.at || 0) < RESUME_WINDOW) {
    if (last.tab === 'evdetail' && D.events.some(e => e.id === last.ref)) showEvDetail(last.ref);
    else if (last.tab === 'vendetail' && D.vendors.some(v => v.id === last.ref)) showVenDetail(last.ref);
    else if (TOP_TABS.includes(last.tab)) go(last.tab);
  }
  const snap = readPref('ffv2_expdraft', null), kept = keptDraft();
  if (kept && !((snap?.amt || snap?.notes) && (snap.at || 0) > kept.s.at)) { offerDraft(kept); return; }   // 6.10: the entry left last
  if (snap && (snap.amt || snap.notes) && Date.now() - (snap.at || 0) < 24 * 3600e3) {
    showToast(`Unsaved expense${snap.amt ? ' ' + fmtCurrency(snap.amt) : ''} – न जतन केलेला खर्च`, 'success',
      { label: 'Continue – पुढे', run: () => openExpModal({ resume: snap }) });
    setTimeout(hideToast, 15000);
  }
}

/* 6.10 Unfinished entries: while one of these forms is being filled, a copy is kept on this phone, so a call, WhatsApp, a
   closed app or a dead battery does not lose it. The app then offers "Continue", which opens the form filled in; nothing is
   ever saved by itself. The copy goes when the form is saved or closed on purpose, after 24 hours, and when what it was
   about has changed since (`base`), so an old copy never overwrites or repeats a record. New expenses keep their own copy
   (ffv2_expdraft, below). Changes to saved records are not kept, except workers entries and the labour sheet. */
const DRAFT_KEY = 'ffv2_drafts';
const fieldVals = id => Object.fromEntries([...q(id).querySelectorAll('input[id], select[id], textarea[id]')].filter(el => !['file', 'hidden'].includes(el.type)).map(el => [el.id, el.type === 'checkbox' ? el.checked : el.value]));
const fillVals = vals => { for (const [id, v] of Object.entries(vals)) { const el = q(id); if (el) { if (el.type === 'checkbox') el.checked = v; else el.value = v; } } };
const evById = id => D.events.find(e => e.id === id), idsOf = xs => xs.map(x => x.id).sort().join();
const DRAFTS = {
  'sl-modal': { name: ['Workers', 'मजूर'], on: () => !!slDraft, about: s => evById(s.d.evId)?.name, read: () => ({ d: slDraft }),
    base: s => { const ev = evById(s.d.evId), b = slOf(ev).find(x => x.id === s.d.id); return ev && (!s.d.id || b) ? JSON.stringify([s.d.id ? b : slOf(ev), D.expenses.find(x => x.id === (b?.expId || s.d.link)) || 0]) : null; },
    open: async s => { await showEvDetail(s.d.evId); openSimpleLabour(s.d.id); if (slDraft) { Object.assign(slDraft, s.d); renderSl(); } } },
  'cpay-modal': { name: ['Payment received', 'मिळालेले पैसे'], on: () => !qv('cpay-id'), about: s => evById(s.ev)?.name, read: () => ({ ev: qv('cpay-evid'), v: fieldVals('cpay-modal') }),
    base: s => evById(s.ev) ? idsOf(D.cPays.filter(p => p.evId === s.ev)) : null,
    open: async s => { await showEvDetail(s.ev); openCPayModal(s.ev); fillVals(s.v); cpayTitle(); } },
  'vpay-modal': { name: ['Payment', 'देयक'], on: () => !qv('vpay-id'), about: s => venName(s.ven), read: () => ({ ven: qv('vpay-venid'), kind: q('vpay-kind').dataset.value, close: vpayClose, v: fieldVals('vpay-modal') }),
    base: s => D.vendors.some(v => v.id === s.ven) ? idsOf(D.vPays.filter(p => p.venId === s.ven)) : null,
    open: async s => { const { 'vpay-bill': bill = '', ...v } = s.v; showVenDetail(s.ven); openVPayModal(s.ven); setVPayKind(s.kind); fillVals(v); if (q('vpay-ev').selectedIndex < 0) q('vpay-ev').value = '';
      setVpayBills(bill, qv('vpay-ev')); vpayTyped = true; vpayClose = qv('vpay-bill') === bill ? s.close : ''; renderVpayAdj(); } },
  'qev-modal': { name: ['Quick event', 'छोटा कार्यक्रम'], on: () => true, about: s => s.v['qev-name'], read: () => ({ v: fieldVals('qev-modal') }),
    base: s => String(D.events.some(e => e.name === s.v['qev-name'].trim() && e.date === s.v['qev-date'])),
    open: async s => { go('events'); openQuickEvent(); fillVals(s.v); q('qev-out-box').hidden = !s.v['qev-out']; q('qev-mode-field').hidden = !s.v['qev-rec']; } },
  'ev-modal': { name: ['New event', 'नवीन कार्यक्रम'], on: () => !qv('ev-id'), about: s => s.v['ev-name'], read: () => ({ meals: evMeals(), h: q('ev-handling').dataset.value, typed: billTyped, v: fieldVals('ev-modal') }),
    base: s => String(D.events.some(e => e.name === s.v['ev-name'].trim() && e.date === s.v['ev-date'])),
    open: async s => { go('events'); openEvModal(); setEvMeals(s.meals); renderMealPlan({}); fillVals(s.v); setEvHandling(s.h); syncEvTypeFields(); updateVenueHint(); updateMenuHint(); updateMealPlan();
      fillVals(s.v); billTyped = s.typed; updateQuote(); q('ev-billing').value = s.v['ev-billing']; } },
  'ven-modal': { name: ['New vendor', 'नवीन विक्रेता'], on: () => !qv('ven-id') && !pickVendorForExpense && !pickVendorForEvent && !pickVendorForOrder && !newVendorOneTime, about: s => s.v['ven-name'],
    read: () => ({ kind: q('ven-kind').dataset.value, v: fieldVals('ven-modal') }), base: s => String(D.vendors.some(v => v.name === s.v['ven-name'].trim())),
    open: async s => { go('vendors'); openVenModal(null, s.kind, { cat: s.v['ven-cat'] }); fillVals(s.v); loadVenSpecialty(s.v['ven-specialty']); } },
  'lab-modal': { name: ['Labour sheet', 'मजूर शीट'], on: () => true, about: s => evById(s.ev)?.name, read: () => ({ ev: curRef, rows: labRows, bill: qv('lab-bill'), mode: qv('lab-mode') }),
    base: s => evById(s.ev) ? JSON.stringify([evById(s.ev).labour || 0, evById(s.ev).labourPlan || 0]) : null,
    open: async s => { await showEvDetail(s.ev); openLabModal(); labRows = s.rows; q('lab-bill').value = s.bill; q('lab-mode').value = s.mode; setLabView('costs'); renderLabRows(); } }
};
let draftOpen = null;   // the form being kept: { id, start (as it opened), base, wrote }
function dropDraft(id) { const all = readPref(DRAFT_KEY, {}); if (!all[id]) return; delete all[id]; writePref(DRAFT_KEY, all); }
function saveDraft() {
  const o = draftOpen; if (!o || !q(o.id).classList.contains('active')) return;
  let s; try { s = DRAFTS[o.id].read(); } catch { return; }
  if (JSON.stringify(s) === o.start) { if (o.wrote) { dropDraft(o.id); o.wrote = false; } return; }
  if (!o.wrote) q(o.id).querySelector('.draft-offer')?.remove();
  o.wrote = true; writePref(DRAFT_KEY, { ...readPref(DRAFT_KEY, {}), [o.id]: { ...s, base: DRAFTS[o.id].base(s), at: Date.now() } });
}
// The newest copy still good to continue (of one form, or of any); copies too old or overtaken by a change are removed
function keptDraft(only = '') {
  const all = readPref(DRAFT_KEY, {}), good = [];
  for (const [id, s] of Object.entries(all)) {
    let ok = false; try { const b = DRAFTS[id]?.base(s); ok = b != null && b === s.base && Date.now() - s.at < 24 * 3600e3; } catch {}
    if (ok) good.push({ id, s }); else dropDraft(id);
  }
  return good.filter(x => !only || x.id === only).sort((a, b) => b.s.at - a.s.at)[0] || null;
}
const draftWho = ({ id, s }) => { const w = String(DRAFTS[id].about(s) || '').trim(); return w.length > 40 ? w.slice(0, 40) + '…' : w; };
async function continueDraft({ id, s }) {
  if (overlays.length) await closeOverlay();   // the same form, just opened empty
  if (overlays.length) return;
  await DRAFTS[id].open(s); if (draftOpen?.id === id) saveDraft();
}
let draftToast = false;   // the notice on Home is showing; it goes when any form opens (it would cover the form's Close)
function offerDraft(kept) {
  const f = DRAFTS[kept.id], who = draftWho(kept);
  // Written for the language in use: a Devanagari event name inside an "English – मराठी" pair would show both
  const of = who ? ` (${who})` : '', en = `${f.name[0]}${of}: not finished`, lang = getLang();
  showToast(lang === 'mr' ? `${f.name[1]}${of}: अपूर्ण` : lang === 'both' ? `${en} – ${f.name[1]}: अपूर्ण` : en, 'success', { label: 'Continue – पुढे', run: () => continueDraft(kept) });
  draftToast = true; const t = q('toast'); clearTimeout(t._t); t._actionUntil = Date.now() + 30000; t._t = setTimeout(hideToast, 30000);   // time to notice it
}
// Called by openSheet: keeps this form while it is open, and offers an earlier copy of the same form
function keepWhileOpen(id, after) {
  if (draftToast) { draftToast = false; hideToast(); }
  const f = DRAFTS[id]; if (!f || draftOpen || !f.on()) return after;
  q(id).querySelector('.draft-offer')?.remove();
  const o = draftOpen = { id, start: JSON.stringify(f.read()), wrote: false }, kept = keptDraft(id);
  if (kept) setTimeout(() => { if (draftOpen !== o || o.wrote) return;   // a line under the title, until something is typed
    const el = document.createElement('div'), who = draftWho(kept); el.className = 'meta draft-offer'; el.setAttribute('role', 'status');
    el.innerHTML = `<span>${tr('Not finished earlier', 'आधी अपूर्ण')}${who ? `<span class="draft-who" data-nl>${esc(who)}</span>` : ''}</span> <button type="button" class="btn-sm">${tr('Continue', 'पुढे')}</button>`;
    el.querySelector('button').onclick = () => continueDraft(kept);
    q(id).querySelector('.s-head')?.after(el); }, 60);
  return () => { q(id).querySelector('.draft-offer')?.remove(); if (o.wrote) dropDraft(id); if (draftOpen === o) draftOpen = null; after?.(); };
}
for (const ev of ['input', 'change', 'click']) document.addEventListener(ev, () => { if (draftOpen) setTimeout(saveDraft, 0); });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveDraft(); });
window.addEventListener('pagehide', saveDraft);

// While a new expense is being typed, keep a copy so closing the app doesn't lose it
function saveExpSnapshot() {
  if (!q('exp-modal').classList.contains('active') || qv('exp-id')) return;
  if (!qv('exp-amt') && !qv('exp-notes')) { try { localStorage.removeItem('ffv2_expdraft'); } catch {} return; }
  writePref('ffv2_expdraft', { amt: qv('exp-amt'), pay: q('exp-pay').dataset.value, cat: qv('exp-cat'), head: qv('exp-head'),
    evId: qv('exp-ev'), venId: qv('exp-vendor').startsWith('__new') ? '' : qv('exp-vendor'), mode: qv('exp-mode'),
    date: qv('exp-date'), dueDate: qv('exp-due'), notes: qv('exp-notes'), n: qv('exp-n'), at: Date.now() });
}

/* 5.4.2 (owner's requirements): "What's new" in plain words, newest first: the one source of release notes, bundled in
   the app so it works offline. Each release adds one entry (version, release date, English and Marathi). No popup after
   updates: only an entry marked `intro` (a notable change) shows a small card on Home once, which can be dismissed. */
const WHATS_NEW = [
  { v: '6.10.0', date: '2026-12-24', intro: true, en: 'Unfinished entries are kept. If a call, WhatsApp or a dead battery interrupts you, open the app again and tap Continue: your workers, payment, event or vendor form is filled in as you left it. Nothing is saved until you save it. Speak or type now fills the Workers form: say “10 ghati morning, 12 evening, bill 30000, paid 31000”. It also understands “12th December”, “55 water boxes” and the same words said twice.',
    mr: 'अपूर्ण नोंदी आता राहतात. फोन, व्हॉट्सअ‍ॅप किंवा बॅटरी संपल्याने काम थांबले तर अ‍ॅप पुन्हा उघडा आणि पुढे दाबा: मजूर, देयक, कार्यक्रम किंवा विक्रेत्याचा फॉर्म तसाच भरलेला मिळेल. तुम्ही जतन करेपर्यंत काहीही जतन होत नाही. बोला किंवा लिहा आता मजूर फॉर्म भरते: “10 घाटी सकाळी, 12 संध्याकाळी, बिल 30000, दिले 31000”.' },
  { v: '6.9.0', date: '2026-12-23', intro: true, en: 'Workers are now one simple form. On the event page tap Add, then Workers: how many came on each day and shift (loading, morning, evening, night), the contractor’s bill, and what you paid. If you paid a little more or less than the bill, the app keeps the difference as an adjustment and closes it, or keeps it as an advance or balance: you choose. The same choice now comes when you pay any earlier bill later, and it is the same payment whether you pay from the event, Expenses or Vendors: choose the vendor and event and the bill follows. The earlier way is still there under Add.',
    mr: 'मजुरांसाठी आता एकच सोपा फॉर्म. कार्यक्रमात जोडा → मजूर: कोणत्या दिवशी व शिफ्टला किती (लोडिंग, सकाळ, संध्याकाळ, रात्र), ठेकेदाराचे बिल आणि दिलेले पैसे. बिलापेक्षा थोडे जास्त किंवा कमी दिले तर फरक धरून हिशोब पूर्ण करा, किंवा आगाऊ / बाकी ठेवा. आधी नोंदवलेले बिल नंतर देतानाही हाच पर्याय येतो, आणि कार्यक्रम, खर्च किंवा विक्रेते कुठूनही दिले तरी तीच नोंद होते: विक्रेता आणि कार्यक्रम निवडा, बिल आपोआप जुळते. आधीची पद्धत जोडा मध्ये आहे.' },
  { v: '6.8.6', date: '2026-12-22', en: 'Three small display corrections: today’s event card on Home reads properly in Marathi, the client bill screen shows Hindi words, and the GST button in a quote lines up with its text.', mr: 'तीन छोट्या दुरुस्त्या: होमवरील आजच्या कार्यक्रमाचे कार्ड मराठीत नीट दिसते, ग्राहकाच्या बिलाच्या स्क्रीनवर हिंदी शब्द दिसतात, आणि कोटेशनमधील जीएसटीचे बटण मजकुराच्या ओळीत आहे.' },
  { v: '6.8.5', date: '2026-12-22', intro: true, en: 'Fixes from ten test caterers. A bill to send the client: meals, extras, GST, payments and balance. Money given back is recorded as a refund. An accepted quote can be changed with a new version. Client messages carry your business name, in English, Marathi or Hindi. A second sitting or a meal on another day can be added from the menu. Speak or type no longer takes a cook’s advance as client money; deleting a payment asks first; Lunch no longer adds Breakfast; a new cook can be added from the event.', mr: 'दहा चाचणी केटररकडून आलेल्या दुरुस्त्या. ग्राहकाला पाठवण्यासाठी बिल: जेवण, अतिरिक्त, जीएसटी, मिळालेले पैसे आणि बाकी. परत दिलेले पैसे नोंदवता येतात. मान्य दरपत्रक नव्या आवृत्तीने बदलता येते. ग्राहकाच्या संदेशात तुमच्या व्यवसायाचे नाव, इंग्रजी, मराठी किंवा हिंदीत. दुसरी पंगत किंवा दुसऱ्या दिवसाचे जेवण मेनूमधून जोडता येते. आचाऱ्याचा अॅडव्हान्स आता ग्राहकाचे पैसे धरला जात नाही; देयक काढण्याआधी विचारले जाते; दुपारचे जेवण निवडल्यावर नाश्ता आपोआप येत नाही; कार्यक्रमातूनच नवीन आचारी जोडता येतो.' },
  { v: '6.8.2', date: '2026-12-22', intro: true, en: 'Four money corrections. When a bill changes after the client accepted the quote, its GST now changes too. A payment receipt shows the GST and the same balance as the event page. A payment to a supplier stays on the bills it paid, even if you enter an older bill later. Cost per plate now counts the plates of every meal, not only the biggest one, so it will look lower for events with more than one meal.', mr: 'पैशांच्या चार दुरुस्त्या. ग्राहकाने कोटेशन मान्य केल्यानंतर बिल बदलले तर जीएसटीही आता बदलतो. पावतीत जीएसटी आणि कार्यक्रमाच्या पानावरचीच बाकी दिसते. पुरवठादाराला दिलेले पैसे ज्या बिलांसाठी दिले त्यांवरच राहतात, नंतर जुने बिल नोंदवले तरी. प्रति ताट खर्चात आता सर्व जेवणांची ताटे मोजली जातात, फक्त सर्वात मोठ्या जेवणाची नाही; त्यामुळे एकापेक्षा जास्त जेवणांच्या कार्यक्रमात तो कमी दिसेल.' },
  { v: '6.8.1', date: '2026-12-15', intro: true, en: 'Add expense is quicker on the phone: the item buttons now come right under the amount, so you can tap Vegetable or Boys while the number keyboard is open. After + Next, “Added now” shows at the top without a message covering it. In Hindi and Hinglish the item names are now in your language too.', mr: 'फोनवर खर्च नोंदवणे आणखी सोपे: वस्तूंची बटणे आता रकमेच्या लगेच खाली आहेत, त्यामुळे अंकांचा कीबोर्ड उघडा असतानाही “भाजी” किंवा “बॉईज” निवडता येते. “पुढील” नंतर “आत्ता जोडले” वर स्पष्ट दिसते. हिंदी आणि Hinglish मध्ये वस्तूंची नावेही आता त्या भाषेत आहेत.' },
  { v: '6.8.0', date: '2026-12-15', intro: true, en: 'Adding an expense is now one short form for everything: market buys, labour and cooks. Type the amount, tap what it was for, choose paid or credit, and save. For labour you can add how many people came and who sent them; you do not need to plan, book or mark attendance first. “+ Next” saves and keeps the form open, and “Added now” lists what you have entered. Photo, vendor, date, notes and bill number are under More details.', mr: 'खर्च नोंदवणे आता एकाच छोट्या फॉर्ममध्ये: बाजारातील खरेदी, मजूर आणि आचारी. रक्कम लिहा, कशासाठी ते निवडा, दिले की उधार ते निवडा आणि जतन करा. मजुरांसाठी किती जण आले व कोणाकडून ते लिहू शकता; आधी नियोजन, बुकिंग किंवा हजेरीची गरज नाही. “पुढील” दाबल्यावर फॉर्म उघडाच राहतो आणि “आत्ता जोडले” मध्ये नोंदी दिसतात. फोटो, विक्रेता, दिनांक, नोंदी व बिल क्रमांक “आणखी माहिती” मध्ये आहेत.' },
  { v: '6.7.1', date: '2026-12-11', intro: true, en: 'Fixes for Labour & cooks. Workers added without a contractor stay without one. When one contractor has two rates for the same workers, each shift is booked and costed at its own rate. If you remove or lower a cost you have already paid, the app asks first. When the rest is given to several contractors, all their bookings are listed, and they appear in Attendance. Messages are shorter: workers are no longer sent the venue’s cooking, power, water and parking details; cooks, counters and suppliers see only what affects them.', mr: 'मजूर व आचारी विभागातील दुरुस्त्या. ठेकेदाराशिवाय जोडलेले मजूर तसेच राहतात. एकाच ठेकेदाराचे दोन दर असतील तर प्रत्येक शिफ्ट तिच्याच दराने धरली जाते. पैसे दिलेला खर्च काढताना किंवा कमी करताना ॲप आधी विचारते. उरलेले काम अनेक ठेकेदारांना दिल्यास सर्व बुकिंग दिसतात आणि हजेरीतही येतात. संदेश छोटे झाले: मजुरांना ठिकाणची स्वयंपाक, वीज, पाणी व पार्किंगची माहिती जात नाही; आचारी, काउंटर व पुरवठादारांना फक्त त्यांच्या कामाचे दिसते.' },
  { v: '6.7.0', date: '2026-12-11', intro: true, en: 'Labour & cooks on the event page is simpler. One line at the top shows what is pending (not booked, waiting for reply, short). Each contractor has one card with their shifts, cooks and charges, a Send booking button and what you owe them. Switch to By day to see each day. + Add → Workers is one short form: worker type, contractor and rate if you know them, and every day and shift with how many and the reporting time. One Save, then Prepare booking sends those shifts to the contractor. + Add → Cook is one short form too: main or specialist cook, meal, time and, for a specialist, their dishes; a specialist is never sent the whole menu. Record reply: for each shift tap All, Some or None, and book the rest from another contractor. Nothing is counted as attendance or cost until it happens.', mr: 'कार्यक्रमातील मजूर व आचारी विभाग सोपा झाला. वर एका ओळीत बाकी कामे दिसतात (बुक नाही, उत्तराची वाट, कमी). प्रत्येक ठेकेदाराचे एक कार्ड: त्याच्या शिफ्ट, आचारी, खर्च, बुकिंग पाठवा बटण आणि देणे. दिवसानुसार पाहण्याचीही सोय. + जोडा → मजूर: एकाच फॉर्ममध्ये मजूर प्रकार, ठेकेदार व दर (माहीत असल्यास), प्रत्येक दिवस व शिफ्ट, किती व हजर वेळ. एकदा जतन करा, मग बुकिंग तयार करा. उत्तर नोंदवा: सर्व, काही किंवा कोणी नाही निवडा; उरलेले दुसऱ्या ठेकेदाराकडून बुक करा. काम होईपर्यंत हजेरी किंवा खर्च धरला जात नाही.' },
  { v: '6.6.3', date: '2026-12-09', intro: true, en: 'A shift added in the labour Plan now has a Choose contractor button. Pick the contractor and tap Save sheet; the contractor then appears under Orders, ready for Make order, even before anyone has come.', mr: 'मजूर नियोजनात जोडलेल्या शिफ्टला आता “ठेकेदार निवडा” बटण आहे. ठेकेदार निवडा आणि जतन करा; तो ठेकेदार ऑर्डर मध्ये दिसेल, कोणी आले नसले तरी.' },
  { v: '6.6.2', date: '2026-12-06', intro: true, en: 'You can now check and change the words of every WhatsApp message before it goes: orders to vendors and contractors, reminders, the cook’s menu, dues, receipts, payment reminders, and the quote, menu, function sheet and closing report you share (the saved copy stays as it is). If you change a box after editing the words, tap Keep my words or Use CaterDesk’s words; your words are no longer lost. For extras like a counter setup, write the quantity in your own words (e.g. Hall setup). Menus you give a cook are kept: see them under Send menu.', mr: 'आता प्रत्येक WhatsApp संदेशाचे शब्द पाठवण्याआधी तपासून बदलता येतात: विक्रेते व ठेकेदारांना ऑर्डर, आठवण, आचाऱ्याचा मेनू, देणी, पावती, पेमेंट आठवण, आणि तुम्ही पाठवलेले कोटेशन, मेनू, फंक्शन शीट व अहवाल (जतन केलेली प्रत तशीच राहते). शब्द बदलल्यानंतर बॉक्स बदलला तर “माझे शब्द ठेवा” किंवा “CaterDesk चे शब्द वापरा” दाबा; तुमचे शब्द आता हरवत नाहीत. काउंटर सेटअपसारख्या अतिरिक्त वस्तूंसाठी संख्या तुमच्या शब्दांत लिहा (उदा. हॉल सेटअप). आचाऱ्याला दिलेले मेनू जतन होतात: मेनू पाठवा मध्ये पाहा.' },
  { v: '6.6.1', date: '2026-12-06', intro: true, en: 'Booking staff is quicker: before the event, the order now takes the people and shift from the labour sheet, so you do not type them again (numbers of who came or what is paid are never used), and the separate “Asked for” box is gone. You can change the words of the WhatsApp message before sending. Changing the message language now gives a new message in that language. Messages say “Staff booking” and “team” instead of “labour”. Extras and other items (counter setup, rented utensils…) can now be ordered from their vendor on WhatsApp, in English, Marathi or Hindi.', mr: 'स्टाफ बुकिंग सोपे: कार्यक्रमाआधी किती जण आणि शिफ्ट आता मजूर यादीतूनच घेतले जातात (आलेले किंवा पैसे दिलेले आकडे कधीच नाहीत), पुन्हा टाइप करायची गरज नाही; वेगळा “मागितले” बॉक्स काढला. WhatsApp संदेशाचे शब्द पाठवण्याआधी बदलता येतात. भाषा बदलली की त्या भाषेत नवीन संदेश तयार होतो. संदेशात “मजूर” ऐवजी “स्टाफ बुकिंग” आणि “टीम”. अतिरिक्त आणि इतर वस्तू (काउंटर सेटअप, भाड्याची भांडी…) आता विक्रेत्याकडून WhatsApp वर मागवा, इंग्रजी, मराठी किंवा हिंदीत.' },
  { v: '6.6.0', date: '2026-12-06', intro: true, en: 'Hindi is now one of the app languages (Settings → Language); English, Marathi, both and Hinglish stay. Labour orders and menus can be sent in English, Marathi or Hindi, with dish names written in Hindi or Marathi letters. On the labour card, “+ Cook” adds a cook, and each cook has its own Send menu and Order buttons: the main cook gets the whole menu, a specialist cook only their dishes.', mr: 'ॲपमध्ये आता हिंदी भाषाही (सेटिंग → भाषा); इंग्रजी, मराठी, दोन्ही आणि Hinglish तसेच राहतात. मजूर ऑर्डर आणि मेनू इंग्रजी, मराठी किंवा हिंदीत पाठवा; पदार्थांची नावे देवनागरीत. मजूर कार्डवर “+ आचारी” ने आचारी जोडा; प्रत्येक आचाऱ्याला स्वतःचे मेनू पाठवा आणि ऑर्डर बटण: मुख्य आचाऱ्याला पूर्ण मेनू, स्पेशल आचाऱ्याला फक्त त्याचे पदार्थ.' },
  { v: '6.5.0', date: '2026-12-06', intro: true, en: 'Labour for each event, from planning to paying. Plan how many workers you need for each day and shift, including the day before and loading after midnight. Send each contractor their own order and keep their replies. Record who actually came, day by day. Before an event’s costs are final, check each contractor’s bill, transport, extra work, packages and any charge for cancelled work. Home shows labour that needs attention in the next 48 hours. The quick labour sheet for a small event works exactly as before.', mr: 'प्रत्येक कार्यक्रमाची मजुरी, नियोजनापासून पैसे देईपर्यंत. प्रत्येक दिवस आणि शिफ्टसाठी किती मजूर हवे ते ठरवा, आदल्या दिवसाचे काम आणि मध्यरात्रीनंतरची लोडिंगही. प्रत्येक ठेकेदाराला त्याची स्वतःची ऑर्डर पाठवा आणि त्याची उत्तरे जपून ठेवा. कोण प्रत्यक्ष आले ते दिवसानुसार नोंदवा. कार्यक्रमाचा खर्च अंतिम करण्याआधी प्रत्येक ठेकेदाराचे बिल, वाहतूक, जादा काम, पॅकेज आणि रद्द कामाचे शुल्क तपासा. पुढच्या ४८ तासांत लक्ष द्यायची मजुरी होम स्क्रीनवर दिसते. लहान कार्यक्रमाची झटपट मजूर यादी पूर्वीसारखीच चालते.' },
  { v: '6.4.0', date: '2026-12-05', intro: true, en: 'Labour orders: on an event\'s labour card, tap Order beside a contractor to see their order before it goes. One message per contractor with only their workers, the number of people needed (not who came), shift, reporting time, cooking work and your instructions. Rates stay out unless you switch them on. Messages to vendors and contractors now start with just Namaste, without their saved name.', mr: 'मजूर ऑर्डर: कार्यक्रमाच्या मजूर कार्डवर ठेकेदारासमोर ऑर्डर दाबा; पाठवण्याआधी ऑर्डर दिसते. प्रत्येक ठेकेदाराला त्याच्याच मजुरांची एक ऑर्डर: किती जण हवे (किती आले नाही), शिफ्ट, हजर वेळ, स्वयंपाकाचे काम आणि तुमच्या सूचना. दर तुम्ही चालू केल्याशिवाय जात नाहीत. विक्रेते व ठेकेदारांना संदेश आता फक्त नमस्कारने सुरू होतो, जतन केलेल्या नावाशिवाय.' },
  { v: '6.3.2', date: '2026-12-04', intro: true, en: 'Two extras with the same name (say a counter at lunch and one at dinner) now keep their own notes when a quote is accepted; if an older quote could mean either one, the app asks you which. An event with no costs entered yet no longer shows a 100% margin on the event, Home, Reports or the closing report: it says the margin is not known yet. Forms line up better and nothing hides under the Add button.', mr: 'एकाच नावाच्या दोन अतिरिक्त सेवा (उदा. दुपारचा आणि रात्रीचा काउंटर) कोटेशन मान्य झाल्यावर आपापल्या नोंदी ठेवतात; जुन्या कोटेशनमध्ये कोणती ते स्पष्ट नसेल तर ॲप तुम्हाला विचारते. खर्च नोंदवला नसलेल्या कार्यक्रमाला आता 100% मार्जिन दिसत नाही: मार्जिन अजून माहीत नाही असे दिसते. फॉर्म अधिक नीट जुळतात आणि Add बटणाखाली काही लपत नाही.' },
  { v: '6.3.1', date: '2026-12-04', intro: true, en: 'Events where an outside caterer makes the main food while your own counters run beside it: choose "Outside caterer" for a dish, or tap "Outside caterer makes these" under Our kitchen to move them all. The caterer gets one row and one order with only their dishes. After an event is over, the menu no longer asks you to order or approve.', mr: 'बाहेरचा केटरर मुख्य जेवण बनवतो आणि आपले काउंटर सोबत चालतात अशा कार्यक्रमांसाठी: पदार्थासाठी "बाहेरचा केटरर" निवडा, किंवा आपले किचनमध्ये "बाहेरचा केटरर हे बनवेल" दाबा. केटररला एकच ओळ व फक्त त्यांच्या पदार्थांची ऑर्डर. कार्यक्रम झाल्यावर मेनू ऑर्डर किंवा मान्यता विचारत नाही.' },
  { v: '6.3.0', date: '2026-12-03', en: 'One look across the whole app: text is a little larger and the same size for the same kind of label everywhere, Marathi is no longer smaller than English, and buttons and boxes are easier to tap. Amounts are never cut short. The Add button now has its own bar above the menu, so it no longer covers the meal tabs.', mr: 'संपूर्ण अ‍ॅप एकसारखे: अक्षरे थोडी मोठी व सगळीकडे सारखी, मराठी इंग्रजीपेक्षा लहान नाही, बटणे दाबायला सोपी. रक्कम कधीच अर्धवट दिसत नाही. जोडा बटण आता मेनूच्या वर स्वतःच्या पट्टीत, त्यामुळे जेवणाचे टॅब झाकत नाही.' },
  { v: '6.2.2', date: '2026-11-29', en: 'The bill now says where it came from: calculated from meals + extras, agreed with the client, or from an accepted quote. Only a calculated bill changes when you add an extra or change a meal price; an agreed bill never does. A meal served again (like a second dinner) is now charged on top, on the event page, in Edit event and in quotes. Quotes refuse an amount that is not quantity × rate.', mr: 'बिल कुठून आले ते आता दिसते: जेवण + अतिरिक्त यावरून, ग्राहकाशी ठरलेले, किंवा मान्य कोटेशनवरून. फक्त हिशोबाने आलेले बिल अतिरिक्त किंवा जेवणाचा दर बदलल्यावर बदलते; ठरलेले बिल कधीच नाही. पुन्हा दिलेले जेवण (जसे दुसरे रात्रीचे जेवण) आता बिलात जोडले जाते. कोटेशनमध्ये संख्या × दर न जुळणारी रक्कम स्वीकारली जात नाही.' },
  { v: '6.2.1', date: '2026-11-29', en: 'Orders and purchases delivered a day or two before the event are no longer marked “sent for another date”; only a moved event or meal is; an older order delivered early says “check”. The labour card has “+ Add”, and a new worker line opens ready to fill. A long dish name no longer makes the labour sheet scroll sideways. The labour sheet is now compact for big events: workers by shift, cooks by order, and fare and fees, each worker type on one line with its total; tap a line to change it, and anything missing (short, no rate, dishes not given) shows in orange. New “+ Cook by order” button.', mr: 'कार्यक्रमाच्या आदल्या दिवशी येणाऱ्या ऑर्डरवर आता “दुसऱ्या तारखेसाठी” असे दिसत नाही; फक्त कार्यक्रम किंवा जेवण हलवल्यास दिसते; आधी येणाऱ्या जुन्या ऑर्डरवर “तपासा” दिसते. मजूर कार्डवर “+ जोडा”; नवीन ओळ लगेच भरता येते. लांब पदार्थाच्या नावाने मजूर शीट बाजूला सरकत नाही. मोठ्या कार्यक्रमासाठी मजूर शीट आता छोटी: शिफ्टप्रमाणे मजूर, ऑर्डरप्रमाणे आचारी, भाडे व फी; प्रत्येक प्रकार एका ओळीत; बदलण्यासाठी ओळीवर टॅप करा; कमी आलेले, दर नाही, पदार्थ नाहीत हे नारिंगी रंगात. नवीन “+ आचारी” बटण.' },
  { v: '6.2.0', date: '2026-11-29', intro: true, en: 'Extras for the client: on the event, add counter setup, a bhatji package, nadaswaram, thamboolam or any item, charged per piece, as a fixed amount, or included in the package. The bill shows meals + extras, quotes list them (quantity × rate, or the amount only), and your usual rates fill in. The function sheet now asks who it is for (Everything, Kitchen or Vendors) and which meal, and can be sent as text or as pictures, made on the phone even offline.', mr: 'ग्राहकासाठी अतिरिक्त: कार्यक्रमात काउंटर सेटअप, भटजी, नादस्वरम, तांबूलम किंवा कोणतीही बाब जोडा: नगानुसार, ठरलेली रक्कम किंवा पॅकेजमध्ये. बिलात जेवण + अतिरिक्त दिसते, दरपत्रकात त्या ओळी येतात. फंक्शन शीट आता कोणासाठी (सर्व, किचन, विक्रेते) व कोणते जेवण विचारते, आणि मजकूर किंवा चित्र म्हणून पाठवता येते.' },
  { v: '6.1.0', date: '2026-11-29', intro: true, en: 'One Menu & orders section on the event page: tap a meal (Breakfast, Lunch, High tea, Dinner) to see only that meal. Each dish is listed once, under who makes it: our kitchen, a counter with its order, or an item to buy. A dot shows a meal with something still to order. Guests and price per plate can now be changed in the meal’s menu sheet, and breakfast and high tea packages are easier to find there.', mr: 'कार्यक्रमात एकच "मेनू व ऑर्डर" विभाग: जेवण निवडा (नाश्ता, दुपारचे, हाय टी, रात्रीचे), फक्त त्याचाच मेनू दिसेल. प्रत्येक पदार्थ एकदाच, बनवणाऱ्याखाली: आपले किचन, काउंटर व त्याची ऑर्डर, किंवा विकत घ्यायचे. ठिपका म्हणजे अजून ऑर्डर बाकी. जेवणाच्या मेनूमध्येच पाहुणे व प्रति ताट दर बदलता येतो; नाश्ता व हाय टी पॅकेज सहज सापडतात.' },
  { v: '6.0.0', date: '2026-11-28', intro: true, en: 'Type it in words: on Home, write or speak what happened ("Sabzi ka 4500 cash diya", "Client ne 50 thousand advance diya", "Dinner ke liye 15 boys"), in English, Hindi or Marathi. CaterDesk shows what it understood, asks what it is not sure of (which event, paid or credit), then opens the usual form filled in. Nothing is saved until you check it and press Save. The microphone works where the phone is online; offline, use the 🎤 on your keyboard.', mr: 'शब्दांत लिहा: होमवर काय झाले ते लिहा किंवा बोला (इंग्रजी, हिंदी, मराठी). CaterDesk समजलेले दाखवते, शंका असेल ते विचारते, मग नेहमीचा फॉर्म भरून उघडते. तपासून जतन केल्याशिवाय काहीही जतन होत नाही.' },
  { v: '5.6.2', date: '2026-11-28', intro: true, en: 'Events, Expenses and Vendors all open with the search bar on top. When you choose an event for an expense, a shared bill or a vendor payment, it now shows the venue and date ("Sample Lawns, Vashi · 12 Dec"); two functions at the same place on the same day also show the time or name. WhatsApp messages to vendors name the venue and date, never the client.', mr: 'तिन्ही टॅबमध्ये शोध सर्वात वर. खर्च, वाटलेले बिल किंवा विक्रेता देयकासाठी कार्यक्रम निवडताना ठिकाण आणि तारीख दिसते. विक्रेत्यांना WhatsApp वर ठिकाण आणि तारीख जाते, ग्राहकाचे नाव नाही.' },
  { v: '5.6.0', date: '2026-11-27', intro: true, en: 'A closing report for each event: bill, GST, money received, costs by supplier and contractor, contribution and what is still open. Home lists pending work: cooks and orders to confirm, labour rates, events to reconcile. Quick event for a small job. Hinglish as a language in Settings. More expense items, the ones you use first.', mr: 'प्रत्येक कार्यक्रमाचा हिशोब अहवाल. होमवर बाकी कामे. छोट्या कामासाठी छोटा कार्यक्रम. सेटिंग्जमध्ये Hinglish भाषा. खर्चाचे अधिक प्रकार, नेहमीचे आधी.' },
  { v: '5.5.0', date: '2026-11-27', en: 'The function sheet now goes meal by meal. One supplier order can carry several items, in dozen or ladi too, with one WhatsApp message. Tick the entries a bill photo covers when the app does not find them. Search expense items by everyday words like paneer or tempo. Usual labour rate in one tap, and who was asked for against who came. Late Night, Punjabi and Fasting menus.', mr: 'फंक्शन शीट जेवणानुसार. एका ऑर्डरमध्ये अनेक वस्तू, एकच WhatsApp संदेश. बिल फोटो कोणत्या नोंदींचा ते स्वतः निवडा. पनीर, टेम्पो असे शब्द लिहून खर्च शोधा. नेहमीचा मजुरी दर एका टॅपवर; मागितले विरुद्ध आले. लेट नाईट, पंजाबी, उपवास मेनू.' },
  { v: '5.4.3', date: '2026-11-27', en: 'A cook given work by order can now be given dishes straight from the meal\'s menu, several at once, with the guests for that meal on the WhatsApp list. Each job shows if it is requested, confirmed, charge agreed or final. Ticking dishes adds no expense.', mr: 'ऑर्डरप्रमाणे आचाऱ्याला मेनूमधील पदार्थ थेट निवडून देता येतात; WhatsApp यादीत त्या जेवणाचे पाहुणे. प्रत्येक कामाची स्थिती दिसते. पदार्थ निवडल्याने खर्च नोंदवला जात नाही.' },
  { v: '5.4.2', date: '2026-11-27', intro: true, en: 'Vendors now open as Suppliers and Contractors. Cooking labour is entered by order, with dishes, meal and charge. A bill photo that repeats items you entered asks first. This "What\'s new" list is in the menu (☰).', mr: 'विक्रेते: पुरवठादार आणि ठेकेदार. स्वयंपाकी मजूर ऑर्डरप्रमाणे. आधी नोंदवलेले बिल पुन्हा आले तर आधी विचारते. "नवीन काय" मेनूमध्ये (☰).' },
  { v: '5.4.1', date: '2026-11-27', en: 'Cooking labour (cooks, roti, starters, sweets, Chinese) is entered by order: people, labour for the job and transport. Rojiya, Ghati and Boys stay by shift.', mr: 'स्वयंपाकी, रोटी, स्टार्टर, मिठाई, चायनीज मजूर ऑर्डरप्रमाणे: किती जण, मजुरी आणि भाडे. रोजीया, घाटी, बॉईज शिफ्टप्रमाणे.' },
  { v: '5.4.0', date: '2026-11-27', en: 'Vendors are split into Suppliers and Contractors, each with its own totals. More labour types: Chinese Cook, Roti Cook, Starter / Farsan, Sweet, House Keeping, Security, Valet, Manager.', mr: 'विक्रेते: पुरवठादार आणि ठेकेदार वेगळे, स्वतंत्र एकूण. नवे मजूर प्रकार जोडले.' },
  { v: '5.3.4', date: '2026-11-27', en: 'A bill photo whose amount matches items you already entered asks first, so the bill is not counted twice. You can attach the photo to those entries.', mr: 'आधी नोंदवलेल्या खर्चाइतकेच बिल असेल तर आधी विचारले जाते, खर्च दोनदा धरला जात नाही.' },
  { v: '5.3.3', date: '2026-11-27', en: 'An event with missing usual costs or labour says "Costs incomplete", and asks before you close it.', mr: 'नेहमीचे खर्च किंवा मजुरी बाकी असेल तर "खर्च अपूर्ण" दाखवते आणि जुळवण्याआधी विचारते.' },
  { v: '5.3.2', date: '2026-11-27', en: 'Breakfast and high tea: 8 ready menus from your rate card.', mr: 'नाश्ता आणि हाय टी: रेट कार्डमधील ८ तयार मेनू.' },
  { v: '5.3.1', date: '2026-11-26', en: 'Who makes a dish is no longer guessed from its name; your earlier choices are remembered. New labour type: Specialist Cook.', mr: 'पदार्थ कोण बनवतो हे नावावरून ठरवत नाही; तुमची आधीची निवड लक्षात ठेवते.' },
  { v: '5.3.0', date: '2026-11-26', en: 'Home opens on today\'s work: today\'s and tomorrow\'s events and what is still open.', mr: 'होम: आज आणि उद्याचे कार्यक्रम आणि बाकी काम.' },
  { v: '5.2.2', date: '2026-11-26', en: 'Ice and Milk & Dairy are separate expense items.', mr: 'बर्फ आणि दूध व दुग्धजन्य पदार्थ वेगळे खर्च.' },
  { v: '5.2.1', date: '2026-11-26', en: 'Menu headings like "High Tea 100 pax" or "नाश्ता" are recognised.', mr: 'मेनूमधील जेवणाची शीर्षके ओळखली जातात.' },
  { v: '5.2.0', date: '2026-11-26', en: 'Usual items: one tap for the expense items you record most.', mr: 'नेहमीचे खर्च: एका टॅपमध्ये.' }
];
function openWhatsNew() {
  const row = w => `<div class="row whatsnew-row" style="align-items:flex-start">
      <div class="row-body"><div class="title-sm">${tr(`Version ${w.v}`, `आवृत्ती ${w.v}`)}${w.v === APP_BUILD ? ` <span class="chip pos">${tr('This version', 'ही आवृत्ती')}</span>` : ''}</div>
        <div class="meta">${tr(`Released ${fmtDate(w.date)}`, `${fmtDate(w.date)}`)}</div>
        <div class="meta" style="white-space:normal;margin-top:4px">${tr(esc(w.en), esc(w.mr))}</div></div>
    </div>`;
  const cur = WHATS_NEW.find(w => w.v === APP_BUILD) || WHATS_NEW[0], older = WHATS_NEW.filter(w => w !== cur);
  q('whatsnew-body').innerHTML = `<div class="card pad" id="whatsnew-current"><div class="label">${tr('Current version', 'सध्याची आवृत्ती')}</div>
      <div class="amt-md">${esc(APP_BUILD)}</div></div>
    <div class="card list" id="whatsnew-list" style="margin-top:var(--s3)">${row(cur)}</div>
    ${older.length ? `<details class="card pad" id="whatsnew-history" style="margin-top:var(--s3)"><summary class="title-sm" style="cursor:pointer">${tr(`Earlier versions (${older.length})`, `आधीच्या आवृत्त्या (${older.length})`)}</summary>
      <div class="list">${older.map(row).join('')}</div></details>` : ''}`;
  openSheet('whatsnew-modal');
}
/* A notable update (`intro`) gets a small card on Home once, never a popup; dismissing it or opening the list hides it.
   A first install (no records yet) is not told. */
function whatsNewCard() {
  const w = WHATS_NEW.find(x => x.v === APP_BUILD);
  if (!w?.intro || readPref('ffv2_intro_seen', '') === APP_BUILD) return '';
  if (!readPref('ffv2_seen_build', '') && !D.events.length && !D.expenses.length) return '';
  return `<div class="card pad" id="whatsnew-intro" style="display:flex;gap:var(--s2);align-items:flex-start;margin-bottom:var(--s3)">
    <div style="flex:1"><div class="title-sm">${tr(`New in ${APP_BUILD}`, `${APP_BUILD} मध्ये नवीन`)}</div><div class="meta wn-text" style="white-space:normal">${tr(esc(w.en), esc(w.mr))}</div>
      <button type="button" class="btn-sm" data-action="whatsnew-open" style="margin-top:var(--s2)">${tr("See what's new", 'नवीन काय')}</button></div>
    <button type="button" class="icon-btn" data-action="whatsnew-dismiss" aria-label="Dismiss">${icon('x', 16)}</button></div>`;
}
function noteNewVersion() { writePref('ffv2_seen_build', APP_BUILD); }

function launchApp() {
  if (launched) return;   // setting a PIN later must not re-bind every listener
  launched = true;
  bindAllEvents();
  history.replaceState({ tab: 'home', ref: null, depth: 0 }, '');
  const last = readPref('ffv2_last', null);
  go('home', { fromHistory: true });
  resumeWhereLeft(last);
  syncOverlayAccessibility();
  noteNewVersion();
}

/* ── LOADING ─────────────────────────────────────── */
function showLoading(show) {
  q('loading').classList.toggle('active', show);
}

/* ── TOAST ───────────────────────────────────────── */
// action: optional { label, run } — shows a button (e.g. Undo) and keeps the toast up longer
const TOAST_ACTION_MS = 8000;
function showToast(msg, type = 'success', action = null) {
  const t   = q('toast');
  const btn = q('toast-action');
  q('toast-ic').innerHTML = icon(type === 'error' ? 'alert' : 'check', 18);
  q('toast-msg').textContent = msg;
  // A later notice without its own button must not take away an Undo that is still on offer: the button stays,
  // for the time it had left, under the new message.
  const now = Date.now(), kept = !action && t._action && t._actionUntil > now ? t._action : null;
  const act = action || kept;
  if (action) { t._action = action; t._actionUntil = now + TOAST_ACTION_MS; }
  t.className = 'show ' + type + (act ? ' has-action' : '');
  btn.textContent = act ? act.label : '';
  btn.onclick = act ? () => { hideToast(); act.run(); } : null;
  clearTimeout(t._t); clearTimeout(t._a);
  // A message with a button (e.g. Undo) stays a little longer, then closes by itself. The change it offers to undo
  // is already saved, so closing it only ends the chance to undo; it never loses or changes data.
  const own = action ? TOAST_ACTION_MS : type === 'error' ? 10000 : 4000, left = act ? t._actionUntil - now : 0;
  t._t = setTimeout(hideToast, Math.max(own, left));
  if (kept && left < own) t._a = setTimeout(() => { t.classList.remove('has-action'); btn.textContent = ''; btn.onclick = null; t._action = null; }, left);
}

function hideToast() {
  const t = q('toast'); clearTimeout(t._t); clearTimeout(t._a); t._action = null;
  t.className = '';
  q('toast-action').onclick = null;
}

/* ── THEME / LANGUAGE ────────────────────────────── */
// Status bar colour matches the header, which is the page background
const THEME_BAR = { dark: '#0D2425', light: '#F8F4EA' };

function applyTheme(t) {
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.classList.add(t);
  q('theme-color-meta').content = THEME_BAR[t];
  syncSettingsUI();
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem('ffv2_theme'); } catch {}
  applyTheme(saved || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
}

function setTheme(t) {
  applyTheme(t);
  try { localStorage.setItem('ffv2_theme', t); } catch {}
}

function syncSettingsUI() {
  const theme = document.documentElement.classList.contains('light') ? 'light' : 'dark';
  document.querySelectorAll('[data-theme-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme)));
  document.querySelectorAll('[data-lang-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.langSet === getLang())));
  const diag = readPref('ffv2_diagnostics', false) === true ? 'on' : 'off';   // error reports: off until the user turns them on
  document.querySelectorAll('[data-diag-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.diagSet === diag)));
}

/* ── PIN LOCK ────────────────────────────────────── */
function showPinScreen(mode) {
  pinBuffer = '';
  const screen = q('pin-screen');
  screen.dataset.mode = mode;
  q('pin-title').textContent =
    mode === 'unlock' ? 'Enter PIN – पिन टाका' :
    mode === 'set'    ? 'Set new PIN – नवीन पिन' :
                        'Confirm PIN – पिन पुष्टी करा';
  q('pin-sub').textContent =
    mode === 'unlock' ? 'Enter your 4-digit PIN' :
    mode === 'set'    ? 'Choose a 4-digit PIN for your app' : 'Re-enter your PIN';
  q('pin-error').textContent = '';
  q('pin-alt').style.display = mode === 'unlock' ? 'block' : 'none';
  renderPinDots();
  screen.classList.add('active');
}

function renderPinDots() {
  document.querySelectorAll('.pin-dot').forEach((d, i) => {
    d.className = 'pin-dot' + (i < pinBuffer.length ? ' filled' : '');
  });
}

function pinKey(val) {
  if (Date.now() < pinLockedUntil) return;
  if (val === 'del') {
    pinBuffer = pinBuffer.slice(0, -1);
    renderPinDots();
    return;
  }
  if (pinBusy || val === 'ok' || pinBuffer.length >= 4) return;
  pinBuffer += val;
  renderPinDots();

  if (pinBuffer.length === 4) {
    setTimeout(() => handlePinComplete().catch(e => showToast(e.message, 'error')), 200);
  }
}

async function handlePinComplete() {
  if (pinBusy) return;
  pinBusy = true;
  try {
  const screen = q('pin-screen');
  const mode   = screen.dataset.mode;
  const errEl  = q('pin-error');

  if (mode === 'unlock') {
    const stored = await getMeta('pin_hash');
    if (await verifyPin(pinBuffer, stored)) {
      pinFails = 0;
      await setMeta('pin_locked_until', 0);
      // PINs set before v2.1 used a weak hash — upgrade it now that we know the PIN
      if (isLegacyPinHash(stored)) await setMeta('pin_hash', await hashPin(pinBuffer));
      hasPin = true;
      screen.classList.remove('active');
      launchApp();
    } else {
      pinFails++;
      // After 5 wrong tries, pause input for 30 seconds
      if (pinFails >= 5) {
        pinFails = 0;
        pinLockedUntil = Date.now() + 30000;
        await setMeta('pin_locked_until', pinLockedUntil);
        errEl.textContent = 'Too many tries — wait 30 seconds – ३० सेकंद थांबा';
        setTimeout(() => { errEl.textContent = ''; }, 30000);
      } else {
        errEl.textContent = 'Wrong PIN – चुकीचा पिन';
        setTimeout(() => { if (Date.now() >= pinLockedUntil) errEl.textContent = ''; }, 800);
      }
      document.querySelectorAll('.pin-dot').forEach(d => d.className = 'pin-dot error');
      setTimeout(() => { pinBuffer = ''; renderPinDots(); }, 800);
    }
  } else if (mode === 'set') {
    screen.dataset.firstPin = pinBuffer;
    pinBuffer = '';
    renderPinDots();
    showPinScreen('confirm');
  } else if (mode === 'confirm') {
    if (pinBuffer === screen.dataset.firstPin) {
      await setMeta('pin_hash', await hashPin(pinBuffer));
      hasPin = true;
      screen.classList.remove('active');
      showToast('PIN set – पिन सेट झाला');
      launchApp();
    } else {
      errEl.textContent = 'PINs do not match – पिन जुळत नाही';
      document.querySelectorAll('.pin-dot').forEach(d => d.className = 'pin-dot error');
      setTimeout(() => { pinBuffer = ''; showPinScreen('set'); }, 800);
    }
  }
  } finally { pinBusy = false; syncOverlayAccessibility(); }
}

async function removePin() {
  if (!await getMeta('pin_hash')) { showToast('No PIN set – पिन सेट नाही'); return; }
  const ok = await askSheet({
    title: 'Remove PIN? – पिन काढायचा?',
    message: 'Anyone with this phone will be able to open the app.',
    actions: [{ label: 'Remove PIN – पिन काढा', value: true, style: 'btn-danger' }]
  });
  if (!ok) return;
  await setMeta('pin_hash', null);
  hasPin = false;
  showToast('PIN removed – पिन काढला');
}

/* ── OVERLAYS + HISTORY ──────────────────────────────
   Every sheet, the settings panel and the lightbox push a history entry, so
   the phone's Back button closes them instead of leaving the app. Pages push
   entries too (depth counts steps above Home).                         */
const overlays   = [];  // stack of { hide, after }
const popWaiters = [];  // resolvers for history.back() calls we started

window.addEventListener('popstate', onPopState);
function getActiveOverlay() {
  if (q('ask-modal').classList.contains('active')) return q('ask-modal');
  if (q('pin-screen').classList.contains('active')) return q('pin-screen');
  // The sheet opened last is on top (a vendor sheet opened over an order comes earlier in the page, 4.31.22); sheets
  // without an opening mark keep page order, as before
  return [...document.querySelectorAll('#drawer.active, .modal-ov.active, #lightbox.active')]
    .reduce((top, el) => !top || Number(el.dataset.openedAt || 0) >= Number(top.dataset.openedAt || 0) ? el : top, null);
}
/* Coming back to the app (a phone call, another app): the field you were typing in gets the cursor back, not the
   sheet's first button (owner, 4.31.24: a call in the middle of an entry moved the cursor away) */
let lastSheetFocus = null;
document.addEventListener('focusin', e => { if (e.target.closest?.('.modal-ov, #ask-modal, #pin-screen, #drawer, #lightbox')) lastSheetFocus = e.target; });
function syncOverlayAccessibility() {
  const top = getActiveOverlay();
  for (const root of [q('hdr'), document.querySelector('main'), document.querySelector('nav'), q('fab')]) if (root) root.inert = !!top;
  for (const root of document.querySelectorAll('#drawer, .modal-ov, #lightbox, #pin-screen')) root.inert = !!top && root !== top;
  if (top && !top.contains(document.activeElement)) {
    const back = lastSheetFocus?.isConnected && top.contains(lastSheetFocus) && !lastSheetFocus.closest('[inert]') && lastSheetFocus.getClientRects().length ? lastSheetFocus : null;
    (back || top.querySelector('input:not([type=hidden]), button:not([disabled]), [tabindex="0"]'))?.focus({ preventScroll: true });
  }
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Tab') return;
  const modal = getActiveOverlay();
  if (!modal) return;
  const focusable = [...modal.querySelectorAll('button:not([disabled]), input:not([type=hidden]), select, textarea, a[href], [tabindex="0"]')].filter(el => el.getClientRects().length && !el.closest('[inert]'));
  const first = focusable[0], last = focusable.at(-1);
  if (e.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) { e.preventDefault(); last?.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) { e.preventDefault(); first?.focus(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
  } else {
    if (hasPin && hiddenAt && Date.now() - hiddenAt > 60000 && !activeSaves.size) {
      showPinScreen('unlock');
      syncOverlayAccessibility();
    } else if (hiddenAt && Date.now() - hiddenAt > 30000 && !activeSaves.size && !overlays.length) {
      loadAll().then(refreshCurrent).catch(err => console.warn('Wake refresh error:', err));
    }
    // Never clear an in-flight save just because the app became visible.
    syncOverlayAccessibility();

  }
});
// `guard` (optional): returns true while the sheet holds unsaved changes; dismissing it then asks first
function openOverlay(hide, after, guard) {
  const previous = overlayTrigger || document.activeElement;
  document.documentElement.classList.add('modal-open');   // page behind stays still while a sheet is up
  overlays.push({ guard, hide: () => {
    hide(); syncOverlayAccessibility();
    if (!overlays.length) document.documentElement.classList.remove('modal-open');
    const target = previous?.isConnected && previous.getClientRects().length && !previous.closest('[inert]') ? previous : q('fab');
    if (target?.getClientRects().length && !target.closest('[inert]')) target.focus({ preventScroll: true });
  }, after });
  queueMicrotask(syncOverlayAccessibility);
  const st = history.state || { tab: CT, ref: curRef, depth: 0 };
  history.pushState({ ...st, overlay: true, depth: (st.depth || 0) + 1 }, '');
}

// Close the top overlay from the UI; resolves once history has settled
function closeOverlay() {
  const o = overlays.pop();
  if (!o) return Promise.resolve();
  o.hide();
  if (reloadPending && !overlays.length) { reloadPending = false; loadAll().then(refreshCurrent); }
  if (!history.state?.overlay) { o.after?.(); return Promise.resolve(); }
  return new Promise(res => {
    let done = false;
    const finish = () => {
      if (done) return; done = true; clearTimeout(timer);
      const index = popWaiters.indexOf(finish); if (index >= 0) popWaiters.splice(index, 1);
      o.after?.(); syncOverlayAccessibility(); res();
    };
    // A slow phone: the Back has not arrived in time. Carry on; when it lands it only takes history back to the
    // page already shown (the entry keeps its real depth; it is never rewritten as the root).
    const timer = setTimeout(() => { if (!done) lateBacks++; finish(); }, 600);
    popWaiters.push(finish);
    history.back();
  });
}

// Close button, backdrop tap and Escape. A sheet with unsaved changes asks first; Back is handled in onPopState.
// Saving still closes with closeOverlay() directly, so a saved sheet never asks.
async function dismissOverlay() {
  const top = overlays.at(-1);
  if (top?.guard?.() && !await confirmDiscard()) return;
  if (overlays.at(-1) === top) return closeOverlay();
}
function confirmDiscard() {
  return askSheet({ title: 'Discard changes? – बदल सोडायचे?', message: 'Your changes are not saved yet.', cancel: null,
    actions: [{ label: 'Keep editing – संपादन सुरू ठेवा', value: false, style: 'btn-primary' },
              { label: 'Discard changes – बदल सोडा', value: true, style: 'btn-danger' }] }).then(v => v === true);
}
// Back has already left the sheet's history entry: put the same entry back, so the sheet and history still match, then ask
function keepSheetOnBack(top, st) {
  const base = st || { tab: CT, ref: curRef, depth: 0 };
  history.pushState({ ...base, overlay: true, depth: (base.depth || 0) + 1 }, '');
  if (q('pin-screen').classList.contains('active')) return;   // locked: the form simply stays
  confirmDiscard().then(ok => { if (ok && overlays.at(-1) === top) closeOverlay(); });
}

// Hide every overlay without touching history (the next go() replaces the entry)
function dropOverlays() {
  while (overlays.length) { const o = overlays.pop(); o.hide(); o.after?.(); }
}

let lateBacks = 0;              // Backs of sheets already closed, still to arrive (slow phones)
let homeUnwind = false, homeTimer = 0;
function onPopState(e) {
  if (popWaiters.length) { popWaiters.shift()(); return; }
  // A late Back of a sheet already closed: history has now caught up with the page shown; nothing else to do
  if (lateBacks > 0) { lateBacks--; return; }
  // Unwinding to Home: whatever entry this lands on becomes the root again, and Home stays shown
  if (homeUnwind) { homeUnwind = false; clearTimeout(homeTimer); settleHome(); return; }
  if (overlays.length) {
    const top = overlays.at(-1);
    if (top.guard?.()) { keepSheetOnBack(top, e.state); return; }
    overlays.pop(); top.hide(); top.after?.(); return;
  }
  const st = e.state;
  if (st?.overlay) { history.back(); return; }   // stale entry reached via Forward
  restorePage(st || { tab: 'home', ref: null });
}

function settleHome() {
  if (history.state?.tab !== 'home' || history.state?.depth || history.state?.overlay) history.replaceState({ tab: 'home', ref: null, depth: 0 }, '');
  if (CT !== 'home') go('home', { fromHistory: true });
}
function restorePage(st) {
  if (st.tab === 'evdetail' && st.ref)       showEvDetail(st.ref, { fromHistory: true });
  else if (st.tab === 'vendetail' && st.ref) showVenDetail(st.ref, { fromHistory: true });
  else go(st.tab || 'home', { fromHistory: true });
}

/* ── NAVIGATION ──────────────────────────────────── */
const TOP_TABS = ['home', 'events', 'expenses', 'vendors', 'summary'];

const PAGE_TITLE = {
  home: 'CaterDesk', events: 'Events – कार्यक्रम', expenses: 'Expenses – खर्च',
  vendors: 'Vendors – विक्रेते', summary: 'Reports – अहवाल'
};

// The floating button: recording an expense is one tap from almost everywhere
const FAB = {
  events:    { en: 'New event',   mr: 'नवीन कार्यक्रम', run: () => openEvModal() },
  evdetail:  { en: 'Add expense', mr: 'खर्च जोडा',      run: () => openExpModal(curRef) },
  expenses:  { en: 'Add expense', mr: 'खर्च जोडा',      run: () => openExpModal(F.expEv && F.expEv !== STOCK ? F.expEv : undefined) },
  vendors:   { en: 'Add vendor',  mr: 'विक्रेता जोडा',  run: () => F.venKind === 'con' ? openVenModal(null, 'vendor', { cat: 'Labour' }) : openVenModal() },
  vendetail: { en: 'Pay vendor',  mr: 'देयक द्या',      run: () => openVPayModal(curRef) }
};

function go(id, { ref = null, fromHistory = false } = {}) {
  const changed = id !== CT || ref !== curRef;

  if (!fromHistory && changed) {
    const st = history.state || { depth: 0 };
    const depth = st.depth || 0;
    if (id === 'home' && depth > 0) {
      // Home is the root: unwind to it so Back from Home exits, like a native app. Home shows now (and is remembered)
      // without waiting for history; if the unwinding lands nowhere (depth miscounted), the entry is made the root.
      dropOverlays();
      homeUnwind = true; clearTimeout(homeTimer);
      homeTimer = setTimeout(() => { if (homeUnwind) { homeUnwind = false; settleHome(); } }, 700);
      go('home', { fromHistory: true });
      // Late Backs still on their way take history part of the way; unwinding the rest must not go past the start
      const steps = depth - lateBacks;
      if (steps > 0) history.go(-steps);
      return;
    }
    const entry = { tab: id, ref };
    const tabToTab = TOP_TABS.includes(id) && TOP_TABS.includes(CT) && CT !== 'home';
    if (st.overlay || tabToTab) history.replaceState({ ...entry, depth }, '');
    else history.pushState({ ...entry, depth: depth + 1 }, '');
  }

  document.querySelectorAll('.tab, .nav-it').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-it').forEach(el => el.removeAttribute('aria-current'));
  q('tab-' + id)?.classList.add('active');
  // Detail pages keep their parent tab selected
  const navId = id === 'evdetail' ? 'events' : id === 'vendetail' ? 'vendors' : id;
  q('n-' + navId)?.classList.add('active');
  q('n-' + navId)?.setAttribute('aria-current', 'page');

  const fab = FAB[id];
  q('fab').hidden = !fab;
  if (fab) q('fab-label').innerHTML = tr(fab.en, fab.mr);

  CT = id;
  curRef = ref;
  writePref('ffv2_last', { tab: id, ref, at: Date.now() });
  setHeader();
  renderPage(id);
  if (changed) window.scrollTo(0, 0);
}

function setHeader() {
  const detail = CT === 'evdetail' || CT === 'vendetail';
  const rec = CT === 'evdetail' ? D.events.find(e => e.id === curRef)
            : CT === 'vendetail' ? D.vendors.find(v => v.id === curRef) : null;
  const txt = q('hdr-text');
  // Names are user content — never split by the language filter
  txt.toggleAttribute('data-nl', detail);
  q('hdr').classList.toggle('on-detail', detail);
  txt.textContent = detail ? (rec?.name || '') : PAGE_TITLE[CT];
  q('hdr-back').hidden = !detail;
  q('hdr-edit').hidden = !detail;
  q('hdr-delete').hidden = !detail;
}

function goBack(fallback) {
  if ((history.state?.depth || 0) > 0 && !history.state.overlay) history.back();
  else go(fallback);
}

// expense id → amount still unpaid on that credit purchase (recomputed on every render)
let CREDIT_LEFT = new Map();
function refreshCredit() {
  CREDIT_LEFT = new Map(unpaidCredit(D.expenses, D.vPays).map(u => [u.x.id, u.left]));
}

function renderPage(id) {
  refreshCredit();
  if (id === 'home')     rHome();
  if (id === 'events')   rEvents();
  if (id === 'expenses') rExp();
  if (id === 'vendors')  rVen();
  if (id === 'summary')  rSummary();
}

// Re-render whatever is on screen after data changes
function refreshCurrent() {
  refreshCredit();
  if (CT === 'evdetail')  { showEvDetail(curRef, { fromHistory: true }); return; }
  if (CT === 'vendetail') { showVenDetail(curRef, { fromHistory: true }); return; }
  renderPage(CT);
}

function renderPeriodSegs() {
  document.querySelectorAll('[data-period-seg]').forEach(seg => {
    seg.innerHTML = Object.entries(PERIOD_SHORT).map(([k, label]) =>
      `<button type="button" data-action="period" data-id="${k}" aria-pressed="${k === period}" aria-label="${esc(PERIODS[k].split(' – ')[0])}">${trPair(label)}</button>`).join('');
  });
}

function periodLabel() {
  const [en, mr] = PERIODS[period].split(' – ');
  return { en, mr };
}

/* 5.3.0 Today (owner-approved Home = today's work): today's and tomorrow's events first, each with what is still
   open (vendor orders to confirm, no labour list yet, client balance to collect), from the saved records only. With
   none, the next upcoming event. The to-do cards (deliveries, bills to finish, vendors to pay, costs) follow it, and
   the money overview moves below them. Nothing is calculated here that the event screen doesn't already show. */
function todayCard() {
  const t = today(), tm = addDays(t, 1);
  const on = (ev, d) => ev.date === d || eventServices(ev).services.some(s => s.date === d);
  const when = ev => on(ev, t) ? 'today' : on(ev, tm) ? 'tomorrow' : '';
  const soon = D.events.map(ev => ({ ev, w: when(ev) })).filter(r => r.w)
    .sort((a, b) => (a.w === b.w ? 0 : a.w === 'today' ? -1 : 1) || (a.ev.time || '').localeCompare(b.ev.time || ''));
  const head = `<div class="sec"><span class="sec-title">${tr(`Today – ${esc(fmtDate(t))}`, `आज – ${esc(fmtDate(t))}`)}</span>${soon.length ? `<span class="meta">${soon.length}</span>` : ''}</div>`;
  if (!soon.length) {
    const next = D.events.filter(e => e.date > tm).sort((a, b) => a.date.localeCompare(b.date))[0];
    return head + `<div class="card list" id="today-list">${next ? `
      <div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(next.id)}">
        <div class="row-ic">${icon('calendar', 18)}</div>
        <div class="row-body"><div class="title-sm trunc">${tr('No events today or tomorrow', 'आज-उद्या कार्यक्रम नाही')}</div>
          <div class="meta trunc"><span class="t-in">${tr('Next', 'पुढील')}</span>: <span data-nl>${esc(next.name)}</span> · ${esc(fmtDate(next.date))}</div></div>
        ${icon('chevron', 18)}
      </div>` : `<div class="row"><div class="row-body"><div class="meta">${tr('No upcoming events', 'आगामी कार्यक्रम नाहीत')}</div></div></div>`}</div>`;
  }
  return head + `<div class="card list" id="today-list">${soon.map(({ ev, w }) => {
    const toConfirm = (ev.orders || []).filter(o => UNCONFIRMED.includes(o.status)).length;
    const noLabour = !ev.outsourced && !(ev.labour?.rows || []).length && !slOf(ev).length;
    const collect = Math.max(0, clientDue(ev) - calcEventReceived(ev.id, D.cPays));
    // Every meal of that day in order (breakfast, lunch, high tea, dinner, late night), each with its own guests
    const day = w === 'today' ? t : tm, guests = eventGuests(ev);
    const meals = eventServices(ev).services.filter(s => s.meal && s.main && (s.date || ev.date) === day)
      .map(s => `${MEALS[s.meal]}${s.guests ? ' ' + s.guests : ''}`).join(' · ');
    const chips = [
      toConfirm ? `<span class="due">${tr(`${toConfirm} order${toConfirm > 1 ? 's' : ''} to confirm`, `${toConfirm} ऑर्डर पक्की करायची`)}</span>` : '',
      noLabour ? `<span class="due">${tr('No labour list', 'मजूर यादी नाही')}</span>` : '',
      collect > 0 ? `<span>${tr(`${fmtCurrency(collect)} to collect`, `${fmtCurrency(collect)} येणे`)}</span>` : ''
    ].filter(Boolean);
    return `<div class="row today-ev" role="button" tabindex="0" data-action="evdetail" data-id="${esc(ev.id)}">
      <div class="row-body">
        <div class="title-sm trunc">${w === 'today' ? tr('Today', 'आज') : tr('Tomorrow', 'उद्या')} · <span data-nl>${esc(ev.name)}</span></div>
        ${meals ? `<div class="meta today-meals">${esc(meals)}</div>` : ''}
        <div class="meta trunc">${[!meals && guests ? tr(`${guests} guests`, `${guests} पाहुणे`) : '', ev.venue ? `<span data-nl>${esc(ev.venue)}</span>` : ''].filter(Boolean).join(' · ')}</div>
        <div class="today-open">${chips.length ? chips.join(' · ') : `<span class="pos">${tr('Nothing pending', 'काही बाकी नाही')}</span>`}</div>
      </div>
      ${icon('chevron', 18)}
    </div>`;
  }).join('')}</div>`;
}

/* Pending work (5.6.0): one compact list under Today, one row per kind, each opening the first event concerned */
const PENDING_IC = { cooks: 'users', orders: 'message', labour: 'users', labourcheck: 'users', recon: 'check' };
function pendingCard() {
  const items = pendingWork(D.events, D.expenses);
  if (!items.length) return '';
  return `<div class="sec"><span class="sec-title">${tr('Pending work', 'बाकी कामे')}</span></div>
    <div class="card list" id="pending-list">${items.map(it => `
      <div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(it.evIds[0])}" data-pending="${it.kind}">
        <div class="row-ic">${icon(PENDING_IC[it.kind] || 'clipboard', 18)}</div>
        <div class="row-body"><div class="title-sm">${tr(esc(it.en), esc(it.mr))}</div>
          <div class="meta trunc"><span data-nl>${esc(it.names.slice(0, 2).join(', '))}</span>${it.names.length > 2 ? ` +${it.names.length - 2}` : ''}</div></div>
        ${icon('chevron', 18)}
      </div>`).join('')}</div>`;
}

/* ── HOME ────────────────────────────────────────── */
function rHome() {
  q('today').innerHTML = whatsNewCard() + todayCard() + labourReadyCard() + pendingCard();
  renderPeriodSegs();
  const P = sliceByPeriod(D, period);
  // Contribution, margin and what is still owed: events with a bill only (billingSplit). Costs of events without a
  // bill are shown apart as awaiting billing; their advances stay in Received.
  const bs = billingSplit(P.events, P.expenses, P.cPays);
  const tb = bs.billP / 100, te = bs.expP / 100, rc = bs.recP / 100, profit = bs.contribP / 100;
  const done = reconciledIds(P.events, P.expenses);
  const provisional = P.events.filter(e => !done.has(e.id)).length;
  const noBill = bs.unbilled;
  const pending = bs.pendingP / 100;
  const margin  = bs.margin ?? 0;
  /* 6.3.2 (second review): billed events with no cost recorded yet (upcoming or past) make the period's contribution
     look better than it is. The figures are unchanged; the margin is shown as unknown when no billed event has a cost
     yet, and as "so far" when some have none. */
  const costless = costlessIds(P.events, P.expenses), billedN = P.events.filter(billSet).length;
  const marginEn = !costless.size ? `${margin}% margin` : costless.size >= billedN ? 'margin not known until costs are in' : `${margin}% margin so far (${costless.size} with no costs yet)`;
  const marginMr = !costless.size ? `${margin}% मार्जिन` : costless.size >= billedN ? 'खर्च नोंदवेपर्यंत मार्जिन माहीत नाही' : `आतापर्यंत ${margin}% मार्जिन (${costless.size} खर्चाशिवाय)`;
  const collected = bs.dueP > 0 ? Math.min(100, (bs.recP - bs.advP) / bs.dueP * 100) : 0;
  const pl = periodLabel();

  q('kpi').innerHTML = `
    <div class="card hero">
      <div class="label">${tr(`Event contribution · ${pl.en}`, `कार्यक्रम योगदान · ${pl.mr}`)}</div>
      <div class="amt-xl ${costless.size ? 'muted' : profit < 0 ? 'neg' : ''}" style="margin-top:4px"${costless.size ? ` data-costless="${costless.size}"` : ''}>${fmtCurrency(profit)}</div>
      <div class="hero-sub">${P.events.length ? tr(
        `${marginEn} on ${fmtCurrency(tb)} billed · ${P.events.length} event${P.events.length > 1 ? 's' : ''}${provisional ? ` · ${provisional} provisional` : ''}${noBill ? ` · ${noBill} without a bill yet` : ''}`,
        `${fmtCurrency(tb)} बिलावर ${marginMr} · ${P.events.length} कार्यक्रम${provisional ? ` · ${provisional} अंदाजे` : ''}${noBill ? ` · ${noBill} बिलाशिवाय` : ''}`)
        : tr('No events in this period', 'या कालावधीत कार्यक्रम नाहीत')}</div>
      <div class="metrics lines">
        <div class="metric"><div class="label">Received – मिळाले</div><div class="amt-md pos">${fmtCurrency(rc)}</div></div>
        <div class="metric"><div class="label">Pending – बाकी</div><div class="amt-md ${pending > 0 ? 'due' : 'muted'}">${fmtCurrency(pending)}</div></div>
        <div class="metric"><div class="label">Expenses – खर्च</div><div class="amt-md">${fmtCurrency(te)}</div></div>
      </div>
      ${noBill ? `<div class="meta" id="kpi-awaiting" style="margin-top:var(--s2)">${tr(`${fmtCurrency(bs.awaitP / 100)} of costs and ${fmtCurrency(bs.advP / 100)} received are on ${noBill} event${noBill > 1 ? 's' : ''} without a bill yet: not in contribution or pending until the bill is set.`, `बिल नसलेल्या ${noBill} कार्यक्रमांचा खर्च ${fmtCurrency(bs.awaitP / 100)} योगदानात नाही.`)}</div>` : ''}
      <div class="prog" style="margin-top:var(--s4)" aria-label="Collected ${Math.round(collected)}%"><span style="width:${collected}%"></span></div>
      <div class="meta" style="margin-top:6px">${tr(`${Math.round(collected)}% of billing collected`, `बिलाच्या ${Math.round(collected)}% वसुली`)}</div>
    </div>
  `;

  q('kpi').insertAdjacentHTML('beforeend', cashCard());

  // Nudges: events with no costs recorded, and an overdue backup
  const missing = eventsMissingCosts(D.events, D.expenses);
  const backupDays = lastExport ? daysSince(localDay(lastExport)) : null;
  const needBackup = D.events.length && (backupDays === null || backupDays >= 7);
  q('nudges').innerHTML = deliveriesCard() + draftsCard() + payVendorsCard() + checkCostsCard() +
    (missing.length ? `
      <div class="sec"><span class="sec-title">Record costs – खर्च नोंदवा</span><span class="meta">${missing.length}</span></div>
      <div class="card">
        <div class="note alert"><span class="note-ic">${icon('receipt', 16)}</span>
          <div>${tr('These events have no expenses yet, so their contribution is overstated.', 'या कार्यक्रमांचा खर्च नोंदवलेला नाही, त्यामुळे योगदान जास्त दिसते.')}</div></div>
        <div class="list">${missing.slice(0, 5).map(e => `
          <div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(e.id)}">
            <div class="row-body"><div class="title-sm trunc" data-nl>${esc(e.name)}</div><div class="meta">${fmtDate(e.date)}</div></div>
            <button type="button" class="btn-sm" data-action="open-exp" data-id="${esc(e.id)}">${icon('plus', 16)}${tr('Expense', 'खर्च')}</button>
          </div>`).join('')}</div>
      </div>` : '') +
    (needBackup ? `
      <div class="card" style="margin-top:var(--s3)">
        <div class="note warning" style="align-items:center"><span class="note-ic">${icon('download', 16)}</span>
          <div class="note-text">${backupDays === null
            ? tr('You have never backed up. If this phone is lost, your data is gone.', 'तुम्ही कधीही बॅकअप घेतलेला नाही.')
            : tr(`Last backup ${backupDays} days ago`, `शेवटचा बॅकअप ${backupDays} दिवसांपूर्वी`)}</div>
          <button type="button" class="btn-sm" data-action="export">${tr('Back up', 'बॅकअप')}</button></div>
      </div>` : '');

  // Insights (all time)
  const insights = generateInsights(D.events, D.cPays, D.expenses, D.vendors, D.vPays)
    .filter(i => i.icon !== 'receipt'); // the costs nudge above already says this
  q('insights-wrap').innerHTML = insights.length ? fold('insights', tr('Insights', 'माहिती'), String(insights.length), `
    <div data-nl>
      ${insights.map(i => `<div class="note ${i.type}">
        <span class="note-ic">${icon(i.icon, 16)}</span>
        <div>${tr(i.en, i.mr)}</div>
      </div>`).join('')}
    </div>`) : '';

  // Pending collections (all time) — overdue first, then upcoming
  const od = D.events
    .map(e => { const s = paymentSchedule(e, D.cPays); return { ...e, _p: s.outstanding, _late: s.overdue > 0, _due: s.dueNow, _od: s.overdue, _sched: s.scheduled }; })
    .filter(e => e._p > 0)
    .sort((a, b) => (b._late - a._late) || (b._p - a._p));
  // The total still to collect, beside the heading (the sum of the amounts listed below)
  const odTotal = od.reduce((s, e) => s + toPaise(e._p), 0) / 100;
  q('od-total').textContent = odTotal ? fmtCurrency(odTotal) : ''; q('od-total').hidden = !odTotal;

  q('od-list').innerHTML = od.length ? `<div class="card list">${od.map(e => `
    <div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(e.id)}">
      <div class="row-body">
        <div class="title-sm trunc" data-nl>${esc(e.name)}</div>
        <div class="meta trunc">${fmtDate(e.date)} · <span data-nl>${esc(e.venue)}</span></div>
      </div>
      <div class="row-end">
        <div class="amt-sm ${e._late ? 'neg' : 'due'}">${fmtCurrency(e._p)}</div>
        ${e._sched
          ? (e._late ? `<span class="chip neg">${tr(`Overdue ${fmtCurrency(e._od)}`, `थकीत ${fmtCurrency(e._od)}`)}</span>`
            : e._due > 0 ? `<span class="chip due">${tr(`Due now ${fmtCurrency(e._due)}`, `आता देय ${fmtCurrency(e._due)}`)}</span>`
            : `<span class="chip">${tr('On schedule', 'वेळापत्रकानुसार')}</span>`)
          : e._late
          ? `<span class="chip neg">${tr(`Overdue ${daysSince(e.date)}d`, `${daysSince(e.date)} दिवस थकीत`)}</span>`
          : `<span class="chip">${tr('Upcoming', 'आगामी')}</span>`}
      </div>
    </div>`).join('')}</div>`
    : `<div class="card">${emptyState({ ic: 'check', tone: 'pos', compact: true, text: 'All payments collected – सर्व वसुली झाली' })}</div>`;
}

// Money in and out over the next 30 days: client balances for events up to 30 days ahead
// (and overdue ones), against credit due within 30 days or with no pay-by date
function cashCard() {
  const limit = addDays(today(), 30);
  const collect = D.events.filter(e => e.date <= limit)
    .reduce((s, e) => s + Math.max(0, clientDue(e) - calcEventReceived(e.id, D.cPays)), 0);
  const pay = pendingCredit().filter(u => !u.x.dueDate || u.x.dueDate <= limit).reduce((s, u) => s + u.left, 0);
  if (!collect && !pay) return '';
  const net = collect - pay;
  return `<div class="card pad" id="cash-30">
    <div class="label">${tr('Next 30 days', 'पुढील ३० दिवस')}</div>
    <div class="metrics lines" style="margin:var(--s2) 0 0;padding:0;border:0">
      <div class="metric"><div class="label">To collect – येणे</div><div class="amt-md pos">${fmtCurrency(collect)}</div></div>
      <div class="metric"><div class="label">To pay – देणे</div><div class="amt-md due">${fmtCurrency(pay)}</div></div>
      <div class="metric"><div class="label">Net – शिल्लक</div><div class="amt-md ${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : ''}${fmtCurrency(net)}</div></div>
    </div></div>`;
}

// All unpaid credit, most urgent first: by pay-by date (overdue first), then undated, oldest purchase first
function pendingCredit() {
  return unpaidCredit(D.expenses, D.vPays).sort((a, b) =>
    (a.x.dueDate || '9999').localeCompare(b.x.dueDate || '9999') || (a.x.date || '').localeCompare(b.x.date || ''));
}

// The same, one row per bill: a shared bill's parts are one bill, owed once
function pendingBills() {
  return unpaidBills(D.expenses, D.vPays).sort((a, b) =>
    (a.x.dueDate || '9999').localeCompare(b.x.dueDate || '9999') || (a.x.date || '').localeCompare(b.x.date || ''));
}
// Where a bill went: its event, "Common stock", or "3 events"
function billWhere(b) {
  if (b.parts.length === 1) { const x = b.parts[0], ev = D.events.find(e => e.id === x.evId);
    return ev ? `<span data-nl>${esc(ev.name)}</span>` : x.stock ? tr('Common stock', 'साठा') : ''; }
  const evs = new Set(b.parts.filter(x => x.evId).map(x => x.evId)).size, stock = b.parts.some(x => x.stock);
  return tr(`${evs} event${evs === 1 ? '' : 's'}${stock ? ' + stock' : ''}`, `${evs} कार्यक्रम${stock ? ' + साठा' : ''}`);
}

// "4 vendors, 1 person" — who the unpaid credit is owed to
function payeeCount(items) {
  const ids = [...new Set(items.map(u => u.x.venId))];
  const people = ids.filter(id => isPerson(D.vendors.find(v => v.id === id))).length;
  const vendors = ids.length - people;
  return [vendors ? `${vendors} vendor${vendors > 1 ? 's' : ''}` : '', people ? `${people} ${people > 1 ? 'people' : 'person'}` : ''].filter(Boolean).join(', ');
}

// Expenses tab, top: everything still owed to vendors and lenders, each with a one-tap Pay
function toPayCard(evId = '') {
  // For one event: its own share of each bill. Otherwise: each bill once, whatever events it covers.
  const items = evId ? pendingCredit().filter(u => u.x.evId === evId).map(u => ({ ...u, key: billKeyOf(u.x), parts: [u.x] })) : pendingBills();
  if (!items.length) return '';
  const total = items.reduce((s, u) => s + u.left, 0);
  return `
    <div class="sec"><span class="sec-title">To pay – देणे बाकी</span>
      <span class="sec-amt due">${fmtCurrency(total)}<small>${tr(payeeCount(items), `${new Set(items.map(u => u.x.venId)).size} जणांना`)}</small></span></div>
    <div class="card list" id="to-pay-list">${items.map(b => {
      const { x, left } = b, ven = D.vendors.find(v => v.id === x.venId), where = billWhere(b);
      return `<div class="row" role="button" tabindex="0" data-action="edit-exp" data-id="${esc(x.id)}">
        <div class="avatar" data-nl style="width:36px;height:36px;font-size:13px">${esc(initials(ven?.name))}</div>
        <div class="row-body">
          <div class="title-sm trunc" data-nl>${esc(ven?.name || '—')}</div>
          <div class="meta trunc">${esc(short(x.head || x.cat))}${x.billNo ? ` · #${esc(x.billNo)}` : ''}${where ? ` · ${where}` : ''} · ${fmtDate(x.date)}</div>
        </div>
        <div class="row-end"><div class="amt-sm">${fmtCurrency(left)}</div>${creditChip(x)}</div>
        <button type="button" class="btn-sm" data-action="open-vpay" data-id="${esc(x.venId)}" data-bill="${esc(b.key)}">${tr('Pay', 'द्या')}</button>
      </div>`;
    }).join('')}</div>`;
}

// Home: credit due within a week (or overdue), plus a link to everything still owed
function payVendorsCard() {
  const all = pendingBills();
  if (!all.length) return '';
  const due = all.filter(u => u.x.dueDate && daysUntil(u.x.dueDate) <= 7);
  const total = all.reduce((s, u) => s + u.left, 0);
  const more = all.length - due.length;
  const seeAll = more ? `<div class="row" role="button" tabindex="0" data-action="go" data-id="expenses" style="min-height:48px">
      <div class="row-body title-sm">${all.length === 1 ? tr('See 1 bill to pay', '१ देणे पाहा') : tr(`See all ${all.length} to pay`, `सर्व ${all.length} देणी पाहा`)}</div>${icon('chevron', 18)}</div>` : '';
  return `
    <div class="sec"><span class="sec-title">Pay vendors – विक्रेत्यांना द्या</span><span class="sec-amt due">${fmtCurrency(total)}</span></div>
    <div class="card list">${due.map(({ x, left }) => {
      const ven = D.vendors.find(v => v.id === x.venId);
      return `<div class="row" role="button" tabindex="0" data-action="vendetail" data-id="${esc(x.venId)}">
        <div class="avatar" data-nl style="width:36px;height:36px;font-size:13px">${esc(initials(ven?.name))}</div>
        <div class="row-body">
          <div class="title-sm trunc" data-nl>${esc(ven?.name || '—')}</div>
          <div class="meta trunc">${esc(x.head || x.cat)} · ${fmtDate(x.date)}</div>
        </div>
        <div class="row-end"><div class="amt-sm">${fmtCurrency(left)}</div>${creditChip(x)}</div>
      </div>`;
    }).join('')}${seeAll}</div>`;
}

// Bills snapped earlier that still need an amount — shown on Home and Expenses
function draftsCard() {
  if (!D.drafts.length) return '';
  return `
    <div class="sec"><span class="sec-title">Bills to fill in – बिल भरा</span><span class="meta">${D.drafts.length}</span></div>
    <div class="card list">${D.drafts.map(d => {
      const ev = D.events.find(e => e.id === d.evId);
      return `<div class="row" role="button" tabindex="0" data-action="fill-draft" data-id="${esc(d.id)}">
        <div class="row-ic" style="background:var(--due-soft);color:var(--due)">${icon('camera', 18)}</div>
        <div class="row-body">
          <div class="title-sm">${tr('Bill photo', 'बिल फोटो')}${(d.billIds || []).length > 1 ? ` ×${d.billIds.length}` : ''}</div>
          <div class="meta trunc">${fmtDate(d.date)}${ev ? ` · <span data-nl>${esc(ev.name)}</span>` : ''}</div>
        </div>
        <span class="btn-sm">${tr('Fill in', 'भरा')}</span>
      </div>`;
    }).join('')}</div>`;
}

/* ── EVENTS ──────────────────────────────────────── */
function eventStatus(ev) {
  const { received: rec, pending: pend } = calcEventPL(ev, D.cPays, D.expenses);
  const noCosts = isOverdue(ev) && !ev.outsourced && !D.expenses.some(x => x.evId === ev.id);
  return { rec, pend, noCosts, overdue: paymentSchedule(ev, D.cPays).overdue > 0, noBill: !billSet(ev) };   // no bill yet: not "paid" (a bill waived to ₹0 at settlement is a known bill)
}

function eventCard(ev) {
  const { received: rec, pending: pend, pctPaid: pct, budget, overBudget } = calcEventPL(ev, D.cPays, D.expenses);
  const st = eventStatus(ev);
  let chip;
  if (st.noBill)          chip = `<span class="chip">${tr((ev.quotes || []).some(q => q.status === 'sent') ? 'Quote sent' : 'No bill yet', 'बिल नाही')}</span>`;
  else if (pend <= 0)     chip = `<span class="chip pos">${tr('Paid', 'पूर्ण')}</span>`;
  else if (st.overdue)    chip = `<span class="chip neg">${tr('Overdue', 'थकीत')}</span>`;
  else if (rec > 0)       chip = `<span class="chip due">${tr('Partial', 'अंशतः')}</span>`;
  else                    chip = `<span class="chip">${tr('Unpaid', 'बाकी')}</span>`;

  return `<div class="card item" role="button" tabindex="0" data-action="evdetail" data-id="${esc(ev.id)}">
    <div class="item-top">
      <div style="min-width:0">
        <div class="title-sm trunc" data-nl>${esc(ev.name)}</div>
        <div class="meta trunc">${fmtDate(ev.date)} · <span data-nl>${esc(ev.venue)}</span>${ev.meals?.length ? ' · ' + esc(mealLabel(ev)) : ''} · ${esc(ev.type)}</div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
        ${chip}
        ${ev.outsourced ? `<span class="chip info">${tr('Outsourced', 'आउटसोर्स')}</span>` : ''}
        ${st.noCosts ? `<span class="chip neg">${tr('No costs', 'खर्च नाही')}</span>` : ''}
        ${budget && overBudget > 0 ? `<span class="chip neg">${tr('Over budget', 'बजेट ओलांडले')}</span>` : ''}
      </div>
    </div>
    <div class="item-foot">
      ${st.noBill ? (open => open.length > 1
          ? (t => `<div><div class="label">${tr(`${open.length} quote options`, `${open.length} पर्याय`)}</div><div class="amt-md">${fmtCurrency(Math.min(...t))} – ${fmtCurrency(Math.max(...t))}</div></div>`)(open.map(q => quoteTotal(q).grand))
          : open.length ? `<div><div class="label">${tr(`Quote v${open[0].v}`, `दरपत्रक v${open[0].v}`)}</div><div class="amt-md">${fmtCurrency(quoteTotal(open[0]).grand)}</div></div>`
          : `<div class="meta">${tr('Bill not set yet', 'बिल ठरले नाही')}</div>`)((ev.quotes || []).filter(q => q.status === 'sent' && !quoteSuperseded(ev, q)))
        : pend > 0
        ? `<div><div class="label">To collect – बाकी</div><div class="amt-md ${st.overdue ? 'neg' : 'due'}">${fmtCurrency(pend)}</div></div>`
        : `<div><div class="label">Collected – मिळाले</div><div class="amt-md pos">${fmtCurrency(rec)}</div></div>`}
      ${pend > 0 ? `<div class="meta">${tr(`${fmtCurrency(rec)} of ${fmtCurrency(clientDue(ev))}`, `${fmtCurrency(clientDue(ev))} पैकी ${fmtCurrency(rec)}`)}</div>` : ''}
    </div>
    ${st.noBill ? '' : `<div class="prog"><span style="width:${pct}%"></span></div>`}
  </div>`;
}

const EV_FILTERS = {
  all:     { label: 'All – सर्व',              test: () => true },
  collect: { label: 'To collect – बाकी',       test: s => s.pend > 0 },
  overdue: { label: 'Overdue – थकीत',          test: s => s.overdue },
  nocost:  { label: 'No costs – खर्च नाही',    test: s => s.noCosts },
  paid:    { label: 'Paid – पूर्ण',            test: s => s.pend <= 0 && !s.noBill }
};

function rEvents() {
  if (!D.events.length) {
    q('ev-filters').innerHTML = '';
    q('ev-list').innerHTML = emptyState({
      ic: 'calendar', text: 'No events yet – अजून कार्यक्रम नाही',
      action: `<button type="button" class="btn btn-primary" data-action="quick" data-id="event">${icon('plus', 18)}New event – नवीन कार्यक्रम</button>`
    });
    return;
  }
  const status = new Map(D.events.map(e => [e.id, eventStatus(e)]));
  q('ev-filters').innerHTML = Object.entries(EV_FILTERS).map(([k, f]) => {
    const n = D.events.filter(e => f.test(status.get(e.id))).length;
    if (k !== 'all' && !n) return '';
    return `<button type="button" class="f-chip" data-action="ev-filter" data-id="${k}" aria-pressed="${F.ev === k}">${trPair(f.label)}<span class="n">${n}</span></button>`;
  }).join('');

  const list = D.events.filter(e => EV_FILTERS[F.ev].test(status.get(e.id)) && matches(F.evQ, e.name, e.venue, e.type, e.mobile));
  if (!list.length) {
    q('ev-list').innerHTML = emptyState({ ic: 'search', text: 'No matching events – काहीही सापडले नाही' });
    return;
  }
  const t = today();
  // Upcoming: nearest date first, so today's and tomorrow's events are at the top (owner, 5.1.2; before, the furthest
  // date came first). Past: the most recent first.
  const upcoming = list.filter(e => e.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const past     = list.filter(e => e.date <  t).sort((a, b) => b.date.localeCompare(a.date));
  q('ev-list').innerHTML =
    (upcoming.length ? `<div class="sec"><span class="sec-title">Upcoming – आगामी</span><span class="meta">${upcoming.length}</span></div>${upcoming.map(eventCard).join('')}` : '') +
    (past.length     ? `<div class="sec"><span class="sec-title">Past – मागील</span><span class="meta">${past.length}</span></div>${past.map(eventCard).join('')}` : '');
}

/* ── EVENT DETAIL ────────────────────────────────── */
// Per-plate figures and budget progress for an event; a nudge to add them if missing
function costingBlock(pl, noCosts) {
  const plate = pl.guests ? `
    <div class="metrics lines" style="margin:0;padding:0;border:0">
      <div class="metric"><div class="label">${tr(`Bill/plate · ${pl.plates}`, `बिल/ताट · ${pl.plates}`)}</div><div class="amt-md">${fmtCurrency(pl.billPerPlate)}</div></div>
      <div class="metric"><div class="label">Cost/plate – खर्च/ताट</div><div class="amt-md">${fmtCurrency(pl.costPerPlate)}</div></div>
      <div class="metric"><div class="label">Contribution / plate – योगदान / ताट</div><div class="amt-md ${noCosts ? 'muted' : pl.profitPerPlate >= 0 ? 'pos' : 'neg'}">${noCosts && !pl.expTotal ? '—' : fmtCurrency(pl.profitPerPlate)}</div></div>
    </div>` : '';
  const used = pl.budgetUsed || 0;
  const tone = used > 100 ? 'neg' : used >= 90 ? 'due' : 'pos';
  const budget = pl.budget ? `
    <div style="margin-top:var(--s4);padding-top:var(--s4);border-top:1px solid var(--line)">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:var(--s2)">
        <span class="label">${tr(`Budget ${fmtCurrency(pl.budget)}`, `बजेट ${fmtCurrency(pl.budget)}`)}</span>
        <span class="amt-sm ${tone}">${pl.overBudget > 0
          ? tr(`${fmtCurrency(pl.overBudget)} over`, `${fmtCurrency(pl.overBudget)} जास्त`)
          : tr(`${fmtCurrency(-pl.overBudget)} left`, `${fmtCurrency(-pl.overBudget)} शिल्लक`)}</span>
      </div>
      <div class="prog" style="margin-top:6px"><span style="width:${Math.min(100, used)}%;background:var(--${tone})"></span></div>
      <div class="meta" style="margin-top:4px">${tr(`${used}% of expected cost spent`, `अंदाजे खर्चाच्या ${used}% खर्च झाला`)}</div>
    </div>` : '';
  const ask = !pl.guests || !pl.budget ? `
    <button type="button" class="btn-sm" style="margin-top:var(--s3)" data-action="open-ev-edit">${icon('plus', 16)}${
      !pl.guests && !pl.budget ? tr('Add guests & budget', 'पाहुणे व बजेट जोडा')
      : !pl.guests ? tr('Add guest count', 'पाहुणे जोडा') : tr('Add budget', 'बजेट जोडा')}</button>` : '';
  if (!plate && !budget) return ask;
  return fold('plate', tr('Per plate and budget', 'प्रति ताट व बजेट'), pl.overBudget > 0 && pl.budget ? `<span class="neg">${tr('Over budget', 'बजेटपेक्षा जास्त')}</span>` : '', plate + budget + ask, 'fold-flat');
}

// Vendor page: items whose spend per plate has risen against this vendor's own past reconciled events.
// Spend per guest, not the vendor's unit rate: menu, quantity or service changes also move it.
function priceCheckCard(vn) {
  const rises = priceCreep(D.expenses, D.events).filter(r => r.venId === vn.id);
  if (!rises.length) return '';
  const phone = phoneDigits(vn.phone);
  return `<div class="sec"><span class="sec-title">Price check – दर तपासणी</span></div>
    <div class="card list" id="price-check">${rises.map(r => {
      const item = short(r.head);
      const msg = `Namaste! For ${item}, my recent bill (${evWhere(r.ev)}) came to ${fmtCurrency(r.latest)} per plate, against about ${fmtCurrency(r.avg)} per plate before. Has your rate changed? Thank you!`;
      return `<div class="row" style="min-height:52px">
        <div class="row-body"><div class="title-sm trunc">${esc(item)}</div>
          <div class="meta">${tr(`Spend ${fmtCurrency(r.latest)}/plate now · ${fmtCurrency(r.avg)} before (${r.n} event${r.n > 1 ? 's' : ''})`, `खर्च आता ${fmtCurrency(r.latest)}/ताट · आधी ${fmtCurrency(r.avg)}`)}</div></div>
        <div class="meta" style="font-variant-numeric:tabular-nums">↑ +${r.pct}%</div>
        ${phone ? `<a class="del-btn" data-action="ext" href="https://wa.me/${esc(phone)}?text=${esc(encodeURIComponent(msg))}" target="_blank" rel="noopener" aria-label="Discuss rate on WhatsApp">${icon('message', 16)}</a>` : ''}
      </div>`;
    }).join('')}</div>`;
}

/* Vendor's account as a WhatsApp message: totals, then each unpaid credit purchase.
   Opens WhatsApp with the text filled in; nothing is sent until you press send. */
function vendorDuesLink(vn, bal) {
  const items = pendingCredit().filter(u => u.x.venId === vn.id).map(({ x, left }) => {
    const ev = D.events.find(e => e.id === x.evId);
    return `• ${(x.head || x.cat || '').split(' – ')[0]}${ev ? ' – ' + evWhere(ev) : ` (${fmtDate(x.date)})`}: ${fmtCurrency(left)}`;
  });
  const msg = `Namaste! As per my records:\n`
    + `${isPerson(vn) ? 'Lent / paid for me' : 'Supplied'}: ${fmtCurrency(bal.supplied)}\nPaid: ${fmtCurrency(bal.paid)}\n` + (bal.credits ? `Credit notes: ${fmtCurrency(bal.credits)}\n` : '')
    + `Balance due to you: ${fmtCurrency(bal.balance)}\n`
    + (items.length ? `\nPending:\n${items.join('\n')}\n` : '')
    + `\nPlease check and confirm. Thank you!`;
  return `https://wa.me/${phoneDigits(vn.phone)}?text=${encodeURIComponent(msg)}`;
}

/* Payment receipt for the client on WhatsApp: this payment, then the event's account so far.
   Opens WhatsApp with the text filled in; nothing is sent until you press send. */
const payModeText = m => { const [en, mr] = String(m || 'Cash – रोख').split(' – '); return [esc(en), esc(mr || en)]; };
/* 6.8.5: messages to a client go in one language, chosen in the message sheet and remembered: English, Marathi, Hindi, or
   English and Marathi together (as before; still what an app shown in both languages starts with). They carry the
   caterer's own business name when it is saved, never the app's. The link itself holds the English words; the sheet
   writes the chosen language (MSG_BY: link → words in a language). */
const MSG_BY = new Map(), MSG_LANGS = [['both', 'English + मराठी'], ['en', 'English'], ['mr', 'मराठी'], ['hi', 'हिंदी']];
const msgLang = () => { const l = readPref('ffv2_msglang', ''); return MSG_LANGS.some(([k]) => k === l) ? l : { both: 'both', mr: 'mr', hi: 'hi', hd: 'hi' }[getLang()] || 'en'; };
const msgLink = (ev, words) => { const by = l => l === 'both' ? `${words.en}\n\n${words.mr}` : words[l] || words.en, href = `https://wa.me/${phoneDigits(ev.mobile)}?text=${encodeURIComponent(words.en)}`;
  if (MSG_BY.size > 500) MSG_BY.clear(); MSG_BY.set(new URL(href).href, by); return href; };
const signOff = () => { const n = getProfile().name; return n ? `\n${n}` : ''; };
const MODE_HI = { Cash: 'नकद', 'Bank Transfer': 'बैंक ट्रांसफर', Cheque: 'चेक', Card: 'कार्ड' };
function receiptLink(ev, p) {
  // "Paid so far" as of this payment, so a receipt for an older payment ignores later ones
  const received = receivedUpTo(p, D.cPays), left = Math.max(0, clientDue(ev) - received), gst = billSet(ev) && ev.gst?.amount;
  const [mEn, mMr] = String(p.mode || 'Cash – रोख').split(' – '), back = !!p.refund, amt = fmtCurrency(Math.abs(p.amt)), bill = fmtCurrency(clientDue(ev)), set = billSet(ev), sign = signOff();
  const make = (W, mode) => `${W.head}\n${W.got}: ${amt} ${W.on(fmtDate(p.date), mode)}${p.notes ? ' · ' + p.notes : ''}\n\n`
    + (gst ? `${W.bill}: ${fmtCurrency(ev.billing)}\nGST ${ev.gst.rate}%: ${fmtCurrency(gst)}\n` : '')
    + `${W.total}: ${set ? bill : W.later}\n${W.soFar}: ${fmtCurrency(received)}\n${!set ? W.advance : left ? `${W.left}: ${fmtCurrency(left)}` : W.done}\n\n${W.thanks}${sign}`;
  const at = `${ev.name} (${evWhere(ev)})`;
  return msgLink(ev, {
    en: make({ head: `Namaste! ${back ? 'Refund' : 'Payment'} receipt for ${at}`, got: back ? 'Given back' : 'Received', on: (d, m) => `on ${d} by ${m}`, bill: 'Bill', total: 'Total bill', later: 'to be confirmed', soFar: 'Paid so far', advance: 'Received as an advance; the balance follows once the bill is confirmed.', left: 'Balance', done: 'Fully paid – thank you!', thanks: 'Thank you!' }, mEn),
    mr: make({ head: `नमस्कार! ${at} – ${back ? 'परताव्याची' : 'देयकाची'} पावती`, got: back ? 'परत दिले' : 'मिळाले', on: (d, m) => `· ${d} · ${m}`, bill: 'बिल', total: 'एकूण बिल', later: 'अजून ठरायचे आहे', soFar: 'आतापर्यंत मिळाले', advance: 'आगाऊ रक्कम मिळाली; बिल ठरल्यावर बाकी कळवू.', left: 'बाकी', done: 'पूर्ण देयक मिळाले.', thanks: 'धन्यवाद!' }, mMr || mEn),
    hi: make({ head: `नमस्ते! ${at} – ${back ? 'वापसी की' : 'भुगतान की'} रसीद`, got: back ? 'वापस दिए' : 'मिले', on: (d, m) => `· ${d} · ${m}`, bill: 'बिल', total: 'कुल बिल', later: 'अभी तय होना है', soFar: 'अब तक मिले', advance: 'एडवांस मिला; बिल तय होने पर बाकी बताएंगे.', left: 'बाकी', done: 'पूरा भुगतान मिल गया.', thanks: 'धन्यवाद!' }, MODE_HI[mEn] || mEn) });
}

// Red (overdue) only when money is past its due date: by the payment plan if there is one, else after the event
function pendingOverdue(ev) { const s = paymentSchedule(ev, D.cPays); return s.scheduled ? s.overdue > 0 : isOverdue(ev); }
// Said when the GST on an accepted quote follows a changed bill (6.8.2)
const gstText = c => c.gst ? ` GST is now ${fmtCurrency(c.gst.amount)} (${c.gst.rate}% on ${fmtCurrency(c.gst.taxable)}).` : '';
// What a reminder may ask for: with a payment plan, only what is due now; without one, the balance once the event is over
function remindAmount(ev, pending) { const s = paymentSchedule(ev, D.cPays); return s.scheduled ? s.dueNow : pending; }
function reminderLink(ev, pending) {
  // With a schedule, ask only for what is due now (never the whole outstanding as if it were overdue)
  const s = paymentSchedule(ev, D.cPays);
  const plan = s.scheduled && s.dueNow > 0, amt = fmtCurrency(plan ? s.dueNow : pending), all = fmtCurrency(s.outstanding), at = `${ev.name} (${evWhere(ev)})`, biz = getProfile().name, sign = biz ? `\n${biz}` : '';
  return msgLink(ev, {
    en: `Namaste! A gentle reminder${biz ? ` from ${biz}` : ''}: ${amt} is ${plan ? `now due for ${at} as per the payment schedule (total balance ${all})` : `pending for ${at}`}. Kindly arrange the payment. Thank you!`,
    mr: plan ? `नमस्कार! ${at} साठी ठरलेल्या हप्त्यानुसार ${amt} आता देय आहे (एकूण बाकी ${all}). कृपया देयक करावे. धन्यवाद!${sign}` : `नमस्कार! ${at} साठी ${amt} बाकी आहे. कृपया देयक करावे. धन्यवाद!${sign}`,
    hi: plan ? `नमस्ते! ${at} के लिए तय किस्त के अनुसार ${amt} अब देना है (कुल बाकी ${all}). कृपया भुगतान करें. धन्यवाद!${sign}` : `नमस्ते! ${at} के लिए ${amt} बाकी है. कृपया भुगतान करें. धन्यवाद!${sign}` });
}

/* 11 Dec 2026 (owner: too many things on screen): what is needed only now and then sits in a fold, one tap away. A fold
   the owner opened stays open on every event until the app is closed. Anything that needs attention shows on its line. */
const openFolds = new Set();
const fold = (key, title, right, html, cls = 'card') => `<details class="fold ${cls}" data-fold-key="${key}"${openFolds.has(key) ? ' open' : ''}><summary><span class="title-sm">${title}</span>${right ? `<span class="meta">${right}</span>` : ''}${icon('chevron', 18)}</summary><div class="fold-in">${html}</div></details>`;
document.addEventListener('toggle', e => { const k = e.target.dataset?.foldKey; if (k) openFolds[e.target.open ? 'add' : 'delete'](k); }, true);
function eventTips(ev) {
  const html = logisticsCard(ev) + pastCard(ev) + costVsUsualCard(ev) + checklistCard(ev);
  if (!html) return '';
  const n = logisticsPrompts(ev, D.expenses).filter(p => !p.recorded).length + CHECKLIST.length;
  return fold('tips', tr('Cost checks and tips', 'खर्च तपासणी व सूचना'), n ? `<span class="due">${tr(`${n} to check`, `${n} तपासा`)}</span>` : '', html, 'fold-tips');
}

async function showEvDetail(id, { fromHistory = false } = {}) {
  const ev = D.events.find(e => e.id === id); if (!ev) return;
  refreshCredit();
  const pays = D.cPays.filter(p => p.evId === id).sort((a, b) => new Date(b.date) - new Date(a.date));
  const exps = D.expenses.filter(x => x.evId === id).sort((a, b) => new Date(b.date) - new Date(a.date));
  const plFull = calcEventPL(ev, D.cPays, D.expenses);
  const { received: rec, expTotal: exTot, pending: pend, profit, margin, pctPaid: pct } = plFull;
  const photos = await getPhotosForEvent(id);
  const phone = phoneDigits(ev.mobile);
  const noCosts = isOverdue(ev) && !ev.outsourced && !exps.length;
  /* 6.3.2 (CTO review of #129): no cost recorded yet (upcoming or past): the bill is not a 100% margin. The contribution
     shows as "before any costs" and the margin as unknown; the calculation itself is unchanged. */
  const costsNone = !ev.outsourced && !exps.some(x => !x.draft);
  const outVen = ev.outsourced ? D.vendors.find(v => v.id === ev.outVenId) : null;
  const menu = menuById(ev.menu);
  const recon = reconStatus(ev, D.expenses);

  q('tab-evdetail').innerHTML = `
    <div class="card pad">
      <div class="detail-name" data-nl>${esc(ev.name)}</div>
      <div class="facts">
        <span class="fact">${icon('calendar', 16)}${fmtDate(ev.date)}</span>
        <span class="fact" data-nl>${icon('pin', 16)}${esc(ev.venue)}${ev.locality ? `, ${esc(ev.locality)}` : ''}</span>
        ${ev.typeOther ? `<span class="chip" data-nl>${esc(ev.typeOther)}</span>` : `<span class="chip">${esc(ev.type)}</span>`}
        ${ev.venueType ? `<span class="chip" data-nl>${esc(venueTypeLabel(ev))}</span>` : ''}
        ${ev.meals?.length ? `<span class="chip">${esc(mealLabel(ev))}</span>` : ''}
        ${menu ? `<span class="chip info">${esc(menu.name)}</span>` : ''}
        ${ev.outsourced ? `<span class="chip info">${tr('Outsourced', 'आउटसोर्स')}${outVen ? ` · <span data-nl>${esc(outVen.name)}</span>` : ''}</span>` : ''}
        ${phone ? `<a class="fact" href="tel:+${esc(phone)}">${icon('phone', 16)}${esc(ev.mobile)}</a>` : ''}
      </div>
    </div>

    ${noCosts ? `<div class="card">
      <div class="note alert"><span class="note-ic">${icon('receipt', 16)}</span>
        <div>${tr('No expenses recorded yet — the contribution below is not real until you add them.', 'अजून खर्च नोंदवलेला नाही — खर्च जोडेपर्यंत खालील नफा खरा नाही.')}</div></div>
    </div>` : ''}

    <div class="card pad">
      <div class="metrics lines" style="margin:0;padding:0;border:0">
        <div class="metric"><div class="label">Bill – बिल</div>${billSet(ev) ? `<div class="amt-md">${fmtCurrency(ev.billing)}</div>${billFromText(ev)}` : `<div class="amt-md muted" id="ev-bill-unset">${tr('Not set', 'ठरले नाही')}</div>`}${ev.gst?.amount ? `<div class="meta" id="ev-gst">${billSet(ev) ? tr(`+ GST ${fmtCurrency(ev.gst.amount)}`, `+ जीएसटी ${fmtCurrency(ev.gst.amount)}`) : tr(`GST ${fmtCurrency(ev.gst.amount)} on record, not due until the bill is set`, `जीएसटी ${fmtCurrency(ev.gst.amount)} नोंद; बिल ठरल्यावर देय`)}</div>` : ''}</div>
        <div class="metric"><div class="label">Received – मिळाले</div><div class="amt-md pos">${fmtCurrency(rec)}</div></div>
        <div class="metric"><div class="label">Pending – बाकी</div><div class="amt-md ${pend > 0 ? (pendingOverdue(ev) ? 'neg' : 'due') : 'muted'}" id="ev-pending">${billSet(ev) ? fmtCurrency(Math.max(0, pend)) : '—'}</div></div>
      </div>
      ${rec > 0 ? `<div class="prog" style="margin-top:var(--s3)" aria-label="Collected ${pct}%"><span style="width:${pct}%"></span></div>
      <div class="meta" style="margin-top:6px" id="ev-collected">${tr(`${Math.round(pct)}% of ${ev.gst?.amount ? `${fmtCurrency(clientDue(ev))} (incl. GST)` : 'the bill'} collected`, `बिलाच्या ${Math.round(pct)}% वसुली`)}</div>` : ''}
      ${billSet(ev) && rec > clientDue(ev) && !settleDue(ev) ? `<div class="meta due" id="ev-over" style="margin-top:6px">${tr(`Received ${fmtCurrency(money(rec - clientDue(ev)))} more than the bill`, `बिलापेक्षा ${fmtCurrency(money(rec - clientDue(ev)))} जास्त मिळाले`)}</div>` : ''}
      ${mealPlanLine(ev)}
      ${scheduleBlock(ev)}
      ${quoteLine(ev)}
      ${settleLine(ev)}
      ${countLine(ev)}
      ${eventTools(ev)}
      <div class="metrics lines">
        <div class="metric"><div class="label">Expenses – खर्च</div><div class="amt-md">${fmtCurrency(exTot)}</div></div>
        <div class="metric"><div class="label">${contributionLabel(ev, recon)}</div>${billSet(ev) && costsNone ? `<div class="amt-md muted" data-no-costs>${fmtCurrency(profit)}</div><div class="meta">${tr('before any costs', 'खर्चाआधी')}</div>` : billSet(ev) ? `<div class="amt-md ${noCosts ? 'muted' : profit >= 0 ? 'pos' : 'neg'}">${fmtCurrency(profit)}</div>` : `<div class="amt-md muted" id="ev-contrib-unset">—</div><div class="meta">${tr('bill not set', 'बिल ठरले नाही')}</div>`}</div>
        <div class="metric"><div class="label">Margin – मार्जिन</div>${costsNone ? `<div class="amt-md muted" data-margin-unknown>—</div><div class="meta">${tr('once costs are in', 'खर्च नोंदल्यावर')}</div>` : `<div class="amt-md ${noCosts ? 'muted' : profit >= 0 ? 'pos' : 'neg'}">${ev.billing > 0 ? margin + '%' : '—'}</div>`}</div>
      </div>
      ${ev.outsourced ? '' : costingBlock(plFull, noCosts || costsNone)}
      ${phone ? `<div class="btn-row" style="margin-top:var(--s4)" id="ev-contact">
        <a class="btn btn-secondary" href="tel:+${esc(phone)}">${icon('phone', 18)}${tr('Call', 'कॉल')}</a>
        ${remindAmount(ev, pend) > 0
          ? `<a class="btn btn-wa" href="${esc(reminderLink(ev, pend))}" target="_blank" rel="noopener">${icon('message', 18)}${tr('Remind', 'आठवण')}</a>`
          : `<a class="btn btn-wa" href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener">${icon('message', 18)}WhatsApp</a>`}
      </div>` : ''}
    </div>

    ${reconCard(ev, recon)}

    ${eventTips(ev)}

    ${ev.notes ? `<div class="card pad"><div class="label">Notes – नोंदी</div><div class="notes-text" data-nl>${esc(ev.notes)}</div></div>` : ''}

    ${menuSection(ev)}
    ${extrasCard(ev)}
    ${menu && !MEAL_ORDER.some(m => ev.mealPlan?.[m]?.menu) ? `<details class="card pad"><summary class="label" style="cursor:pointer">${tr(`${esc(menu.name)} menu · ${menu.items.length} items`, `${esc(menu.name)} मेनू · ${menu.items.length}`)}</summary>
      <ul class="notes-text" data-nl style="margin:var(--s2) 0 0;padding-left:1.2em">${menu.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></details>` : ''}

    ${labourCard(ev)}

    <div class="sec"><span class="sec-title">Expenses – खर्च</span>
      <button type="button" class="btn-sm" data-action="open-exp" data-id="${esc(ev.id)}">${icon('plus', 16)}Add – जोडा</button></div>
    <div class="card list">
      ${rowsOrEmpty((rs => rs.length > 5 ? rs.slice(0, 4).join('') + fold('exps', tr(`${rs.length - 4} more`, `आणखी ${rs.length - 4}`), '', rs.slice(4).join(''), 'fold-flat') : rs.join(''))(exps.map(x => expenseRow(x, { showEvent: false }))) +
        (exps.length > 1 ? `<div class="row" style="min-height:48px"><div class="row-body title-sm">Total – एकूण</div><div class="amt-sm">${fmtCurrency(exTot)}</div></div>` : ''),
      'No expenses yet – खर्च नाही')}
    </div>

    <div class="sec"><span class="sec-title">Payments received – मिळालेली देयके</span>
      <button type="button" class="btn-sm" data-action="open-cpay" data-id="${esc(ev.id)}">${icon('plus', 16)}Add – जोडा</button></div>
    <div class="card list">
      ${rowsOrEmpty(pays.map(p => `<div class="row" role="button" tabindex="0" data-action="edit-cpay" data-id="${esc(p.id)}">
        <div class="row-ic" style="background:var(--${p.refund ? 'neg' : 'pos'}-soft);color:var(--${p.refund ? 'neg' : 'pos'})">${icon('wallet', 18)}</div>
        <div class="row-body">
          <div class="amt-sm ${p.refund ? 'neg' : 'pos'}">${fmtCurrency(p.amt)}</div>
          <div class="meta trunc">${p.refund ? tr('Refund', 'परतावा') + ' · ' : ''}${fmtDate(p.date)} · ${tr(...payModeText(p.mode))}${p.notes ? ` · <span data-nl>${esc(L(p.notes))}</span>` : ''}</div>
        </div>
        <a class="del-btn" data-action="ext" href="${esc(receiptLink(ev, p))}" target="_blank" rel="noopener" aria-label="Send receipt on WhatsApp" style="color:var(--pos)">${icon('message', 16)}</a>
        <button type="button" class="del-btn" data-action="delete" data-type="cPays" data-id="${esc(p.id)}" aria-label="Delete payment">${icon('trash', 16)}</button>
      </div>`).join(''), 'No payments yet – देयक नाही')}
    </div>

    <div class="sec"><span class="sec-title">Photos – फोटो</span><span class="meta">${photos.length || ''}</span></div>
    <div class="card pad">
      <div class="photo-strip">
        ${photos.map(p => `<img class="photo-thumb" src="${esc(p.data)}" loading="lazy" alt="Event photo" role="button" tabindex="0" data-action="lightbox" data-photoid="${esc(p.id)}" data-evid="${esc(id)}">`).join('')}
        <button type="button" class="photo-add" data-action="add-photo-cam" data-id="${esc(id)}">${icon('camera', 22)}<span class="t-en">Camera</span><span class="t-mr">कॅमेरा</span></button>
        <button type="button" class="photo-add" data-action="add-photo" data-id="${esc(id)}">${icon('image', 22)}<span class="t-en">Gallery</span><span class="t-mr">गॅलरी</span></button>
      </div>
    </div>
  `;

  q('tab-evdetail').dataset.evid = id;
  go('evdetail', { ref: id, fromHistory });
}

/* ── MEAL ────────────────────────────────────────── */
// Any mix of meals, always shown in the order of the day
const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', hightea: 'High tea', dinner: 'Dinner', latenight: 'Late night' };
// Up to two meals by name; more than that as a count (the meal table on the event lists them)
const mealLabel = ev => { const ms = Object.keys(MEALS).filter(m => (ev.meals || []).includes(m)); return ms.length > 2 ? `${ms.length} meals` : ms.map(m => MEALS[m]).join(' + '); };
const evMeals = () => [...q('ev-meals').querySelectorAll('[aria-pressed="true"]')].map(b => b.dataset.meal);
function setEvMeals(meals) {
  q('ev-meals').querySelectorAll('[data-meal]').forEach(b => b.setAttribute('aria-pressed', String(meals.includes(b.dataset.meal))));
}

/* ── LABOUR SHEET ────────────────────────────────── */
// Worker types are the Labour items (tips and the contractor's extras are not worker types)
const LAB_ROLES = () => EXPENSE_HEADS.Labour.filter(h => !/tips|contractor fee|other labour work/i.test(h));
/* Shift columns as on contractors' bills (लोडिंग, नाईट, सकाळी, सायंकाळी, लेट). Not every worker
   does every shift, so each worker type has its own headcount per shift, like the bill:
   Rojiya — Night 4, Morning 9, Evening 5 → 18 shifts × ₹600. */
const SHIFTS = { m: 'Morning – सकाळ', e: 'Evening – संध्याकाळ', n: 'Night – रात्र', f: 'Full day – पूर्ण दिवस',
                 l: 'Loading – लोडिंग', t: 'Late – लेट' };
/* Extra lines a contractor adds below the head count, each saved under the item it really is:
   travel/fare (गाडी भाडे), the mukadam's own fee (मुकादमगिरी), and small jobs such as
   ice-cream cutting (with your own note). count × rate, e.g. 11 people × ₹24 fare. */
const EXTRAS = {
  travel: { name: 'Travel – गाडी भाडे / प्रवास भत्ता', cat: 'Operations', head: 'Transport – वाहतूक' },
  fee:    { name: 'Mukadam fee – मुकादमगिरी', cat: 'Labour', head: 'Contractor Fee – मुकादमगिरी' },
  other:  { name: 'Other work – इतर काम', cat: 'Labour', head: 'Other Labour Work – इतर काम' }
};
let labRows = [];
const isExtra = r => r.kind === 'x';
const money = n => Math.round(n * 100) / 100;   // stored amounts keep at most two decimals

// Sheets saved before shift counts (one shift × count × shifts each) open as shift counts
function labRow(r) {
  if (isExtra(r) || r.counts) return { ...r, counts: r.counts && { ...r.counts } };
  const { count, shift, shifts, ...rest } = r;
  return { ...rest, counts: { [shift || 'f']: money((Number(count) || 0) * (Number(shifts) || 1)) } };
}
/* 5.4.1 (owner): cooking labour (cooks, roti, starters / farsan, sweets, Chinese and other specialists) comes per order,
   not per shift: e.g. 2 people for 2 Chinese items, paid a labour amount for the job plus transport. Such a line has
   `job: true`, `people`, `rate` (labour for the job) and `fare` (transport). Lines saved before keep their shifts; only a
   new line for these worker types starts "by order", and either can be switched. */
const JOB_LABOUR = ['Cook – स्वयंपाकी', 'Chinese Cook – चायनीज आचारी', 'Specialist Cook – स्पेशल आचारी', 'Roti Cook (Puri / Phulka) – पोळी आचारी',
  'Roti Labour – रोटी मजूर', 'Starter / Farsan Labour – स्टार्टर / फरसाण मजूर', 'Sweet Labour – मिठाई मजूर'];
const isJob = r => !isExtra(r) && r.job === true;
const heads = r => isJob(r) ? Number(r.people) || 0 : Object.values(r.counts || {}).reduce((s, n) => s + (Number(n) || 0), 0);
/* A cooking assignment (owner's requirements, 27 Nov): its meal, the dishes or work, when it is needed, the agreed
   charge (`rate`) and the final charge once known (`final`, which then counts instead), transport (`fare`) unless it is
   included in the charge (`fareIn`), and a note. With no charge yet it is an operational requirement only: no expense. */
const jobCharge = r => Number(r.final) > 0 ? Number(r.final) : Number(r.rate) || 0;
const jobFare = r => r.fareIn ? 0 : Number(r.fare) || 0;
const lineAmt = r => money(isExtra(r) ? Math.round(Number(r.count) || 0) * (Number(r.rate) || 0)
  : isJob(r) ? jobCharge(r) + jobFare(r) : heads(r) * (Number(r.rate) || 0));
const shiftList = r => Object.keys(SHIFTS).filter(k => Number(r.counts?.[k]) > 0).map(k => `${SHIFTS[k].split(' – ')[0]} ${r.counts[k]}`).join(' · ');
// A service's own label (e.g. "Dinner · 12 Dec") for an assignment tied to one of a meal's services
const jobSvcLabel = r => { const ev = D.events.find(e => (e.labour?.rows || []).some(x => x.id === r.id)) || labEvent(); const all = ev ? eventServices(ev).services : [];
  const s = all.find(x => x.id === r.svc); return s ? svcLabel(ev, s, all) : MEALS[r.meal] || ''; };
const jobWork = r => [...(r.dishes || []), r.items || ''].filter(Boolean).join(', ');
const jobWhat = r => [r.meal ? (r.svc ? jobSvcLabel(r) : MEALS[r.meal]) : '', jobWork(r), r.date || r.time ? [r.date ? fmtDate(r.date) : '', r.time ? fmtTime(r.time) : ''].filter(Boolean).join(' ') : ''].filter(Boolean).join(' · ');
const jobText = r => [heads(r) ? `${heads(r)} ${heads(r) === 1 ? 'person' : 'people'}` : '',
  jobCharge(r) ? `${Number(r.final) > 0 ? 'final' : 'agreed'} ${fmtCurrency(jobCharge(r))}${Number(r.final) > 0 && Number(r.rate) > 0 && Number(r.rate) !== Number(r.final) ? ` (agreed ${fmtCurrency(r.rate)})` : ''}` : 'charge not set',
  r.fareIn ? 'transport included' : Number(r.fare) > 0 ? `transport ${fmtCurrency(r.fare)}` : ''].filter(Boolean).join(' · ');
const stageChip = r => { const st = jobStage(r); return `<span class="chip${st === 'requested' ? '' : ' pos'}" data-stage="${st}">${tr(...JOB_STAGES[st])}</span>`; };
const lineText = r => isJob(r) ? `${jobText(r)}${lineAmt(r) ? ` = ${fmtCurrency(lineAmt(r))}` : ''}` : isExtra(r)
  ? `${r.count} × ${fmtCurrency(r.rate)} = ${fmtCurrency(lineAmt(r))}`
  : `${heads(r)} shift${heads(r) === 1 ? '' : 's'} × ${fmtCurrency(r.rate)} = ${fmtCurrency(lineAmt(r))}`;

// The rate you used last time for this worker type (or this extra), from earlier sheets
function lastLabourRate(role, extra) {
  for (const e of [...D.events].sort((a, b) => b.date.localeCompare(a.date)))
    for (const r of e.labour?.rows || [])
      if (r.rate && (extra ? isExtra(r) && r.extra === extra : !isExtra(r) && r.role === role)) return r.rate;
  return '';
}
const labName = r => isExtra(r) ? (r.label || short(EXTRAS[r.extra].name)) : short(r.role);

/* A line whose rate was cleared keeps its earlier expense (nothing is deleted for a blank rate): the card shows that
   amount and counts it, so the card never shows less than what the event's costs count (audit of #102, F-05) */
/* 5.1.0 (owner): each line has its own contractor, so a line is saved as one expense per worker type and contractor
   ("cat|head|contractor"). Sheets saved before used "cat|head" for the whole type; that key is still found. */
// v6.5.0 Stage 3: ONE authoritative expense-key function, the module's (each cooking assignment is its own expense)
const labBaseKey = LO.labBaseKey;
const labExpKey = LO.labExpKey;
const labExpId = (ids, r) => ids?.[labExpKey(r)] || (r.venId ? ids?.[labBaseKey(r)] : '') || '';
function labKept(ev, rows, r) {
  if (r.rate > 0 || ev.labour?.billTotal) return 0;
  const key = labExpKey(r), id = labExpId(ev.labour?.expIds, r);
  if (!id || rows.some(o => o.rate > 0 && labExpKey(o) === key) || rows.find(o => !(o.rate > 0) && labExpKey(o) === key) !== r) return 0;
  return Number(D.expenses.find(x => x.id === id)?.amt) || 0;
}
/* What this event's labour sheet owes one contractor (5.1.3): their sheet expenses on this event that are still unpaid,
   after payments and credit notes. `billed`: the sheet has saved at least one expense for them. */
function labDue(ev, venId) {
  const ids = new Set(Object.values(ev.labour?.expIds || {}));
  const mine = D.expenses.filter(x => ids.has(x.id) && x.venId === venId);
  const bills = unpaidBills(D.expenses, D.vPays).filter(b => b.venId === venId && b.parts.some(p => mine.some(x => x.id === p.id)));   // a shared bill: its whole amount left
  return { left: money(bills.reduce((s, b) => s + b.left, 0)), bills, billed: mine.length > 0 };
}
/* 6.7 Stage 1 (owner, 10 Dec 2026): Labour & cooks on the event page, made simpler. One "+ Add labour or cook"; one line
   that sums up what is pending (each kind once, opening the first of that kind); the work grouped by contractor (their
   planned shifts, workers, cooks and charges together, with one booking button and their dues) or by day. Display only:
   every button opens a screen that already saves (the labour sheet, the order sheet, a payment). Nothing here saves and
   no amount is worked out anew: lines, totals and dues are the same functions as before. */
let labOvBy = 'ven', labOvAdd = false;
function labLineRow(ev, rows, r, named = false) {
  return `
      <div class="row${isJob(r) ? ' lab-cook-row' : ''}" style="min-height:52px">
        <div class="row-ic">${icon(isExtra(r) ? (r.extra === 'travel' ? 'truck' : 'clipboard') : 'users', 18)}</div>
        <div class="row-body"><div class="title-sm trunc" data-nl>${esc(labName(r))}${r.venId && !named ? `<span class="meta" data-lab-ven> · ${esc(venName(r.venId))}</span>` : ''}</div>
          <div class="meta">${isJob(r) ? `${stageChip(r)} ${tr('By order', 'ऑर्डरप्रमाणे')} · ${esc([jobWhat(r), jobText(r)].filter(Boolean).join(' · '))}` : isExtra(r)
            ? `${r.count > 1 ? `${r.count} × ` : ''}${r.rate > 0 ? fmtCurrency(r.rate) : ''}`
            : `${esc(shiftList(r))}${Number(r.asked) > 0 ? ` · ${tr(`asked ${r.asked}`, `मागितले ${r.asked}`)}${shortBy(r) ? ` <span class="due" data-short>${tr(`${shortBy(r)} short`, `${shortBy(r)} कमी`)}</span>` : ''}` : ''} · ${r.rate > 0 ? `${fmtCurrency(r.rate)} ${tr('each', 'प्रत्येकी')}` : ''}`}${r.rate > 0 || isJob(r) ? '' : ` <span class="due" data-no-rate>${tr('Rate not set', 'दर नाही')}</span>${labKept(ev, rows, r) ? `<span class="meta" data-kept> · ${tr('earlier amount still counted', 'आधीची रक्कम धरली')}</span>` : ''}`}</div></div>
        <div class="amt-sm">${(isJob(r) ? lineAmt(r) > 0 : r.rate > 0) ? fmtCurrency(lineAmt(r)) : labKept(ev, rows, r) ? fmtCurrency(labKept(ev, rows, r)) : '–'}</div>
      </div>${isJob(r) ? `
      <div class="row-btns lab-cook-btns" data-lab-cook="${esc(r.id)}"><button type="button" class="btn-sm" data-action="cook-menu" data-id="${esc(r.id)}">${icon('message', 16)}${tr('Send menu', 'मेनू पाठवा')}</button></div>` : ''}`;
}
const LAB_VEN_ST = { 'not-sent': ['Booking not sent', 'बुकिंग पाठवली नाही', 'due'], untold: ['Changes not sent', 'बदल कळवले नाहीत', 'due'],
  awaiting: ['Waiting for reply', 'उत्तराची वाट', 'info'], partly: ['Partly confirmed', 'अंशतः पक्के', 'due'], ack: ['Change not accepted yet', 'बदल मान्य नाही', 'due'],
  'still-expected': ['Expects the old numbers', 'जुनी संख्या धरून', 'due'], review: ['Booking to check', 'बुकिंग तपासा', 'neg'] };
// The booking button's words follow the order's state; it always opens the same order sheet
function labOvBooking(ev, venId, st) {
  // A reply can be recorded once they have seen the booking: its own button, and the booking stays one tap away
  const o = LO.openOrderFor(ev, venId), os = o ? LO.orderState(ev, o, D.vendors).state : '';
  const reply = ['sent', 'partly', 'ack', 'opened', 'copied', 'declined'].includes(os) && rpLines(ev, o).length
    ? `<button type="button" class="btn-sm${st === 'sent' ? ' lab-ov-main' : ''}" data-action="lab-reply" data-id="${esc(venId)}">${icon('check', 16)}${tr('Record reply', 'उत्तर नोंदवा')}</button>` : '';
  const [en, mr, main] = st === 'more' ? ['Book the rest', 'बाकी बुक करा', true] : !st || st === 'draft' || st === 'prepared' || st === 'cancelled' ? ['Send booking', 'बुकिंग पाठवा', true]
    : st === 'opened' || st === 'copied' ? ['Mark sent', 'पाठवले नोंदवा', true]
    : st === 'untold' ? ['Send changes', 'बदल पाठवा', true] : st === 'review' ? ['Check booking', 'बुकिंग तपासा', true]
    : ['View booking', 'बुकिंग पहा', false];
  return reply + `<button type="button" class="btn-sm${main ? ' lab-ov-main' : ''}" data-action="lab-send" data-id="${esc(venId)}" aria-label="${esc(`Labour order for ${venName(venId)}`)}">${icon('message', 16)}${tr(en, mr)}</button>`;
}
// A planned shift as one line: "Ghati · 11 Dec · Loading · 4 PM   4"
const labOvShiftLine = (n, right, note = '', day = true) => `<div class="lab-ov-shift" data-need="${esc(n.id)}"><span data-nl>${[short(n.role), day ? fmtDayDate(n.date, 'en') : '', shiftName(n.shift), n.time ? fmtTime(n.time) : ''].filter(Boolean).map(t => `<span class="nw">${esc(t)}</span>`).join(' · ')}${note ? ` <span class="meta lab-ov-st">${note}</span>` : ''}</span><b>${right}</b></div>`;
/* 6.7 review (10 Dec): what the overview may say about one planned shift. Booked = on a contractor's booking (an order
   line); "to book" = still needed beyond what is booked. A contractor is shown as the one to book only when they are
   the only contractor with a line of that worker type, and then always marked "not booked yet". Confirmed is what the
   contractor confirmed (0 stays 0), never the ordered number; came is recorded attendance (0 stays 0). */
// Still to book: the one rule above (labOutstanding)
const labOvHeld = rd => rd.ordered - Object.values(rd.byContractor).reduce((t, b) => t + (b.declined || 0), 0);
const labOvToBook = (n, rd) => n.req == null ? (labOvHeld(rd) ? 0 : null) : Math.max(0, n.req - labOvHeld(rd));
const labOvRoleVens = (ev, role) => [...new Set((ev.labour?.rows || []).filter(r => r.role === role && r.venId && D.vendors.some(v => v.id === r.venId) && !isExtra(r) && !isJob(r)).map(r => r.venId))];
function labOvBooked(b, came = true) {
  if (!b) return '';
  const p = [];
  if (b.ordered) {
    p.push(tr(`${b.ordered} ordered`, `${b.ordered} मागवले`));
    if ((b.declined || 0) >= b.ordered) p.push(`<span class="due" data-declined>${tr('declined', 'नाकारले')}</span>`);
    else if (b.stale && !b.confirmed) p.push(`<span class="due" data-stale>${tr('changed since they confirmed: ask again', 'पक्के केल्यानंतर बदल: पुन्हा विचारा')}</span>`);
    else if (!b.replied) p.push(`<span class="due" data-no-reply>${tr('no reply yet', 'उत्तर नाही')}</span>`);
    else { const c = tr(`${b.confirmed} confirmed`, `${b.confirmed} पक्के`); p.push(b.confirmed < b.ordered ? `<span class="due" data-confirmed>${c}</span>` : `<span data-confirmed>${c}</span>`);
      if (b.declined) p.push(`<span class="due">${tr(`${b.declined} declined`, `${b.declined} नाकारले`)}</span>`); }
  }
  if (came && b.att) p.push(`<span data-came>${tr(`came ${b.actual}`, `आले ${b.actual}`)}</span>`);
  return p.join(' · ');
}
const labOvLeft = left => `<span class="due" data-to-book>${tr(`${left} not booked yet`, `${left} बुक नाही`)}</span>`;
// This contractor's planned shifts: what is on their booking, and (only when they are the sole contractor of that type)
// what is still to book. Returns the lines and how many shifts still need booking.
function labOvShifts(ev, venId) {
  const plan = LO.planOf(ev); if (!plan) return { html: '', toBook: 0 };
  const out = []; let toBook = 0;
  for (const [, ns] of needsByDay(plan)) for (const n of ns) {
    if (n.cancel) continue;
    const rd = LO.needReadiness(ev, n, D.vendors), b = rd.byContractor[venId], left = labOvToBook(n, rd);
    const sole = labOvRoleVens(ev, n.role).length === 1 && labOvRoleVens(ev, n.role)[0] === venId;
    const mineLeft = sole && left ? left : 0;
    if (!(b?.ordered || b?.att || mineLeft)) continue;
    if (mineLeft) toBook++;
    out.push(labOvShiftLine(n, '', [labOvBooked(b), mineLeft ? labOvLeft(mineLeft) : ''].filter(Boolean).join(' · ')));
  }
  return { html: out.length ? `<div class="lab-ov-shifts">${out.join('')}</div>` : '', toBook };
}
// The agreed rate(s) on this contractor's worker lines, e.g. "Ghati ₹700 per worker-shift agreed"
const labOvRates = rows => { const rs = rows.filter(r => !isExtra(r) && !isJob(r) && Number(r.rate) > 0); return rs.length ? esc(rs.map(r => `${short(r.role)} ${fmtCurrency(Number(r.rate))}`).join(', ')) + ' ' + tr('per worker-shift agreed', 'प्रति शिफ्ट ठरले') : ''; };
function labOvCard(ev, venId, rows, iss, all) {
  const known = venId && D.vendors.some(v => v.id === venId);
  if (!known) return `<div class="card list lab-ov" data-lab-direct><div class="row lab-ov-h"><div class="row-body"><div class="title-sm">${tr('No contractor on these lines', 'ठेकेदार नाही')}</div>
      <div class="meta">${tr('Workers paid directly, or a contractor still to choose in the sheet', 'थेट दिलेले मजूर, किंवा ठेकेदार निवडायचा आहे')}</div></div></div>${rows.map(r => labLineRow(ev, all, r)).join('')}</div>`;
  const d = labDue(ev, venId), o = LO.openOrderFor(ev, venId) || LO.ordersOf(ev).filter(x => x.venId === venId).at(-1);
  const st = o ? LO.orderState(ev, o, D.vendors).state : '', { html: shifts, toBook } = labOvShifts(ev, venId), mine = iss.find(i => i.venId === venId);
  // The chip speaks of the booking; shifts still to book are said separately, never hidden behind "confirmed"
  const chip = (mine && LAB_VEN_ST[mine.kind]) || (toBook && (!o || st === 'cancelled') ? ['Not booked', 'बुक नाही', 'due']
    : st === 'cancelled' ? ['Booking cancelled', 'बुकिंग रद्द', 'neg'] : st === 'confirmed' ? ['Booking confirmed', 'बुकिंग पक्के', 'pos'] : st === 'declined' ? ['Not coming', 'येणार नाहीत', 'neg'] : null);
  return `<div class="card list lab-ov" data-lab-contractor="${esc(venId)}">
    <div class="row lab-ov-h"><div class="row-body"><div class="title-sm" data-nl style="overflow-wrap:anywhere">${esc(venName(venId))}</div>
      <div class="meta" data-lab-due>${d.left > 0 ? `<span class="due">${tr(`${fmtCurrency(d.left)} to pay`, `${fmtCurrency(d.left)} देणे`)}</span>` : d.billed ? tr('Paid', 'दिले') : labOvRates(rows) || tr('Rate not set yet', 'दर नाही')}</div></div>
      ${chip ? `<span class="chip ${chip[2]}" data-lab-state>${tr(chip[0], chip[1])}</span>` : ''}</div>
    ${o && toBook && st !== 'cancelled' ? `<div class="row lab-ov-note"><div class="row-body meta"><span class="due" data-lab-more>${tr(`${toBook} more shift${toBook === 1 ? '' : 's'} not booked yet`, `आणखी ${toBook} शिफ्ट बुक नाहीत`)}</span></div></div>` : ''}${shifts}${rows.filter(r => !(shifts && !isExtra(r) && !isJob(r) && !heads(r) && !labKept(ev, all, r))).map(r => labLineRow(ev, all, r, true)).join('')}
    <div class="row-btns lab-ov-acts">${loVens(ev).includes(venId) ? labOvBooking(ev, venId, toBook && o && !['draft', 'prepared', 'cancelled'].includes(st) ? 'more' : st) : ''}${d.left > 0 ? `<button type="button" class="btn-sm" data-action="open-vpay" data-id="${esc(venId)}" data-bill="${esc(d.bills.length === 1 ? d.bills[0].key : '')}" data-amt="${d.left}" data-ev="${esc(ev.id)}">${tr('Pay', 'द्या')}</button>` : ''}</div>
  </div>`;
}
// Planned shifts still to book that no single contractor answers for: no contractor of that type yet, or several
// (then the owner chooses). One card, opening the Plan at the first of them.
function labOvUnassigned(ev) {
  const plan = LO.planOf(ev); if (!plan) return '';
  const ls = [];
  for (const n of [...needsByDay(plan)].flatMap(([, x]) => x)) {
    if (n.cancel) continue;
    const rd = LO.needReadiness(ev, n, D.vendors), left = labOvToBook(n, rd), vs = labOvRoleVens(ev, n.role);
    if (vs.length === 1 || left === 0) continue;
    const names = vs.map(v => esc(venName(v)));   // names escaped here; tr() returns markup, which must not be escaped again (as B-22)
    const note = [vs.length ? tr(`choose ${names.join(' or ')}`, `निवडा: ${names.join(' / ')}`) : tr('no contractor yet', 'ठेकेदार नाही'),
      labOvHeld(rd) ? tr(`${labOvHeld(rd)} of ${n.req} ordered`, `${n.req} पैकी ${labOvHeld(rd)} मागवले`) : ''].filter(Boolean).join(' · ');
    ls.push([n, labOvShiftLine(n, left == null ? '–' : tr(`${left} to book`, `${left} बुक करा`), note)]);
  }
  if (!ls.length) return '';
  return `<div class="card list lab-ov" data-lab-unassigned><div class="row lab-ov-h"><div class="row-body"><div class="title-sm">${tr('Not booked yet', 'अजून बुक नाही')}</div></div>
      <span class="chip neg">${tr('Not booked', 'बुक नाही')}</span></div>
    <div class="lab-ov-shifts">${ls.map(x => x[1]).join('')}</div>
    <div class="row-btns lab-ov-acts"><button type="button" class="btn-sm lab-ov-main" data-action="lab-go" data-id="${esc([ev.id, 'plan', ls[0][0].id, ''].join('|'))}">${tr('Choose contractor', 'ठेकेदार निवडा')}</button></div></div>`;
}
// By day: each working day's shifts (needed, booked from whom, confirmed, came) and that day's cooks; lines with no
// working day (quick entries, other charges, undated cooks) stay visible under "No day given", never hidden
function labOvByDay(ev) {
  const plan = LO.planOf(ev), all = (ev.labour?.rows || []).map(labRow), days = new Map(), roles = new Set();
  const put = (d, html) => (days.get(d) || days.set(d, []).get(d)).push(html);
  for (const [d, ns] of needsByDay(plan)) for (const n of ns) {
    if (n.cancel) continue;
    roles.add(n.role);
    const rd = LO.needReadiness(ev, n, D.vendors), left = labOvToBook(n, rd), vs = labOvRoleVens(ev, n.role);
    const booked = Object.entries(rd.byContractor).filter(([, b]) => b.ordered).map(([v, b]) => `${esc(venName(v))} ${labOvBooked(b, false)}`);
    const note = [...booked,
      left ? (booked.length ? labOvLeft(left) : `<span class="due" data-to-book>${vs.length === 1 ? tr(`${esc(venName(vs[0]))} · not booked yet`, `${esc(venName(vs[0]))} · बुक नाही`) : vs.length ? tr('not booked yet', 'बुक नाही') : tr('No contractor yet', 'ठेकेदार नाही')}</span>`) : '',
      rd.recorded ? `<span data-came>${tr(`came ${rd.actual}`, `आले ${rd.actual}`)}</span>` : ''].filter(Boolean).join(' · ');
    put(d, labOvShiftLine(n, n.req == null ? '–' : tr(`${n.req} needed`, `${n.req} हवे`), note, false));
  }
  const other = [];
  for (const r of all) {
    if (isJob(r)) { const d = r.date || ev.date;
      const html = `<div class="lab-ov-shift"><span data-nl>${esc([labName(r), jobWhat(r)].filter(Boolean).join(' · '))}${r.venId ? ` <span class="meta">· ${esc(venName(r.venId))}</span>` : ''} ${stageChip(r)}</span><b>${Number(r.people) ? tr(`${r.people} people`, `${r.people} जण`) : '–'}</b></div>`;
      d ? put(d, html) : other.push(labLineRow(ev, all, r)); continue; }
    // Worker lines already shown through their planned shifts (dated attendance, or no numbers of their own) are not repeated
    if (!isExtra(r) && roles.has(r.role) && (LO.isDated(ev, r.id) || !(heads(r) || labKept(ev, all, r)))) continue;
    other.push(labLineRow(ev, all, r));
  }
  return [...days].sort(([x], [y]) => x.localeCompare(y)).map(([d, html]) => `<div class="lab-grp"><span>${dayHead(ev, d)}</span></div><div class="card lab-ov lab-ov-shifts">${html.join('')}</div>`).join('')
    + (other.length ? `<div class="lab-grp"><span>${tr('No day given', 'दिवस दिलेला नाही')}</span></div><div class="card list lab-ov" data-lab-undated>${other.join('')}</div>` : '');
}
/* 6.9.0 Simple labour (owner, 23 Dec 2026: "whatever you have created is too complex for me to understand and use"). One
   entry for one contractor: how many workers on each day and shift, their bill, what was paid. Nothing else is asked: no
   plan, booking, attendance or rate. ev.labourBills: [{ id, venId?, role, lines: [{ role, date, shift, n }], expId }].
   The bill is one ordinary Labour expense (expId), the payment one ordinary contractor payment marked for that bill, all in
   one checked save. The expense is the only place the cost is kept. The earlier
   way (plan, bookings, attendance) stays under + Add for events that need it; its records are never changed here. */
const SL_SHIFTS = ['l', 'm', 'e', 'n'];
/* A bill closed with a different amount paid (every supplier and contractor bill, 6.9.0): the expense's amount becomes what
   was really paid and `adj` keeps the difference, so the bill itself is always amt - adj. adj 0 puts the bill back. */
const billOf = x => money((Number(x.amt) || 0) - (Number(x.adj) || 0));
function withAdj(x, adj) {
  const { _rev, adj: was, ...r } = x, bill = billOf(x), text = String(r.notes || '').replace(/(^| · )bill ₹[\d,.]+, [+−]₹[\d,.]+ adjusted$/, '');
  return { ...r, amt: money(bill + adj), ...(adj ? { adj } : {}), notes: adj ? [text, `bill ${fmtCurrency(bill)}, ${adj > 0 ? '+' : '−'}${fmtCurrency(Math.abs(adj))} adjusted`].filter(Boolean).join(' · ') : text };
}
const slOf = ev => ev?.labourBills || [];
const slRoles = b => [...new Set(b.lines.map(l => l.role))];
function slMoney(b) {
  const x = D.expenses.find(e => e.id === b.expId) || null, venId = x ? x.venId || '' : b.venId || '';
  if (!x) return { x, venId, bill: 0, adj: 0, cost: 0, left: 0, paid: money(D.vPays.filter(p => p.billKey === b.expId).reduce((s, p) => s + (Number(p.amt) || 0), 0)) };
  const cost = Number(x.amt) || 0, adj = x.split ? 0 : Number(x.adj) || 0;
  const left = isOnCredit(x) ? money(unpaidCredit(D.expenses, D.vPays).filter(u => u.x.id === x.id).reduce((s, u) => s + u.left, 0)) : 0;
  return { x, venId, bill: money(cost - adj), adj, cost, left, paid: money(cost - left) };
}
const slDays = lines => [...new Set(lines.map(l => l.date))].sort();
const slDayText = (lines, date, L) => SL_SHIFTS.map(k => [k, lines.filter(l => l.date === date && l.shift === k).reduce((s, l) => s + l.n, 0)]).filter(([, n]) => n)
  .map(([k, n]) => `${loHalf(SHIFTS[k], L)} ${n}`);
const slScreenLang = () => ({ mr: 'mr', hd: 'hi' })[getLang()] || 'en';
// One language, like the days: Marathi in the Marathi app, else the short name (Hindi words come from i18n.js)
const slRoleTr = r => esc(slScreenLang() === 'mr' ? String(r).split(' – ')[1] || short(r) : short(r));
function slCard(ev, b) {
  const m = slMoney(b), roles = slRoles(b).length ? slRoles(b) : [b.role], ven = D.vendors.find(v => v.id === m.venId);
  const chip = !m.x ? ['Bill not added', 'बिल बाकी', 'due'] : m.left > 0 ? [`${fmtCurrency(m.left)} to pay`, `${fmtCurrency(m.left)} देणे`, 'due'] : ['Paid', 'दिले', 'pos'];
  const line = (en, mr, v, k) => `<div class="lab-ov-shift" data-sl-${k}><span>${tr(en, mr)}</span><b>${v}</b></div>`;
  return `<div class="card list lab-ov sl-card" data-sl="${esc(b.id)}">
    <div class="row lab-ov-h"><div class="row-body"><div class="title-sm" data-nl style="overflow-wrap:anywhere">${ven ? esc(ven.name) : tr('No contractor', 'ठेकेदार नाही')}</div>
      <div class="meta">${roles.map(slRoleTr).join(', ')}</div></div><span class="chip ${chip[2]}" data-sl-state>${tr(chip[0], chip[1])}</span></div>
    <div class="lab-ov-shifts">${roles.map(role => { const ls = b.lines.filter(l => l.role === role);
      return (roles.length > 1 ? `<div class="meta sl-role">${slRoleTr(role)}</div>` : '') + slDays(ls).map(d => `<div class="lab-ov-shift"><span class="nw" data-nl>${esc(fmtDayDate(d, slScreenLang()))}</span><b data-nl>${slDayText(ls, d, slScreenLang()).map(t => `<span class="nw">${t}</span>`).join(' · ')}</b></div>`).join(''); }).join('')}
      ${m.x ? line('Bill', 'बिल', fmtCurrency(m.bill), 'bill') : ''}${m.adj ? line('Adjusted', 'फरक', `${m.adj > 0 ? '+' : '−'}${fmtCurrency(Math.abs(m.adj))}`, 'adj') : ''}
      ${m.paid > 0 ? line(m.x ? 'Paid' : 'Paid in advance', m.x ? 'दिले' : 'आगाऊ दिले', fmtCurrency(m.paid), 'paid') : ''}</div>
    <div class="row-btns lab-ov-acts">${!m.x || m.left > 0 ? `<button type="button" class="btn-sm lab-ov-main" data-action="sl-pay" data-id="${esc(b.id)}">${icon('wallet', 16)}${tr('Bill & pay', 'बिल व पैसे')}</button>` : ''}
      <button type="button" class="btn-sm" data-action="sl-edit" data-id="${esc(b.id)}">${icon('pencil', 16)}${tr('Edit', 'बदला')}</button>
      ${b.lines.length ? `<button type="button" class="btn-sm" data-action="sl-send" data-id="${esc(b.id)}">${icon('message', 16)}WhatsApp</button>` : ''}</div></div>`;
}
// Labour recorded earlier in Expenses (any worker or cook) and still to pay: shown here too, with its Pay button
function slUnpaid(ev) {
  const used = new Set([...slOf(ev).map(b => b.expId), ...Object.values(ev.labour?.expIds || {})]);
  const xs = unpaidCredit(D.expenses, D.vPays).filter(u => u.x.evId === ev.id && u.x.cat === 'Labour' && !u.x.draft && !used.has(u.x.id) && D.vendors.some(v => v.id === u.x.venId));
  return xs.length ? `<div class="card list lab-ov" id="sl-unpaid">${xs.map(({ x, left }) => `<div class="row"><div class="row-body"><div class="title-sm" data-nl style="overflow-wrap:anywhere">${esc(venName(x.venId))}</div>
      <div class="meta">${slRoleTr(x.head)} · <span class="due">${tr(`${fmtCurrency(left)} to pay`, `${fmtCurrency(left)} देणे`)}</span></div></div>
      <button type="button" class="btn-sm" data-action="open-vpay" data-id="${esc(x.venId)}" data-bill="${esc(billKeyOf(x))}" data-ev="${esc(ev.id)}">${tr('Pay', 'द्या')}</button></div>`).join('')}</div>` : '';
}
// The message for the contractor: place, each day with its shifts and numbers. No rate, bill, client or event name.
function slText(ev, b, lang) {
  const L = loLang(lang), W = LO_WORDS[L], roles = slRoles(b);
  return `${W.hi}\n${W.need}: ${roles.map(r => loHalf(r, L)).join(', ')}\n${W.venue}: ${placeOf(ev, true) || '-'}\n\n`
    + roles.map(r => { const ls = b.lines.filter(l => l.role === r); return (roles.length > 1 ? loHalf(r, L) + '\n' : '') + slDays(ls).map(d => `${fmtDayDate(d, L)}: ${slDayText(ls, d, L).join(', ')}`).join('\n'); }).join('\n\n')
    + `\n\n${W.close}`;
}
let slDraft = null;
// A cost for this contractor recorded earlier on this event (Add expense), not yet on a workers entry or the detailed sheet
function slLoose(ev, venId) {
  if (!venId) return null;
  const used = new Set([...slOf(ev).map(b => b.expId), ...Object.values(ev.labour?.expIds || {})]);
  const xs = D.expenses.filter(x => x.evId === ev.id && x.cat === 'Labour' && !x.draft && !x.split && x.venId === venId && !used.has(x.id) && !JOB_LABOUR.includes(x.head));
  return xs.length === 1 ? xs[0] : null;
}
const slShiftDay = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d + n).toLocaleDateString('en-CA'); };
const slLastEntry = evId => D.events.filter(e => e.id !== evId && slOf(e).length).sort((a, b) => String(b.date).localeCompare(String(a.date))).flatMap(slOf)[0] || null;
function openSimpleLabour(id = '', at = '') {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const b = id ? slOf(ev).find(x => x.id === id) : null; if (id && !b) return;
  const evDays = [...new Set(eventServices(ev).services.map(s => s.date || ev.date))].filter(Boolean).sort(), first = evDays[0] || ev.date;
  const roles = b ? (slRoles(b).length ? slRoles(b) : [b.role]) : [AW_ROLES().find(r => r === slLastEntry(ev.id)?.role) || AW_ROLES().find(r => r.startsWith('Ghati')) || AW_ROLES()[0]];
  const m = b ? slMoney(b) : null;
  slDraft = { evId: ev.id, id, venId: m?.venId || '', days: [...new Set([slShiftDay(first, -1), ...evDays, ev.date, ...(b ? slDays(b.lines) : [])])].sort(),
    groups: roles.map(role => ({ role, n: Object.fromEntries((b?.lines || []).filter(l => l.role === role).map(l => [`${l.date}|${l.shift}`, String(l.n)])) })),
    bill: m?.x ? String(m.bill) : '', paid: '', mode: '', date: today(), close: m?.adj ? 'adj' : '' };
  renderSl();
  const entered = () => JSON.stringify(slDraft), start = entered();
  openSheet('sl-modal', () => { slDraft = null; }, () => !!slDraft && entered() !== start);
  if (at) { const box = q(m?.x ? 'sl-paid' : 'sl-bill'); setTimeout(() => { box.scrollIntoView({ block: 'center' }); box.focus({ preventScroll: true }); }, 320); }
}
// What the money boxes mean now (the entry's saved figures, the contractor's advance, what is typed)
function slSum() {
  const d = slDraft, ev = D.events.find(e => e.id === d.evId), b = slOf(ev).find(x => x.id === d.id), m = d.link ? slMoney({ expId: d.link }) : b ? slMoney(b) : { x: null, paid: 0 };
  const same = !(b || d.link) || (m.venId || '') === d.venId, already = same || m.x?.pay === 'paid' ? m.paid : 0, direct = !d.venId || (!!m.x && !isOnCredit(m.x));
  const adv = d.venId && !direct ? Math.max(0, money(-calcVendorBalance(d.venId, D.expenses, D.vPays).balance - (m.x ? 0 : already))) : 0;
  const bill = money(Number(d.bill) || 0), now = money(Number(d.paid) || 0);
  return { ev, b, m, already, adv, direct, bill, now, ...labourBillMoney({ bill, already, now, adv, close: direct ? 'adj' : d.close }) };
}
function slSumHtml() {
  const d = slDraft, s = slSum(), split = !!s.m.x?.split;
  const pick = (v, en, mr) => `<button type="button" data-sl-act="close" data-v="${v}" aria-pressed="${s.close === v}">${tr(en, mr)}</button>`;
  const F = fmtCurrency, out = [];
  if (s.adv > 0 && s.bill > s.already + s.now) out.push(tr(`${F(s.adv)} advance is with them: it is used for this bill.`, `${F(s.adv)} आगाऊ त्यांच्याकडे आहे: या बिलात धरले जाईल.`));
  if (!s.bill) { if (s.now) out.push(d.venId ? tr(`${F(s.now)} advance, before the bill.`, `${F(s.now)} आगाऊ, बिलाआधी.`) : tr(`${F(s.now)} paid directly.`, `${F(s.now)} थेट दिले.`)); }
  else if (split) out.push(tr('This bill is shared with other events: change its amount with Split bill.', 'हे बिल इतर कार्यक्रमांत वाटले आहे: रक्कम Split bill मधून बदला.'));
  else if (s.over) {
    out.push(tr(`<b>${F(s.over)} more than the bill.</b>`, `<b>बिलापेक्षा ${F(s.over)} जास्त.</b>`));
    if (!s.direct) out.push(`<div class="seg" role="group" aria-label="Paid more than the bill">${pick('adj', 'Adjust, all settled', 'फरक धरा, हिशोब पूर्ण')}${pick('open', 'Keep as advance', 'आगाऊ ठेवा')}</div>`);
    out.push(s.close === 'adj' ? tr(`Cost ${F(s.cost)} = bill ${F(s.bill)} + ${F(s.over)} adjusted. Nothing left to pay.`, `खर्च ${F(s.cost)} = बिल ${F(s.bill)} + फरक ${F(s.over)}. काही देणे नाही.`)
      : tr(`Cost ${F(s.cost)}. ${F(s.over)} stays with them for next time.`, `खर्च ${F(s.cost)}. ${F(s.over)} पुढच्या वेळेसाठी त्यांच्याकडे.`));
  } else if (s.short) {
    if (s.already + s.now > 0) {
      out.push(tr(`<b>${F(s.short)} less than the bill.</b>`, `<b>बिलापेक्षा ${F(s.short)} कमी.</b>`));
      if (!s.direct) out.push(`<div class="seg" role="group" aria-label="Paid less than the bill">${pick('open', 'Pay the rest later', 'बाकी नंतर')}${pick('adj', 'Adjust, all settled', 'फरक धरा, हिशोब पूर्ण')}</div>`);
      out.push(s.close === 'adj' ? tr(`Cost ${F(s.cost)} = bill ${F(s.bill)} − ${F(s.short)} adjusted. Nothing left to pay.`, `खर्च ${F(s.cost)} = बिल ${F(s.bill)} − फरक ${F(s.short)}. काही देणे नाही.`) : tr(`${F(s.short)} left to pay.`, `${F(s.short)} देणे बाकी.`));
    } else out.push(tr(`${F(s.short)} to pay.`, `${F(s.short)} देणे.`));
  } else out.push(tr('Bill fully paid.', 'बिल पूर्ण दिले.'));
  return out.map(t => t.startsWith('<div') ? t : `<div class="meta">${t}</div>`).join('');
}
const slCount = () => { const n = slDraft.groups.reduce((t, g) => t + Object.values(g.n).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0), 0); return n ? `${tr('Total', 'एकूण')} <span data-nl>${n}</span>` : ''; };
function renderSl() {
  const d = slDraft, ev = D.events.find(e => e.id === d?.evId); if (!d || !ev) return;
  const s = slSum(), [mine, inCat, others] = labContractors(d.groups[0].role, d.venId), split = !!s.m.x?.split;
  const last = d.id ? '' : slLastEntry(ev.id)?.venId || awLastTime(d.groups[0].role, ev.id)?.venId || '', lastVen = D.vendors.find(v => v.id === last);
  const roleOpts = cur => [...new Set([...AW_ROLES(), cur])].map(r => `<option value="${esc(r)}"${r === cur ? ' selected' : ''}>${esc(r)}</option>`).join('');
  const lang = slScreenLang(), loose = !s.m.x && !(s.m.paid > 0) ? slLoose(ev, d.venId) : null;
  q('sl-body').innerHTML = `
    <div class="field"><label for="sl-ven">${tr('Contractor', 'ठेकेदार')}</label><select id="sl-ven" data-sl-f="ven">
      <option value="">No contractor – ठेकेदार नाही</option><option value="__new">+ New contractor – नवीन ठेकेदार</option>${workerOpts(mine, inCat, others, d.venId)}</select></div>
    ${lastVen && !d.venId ? `<div class="row-btns aw-sug"><button type="button" class="btn-sm" data-sl-act="use-ven" data-v="${esc(last)}">${tr(`${esc(lastVen.name)} came last time · Use`, `मागच्या वेळी ${esc(lastVen.name)} · वापरा`)}</button></div>` : ''}
    ${loose ? `<div class="row-btns aw-sug"><button type="button" class="btn-sm" data-sl-act="link" data-v="${esc(loose.id)}">${tr(`Bill ${fmtCurrency(billOf(loose))} already recorded for them · Use`, `${fmtCurrency(billOf(loose))} बिल आधीच नोंदवले · वापरा`)}</button></div>` : ''}
    ${d.groups.map((g, i) => `<div class="field sl-g"><label for="sl-role-${i}">${tr('Worker type', 'मजूर प्रकार')}</label><div class="sl-role-row"><select id="sl-role-${i}" data-sl-f="role" data-i="${i}">${roleOpts(g.role)}</select>
        ${d.groups.length > 1 ? `<button type="button" class="icon-btn" data-sl-act="del-group" data-i="${i}" aria-label="Remove ${esc(short(g.role))}">${icon('trash', 18)}</button>` : ''}</div></div>
      <div class="field sl-grid"><span></span>${SL_SHIFTS.map(k => `<span class="meta sl-h">${tr(...SHIFTS[k].split(' – '))}</span>`).join('')}
      ${d.days.map(x => `<span class="sl-day"><b data-nl>${esc(fmtDayDate(x, lang).replace(/^[^,]*, /, ''))}</b><span class="meta" data-nl>${esc(fmtDayDate(x, lang).split(',')[0])}</span></span>${SL_SHIFTS.map(k => `<input type="number" inputmode="numeric" min="0" max="10000" step="1" placeholder="–" data-sl-f="n" data-i="${i}" data-k="${x}|${k}" aria-label="${esc(`${short(g.role)}, ${fmtDayDate(x, 'en')}, ${short(SHIFTS[k])}`)}" value="${esc(g.n[`${x}|${k}`] || '')}">`).join('')}`).join('')}</div>`).join('')}
    <div class="row-btns sl-more"><b id="sl-count">${slCount()}</b><button type="button" class="btn-sm" data-sl-act="day">${icon('plus', 16)}${tr('Next day', 'पुढचा दिवस')}</button>
      <button type="button" class="btn-sm" data-sl-act="group">${icon('plus', 16)}${tr('Worker type', 'मजूर प्रकार')}</button></div>
    <div class="pair"><div class="field"><label for="sl-bill">${tr('Bill ₹', 'बिल ₹')}</label><input type="number" id="sl-bill" data-sl-f="bill" min="0" step="any" inputmode="decimal" placeholder="${split ? '' : 'when it comes'}" value="${esc(d.bill)}"${split ? ' disabled' : ''}></div>
      <div class="field"><label for="sl-paid">${s.already > 0 ? tr('Paid now ₹', 'आता दिले ₹') : tr('Paid ₹', 'दिले ₹')}</label><input type="number" id="sl-paid" data-sl-f="paid" min="0" step="any" inputmode="decimal" placeholder="0" value="${esc(d.paid)}"></div></div>
    ${s.already > 0 ? `<div class="meta sl-already">${tr(`${fmtCurrency(s.already)} already paid.`, `${fmtCurrency(s.already)} आधीच दिले.`)}</div>` : ''}
    <div id="sl-sum" aria-live="polite">${slSumHtml()}</div>
    <div class="pair" id="sl-how"${Number(d.paid) > 0 ? '' : ' hidden'}><div class="field"><label for="sl-mode">${tr('Paid by', 'कसे दिले')}</label><select id="sl-mode" data-sl-f="mode"></select></div>
      <div class="field"><label for="sl-date">${tr('Paid on', 'दिनांक')}</label><input type="date" id="sl-date" data-sl-f="date" value="${esc(d.date)}"></div></div>
    <div class="meta" id="sl-err" role="alert" style="color:var(--neg)"></div>`;
  populateSelect('sl-mode', PAY_MODES, d.mode);
  q('sl-del').hidden = !d.id;
  requestAnimationFrame(() => fitSelects(q('sl-modal')));
}
function slInput(el) {
  const d = slDraft, f = el.dataset.slF; if (!d || !f) return;
  if (f === 'ven') { if (el.value === '__new') { newWorker('sl', d.groups[0].role); el.value = d.venId; return; } d.venId = el.value; if (d.link) { d.link = ''; d.bill = ''; } renderSl(); return; }
  if (f === 'role') { d.groups[+el.dataset.i].role = el.value; renderSl(); return; }
  if (f === 'n') { const g = d.groups[+el.dataset.i]; if (el.value === '') delete g.n[el.dataset.k]; else g.n[el.dataset.k] = el.value; q('sl-count').innerHTML = slCount(); return; }
  d[f] = el.value;
  if (f === 'bill' || f === 'paid') { d.close = ''; q('sl-how').hidden = !(Number(d.paid) > 0); q('sl-sum').innerHTML = slSumHtml(); }
}
function slAct(b) {
  const d = slDraft, act = b.dataset.slAct; if (!d) return;
  if (act === 'close') { d.close = b.dataset.v; q('sl-sum').innerHTML = slSumHtml(); return; }
  if (act === 'use-ven') d.venId = b.dataset.v;
  else if (act === 'link') { const x = D.expenses.find(e => e.id === b.dataset.v); if (!x) return; d.link = x.id; d.bill = String(billOf(x)); d.close = x.adj ? 'adj' : '';
    if (!d.id && d.groups.length === 1 && AW_ROLES().includes(x.head)) d.groups[0].role = x.head; }
  else if (act === 'day') d.days.push(slShiftDay(d.days.at(-1), 1));
  else if (act === 'group') { const used = new Set(d.groups.map(g => g.role)); d.groups.push({ role: AW_ROLES().find(r => !used.has(r)) || AW_ROLES()[0], n: {} }); }
  else if (act === 'del-group') d.groups.splice(+b.dataset.i, 1);
  renderSl();
}
async function saveSl() {
  const d = slDraft; if (!d) return;
  const s = slSum(), { ev, b, m } = s, old = m.x, stop = t => { const el = q('sl-err'); el.textContent = t; el.scrollIntoView({ block: 'center' }); };
  const bad = v => v !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0);
  if (q('sl-body').querySelector('input:invalid') || bad(d.bill) || bad(d.paid)) return stop('Check the numbers: whole people, and amounts without a minus. – आकडे तपासा');
  const lines = d.groups.flatMap(g => Object.entries(g.n).filter(([, n]) => Number(n) > 0).map(([k, n]) => ({ role: g.role, date: k.split('|')[0], shift: k.split('|')[1], n: Number(n) })))
    .sort((x, y) => x.date.localeCompare(y.date) || SL_SHIFTS.indexOf(x.shift) - SL_SHIFTS.indexOf(y.shift));
  if (lines.some(l => !Number.isSafeInteger(l.n) || l.n > 10000)) return stop('People must be whole numbers. – पूर्ण संख्या लिहा');
  if (new Set(d.groups.map(g => g.role)).size !== d.groups.length) return stop('The same worker type is chosen twice. – एकच प्रकार दोनदा');
  if (!lines.length && !s.bill && !s.now && !b) return stop('Enter how many workers, or the bill. – मजूर संख्या किंवा बिल लिहा');
  if (s.now && !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return stop('Choose the day it was paid. – दिनांक निवडा');
  if (b && m.paid > 0 && (m.venId || '') !== d.venId) return stop(`${fmtCurrency(m.paid)} is already paid ${m.venId ? 'to ' + venName(m.venId) : 'directly'}, so the contractor stays. – पैसे दिले आहेत, ठेकेदार बदलता येत नाही`);
  if (old && !old.split && !s.bill) { if (m.paid > 0) return stop(`${fmtCurrency(m.paid)} is already paid for this bill: enter the bill. – बिल लिहा`); }
  const direct = s.direct, bill = s.bill || (direct && !old ? s.now : 0);
  if (!d.venId && bill && !(s.already + s.now > 0)) return stop('Choose the contractor you owe this to, or enter what you paid. – ठेकेदार निवडा किंवा दिलेली रक्कम लिहा');
  if (!d.venId && s.short) return stop(`Choose the contractor to keep ${fmtCurrency(s.short)} to pay, or make the bill what you paid. – बाकीसाठी ठेकेदार निवडा`);
  const calc = bill === s.bill ? s : { cost: bill, adj: 0 }, cost = old?.split ? Number(old.amt) : calc.cost, adj = old?.split ? 0 : calc.adj;
  const count = r => lines.filter(l => l.role === r).reduce((t, l) => t + l.n, 0), role = d.groups.map(g => g.role).sort((x, y) => count(y) - count(x))[0];
  const expId = d.link || b?.expId || uid('EX'), linked = new Set(slOf(ev).map(x => x.expId));
  if (bill && !old) {   // the same contractor's cost already typed on this event another way
    const dup = D.expenses.filter(x => x.evId === ev.id && x.cat === 'Labour' && !x.draft && !linked.has(x.id) && (d.venId ? x.venId === d.venId : !x.venId && x.head === role));
    if (dup.length && !await askSheet({ title: 'Already recorded? – आधी नोंदवले?', message: `${dup.map(x => `${short(x.head)} ${fmtCurrency(x.amt)}`).join(', ')} ${dup.length > 1 ? 'are' : 'is'} already recorded on this event${d.venId ? ' for ' + venName(d.venId) : ''}. Save this bill too only if it is extra.`,
      actions: [{ label: 'It is extra, save – जादा आहे', value: true, style: 'btn-secondary' }] })) return;
  }
  const changes = [], entry = { id: b?.id || uid('LB'), role, lines, expId, ...(d.venId ? { venId: d.venId } : {}) };
  let exp = null, pay = null;
  if (bill || old?.split) {
    const text = 'Labour: ' + slDays(lines).map(x => `${fmtDate(x)} ${slDayText(lines, x, 'en').join(', ')}`).join('; ');
    const { _rev, adj: _adj, ...was } = old || {};
    exp = { ...was, id: expId, evId: ev.id, cat: 'Labour', head: role, amt: old?.split ? cost : bill, date: old?.date || (direct ? d.date : ev.date), venId: d.venId, dueDate: old?.dueDate || '', billIds: old?.billIds || [],
      ...(direct ? { pay: 'paid', mode: s.now ? d.mode : old?.mode || '' } : { pay: 'credit', mode: '' }), notes: !old?.notes || old.notes.startsWith('Labour: ') ? text.slice(0, 1000) : old.notes };
    if (!old?.split) exp = withAdj(exp, adj);
    changes.push({ store: 'expenses', record: exp, expected: old });
  } else if (old) changes.push({ store: 'expenses', id: old.id, expected: old });
  if (s.now && !direct) {
    pay = { id: uid('VP'), venId: d.venId, evId: ev.id, cat: '', head: '', amt: s.now, date: d.date, mode: d.mode, notes: adj ? `Bill ${fmtCurrency(bill)}, ${adj > 0 ? '+' : '−'}${fmtCurrency(Math.abs(adj))} adjusted` : '', billKey: old ? billKeyOf(old) : expId };
    changes.push({ store: 'vPays', record: pay, expected: null });
  }
  const evRecord = { ...ev, labourBills: b ? slOf(ev).map(x => x.id === b.id ? entry : x) : [...slOf(ev), entry] };
  try { await commitChanges([{ store: 'events', record: evRecord, expected: ev }, ...changes], { check: true, extraStores: ['vendors'] }); }
  catch (e) { return stop('Nothing was saved: ' + (e.message || 'try again') + ' – जतन झाले नाही'); }
  D.events = D.events.map(e => e.id === ev.id ? evRecord : e);
  if (exp || old) D.expenses = D.expenses.filter(x => x.id !== expId).concat(exp || []);
  if (pay) D.vPays.push(pay);
  await closeOverlay();
  const now = slMoney(entry);
  showToast(now.x ? `Saved: bill ${fmtCurrency(now.bill)}, ${now.left > 0 ? fmtCurrency(now.left) + ' to pay' : 'paid ' + fmtCurrency(now.paid)} – जतन झाले` : 'Workers saved – मजूर जतन', 'success');
  refreshCurrent();
}
async function deleteSl() {
  const d = slDraft, ev = D.events.find(e => e.id === d?.evId), b = slOf(ev).find(x => x.id === d?.id); if (!b) return;
  const m = slMoney(b);
  if (m.x?.split) { q('sl-err').textContent = 'This bill is shared with other events: undo the split first. – आधी वाटणी काढा'; return; }
  if ((m.x?.billIds || []).length) { q('sl-err').textContent = 'This bill has a photo: delete its expense first, in Expenses. – आधी खर्च हटवा'; return; }
  const kept = m.paid > 0 && (!m.x || isOnCredit(m.x));
  if (!await askSheet({ title: 'Delete this labour entry? – ही मजूर नोंद हटवायची?', message: (m.x ? `Its bill of ${fmtCurrency(m.cost)} goes too.` : 'The workers listed here are removed.')
    + (kept ? ` ${fmtCurrency(m.paid)} already paid stays with ${venName(m.venId)} as an advance.` : ''), actions: [{ label: 'Delete – हटवा', value: true, style: 'btn-danger' }] })) return;
  const evRecord = { ...ev, labourBills: slOf(ev).filter(x => x.id !== b.id) };
  await commitChanges([{ store: 'events', record: evRecord, expected: ev }, ...(m.x ? [{ store: 'expenses', id: m.x.id, expected: m.x }] : [])], { check: true });
  D.events = D.events.map(e => e.id === ev.id ? evRecord : e); D.expenses = D.expenses.filter(x => x.id !== b.expId);
  await closeOverlay(); showToast('Deleted – हटवले'); refreshCurrent();
}
function sendSl(id) {
  const ev = D.events.find(e => e.id === curRef), b = slOf(ev).find(x => x.id === id); if (!b) return;
  composeWa({ title: 'Send to contractor – ठेकेदाराला पाठवा', text: l => slText(ev, b, l), phone: phoneDigits(D.vendors.find(v => v.id === slMoney(b).venId)?.phone) || '', langs: MSG_LANGS.slice(1) });
}
function labourCard(ev) {
  if (ev.outsourced) return '';
  const rows = (ev.labour?.rows || []).map(labRow);
  const lines = money(rows.reduce((s, r) => s + lineAmt(r) + labKept(ev, rows, r), 0));
  const bill = ev.labour?.billTotal || 0, adj = bill ? money(bill - lines) : 0;
  const shifts = rows.filter(r => !isExtra(r) && !isJob(r)).reduce((s, r) => s + heads(r), 0);
  const hasNeeds = (LO.planOf(ev)?.needs || []).some(n => !n.cancel), hasOrders = LO.ordersOf(ev).length > 0;
  const iss = labHasCheck(ev) && eventStage(ev) !== 'held' ? LO.labourReadiness(ev, new Date(), D.vendors).issues : [];
  // Contractors in the order their lines were added; lines with no (or a removed) contractor last
  const groups = new Map();
  for (const r of rows) { const k = r.venId && D.vendors.some(v => v.id === r.venId) ? r.venId : ''; (groups.get(k) || groups.set(k, []).get(k)).push(r); }
  for (const v of loVens(ev)) if (!groups.has(v)) groups.set(v, []);
  const keys = [...groups.keys()].sort((x, y) => (x === '') - (y === ''));
  const byDay = labOvBy === 'day' && hasNeeds, old = rows.length || hasNeeds || hasOrders;   // old: recorded the earlier, detailed way
  const simple = slOf(ev), slCost = money(simple.reduce((s, b) => s + slMoney(b).cost, 0)), slN = simple.reduce((s, b) => s + b.lines.reduce((t, l) => t + l.n, 0), 0), n = shifts + slN;
  const paidAdj = money([...new Set(Object.values(ev.labour?.expIds || {}))].reduce((s, id) => s + (Number(D.expenses.find(x => x.id === id)?.adj) || 0), 0));   // closed when paid (6.9.0)
  const total = `<div class="row" style="min-height:48px"><div class="row-body title-sm">${n ? tr(`Total · ${n} shift${n === 1 ? '' : 's'}`, `एकूण · ${n} शिफ्ट`) : tr('Total', 'एकूण')}</div><div class="amt-md">${fmtCurrency(money((bill || lines) + paidAdj + slCost))}</div></div>`;
  return `<section id="lab-ov">
    <div class="sec"><span class="sec-title">${tr('Labour &amp; cooks', 'मजूर व आचारी')}</span>
      <button type="button" class="btn-sm" data-action="lab-new" aria-expanded="${labOvAdd}">${icon('plus', 16)}${tr('Add', 'जोडा')}</button>
      ${old ? `<button type="button" class="btn-sm" data-action="lab-edit" aria-label="Full labour sheet">${icon('pencil', 16)}${tr('Edit', 'बदला')}</button>` : ''}</div>
    <div class="lab-ov-add"${labOvAdd ? '' : ' hidden'}>
      <button type="button" class="btn-sm lab-ov-main" data-action="sl-add" aria-label="Workers and bill">${icon('plus', 16)}${tr('Workers', 'मजूर')}</button>
      <button type="button" class="btn-sm" data-action="lab-cook" aria-label="Add a cook">${icon('plus', 16)}${tr('Cook', 'आचारी')}</button>
      <button type="button" class="btn-sm" data-action="lab-extra" aria-label="Add another charge">${icon('plus', 16)}${tr('Other charge', 'इतर खर्च')}</button>
      <div class="meta sl-detail">${tr('Detailed way (bookings, who came, rates):', 'सविस्तर पद्धत (बुकिंग, हजेरी, दर):')}</div>
      <button type="button" class="btn-sm" data-action="lab-add" aria-label="Plan shifts">${tr('Plan shifts', 'शिफ्ट नियोजन')}</button>
      ${old ? '' : `<button type="button" class="btn-sm" data-action="lab-edit" aria-label="Full labour sheet">${tr('Labour sheet', 'मजूर यादी')}</button>`}</div>
    ${simple.length ? `<div id="sl-list">${simple.map(b => slCard(ev, b)).join('')}</div>` : ''}${slUnpaid(ev)}
    ${labourIssuesBlock(ev)}
    ${hasNeeds ? `<div class="seg lab-ov-by" role="group" aria-label="Show labour"><button type="button" data-action="lab-ov-by" data-id="ven" aria-pressed="${!byDay}">${tr('By contractor', 'ठेकेदारानुसार')}</button><button type="button" data-action="lab-ov-by" data-id="day" aria-pressed="${byDay}">${tr('By day', 'दिवसानुसार')}</button></div>` : ''}
    ${old ? `<div id="labour-card">${byDay ? labOvByDay(ev) : `<div id="lab-send">${keys.map(k => labOvCard(ev, k, groups.get(k), iss, rows)).join('')}</div>${labOvUnassigned(ev)}`}
      ${rows.length ? `<div class="card list lab-ov-total">${adj ? `<div class="row" style="min-height:44px">
        <div class="row-ic">${icon('pencil', 18)}</div>
        <div class="row-body"><div class="title-sm">${tr('Bill adjustment', 'बिल फरक')}</div><div class="meta">${tr(`Contractor's bill ${fmtCurrency(bill)}`, `ठेकेदाराचे बिल ${fmtCurrency(bill)}`)}</div></div>
        <div class="amt-sm">${adj > 0 ? '+' : '−'}${fmtCurrency(Math.abs(adj))}</div></div>` : ''}
      ${paidAdj ? `<div class="row" style="min-height:44px"><div class="row-body title-sm">${tr('Adjusted when paid', 'पैसे देताना फरक')}</div><div class="amt-sm">${paidAdj > 0 ? '+' : '−'}${fmtCurrency(Math.abs(paidAdj))}</div></div>` : ''}${total}</div>` : ''}</div>`
      : simple.length > 1 && slCost ? `<div class="card list lab-ov-total">${total}</div>` : simple.length ? ''
      : `<div class="card pad"><div class="meta">${tr('Add → Workers: how many on each day and shift, the bill, and what you paid. All in one place.', 'जोडा → मजूर: कोणत्या दिवशी, शिफ्टला किती, बिल आणि दिलेले पैसे. सगळे एकाच ठिकाणी.')}</div></div>`}
  </section>`;
}
// Redraws only the labour section of the open event (the By contractor / By day switch, the add choices)
// A choice under + Add was made: the choices close (phone test, 10 Dec)
function labOvDone() { if (labOvAdd) { labOvAdd = false; redrawLabourCard(); } }
function redrawLabourCard() { const ev = D.events.find(e => e.id === curRef), el = q('lab-ov'); if (ev && el) el.outerHTML = labourCard(ev); }

/* 6.6.0 (owner, 6 Dec 2026): send the menu to a cook on WhatsApp. The main cook gets the whole menu of the event, a
   specialist cook only the dishes given to them on the labour sheet. English, Marathi or Hindi. Dish names are sent as
   typed. Only what the cook needs: date, place, meal, guests, their people and time. No client name, rates or costs.
   Nothing is saved: sending a menu makes no order, no expense and no change to the labour sheet. */
const MAIN_COOK = 'Cook – स्वयंपाकी';
const CM_WORDS = {
  en: { hi: 'Namaste!', whole: 'Menu for cooking', mine: 'Your dishes to cook', date: 'Date', venue: 'Venue', guests: 'guests',
    people: n => `${n} ${n === 1 ? 'person' : 'people'}`, team: 'Your team', report: 'report', other: 'by', outside: 'comes ready, not to cook',
    work: 'Other work', close: 'Please confirm. Thank you!', none: 'No dishes yet' },
  mr: { hi: 'नमस्कार!', whole: 'स्वयंपाकासाठी मेनू', mine: 'तुमचे पदार्थ', date: 'दिनांक', venue: 'ठिकाण', guests: 'पाहुणे',
    people: n => `${n} जण`, team: 'तुमची टीम', report: 'हजर', other: 'करणार:', outside: 'तयार येईल, बनवायचे नाही',
    work: 'इतर काम', close: 'कृपया कळवा. धन्यवाद!', none: 'अजून पदार्थ नाहीत' },
  hi: { hi: 'नमस्ते!', whole: 'खाना बनाने के लिए मेनू', mine: 'आपके पकवान', date: 'तारीख', venue: 'जगह', guests: 'मेहमान',
    people: n => `${n} ${n === 1 ? 'व्यक्ति' : 'लोग'}`, team: 'आपकी टीम', report: 'हाज़िर', other: 'बनाएँगे:', outside: 'तैयार आएगा, बनाना नहीं',
    work: 'और काम', close: 'कृपया पक्का करें. धन्यवाद!', none: 'अभी पकवान नहीं' } };
const MEAL_MR = { breakfast: 'नाश्ता', lunch: 'दुपारचे जेवण', hightea: 'हाय टी', dinner: 'रात्रीचे जेवण', latenight: 'उशिरा रात्री' };
const cmMeal = (m, L) => L === 'mr' ? MEAL_MR[m] || MEALS[m] || '' : L === 'hi' ? HI_NAMES[MEALS[m]] || MEALS[m] || '' : MEALS[m] || '';
// Only the main cook is ever sent the whole menu (6.7 Stage 2b); a specialist gets their own dishes or work
const isSpecialist = r => JOB_LABOUR.includes(r.role) && r.role !== MAIN_COOK;
const cmWholeFirst = r => r.role === MAIN_COOK || (!isSpecialist(r) && !cookHasWork(r));
const cookHasWork = r => !!((r.dishes || []).length || String(r.items || '').trim());
function cookMenuText(ev, r, whole, lang, rows = ev.labour?.rows || []) {
  const L = loLang(lang), W = CM_WORDS[L], all = eventServices(ev).services, multi = m => all.filter(s => s.meal === m).length > 1;
  const label = s => { const name = s.meal ? cmMeal(s.meal, L) : ''; const when = multi(s.meal) || (s.date && s.date !== ev.date) ? fmtDate(s.date || ev.date) : '';
    return [name, when, s.time ? fmtTime(s.time) : '', Number(s.guests) > 0 ? `${s.guests} ${W.guests}` : ''].filter(Boolean).join(' · '); };
  const taken = dishesTaken(rows, r.id), key = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const mine = new Set((r.dishes || []).map(key));
  const inScope = s => r.svc ? s.id === r.svc : r.meal ? s.meal === r.meal : true;
  const blocks = [];
  for (const s of all) {
    const dishes = s.dishes.filter(d => !d.preview && String(d.name || '').trim());
    let lines;
    if (whole) lines = dishes.map(d => { const out = (d.head && !d.part) || d.src === 'buy', who = mine.has(key(d.name)) ? '' : taken.get({ meal: s.meal }, d.name) || taken.get({ svc: s.id }, d.name);
      return `• ${devName(d.name, L)}${out ? ` (${W.outside})` : who ? ` (${W.other} ${loHalf(who, L)})` : ''}`; });
    else lines = inScope(s) ? dishes.filter(d => mine.has(key(d.name))).map(d => `• ${devName(d.name, L)}`) : [];
    if (lines.length) blocks.push(`${label(s) || W.whole}:\n${lines.join('\n')}`);
  }
  // Dishes ticked earlier that are no longer on the menu are still the cook's job: listed as given
  if (!whole) { const shown = new Set(all.flatMap(s => inScope(s) ? s.dishes.map(d => key(d.name)) : []));
    const left = (r.dishes || []).filter(n => !shown.has(key(n))); if (left.length) blocks.push(left.map(n => `• ${n}`).join('\n')); }
  const work = devItems(r.items, L);
  const team = [heads(r) ? W.people(heads(r)) : '', r.time ? `${W.report} ${fmtTime(r.time)}` : ''].filter(Boolean).join(', ');
  return `${W.hi} ${whole ? W.whole : W.mine}:\n${W.date}: ${fmtDate(r.date || ev.date)}\n${W.venue}: ${placeOf(ev, true) || '-'}\n`
    + `\n${blocks.length ? blocks.join('\n\n') : W.none}\n` + (work ? `\n${W.work}: ${work}\n` : '') + (team ? `\n${W.team}: ${team}\n` : '') + `\n${W.close}`;
}
// Typed work ("Hakka Noodles, Manchurian") in the message's language, each comma-separated name on its own (6.6.0)
const devItems = (text, L) => String(text || '').trim().split(/\s*,\s*/).filter(Boolean).map(n => devName(n, L)).join(', ');
// A cook's meal, dishes or work and when, in the message's language (labour orders, 6.6.0)
const jobWhatL = (r, L) => L === 'en' ? jobWhat(r) : [r.meal ? (r.svc ? jobSvcLabel(r) : cmMeal(r.meal, L)) : '', [...(r.dishes || []).map(n => devName(n, L)), devItems(r.items, L)].filter(Boolean).join(', '),
  r.date || r.time ? [r.date ? fmtDate(r.date) : '', r.time ? fmtTime(r.time) : ''].filter(Boolean).join(' ') : ''].filter(Boolean).join(' · ');
let cmState = null;   // { evId, row, whole, lang } while the sheet is open
const cmLangDefault = () => { try { const l = localStorage.getItem('ffv2_cooklang'); if (['en', 'mr', 'hi'].includes(l)) return l; } catch {} return { mr: 'mr', hi: 'hi', hd: 'hi' }[getLang()] || 'en'; };
async function openCookMenu(ev, r) {
  if (!ev || !r) return;
  // A specialist with no dishes yet: asked for them first, never sent the whole menu instead
  if (isSpecialist(r) && !cookHasWork(r)) {
    const go = await askSheet({ title: 'Choose their dishes first – आधी पदार्थ निवडा',
      message: `${labName(r)} has no dishes yet. Only the main cook is sent the whole menu.`, actions: [{ label: 'Choose dishes – पदार्थ निवडा', value: true }] });
    if (!go) return;
    const i = labRowsOpen() ? labRows.findIndex(x => x.id === r.id) : -1;
    if (i >= 0) openLabLine(i, false); else openAddCook(r.id);
    return;
  }
  cmState = { evId: ev.id, row: { ...r }, rows: (labRowsOpen() ? labRows : ev.labour?.rows || []).map(x => ({ ...x })), whole: cmWholeFirst(r), lang: cmLangDefault() };
  q('cm-who').textContent = [labName(r), r.venId ? venName(r.venId) : ''].filter(Boolean).join(' · ');
  q('cm-lang').value = cmState.lang;
  renderCookMenu();
  openSheet('cm-modal', () => { cmState = null; });
}
const labRowsOpen = () => q('lab-modal').classList.contains('active');
function renderCookMenu() {
  if (!cmState) return;
  const ev = D.events.find(e => e.id === cmState.evId); if (!ev) return;
  const own = cookHasWork(cmState.row), main = !isSpecialist(cmState.row);
  cmState.whole = main && (cmState.whole || !own);
  q('cm-what').hidden = !main;   // a specialist has only their own dishes to send
  q('cm-what').querySelectorAll('[data-cm-what]').forEach(b => { b.setAttribute('aria-pressed', String((b.dataset.cmWhat === 'whole') === cmState.whole)); b.disabled = b.dataset.cmWhat === 'mine' && !own; });
  q('cm-preview').textContent = cookMenuText(ev, cmState.row, cmState.whole, cmState.lang, cmState.rows);
  // 6.6.2 (owner): what was given to this cook is kept, so you can see later what you asked for
  const sent = (ev.sentLog || []).filter(x => x.kind === 'menu' && x.row === cmState.row.id).reverse(), at = t => `${fmtDate(localDay(t))} ${localTime(t)}`;
  q('cm-sent').hidden = !sent.length;
  q('cm-sent').innerHTML = sent.length ? `<details><summary class="meta" style="cursor:pointer;min-height:44px;display:flex;align-items:center">${tr(`Menus given to this cook (${sent.length})`, `या आचाऱ्याला दिलेले मेनू (${sent.length})`)}</summary>`
    + sent.map(x => `<div class="meta" style="margin-top:var(--s2)">${esc(at(x.at))} · ${x.how === 'copy' ? tr('copied', 'कॉपी') : tr('opened in WhatsApp', 'व्हॉट्सॲपमध्ये उघडला')}</div><pre class="md-preview" data-nl>${esc(x.text)}</pre>`).join('') + '</details>' : '';
}
// A message given to a vendor or contractor outside an order (a cook's menu): kept on the event, newest last
async function logSent(evId, entry) {
  const ev = D.events.find(e => e.id === evId); if (!ev) return;
  try { await patchEvent(evId, { sentLog: [...(ev.sentLog || []), { id: uid('SM'), at: new Date().toISOString(), ...entry }].slice(-300) }); }
  catch (e) { showToast('WhatsApp opened, but its copy could not be saved in CaterDesk. – प्रत जतन झाली नाही', 'error'); }
}
async function sendCookMenu(how) {
  if (!cmState) return;
  const st = cmState, text = q('cm-preview').textContent, ven = D.vendors.find(v => v.id === st.row.venId), phone = phoneDigits(ven?.phone);
  const keep = words => ({ kind: 'menu', row: st.row.id, ...(st.row.venId ? { venId: st.row.venId } : {}), lang: st.lang, text: words });
  if (how === 'copy') { copyText(text); await logSent(st.evId, { ...keep(text), how: 'copy' }); renderCookMenu(); return; }
  const r = await composeWa({ title: 'Send menu – मेनू पाठवा', text, phone: phone || '' });
  if (r === 'wa' || r === 'blocked') { if (r === 'wa') await logSent(st.evId, { ...keep(composeWa.last), how: 'wa' }); else showToast('WhatsApp did not open. Try again. – व्हॉट्सॲप उघडले नाही', 'error'); }
  renderCookMenu();
}

// A line's contractor box: this worker type's contractors first, then the others, then + New (5.1.0)
function labVenBox(r, i) {
  /* v6.5.0 (S-B, CD-653-01): once a line has attendance by day or an expense, its contractor is changed only by Correct
     contractor, which refuses paid, part-paid, allocated and shared expenses. A fresh line stays freely editable. */
  const ev = labEvent(), lock = ev ? LO.contractorLocked(ev, D.expenses, r.id) : '';
  if (lock) return `<div class="field" style="margin:0 0 var(--s2)"><label>Contractor – ठेकेदार</label><div class="lab-locked"><strong>${esc(r.venId ? venName(r.venId) : 'No contractor')}</strong>
    <button type="button" class="btn-sm" data-lab-cc="${i}">${tr('Correct contractor', 'ठेकेदार दुरुस्त करा')}</button></div><div class="meta">${esc(lock)}</div></div>`;
  const [mine, inCat, others] = labContractors(isExtra(r) ? '' : r.role, r.venId || '');
  const opt = v => `<option value="${esc(v.id)}"${v.id === r.venId ? ' selected' : ''}>${esc(v.name + (v.oneTime ? ' (one-time)' : ''))}</option>`;
  return `<div class="field" style="margin:0 0 var(--s2)"><label for="lab-ven-${i}">Contractor – ठेकेदार</label><select id="lab-ven-${i}" data-k="venId" data-prev="${esc(r.venId || '')}">
    <option value="">${r.venId ? 'No contractor' : 'Choose contractor (optional)'}</option>${[...mine, ...inCat, ...others].map(opt).join('')}${NEW_VENDOR_OPTS.map(o => `<option value="${o.v}">${esc(o.l)}</option>`).join('')}</select></div>`;
}
/* 6.4.0 Labour orders (owner, 4 Dec 2026), saved from v6.5.0 Stage 2 (design rev 5 §3.2, §5, §7; CTO review of
   Stage 1). One message per contractor with only their own workers: one contractor who sends boys, PRO and helpers gets
   one order; two contractors for the same worker type get one each. Previewed first. The order asks for the number of
   people requested ("Asked for" on the sheet, or typed here), never the number who came: attendance and money stay on
   the labour sheet. Rates are left out unless switched on. No name after Namaste (owner: a saved name is often a
   nickname), no client or event name, no guest totals for shift workers, no private notes.
   v6.5.0: the order is SAVED (ev.labourOrders, with each shift line on a need in ev.labourPlan) by one checked event
   save. Save & send saves it with its message "not sent yet", then a fresh tap opens WhatsApp; Copy saves and copies.
   Opening or copying freezes the message; only the owner's "Mark sent" makes it sent (CD-651-01). Replies,
   reductions, revisions, cancellation steps and "Give the rest" are each one checked save, all logged. Nothing here
   makes, changes or removes an expense, attendance, a due or a payment. */
const loRows = (ev, venId) => (ev.labour?.rows || []).map(labRow).filter(r => r.venId === venId && !isExtra(r));
// Contractors with workers on the sheet, and any contractor holding a labour order for this event (e.g. given the rest)
const loVens = ev => [...new Set([...(ev.labour?.rows || []).filter(r => r.venId && !isExtra(r)).map(r => r.venId), ...LO.ordersOf(ev).map(o => o.venId)])]
  .filter(id => D.vendors.some(v => v.id === id));
/* Unsaved drafts (review of #133): one per contractor, so one contractor's instructions, rates, ingredients or date
   never carry over to another; each starts with rates off. All drafts are dropped when the sheet closes (any way:
   ×, Back, Escape) and rebuilt from the saved order, else from the saved labour sheet, when it opens again. */
let loState = null;   // { evId, venId, drafts: { [venId]: { date, note, rates, ingr, lang, rows: { [key]: {...} } } } }
let loDraft = null;   // the shown contractor's draft
const loNow = () => new Date().toISOString();
const loEv = () => D.events.find(e => e.id === loState?.evId) || null;
const loNeed = (ev, id) => (ev.labourPlan?.needs || []).find(n => n.id === id) || null;
/* One rule for "still to book", used by the event page and by a new booking alike (review of PR #141, 10 Dec): the planned
   number minus what is on a booking and not declined. A declined shift is still to book; its messages and reply stay. */
function labOutstanding(ev, n) {
  const rd = LO.needReadiness(ev, n, D.vendors);
  return { rd, held: labOvHeld(rd), left: labOvToBook(n, rd) };   // the same two helpers the event page uses
}
// Planned, upcoming shifts of this worker type still to book (B-23), soonest first. Shifts already on this contractor's
// open booking are left out: a shift they declined is offered to another contractor, never added twice to the same booking.
function labPlanToBook(ev, role, o = null) {
  return (LO.planOf(ev)?.needs || []).filter(n => !n.cancel && n.role === role && Number(n.req) > 0 && n.date >= today()
      && !(o?.draft.lines || []).some(l => l.kind === 'shift' && l.need === n.id && !l.gone))
    .map(n => [n, labOutstanding(ev, n).left]).filter(([, left]) => left > 0)
    .sort(([x], [y]) => (x.date + (x.time || '')).localeCompare(y.date + (y.time || '')));
}
function loNewDraft(ev, venId) {
  const o = LO.openOrderFor(ev, venId), rows = {};
  let date = ev.date;
  if (o) {
    const first = o.draft.lines.find(l => l.kind === 'shift' && !l.gone), n1 = first && loNeed(ev, first.need);
    if (n1) date = n1.date;
    for (const l of o.draft.lines) {
      if (l.gone) continue;
      if (l.kind === 'cook') { rows[l.row] = { on: true, cook: true, lineId: l.id }; continue; }
      const n = loNeed(ev, l.need), k0 = l.src || l.id, k = rows[k0] ? `${k0}#${l.id}` : k0;   // Stage 3 (K): each day of a line keeps its own entry
      rows[k] = { on: true, qty: String(l.qty), shift: n?.shift || '', time: l.time || '', role: n?.role || '', src: l.src || '', lineId: l.id, date: n && n.date !== date ? n.date : '' };
    }
  }
  /* B-23: planned shifts still to book are offered once per booking, on the first line of their worker type (two rate
     lines of one type never both get the same 10). Ticked only on a new booking from the only contractor of that type;
     otherwise offered unticked, so nothing is asked twice unless the owner ticks it. */
  const offered = new Set(), sheetRows = ev.labour?.rows || [];
  const offerPlan = (r, keyFirst) => {
    /* 6.7.1: one contractor may have two agreed rates for one worker type. A shift just entered goes to the line (rate) it
       was entered with; any other shift asks which rate, never guessed. */
    const mates = loRows(ev, venId).filter(x => !isJob(x) && x.role === r.role), pick = new Set(mates.map(x => Number(x.rate) || 0)).size > 1;
    const lineOf = n => { const id = loTickNeeds?.get(n.id); return mates.some(x => x.id === id) ? id : ''; };
    const pn = labPlanToBook(ev, r.role, o).filter(([n]) => !offered.has(n.id) && [r.id, ''].includes(lineOf(n)));
    const sole = !sheetRows.some(x => x.role === r.role && x.venId && x.venId !== venId && !LO.isExtraRow(x) && !LO.isJobRow(x));
    pn.forEach(([n, left], i) => { offered.add(n.id);
      rows[i === 0 && keyFirst ? r.id : `${r.id}#p${n.id}`] = { on: (!o && sole) || !!loTickNeeds?.has(n.id), offer: true, qty: String(left), shift: n.shift, time: n.time || '', role: r.role, src: pick ? lineOf(n) : r.id, ...(pick && !lineOf(n) ? { pick: true } : {}), date: n.date }; });
    return pn.length;
  };
  const blank = [];
  for (const r of loRows(ev, venId)) {
    if (rows[r.id]) { if (!rows[r.id].cook) { rows[r.id].role = r.role; offerPlan(r, false); } continue; }   // Book the rest: this line is on the booking already
    if (isJob(r)) { rows[r.id] = { on: !o, cook: true }; continue; }
    /* 6.6.1 (owner): the order starts from what the sheet already says, so nothing is typed twice. People: "Asked for",
       else the shift's own count; Shift: each shift with a count (a second shift on the same day gets its own line).
       The counts are read only while they are still a plan: never once attendance by day is kept for the line, a cost
       is recorded for its worker type, or the event has started (then they are who came and what is payable, not what to book). */
    const asked = Number(r.asked) > 0 ? String(r.asked) : '', paid = (D.expenses || []).some(x => x.evId === ev.id && x.cat === 'Labour' && x.head === r.role);   // any contractor: a line moved to another keeps its past
    const plan = !(LO.isDated(ev, r.id) || paid || (ev.date && ev.date <= today()));
    const shifts = plan ? SHIFT_ORDER.filter(s => Number(r.counts?.[s]) > 0) : [];
    const qtyFor = s => asked && shifts.length < 2 ? asked : s ? String(r.counts[s]) : asked;
    /* B-23 (phone test, 10 Dec): a line with no numbers of its own starts from the planned shifts of its worker type that
       nobody has been booked for yet, when this contractor is the only one supplying that type. Ticked for a new booking,
       unticked when a booking already exists; the owner still checks every box and sends it. */
    const entered = [...(loTickNeeds?.values() || [])].includes(r.id);   // just entered in Add workers for this very line
    if ((plan || entered) && !shifts.length && !asked && offerPlan(r, true)) continue;
    rows[r.id] = { on: !o, qty: qtyFor(shifts[0]), shift: shifts[0] || '', time: '', role: r.role, src: r.id };
    if (!shifts.length && !asked) blank.push(r);
    for (const s of shifts.slice(1)) rows[`${r.id}#s${s}`] = { on: !o, qty: qtyFor(s), shift: s, time: '', role: r.role, src: r.id, date: '' };
  }
  // A second line of a worker type whose planned shifts are offered already is not added empty (it could not be left out)
  for (const r of blank) if (Object.values(rows).some(x => x.offer && x.role === r.role)) delete rows[r.id];
  return { date, note: o?.draft.note || '', rates: !!o?.draft.rates, ingr: !!o?.draft.ingr, lang: o?.lang || cmLangDefault(), rows };
}
// The lines in sheet order, then lines kept on the saved order whose sheet line is gone or moved (e.g. given the rest)
function loKeys(ev, d = loDraft) {
  const sheet = loRows(ev, loState.venId).map(r => r.id), base = k => k.split('#')[0];
  return [...sheet.flatMap(id => Object.keys(d.rows).filter(k => base(k) === id)), ...Object.keys(d.rows).filter(k => !sheet.includes(base(k)))];
}
const loRowOf = (ev, k) => (ev.labour?.rows || []).map(labRow).find(r => r.id === String(k).split('#')[0]) || null;
// A line's working day (Stage 3, K): its own day when it has one, else the order's day
const loDay = (x, d = loDraft) => x?.date || d.date;
// The planned need a line will be saved on (same worker type, day and shift), for its overnight note
const loNeedOf = (ev, x, d = loDraft) => (ev.labourPlan?.needs || []).find(n => !n.cancel && n.role === x.role && n.date === loDay(x, d) && n.shift === x.shift) || null;
/* Stage 3 (K): the same sheet line on another working day is a separate order line on its own need, never merged
   with the first and never overwriting its day. Starts on the next day, shift to choose. */
let loDayN = 0;
function loAddDay(k) {
  const x = loDraft?.rows[k]; if (!x || x.cook) return;
  const base = k.split('#')[0], day = loDay(x), next = loDateOk(day) ? new Date(new Date(day + 'T00:00:00').getTime() + 86400000).toLocaleDateString('en-CA') : '';
  loDraft.rows[`${base}#n${++loDayN}`] = { on: true, qty: '', shift: '', time: '', role: x.role, src: x.src || (x.pick ? '' : base), ...(x.pick ? { pick: true } : {}), date: next };
  renderLabourOrder(true);
}
// "Fri 12 Dec" in the message's language
const fmtDayDate = (day, L) => new Date(day + 'T00:00:00').toLocaleDateString(L === 'mr' ? 'mr-IN-u-nu-latn' : L === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
function loShow(ev, venId) {
  loState.venId = venId;
  loDraft = loState.drafts[venId] ||= loNewDraft(ev, venId);
  q('lo-date').value = loDraft.date || ''; q('lo-note').value = loDraft.note; q('lo-rates').checked = loDraft.rates; q('lo-ingr').checked = loDraft.ingr;
  q('lo-lang').value = loDraft.lang;
  clearFieldErrors(); renderLabourOrder(true);
}
// The typed values, checked exactly as typed (nothing rounded): a whole number of people 1–10,000, a real date,
// a listed shift and a 24-hour time when given
const LO_MAX = 10000;
const loQtyOk = v => /^\d+$/.test(String(v ?? '').trim()) && Number(v) >= 1 && Number(v) <= LO_MAX;
const loDateOk = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !isNaN(new Date(v + 'T00:00:00')) && new Date(v + 'T00:00:00').toLocaleDateString('en-CA') === v;
const loTimeOk = v => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
// Added up only when each worker type is on one line; the same type on two lines may be the same people on two shifts
const loTotal = rows => new Set(rows.map(r => r.role)).size === rows.length;
/* Message words in the order's language (Marathi messages, design §7.3). Worker types and shifts use the sheet's own
   two names ("Boys – बॉईज"): the English half in English, the Marathi half in Marathi. */
const LO_WORDS = {
  en: { order: 'Staff booking', cook: 'Cooking team booking', revision: 'Updated staff booking (this replaces the earlier one)',
    reduction: 'Fewer people needed. Updated staff booking (this replaces the earlier one)', date: 'Date', venue: 'Venue', at: 'At the venue',
    need: 'Team needed', total: 'Total', people: n => `${n} ${n === 1 ? 'person' : 'people'}`, report: 'report', per: 'per shift',
    cooking: 'Cooking work', team: 'team size: please tell us how many', guests: 'guests', agreed: 'agreed', transport: 'with transport',
    ingr: 'Ingredients: provided by us', note: 'Instructions', late: 'ends after midnight', gone: 'No longer needed', close: 'Please confirm availability and numbers. Thank you!',
    cancelled: 'Staff booking cancelled', dont: 'Please do not send', sorry: 'Sorry for the trouble. Please reply so we know you got this. Thank you!', hi: 'Namaste!' },
  mr: { order: 'स्टाफ बुकिंग', cook: 'स्वयंपाक टीम बुकिंग', revision: 'बदललेले स्टाफ बुकिंग (आधीच्या ऐवजी)',
    reduction: 'कमी लोक हवेत. बदललेले स्टाफ बुकिंग (आधीच्या ऐवजी)', date: 'दिनांक', venue: 'ठिकाण', at: 'ठिकाणी',
    need: 'लागणारी टीम', total: 'एकूण', people: n => `${n} जण`, report: 'हजर', per: 'प्रति शिफ्ट',
    cooking: 'स्वयंपाक काम', team: 'किती जण: कृपया कळवा', guests: 'पाहुणे', agreed: 'ठरलेले', transport: 'वाहतुकीसह',
    ingr: 'सामान: आमच्याकडून', note: 'सूचना', late: 'मध्यरात्रीनंतर संपेल', gone: 'आता नको', close: 'कृपया उपलब्धता व संख्या कळवा. धन्यवाद!',
    cancelled: 'स्टाफ बुकिंग रद्द', dont: 'कृपया पाठवू नका', sorry: 'त्रासाबद्दल क्षमस्व. मिळाल्याचे कळवा. धन्यवाद!', hi: 'नमस्कार!' },
  hi: { order: 'स्टाफ बुकिंग', cook: 'रसोई टीम बुकिंग', revision: 'बदली हुई स्टाफ बुकिंग (पहले वाली की जगह)',
    reduction: 'कम लोग चाहिए. बदली हुई स्टाफ बुकिंग (पहले वाली की जगह)', date: 'तारीख', venue: 'जगह', at: 'जगह पर',
    need: 'ज़रूरी टीम', total: 'कुल', people: n => `${n} ${n === 1 ? 'व्यक्ति' : 'लोग'}`, report: 'हाज़िर', per: 'प्रति शिफ्ट',
    cooking: 'रसोई का काम', team: 'कितने लोग: कृपया बताएँ', guests: 'मेहमान', agreed: 'तय', transport: 'भाड़े के साथ',
    ingr: 'सामान: हमारी तरफ़ से', note: 'निर्देश', late: 'आधी रात के बाद खत्म', gone: 'अब नहीं चाहिए', close: 'कृपया उपलब्धता और संख्या बताएँ. धन्यवाद!',
    cancelled: 'स्टाफ बुकिंग रद्द', dont: 'कृपया न भेजें', sorry: 'तकलीफ़ के लिए माफ़ी. मिलने पर जवाब दें. धन्यवाद!', hi: 'नमस्ते!' } };
/* Hindi names for the sheet's worker types, shifts and meals (6.6.0). A name not listed (one typed or added later)
   is written in English. */
const HI_NAMES = { 'Rojiya Labour': 'रोजिया मज़दूर', 'Boys': 'बॉयज़', 'Ghati': 'घाटी', 'Cook': 'रसोइया', 'Chinese Cook': 'चाइनीज़ रसोइया',
  'Specialist Cook': 'स्पेशल रसोइया', 'Roti Cook (Puri / Phulka)': 'रोटी रसोइया (पूरी / फुलका)', 'Starter / Farsan Labour': 'स्टार्टर / फरसाण मज़दूर',
  'Sweet Labour': 'मिठाई मज़दूर', 'Helper Staff': 'हेल्पर', 'Roti Labour': 'रोटी मज़दूर', 'Cleaner / Washing': 'सफ़ाई / बर्तन', 'PRO': 'पी.आर.ओ.',
  'Supervisor': 'सुपरवाइज़र', 'Manager': 'मैनेजर', 'House Keeping': 'हाउसकीपिंग', 'Security': 'सिक्योरिटी', 'Valet': 'वैले पार्किंग',
  'Loading / Unloading Labour': 'लोडिंग / अनलोडिंग मज़दूर', 'Morning': 'सुबह', 'Evening': 'शाम', 'Night': 'रात', 'Full day': 'पूरा दिन',
  'Loading': 'लोडिंग', 'Late': 'लेट', 'Breakfast': 'नाश्ता', 'Lunch': 'दोपहर का खाना', 'High tea': 'हाई टी', 'Dinner': 'रात का खाना', 'Late night': 'देर रात' };
// 6.6.1 (owner): messages never call people "labour": "Rojiya Labour" is sent as "Rojiya team" (मजूर / मज़दूर → टीम)
const noLabour = t => String(t).replace(/\bLabour\b/g, 'team').replace(/\blabour\b/g, 'team').replace(/मज़दूर|मजूर/g, 'टीम');
const loHalf = (pair, lang) => { const [en, mr] = String(pair || '').split(' – '); return noLabour(lang === 'mr' && mr ? mr : lang === 'hi' ? HI_NAMES[en] || en : en); };
const loLang = l => ['mr', 'hi'].includes(l) ? l : 'en';
// The message for the shown draft: the same words the preview shows are the words saved and sent
/* CD-653-05 (CTO Stage 3 review): when the order as it would be saved is known (`saved` = { ev, order }), every shift
   line is written from its stored terms (LO.currentTerms): the same day, shift, reporting time (the line's own, else the
   planned need's), overnight mark and quantity the app records. The draft is used only while the sheet has errors. */
function labourOrderText(ev, venId, d = loDraft, kind = 'order', gone = [], saved = null) {
  const L = loLang(d.lang), W = LO_WORDS[L];
  const keys = loKeys(ev, d).filter(k => d.rows[k]?.on);
  const shiftKeys = keys.filter(k => !d.rows[k].cook), jobs = keys.filter(k => d.rows[k].cook).map(k => loRowOf(ev, k)).filter(Boolean);
  const o = k => d.rows[k], qty = k => loQtyOk(o(k).qty) ? Number(String(o(k).qty).trim()) : 0;
  const items = saved ? LO.currentTerms(saved.ev, saved.order).lines.filter(t => t.kind === 'shift').map(t => {
      const l = saved.order.draft.lines.find(x => x.id === t.id), r = l?.src ? (saved.ev.labour?.rows || []).find(x => x.id === l.src) : null;
      return { role: t.role, day: t.date, shift: t.shift, time: t.time, ends: t.ends, qty: t.qty, rate: Number(r?.rate) || 0 }; })
    : shiftKeys.map(k => { const x = o(k), n = loNeedOf(ev, x, d), r = loRowOf(ev, k);
      return { role: x.role, day: loDay(x, d), shift: x.shift, time: x.time || n?.time || '', ends: n?.ends || 'same', qty: qty(k), rate: Number(r?.rate) || 0 }; });
  const lineOf = t => { const when = [SHIFTS[t.shift] ? loHalf(SHIFTS[t.shift], L) : '', t.time && loTimeOk(t.time) ? `${W.report} ${fmtTime(t.time)}` : '', t.ends === 'next' ? W.late : ''].filter(Boolean).join(', ');
    return `• ${loHalf(t.role, L)} – ${t.qty || '?'}${when ? ` (${when})` : ''}${d.rates && t.rate > 0 ? ` @ ${fmtCurrency(t.rate)} ${W.per}` : ''}`; };
  const SO = ['m', 'f', 'e', 'n', 'l', 't'], byShift = (a, b) => (a.time && b.time && loTimeOk(a.time) && loTimeOk(b.time) ? a.time.localeCompare(b.time) : 0) || SO.indexOf(a.shift) - SO.indexOf(b.shift);   // within a day: by reporting time when both have one
  const days = [...new Set(items.map(t => t.day))].sort(), multi = days.length > 1;
  const lines = multi ? days.flatMap(day => [`${loDateOk(day) ? fmtDayDate(day, L) : '?'}:`, ...items.filter(t => t.day === day).sort(byShift).map(lineOf)]) : items.map(lineOf);
  const total = items.reduce((s, t) => s + (t.qty || 0), 0);
  // A cook's team size: the number given, or left to the contractor; with rates on, the agreed charge only (never the final bill)
  const cooks = jobs.map(r => `• ${loHalf(r.role, L)} – ${[heads(r) ? W.people(heads(r)) : W.team, jobWhatL(r, L), jobGuests(ev, r) ? `${jobGuests(ev, r)} ${W.guests}` : '',
    d.rates && Number(r.rate) > 0 ? `${W.agreed} ${fmtCurrency(Number(r.rate))}${r.fareIn ? ` ${W.transport}` : ''}` : ''].filter(Boolean).join(' · ')}`);
  const venue = jobs.length ? venueNotes(ev, 'cook', L) : '', note = String(d.note || '').trim();
  const head = kind === 'revision' ? W.revision : kind === 'reduction' ? W.reduction : shiftKeys.length ? W.order : W.cook;
  return `${W.hi} ${head}:\n`
    + (multi ? '' : `${W.date}: ${loDateOk(days[0] || d.date) ? fmtDate(days[0] || d.date) : '?'}\n`) + `${W.venue}: ${placeOf(ev, true) || '-'}\n` + (venue ? `${W.at}: ${venue}\n` : '')
    + (lines.length ? `\n${W.need}:\n${lines.join('\n')}\n` + (!multi && loTotal(items.map(t => ({ role: t.role }))) && items.length > 1 ? `${W.total}: ${W.people(total)}\n` : '') : '')
    + (cooks.length ? `\n${W.cooking}:\n${cooks.join('\n')}\n` + (d.ingr ? `${W.ingr}\n` : '') : '')
    + (gone.length ? `\n${W.gone}:\n${gone.map(g => `• ${loTermText(g, L, multi)}`).join('\n')}\n` : '')
    + (note ? `\n${W.note}: ${note}\n` : '') + `\n${W.close}`;
}
/* The cancellation message: what the contractor was last told (the newest SENT order, revision or reduction; if none
   was marked sent, the newest one shown), so they know exactly which people not to send */
function loCancelText(ev, order) {
  const L = loLang(order.lang), W = LO_WORDS[L];
  const ms = (order.messages || []).filter(m => m.kind !== 'cancel' && ['opened', 'copied', 'sent'].includes(m.status));
  const m = ms.filter(x => x.status === 'sent').at(-1) || ms.at(-1);
  const ls = m?.terms?.lines || [], date = ls.find(t => t.date)?.date || ev.date, multi = new Set(ls.filter(t => t.kind === 'shift').map(t => t.date)).size > 1;
  return `${W.hi} ${W.cancelled}.\n` + (multi ? '' : `${W.date}: ${fmtDate(date)}\n`) + `${W.venue}: ${placeOf(ev, true) || '-'}\n`
    + (ls.length ? `\n${W.dont}:\n${ls.map(t => `• ${loTermText(t, L, multi)}`).join('\n')}\n` : '') + `\n${W.sorry}`;
}
// One promised line in words: worker type, how many, and for a shift line its day, shift and reporting time (CD-653-05)
function loTermText(t, L, withDay = true) {
  if (t.kind !== 'shift') return loHalf(t.role, L);
  const when = [withDay && t.date && loDateOk(t.date) ? fmtDayDate(t.date, L) : '', SHIFTS[t.shift] ? loHalf(SHIFTS[t.shift], L) : '', t.time && loTimeOk(t.time) ? `${LO_WORDS[L].report} ${fmtTime(t.time)}` : '', t.ends === 'next' ? LO_WORDS[L].late : ''].filter(Boolean).join(', ');
  return `${loHalf(t.role, L)} – ${t.qty}${when ? ` (${when})` : ''}`;
}
function openLabourOrder(venId) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const vens = loVens(ev); if (!vens.length) return;
  if (!vens.includes(venId)) venId = vens[0];
  loState = { evId: ev.id, venId, drafts: {} };
  q('lo-who').innerHTML = vens.map(id => `<option value="${esc(id)}"${id === venId ? ' selected' : ''}>${esc(venName(id))}</option>`).join('');
  q('lo-who-f').hidden = vens.length < 2;
  loShow(ev, venId);
  openSheet('lo-modal', () => { loState = null; loDraft = null; clearFieldErrors(); loMsg(''); refreshCurrent(); if (q('lab-modal').classList.contains('active') && labView !== 'costs') renderLabView(); });   // no error state left behind
}
// Each wrong or missing box, by its own id, with what to fix
function loErrors(ev) {
  const err = {};
  const follows = loKeys(ev).some(k => loDraft.rows[k]?.on && !loDraft.rows[k].cook && !loDraft.rows[k].date);
  if (follows && !loDateOk(loDraft.date)) err['lo-date'] = loDraft.date ? 'Not a real date – तारीख चुकीची' : 'Choose the date – तारीख निवडा';   // plain text: field messages are written as text
  const slots = new Set();
  for (const k of loKeys(ev)) {
    const o = loDraft.rows[k]; if (!o?.on || o.cook) continue;
    if (o.date && !loDateOk(o.date)) err[`lo-d-${k}`] = 'Not a real date – तारीख चुकीची';
    // Two entries for the same line, day and shift would be one need: never merged silently (K)
    const slot = `${o.src || k.split('#')[0]}|${loDay(o)}|${o.shift}`;
    if (o.shift && slots.has(slot)) err[`lo-s-${k}`] = 'This day and shift is already on this order – हा दिवस/शिफ्ट आधीच आहे';
    slots.add(slot);
    const v = String(o.qty ?? '').trim();
    if (!loQtyOk(v)) err[`lo-q-${k}`] = !v ? 'How many? – किती?' : `Whole number 1–${LO_MAX.toLocaleString('en-IN')} – पूर्ण संख्या`;
    if (o.pick && !o.src) err[`lo-r-${k}`] = 'Choose the rate – दर निवडा';
    if (!SHIFTS[o.shift]) err[`lo-s-${k}`] = 'Choose a shift – शिफ्ट निवडा';   // v6.5.0: an order line is for one day and shift
    if (!loTimeOk(o.time)) err[`lo-t-${k}`] = 'Not a real time – वेळ चुकीची';
  }
  return err;
}
// What saving the shown draft would store (the module's own rules), for the preview and for the save itself
function loForm(ev) {
  const d = loDraft, lines = [];
  for (const k of loKeys(ev)) {
    const x = d.rows[k]; if (!x?.on) continue;
    if (x.cook) { const r = loRowOf(ev, k); lines.push({ kind: 'cook', row: k, qty: r && heads(r) > 0 ? heads(r) : null }); continue; }
    lines.push({ kind: 'shift', src: x.src || '', role: x.role, date: loDay(x, d), shift: x.shift, time: x.time || '', qty: Number(String(x.qty).trim()) });
  }
  return { venId: loState.venId, lang: d.lang, note: d.note, rates: d.rates, ingr: d.ingr, lines };
}
/* 6.6.1 (owner): the message can be edited before it goes. The owner's own words are sent and saved as the message;
   the numbers CaterDesk keeps (people, day, shift) still come from the boxes. null = CaterDesk's own words. */
function loOwnText() {
  const t = loDraft?.text;
  if (t == null) return null;
  if (!t.trim()) throw new Error(tr('The message is empty: write it, or tap Use CaterDesk’s words', 'संदेश रिकामा आहे'));
  return nameFreeGreeting(t.trim());   // saved exactly as it leaves the phone (never a name after Namaste)
}
/* Nothing new in the order, but the contractor should get it again: in another language, or in the owner's edited
   words. Sent as the same kind as before (an order stays an order; anything later is an update). */
function loResend(o, own) {
  const m = LO.lastShown(o);
  if (!m || m.kind === 'cancel' || o.cancel) return '';
  return m.lang !== o.lang || (own != null && own !== m.text) ? (m.kind === 'order' ? 'order' : 'revision') : '';
}
// Worker types the contractor was shown and that this message drops (a reduction or revision says so in words)
function loGone(ev, order) {
  const m = (order.messages || []).filter(x => x.kind !== 'cancel' && ['opened', 'copied', 'sent'].includes(x.status)).at(-1);
  if (!m) return [];
  const now = new Set(LO.currentTerms(ev, order).lines.map(t => t.id));
  return m.terms.lines.filter(t => !now.has(t.id));   // each with its day, shift and time (CD-653-05)
}
/* The save, worked out without saving: the stored order and plan after Save & send / Copy, the kind of message and its
   words. Throws (nothing saved) if the module refuses. */
function loPlan(ev, now = loNow()) {
  const saved = LO.saveOrderDraft(ev, loForm(ev), uid, now);
  let next = { ...ev, labourOrders: saved.labourOrders, labourPlan: saved.labourPlan };
  const o = next.labourOrders.find(x => x.id === saved.orderId), own = loOwnText(), kind = LO.messageKind(next, o) || loResend(o, own);
  if (!kind) return { orderId: o.id, kind: '', fields: { labourOrders: saved.labourOrders, labourPlan: saved.labourPlan } };
  const text = own ?? labourOrderText(next, loState.venId, loDraft, kind, kind === 'order' ? [] : loGone(next, o), { ev: next, order: o });
  const m = LO.prepareMessage(next, o.id, text, now, kind);
  return { orderId: o.id, kind, v: m.v, text, fields: { labourOrders: m.labourOrders, labourPlan: saved.labourPlan } };
}
/* One checked save of the event: the orders, the plan when given, and 6.4.0's cook `confirmed` tick recalculated from
   the orders in the same save (§6.3). patchEvent → putChecked refuses a stale copy, and db.js refuses any change to
   history (labourHistoryProblem) inside the same transaction. */
async function loSave(fields) {
  const ev = loEv(); if (!ev) throw new Error('This event is no longer here');
  const patch = { labourOrders: fields.labourOrders };
  if (fields.labourPlan) patch.labourPlan = fields.labourPlan;
  const rows = LO.syncCookFlags(ev, fields.labourOrders, D.vendors);
  if (rows) patch.labour = { ...ev.labour, rows };
  return patchEvent(ev.id, patch);
}
// After a save, the shown draft is rebuilt from what was stored
function loReload() {
  const ev = loEv(); if (!ev || !loState) return;
  delete loState.drafts[loState.venId];
  const vens = loVens(ev);   // a contractor just given the rest appears in the list
  q('lo-who').innerHTML = vens.map(id => `<option value="${esc(id)}"${id === loState.venId ? ' selected' : ''}>${esc(venName(id))}</option>`).join('');
  q('lo-who-f').hidden = vens.length < 2;
  loShow(ev, loState.venId);
}
async function loDo(fn, ok) {
  const ev = loEv(); if (!ev) return false;
  try { const r = fn(ev); if (r && r.changed === false) { loReload(); return true; } await loSave(r); }
  // A refused or failed save keeps what the owner typed (the draft is not rebuilt from the stored order)
  catch (e) { renderLabourOrder(true); loMsg(esc(e.message || 'Could not save. Nothing was saved. – जतन झाले नाही')); return false; }
  loReload(); if (ok) showToast(ok); return true;
}
const LO_STATE = { draft: ['Saved, not sent yet', 'जतन, अजून पाठवले नाही'], untold: ['Change not yet told', 'बदल अजून कळवला नाही'],
  opened: ['WhatsApp opened – not marked sent', 'WhatsApp उघडले – पाठवले म्हणून नोंद नाही'], copied: ['Copied – not marked sent', 'कॉपी केले – पाठवले म्हणून नोंद नाही'],
  sent: ['Sent – awaiting reply', 'पाठवले – उत्तराची वाट'], partly: ['Partly confirmed', 'काही पक्के'], confirmed: ['Confirmed', 'पक्के'], declined: ['Declined', 'नकार'],
  review: ['Check this order', 'ऑर्डर तपासा'], cancelled: ['Cancelled', 'रद्द'],
  ack: ['Fewer people told – waiting for them to accept', 'कमी संख्या कळवली – होकाराची वाट'] };
const LO_PROBLEM = { 'event-moved': ['The event date changed: check the days', 'कार्यक्रमाची तारीख बदलली: दिवस तपासा'],
  'need-removed': ['A line\'s day and shift is no longer in the plan', 'एका ओळीचा दिवस/शिफ्ट आता नाही'], 'line-removed': ['A cook line was removed from the sheet', 'एक आचारी ओळ काढली'],
  'contractor-removed': ['This contractor was removed from Vendors', 'हा ठेकेदार काढला'] };
// The order's own state in words, with what can be done next (each a separate tap)
function loStatusHtml(ev, o) {
  if (!o) return '';
  const st = LO.orderState(ev, o, D.vendors), btn = (a, en, mr, extra = '') => `<button type="button" class="btn-sm" data-action="${a}"${extra}>${tr(en, mr)}</button>`;
  const pend = LO.awaitingSent(o), parts = [];
  let words = tr(...LO_STATE[st.state === 'prepared' ? 'draft' : st.state] || LO_STATE.draft);
  if (st.state === 'cancelled') {
    const c = o.cancel, m = (o.messages || []).filter(x => x.kind === 'cancel').at(-1);
    words += ' · ' + (c.ack ? tr('cancellation acknowledged', 'रद्द केल्याचे कळले') : c.comm === 'sent' ? tr('cancellation sent – not acknowledged yet', 'रद्द कळवले – उत्तर नाही')
      : !LO.wasShown(o) ? '' : m && m.status !== 'prepared' ? tr('cancellation opened – not marked sent', 'रद्द संदेश उघडला – पाठवले नोंद नाही')
      : tr('contractor not told yet: they still expect the people', 'ठेकेदाराला अजून कळवले नाही'));
    if (c.comm !== 'sent' && LO.wasShown(o)) parts.push(m && m.status === 'prepared' || !m ? btn('lo-cxl-send', 'Send cancellation', 'रद्द कळवा') : btn('lo-sent', 'Mark cancellation sent', 'रद्द पाठवले', ` data-id="${m.v}"`));
    if (c.comm === 'sent' && !c.ack) parts.push(btn('lo-cxl-ack', 'Contractor acknowledged', 'ठेकेदाराने मान्य केले'));
    if (c.comm !== 'sent') parts.push(btn('lo-withdraw', 'Take back the cancellation', 'रद्द मागे घ्या'));
  } else {
    if (st.state === 'review') words += ': ' + st.problems.map(p => tr(...LO_PROBLEM[p.problem])).join(' · ');
    if (st.state === 'untold') words += ': ' + tr('tap Save & send to tell them', 'कळवण्यासाठी जतन व पाठवा दाबा');
    // They replied to a message never marked sent: the reply counts, the message is still not recorded as sent
    if (st.unsent) words += ' · ' + tr('they replied, but the message is not marked sent', 'उत्तर आले, पण पाठवले नोंद नाही');
    if (st.state === 'review' && st.problems.some(p => p.problem === 'event-moved')) parts.push(btn('lo-days', 'I have checked the days', 'दिवस तपासले'));
    if (pend) parts.push(btn('lo-sent', 'Mark sent', 'पाठवले', ` data-id="${pend.v}"`));
    if ((o.messages || []).some(m => m.status === 'prepared')) parts.push(btn('lo-again', 'Send on WhatsApp', 'WhatsApp वर पाठवा'));
    if (LO.wasShown(o)) parts.push(btn('lo-cancel', 'Cancel order', 'ऑर्डर रद्द'));
  }
  parts.push(btn('lo-delete', 'Delete order', 'ऑर्डर काढा'));
  // Lines removed after the contractor confirmed them: the removal was sent; record their acceptance (line stays removed)
  const removed = o.cancel ? [] : (o.draft.lines || []).filter(l => LO.removalAck(o, l).pending);
  const rmHtml = removed.map(l => { const a = LO.removalAck(o, l), role = short(l.kind === 'cook' ? loRowOf(ev, l.row)?.role : loNeed(ev, l.need)?.role);
    return `<div class="meta" data-lo-removed="${esc(l.id)}" style="display:flex;flex-wrap:wrap;gap:var(--s2);align-items:center;margin-top:var(--s2)"><span class="due">${tr(`${esc(role)}: removed (they had confirmed ${a.confirmed}) – not accepted yet`, `${esc(role)}: काढले (आधी ${a.confirmed} पक्के) – होकार नाही`)}</span>${btn('lo-ack-rm', 'They accepted', 'त्यांनी मान्य केले', ` data-id="${esc(l.id)}"`)}</div>`; }).join('');
  if ((o.log || []).length > 1) parts.push(btn('lo-history', 'History', 'इतिहास'));
  return `<div class="meta" data-lo-state="${esc(st.state)}" style="margin-bottom:var(--s2)">${words}</div>${parts.length ? `<div class="lo-acts" style="display:flex;flex-wrap:wrap;gap:var(--s2)">${parts.join('')}</div>` : ''}${rmHtml}`;
}
// One line's reply in words: confirmed (for how many), declined, changed since, or still to be answered
function loLineHtml(ev, o, lineId) {
  const l = o && !o.cancel ? o.draft.lines.find(x => x.id === lineId && !x.gone) : null;
  if (!l || !LO.wasShown(o)) return '';
  const c = LO.lineConfirmation(ev, o, l), shown = (o.messages || []).some(m => ['opened', 'copied', 'sent'].includes(m.status) && m.kind !== 'cancel' && m.terms.lines.some(t => t.id === l.id));
  const sent = (o.messages || []).some(m => m.status === 'sent' && m.kind !== 'cancel' && m.terms.lines.some(t => t.id === l.id)), ack = LO.reductionAck(o, l);
  const words = ack.pending ? `<span class="due" data-lo-ack>${tr(`Told ${l.qty}; they had confirmed ${ack.confirmed}: not accepted yet`, `${l.qty} कळवले; आधी ${ack.confirmed} पक्के: होकार नाही`)}</span>`
    : c.state === 'valid' ? (l.kind === 'cook' ? tr('Accepted', 'होकार') : (c.to ?? 0) >= l.qty ? tr(`Confirmed ${c.to}`, `${c.to} पक्के`) + ((c.to ?? 0) > l.qty ? ` <span class="due">${tr(`${c.to - l.qty} more than asked`, `${c.to - l.qty} जास्त`)}</span>` : '')
      : `<span class="due">${tr(`Confirmed ${c.to} of ${l.qty}`, `${l.qty} पैकी ${c.to} पक्के`)}</span>`)
    : c.state === 'declined' ? `<span class="due">${tr('Declined', 'नकार')}</span>` : c.state === 'changed' ? `<span class="due">${tr('Changed since they confirmed: confirm again', 'बदल झाला: पुन्हा विचारा')}</span>`
    : sent ? tr('Awaiting reply', 'उत्तराची वाट') : tr('Not marked sent yet', 'पाठवले नोंद नाही');
  const unsentReply = c.state === 'valid' && !sent ? ` <span class="meta" data-lo-unsent>${tr('· message not marked sent', '· पाठवले नोंद नाही')}</span>` : '';
  const rest = LO.lineUnfilled(ev, o, l);
  return `<div class="meta" data-lo-reply="${esc(l.id)}" style="display:flex;flex-wrap:wrap;gap:var(--s2);align-items:center;margin-top:var(--s1)"><span>${words}${unsentReply}</span>`
    + (shown ? `<button type="button" class="btn-sm" data-action="lo-reply" data-id="${esc(l.id)}">${tr('Reply', 'उत्तर')}</button>` : '')
    + (rest > 0 ? `<button type="button" class="btn-sm" data-action="lo-give" data-id="${esc(l.id)}">${tr(`Give the other ${rest} to another contractor`, `उरलेले ${rest} दुसऱ्याला द्या`)}</button>` : '') + `</div>`;
}
function renderLabourOrder(rebuild) {
  const ev = loEv(); if (!ev || !loDraft) return;
  const ven = D.vendors.find(v => v.id === loState.venId), phone = phoneDigits(ven?.phone);
  const order = LO.openOrderFor(ev, loState.venId) || LO.ordersOf(ev).filter(o => o.venId === loState.venId).at(-1) || null;
  const live = order && !order.cancel ? order : null;
  if (rebuild) {
    const keys = loKeys(ev);
    q('lo-rows').innerHTML = keys.map(k => { const x = loDraft.rows[k], r = loRowOf(ev, k), on = `<label class="check-row" style="margin:0"><input type="checkbox" data-lo-k="on"${x.on ? ' checked' : ''}><span>${tr('On this order', 'या ऑर्डरमध्ये')}</span></label>`;
      return x.cook ? `
      <div class="row" style="min-height:52px;flex-wrap:wrap" data-lo-job="${esc(k)}" data-lo-line="${esc(k)}"><div class="row-ic">${icon('users', 18)}</div>
        <div class="row-body"><div class="title-sm" data-nl>${esc(r ? labName(r) : tr('Cook line removed from the sheet', 'आचारी ओळ काढली'))}</div>
          ${r ? `<div class="meta">${stageChip(r)} ${esc([heads(r) ? `${heads(r)} ${heads(r) === 1 ? 'person' : 'people'}` : '', jobWhat(r)].filter(Boolean).join(' · '))}${heads(r) ? '' : ` <span data-lo-team>${tr('team size: contractor tells us', 'किती जण: ठेकेदार सांगेल')}</span>`}</div>` : ''}
          ${live ? on : ''}${loLineHtml(ev, live, x.lineId)}</div></div>` : `
      <div class="lo-line" data-lo-line="${esc(k)}">
        <div class="title-sm" data-nl>${esc(short(x.role))}${!r ? ` <span class="meta">${tr('· not on your sheet for this contractor', '· या ठेकेदाराच्या यादीत नाही')}</span>` : x.offer || x.lineId || Number(r.asked) > 0 || Object.values(r.counts || {}).some(n => Number(n) > 0) ? '' : ` <span class="meta">${tr('· no numbers on the sheet yet', '· यादीत संख्या नाही')}</span>`}</div>
        ${live && !(k.includes('#') && !x.lineId && !x.offer) ? on : ''}
        <div class="lo-grid">
          <div class="field" style="margin:0"><label for="lo-d-${esc(k)}">${tr('Day', 'दिवस')}</label><input type="date" id="lo-d-${esc(k)}" data-lo-k="date" value="${esc(loDay(x))}"></div>
          <div class="field${x.time ? '' : ' t-empty'}" style="margin:0"><label for="lo-t-${esc(k)}">${tr('Time', 'वेळ')}</label><input type="time" id="lo-t-${esc(k)}" data-lo-k="time" value="${esc(x.time || '')}">${timeHint()}</div>
          <div class="field" style="margin:0"><label for="lo-q-${esc(k)}">${tr('People', 'किती जण')}</label><input type="number" id="lo-q-${esc(k)}" data-lo-k="qty" min="1" max="${LO_MAX}" step="1" inputmode="numeric" value="${esc(x.qty || '')}"></div>
          <div class="field" style="margin:0"><label for="lo-s-${esc(k)}">${tr('Shift', 'शिफ्ट')}</label><select id="lo-s-${esc(k)}" data-lo-k="shift"><option value="">–</option>${Object.entries(SHIFTS).map(([s, l]) => `<option value="${s}"${x.shift === s ? ' selected' : ''}>${esc(l.split(' – ')[0])}</option>`).join('')}</select></div>
          ${x.pick ? `<div class="field" style="margin:0"><label for="lo-r-${esc(k)}">${tr('Rate', 'दर')}</label><select id="lo-r-${esc(k)}" data-lo-k="src"><option value="">–</option>${loRows(ev, loState.venId).filter(m => !isJob(m) && m.role === x.role).map(m => `<option value="${esc(m.id)}"${m.id === x.src ? ' selected' : ''}>${Number(m.rate) > 0 ? fmtCurrency(Number(m.rate)) : 'Not set'}</option>`).join('')}</select></div>` : ''}
        </div>
        <div class="row-btns lo-day">
          <button type="button" class="btn-sm" data-action="lo-add-day" data-id="${esc(k)}">${tr('+ Another day', '+ दुसरा दिवस')}</button>
          ${k.includes('#') && !x.lineId ? `<button type="button" class="btn-sm" data-action="lo-rm-day" data-id="${esc(k)}">${k.includes('#s') ? tr('Remove this shift', 'ही शिफ्ट काढा') : tr('Remove this day', 'हा दिवस काढा')}</button>` : ''}
        </div>${loLineHtml(ev, live, x.lineId)}</div>`; }).join('');
    const loose = (ev.labour?.rows || []).filter(r => !isExtra(r) && !r.venId).length;
    q('lo-loose').innerHTML = loose ? tr(`${loose} worker line${loose === 1 ? ' has' : 's have'} no contractor: choose one on the labour sheet to order them.`, `${loose} ओळींना ठेकेदार नाही: मजूर यादीत निवडा.`) : '';
    q('lo-ingr-f').hidden = !keys.some(k => loDraft.rows[k].cook);
    q('lo-rates-f').hidden = !keys.some(k => Number(loRowOf(ev, k)?.rate) > 0);
    q('lo-status').innerHTML = loStatusHtml(ev, order);
    q('lo-status').hidden = !order;
  }
  q('lo-phone').innerHTML = phone ? `WhatsApp: ${esc(ven.phone)}`
    : `<span class="due">${tr(`${esc(ven?.name || '')} has no phone number: add it in Vendors, or copy the order.`, `फोन नंबर नाही: Vendors मध्ये जोडा, किंवा कॉपी करा.`)}</span>`;
  q('lo-wa').disabled = !phone;
  // The preview: the exact words Save & send would save (or, with nothing new to tell, the message already prepared)
  let kind = live && LO.wasShown(live) ? 'revision' : 'order', gone = [], as = null;
  if (!Object.keys(loErrors(ev)).length) {
    try { const saved = LO.saveOrderDraft(ev, loForm(ev), uid, loNow()), next = { ...ev, ...saved }, o = next.labourOrders.find(x => x.id === saved.orderId);
      as = { ev: next, order: o }; let own = null; try { own = loOwnText(); } catch { own = ''; }
      kind = LO.messageKind(next, o) || loResend(o, own); if (kind && kind !== 'order') gone = loGone(next, o); } catch { /* shown when saving */ }
  }
  const pending = live && (live.messages || []).filter(m => m.kind !== 'cancel').at(-1);
  const auto = kind ? labourOrderText(ev, loState.venId, loDraft, kind, gone, as)
    : pending ? pending.text : labourOrderText(ev, loState.venId, loDraft);
  const box = q('lo-text');
  loDraft.auto = auto;
  if (loDraft.text == null) { if (box.value !== auto) box.value = auto; loDraft.base = auto; }
  else if (box.value !== loDraft.text) box.value = loDraft.text;
  loEditedHint(auto);
  q('lo-nothing').hidden = !!kind || !live;
  loMsg('');
}
// Edited words: say so, warn when the order changed after the edit, and offer CaterDesk's own words back
/* 6.6.2 (owner): edited words in an order sheet. When a box changes after the edit, the owner checks the words and
   either keeps them ("Keep my words") or takes CaterDesk's again; the edit is never thrown away without asking. */
function wordsHint(kind, stale, whatKept) {
  return `<span>${stale ? `<span class="due" data-${kind}-stale>${tr('A box changed after you edited the message: check the words, then tap Keep my words or Use CaterDesk’s words.', 'संदेश बदलल्यानंतर बॉक्स बदलला: शब्द तपासा, मग माझे शब्द ठेवा किंवा CaterDesk चे शब्द वापरा.')}</span> ` : ''}${tr(`You changed the words. ${whatKept[0]}`, `तुम्ही शब्द बदलले. ${whatKept[1]}`)}</span>`
    + (stale ? ` <button type="button" class="btn-sm" data-action="${kind}-keep-text">${tr('Keep my words', 'माझे शब्द ठेवा')}</button>` : '')
    + ` <button type="button" class="btn-sm" data-action="${kind}-reset-text">${tr('Use CaterDesk’s words', 'CaterDesk चे शब्द वापरा')}</button>`;
}
const WORDS_STALE_ERR = 'A box changed after you edited the message: tap Keep my words or Use CaterDesk’s words first – शब्द तपासा';
function loEditedHint(auto) {
  const el = q('lo-edited'), on = loDraft?.text != null;
  el.hidden = !on; if (!on) return;
  el.innerHTML = wordsHint('lo', loDraft.base !== auto, ['The people, day and shift CaterDesk keeps come from the boxes above.', 'संख्या, दिवस, शिफ्ट वरील बॉक्समधूनच धरले जातात.']);
}
// The sheet's own message line: hidden whenever it has nothing to say, like every other error slot (an empty visible
// error box counts as an error state for screen readers and the form checks)
function loMsg(html) { const el = q('lo-err'); el.innerHTML = html; el.hidden = !html; }
// Copy and Save & send go only with every box right; each wrong box says what to fix and the first one gets focus
function loReady() {
  const ev = loEv(); if (!ev || !loDraft) return false;
  const err = loErrors(ev);
  if (!loKeys(ev).some(k => loDraft.rows[k]?.on)) { loMsg(tr('Tick at least one line for this order', 'किमान एक ओळ निवडा')); return false; }
  if (Object.keys(err).length) { showFieldErrors(err); loMsg(tr('Fix the marked boxes first', 'खूण केलेले बॉक्स दुरुस्त करा')); return false; }
  // 6.6.1: words edited before the order changed are not sent until looked at again
  if (loDraft.text != null && loDraft.base !== loDraft.auto) { loMsg(esc(WORDS_STALE_ERR)); return false; }
  return true;
}
// WhatsApp opened (a fresh tap) or not: the message is frozen as opened, never counted as sent
async function loOpened(orderId, v, res) {
  if (res === 'blocked') { loMsg(esc('WhatsApp did not open. It is saved as not sent yet: try Send on WhatsApp again, or copy it. – WhatsApp उघडले नाही')); return; }
  if (res !== 'wa') return;
  if (await loDo(ev => LO.exposeMessage(ev, orderId, v, 'opened', loNow()))) showToast('WhatsApp opened: press send there, then tap Mark sent – तिथे पाठवा, मग "पाठवले" दाबा');
}
async function loOfferWa(orderId, v) {
  const ev = loEv(), o = LO.ordersOf(ev).find(x => x.id === orderId), m = o?.messages.find(x => x.v === v);
  const ven = D.vendors.find(x => x.id === o?.venId), phone = phoneDigits(ven?.phone);
  if (!m) return;
  if (!phone) { loMsg(tr('Saved. This contractor has no phone number: copy the message instead.', 'जतन केले. फोन नंबर नाही: कॉपी करा.')); return; }
  const res = await askSheet({ title: 'Saved – now send it – जतन, आता पाठवा',
    message: `The message for ${ven.name} is saved in CaterDesk as not sent yet. Tap Send to open it in WhatsApp. It counts as sent only when you tap Mark sent.`,
    actions: [{ label: 'Send on WhatsApp – पाठवा', style: 'btn-wa', run: () => openWa(phone, m.text) }] });
  await loOpened(orderId, v, res);
}
async function sendLabourOrder() {
  if (!loReady()) return;
  if (loDraft.text != null && !await confirmEditedWords('staff')) return;
  const ev = loEv(), live = LO.openOrderFor(ev, loState.venId);
  let plan;
  try { plan = loPlan(ev); } catch (e) { loMsg(esc(e.message)); return; }
  if (!plan.kind) {
    const m = live && ((live.messages || []).filter(x => x.status === 'prepared').at(-1) || LO.awaitingSent(live));
    if (!m) { loMsg(tr('Nothing new to tell: they already have this order.', 'नवीन काही नाही: ही ऑर्डर आधीच कळवली.')); return; }
    return loOfferWa(live.id, m.v);
  }
  if (!await loDo(() => plan.fields)) return;
  await loOfferWa(plan.orderId, plan.v);
}
// Copy: saves the order with its message and copies those words in the same tap; copied is frozen, not sent
async function copyLabourOrder() {
  if (!loReady()) return;
  if (loDraft.text != null && !await confirmEditedWords('staff')) return;
  const ev = loEv(), live = LO.openOrderFor(ev, loState.venId);
  let plan;
  try { plan = loPlan(ev); } catch (e) { loMsg(esc(e.message)); return; }
  let orderId = plan.orderId, v = plan.v, text = plan.text, fields = plan.fields;
  if (!plan.kind) {
    const m = live && ((live.messages || []).filter(x => x.status === 'prepared').at(-1) || LO.awaitingSent(live) || LO.lastShown(live));
    if (!m) { loMsg(tr('Nothing new to tell: they already have this order.', 'नवीन काही नाही: ही ऑर्डर आधीच कळवली.')); return; }
    v = m.v; text = m.text; fields = null;
  }
  /* CTO Stage 2 review (copy safety): the order and this exact message are saved and frozen as "copied" FIRST, in one
     checked save; only then do the words go to the clipboard. A failed save copies nothing, so no order can leave
     CaterDesk without its record. If the phone then refuses the copy, the message stays saved and frozen (never
     counted as sent) and Copy again copies the same saved words. */
  const at = loNow();
  const saved = await loDo(cur => { const base = fields ? { ...cur, labourOrders: fields.labourOrders, labourPlan: fields.labourPlan } : cur;
    const r = LO.exposeMessage(base, orderId, v, 'copied', at);
    return { labourOrders: r.labourOrders, ...(fields ? { labourPlan: fields.labourPlan } : {}), changed: !!fields || r.changed }; });
  if (!saved) return;   // loDo has said why; nothing was copied
  try { await navigator.clipboard.writeText(nameFreeGreeting(text)); showToast('Saved and copied: paste it in WhatsApp, then tap Mark sent – कॉपी केले'); }
  catch { loMsg(tr('Saved, but your phone did not copy it. Tap Copy again: it copies the same saved message.', 'जतन केले, पण कॉपी झाले नाही. पुन्हा कॉपी दाबा.')); }
}
// The order's actions, each one checked save (design §7, CD-651-01 to 03)
function loOrder() { const ev = loEv(); return ev ? (LO.openOrderFor(ev, loState.venId) || LO.ordersOf(ev).filter(o => o.venId === loState.venId).at(-1) || null) : null; }
async function loMarkSent(v) {
  const o = loOrder(); if (!o) return;
  await loDo(ev => LO.markSent(ev, o.id, Number(v), loNow()), 'Marked sent – पाठवले');
}
/* 6.7 Stage 3 (owner: "Yes, start Stage 3"): the contractor's reply, one form for the whole booking. Each shift or cook is
   answered All / Some / None; a shift left alone is still waiting for a reply. If they are short, the rest can be booked
   from another contractor in the same save. Uses the same recordReply and transferRest as before, in one checked write;
   nothing is sent by saving, and a reply to a message not marked sent leaves it not marked sent. */
let rpDraft = null;
// The lines the contractor was shown and can answer now
const rpLines = (ev, o) => !o || o.cancel ? [] : (o.draft?.lines || []).filter(l => LO.lineActive(ev, o, l)
  && (o.messages || []).some(m => ['opened', 'copied', 'sent'].includes(m.status) && m.kind !== 'cancel' && (m.terms?.lines || []).some(t => t.id === l.id)));
const rpQty = v => /^\d+$/.test(String(v).trim()) && Number(v) <= LO_MAX ? Number(v) : null;
const rpShort = x => x.kind === 'cook' ? 0 : x.mode === 'none' ? x.qty : x.mode === 'some' ? Math.max(0, x.qty - (rpQty(x.n) ?? x.qty)) : 0;
const rpChanged = x => !!x.mode && (x.mode !== x.was.mode || (x.mode === 'some' && String(x.n).trim() !== x.was.n));
const rpCan = venId => { const ev = labEvent(); return !!(ev && venId && rpLines(ev, LO.openOrderFor(ev, venId)).length); };
function openReply(venId, lineId = '') {
  const ev = labEvent(), o = ev && LO.openOrderFor(ev, venId), ls = ev ? rpLines(ev, o) : []; if (!ls.length) return;
  rpDraft = { evId: ev.id, orderId: o.id, venId, err: '', lines: ls.map(l => {
    const c = LO.lineConfirmation(ev, o, l), ack = LO.reductionAck(o, l).pending, to = c.to ?? l.qty;
    const mode = ack ? '' : c.state === 'declined' ? 'none' : c.state !== 'valid' ? '' : l.kind === 'cook' || to >= l.qty ? 'all' : to === 0 ? 'none' : 'some';
    const n = mode === 'some' ? String(to) : '';
    return { id: l.id, kind: l.kind, qty: l.qty, need: l.need, row: l.row, time: l.time || '', again: ack || c.state === 'changed', mode, n, was: { mode, n }, to: '', xf: uid('XF') };
  }) };
  renderReply();
  const entered = () => JSON.stringify(rpDraft.lines), start = entered();
  openSheet('rp-modal', () => { rpDraft = null; }, () => !!rpDraft && entered() !== start);
  if (lineId && ls.length > 1) requestAnimationFrame(() => q('rp-body').querySelector(`[data-rp-line="${CSS.escape(lineId)}"]`)?.scrollIntoView({ block: 'center' }));
}
function renderReply() {
  const d = rpDraft, ev = D.events.find(e => e.id === d?.evId); if (!d || !ev) return;
  q('rp-mtitle').innerHTML = tr(`Reply: ${esc(venName(d.venId))}`, `उत्तर: ${esc(venName(d.venId))}`);
  q('rp-body').innerHTML = d.lines.map((x, i) => {
    const n = x.kind === 'shift' ? loNeed(ev, x.need) : null, r = x.kind === 'cook' ? loRowOf(ev, x.row) : null;
    const what = x.kind === 'cook' ? [r ? labName(r) : '', r ? jobWhat(r) : ''] : [short(n?.role || ''), n ? fmtDayDate(n.date, 'en') : '', shiftName(n?.shift), x.time || n?.time ? fmtTime(x.time || n.time) : ''];
    const opts = x.kind === 'cook' ? [['all', 'Coming', 'येणार'], ['none', 'Not coming', 'येणार नाही']] : [['all', `All ${x.qty}`, `सर्व ${x.qty}`], ['some', 'Some', 'काही'], ['none', 'None', 'कोणी नाही']];
    const left = rpShort(x);
    return `<div class="card aw-shift rp-line" data-rp-line="${esc(x.id)}"><div class="rp-what"><span class="title-sm" data-nl>${what.filter(Boolean).map(t => `<span class="nw">${esc(t)}</span>`).join(' · ')}</span>${x.kind === 'shift' ? `<span class="meta nw">${tr(`asked ${x.qty}`, `${x.qty} मागितले`)}</span>` : ''}</div>
      ${x.again && !x.mode ? `<div class="meta due rp-again">${tr('The booking changed since they replied: ask again', 'उत्तरानंतर बुकिंग बदलले: पुन्हा विचारा')}</div>` : ''}
      <div class="seg" role="group" aria-label="${esc('Reply: ' + what.filter(Boolean).join(', '))}">${opts.map(([v, en, mr]) => `<button type="button" data-rp-act="mode" data-i="${i}" data-v="${v}" aria-pressed="${x.mode === v}">${tr(en, mr)}</button>`).join('')}</div>
      ${x.kind === 'shift' && x.mode === 'some' ? `<div class="field rp-n"><label for="rp-n-${i}">${tr('How many are coming?', 'किती येणार?')}</label><input type="number" id="rp-n-${i}" data-rp-f="n" data-i="${i}" min="0" max="${LO_MAX}" step="1" inputmode="numeric" value="${esc(x.n)}"></div>` : ''}
      <div data-rp-rest="${i}"${left ? '' : ' hidden'}><div class="field rp-n"><label for="rp-to-${i}" data-rp-left="${i}">${rpLeftWords(left)}</label><select id="rp-to-${i}" data-rp-f="to" data-i="${i}"><option value="">Book later – नंतर बुक करा</option>${rpVens(n).filter(v => v.id !== d.venId).map(v => `<option value="${esc(v.id)}"${v.id === x.to ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div></div></div>`;
  }).join('') + `<div class="meta" id="rp-err" role="alert" style="color:var(--neg)">${esc(d.err)}</div>`;
  rpLabel();
  requestAnimationFrame(() => fitSelects(q('rp-modal')));
}
const rpVens = n => labContractors(n?.role || '', '').flat();
const rpLeftWords = left => tr(`${left} short: book from`, `${left} कमी: कोणाकडून?`);
function rpLabel() { const book = rpDraft?.lines.some(x => x.to && rpShort(x) > 0); q('rp-save').textContent = book ? 'Save & send booking – जतन करून पाठवा' : 'Save reply – उत्तर जतन करा'; }
function rpInput(el) {
  const d = rpDraft, x = d?.lines[Number(el.dataset.i)]; if (!x || !el.dataset.rpF) return;
  x[el.dataset.rpF] = el.value;
  // Typing a number only updates what is short: the box keeps its focus
  const left = rpShort(x), box = q('rp-body').querySelector(`[data-rp-rest="${el.dataset.i}"]`);
  box.hidden = !left; box.querySelector('label').innerHTML = rpLeftWords(left);
  rpLabel();
}
function rpAct(b) {
  const x = rpDraft?.lines[Number(b.dataset.i)]; if (!x) return;
  const v = b.dataset.v;
  x.mode = x.mode === v ? (x.was.mode === v ? v : x.was.mode) : v;   // tapped again: back to what it was
  if (x.mode === 'some' && x.was.mode === 'some' && x.n === '') x.n = x.was.n;
  rpDraft.err = ''; renderReply();
  if (x.mode === 'some' && x.n === '') q('rp-n-' + b.dataset.i)?.focus();
}
async function rpSave() {
  const d = rpDraft, ev = D.events.find(e => e.id === d?.evId); if (!d || !ev) return;
  const fail = m => { d.err = m; const el = q('rp-err'); if (el) { el.textContent = m; el.scrollIntoView({ block: 'center' }); } };
  const said = d.lines.filter(rpChanged), move = d.lines.filter(x => x.to && rpShort(x) > 0);
  if (d.lines.some(x => x.mode === 'some' && rpQty(x.n) === null)) return fail('How many are coming? A whole number from 0 – किती येणार? पूर्ण संख्या');
  if (!said.length && !move.length) return fail('Tap All, Some or None first – आधी उत्तर निवडा');
  await runSave('labour-plan', async () => {
    const at = loNow();
    try {
      let cur = ev;
      for (const x of said) cur = { ...cur, labourOrders: LO.recordReply(cur, d.orderId, x.id, x.mode === 'none' ? { k: 'declined' } : { k: 'confirmed', to: x.kind === 'cook' ? null : x.mode === 'all' ? x.qty : rpQty(x.n) }, at).labourOrders };
      for (const x of move) cur = { ...cur, labourOrders: LO.transferRest(cur, d.orderId, x.id, x.to, x.xf, uid, at).labourOrders };
      const rows = LO.syncCookFlags(ev, cur.labourOrders, D.vendors);
      await patchEvent(ev.id, { labourOrders: cur.labourOrders, ...(rows ? { labour: { ...ev.labour, rows } } : {}) });
    } catch (e) { fail('Nothing was saved: ' + (e.message || 'try again') + ' – जतन झाले नाही'); return; }
    const tos = [...new Set(move.map(x => x.to))], to = tos.length === 1 ? tos[0] : '';   // several: none opened, each keeps its own Send booking
    await closeOverlay();
    showToast(to ? `Reply saved. Now send the booking to ${venName(to)} – उत्तर जतन` : tos.length ? `Reply saved. ${tos.length} bookings to send: ${tos.map(venName).join(', ')} – उत्तर जतन` : 'Reply saved – उत्तर जतन', 'success');
    if (loState) { if (to) { loState.drafts = {}; loState.venId = to; } loReload(); } else { refreshCurrent(); if (to) openLabourOrder(to); }
  });
}
// "Give the rest to another contractor" (§6.2): one save; the id makes a second tap (or a retry) a no-op
async function loGive(lineId) {
  const o = loOrder(), ev = loEv(), l = o?.draft.lines.find(x => x.id === lineId); if (!l) return;
  const rest = LO.lineUnfilled(ev, o, l), n = loNeed(ev, l.need);
  const [mine, inCat, others] = labContractors(n?.role || '', '');
  const opts = [...mine, ...inCat, ...others].filter(v => v.id !== o.venId);
  if (!opts.length) { loMsg(tr('Add the other contractor in Vendors first', 'आधी Vendors मध्ये दुसरा ठेकेदार जोडा')); return; }
  const xfer = uid('XF');
  const to = await askSheet({ title: `Give the other ${rest} – उरलेले ${rest} द्या`,
    message: `${venName(o.venId)} keeps what they confirmed and is told the new number with the next message. The other contractor gets ${rest} on the same day and shift, saved as not sent yet.`,
    html: `<div class="field" style="margin-top:var(--s2)"><label for="lo-give-to">${tr('To contractor', 'ठेकेदार')}</label><select id="lo-give-to">${opts.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>`,
    actions: [{ label: 'Give – द्या', run: () => q('lo-give-to').value }] });
  if (!to) return;
  if (await loDo(cur => LO.transferRest(cur, o.id, lineId, to, xfer, uid, loNow()), `Given to ${venName(to)}: open their order to send it – त्यांची ऑर्डर पाठवा`)) renderLabourOrder(true);
}
async function loCancel() {
  const o = loOrder(); if (!o || o.cancel) return;
  const res = await askSheet({ title: 'Cancel this order? – ऑर्डर रद्द?',
    message: `${venName(o.venId)} still expects the people until you send the cancellation and mark it sent. Attendance and expenses already recorded stay as they are.`,
    html: `<div class="field" style="margin-top:var(--s2)"><label for="lo-cxl-why">${tr('Reason (optional)', 'कारण (ऐच्छिक)')}</label><input id="lo-cxl-why" maxlength="200"></div>`,
    actions: [{ label: 'Cancel order – रद्द करा', style: 'btn-danger', run: () => ({ why: q('lo-cxl-why').value }) }], cancel: 'Keep it – ठेवा' });
  if (!res) return;
  const at = loNow();
  if (!await loDo(ev => { const c = LO.cancelOrder(ev, o.id, res.why, at), next = { ...ev, labourOrders: c.labourOrders };
    return LO.prepareMessage(next, o.id, loCancelText(next, next.labourOrders.find(x => x.id === o.id)), at, 'cancel'); }, 'Cancelled in CaterDesk: now send the cancellation – आता रद्द कळवा')) return;
  await loCxlSend();
}
async function loCxlSend() {
  const o = loOrder(); if (!o?.cancel) return;
  let m = (o.messages || []).filter(x => x.kind === 'cancel' && x.status === 'prepared').at(-1);
  if (!m) { if (!await loDo(ev => LO.prepareMessage(ev, o.id, loCancelText(ev, o), loNow(), 'cancel'))) return; m = (loOrder().messages || []).at(-1); }
  await loOfferWa(o.id, m.v);
}
async function loAgain() {
  const o = loOrder(), m = o && ((o.messages || []).filter(x => x.status === 'prepared').at(-1)); if (m) await loOfferWa(o.id, m.v);
}
async function loHistory() {
  const o = loOrder(); if (!o) return;
  const ev = loEv(), lineName = id => { const l = o.draft.lines.find(x => x.id === id); if (!l) return ''; return short(l.kind === 'cook' ? loRowOf(ev, l.row)?.role : loNeed(ev, l.need)?.role) || ''; };
  const K = { created: 'Order made', qty: 'Number changed', time: 'Time changed', added: 'Line added', gone: 'Line removed', exposed: 'Message frozen', sent: 'Marked sent',
    confirmed: 'Confirmed', declined: 'Declined', 'transfer-out': 'Given to another contractor', 'transfer-in': 'Received from another contractor', 'cancel-prepared': 'Cancellation prepared',
    'cancel-sent': 'Cancellation sent', 'cancel-ack': 'Cancellation acknowledged', reopened: 'Cancellation taken back', reviewed: 'Days checked after the event moved', 'removal-ack': 'Removal accepted' };
  const rows = (o.log || []).slice().reverse().map(e => `<div class="row" style="min-height:44px"><div class="row-body"><div class="title-sm">${esc(K[e.k] || e.k)}${e.line ? ` · ${esc(lineName(e.line))}` : ''}${e.to !== undefined && e.to !== null ? ` · ${esc(String(e.to))}` : ''}${e.v ? ` · v${e.v}` : ''}</div>
    <div class="meta">${esc(new Date(e.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }))}${e.k === 'exposed' && e.note ? ` · ${esc(e.note)}` : ''}${e.from && e.k === 'transfer-in' ? ` · ${esc(venName(e.from))}` : ''}</div></div></div>`).join('');
  await askSheet({ title: `History – ${venName(o.venId)}`, html: `<div class="card list" style="margin-top:var(--s2)" data-lo-history>${rows}</div>`, actions: [], cancel: 'Close – बंद' });
}
async function loDelete() {
  const o = loOrder(); if (!o) return;
  const shown = LO.wasShown(o), told = o.cancel?.comm === 'sent', live = shown && !o.cancel;
  const ok = await askSheet({ title: 'Delete this order? – ऑर्डर काढायची?',
    message: (!shown ? 'It was never shown to the contractor.' : told ? 'The contractor was told it is cancelled.'
      : `${venName(o.venId)} will not be told and may still expect this work.`) + ' The order and its messages are removed from CaterDesk and cannot be brought back. The plan, attendance and expenses stay.',
    actions: [...(live ? [{ label: 'Cancel and tell them – रद्द कळवा', value: 'cancel' }] : []), { label: 'Delete order – ऑर्डर काढा', style: 'btn-danger', value: 'delete' }], cancel: 'Keep it – ठेवा' });
  if (ok === 'cancel') return loCancel();
  if (ok !== 'delete') return;
  // A running order is cancelled in its own save first (cooks it confirmed go back to not confirmed), then deleted
  if (live && !await loDo(ev => LO.cancelOrder(ev, o.id, '', loNow()))) return;
  await loDo(ev => LO.deleteOrder(ev, o.id), 'Order deleted – ऑर्डर काढली');
}
/* 6.2.1 compact sheet (owner: a big event has 4-5 types of labour plus specialist cooks): the lines are grouped as
   workers by shift, cooks by order, and fare and fees. Each line is one summary row; tapping it opens its boxes, one
   line at a time. A new line opens ready to fill. Only the drawing changed: the same boxes, money and saved data. */
let labOpen = -1;
const labKind = r => isExtra(r) ? 'x' : isJob(r) ? 'j' : 's';
function labSumMeta(r) {
  const due = (en, mr, k) => `<span class="due" data-${k}>${tr(en, mr)}</span>`;
  const ven = r.venId && venName(r.venId) ? esc(venName(r.venId)) : '';
  if (isExtra(r)) return [ven, `${Math.round(Number(r.count) || 0)} × ${r.rate > 0 ? fmtCurrency(r.rate) : due('rate not set', 'दर नाही', 'no-rate')}`].filter(Boolean).join(' · ');
  if (isJob(r)) return [ven, esc(jobWhat(r)), heads(r) ? `${heads(r)} ${heads(r) === 1 ? 'person' : 'people'}` : '',
    (r.dishes || []).length || String(r.items || '').trim() ? '' : r.role === MAIN_COOK ? `<span data-whole-menu>${tr('whole menu', 'पूर्ण मेनू')}</span>` : due('dishes not given', 'पदार्थ नाहीत', 'no-dishes'), tr(...JOB_STAGES[jobStage(r)])].filter(Boolean).join(' · ');   // 6.6.0: the main cook cooks the whole menu
  return [ven, shiftList(r) ? esc(shiftList(r)) : tr('no one yet', 'अजून कोणी नाही'),
    Number(r.asked) > 0 ? tr(`asked ${r.asked}`, `मागितले ${r.asked}`) : '', shortBy(r) ? due(`${shortBy(r)} short`, `${shortBy(r)} कमी`, 'short') : '',
    r.rate > 0 ? fmtCurrency(r.rate) : due('rate not set', 'दर नाही', 'no-rate')].filter(Boolean).join(' · ');
}
const labSum = (r, i) => `<span class="lab-sum-b"><span class="lab-sum-t">${esc(labName(r) || '')}</span><span class="meta">${labSumMeta(r)}</span></span>
  <span class="amt-sm">${lineAmt(r) > 0 ? fmtCurrency(lineAmt(r)) : '–'}</span>${icon('chevron', 18)}`;
function labGroupMeta(k) {
  const rows = labRows.filter(r => labKind(r) === k);
  if (k === 's') { const n = rows.reduce((s, r) => s + heads(r), 0), t = new Set(rows.map(r => r.role)).size;
    return tr(`${t} type${t === 1 ? '' : 's'} · ${n} shift${n === 1 ? '' : 's'}`, `${t} प्रकार · ${n} शिफ्ट`); }
  if (k === 'j') { const n = rows.reduce((s, r) => s + heads(r), 0); return tr(`${rows.length} · ${n} ${n === 1 ? 'person' : 'people'}`, `${rows.length} · ${n} जण`); }
  return String(rows.length);
}
const LAB_GROUPS = { s: ['Workers by shift', 'शिफ्टप्रमाणे मजूर'], j: ['Cooks by order', 'ऑर्डरप्रमाणे आचारी'], x: ['Fare and fees', 'भाडे व फी'] };
function renderLabRows() {
  const roles = LAB_ROLES();
  const del = i => labKeep(labRows[i]) ? `<span class="meta">${esc(labKeep(labRows[i]))}</span>` : `<button type="button" class="del-btn" data-lab-del="${i}" aria-label="Remove">${icon('trash', 16)}</button>`;
  if (labOpen >= labRows.length) labOpen = -1;
  const body = labRows.map((r, i) => isExtra(r) ? `
    <div class="lab-body" data-lab-body="${i}">
      <div class="pair" style="margin-bottom:var(--s2)">
        <div class="field" style="margin:0"><label>Extra – जादा</label><select data-k="extra">${Object.entries(EXTRAS).map(([k, x]) => `<option value="${k}"${k === r.extra ? ' selected' : ''}>${esc(short(x.name))}</option>`).join('')}</select></div>
        <div class="field" style="margin:0"><label>Note – नोंद</label><input type="text" data-k="label" placeholder="${r.extra === 'other' ? 'e.g. Ice cream cutting' : 'optional'}" value="${esc(r.label || '')}"></div>
      </div>
      ${labVenBox(r, i)}
      ${usualBtn(r, i)}
      <div class="pair">
        <div class="field" style="margin:0"><label>Count – संख्या</label><input type="number" data-k="count" min="1" step="1" inputmode="numeric" value="${r.count || ''}"></div>
        <div class="field" style="margin:0"><label>Rate ₹ (later) – दर</label><input type="number" data-k="rate" min="1" inputmode="decimal" placeholder="${esc(rateHint(r))}" value="${r.rate || ''}"></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:var(--s2);margin-top:var(--s2)">
        <div class="meta" data-lab-line="${i}">${r.count && r.rate ? lineText(r) : ''}</div>${del(i)}
      </div>
    </div>` : isJob(r) ? `
    <div class="lab-body lab-job" data-lab-body="${i}">
      <div class="field" style="margin:0 0 var(--s2)"><label>Worker – मजूर</label><select data-k="role" aria-label="Worker type"${labAttRow(r) || labPkgRow(r) ? ' disabled' : ''}>${roles.map(h => `<option value="${esc(h)}"${h === r.role ? ' selected' : ''}>${esc(h)}</option>`).join('')}</select></div>
      ${jobSwitch(r, i)}
      ${labVenBox(r, i)}
      <div class="pair" style="margin-bottom:var(--s2)">
        <div class="field" style="margin:0"><label>Meal – जेवण</label><select data-k="meal"><option value="">Whole event – पूर्ण कार्यक्रम</option>${labMeals().map(o => `<option value="${esc(o.v)}"${o.v === (r.svc ? `${r.meal}|${r.svc}` : r.meal || '') ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select></div>
        <div class="field" style="margin:0"><label>People – किती जण</label><input type="number" data-k="people" min="0" step="1" inputmode="numeric" placeholder="optional" value="${r.people || ''}"></div>
      </div>
      ${jobDishPicker(r, i)}
      <div class="field" style="margin:0 0 var(--s2)"><label>${(r.dishes || []).length || kitchenDishes(labEvent(), r.meal, r.svc).length ? 'Other work – इतर काम' : 'Dishes or work – पदार्थ / काम'}</label><input type="text" data-k="items" maxlength="200" placeholder="${(r.dishes || []).length ? 'optional' : 'e.g. Hakka Noodles, Manchurian'}" value="${esc(r.items || '')}"></div>
      <div class="pair" style="margin-bottom:var(--s2)">
        <div class="field" style="margin:0"><label>Needed on – दिनांक</label><input type="date" data-k="date" value="${esc(r.date || '')}"></div>
        <div class="field" style="margin:0"><label>Time – वेळ</label><input type="time" data-k="time" value="${esc(r.time || '')}"></div>
      </div>
      <label class="check-row" style="margin:0 0 var(--s2)"><input type="checkbox" data-k="confirmed"${r.confirmed ? ' checked' : ''}><span>${tr('Contractor confirmed (no charge yet is fine)', 'ठेकेदाराने होकार दिला')}</span></label>
      <div class="pair" style="margin-bottom:var(--s2)">
        <div class="field" style="margin:0"><label>Agreed ₹ – ठरलेली मजुरी</label><input type="number" data-k="rate" min="0" inputmode="decimal" placeholder="${esc(rateHint(r))}" value="${r.rate || ''}"></div>
        <div class="field" style="margin:0"><label>Final ₹ (later) – अंतिम</label><input type="number" data-k="final" min="0" inputmode="decimal" placeholder="if different" value="${r.final || ''}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s2);align-items:end;margin-bottom:var(--s2)">
        <div class="field" style="margin:0"><label>Transport ₹ – भाडे</label><input type="number" data-k="fare" min="0" inputmode="decimal" placeholder="0" value="${r.fare || ''}"${r.fareIn ? ' disabled' : ''}></div>
        <label class="check-row" style="margin:0"><input type="checkbox" data-k="fareIn"${r.fareIn ? ' checked' : ''}><span>${tr('Transport included', 'भाडे धरून')}</span></label>
      </div>
      <div class="field" style="margin:0"><label>Note – नोंद</label><input type="text" data-k="note" maxlength="200" placeholder="optional" value="${esc(r.note || '')}"></div>
      ${labPkgLine(r, i)}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:var(--s2);margin-top:var(--s2)">
        <div class="meta" data-lab-line="${i}">${stageChip(r)} ${lineText(r)}</div><button type="button" class="btn-sm" data-lab-menu="${i}">${icon('message', 16)}${tr('Send menu', 'मेनू पाठवा')}</button>${del(i)}
      </div>
    </div>` : `
    <div class="lab-body" data-lab-body="${i}">
      <div class="pair" style="margin-bottom:var(--s2)">
        <div class="field" style="margin:0"><label>Worker – मजूर</label><select data-k="role" aria-label="Worker type"${labAttRow(r) || labPkgRow(r) ? ' disabled' : ''}>${roles.map(h => `<option value="${esc(h)}"${h === r.role ? ' selected' : ''}>${esc(h)}</option>`).join('')}</select></div>
        <div class="field" style="margin:0"><label>Rate ₹ per shift (later) – दर</label><input type="number" data-k="rate" min="1" inputmode="decimal" placeholder="${esc(rateHint(r))}" value="${r.rate || ''}"></div>
      </div>
      ${usualBtn(r, i)}
      ${jobSwitch(r, i)}
      ${labVenBox(r, i)}
      ${/* 6.6.1 (owner): people are booked shift by shift, so a separate "Asked for" box is gone; a line saved with one keeps it */ ''}${Number(r.asked) > 0 ? `<div class="field" style="margin:0 0 var(--s2)"><label>Asked for (people) – मागितले</label><input type="number" data-k="asked" min="0" step="1" inputmode="numeric" placeholder="optional" value="${r.asked || ''}"></div>` : ''}
      <div class="label" style="margin-bottom:6px">${tr('How many came in each shift', 'प्रत्येक शिफ्टमध्ये किती आले')}</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:var(--s2)">${Object.entries(SHIFTS).map(([k, l]) => `
        <div class="field" style="margin:0"><label>${esc(l.split(' – ')[0])}</label><input type="number" data-k="c-${k}" min="0" step="0.5" inputmode="decimal" placeholder="0" value="${r.counts?.[k] || ''}"${labDatedRow(r) ? ' disabled' : ''}></div>`).join('')}
      </div>${labDatedRow(r) ? `<div class="meta" style="margin-top:var(--s1)">${tr('From attendance by day: change it in Attendance.', 'दिवसवार हजेरीतून: हजेरीत बदला.')}</div>` : ''}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:var(--s2);margin-top:var(--s2)">
        <div class="meta" data-lab-line="${i}">${heads(r) && r.rate ? lineText(r) : ''}</div>${del(i)}
      </div>
    </div>`);
  const line = i => { const open = i === labOpen;
    return `<div class="lab-line${open ? ' open' : ''}" data-lab="${i}">
      <button type="button" class="lab-sum" data-lab-open="${i}" aria-expanded="${open}" data-lab-sum="${i}">${labSum(labRows[i], i)}</button>
      ${open ? body[i] : ''}</div>`; };
  q('lab-rows').innerHTML = Object.keys(LAB_GROUPS).map(k => { const ix = labRows.map((r, i) => labKind(r) === k ? i : -1).filter(i => i >= 0);
    return ix.length ? `<div class="lab-grp" data-lab-grp="${k}"><span>${tr(...LAB_GROUPS[k])}</span><span data-lab-grp-n>${labGroupMeta(k)}</span></div>
      <div class="card lab-card">${ix.map(line).join('')}</div>` : ''; }).join('')
    || `<div class="meta" style="margin-bottom:var(--s3)">${tr('No workers yet.', 'अजून मजूर नाहीत.')}</div>`;
  updateLabTotal();
}
// Opens one line (closing the one open before) and brings it into view, its first box ready if asked
function openLabLine(i, focus) {
  labOpen = i; renderLabRows();
  const box = q('lab-rows').querySelector(`[data-lab="${i}"]`); if (!box) return;
  box.scrollIntoView({ block: focus ? 'start' : 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  if (focus) box.querySelector('.lab-body select, .lab-body input')?.focus({ preventScroll: true });
}
// CD-653-02: a line holding attendance by day, or a package's price or covered line, keeps its worker type and kind
const labAttRow = r => { const ev = labEvent(); return !!ev && (LO.planOf(ev)?.att || []).some(a => a.row === r.id); };
const labPkgRow = r => { const ev = labEvent(); return !!ev && (LO.planOf(ev)?.pkgs || []).some(p => p.row === r.id || p.covers.some(c => c.row === r.id)); };
const labKeep = r => labAttRow(r) ? 'Has attendance by day: kept' : labPkgRow(r) ? 'In a package: kept' : '';
// A line whose shift totals come from attendance by day: its counts are read-only here (one source, §3.3)
const labDatedRow = r => { const ev = labEvent(); return !!ev && LO.isDated(ev, r.id); };
// After a box changes: the line's summary and its group's count follow, without redrawing the boxes
function refreshLabSum(i) {
  const s = q('lab-rows').querySelector(`[data-lab-sum="${i}"]`); if (s) s.innerHTML = labSum(labRows[i], i);
  q('lab-rows').querySelectorAll('[data-lab-grp]').forEach(g => { g.querySelector('[data-lab-grp-n]').innerHTML = labGroupMeta(g.dataset.labGrp); });
}

// The meals of the event whose labour sheet is open
const labEvent = () => D.events.find(e => e.id === curRef);
/* 6.2.1 (owner: "after adding 1 item it is not allowing to add another unless I click Edit and scroll down"): a new
   worker line is brought into view with its first box ready, from the sheet's button or the card's "+ Add". */
function addLabWorker(cook) {
  const pick = LAB_ROLES().filter(h => cook === true ? JOB_LABOUR.includes(h) : true);
  labRows.push(newWorkerRow(pick.find(h => !labRows.some(r => r.role === h)) || pick[0]));
  openLabLine(labRows.length - 1, true);
}
/* The meal's dishes from our kitchen, to tick for this assignment (5.4.3). Ticking makes no order and no expense.
   A dish ticked earlier stays listed even if the menu changed since; one given to another line says whose it is. */
const jobDishPicker = (r, i) => dishChips(r, labRows, `data-lab-dish="${i}"`);
function dishChips(r, rows, attr) {
  const menu = kitchenDishes(labEvent(), r.meal, r.svc), picked = r.dishes || [], key = n => n.toLowerCase().replace(/\s+/g, ' ').trim();
  const names = [...menu, ...picked.filter(n => !menu.some(m => key(m) === key(n)))];
  if (!names.length) return '';
  const taken = dishesTaken(rows, r.id);
  return `<div class="field" style="margin:0 0 var(--s2)"><label>${tr('Dishes from the menu', 'मेनूमधील पदार्थ')}</label>
    <div class="chips-row lab-dishes" role="group" aria-label="Dishes for this cook" style="margin:0;padding:0;flex-wrap:wrap">${names.map(n => {
      const on = picked.some(x => key(x) === key(n)), t = on ? '' : taken.get(r, n);
      return `<button type="button" class="f-chip" ${attr} data-name="${esc(n)}" aria-pressed="${on}">${esc(n)}${t ? `<span class="n">${esc(short(t))}</span>` : ''}</button>`; }).join('')}</div></div>`;
}
/* The meals of the event, as choices for a cooking assignment (5.6.0): one per meal, or one per service when a meal is
   served more than once (e.g. two dinners on different dates), value "meal|service" */
const labMeals = () => { const ev = labEvent(); if (!ev) return [];
  const all = eventServices(ev).services;
  return MEAL_ORDER.filter(m => (ev.meals || []).includes(m)).flatMap(m => { const ss = all.filter(s => s.meal === m);
    return ss.length > 1 ? ss.map(s => ({ v: `${m}|${s.id}`, l: svcLabel(ev, s, all) })) : [{ v: m, l: MEALS[m] }]; }); };
// Cooking worker types can be paid by order (people, labour for the job, transport) or by shift; others only by shift
function jobSwitch(r, i) {
  if (!JOB_LABOUR.includes(r.role) || labAttRow(r) || labPkgRow(r)) return '';   // CD-653-02: kept as it is
  return `<div class="seg lab-pay" role="group" aria-label="Paid" style="margin-bottom:var(--s2)">${[[true, 'By order', 'ऑर्डरप्रमाणे'], [false, 'By shift', 'शिफ्टप्रमाणे']]
    .map(([v, en, mr]) => `<button type="button" data-lab-job="${i}" data-v="${v}" aria-pressed="${isJob(r) === v}">${tr(en, mr)}</button>`).join('')}</div>`;
}

function updateLabTotal() {
  setLabModeField();
  const lines = money(labRows.reduce((s, r) => s + lineAmt(r), 0)), bill = Number(qv('lab-bill')) || 0;
  q('lab-total').textContent = fmtCurrency(bill || lines);
  q('lab-bill-hint').textContent = bill && bill !== lines
    ? `Lines ${fmtCurrency(lines)} · bill adjustment ${bill > lines ? '+' : '−'}${fmtCurrency(Math.abs(bill - lines))}`
    : '';
}

// 5.1.3: "Paid directly by" is asked only when a line has no contractor (that line was paid to the workers directly)
function setLabModeField() {
  q('lab-mode-field').hidden = !labRows.some(r => !r.venId);
  q('lab-ven-field').hidden = true;   // 5.1.0: each line has its own contractor
}

function newWorkerRow(role) { return { id: uid('LB'), role, rate: '', counts: {}, ...(JOB_LABOUR.includes(role) ? { job: true, people: '', fare: '' } : {}), venId: autoContractor(role), venAuto: true }; }
/* Contractors for a worker type: those whose specialty is that type first, then the other labour contractors, then the
   rest. One is picked for you only when exactly one has that specialty, or else the one you used last for it (5.1.0). */
const labContractors = (role, keep = '') => rankVendors('Labour', role, keep);
/* 6.8.5: cooks and labour contractors first; shops and suppliers only under their own heading at the end */
function workerOpts(mine, inCat, others, cur) {
  const all = [...mine, ...inCat, ...others], opt = v => `<option value="${esc(v.id)}"${v.id === cur ? ' selected' : ''}>${esc(v.name)}</option>`;
  const own = all.filter(v => mine.includes(v) || inCat.includes(v) || isContractor(v)), rest = all.filter(v => !own.includes(v));
  return own.map(opt).join('') + (rest.length ? `<optgroup label="Suppliers and others – इतर विक्रेते">${rest.map(opt).join('')}</optgroup>` : '');
}
function autoContractor(role) {
  const own = D.vendors.filter(v => !isPerson(v) && !v.oneTime && normal(v.cat) === normal('Labour') && role && normal(v.specialty) === normal(role));
  if (own.length === 1) return own[0].id;
  if (own.length > 1) return '';   // two for this type: you choose
  for (const e of [...D.events].sort((a, b) => b.date.localeCompare(a.date))) for (const r of e.labour?.rows || [])
    if (!isExtra(r) && r.role === role && r.venId && D.vendors.some(v => v.id === r.venId)) return r.venId;
  return '';
}
const venName = id => D.vendors.find(v => v.id === id)?.name || '';   // the rate comes with the bill (owner, 4.31.24)
// 5.5.0: the usual rate, one tap to use it (a rate is still never filled in by itself)
const usualBtn = (r, i) => { if (Number(r.rate) > 0 || isJob(r)) return '';
  const u = usualLabourRate(D.events, { role: r.role, extra: isExtra(r) ? r.extra : '', venId: r.venId, exceptEv: curRef });
  return u ? `<button type="button" class="btn-sm" data-lab-usual="${i}" data-v="${u}" style="margin:0 0 var(--s2)">${tr(`Use usual rate ${fmtCurrency(u)}`, `नेहमीचा दर ${fmtCurrency(u)}`)}</button>` : ''; };
// Attendance (5.5.0): how many people were asked for, against the most who came in any shift
const shortBy = r => { const came = Math.max(0, ...Object.values(r.counts || {}).map(Number).filter(n => n > 0)); return Number(r.asked) > 0 && came ? Math.max(0, Number(r.asked) - came) : 0; };
const rateHint = r => { const last = isExtra(r) ? lastLabourRate('', r.extra) : lastLabourRate(r.role); return last ? `Last time ₹${last}` : 'From the bill'; };

function openLabModal() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const sheet = ev.labour || {};
  labRows = (sheet.rows || []).map(labRow).map(r => r.venId || !sheet.venId ? r : { ...r, venId: sheet.venId });   // before 5.1.0: one contractor for the sheet
  if (!labRows.length) labRows = [newWorkerRow(LAB_ROLES()[0])];
  labOpen = labRows.length === 1 ? 0 : -1;   // one line: open; more: the summaries
  const prev = D.events.filter(e => e.id !== ev.id && e.labour?.rows?.length).sort((a, b) => b.date.localeCompare(a.date))[0];
  q('btn-lab-copy').hidden = !prev || (LO.planOf(ev)?.att || []).length > 0 || (LO.planOf(ev)?.pkgs || []).length > 0;   // CD-653-02: never replaces lines with recorded work
  q('btn-lab-copy').dataset.from = prev?.id || '';
  populateSelect('lab-mode', PAY_MODES, sheet.mode || '');
  populateSelect('lab-ven', [{ v: '', l: 'Choose contractor – ठेकेदार निवडा' },
    ...D.vendors.filter(v => !isPerson(v)).sort((a, b) => String(a.name).localeCompare(String(b.name))).map(v => ({ v: v.id, l: v.name }))], sheet.venId || '');
  q('lab-bill').value = sheet.billTotal || '';
  labAtt = {}; labSplit = ''; labPlanOpen = false; labChk = null; labSnap = labSnapOf();
  clearFieldErrors();
  // §13: opens on Attendance once the owner planned shifts or recorded attendance by day; otherwise on Costs, the quick way
  // (needs made only by sending an order do not change where the sheet opens)
  const pl = LO.planOf(ev);
  setLabView((pl?.att || []).length || (pl?.needs || []).some(n => n.planned) ? 'att' : 'costs');
  openSheet('lab-modal');
}

/* ── v6.5.0 Stage 3: the Labour workspace (design rev 5 §13) ──────────────────────────────────────────────────────────
   One sheet, four views. Plan: worker types by working day and shift. Orders: each contractor's order (6.4.0 order
   sheet, on top). Attendance: who came, by day, shift, contractor and line. Costs: the 6.4.0 labour sheet, the only
   place money is calculated. An event with no plan opens on Costs: the quick way for a small event stays as it was.
   Plan actions save the plan alone (one checked event save). Attendance and corrections save through saveLabour, so
   the plan, the sheet and every expense change are ONE transaction. */
let labView = 'costs', labAtt = {}, labSplit = '', labPlanOpen = false, labSnap = '';
// The Costs sheet as last opened or saved: Correct contractor runs only on a sheet with no unsaved edits (CD-653-04)
const labSnapOf = () => JSON.stringify([labRows, q('lab-bill').value.trim(), q('lab-mode').value]);
const labNow = () => new Date().toISOString();
const SHIFT_ORDER = ['m', 'f', 'e', 'n', 'l', 't'];
const shiftName = k => String(SHIFTS[k] || k).split(' – ')[0];
// The labour sheet as it stands on screen (unsaved Costs edits included), for the module's checks
const labLiveEv = ev => ({ ...ev, labour: { ...(ev.labour || {}), rows: labRows.map(r => ({ ...r })) } });
function labErr(msg) { const el = q('lab-err'); el.textContent = msg || ''; el.hidden = !msg; if (msg) el.scrollIntoView({ block: 'nearest' }); }
// "12 Dec Evening 6, 13 Dec Morning 8": a dated line's expense note, from its entries by day
function labDatedText(plan, r) {
  if (!plan?.dated?.[r.id]) return '';
  const parts = (plan.att || []).filter(a => a.row === r.id && a.n > 0).map(a => ({ a, n: (plan.needs || []).find(x => x.id === a.need) })).filter(x => x.n)
    .sort((x, y) => x.n.date.localeCompare(y.n.date) || SHIFT_ORDER.indexOf(x.n.shift) - SHIFT_ORDER.indexOf(y.n.shift));
  return parts.map(({ a, n }) => `${fmtDate(n.date)} ${shiftName(n.shift)} ${a.n}`).join(', ');
}
function setLabView(v) {
  labView = v; labErr('');
  q('lab-view').querySelectorAll('[data-lab-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.labView === v)));
  for (const k of ['plan', 'orders', 'att', 'costs']) q('lab-v-' + k).hidden = k !== v;
  q('lab-total').hidden = v !== 'costs';
  const save = q('btn-save-lab');
  save.hidden = v === 'plan' || v === 'orders';
  save.innerHTML = v === 'att' ? tr('Save attendance', 'हजेरी जतन') : tr('Save sheet', 'जतन');
  renderLabView();
}
function renderLabView() {
  const ev = labEvent(); if (!ev) return;
  if (labView === 'plan') renderLabPlan(ev);
  else if (labView === 'orders') renderLabOrders(ev);
  else if (labView === 'att') renderLabAtt(ev);
  else { renderLabRows(); renderLabCheck(ev); }
}
// After a save that keeps the workspace open: the sheet lines come back from what was stored
function labReload() {
  const ev = labEvent(); if (!ev) return;
  labRows = (ev.labour?.rows || []).map(labRow);
  labAtt = {}; labSplit = '';
  if (labOpen >= labRows.length) labOpen = -1;
  q('lab-bill').value = ev.labour?.billTotal || '';
  labSnap = labSnapOf();
  renderLabView();
}
const needsByDay = plan => { const m = new Map();
  for (const n of [...(plan?.needs || [])].sort((a, b) => a.date.localeCompare(b.date) || (a.time && b.time ? a.time.localeCompare(b.time) : 0) || SHIFT_ORDER.indexOf(a.shift) - SHIFT_ORDER.indexOf(b.shift) || a.role.localeCompare(b.role)))   // within a day by reporting time when both have one
    (m.get(n.date) || m.set(n.date, []).get(n.date)).push(n);
  return m; };
const dayHead = (ev, d) => `${esc(fmtDayDate(d, 'en'))}${d === ev.date ? ` · ${tr('event day', 'कार्यक्रमाचा दिवस')}` : d < ev.date ? ` · ${tr('day before', 'आदल्या दिवशी')}` : ''}`;

/* Plan view: needs by working day. A need with work recorded keeps its day, shift and worker type (register I). */
function renderLabPlan(ev) {
  const plan = LO.planOf(ev), days = needsByDay(plan), roles = LAB_ROLES();
  const worked = id => (plan?.att || []).some(a => a.need === id);
  const need = n => { const rd = LO.needReadiness(ev, n, D.vendors);
    const facts = [n.time ? fmtTime(n.time) : '', n.ends === 'next' ? tr('ends after midnight', 'मध्यरात्रीनंतर') : '', n.purpose ? esc(n.purpose) : '',
      rd.ordered ? `${tr('ordered', 'ऑर्डर')} ${rd.ordered}` : '', rd.confirmed ? `${tr('confirmed', 'पक्के')} ${rd.confirmed}` : '', rd.recorded ? `${tr('came', 'आले')} ${rd.actual}` : ''].filter(Boolean).join(' · ');
    return `<div class="lab-need${n.cancel ? ' off' : ''}" data-need="${esc(n.id)}">
      <div class="lab-need-h"><strong>${esc(short(n.role))}</strong> · ${tr(...SHIFTS[n.shift].split(' – '))}${n.extra ? ` <span class="chip info">${tr('extra', 'जादा')}</span>` : ''}${n.cancel ? ` <span class="chip neg">${tr('called off', 'रद्द')}</span>` : ''}</div>
      ${facts ? `<div class="meta">${facts}</div>` : ''}
      <div class="lab-need-row">
        <div class="field" style="margin:0"><label for="ln-req-${esc(n.id)}">${tr('How many', 'किती')}</label><input type="number" id="ln-req-${esc(n.id)}" data-ln="req" min="1" step="1" inputmode="numeric" placeholder="not decided" value="${n.req ?? ''}"${n.cancel ? ' disabled' : ''}></div>
        <div class="field" style="margin:0"><label for="ln-time-${esc(n.id)}">${tr('Time', 'वेळ')}</label><input type="time" id="ln-time-${esc(n.id)}" data-ln="time" value="${esc(n.time || '')}"${n.cancel ? ' disabled' : ''}></div>
      </div>
      <div class="btn-row" style="margin-top:var(--s2)">${!n.cancel && !labRows.some(r => r.role === n.role && r.venId && !isExtra(r) && !isJob(r)) ? `<button type="button" class="btn-sm" data-ln-act="ven">${tr('Choose contractor', 'ठेकेदार निवडा')}</button>` : ''}${n.cancel
        ? `<button type="button" class="btn-sm" data-ln-act="restore">${tr('Bring back', 'परत घ्या')}</button>`
        : `<button type="button" class="btn-sm" data-ln-act="cancel">${tr('Call off', 'रद्द करा')}</button>`}${!worked(n.id) ? `<button type="button" class="btn-sm" data-ln-act="remove">${tr('Remove', 'काढा')}</button>` : ''}</div>
    </div>`; };
  const opt = (v, l, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`;
  const shiftRoles = roles;
  q('lab-v-plan').innerHTML = `
    ${days.size ? [...days].map(([d, ns]) => `<div class="lab-grp"><span>${dayHead(ev, d)}</span><span>${ns.filter(n => !n.cancel).length}</span></div><div class="card lab-card">${ns.map(need).join('')}</div>`).join('')
      : `<div class="meta guide" style="margin-bottom:var(--s3)">${tr('Plan which workers you need on each day and shift. For a small event you can skip this and use Costs.', 'प्रत्येक दिवशी व शिफ्टमध्ये कोणते मजूर हवेत ते ठरवा. लहान कार्यक्रमासाठी थेट खर्च वापरा.')}</div>`}
    <details class="lab-add"${labPlanOpen || !days.size ? ' open' : ''} id="lab-add-need"><summary>${tr('+ Add a shift', '+ शिफ्ट जोडा')}</summary>
      <div class="pair" style="margin-top:var(--s2)">
        <div class="field" style="margin:0"><label for="ln-role">${tr('Worker', 'मजूर')}</label><select id="ln-role">${shiftRoles.map(h => opt(h, h, '')).join('')}</select></div>
        <div class="field" style="margin:0"><label for="ln-date">${tr('Day', 'दिवस')}</label><input type="date" id="ln-date" value="${esc(ev.date || '')}"></div>
      </div>
      <div class="pair" style="margin-top:var(--s2)">
        <div class="field" style="margin:0"><label for="ln-shift">${tr('Shift', 'शिफ्ट')}</label><select id="ln-shift">${SHIFT_ORDER.map(k => opt(k, SHIFTS[k], 'm')).join('')}</select></div>
        <div class="field" style="margin:0"><label for="ln-time">${tr('Time', 'वेळ')}</label><input type="time" id="ln-time"></div>
      </div>
      <div class="pair" style="margin-top:var(--s2)">
        <div class="field" style="margin:0"><label for="ln-req">${tr('How many', 'किती')}</label><input type="number" id="ln-req" min="1" step="1" inputmode="numeric" placeholder="optional"></div>
        <div class="field" style="margin:0"><label for="ln-purpose">${tr('Work', 'काम')}</label><input type="text" id="ln-purpose" maxlength="80" placeholder="optional"></div>
      </div>
      <label class="check-row" style="margin:var(--s2) 0 0"><input type="checkbox" id="ln-ends"><span>${tr('Ends after midnight', 'मध्यरात्रीनंतर संपेल')}</span></label>
      <label class="check-row" style="margin:var(--s1) 0 0"><input type="checkbox" id="ln-extra"><span>${tr('Extra work (not in the quote)', 'जादा काम')}</span></label>
      <button type="button" class="btn btn-secondary" data-ln-act="add" style="width:100%;margin-top:var(--s2)">${tr('Add shift', 'शिफ्ट जोडा')}</button>
    </details>
    <details class="lab-add"><summary>${tr('Use a schedule', 'नमुना वेळापत्रक')}</summary>
      <div class="pair" style="margin-top:var(--s2)">
        <div class="field" style="margin:0"><label for="ln-tpl">${tr('Schedule', 'वेळापत्रक')}</label><select id="ln-tpl">${Object.keys(LO.TEMPLATES).map(k => opt(k, LAB_TPL[k] || k, 'lunch')).join('')}</select></div>
        <div class="field" style="margin:0"><label for="ln-tpl-role">${tr('Worker', 'मजूर')}</label><select id="ln-tpl-role">${shiftRoles.map(h => opt(h, h, '')).join('')}</select></div>
      </div>
      <div class="meta" style="margin-top:var(--s1)">${tr('Adds the usual days and shifts only; how many people stays for you to fill.', 'फक्त दिवस व शिफ्ट जोडते; किती ते तुम्ही भरा.')}</div>
      <button type="button" class="btn btn-secondary" data-ln-act="tpl" style="width:100%;margin-top:var(--s2)">${tr('Add these shifts', 'या शिफ्ट जोडा')}</button>
    </details>`;
  fitSelects(q('lab-v-plan'));
}
const LAB_TPL = { breakfast: 'Breakfast – नाश्ता', lunch: 'Lunch – दुपारचे जेवण', dinner: 'Dinner – रात्रीचे जेवण', fullday: 'Full day – पूर्ण दिवस',
  corporate: 'Corporate – कंपनी', house: 'House function – घरगुती', outdoor: 'Outdoor – बाहेरील' };
// One plan action: computed by the module on the event as stored, saved alone in one checked event save
async function labPlanDo(fn, ok) {
  const ev = labEvent(); if (!ev) return;
  let out;
  try { out = fn(ev); } catch (e) { labErr(e.message); return; }
  if (out.changed === false) return;
  await runSave('labour-plan', async () => {
    try { await patchEvent(ev.id, { labourPlan: out.labourPlan }); }
    catch (e) { labErr('Nothing was saved: ' + (e.message || 'try again') + ' – जतन झाले नाही'); return; }
    labErr(''); renderLabView(); if (ok) showToast(ok, 'success'); refreshCurrent();
  });
}
function labPlanAction(act, needId) {
  // 6.6.3 (owner): a shift added in Plan gets its contractor here; the worker line opens in Costs with the contractor box, then Save sheet
  if (act === 'ven') {
    const n = LO.planOf(labEvent())?.needs.find(x => x.id === needId); if (!n) return;
    setLabView('costs'); labRows.push(newWorkerRow(n.role)); openLabLine(labRows.length - 1, true); return;
  }
  if (act === 'add') {
    const f = { role: qv('ln-role'), date: qv('ln-date'), shift: qv('ln-shift'), time: qv('ln-time'), req: qv('ln-req'), purpose: qv('ln-purpose'),
      ends: q('ln-ends').checked ? 'next' : 'same', extra: q('ln-extra').checked };
    labPlanOpen = true;
    return labPlanDo(ev => LO.addNeed(ev, f, uid, labNow()), 'Shift added – शिफ्ट जोडली');
  }
  if (act === 'tpl') return labPlanDo(ev => { const o = LO.applyTemplate(ev, qv('ln-tpl'), qv('ln-tpl-role'), uid, labNow()); if (!o.added) return { changed: false }; return o; }, 'Shifts added – शिफ्ट जोडल्या');
  if (act === 'cancel') return labPlanDo(ev => LO.cancelNeed(ev, needId, '', labNow()), 'Shift called off – शिफ्ट रद्द');
  if (act === 'restore') return labPlanDo(ev => LO.restoreNeed(ev, needId, labNow()));
  if (act === 'remove') return labPlanDo(ev => LO.removeNeed(ev, needId), 'Shift removed – शिफ्ट काढली');
}
function labNeedEdit(needId, k, v) { return labPlanDo(ev => LO.editNeed(ev, needId, { [k]: v }, labNow())); }

/* ── v6.5.0 Stage 4: the labour cost check (Costs view) and readiness (event page, Home) ──────────────────────────────
   labour-orders.js works out every item (§6) and readiness issue (§6b); here each cost item is shown with the decisions
   that apply to it now. A decision is appended to labourPlan.review in one checked event save. Nothing here sends a
   message, confirms an order, records attendance or creates an expense. */
const LAB_D = { final: ['Final amount confirmed', 'अंतिम रक्कम पक्की'], paiddirect: ['Paid directly (cost recorded)', 'थेट दिले (खर्च नोंदला)'],
  expected: ['Bill expected later', 'बिल यायचे आहे'], nocharge: ['No charge', 'शुल्क नाही'], na: ['Not applicable', 'लागू नाही'],
  included: ['Included in the rate', 'दरात समाविष्ट'], recorded: ['Recorded on the other-work line', 'इतर कामात नोंदले'], extra: ['It is extra', 'जादा आहे'],
  distinct: ['Not a duplicate', 'दुहेरी नाही'], undated: ['Accept the total without days', 'दिवसांशिवाय एकूण मान्य'] };
const labDLabel = (it, d) => it.kind === 'meals' ? ({ recorded: ['Recorded separately', 'वेगळे नोंदले'], included: ['Included in food costs', 'जेवणाच्या खर्चात'], na: ['Not applicable', 'लागू नाही'] })[d]
  : it.kind === 'pkgover' && d === 'included' ? ['Included in the package', 'पॅकेजमध्ये'] : it.kind === 'cxl' && d === 'recorded' ? ['Charge recorded separately', 'शुल्क वेगळे नोंदले'] : it.kind === 'cxl' && d === 'included' ? ['Included in an existing expense', 'आधीच्या खर्चात समाविष्ट']
  : it.kind === 'extra' && d === 'expected' ? ['Amount expected later', 'रक्कम यायची आहे'] : LAB_D[d];
const LAB_PKG_WHY = { 'price-removed': ['Its price line was removed.', 'किंमतीची ओळ काढली.'], 'no-price': ['Its price line has no charge, or is not by order.', 'किंमतीच्या ओळीत रक्कम नाही.'],
  contractor: ['Its price line is another contractor’s.', 'किंमतीची ओळ दुसऱ्या ठेकेदाराची.'], empty: ['It covers no shift.', 'कोणतीही शिफ्ट नाही.'],
  cover: ['It covers a line that is not this contractor’s, or was removed.', 'दुसऱ्याची किंवा काढलेली ओळ.'], overlap: ['A shift is in two packages.', 'एक शिफ्ट दोन पॅकेजमध्ये.'] };
const LAB_GO = { need: 'att', ord: 'att', drift: 'att' };
let labChk = null;   // { key, d } while a decision that needs a reason or the linked expenses is being filled in
const labHasCheck = ev => !ev.outsourced && (LO.hasPlan(ev) || LO.ordersOf(ev).length > 0);
function labItemWho(ev, it) {
  const n = it.need ? (LO.planOf(ev)?.needs || []).find(x => x.id === it.need) : null;
  // 6.7 Stage 0 (B-22): returns markup (tr() gives HTML), so names are escaped here and the caller does not escape again
  return [it.venId ? esc(venName(it.venId)) : ['bill', 'extra'].includes(it.kind) ? tr('Workers paid directly', 'थेट दिलेले मजूर') : '',
    n ? esc(`${short(n.role)} · ${fmtDate(n.date)} ${shiftName(n.shift)}`) : '',
    it.kind === 'bill' ? (it.recorded ? tr(`recorded ${fmtCurrency(it.recorded)}`, `नोंदले ${fmtCurrency(it.recorded)}`) : tr('no cost recorded yet', 'खर्च नोंदलेला नाही')) : ''].filter(Boolean).join(' · ');
}
// 6.8.5: the first few checks show; the rest wait folded, so a long list is not a wall in front of the rates
const LAB_CHK_SHOW = 3; let labChkAll = false;
function renderLabCheck(ev) {
  const box = q('lab-check'); if (!box) return;
  const chk = LO.labourCostCheck(ev, D.expenses, new Date());
  if (!chk.applies) { box.innerHTML = ''; return; }
  if (labChk && !chk.open.some(i => i.key === labChk.key)) labChk = null;
  const form = it => `<div class="lab-chk-form">${LO.REASON_NEEDED.includes(labChk.d) ? `<div class="field" style="margin:var(--s2) 0 0"><label for="lab-chk-reason">${tr('Reason', 'कारण')}</label><input type="text" id="lab-chk-reason" maxlength="200"></div>` : ''}
      ${(it.link || []).includes(labChk.d) ? `<div class="meta" style="margin-top:var(--s2)">${tr('Recorded under:', 'या खर्चात नोंदले:')}</div>${it.linkable.map(id => { const x = D.expenses.find(y => y.id === id);
        return `<label class="check-row"><input type="checkbox" data-chk-exp="${esc(id)}"><span data-nl>${esc(short(x?.head || x?.cat || ''))} · ${fmtCurrency(Number(x?.amt) || 0)}</span></label>`; }).join('')}` : ''}
      <div class="btn-row" style="margin-top:var(--s2)"><button type="button" class="btn-sm" data-chk-save="1">${tr(`Save: ${labDLabel(it, labChk.d)[0]}`, 'जतन')}</button><button type="button" class="btn-sm" data-chk-cancel="1">${tr('Cancel', 'रद्द')}</button></div></div>`;
  const item = it => `<div class="lab-chk" data-chk="${esc(it.key)}" data-chk-kind="${it.kind}">
      <div class="title-sm">${esc(it.en)}${it.pending ? ` <span class="chip due">${tr('costs pending', 'खर्च बाकी')}</span>` : it.stale ? ` <span class="chip neg">${tr('changed since you decided', 'निर्णयानंतर बदल')}</span>` : ''}</div>
      ${labItemWho(ev, it) ? `<div class="meta" data-nl>${labItemWho(ev, it)}</div>` : ''}
      ${it.kind === 'drift' ? `<div class="meta">${tr('Place it by day again, or accept its total without days: the days then stay unverified.', 'पुन्हा दिवसानुसार लिहा, किंवा दिवसांशिवाय एकूण मान्य करा: दिवस तपासलेले राहणार नाहीत.')}</div>` : ''}
      ${it.kind === 'exp' ? `<div class="meta">${tr('Its expense is missing: save the sheet again, or record the bill.', 'खर्च नोंदलेला नाही: यादी पुन्हा जतन करा किंवा बिल नोंदवा.')}</div>` : ''}
      ${it.kind === 'pkg' ? `<div class="meta">${tr(...(LAB_PKG_WHY[it.why] || LAB_PKG_WHY.cover))} ${tr('Fix its price line or make the package again; until then its lines need their own rate.', 'किंमत ओळ दुरुस्त करा; तोपर्यंत ओळींना दर हवा.')}</div>` : ''}
      ${labChk?.key === it.key ? form(it) : `<div class="btn-row lab-chk-d">${it.allow.map(d => `<button type="button" class="btn-sm" data-chk-d="${d}">${tr(...labDLabel(it, d))}</button>`).join('')}${LAB_GO[it.kind] ? `<button type="button" class="btn-sm" data-action="lab-view" data-id="${LAB_GO[it.kind]}">${tr('Record attendance', 'हजेरी नोंदवा')}</button>` : ''}</div>`}
    </div>`;
  box.innerHTML = `<div class="card pad lab-check-card" id="lab-check-card"><div class="title-sm" data-chk-head>${chk.open.length ? tr(`Cost check · ${chk.open.length} to resolve`, `खर्च तपासणी · ${chk.open.length} बाकी`) : tr('Cost check · all resolved', 'खर्च तपासणी · पूर्ण')}</div>
    ${chk.open.length ? `<div class="meta">${tr('Record each one, or decide it here. A decision is undone by any later change to what it was based on. Nothing here creates an expense.', 'प्रत्येक बाब नोंदवा किंवा इथे ठरवा. आधारात बदल झाल्यास निर्णय पुन्हा उघडतो. इथे खर्च तयार होत नाही.')}</div>${chk.open.slice(0, LAB_CHK_SHOW).map(item).join('')}${chk.open.length > LAB_CHK_SHOW ? `<details id="lab-chk-more"${labChkAll || (labChk && chk.open.findIndex(i => i.key === labChk.key) >= LAB_CHK_SHOW) ? ' open' : ''}><summary class="title-sm">${tr(`${chk.open.length - LAB_CHK_SHOW} more to check later`, `आणखी ${chk.open.length - LAB_CHK_SHOW}, नंतर तपासा`)}</summary>${chk.open.slice(LAB_CHK_SHOW).map(item).join('')}</details>` : ''}` : ''}</div>`;
  q('lab-chk-more')?.addEventListener('toggle', e => { labChkAll = e.target.open; });
}
async function labDecide(key, d) {
  const ev = labEvent(); if (!ev) return;
  if (labSnap !== labSnapOf()) { labErr('Save the sheet first, then decide – आधी यादी जतन करा'); return; }
  const it = LO.labourCostCheck(ev, D.expenses, new Date()).open.find(i => i.key === key); if (!it) return;
  if ((LO.REASON_NEEDED.includes(d) || (it.link || []).includes(d)) && !(labChk?.key === key && labChk.d === d)) { labChk = { key, d }; labErr(''); renderLabCheck(ev); return; }
  const reason = q('lab-chk-reason')?.value || '', exp = [...q('lab-check').querySelectorAll('[data-chk-exp]:checked')].map(b => b.dataset.chkExp);
  let rec; try { rec = LO.decide(it, d, reason, labNow(), { exp }); } catch (e) { labErr(e.message); return; }
  const plan = LO.planOf(ev) || { needs: [], att: [], pkgs: [], review: [] };
  labChk = null;
  await labPlanDo(() => ({ labourPlan: { ...plan, review: [...(plan.review || []), rec] } }), 'Decision saved – निर्णय जतन');
}
// "in 20 h · Sat 12 Dec, 4:00 PM": how soon a reporting moment is
function labWhen(at, now = new Date()) {
  if (!at) return '';
  const h = (at - now) / 3600000, day = localDay(at.toISOString()), hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const when = `${fmtDayDate(day, 'en')}${hm !== '00:00' ? ', ' + fmtTime(hm) : ''}`;
  return h > 0 && h <= 48 ? `${tr(`in ${Math.max(1, Math.round(h))} h`, `${Math.max(1, Math.round(h))} तासांत`)} · ${when}` : when;
}
const LAB_DUE_CHIP = { urgent: ['within 24 h', '२४ तासांत', 'neg'], warning: ['within 48 h', '४८ तासांत', 'due'] };
/* 6.7 Stage 1: what is pending about this event's labour, as one line of chips (one per kind, with how many), not one
   row per shift. Each chip opens the first of its kind, as the rows did. Once the event is held: the cost check. */
const LAB_SUM = {
  'not-decided': k => [`${k} shift${k === 1 ? '' : 's'}: how many not decided`, `${k} शिफ्ट: संख्या ठरली नाही`],
  'not-ordered': k => [`${k} shift${k === 1 ? '' : 's'} not booked`, `${k} शिफ्ट बुक नाहीत`],
  'not-sent': k => [`${k} booking${k === 1 ? '' : 's'} not sent`, `${k} बुकिंग पाठवली नाही`],
  untold: k => [`${k} change${k === 1 ? '' : 's'} not sent`, `${k} बदल कळवले नाहीत`],
  awaiting: k => [`${k} waiting for reply`, `${k} उत्तराची वाट`],
  partly: k => [`${k} partly confirmed`, `${k} अंशतः पक्के`],
  short: (k, n) => [`${n || k} short`, `${n || k} कमी`],
  over: (k, n) => [`${n || k} more than needed`, `${n || k} जास्त`],
  ack: k => [`${k} change${k === 1 ? '' : 's'} not accepted yet`, `${k} बदल मान्य नाहीत`],
  'still-expected': k => [`${k} expect${k === 1 ? 's' : ''} the old numbers`, `${k} जुनी संख्या धरून`],
  review: k => [`${k} booking${k === 1 ? '' : 's'} to check`, `${k} बुकिंग तपासा`],
  'att-missing': k => [`${k} shift${k === 1 ? '' : 's'}: who came not recorded`, `${k} शिफ्ट: हजेरी नाही`],
  'att-unverified': k => [`${k} attendance to enter again`, `${k} हजेरी पुन्हा भरा`] };
const LAB_SUM_TONE = { awaiting: 'info', partly: 'info' };
function labourIssuesBlock(ev) {
  if (!labHasCheck(ev)) return '';
  // Before and on the event day: readiness; once held: the cost check (attendance is one of its items)
  const now = new Date(), stage = eventStage(ev), chk = stage === 'held' ? LO.labourCostCheck(ev, D.expenses, now) : null;
  const costOpen = chk?.applies ? chk.open.length : 0;
  const iss = stage === 'held' ? [] : LO.labourReadiness(ev, now, D.vendors).issues;
  if (!iss.length && !costOpen) return '';
  const chip = kind => { const its = iss.filter(i => i.kind === kind), i = its[0], n = its.reduce((s, x) => s + (Number(x.n) || 0), 0);
    const [en, mr] = (LAB_SUM[kind] || (k => [`${i.en} (${k})`, `${i.en} (${k})`]))(its.length, n);
    const tone = its.some(x => x.due === 'urgent') ? 'neg' : LAB_SUM_TONE[kind] || 'due';
    return `<button type="button" class="chip ${tone} lab-ov-chip" data-action="lab-go" data-id="${esc([ev.id, i.target.view, i.target.need, i.target.venId].join('|'))}" data-issue="${kind}" title="${esc(i.en)}">${tr(esc(en), esc(mr))}${its.some(x => x.due === 'urgent' || x.due === 'warning') ? ` · ${tr(...(LAB_DUE_CHIP[its.some(x => x.due === 'urgent') ? 'urgent' : 'warning']).slice(0, 2))}` : ''}</button>`; };
  return `<div class="card lab-ov-sum" id="lab-issues">${[...new Set(iss.map(i => i.kind))].map(chip).join('')}
    ${costOpen ? `<button type="button" class="chip due lab-ov-chip" data-action="lab-go" data-id="${esc(ev.id + '|costs||')}" data-issue="cost-check">${tr(`Labour cost check · ${costOpen} to resolve`, `मजुरी खर्च तपासणी · ${costOpen} बाकी`)}${chk.pending.length ? ` · ${tr('costs pending', 'खर्च बाकी')}` : ''}</button>
    <div class="meta">${tr('The contribution stays provisional until these are resolved.', 'या बाबी पूर्ण होईपर्यंत योगदान अंदाजे.')}</div>` : ''}</div>`;
}
// Home: labour of coming events that needs doing in the next 48 hours (or attendance still to record), one row per event
function labourReadyCard() {
  const now = new Date(), t = today(), rows = [];
  for (const ev of D.events) {
    if (ev.date < t || !labHasCheck(ev)) continue;
    const iss = LO.labourReadiness(ev, now, D.vendors).issues.filter(i => i.due === 'urgent' || i.due === 'warning' || i.kind.startsWith('att-'));
    if (iss.length) rows.push({ ev, iss });
  }
  if (!rows.length) return '';
  const rank = { urgent: 0, warning: 1, after: 2 };
  rows.sort((a, b) => rank[a.iss[0].due] - rank[b.iss[0].due] || (a.iss[0].at || 0) - (b.iss[0].at || 0));
  return `<div class="sec"><span class="sec-title">${tr('Labour – next 48 hours', 'मजूर – पुढचे ४८ तास')}</span></div>
    <div class="card list" id="lab-ready">${rows.map(({ ev, iss }) => { const i = iss[0], chip = LAB_DUE_CHIP[i.due];
      return `<div class="row" role="button" tabindex="0" data-action="lab-go" data-id="${esc([ev.id, i.target.view, i.target.need, i.target.venId].join('|'))}" data-ready-ev="${esc(ev.id)}">
        <div class="row-ic">${icon('users', 18)}</div>
        <div class="row-body"><div class="title-sm trunc"><span data-nl>${esc(ev.name)}</span>${chip ? ` <span class="chip ${chip[2]}">${tr(chip[0], chip[1])}</span>` : ''}</div>
          <div class="meta trunc" data-nl>${[esc(i.en), i.venId ? esc(venName(i.venId)) : '', labWhen(i.at, now)].filter(Boolean).join(' · ')}${iss.length > 1 ? ` · ${tr(`+${iss.length - 1} more`, `+${iss.length - 1}`)}` : ''}</div></div>
        ${icon('chevron', 18)}</div>`; }).join('')}</div>`;
}
// A warning's link: the event, then the Labour workspace on the view, need or contractor concerned
/* 6.2.1: + Workers goes straight to a new worker line. 6.7 Stage 1 (B-20): when the event has a plan, workers are
   added as shifts, so the Plan opens with "+ Add a shift" open instead of a line on Attendance. */
function labAddWorkers() {
  const ev = D.events.find(e => e.id === curRef);
  openLabModal();
  if (!(LO.planOf(ev)?.needs || []).length) { setTimeout(addLabWorker, 320); return; }
  setLabView('plan'); labPlanOpen = true; renderLabView();
  setTimeout(() => { const el = q('lab-add-need'); if (el) { el.open = true; el.scrollIntoView({ block: 'center' }); } }, 320);
}
/* 6.7 Stage 2a (owner + review, 10 Dec): Add workers. One form: worker type, contractor (optional), agreed rate (optional),
   any number of days and shifts with how many and the reporting time; + Another worker type for a contractor who sends
   several. One save writes the planned shifts (LO.addNeed, the plan's own checks) and, when a contractor is chosen, their
   worker line, in one checked event write. Nothing else: no attendance, no expense, no payment, no booking until asked.
   Suggestions (the contractor and rate used last time) are shown as taps, never filled in for you. The draft is a plain
   object so voice can fill it and unfinished work can be kept later (B-8). */
let awDraft = null, loTickNeeds = null;
// An empty time box is blank on a phone: say what to do (hidden once a time is set, and where the browser shows --:--)
const timeHint = () => `<span class="time-hint" aria-hidden="true">${getLang() === 'mr' ? 'वेळ निवडा' : 'Set time'}</span>`;
for (const type of ['input', 'change']) document.addEventListener(type, e => { if (e.target.matches?.('input[type=time]')) e.target.closest('.field')?.classList.toggle('t-empty', !e.target.value); });
const AW_ROLES = () => LAB_ROLES().filter(h => !JOB_LABOUR.includes(h));
const awShift = (date, shift = 'm') => ({ date: date || '', shift, time: '', req: '', ends: false });
// The contractor and rate this worker type had on the most recent other event (a suggestion only)
function awLastTime(role, evId, cook = false) {
  const evs = D.events.filter(e => e.id !== evId && e.date).sort((a, b) => b.date.localeCompare(a.date));
  for (const e of evs) { const r = (e.labour?.rows || []).find(x => x.role === role && x.venId && !isExtra(x) && isJob(x) === cook && D.vendors.some(v => v.id === x.venId)); if (r) return { venId: r.venId, rate: Number(r.rate) > 0 ? Number(r.rate) : 0 }; }
  return null;
}
function openAddWorkers() {
  const ev = labEvent(); if (!ev) return;
  awDraft = { evId: ev.id, venId: '', more: false, err: '', groups: [{ role: AW_ROLES()[0] || '', rate: '', shifts: [awShift(ev.date)] }] };
  renderAddWorkers();
  const entered = () => JSON.stringify([awDraft?.venId, awDraft?.groups]), start = entered();
  openSheet('aw-modal', () => { awDraft = null; }, () => !!awDraft && entered() !== start);   // Back, × and Escape ask before typed entries are lost
}
const awTotal = d => d.groups.reduce((t, g) => t + g.shifts.reduce((s, x) => s + (Number(x.req) > 0 ? Number(x.req) : 0), 0), 0);
const awCountText = d => { const total = awTotal(d), days = new Set(d.groups.flatMap(g => g.shifts.map(x => x.date)).filter(Boolean)).size;
  return total ? tr(`${total} worker-shift${total === 1 ? '' : 's'} on ${days} day${days === 1 ? '' : 's'}`, `${days} दिवसांत ${total} शिफ्ट`) : tr('How many: fill in when you know', 'किती ते कळल्यावर भरा'); };
function renderAddWorkers() {
  const d = awDraft, ev = D.events.find(e => e.id === d?.evId); if (!d || !ev) return;
  const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
  const [mine, inCat, others] = labContractors(d.groups[0].role, d.venId);
  const last = awLastTime(d.groups[0].role, ev.id);
  const shiftCard = (g, i, x, j) => `<div class="card aw-shift" data-aw-shift="${i}.${j}">
      <div class="pair"><div class="field"><label for="aw-d-${i}-${j}">${tr('Day', 'दिवस')}</label><input type="date" id="aw-d-${i}-${j}" data-aw-f="${i}.${j}.date" value="${esc(x.date)}"></div>
        <div class="field"><label for="aw-s-${i}-${j}">${tr('Shift', 'शिफ्ट')}</label><select id="aw-s-${i}-${j}" data-aw-f="${i}.${j}.shift">${SHIFT_ORDER.map(k => opt(k, SHIFTS[k], x.shift)).join('')}</select></div></div>
      <div class="pair"><div class="field"><label for="aw-q-${i}-${j}">${tr('How many', 'किती')}</label><input type="number" id="aw-q-${i}-${j}" data-aw-f="${i}.${j}.req" min="1" max="10000" step="1" inputmode="numeric" placeholder="not decided" value="${esc(x.req)}"></div>
        <div class="field${x.time ? '' : ' t-empty'}"><label for="aw-t-${i}-${j}">${tr('Report at', 'हजर वेळ')}</label><input type="time" id="aw-t-${i}-${j}" data-aw-f="${i}.${j}.time" value="${esc(x.time)}">${timeHint()}</div></div>
      ${d.more ? `<label class="check-row" style="margin:0"><input type="checkbox" data-aw-f="${i}.${j}.ends"${x.ends ? ' checked' : ''}><span>${tr('Ends after midnight', 'मध्यरात्रीनंतर संपेल')}</span></label>` : ''}
      ${g.shifts.length > 1 ? `<div class="row-btns"><button type="button" class="btn-sm" data-aw-act="del-shift" data-aw-i="${i}.${j}" aria-label="Remove this shift">${icon('trash', 16)}${tr('Remove', 'काढा')}</button></div>` : ''}</div>`;
  q('aw-body').innerHTML = `
    <div class="field"><label for="aw-ven">${tr('Contractor', 'ठेकेदार')} <span class="meta">${tr('optional', 'ऐच्छिक')}</span></label><select id="aw-ven" data-aw-f="ven">
      <option value="">Choose later – नंतर निवडा</option><option value="__new">+ New contractor – नवीन ठेकेदार</option>${workerOpts(mine, inCat, others, d.venId)}</select></div>
    ${last && last.venId !== d.venId ? `<div class="row-btns aw-sug"><button type="button" class="btn-sm" data-aw-act="use-ven" data-aw-i="${esc(last.venId)}">${tr(`${esc(venName(last.venId))} supplied ${esc(short(d.groups[0].role))} last time · Use`, `मागच्या वेळी ${esc(venName(last.venId))} · वापरा`)}</button></div>` : ''}
    ${d.groups.map((g, i) => { const lr = awLastTime(g.role, ev.id);
      return `<div class="aw-group" data-aw-group="${i}">
      ${d.groups.length > 1 ? `<div class="sec"><span class="sec-title">${tr(`Worker type ${i + 1}`, `मजूर प्रकार ${i + 1}`)}</span>${i ? `<button type="button" class="btn-sm" data-aw-act="del-group" data-aw-i="${i}">${tr('Remove', 'काढा')}</button>` : ''}</div>` : ''}
      <div class="pair"><div class="field"><label for="aw-role-${i}">${tr('Worker type', 'मजूर प्रकार')}</label><select id="aw-role-${i}" data-aw-f="${i}.role">${AW_ROLES().map(r => opt(r, r, g.role)).join('')}</select></div>
        <div class="field"><label for="aw-rate-${i}">${tr('Agreed rate', 'ठरलेला दर')} <span class="meta">${tr('optional', 'ऐच्छिक')}</span></label><input type="number" id="aw-rate-${i}" data-aw-f="${i}.rate" min="0" step="1" inputmode="numeric" placeholder="per worker-shift" value="${esc(g.rate)}"></div></div>
      ${lr?.rate && String(lr.rate) !== String(g.rate) ? `<div class="row-btns aw-sug"><button type="button" class="btn-sm" data-aw-act="use-rate" data-aw-i="${i}" data-aw-v="${lr.rate}">${tr(`Last time ${fmtCurrency(lr.rate)} · Use`, `मागच्या वेळी ${fmtCurrency(lr.rate)} · वापरा`)}</button></div>` : ''}
      <div class="sec"><span class="sec-title">${tr('Shifts', 'शिफ्ट')}</span></div>
      ${g.shifts.map((x, j) => shiftCard(g, i, x, j)).join('')}
      <div class="row-btns"><button type="button" class="btn-sm" data-aw-act="add-shift" data-aw-i="${i}">${icon('plus', 16)}${tr('Another shift', 'आणखी शिफ्ट')}</button>
        <button type="button" class="btn-sm" data-aw-act="next-day" data-aw-i="${i}">${icon('plus', 16)}${tr('Same shifts next day', 'पुढच्या दिवशी याच शिफ्ट')}</button></div></div>`; }).join('')}
    <div class="row-btns"><button type="button" class="btn-sm" data-aw-act="add-group">${icon('plus', 16)}${tr('Another worker type', 'आणखी मजूर प्रकार')}</button>
      <button type="button" class="btn-sm" data-aw-act="more" aria-pressed="${d.more}">${tr(d.more ? 'Fewer options' : 'More', d.more ? 'कमी' : 'अधिक')}</button></div>
    <div class="meta" style="margin-top:var(--s3)"><b data-aw-total>${awCountText(d)}</b>. ${tr('Saving makes a plan only: no attendance, no expense.', 'फक्त नियोजन: हजेरी किंवा खर्च नाही.')}</div>
    ${!(LO.planOf(ev)?.needs || []).length ? `<div class="row-btns" style="margin-top:var(--s2)"><button type="button" class="btn-sm" data-aw-act="old">${tr('Just record a worker line instead', 'फक्त मजूर ओळ नोंदवा')}</button></div>` : ''}
    <div class="meta" id="aw-err" role="alert" style="color:var(--neg)">${esc(d.err || '')}</div>`;
  q('aw-book').hidden = !d.venId;
  requestAnimationFrame(() => fitSelects(q('aw-modal')));   // after the language pass has shortened the option names
}
// Typing updates the draft without redrawing (the keyboard stays); a new worker type or contractor redraws for its suggestions
function awInput(el) {
  const d = awDraft, f = el.dataset.awF; if (!d || !f) return;
  if (f === 'ven' && el.value === '__new') { newWorker('aw', d.groups[0]?.role); el.value = d.venId; return; }
  if (f === 'ven') { d.venId = el.value; renderAddWorkers(); return; }
  const [i, j, k] = f.split('.'), g = d.groups[+i]; if (!g) return;
  if (j === 'role' || j === 'rate') { g[j] = el.value; if (j === 'role' && el.type !== 'number') renderAddWorkers(); return; }
  const x = g.shifts[+j]; if (!x) return;
  x[k] = el.type === 'checkbox' ? el.checked : el.value;
  if (k === 'req' || k === 'date') { const t = q('aw-modal').querySelector('[data-aw-total]'); if (t) t.innerHTML = awCountText(d); }
}
const awNextDay = date => { if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return ''; const [y, m, d] = date.split('-').map(Number), x = new Date(y, m - 1, d + 1); return x.toLocaleDateString('en-CA'); };   // local calendar day, as the date boxes show
function awAct(act, arg, el) {
  const d = awDraft, ev = labEvent(); if (!d || !ev) return;
  const g = d.groups[+arg];
  if (act === 'use-ven') d.venId = arg;
  else if (act === 'use-rate' && g) g.rate = el.dataset.awV;
  else if (act === 'add-shift' && g) { const l = g.shifts.at(-1);   // what usually follows: loading → night; night → next morning; morning → evening
    g.shifts.push(l?.shift === 'n' ? awShift(awNextDay(l.date) || ev.date, 'm') : awShift(l?.date || ev.date, l?.shift === 'l' ? 'n' : 'e')); }
  else if (act === 'next-day' && g) { const lastDay = g.shifts.map(x => x.date).filter(Boolean).sort().at(-1);
    g.shifts.push(...g.shifts.filter(x => x.date === lastDay).map(x => ({ ...x, date: awNextDay(x.date) }))); }
  else if (act === 'del-shift') { const [i, j] = arg.split('.').map(Number); d.groups[i]?.shifts.splice(j, 1); }
  else if (act === 'add-group') { const used = new Set(d.groups.map(x => x.role)); d.groups.push({ role: AW_ROLES().find(r => !used.has(r)) || AW_ROLES()[0], rate: '', shifts: d.groups[0].shifts.map(x => ({ ...x, req: '' })) }); }
  else if (act === 'del-group') d.groups.splice(+arg, 1);
  else if (act === 'more') d.more = !d.more;
  else if (act === 'old') { dismissOverlay().then(() => { if (q('aw-modal').classList.contains('active')) return; openLabModal(); setTimeout(addLabWorker, 320); }); return; }   // after this sheet has closed
  d.err = ''; renderAddWorkers();
}
/* The one save. Checks everything first and writes nothing when anything is wrong. */
function awBuild(ev, d) {
  const roles = d.groups.map(g => g.role);
  if (roles.some(r => !AW_ROLES().includes(r))) throw new Error('Choose the worker type – मजूर प्रकार निवडा');
  if (new Set(roles).size !== roles.length) throw new Error('The same worker type is chosen twice – एकच प्रकार दोनदा');
  let e = ev; const ids = [], seen = new Set(), src = new Map(), byGroup = new Map();   // src: planned shift → the worker line (rate) it was entered with
  for (const g of d.groups) {
    byGroup.set(g, []);
    if (g.rate !== '' && !(Number(g.rate) >= 0 && Number.isFinite(Number(g.rate)))) throw new Error('The rate is not a number – दर चुकीचा');
    if (!g.shifts.length) throw new Error(`Add at least one shift for ${short(g.role)}`);
    for (const x of g.shifts) {
      const where = `${short(g.role)} ${x.date ? fmtDayDate(x.date, 'en') : ''} ${(SHIFTS[x.shift] || '').split(' – ')[0]}`.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) throw new Error('Give each shift a day – प्रत्येक शिफ्टला दिवस द्या');
      if (x.req !== '' && !(Number.isInteger(Number(x.req)) && Number(x.req) >= 1 && Number(x.req) <= 10000)) throw new Error(`${where}: how many must be a whole number from 1 to 10,000`);
      const k = [g.role, x.date, x.shift].join('|'); if (seen.has(k)) throw new Error(`${where} is entered twice`); seen.add(k);
      let out; try { out = LO.addNeed(e, { role: g.role, date: x.date, shift: x.shift, time: x.time || '', req: x.req === '' ? '' : Number(x.req), purpose: '', ends: x.ends ? 'next' : 'same', extra: false }, uid, labNow()); }
      catch (err) { throw new Error(`${where}: ${err.message}`); }
      e = { ...e, labourPlan: out.labourPlan }; ids.push(out.needId); byGroup.get(g).push(out.needId);
    }
  }
  // The contractor's worker line for each type: reused when there is one; a different agreed rate on a line that already
  // has work or a rate gets its own line (same contractor, same type), so nothing recorded changes. No contractor and
  // no rate: the plan alone (shown under Not booked yet).
  const rows = (ev.labour?.rows || []).map(r => ({ ...r }));
  for (const g of d.groups) {
    const rate = g.rate === '' ? 0 : Number(g.rate);
    if (!d.venId && !rate) continue;
    const mine = rows.filter(r => r.role === g.role && (r.venId || '') === d.venId && !isExtra(r) && !isJob(r));
    const same = mine.find(r => rate && Number(r.rate) === rate) || (!rate ? mine[0] : null);
    const blank = same ? null : mine.find(r => !(Number(r.rate) > 0) && !heads(r) && !labKept(ev, rows, r) && !LO.isDated(ev, r.id));
    if (blank) blank.rate = rate;
    // 6.7.1: only what was entered. No contractor chosen stays no contractor (never last time's).
    const made = same || blank ? null : { id: uid('LB'), role: g.role, rate: rate || '', counts: {}, ...(d.venId ? { venId: d.venId } : {}) };
    if (made) rows.push(made);
    for (const id of byGroup.get(g)) src.set(id, (same || blank || made).id);
  }
  return { labourPlan: e.labourPlan, rows, ids, src };
}
async function awSave(book) {
  const d = awDraft, ev = labEvent(); if (!d || !ev) return;
  let out; try { out = awBuild(ev, d); } catch (e) { d.err = e.message; const el = q('aw-err'); if (el) { el.textContent = d.err; el.scrollIntoView({ block: 'center' }); } return; }
  const venId = d.venId, total = awTotal(d);
  await runSave('labour-plan', async () => {
    try { await patchEvent(ev.id, { labourPlan: out.labourPlan, labour: { ...(ev.labour || { mode: '', expIds: {} }), rows: out.rows } }); }
    catch (e) { d.err = 'Nothing was saved: ' + (e.message || 'try again') + ' – जतन झाले नाही'; renderAddWorkers(); return; }
    await closeOverlay();
    showToast(total ? `${total} worker-shift${total === 1 ? '' : 's'} planned – नियोजन जतन` : 'Shifts planned – नियोजन जतन', 'success');
    refreshCurrent();
    if (book && venId) { loTickNeeds = new Map(out.ids.map(id => [id, out.src.get(id) || ''])); openLabourOrder(venId); loTickNeeds = null; }
  });
}
/* 6.7 Stage 2b (owner: "Yes, start 2b"): Add cook, one form like Add workers. Main or specialist; the cook (optional), the
   meal, day, reporting time and team; a specialist's dishes from that meal's menu; an agreed charge if there is one.
   Saves one cook line. No charge: only the event is written, so no expense. A charge: saved through the labour sheet's
   own save, so it becomes the same one expense owed to that cook as before. Nothing is confirmed or sent by saving.
   Opened with a saved line's id it is the same form for that cook's meal and dishes only. */
let ckDraft = null;
const ckSpecial = () => LAB_ROLES().filter(h => JOB_LABOUR.includes(h) && h !== MAIN_COOK);
const ckRow = d => { const [meal, svc] = d.meal.split('|'); return { id: d.id, role: d.main ? MAIN_COOK : d.role, meal: meal || '', svc: svc || '', dishes: d.main ? [] : d.dishes }; };
function ckService(ev, d) { const { meal, svc } = ckRow(d); return eventServices(ev).services.find(s => svc ? s.id === svc : s.meal === meal) || null; }
const ckDay = (ev, d) => ckService(ev, d)?.date || ev.date || '';
function openAddCook(rowId = '') {
  const ev = labEvent(); if (!ev) return;
  const rows = ev.labour?.rows || [], r = rowId ? rows.find(x => x.id === rowId && isJob(x)) : null; if (rowId && !r) return;
  const meals = labMeals();
  ckDraft = { evId: ev.id, id: r?.id || '', main: r ? r.role === MAIN_COOK : !rows.some(x => isJob(x) && x.role === MAIN_COOK), role: r && r.role !== MAIN_COOK ? r.role : ckSpecial().find(h => h.startsWith('Specialist Cook')) || ckSpecial()[0] || '',
    venId: r?.venId || '', meal: r ? (r.svc ? `${r.meal}|${r.svc}` : r.meal || '') : meals.length === 1 ? meals[0].v : '', people: '', date: '', time: '', dishes: [...(r?.dishes || [])], items: r?.items || '', rate: '' };
  ckDraft.date = ckDay(ev, ckDraft);
  renderAddCook();
  const entered = () => JSON.stringify(ckDraft), start = entered();
  openSheet('ck-modal', () => { ckDraft = null; }, () => !!ckDraft && entered() !== start);
}
function renderAddCook() {
  const d = ckDraft, ev = D.events.find(e => e.id === d?.evId); if (!d || !ev) return;
  const opt = (v, l, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`;
  const row = ckRow(d), rows = ev.labour?.rows || [], meals = labMeals(), guests = Number(ckService(ev, d)?.guests) || 0;
  const [mine, inCat, others] = labContractors(row.role, d.venId), last = awLastTime(row.role, ev.id, true);
  const chips = d.main ? '' : dishChips(row, rows, 'data-ck-dish');
  const opts = [...meals.map(m => opt(m.v, m.l, d.meal)), ...(d.meal && !meals.some(m => m.v === d.meal) ? [opt(d.meal, MEALS[row.meal] || row.meal, d.meal)] : [])].join('');
  const mealBox = `<div class="field"><label for="ck-meal">${tr('Meal', 'जेवण')}</label><select id="ck-meal" data-ck-f="meal"><option value="">Whole event – पूर्ण कार्यक्रम</option>${opts}</select>${guests ? `<div class="meta">${tr(`${guests} guests`, `${guests} पाहुणे`)}</div>` : ''}</div>`;
  q('ck-mtitle').innerHTML = d.id ? tr(`Dishes: ${esc(short(d.role))}`, `पदार्थ: ${esc(short(d.role))}`) : tr('Add cook', 'आचारी जोडा');
  q('ck-body').innerHTML = `
    ${d.id ? mealBox : `<div class="seg" role="group" aria-label="Which cook" style="margin-bottom:var(--s4)">${[[true, 'Main cook', 'मुख्य आचारी'], [false, 'Specialist cook', 'स्पेशल आचारी']]
      .map(([v, en, mr]) => `<button type="button" data-ck-act="kind" data-v="${v}" aria-pressed="${d.main === v}">${tr(en, mr)}</button>`).join('')}</div>
    ${d.main ? '' : `<div class="field"><label for="ck-role">${tr('Cook type', 'आचारी प्रकार')}</label><select id="ck-role" data-ck-f="role">${ckSpecial().map(h => opt(h, h, d.role)).join('')}</select></div>`}
    <div class="field"><label for="ck-ven">${tr('Cook or contractor', 'आचारी किंवा ठेकेदार')} <span class="meta">${tr('optional', 'ऐच्छिक')}</span></label><select id="ck-ven" data-ck-f="venId">
      <option value="">Choose later – नंतर निवडा</option><option value="__new">+ New cook – नवीन आचारी</option>${workerOpts(mine, inCat, others, d.venId)}</select></div>
    ${last && last.venId !== d.venId ? `<div class="row-btns aw-sug"><button type="button" class="btn-sm" data-ck-act="use-ven" data-v="${esc(last.venId)}">${tr(`${esc(venName(last.venId))} cooked last time · Use`, `मागच्या वेळी ${esc(venName(last.venId))} · वापरा`)}</button></div>` : ''}
    <div class="pair">${mealBox}
      <div class="field"><label for="ck-people">${tr('Team', 'किती जण')} <span class="meta">${tr('optional', 'ऐच्छिक')}</span></label><input type="number" id="ck-people" data-ck-f="people" min="1" max="1000" step="1" inputmode="numeric" placeholder="e.g. 3" value="${esc(d.people)}"></div></div>
    <div class="pair"><div class="field"><label for="ck-date">${tr('Day', 'दिवस')}</label><input type="date" id="ck-date" data-ck-f="date" value="${esc(d.date)}"></div>
      <div class="field${d.time ? '' : ' t-empty'}"><label for="ck-time">${tr('Report at', 'हजर वेळ')}</label><input type="time" id="ck-time" data-ck-f="time" value="${esc(d.time)}">${timeHint()}</div></div>`}
    ${d.main ? `<div class="meta ck-note">${tr('The main cook gets the whole menu. Dishes given to another cook are marked.', 'मुख्य आचाऱ्याला पूर्ण मेनू जातो. इतर आचाऱ्यांचे पदार्थ त्यात दाखवले जातात.')}</div>`
      : `<div id="ck-dishes" class="ck-dishes">${chips}</div>
    <div class="field"><label for="ck-items">${chips ? tr('Other dishes or work', 'इतर पदार्थ किंवा काम') : tr('Dishes or work', 'पदार्थ किंवा काम')} <span class="meta">${tr('optional', 'ऐच्छिक')}</span></label><input type="text" id="ck-items" data-ck-f="items" maxlength="200" placeholder="e.g. Hakka Noodles, Manchurian" value="${esc(d.items)}"></div>`}
    ${d.id ? '' : `<div class="field"><label for="ck-rate">${tr('Agreed charge ₹', 'ठरलेली मजुरी ₹')} <span class="meta">${tr('optional', 'ऐच्छिक')}</span></label><input type="number" id="ck-rate" data-ck-f="rate" min="0" step="1" inputmode="decimal" placeholder="for the whole job" value="${esc(d.rate)}"></div>
    ${last?.rate && String(last.rate) !== String(d.rate) ? `<div class="row-btns aw-sug"><button type="button" class="btn-sm" data-ck-act="use-rate" data-v="${last.rate}">${tr(`Last time ${fmtCurrency(last.rate)} · Use`, `मागच्या वेळी ${fmtCurrency(last.rate)} · वापरा`)}</button></div>` : ''}
    <div class="meta">${tr('Left blank: no cost yet. Filled in: added to this event’s costs, to pay to the cook.', 'रिकामे: अजून खर्च नाही. भरल्यास: या कार्यक्रमाच्या खर्चात, आचाऱ्याला देणे.')}</div>`}
    <div class="meta" id="ck-err" role="alert" style="color:var(--neg)"></div>`;
  requestAnimationFrame(() => fitSelects(q('ck-modal')));
}
function ckInput(el) {
  const d = ckDraft, f = el.dataset.ckF, ev = labEvent(); if (!d || !f || !ev) return;
  if (f === 'venId' && el.value === '__new') { newWorker('ck', ckRow(d).role); el.value = d.venId; return; }
  if (f === 'meal') {
    const was = ckDay(ev, d); d.meal = el.value;
    if (!d.date || d.date === was) d.date = ckDay(ev, d);   // follows the meal until you set another day
    const { meal, svc } = ckRow(d), k = n => n.toLowerCase().replace(/\s+/g, ' ').trim(), on = new Set(kitchenDishes(ev, meal, svc).map(k));
    d.dishes = d.dishes.filter(n => on.has(k(n)));   // only dishes of the meal shown
  } else d[f] = el.value;
  if (el.tagName === 'SELECT') renderAddCook();
}
// "+ New cook / contractor" from Add cook or Add workers: the vendor form, then back here with them chosen (6.8.5)
function newWorker(where, role) {
  pickVendorForOrder = where; openVenModal(null, 'vendor', { cat: 'Labour' });
  q('ven-cat').value = 'Labour'; loadVenSpecialty(role || '');
}
function ckAct(b) {
  const d = ckDraft; if (!d) return;
  if (b.hasAttribute('data-ck-dish')) { const n = b.dataset.name, k = x => x.toLowerCase().replace(/\s+/g, ' ').trim(), on = d.dishes.some(x => k(x) === k(n)); d.dishes = on ? d.dishes.filter(x => k(x) !== k(n)) : [...d.dishes, n]; b.setAttribute('aria-pressed', String(!on)); return; }
  const act = b.dataset.ckAct;
  if (act === 'kind') d.main = b.dataset.v === 'true';
  else if (act === 'use-ven') d.venId = b.dataset.v;
  else if (act === 'use-rate') d.rate = b.dataset.v;
  renderAddCook();
}
// What is wrong with the form, or ''
function ckProblem(d, send) {
  if (d.people !== '' && !(Number.isInteger(Number(d.people)) && Number(d.people) >= 1 && Number(d.people) <= 1000)) return 'Team must be a whole number from 1 to 1,000 – संख्या तपासा';
  if (d.rate !== '' && !(Number.isFinite(Number(d.rate)) && Number(d.rate) >= 0 && Number(d.rate) <= 10000000)) return 'The charge is not a valid amount – मजुरी तपासा';
  if (Number(d.rate) > 0 && !d.venId) return 'Choose the cook, so the charge can be kept as money to pay them – आचारी निवडा';
  if (send && !d.main && !d.dishes.length && !d.items.trim()) return 'Choose their dishes first, then send the menu – आधी पदार्थ निवडा';
  return '';
}
async function ckSave(send) {
  const d = ckDraft, ev = labEvent(); if (!d || !ev || d.evId !== ev.id) return;
  const fail = m => { const el = q('ck-err'); if (el) { el.textContent = m; el.scrollIntoView({ block: 'center' }); } };
  const bad = ckProblem(d, send); if (bad) { fail(bad); return; }
  const { meal, svc, dishes } = ckRow(d), rate = money(Number(d.rate) || 0), items = d.main ? '' : d.items.trim().slice(0, 200);
  const work = { ...(meal ? { meal } : {}), ...(svc ? { svc } : {}), ...(dishes.length ? { dishes: [...dishes] } : {}), ...(items ? { items } : {}) };
  const id = d.id || uid('LB'), old = ev.labour?.rows || [];
  const row = { id, role: d.main ? MAIN_COOK : d.role, job: true, people: Number(d.people) || 0, rate, fare: 0, ...work,
    ...(d.date ? { date: d.date } : {}), ...(d.time ? { time: d.time } : {}), ...(d.venId ? { venId: d.venId } : {}) };
  await runSave('labour', async () => {
    if (!d.id && rate > 0) {
      labRows = old.map(labRow).map(r => r.venId || !ev.labour?.venId ? r : { ...r, venId: ev.labour.venId });   // as the sheet opens (before 5.1.0: one contractor)
      populateSelect('lab-mode', PAY_MODES, ev.labour?.mode || ''); q('lab-bill').value = ev.labour?.billTotal || '';
      clearFieldErrors(); labErr(''); labRows.push(row);
      await saveLabour({ keepOpen: true });
      if (!(labEvent()?.labour?.rows || []).some(r => r.id === id)) { fail(q('lab-err').textContent || (Number(qv('lab-bill')) ? 'This event has one bill total for its labour. Save without the charge, then set it under Edit.' : 'Nothing was saved. – जतन झाले नाही')); return; }
    } else {
      const rows = d.id ? old.map(r => { if (r.id !== id) return r; const { meal: m0, svc: s0, dishes: d0, items: i0, ...rest } = r; return { ...rest, ...work }; }) : [...old, row];
      try { await patchEvent(ev.id, { labour: { ...(ev.labour || { mode: '', expIds: {} }), rows } }); }
      catch (e) { fail('Nothing was saved: ' + (e.message || 'try again') + ' – जतन झाले नाही'); return; }
    }
    await closeOverlay();
    showToast(d.id ? 'Dishes saved – पदार्थ जतन' : 'Cook added – आचारी जोडला', 'success');
    refreshCurrent();
    if (send) { const now = labEvent(); openCookMenu(now, (now?.labour?.rows || []).find(r => r.id === id)); }
  });
}
async function labGo(spec) {
  const [evId, view, need, venId] = String(spec).split('|');
  if (!D.events.some(e => e.id === evId)) return;
  if (curRef !== evId) await showEvDetail(evId);
  openLabModal(); setLabView(view || 'costs');
  const box = q('lab-v-' + (view || 'costs'));
  const el = (need && box.querySelector(`[data-need="${CSS.escape(need)}"]`)) || (venId && box.querySelector(`[data-lab-ven="${CSS.escape(venId)}"]`)) || (view === 'costs' && q('lab-check-card'));
  if (el) { el.classList.add('lab-focus'); el.scrollIntoView({ block: 'center' }); }
}

/* Orders view: each contractor on the sheet or with an order, its order's state; the 6.4.0 order sheet opens on top */
function renderLabOrders(ev) {
  const vens = loVens(ev);
  q('lab-v-orders').innerHTML = vens.length ? `<div class="card lab-card">${vens.map(id => {
    const o = LO.openOrderFor(ev, id) || LO.ordersOf(ev).filter(x => x.venId === id).at(-1), st = o ? LO.orderState(ev, o, D.vendors).state : '';
    return `<div class="lab-need" data-lab-ven="${esc(id)}"><div class="lab-need-h"><strong>${esc(venName(id))}</strong></div>
      <div class="meta">${o ? tr(...LO_STATE[st === 'prepared' ? 'draft' : st] || LO_STATE.draft) : tr('No order yet', 'अजून ऑर्डर नाही')}</div>
      <button type="button" class="btn-sm" data-action="lab-send" data-id="${esc(id)}" style="margin-top:var(--s2)">${o ? tr('Open order', 'ऑर्डर उघडा') : tr('Make order', 'ऑर्डर करा')}</button></div>`; }).join('')}</div>`
    : `<div class="meta guide">${tr('Choose a contractor on a worker line (Costs) to make their order.', 'ऑर्डरसाठी खर्च मध्ये ओळीवर ठेकेदार निवडा.')}</div>`;
}

/* Attendance view: for each day and shift, the lines of that worker type with how many came. Blank = not recorded;
   0 = nobody came (kept). A line with shift totals typed on the sheet is placed by day only through Split by day. */
function renderLabAtt(ev) {
  const plan = LO.planOf(ev), days = needsByDay(plan), drift = LO.unverifiedRows(ev);
  const stored = new Set((ev.labour?.rows || []).map(r => r.id));
  const val = (n, r) => { const k = n.id + '|' + r.id; if (k in labAtt) return labAtt[k]; const a = (plan?.att || []).find(x => x.need === n.id && x.row === r.id); return a ? String(a.n) : ''; };
  const dated = r => LO.isDated(ev, r.id);
  const typed = r => !dated(r) && heads(r) > 0 && stored.has(r.id);
  const lineBox = (n, r) => { const k = n.id + '|' + r.id, locked = (typed(r) || drift.has(r.id)) && labSplit !== r.id;
    const sugg = labSuggest(ev, n, r), cf = LO.confirmedFor(labLiveEv(ev), n.id, r.id, D.vendors);
    return `<div class="lab-att" data-att="${esc(k)}">
      <div class="lab-att-who">${r.venId ? esc(venName(r.venId)) : tr('No contractor', 'ठेकेदार नाही')}${Number(r.rate) > 0 ? ` · ${fmtCurrency(Number(r.rate))}` : ''}${cf.own ? ` · ${tr('confirmed for this line', 'या ओळीसाठी पक्के')} ${cf.own}` : ''}</div>
      ${!stored.has(r.id) ? labAttVen(r) : ''}
      <div class="lab-att-row"><div class="field" style="margin:0"><label for="att-${esc(k)}">${tr('Came', 'आले')}</label>
        <input type="number" id="att-${esc(k)}" data-att-k="${esc(k)}" min="0" step="0.5" inputmode="decimal" placeholder="not recorded" value="${esc(val(n, r))}"${locked ? ' disabled' : ''}></div>
        ${locked ? '' : `${cf.own || cf.loose ? `<button type="button" class="btn-sm" data-att-fill="${esc(k)}" data-att-same="1" data-v="${sugg}"${sugg ? '' : ' hidden'}>${tr(`Same as confirmed (${sugg})`, `पक्क्याइतके (${sugg})`)}</button>` : ''}<button type="button" class="btn-sm" data-att-fill="${esc(k)}" data-v="0">${tr('Nobody came', 'कोणी आले नाही')}</button>`}</div>
      ${typed(r) && labSplit !== r.id ? `<div class="meta">${tr(`On the sheet: ${shiftList(r)}. Split it by day to record each day.`, `यादीत: ${shiftList(r)}. दिवसवार नोंदीसाठी विभागा.`)} <button type="button" class="btn-sm" data-att-split="${esc(r.id)}">${tr('Split by day', 'दिवसवार विभागा')}</button></div>` : ''}
      ${drift.has(r.id) && labSplit !== r.id ? `<div class="meta">${tr('Changed in an older version of the app: not counted as attendance by day until placed again.', 'जुन्या आवृत्तीत बदलले: पुन्हा दिवसवार नोंदवेपर्यंत मोजले जात नाही.')} <button type="button" class="btn-sm" data-att-split="${esc(r.id)}">${tr('Place by day again', 'पुन्हा दिवसवार')}</button></div>` : ''}
      ${labSplit === r.id ? `<div class="meta">${tr(`The days must add up to ${shiftList(r)}.`, `दिवसांची बेरीज ${shiftList(r)} हवी.`)}</div>` : ''}
    </div>`; };
  const shiftRows = role => labRows.filter(r => !isExtra(r) && !isJob(r) && r.role === role);
  // 6.7.1: a contractor booked for the shift who has no line on the sheet yet (given the rest of a booking)
  const bookedOnly = n => { const by = new Map();
    for (const o of LO.ordersOf(ev)) { if (o.cancel || shiftRows(n.role).some(r => r.venId === o.venId)) continue;
      for (const l of o.draft?.lines || []) if (l.kind === 'shift' && l.need === n.id && !l.gone && LO.orderState(ev, o, D.vendors).state !== 'declined') by.set(o.venId, (by.get(o.venId) || 0) + l.qty); }
    return [...by]; };
  q('lab-v-att').innerHTML = days.size ? [...days].map(([d, ns]) => `<div class="lab-grp"><span>${dayHead(ev, d)}</span><span></span></div>
    <div class="card lab-card">${ns.map(n => `<div class="lab-need${n.cancel ? ' off' : ''}" data-need="${esc(n.id)}"><div class="lab-need-h"><strong>${esc(short(n.role))}</strong> · ${tr(...SHIFTS[n.shift].split(' – '))}${n.req ? ` · ${tr('need', 'हवे')} ${n.req}` : ''}${n.cancel ? ` <span class="chip neg">${tr('called off', 'रद्द')}</span>` : ''}</div>
      ${shiftRows(n.role).map(r => lineBox(n, r)).join('')}
      ${bookedOnly(n).map(([id, qty]) => `<div class="lab-att"><div class="lab-att-who">${esc(venName(id))} · ${tr(`${qty} booked`, `${qty} बुक`)}</div><button type="button" class="btn-sm" data-att-line="${esc(n.role)}" data-att-for="${esc(id)}" style="margin-top:var(--s2)">${tr('Record who came', 'कोण आले नोंदवा')}</button></div>`).join('')}
      <div class="meta due" data-att-over="${esc(n.id)}">${labOverText(ev, n)}</div>
      <button type="button" class="btn-sm" data-att-line="${esc(n.role)}" style="margin-top:var(--s2)">${tr('+ Another contractor or rate', '+ दुसरा ठेकेदार / दर')}</button></div>`).join('')}</div>`).join('')
    + `<button type="button" class="btn btn-ghost" data-action="lab-view" data-id="plan" style="width:100%;margin-top:var(--s2)">${tr('+ Add a shift on another day', '+ दुसऱ्या दिवशी शिफ्ट')}</button>`
    : `<div class="meta guide">${tr('Attendance by day needs the days and shifts first: add them in Plan. For a small event, type how many came in Costs.', 'दिवसवार हजेरीसाठी आधी नियोजनात दिवस व शिफ्ट जोडा. लहान कार्यक्रमासाठी खर्च मध्ये लिहा.')}</div>`;
  fitSelects(q('lab-v-att'));
}
/* CD-653-03 (CTO Stage 3 review): "Same as confirmed" for one line on one need. Confirmed on order lines made from this
   very line: that number. Otherwise the contractor's confirmed people not tied to a line of theirs, less what is already
   entered on their other lines without their own confirmation: never the same people offered on two rate lines. */
const labAttVal = (ev, needId, rowId) => { const k = needId + '|' + rowId; if (k in labAtt) return Number(labAtt[k]) || 0;
  return Number((LO.planOf(ev)?.att || []).find(a => a.need === needId && a.row === rowId)?.n) || 0; };
function labSuggest(ev, n, r) {
  const live = labLiveEv(ev), cf = LO.confirmedFor(live, n.id, r.id, D.vendors);
  if (cf.own) return cf.own;
  if (!cf.loose) return 0;
  const sibs = labRows.filter(x => x.id !== r.id && !isExtra(x) && !isJob(x) && x.role === r.role && (x.venId || '') === (r.venId || '') && !LO.confirmedFor(live, n.id, x.id, D.vendors).own);
  return Math.max(0, cf.loose - sibs.reduce((s, x) => s + labAttVal(ev, n.id, x.id), 0));
}
// More people entered for a contractor on a need than they confirmed: shown as extra workers, never hidden
function labOverText(ev, n) {
  const live = labLiveEv(ev), out = [];
  for (const venId of new Set(labRows.filter(x => !isExtra(x) && !isJob(x) && x.role === n.role && x.venId).map(x => x.venId))) {
    const rows = labRows.filter(x => !isExtra(x) && !isJob(x) && x.role === n.role && x.venId === venId);
    const conf = rows.reduce((s, x) => s + LO.confirmedFor(live, n.id, x.id, D.vendors).own, 0) + (rows.length ? LO.confirmedFor(live, n.id, rows[0].id, D.vendors).loose : 0);
    const came = rows.reduce((s, x) => s + labAttVal(ev, n.id, x.id), 0);
    if (conf > 0 && came > conf) out.push(`${venName(venId)}: ${came - conf} more than they confirmed (${conf}) – extra workers`);
  }
  return esc(out.join(' · '));
}
// A new line added from Attendance chooses its contractor here (and its rate later, in Costs)
function labAttVen(r) {
  const i = labRows.indexOf(r), [mine, inCat, others] = labContractors(r.role, r.venId || '');
  return `<div class="field" style="margin:var(--s1) 0"><label for="att-ven-${i}">${tr('Contractor', 'ठेकेदार')}</label><select id="att-ven-${i}" data-att-ven="${i}">
    <option value="">No contractor – ठेकेदार नाही</option>${[...mine, ...inCat, ...others].map(v => `<option value="${esc(v.id)}"${v.id === r.venId ? ' selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>`;
}
// After a Came box changes: the extra-workers note and the other lines' suggestions for that need follow, in place
function labAttRefresh(k) {
  const ev = labEvent(), n = (LO.planOf(ev)?.needs || []).find(x => x.id === k.split('|')[0]); if (!n) return;
  const over = q('lab-v-att').querySelector(`[data-att-over="${CSS.escape(n.id)}"]`); if (over) over.innerHTML = labOverText(ev, n);
  for (const b of q('lab-v-att').querySelectorAll('[data-att-same]')) { const [nid, rid] = b.dataset.attFill.split('|'); if (nid !== n.id) continue;
    const r = labRows.find(x => x.id === rid), v = r ? labSuggest(ev, n, r) : 0; b.dataset.v = String(v); b.hidden = !v;
    b.innerHTML = tr(`Same as confirmed (${v})`, `पक्क्याइतके (${v})`); }
}
// Save attendance: the module places every entry and the existing sheet save makes the money, in one transaction
async function saveLabAttendance() {
  const ev = labEvent(); if (!ev) return;
  const live = labLiveEv(ev), entries = Object.entries(labAtt).map(([k, v]) => { const [need, row] = k.split('|'); return { need, row, n: String(v).trim() }; });
  if (!entries.length && !labSplit) return saveLabour();   // nothing typed here: the sheet is saved as it stands and closes
  let out;
  try { out = LO.setAttendance(live, entries, uid, labNow(), { split: labSplit, driftFrom: ev }); }
  catch (e) { labErr(e.message); return; }
  labErr('');
  await saveLabour({ labourPlan: out.labourPlan, touched: out.touched, keepOpen: true });
}

/* Packages (§3.4, register B and C): a by-order line with its contractor and agreed price is the package's price; it
   covers chosen shifts of that contractor's own shift lines, whose workers then need no rate. One shift on one line is
   never in two packages. Saved with the sheet in one transaction. */
function labPkgLine(r, i) {
  const ev = labEvent(), plan = ev && LO.planOf(ev); if (!plan?.needs?.length || !r.venId) return '';
  const p = (plan.pkgs || []).find(x => x.row === r.id);
  return `<div class="lab-locked" style="margin-top:var(--s2)"><span class="meta">${p ? tr(`Package: covers ${p.covers.length} shift${p.covers.length > 1 ? 's' : ''}`, `पॅकेज: ${p.covers.length} शिफ्ट`) : tr('Is this a package price?', 'हे पॅकेज आहे का?')}</span>
    <button type="button" class="btn-sm" data-lab-pkg="${i}">${p ? tr('Change package', 'पॅकेज बदला') : tr('Make it a package', 'पॅकेज करा')}</button></div>`;
}
async function labPackage(i) {
  const ev = labEvent(), r = labRows[i]; if (!ev || !r) return;
  const plan = LO.planOf(ev) || {}, cur = (plan.pkgs || []).find(x => x.row === r.id);
  const opts = labRows.filter(x => !isExtra(x) && !isJob(x) && x.venId === r.venId).flatMap(x => (plan.needs || []).filter(n => n.role === x.role && !n.cancel)
    .map(n => ({ need: n.id, row: x.id, l: `${fmtDate(n.date)} ${shiftName(n.shift)} · ${short(x.role)}${Number(x.rate) > 0 ? ` @ ${fmtCurrency(Number(x.rate))}` : ''}` })));
  if (!opts.length) { labErr('A package covers this contractor’s shift workers: add their worker line (no rate) and its shifts first'); return; }
  const on = o => cur?.covers.some(c => c.need === o.need && c.row === o.row);
  const v = await askSheet({ title: 'Package – पॅकेज', message: `${venName(r.venId)}: the agreed price on this line covers the shifts you tick. Their workers then need no rate.`,
    html: `<div id="lab-pkg-list" style="margin-top:var(--s3)">${opts.map((o, k) => `<label class="check-row"><input type="checkbox" data-pk="${k}"${on(o) ? ' checked' : ''}><span>${esc(o.l)}</span></label>`).join('')}
      <label class="check-row"><input type="checkbox" id="lab-pkg-travel"${cur?.incl?.includes('travel') ? ' checked' : ''}><span>Transport included – भाडे धरून</span></label></div>`,
    actions: [{ label: 'Save package – जतन', value: 'save' }, ...(cur ? [{ label: 'Not a package – पॅकेज नाही', value: 'remove', style: 'btn-secondary' }] : [])] });
  if (!v) return;
  const covers = v === 'save' ? opts.filter((o, k) => document.querySelector(`#lab-pkg-list [data-pk="${k}"]`)?.checked).map(({ need, row }) => ({ need, row })) : [];
  const travel = !!q('lab-pkg-travel')?.checked;
  let out;
  try { out = v === 'remove' ? LO.removePackage(ev, cur.id) : LO.setPackage(labLiveEv(ev), { id: cur?.id, row: r.id, covers, incl: travel ? ['travel'] : [] }, uid, labNow()); }
  catch (e) { labErr(e.message); return; }
  labErr('');
  await runSave('labour', () => saveLabour({ labourPlan: out.labourPlan, keepOpen: true }));
}
/* Correct contractor (S-B, register E): a genuine mistake on a line whose work is already recorded. Allowed only when
   every expense it touches is unpaid and unshared; the existing sheet save recomputes every affected expense. */
async function labCorrectContractor(i) {
  const ev = labEvent(), r = labRows[i]; if (!ev || !r) return;
  // CD-653-04: a targeted correction never saves other, unsaved edits on the sheet
  if (labSnapOf() !== labSnap) { labErr('Save the sheet first, or close it without saving: Correct contractor changes only this one line. – आधी यादी जतन करा'); return; }
  const [mine, inCat, others] = labContractors(isExtra(r) ? '' : r.role, '');
  const choices = [...mine, ...inCat, ...others].filter(v => v.id !== r.venId);
  const to = await askSheet({ title: 'Correct contractor – ठेकेदार दुरुस्त करा',
    message: `Only if ${r.venId ? venName(r.venId) : 'no contractor'} was chosen by mistake. This line's work moves to the right contractor, with its unpaid cost. Nothing else on the sheet changes.`,
    html: `<div class="field" style="margin-top:var(--s3)"><label for="lab-cc-ven">Right contractor – योग्य ठेकेदार</label><select id="lab-cc-ven">${choices.map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}</select></div>`,
    actions: [{ label: 'Correct – दुरुस्त करा', value: 'ok' }] }) && qv('lab-cc-ven');
  if (!to) return;
  const chk = LO.correctContractorCheck(ev, D.expenses, unpaidCredit(D.expenses, D.vPays), r.id, to);
  if (!chk.ok) { labErr(chk.reason); return; }
  let out;
  try { out = LO.correctContractor(ev, r.id, to, uid, labNow(), chk.touched.map(t => t.id)); } catch (e) { labErr(e.message); return; }
  // The expense this line alone fed keeps its id (and its history) under the right contractor's key
  const remap = {}, newKey = labExpKey({ ...r, venId: to });
  for (const t of chk.touched) if (t.mode === 'move' && !ev.labour?.expIds?.[newKey]) remap[newKey] = t.id;
  // The stored sheet with this one line corrected (the sheet on screen equals it: checked above)
  const before = labRows;
  const sv = ev.labour?.venId || '';   // before 5.1.0: the sheet's one contractor, as the sheet shows it
  labRows = (ev.labour?.rows || []).map(labRow).map(x => x.id === r.id ? { ...x, venId: to } : x.venId || !sv ? x : { ...x, venId: sv });
  await runSave('labour', async () => { try { await saveLabour({ labourPlan: out.labourPlan, remap, correct: r.id, keepOpen: true }); }
    finally { if (labEvent()?.labour?.rows?.find(x => x.id === r.id)?.venId !== to) { labRows = before; renderLabView(); } } });
}

/* Save the sheet, and keep one expense per worker type (and per extra) in step with it:
   changed ones are updated, new ones added, removed ones deleted — all in one save.
   With a bill total, the difference goes on the biggest line so the total matches the bill. */
/* v6.5.0 Stage 3: `opts.labourPlan` (attendance by day, a split, a contractor correction) is saved with the sheet in the
   SAME checked transaction as every expense change (design §17 atomicity). Dated lines' shift totals are written from
   their entries here, so this one calculation stays the only place money is made. `opts.remap`: an expense id that
   keeps its id under a corrected contractor's key. `opts.keepOpen`: the workspace stays open on its view. */
async function saveLabour(opts = {}) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  let plan = opts.labourPlan || ev.labourPlan || null;
  const attRows = new Set((plan?.att || []).map(a => a.row));   // register A: a line with an explicit 0 by day is kept
  const clean = c => Object.fromEntries(Object.entries(c || {}).map(([k, n]) => [k, money(Number(n) || 0)]).filter(([, n]) => n > 0));
  const withVen = r => r.venId ? { venId: r.venId } : {};
  const stored = new Set((ev.labour?.rows || []).map(r => r.id));   // a cook added with only a name or a time is kept until removed
  const rows0 = labRows.map(r => isExtra(r)
      ? { id: r.id, kind: 'x', extra: r.extra, label: String(r.label || '').trim(), count: Math.round(Number(r.count) || 0), rate: Number(r.rate) || 0, ...withVen(r) }
      : isJob(r) ? { id: r.id, role: r.role, job: true, people: Math.round(Number(r.people) || 0), rate: money(Number(r.rate) || 0), fare: money(Number(r.fare) || 0),
          ...(Number(r.final) > 0 ? { final: money(Number(r.final)) } : {}), ...(r.fareIn ? { fareIn: true } : {}), ...(r.confirmed ? { confirmed: true } : {}),
          ...((r.dishes || []).length ? { dishes: [...new Set(r.dishes.map(n => String(n).trim().slice(0, 80)).filter(Boolean))].slice(0, 40) } : {}),
          ...Object.fromEntries(['meal', 'svc', 'items', 'date', 'time', 'note'].map(k => [k, String(r[k] || '').trim().slice(0, 200)]).filter(([, v]) => v)), ...withVen(r) }
      : { id: r.id, role: r.role, rate: Number(r.rate) || 0, counts: clean(r.counts), ...(Number(r.asked) > 0 ? { asked: Math.min(10000, Math.round(Number(r.asked))) } : {}), ...withVen(r) })
    .filter(r => isExtra(r) ? r.count > 0 : isJob(r) ? r.people > 0 || r.rate > 0 || r.final > 0 || r.fare > 0 || !!(r.items || r.note || r.meal || r.dishes || r.confirmed) || LO.pkgPriceRow(plan, r.id) || stored.has(r.id) : heads(r) > 0 || r.asked > 0 || attRows.has(r.id) || !!((r.venId || (r.rate > 0 && stored.has(r.id))) && (plan?.needs || []).some(x => x.role === r.role && !x.cancel)));   // 6.6.3: a contractor chosen for a planned shift is kept before anyone has come   // a line with people but no rate yet is kept (owner, 4.31.24)
  // Dated lines: their shift totals are the sum of their entries by day, written in this same save (§3.3)
  let rows = rows0;
  if (plan && (opts.touched?.length || Object.keys(plan.dated || {}).length)) {
    try { const out = LO.applyDatedAttendance({ ...ev, labour: { ...ev.labour, rows }, labourPlan: plan }, opts.touched || [], ev); rows = out.rows; plan = out.labourPlan; }
    catch (e) { labErr(e.message); return; }
  }
  const unpriced = rows.filter(r => !(r.rate > 0));   // with no rate yet; a cleared rate keeps its earlier expense (shown on the card)
  const billTotal = money(Number(qv('lab-bill')) || 0);
  /* 5.1.3 (owner): how each line is paid follows its contractor, not one switch for the sheet. A line with a contractor
     is owed to that contractor (credit), and each contractor is paid on their own from the labour card. A line with no
     contractor was paid to the workers directly ("Paid directly by"). An expense already saved as paid stays paid with
     its method: nothing saved before is re-labelled. One bill total only when one contractor (5.1.0). */
  const payOf = (venId, old) => old?.pay === 'paid' && (old.venId || '') === venId ? { pay: 'paid', mode: old.mode || '' }
    : venId ? { pay: 'credit', mode: '' } : { pay: 'paid', mode: qv('lab-mode') };
  if (billTotal && new Set(rows.map(r => r.venId || '')).size > 1) { const m = 'Several contractors: put each line\'s rate instead of one bill total – प्रत्येक ओळीचा दर लिहा';
    showFieldErrors({ 'lab-bill': m }); if (opts.correct) labErr(m); return; }
  const oldIds = { ...(ev.labour?.expIds || {}), ...(opts.remap || {}) };
  const byKey = new Map();   // "cat|head" → lines saved as that expense
  // A by-order line is saved as its labour (under the worker type) and its transport (Transport), both owed to its contractor
  const parts = rows.flatMap(r => !isJob(r) ? [r] : [
    ...(jobCharge(r) > 0 ? [{ ...r, rate: jobCharge(r), part: jobCharge(r) }] : []),
    ...(jobFare(r) > 0 ? [{ id: r.id + '~fare', kind: 'x', extra: 'travel', label: `${short(r.role)} transport`, count: 1, rate: jobFare(r), ...withVen(r) }] : [])]);
  for (const r of parts.filter(r => r.rate > 0 && (isExtra(r) || isJob(r) || heads(r) > 0))) {   // asked for, nobody counted yet: no cost
    const key = labExpKey(r);
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(r);
  }
  const labKey = labExpKey;
  // No rate anywhere but a contractor's bill: the bill is the expense (on a line that already had one, else the first)
  if (!byKey.size && billTotal && rows.length) { const r = rows.find(r => labExpId(oldIds, r)) || rows[0]; byKey.set(labKey(r), [r]); }
  // Without a bill, a line whose rate was there before and is now blank keeps its earlier expense (a blank rate deletes nothing)
  const hadRate = new Set((ev.labour?.rows || []).filter(r => Number(r.rate) > 0).map(r => r.id));
  const keptOld = billTotal ? [] : Object.entries(oldIds).filter(([key, id]) => !byKey.has(key) && D.expenses.some(x => x.id === id)
    && unpriced.some(r => hadRate.has(r.id) && labExpId(oldIds, r) === id)).map(([, id]) => [labExpKey(unpriced.find(r => labExpId(oldIds, r) === id)), id]);
  // Items already typed in by hand for this event (G-14): the sheet would count them twice. Never deleted here.
  const dupes = labourDuplicates(ev, D.expenses, [...byKey.keys()].map(k => k.split('|').slice(0, 2).join('|')));
  if (dupes.length) {
    const keep = await askSheet({ title: 'Already entered by hand – आधी नोंदवले',
      message: `${dupes.map(x => `${short(x.head)} ${fmtCurrency(x.amt)}`).join(', ')} ${dupes.length > 1 ? 'were' : 'was'} entered separately for this event, and this sheet includes the same item${dupes.length > 1 ? 's' : ''}. Keep both only if ${dupes.length > 1 ? 'they are' : 'it is'} extra, on top of the contractor's bill; otherwise delete the separate entry first.`,
      actions: [{ label: 'Keep both: it is extra – दोन्ही ठेवा', value: true, style: 'btn-secondary' }] });
    if (!keep) return;
  }
  const changes = [], expIds = {}, saved = [];
  for (const d of dupes) { const { _rev, ...r } = d; changes.push({ store: 'expenses', record: { ...r, additional: true }, expected: d }); }
  const claimed = new Set();   // an older sheet's one expense for a worker type goes to one line only
  for (const [key, rs] of byKey) {
    const [cat, head] = key.split('|'), venId = rs[0].venId || '';
    const oldId = [oldIds[key], venId ? oldIds[labBaseKey(rs[0])] : ''].find(id => id && !claimed.has(id)); if (oldId) claimed.add(oldId);
    const old = D.expenses.find(x => x.id === oldId);
    const record = { ...(old || {}), id: old?.id || uid('EX'), evId: ev.id, cat, head,
      amt: money(rs.reduce((s, r) => s + (r.part ?? lineAmt(r)), 0)), date: old?.date || ev.date, ...payOf(venId, old),
      venId, dueDate: venId && old?.pay !== 'paid' ? old?.dueDate || '' : '', billIds: old?.billIds || [],
      notes: 'Labour sheet: ' + rs.map(r => isJob(r) ? `${short(r.role)} by order${jobWhat(r) ? ` (${jobWhat(r)})` : ''}${r.people ? `, ${r.people} people` : ''}: ${Number(r.final) > 0 ? 'final' : 'agreed'} ${fmtCurrency(r.part)}` : isExtra(r)
        ? `${labName(r)} ${r.count > 1 ? r.count + ' × ' : ''}${fmtCurrency(r.rate)}`
        : `${labDatedText(plan, r) || shiftList(r)}${r.rate > 0 ? ` @ ${fmtCurrency(r.rate)}` : ''}`).join(', ') + (rs.every(r => !(r.rate > 0)) ? ` · contractor's bill ${fmtCurrency(billTotal)}` : '') };
    delete record._rev;
    changes.push({ store: 'expenses', record, expected: old || null });
    expIds[key] = record.id; saved.push(record);
  }
  for (const [key, id] of keptOld) expIds[key] = id;
  const lines = money(saved.reduce((s, r) => s + r.amt, 0));
  if (billTotal && saved.length && billTotal !== lines) {
    const big = saved.reduce((a, b) => b.amt > a.amt ? b : a);
    if (big.amt + billTotal - lines <= 0) { showFieldErrors({ 'lab-bill': 'Bill total is far below the lines – check the counts' }); return; }
    big.amt = money(big.amt + billTotal - lines);
    big.notes += ` · bill adjustment ${billTotal > lines ? '+' : '−'}${fmtCurrency(Math.abs(billTotal - lines))} (bill ${fmtCurrency(billTotal)})`;
  }
  // 6.9.0: a line's bill closed with an adjustment stays closed while the bill itself is unchanged
  for (const r of saved) { const adj = Number(r.adj) || 0; if (!adj) continue; delete r.adj;
    const was = D.expenses.find(x => x.id === r.id); if (was && billOf(was) === r.amt) Object.assign(r, withAdj(r, adj)); }
  // A sheet entry that was shared with other events (Share bill): the sheet line is the whole bill. The other events
  // keep their parts and this event takes the rest, so the parts always add up to the bill and never exceed it.
  for (const r of saved.slice()) {   // the sheet's own entries only (other events' parts are added below)
    const old = D.expenses.find(x => x.id === r.id);
    if (!old?.split) continue;
    const others = splitParts(D.expenses, old.split.id).filter(x => x.id !== r.id);
    const billP = toPaise(r.amt), othersP = others.reduce((s, x) => s + toPaise(x.amt), 0);
    if (billP - othersP <= 0) {
      showToast(`${short(r.head)} is shared with other events (${fmtCurrency(othersP / 100)} on them), more than this sheet's ${fmtCurrency(r.amt)}. Change the split first (Expenses → Split bill). Nothing was saved.`, 'error');
      return;
    }
    r.split = { ...old.split, total: r.amt };
    r.amt = (billP - othersP) / 100;
    for (const o of others) { const { _rev, ...rec } = o; changes.push({ store: 'expenses', record: { ...rec, split: { ...o.split, total: r.split.total } }, expected: o }); saved.push({ ...rec, split: { ...o.split, total: r.split.total } }); }
  }
  const used = new Set(Object.values(expIds));
  const removed = [...new Set(Object.values(oldIds))].filter(id => !used.has(id) && D.expenses.some(x => x.id === id));
  for (const id of removed) changes.push({ store: 'expenses', id, expected: D.expenses.find(x => x.id === id) });
  /* 6.7.1: money already paid to a contractor or cook is never left behind silently. Removing their cost, or lowering it
     below what was paid, is asked first; the payment itself is never changed. */
  const leftOf = new Map(unpaidCredit(D.expenses, D.vPays).map(u => [u.x.id, u.left]));
  const paidOf = x => x.pay === 'credit' && x.venId ? money((Number(x.amt) || 0) - (leftOf.get(x.id) || 0)) : 0;
  const below = [...removed.map(id => [D.expenses.find(x => x.id === id), 0]), ...saved.map(r => [D.expenses.find(x => x.id === r.id), Number(r.amt) || 0])]
    .filter(([x, amt]) => x && amt < (Number(x.amt) || 0) && paidOf(x) > amt)
    // 6.8.5: only the work type changed: the same contractor's cost moves to a new line that still covers what was paid
    .filter(([x, amt]) => amt || !saved.some(r => r.venId === x.venId && !D.expenses.some(y => y.id === r.id) && Number(r.amt) >= paidOf(x)));
  if (below.length) {
    const go = await askSheet({ title: 'Already paid – आधीच पैसे दिले',
      message: below.map(([x, amt]) => `${venName(x.venId)}: ${fmtCurrency(paidOf(x))} is already paid for ${short(x.head)}. ${amt ? `The cost becomes ${fmtCurrency(amt)}` : 'The cost is removed'}; ${fmtCurrency(money(paidOf(x) - amt))} more than the cost stays with them as paid.`).join('\n'),
      actions: [{ label: 'Save anyway – तरीही जतन करा', value: true, style: 'btn-secondary' }] });
    if (!go) return;
  }
  // 5.1.3: the sheet no longer has one paid / credit setting; only how lines with no contractor were paid
  const evRecord = { ...ev, labour: { rows, mode: rows.some(r => !r.venId) ? qv('lab-mode') : '', expIds, ...(billTotal && rows.length ? { billTotal } : {}) }, ...(plan ? { labourPlan: plan } : {}) };
  /* CD-653-01/02, checked on the save itself (not only by locked boxes): a line with recorded work or an expense keeps its
     contractor unless this is Correct contractor for that line; lines holding attendance by day or a package keep what
     they are (the database repeats the second check inside the transaction). */
  for (const r0 of ev.labour?.rows || []) {
    const r1 = rows.find(x => x.id === r0.id);
    // Before 5.1.0 the contractor was the sheet's (labour.venId), shown on each line: that is not a change
    if (!r1 || (r1.venId || '') === (r0.venId || ev.labour?.venId || '') || opts.correct === r0.id) continue;
    const why = LO.contractorLocked(ev, D.expenses, r0.id);
    if (why) { labErr(`${labName(r0)}: use Correct contractor. ${why}.`); return; }
  }
  const lineProblem = LO.labourHistoryProblem(ev, evRecord);
  if (lineProblem) { labErr(lineProblem + '. Nothing was saved.'); return; }
  await commitChanges([{ store: 'events', record: evRecord, expected: ev }, ...changes], { check: true, extraStores: ['vendors'] });
  D.events = D.events.map(e => e.id === ev.id ? evRecord : e);
  D.expenses = D.expenses.filter(x => !removed.includes(x.id) && !saved.some(r => r.id === x.id)).concat(saved)
    .map(x => dupes.some(d => d.id === x.id) ? { ...x, additional: true } : x);
  if (opts.keepOpen) labReload(); else closeModals();
  // Which lines have no amount yet, and which keep an earlier amount (still counted, shown on the card) — audit F-05
  const keptKeys = new Set(keptOld.map(([key]) => key)), kept = unpriced.filter(r => !billTotal && keptKeys.has(labExpKey(r))), none = billTotal ? [] : unpriced.filter(r => !kept.includes(r));
  const keptText = kept.length ? `. ${kept.map(labName).join(', ')}: rate cleared, earlier amount still counted` : '';
  showToast(!rows.length ? 'Labour sheet cleared – मजूर यादी काढली'
    : !saved.length && !kept.length ? `Labour sheet saved. Rates to add when the bill comes: ${none.map(labName).join(', ')} – मजूर यादी जतन`
    : `Labour ${fmtCurrency(saved.reduce((s, r) => s + r.amt, 0) + [...keptKeys].reduce((s, key) => s + (Number(D.expenses.find(x => x.id === expIds[key])?.amt) || 0), 0))} saved${none.length ? `. No rate yet for ${none.map(labName).join(', ')}: not in the total` : ''}${keptText} – मजूर खर्च जतन`,
    'success');
  refreshCurrent();
}

/* ── EVENT MENU & VENDOR ORDERS ──────────────────── */
const ORDER_STATUS = {
  prepared:  { en: 'Not sent yet', mr: 'पाठवायची', tone: 'due' },
  opened:    { en: 'WhatsApp opened', mr: 'WhatsApp उघडले', tone: 'due' },
  sent:      { en: 'Sent', mr: 'पाठवले', tone: '' },
  confirmed: { en: 'Confirmed', mr: 'पक्के', tone: 'info' },
  delivered: { en: 'Delivered', mr: 'आले', tone: 'pos' },
  cancelled: { en: 'Cancelled', mr: 'रद्द', tone: 'neg' }
};
const short = head => String(head || '').split(' – ')[0];
// A delivered order says whether its bill is in yet (an outsourced event's charge was recorded at booking)
function orderStatus(o, ev) {
  const st = ORDER_STATUS[o.status] || ORDER_STATUS.sent;
  if (o.status !== 'delivered' || ev?.outsourced) return st;
  if (!orderBillOf(o) && D.expenses.some(x => x.order === o.id)) return { en: 'Delivered · bill not in (order price only)', mr: 'आले · बिल नाही', tone: 'due' };
  if (orderBillOf(o)) return { en: 'Delivered · billed', mr: 'आले · बिल', tone: 'pos' };
  // A bill from this vendor is on the event but not linked to this order: it is not taken as this order's bill (F-COM-01)
  if (ev && linkableBills(ev, o).some(x => !x.order)) return { en: 'Delivered · bill to link', mr: 'आले · बिल जोडा', tone: 'due' };
  return { en: 'Delivered · bill not in', mr: 'आले · बिल नाही', tone: 'due' };
}

// How a dish made by us is listed: the rest of a part-bought dish, and dishes cooked at the venue (owner, 4.31.24)
const kitchenName = d => d.name + (d.part ? ' (rest)' : '') + (d.at === 'venue' ? ' · at venue' : '');
// The event's dishes grouped by the counter that supplies them ('' = your own kitchen)
const OUT_HEAD = 'Outsourced Event – आउटसोर्स कार्यक्रम';
/* 6.3.1 (owner, 4 Dec 2026: an outside caterer made the main food while our own counters ran beside it): in an event of
   our own, a dish whose maker is the outside caterer is grouped under OUT_HEAD, like a counter. The caterer gets one row
   ("Outside caterer"), one order with their dishes and guests, and their bill is an ordinary cost of the event. Nothing
   new is stored. A fully outsourced event is unchanged. */
const headName = h => h === OUT_HEAD ? 'Outside caterer' : short(h);
const noPlan = (ev, head) => !!ev?.outsourced || head === OUT_HEAD;   // no take-up plan or plate minimum for a caterer
const OUT_PICK = [OUT_HEAD, 'Outside caterer (part of the event) – बाहेरचा केटरर'];
const eventOver = ev => !!ev?.date && ev.date < today();
function dishGroups(ev) {
  if (ev.outsourced) return new Map((ev.dishes || []).length ? [[OUT_HEAD, ev.dishes.map(d => d.name)]] : []);
  const groups = new Map();
  for (const d of ev.dishes || []) {
    if (isUnassigned(ev, d)) continue;   // its meal is no longer in the event: nothing is ordered for it
    // Part from a vendor or supplier, the rest made by us (owner, 4.31.24): listed under both; the vendor's plates are on its order
    if (d.part || !d.head && !d.src) { if (!groups.has('')) groups.set('', []); groups.get('').push(kitchenName(d)); }
    if (d.src || !d.head) continue;      // bought: under To buy, not a counter
    if (!groups.has(d.head)) groups.set(d.head, []);
    groups.get(d.head).push(d.name);
  }
  return groups;
}

/* Orders go to a counter for one meal: when two meals (or two dinners) use the same counter, each gets its own order,
   with that meal's dishes, date and time. An event with one meal (or none) works as before. An order saved before
   orders had a meal belongs to its counter's row when that counter serves only one meal; otherwise it is listed as an
   older order for all meals. */
function counterRows(ev) {
  if (ev.outsourced) { const g = dishGroups(ev); return g.size ? [{ key: OUT_HEAD, head: OUT_HEAD, svcId: '', label: '', names: g.get(OUT_HEAD), dishes: (ev.dishes || []).filter(d => !isUnassigned(ev, d)) }] : []; }
  const all = eventServices(ev).services, many = all.length > 1, rows = [];
  for (const s of all) {
    const g = new Map();
    for (const d of s.dishes) { if (d.preview || !d.head) continue; if (!g.has(d.head)) g.set(d.head, []); g.get(d.head).push(d); }
    for (const [head, ds] of g) rows.push({ key: many ? `${s.id}|${head}` : head, head, svcId: many ? s.id : '', svc: s, label: many ? svcLabel(ev, s, all) : '', names: ds.map(d => d.name), dishes: ds });
  }
  return rows;
}
function rowOf(ev, o, rows = counterRows(ev)) {
  if (o.svc) return rows.find(r => r.head === o.head && (r.svcId === o.svc || (!r.svcId && r.svc?.id === o.svc))) || null;
  const same = rows.filter(r => r.head === o.head);
  return same.length === 1 ? same[0] : null;
}
// The dishes an order covers: its meal's dishes for that counter (an older order: the counter's dishes at every meal)
function orderItems(ev, o) {
  const r = rowOf(ev, o); if (r) return r.names;
  return o.svc ? [] : dishGroups(ev).get(o.head) || [];
}
// The dishes an order covers, with what matters to the vendor and the client: food type and diet marks
function orderDishes(ev, o) {
  const r = rowOf(ev, o); if (r) return r.dishes;
  return o.svc ? [] : (ev.dishes || []).filter(d => (d.head || '') === o.head && !isUnassigned(ev, d));
}
/* Orders already with a vendor whose dishes changed between two versions of the event: a dish added or removed, or
   its food type (veg → non-veg) or diet marks (Jain…) changed, or it moved to another meal (an older order covers
   every meal). Nothing is re-sent; the order is flagged. */
function ordersHit(before, after) {
  const key = (e, o) => orderDishes(e, o).map(d => JSON.stringify([String(d.name).trim().toLowerCase(), d.meal || '', d.type || '', (d.diet || []).join(), !!d.part])).sort().join('\n');   // part: audit F-06
  return (before.orders || []).filter(o => ACTIVE_ORDER.includes(o.status) && key(before, o) !== key(after, o)).map(o => o.id);
}
// Guests an order is planned for: its meal's guests when known, else the counter's guests as before
function orderGuests(ev, head, svcId) {
  const s = svcId ? eventServices(ev).services.find(x => x.id === svcId) : null;
  if (s?.guests > 0) return { guests: s.guests, meal: s.meal, from: 'meal' };
  const g = counterGuests(ev, head);
  return { ...g, from: g.meal ? 'meal' : 'event' };
}
// What was recorded about the venue that a vendor needs to know
/* 6.7.1 (owner): only what changes that person's work, in the message's language. Workers: nothing. Cooks: cooking limits.
   Counters: also power and water to bring. Suppliers: restricted parking. The rest stays on the event. */
const VENUE_NOTE = {
  'gas.induction': ['Induction only', 'फक्त इंडक्शन', 'सिर्फ़ इंडक्शन'], 'gas.none': ['No cooking at the venue', 'ठिकाणी स्वयंपाक करता येणार नाही', 'जगह पर खाना नहीं बना सकते'],
  'power.generator': ['Generator needed', 'जनरेटर लागेल', 'जनरेटर लगेगा'], 'water.arrange': ['Please bring water', 'पाणी सोबत आणा', 'पानी साथ लाएँ'],
  'access.restricted': ['Parking and unloading space is limited', 'पार्किंग व सामान उतरवायला जागा कमी', 'पार्किंग और सामान उतारने की जगह कम है'] };
const VENUE_FOR = { cook: ['gas'], counter: ['gas', 'power', 'water'], supplier: ['access'] };
function venueNotes(ev, who, L = 'en') {
  return (VENUE_FOR[who] || []).map(id => VENUE_NOTE[`${id}.${ev.logistics?.[id]}`]?.[{ mr: 1, hi: 2 }[L] || 0]).filter(Boolean).join(' · ');
}
const ORDER_STEPS = [['prepared', 'Prepared'], ['opened', 'WhatsApp opened'], ['sent', 'Sent'], ['confirmed', 'Confirmed'], ['delivered', 'Delivered'], ['billed', 'Billed']];
function orderSteps(o) {
  if (o.status === 'cancelled') return 'Cancelled';
  const reached = o.status === 'delivered' && orderBillOf(o) ? 5 : ORDER_STEPS.findIndex(x => x[0] === o.status);
  return ORDER_STEPS.map(([, l], i) => i <= reached ? `✓ ${l}` : l).join(' → ');
}

// Usual vendor for a counter: listed speciality or who supplied it before. No guess beyond that.
// The last two choices in an order's or purchase's vendor box (owner, 4.31.22)
const NEW_VENDOR_OPTS = [{ v: '__new', l: '+ New vendor – नवीन विक्रेता' }, { v: '__newonce', l: '+ One-time vendor (just this order) – एकदाच' }];
// "+ New vendor" / "+ One-time vendor" in an order or purchase: the vendor sheet opens over it, and on saving the new
// vendor is picked in the box it came from. A one-time vendor is a normal vendor record (its bills, payments and dues
// add up like any other) marked oneTime: it is labelled as such and never suggested for other orders.
function vendorBoxChange(which, e) {
  const v = e.target.value;
  if (v !== '__new' && v !== '__newonce') { e.target.dataset.prev = v; return false; }
  e.target.value = e.target.dataset.prev || '';
  pickVendorForOrder = which; newVendorOneTime = v === '__newonce';
  openVenModal(null, 'vendor');
  return true;
}

function counterVendor(head) {
  return rankVendors('Live Counter', head)[0][0]?.id || '';
}

// Counter row: planned portions (for that meal's guests) and what was ordered; actual served is never inferred from the order
function counterPlanLine(ev, head, o, svcId = '') {
  const plan = ev.counterPlan?.[head]; if (noPlan(ev, head) || !plan?.takeUp) return '';
  const { guests } = orderGuests(ev, head, svcId), s = counterSuggestion(guests, plan.takeUp, plan.minimum);
  if (!s) return '';
  return `<div class="meta">${tr(`Plan ${s.proposed} (${plan.takeUp}% of ${guests})${o?.plates && o.plates !== s.proposed ? ` · ordered ${o.plates}` : ''}${o?.belowMinimum ? ' · below minimum' : ''}`,
    `नियोजन ${s.proposed} (${guests} चे ${plan.takeUp}%)${o?.plates && o.plates !== s.proposed ? ` · ऑर्डर ${o.plates}` : ''}`)}</div>`;
}

// Orders whose counter is no longer on the menu (dishes removed): kept in view with their status or warning
function offMenuOrders(ev) {
  const rows = counterRows(ev), latest = new Map();
  for (const o of ev.orders || []) if (!rowOf(ev, o, rows)) latest.set(`${o.svc || ''}|${o.head}`, o);   // the newest per counter and meal
  if (!latest.size) return '';
  const older = [...latest.values()].some(o => !o.svc && rows.some(r => r.head === o.head));
  return `<div class="meta" style="padding:var(--s3) var(--s4) 0">${older ? tr('Other orders', 'इतर ऑर्डर') : tr('Orders for counters no longer on the menu', 'मेनूत नसलेल्या काउंटरच्या ऑर्डर')}</div>`
    + [...latest.values()].map(o => {
      const ven = D.vendors.find(v => v.id === o.venId), st = orderStatus(o, ev), allMeals = !o.svc && rows.some(r => r.head === o.head);
      return `<div class="row" style="min-height:56px" data-off-order="${esc(o.id)}">
        <div class="row-ic">${icon('utensils', 18)}</div>
        <div class="row-body"><div class="title-sm trunc">${esc(headName(o.head))}${ven ? ` · <span data-nl>${esc(ven.name)}</span>` : ''}</div>
          <div class="meta">${allMeals ? tr('Older order · all meals', 'जुनी ऑर्डर · सर्व जेवण') : tr('Not on the current menu', 'सध्याच्या मेनूत नाही')}</div></div>
        <button type="button" class="chip ${o.menuChanged ? 'due' : st.tone}" data-action="order-status" data-id="${esc(o.id)}">${o.menuChanged ? tr('Menu changed · resend', 'मेनू बदलला · पुन्हा पाठवा') : (x => tr(st.en + x, st.mr + x))(o.plates ? ' · ' + o.plates : '')}</button>
      </div>`; }).join('');
}

// An order or purchase still open with a vendor whose delivery date is not the event's date (the event was moved after it was sent)
/* 6.2.1 (owner, 29 Nov 2026: "we order some items earlier day of the event as well"): an order or purchase remembers the
   date it was made for (forDate): its meal service's own date, else the event date. Only a change of that date (the event
   or that service was moved) is flagged; a delivery planned for the day before is fine.
   Older records without forDate cannot say what they were made for. When the event or a service date changes, they are
   given the date they had before (keepForDates), so a move is caught from then on. Until then, a delivery 1-3 days before
   is only a guess at an early delivery: it is not flagged, but shown as "check" (CTO review of PR #127). */
const daysBefore = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
const forTarget = (ev, svc) => (svc && eventServices(ev).services.find(s => s.id === svc)?.date) || ev.date;
const offDate = (ev, x) => { if (!x || !ACTIVE_ORDER.includes(x.status) || !x.date || !ev.date) return false;
  const t = forTarget(ev, x.svc);
  return x.forDate ? x.forDate !== t : x.date !== t && !(daysBefore(x.date, t) >= 1 && daysBefore(x.date, t) <= 3); };
const earlyGuess = (ev, x) => !!x && !x.forDate && ACTIVE_ORDER.includes(x.status) && !!x.date && !!ev.date && !offDate(ev, x) && x.date !== forTarget(ev, x.svc);
const earlyGuessText = (ev, x) => { const n = daysBefore(x.date, forTarget(ev, x.svc));
  return tr(`Delivery ${n} day${n === 1 ? '' : 's'} before – an older order: check it is planned`, `${n} दिवस आधी – जुनी ऑर्डर: तारीख तपासा`); };
// Before an event or service date changes: older orders and purchases keep the date they were made for
function keepForDates(before, after) {
  if (!before) return after;
  const fix = list => { let changed = false;
    const out = (list || []).map(x => { if (!x || x.forDate || !ACTIVE_ORDER.includes(x.status)) return x;
      const was = forTarget(before, x.svc); if (!was || was === forTarget(after, x.svc)) return x;
      changed = true; return { ...x, forDate: was }; });
    return changed ? out : list; };
  const orders = fix(after.orders), purchases = fix(after.purchases);
  return orders === after.orders && purchases === after.purchases ? after : { ...after, ...(after.orders ? { orders } : {}), ...(after.purchases ? { purchases } : {}) };
}
const offDateText = d => tr(`Sent for ${fmtDate(d)}, not the event date: tell the vendor, or Edit / send again`, `${fmtDate(d)} साठी पाठवले – कार्यक्रमाची तारीख नाही`);
// 6.8.5: planned shifts still on the old date after the event moved (nothing is changed by itself: a contractor may be booked)
function staffOnOldDate(ev, was) {
  const plan = LO.planOf(ev), ns = plan ? [...needsByDay(plan)].flatMap(([, x]) => x).filter(n => !n.cancel && n.date === was) : [];
  return [...(ns.length ? [{ what: `Labour & cooks: ${ns.length} planned shift${ns.length > 1 ? 's' : ''}`, ven: '', date: was }] : []),
    ...slOf(ev).filter(b => b.lines.some(l => l.date === was)).map(b => ({ what: `Workers: ${slRoles(b).map(short).join(', ')}`, ven: D.vendors.find(v => v.id === b.venId)?.name || '', date: was }))];
}
function movedOrders(ev) {
  return [...(ev.orders || []).filter(o => offDate(ev, o)).map(o => ({ what: short(o.head), ven: D.vendors.find(v => v.id === o.venId)?.name || '', date: o.date })),
    ...(ev.purchases || []).filter(p => offDate(ev, p)).map(p => ({ what: p.item, ven: D.vendors.find(v => v.id === p.venId)?.name || '', date: p.date }))];
}

/* ── PURCHASES (4.28.0): things bought ready-made, or bought and finished by us ──────────────
   Kept apart from counter orders (ev.orders). One purchase is one item for one meal (or for every meal, when the dish
   is served at every meal): supplier, quantity and unit, delivery date and time, instructions and an optional
   estimated cost (never added to costs). WhatsApp messages are versioned like orders; nothing is resent by itself;
   no expense is made by itself: the delivered purchase's bill is recorded or linked once (x.purchase). */
const BUY_UNITS = [['pcs', 'pieces – नग'], ['kg', 'kg – किलो'], ['litre', 'litres – लिटर'], ['packet', 'packets – पाकीट'],
  ['bottle', 'bottles – बाटल्या'], ['carton', 'cartons – खोके'], ['tub', 'tubs – टब'], ['box', 'boxes – बॉक्स'], ['dozen', 'dozen – डझन'], ['ladi', 'ladi – लडी']];
const UNIT_NAME = Object.fromEntries(BUY_UNITS.map(([k, l]) => [k, l.split(' – ')[0]]));
const buyKey = (svc, name) => `${svc || '*'}|${String(name).trim().toLowerCase()}`;
// The bought dishes, one row per meal (a dish served at every meal: one row for all of them)
function buyRows(ev) {
  if (ev?.outsourced) return [];
  const { services } = eventServices(ev), rows = [], seen = new Set();
  for (const s of services) for (const d of s.dishes) {
    if (!d.src || d.preview) continue;
    const svc = d.shared ? '' : s.id, key = buyKey(svc, d.name);
    if (seen.has(key)) continue; seen.add(key);
    rows.push({ key, svc, ref: d.ref, name: d.name, src: d.src, meal: d.shared ? '' : s.meal,
      label: d.shared ? (services.length > 1 ? 'Every meal' : '') : s.meal ? svcLabel(ev, s, services) : '' });
  }
  return rows;
}
const buyOf = (ev, key) => [...(ev.purchases || [])].reverse().find(p => p.status !== 'cancelled' && buyKey(p.svc, p.item) === key) || null;
const purchaseBillOf = p => D.expenses.find(x => x.purchase === p.id || (p.grp && x.purchase === p.grp)) || null;
/* 5.5.0 (owner's requirements): several items in one order to one supplier (e.g. five frozen starters). Each item stays
   its own purchase, so its meal, quantity and delivery are kept; items ordered together share `grp` (the first item's
   id) and one WhatsApp message listing them all. Sending, confirming and delivery move together; the bill is linked once,
   to the first item. An item not on the menu (e.g. a grocery item) is `extra`. */
const buyGroup = (ev, p) => p?.grp ? (ev.purchases || []).filter(x => x.grp === p.grp && x.status !== 'cancelled') : p ? [p] : [];
let buyMore = [];
function renderBuyMore() {
  q('buy-more').innerHTML = buyMore.map((m, i) => `<div class="buy-more-row" data-bm="${i}" style="display:grid;grid-template-columns:28px minmax(0,1fr) 64px 112px;gap:var(--s2);align-items:center;margin-bottom:var(--s2)">
    <input type="checkbox" data-bk="on" aria-label="${esc(`Add ${m.name || 'item'}`)}"${m.on ? ' checked' : ''}${m.id ? ' disabled' : ''}>
    ${m.free ? `<input type="text" data-bk="name" maxlength="80" placeholder="Item – वस्तू" aria-label="Item" value="${esc(m.name)}">` : `<span class="meta" data-nl style="overflow-wrap:anywhere">${esc(m.name)}${m.label ? ` · ${esc(m.label)}` : ''}</span>`}
    <input type="number" data-bk="qty" min="0" step="any" inputmode="decimal" placeholder="Qty" aria-label="Quantity" value="${m.qty || ''}">
    <select data-bk="unit" aria-label="Unit">${BUY_UNITS.map(([v, l]) => `<option value="${v}"${v === m.unit ? ' selected' : ''}>${esc(l.split(' – ')[0])}</option>`).join('')}</select></div>`).join('');
}
function buyStatus(p) {
  const st = ORDER_STATUS[p.status] || ORDER_STATUS.sent;
  if (p.status !== 'delivered') return st;
  return purchaseBillOf(p) ? { en: 'Delivered · billed', mr: 'आले · बिल', tone: 'pos' } : { en: 'Delivered · bill not in', mr: 'आले · बिल नाही', tone: 'due' };
}
// 6.6.2: an extra or other item (a counter setup, a hall set) can carry its quantity in the owner's words
const qtyText = p => p.qtyText || `${p.qty} ${UNIT_NAME[p.unit] || p.unit}`;
// Purchases already given to a supplier whose item later left the menu, moved to another meal or changed sourcing
function purchasesHit(before, after) {
  const was = new Map(buyRows(before).map(r => [r.key, r])), now = new Map(buyRows(after).map(r => [r.key, r]));
  return (before.purchases || []).filter(p => ['opened', 'sent', 'confirmed'].includes(p.status)).filter(p => {
    const k = buyKey(p.svc, p.item); return was.has(k) && (!now.has(k) || now.get(k).src !== p.src); }).map(p => p.id);
}
const flagPurchases = (ev, after, patch) => { const hit = new Set(purchasesHit(ev, after)); if (hit.size) patch.purchases = ev.purchases.map(p => hit.has(p.id) ? { ...p, changed: true } : p); return hit.size; };

function openBuyModal({ key = '', id = '', free = null }) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const p = id ? (ev.purchases || []).find(x => x.id === id) : null,
    row = p ? null : free ? { name: free.items[0].name, svc: '', src: 'buy' } : buyRows(ev).find(r => r.key === key);
  if (!p && !row) return;
  const item = p?.item || row.name, svc = p ? p.svc || '' : row.svc, src = p?.src || row.src;
  const all = eventServices(ev).services, s = svc ? all.find(x => x.id === svc) : null;
  q('buy-id').value = p?.id || ''; q('buy-svc').value = svc; q('buy-item').value = item; q('buy-src').value = src;
  q('buy-mtitle').textContent = `${item}${s?.meal ? ` · ${svcLabel(ev, s, all)}` : ''}`;
  q('buy-what').textContent = `${SRC_NAME[src]}${src === 'finish' ? ' – our kitchen finishes it' : ''}`;
  const sup = D.vendors.filter(v => !isPerson(v) && (!v.oneTime || v.id === p?.venId)).sort((a, b) => a.name.localeCompare(b.name));
  populateSelect('buy-ven', [{ v: '', l: 'Choose supplier – पुरवठादार निवडा' }, ...sup.map(v => ({ v: v.id, l: v.name + (v.oneTime ? ' (one-time)' : '') + (v.gstin ? ` · ${v.gstin}` : '') + (v.phone ? '' : ' (no phone)') })), ...NEW_VENDOR_OPTS], p?.venId || '');
  q('buy-ven').dataset.prev = qv('buy-ven');
  q('buy-qty').value = p?.qty || ''; populateSelect('buy-unit', BUY_UNITS.map(([v, l]) => ({ v, l })), p?.unit || 'pcs');
  q('buy-date').value = p?.date || s?.date || ev.date; q('buy-time').value = p?.time || s?.time || '';
  q('buy-notes').value = p?.notes || ''; q('buy-est').value = p?.estCost ?? '';
  q('btn-cancel-buy').hidden = !p;
  const mates = p ? buyGroup(ev, p).filter(x => x.id !== p.id) : [], ordered = new Set((ev.purchases || []).filter(x => x.status !== 'cancelled').map(x => buyKey(x.svc, x.item)));
  buyMore = [...mates.map(x => ({ id: x.id, name: x.item, src: x.src, svc: x.svc || '', qty: x.qty, unit: x.unit, on: true, extra: !!x.extra })),
    ...(p && p.status === 'delivered' ? [] : buyRows(ev).filter(r => !ordered.has(r.key) && r.key !== key).map(r => ({ key: r.key, name: r.name, src: r.src, svc: r.svc, label: r.label, qty: '', unit: 'pcs', on: false })))];
  q('buy-item').dataset.free = free ? '1' : '';
  // 6.6.1: an order of other items started from the event (counter, rented utensils…) names its first item here
  q('buy-name-f').hidden = !(free && !free.items[0].name); q('buy-name').value = '';
  q('buy-qtext-f').hidden = !(free || p?.extra); q('buy-qtext').value = p?.qtyText || '';
  buyEdit = null;
  const lastLang = [...(p ? buyGroup(ev, p) : [])].flatMap(x => x.messages || []).at(-1)?.lang;
  q('buy-lang').value = BUY_WORDS[lastLang] ? lastLang : cmLangDefault();
  if (free) {   // v6.0-E: items said in words, not on the menu: an order of "other items", checked before saving
    const [first, ...rest] = free.items;
    q('buy-qty').value = first.qty; q('buy-unit').value = BUY_UNITS.some(([u]) => u === first.unit) ? first.unit : 'pcs';
    if (free.venId && [...q('buy-ven').options].some(o => o.value === free.venId)) { q('buy-ven').value = free.venId; q('buy-ven').dataset.prev = free.venId; }
    buyMore = [...rest.map(x => ({ free: true, name: x.name, src: 'buy', svc: '', qty: x.qty, unit: BUY_UNITS.some(([u]) => u === x.unit) ? x.unit : 'pcs', on: true })), ...buyMore];
  }
  if (free) { q('buy-mtitle').innerHTML = free.title || esc(item); q('buy-what').innerHTML = tr('Other item, not on the menu', 'मेनूबाहेरची वस्तू'); }
  if (free?.date) q('buy-date').value = free.date;
  if (free?.time) q('buy-time').value = free.time;
  renderBuyMore();
  clearFieldErrors(); openSheet('buy-modal'); renderBuyText();
}
/* 6.6.1 (owner): purchase and item orders (counters, rented utensils, anything from a supplier) in English, Marathi or
   Hindi, item names in Devanagari when every word is known; the English message is unchanged */
const BUY_WORDS = {
  en: { po: 'Purchase order', items: 'Items', item: 'Item', qty: 'Quantity', date: 'Date', by: 'Deliver by', venue: 'Venue', at: 'At the venue', note: 'Note', contact: 'Contact', close: 'Please confirm. Thank you!', hi: 'Namaste!' },
  mr: { po: 'खरेदी ऑर्डर', items: 'वस्तू', item: 'वस्तू', qty: 'संख्या', date: 'दिनांक', by: 'कधीपर्यंत', venue: 'ठिकाण', at: 'ठिकाणी', note: 'सूचना', contact: 'संपर्क', close: 'कृपया पक्के कळवा. धन्यवाद!', hi: 'नमस्कार!' },
  hi: { po: 'खरीद ऑर्डर', items: 'सामान', item: 'सामान', qty: 'मात्रा', date: 'तारीख', by: 'कब तक', venue: 'जगह', at: 'जगह पर', note: 'नोट', contact: 'संपर्क', close: 'कृपया पक्का करें. धन्यवाद!', hi: 'नमस्ते!' } };
const UNIT_L = { mr: Object.fromEntries(BUY_UNITS.map(([k, l]) => [k, l.split(' – ')[1]])),
  hi: { pcs: 'नग', kg: 'किलो', litre: 'लीटर', packet: 'पैकेट', bottle: 'बोतल', carton: 'कार्टन', tub: 'टब', box: 'बॉक्स', dozen: 'दर्जन', ladi: 'लड़ी' } };
const qtyTextL = (p, L) => p.qtyText || L === 'en' || !UNIT_L[L]?.[p.unit] ? qtyText(p) : `${p.qty} ${UNIT_L[L][p.unit]}`;
function buyMessage(ev, p, ven, group = [p], L = 'en') {
  const W = BUY_WORDS[L] || BUY_WORDS.en; if (!BUY_WORDS[L]) L = 'en';
  const all = eventServices(ev).services, s = p.svc ? all.find(x => x.id === p.svc) : null, meal = s?.meal ? (L === 'en' ? svcLabel(ev, s, all) : cmMeal(s.meal, L)) : '';
  const nm = x => devName(x.item, L);
  const what = group.length > 1 ? `${W.items}:\n${group.map((x, i) => `${i + 1}. ${nm(x)} – ${qtyTextL(x, L)}`).join('\n')}\n` : `${W.item}: ${nm(p)}\n${W.qty}: ${qtyTextL(p, L)}\n`;
  // One fact per line, in the order a supplier needs them; venue notes and your contact only when you have entered them
  const venue = venueNotes(ev, 'supplier', L), me = getProfile(), contact = [me.contact || me.name, me.phone].filter(Boolean).join(', ');
  return `${W.hi} ${W.po}:\n${what}`
    + `${W.date}: ${p.date ? fmtDate(p.date) : '-'}${meal ? ' (' + meal + ')' : ''}\n${W.by}: ${fmtTime(p.time) || '-'}\n${W.venue}: ${placeOf(ev, true) || '-'}\n`
    + (venue ? `${W.at}: ${venue}\n` : '') + (p.notes ? `${W.note}: ${p.notes}\n` : '') + (contact ? `${W.contact}: ${contact}\n` : '') + `\n${W.close}`;
}
/* The purchase sheet's message (6.6.1): CaterDesk’s words from the boxes, or the owner's edited words. An edit made before
   the boxes changed must be looked at again (typed into, or replaced by CaterDesk’s words) before it can be sent. */
let buyEdit = null, buyAuto = '';
const buyItemName = () => q('buy-item').dataset.free && !q('buy-name-f').hidden ? qv('buy-name').trim() : qv('buy-item');
const buyQtyWords = () => q('buy-qtext-f').hidden ? '' : qv('buy-qtext').trim().slice(0, 60);
function buyGroupDraft(ev) {
  const qt = buyQtyWords(), id = qv('buy-id'), p = { id, item: buyItemName(), ...(qt ? { qtyText: qt } : {}), qty: Number(qv('buy-qty')) || (qt ? 1 : '?'), unit: qv('buy-unit'), date: qv('buy-date'), time: qv('buy-time'), notes: qv('buy-notes').trim(), svc: qv('buy-svc') };
  const mates = buyMore.filter(m => m.on).map(m => ({ id: m.id || '', item: String(m.name || '').trim() || '?', qty: Number(m.qty) || '?', unit: UNIT_NAME[m.unit] ? m.unit : 'pcs' }));
  const pos = x => { const i = (ev.purchases || []).findIndex(y => y.id && y.id === x.id); return i < 0 ? 1e6 : i; };
  return { p, group: [p, ...mates].map((x, i) => [x, i]).sort((a, b) => pos(a[0]) - pos(b[0]) || a[1] - b[1]).map(([x]) => x) };
}
function renderBuyText() {
  const ev = D.events.find(e => e.id === curRef); if (!ev || !q('buy-modal').classList.contains('active')) return;
  const { p, group } = buyGroupDraft(ev);
  buyAuto = buyMessage(ev, p, D.vendors.find(v => v.id === qv('buy-ven')), group, qv('buy-lang'));
  const box = q('buy-text');
  if (!buyEdit) { if (box.value !== buyAuto) box.value = buyAuto; }
  else if (box.value !== buyEdit.text) box.value = buyEdit.text;
  const el = q('buy-edited'); el.hidden = !buyEdit;
  if (buyEdit) el.innerHTML = wordsHint('buy', buyEdit.base !== buyAuto, ['The items, quantities, date and time CaterDesk keeps come from the boxes above.', 'वस्तू, संख्या, दिनांक, वेळ वरील बॉक्समधूनच धरले जातात.']);
}
// Before sharing words the owner wrote: once, a plain check that they agree with the order (nothing is sent without it)
async function confirmEditedWords(kind) {
  return !!await askSheet({ title: 'You changed the words – शब्द बदलले',
    message: kind === 'staff' ? 'CaterDesk keeps the people, days, shifts and reporting times from the boxes, not from your words. Check that your message says the same before it goes.'
      : kind === 'order' ? 'CaterDesk keeps the plates, date and ready-by time from the boxes, not from your words. Check that your message says the same before it goes.'
      : 'CaterDesk keeps the items, quantities, date and delivery time from the boxes, not from your words. Check that your message says the same before it goes.',
    actions: [{ label: 'They match – send – जुळते, पाठवा', value: true, style: 'btn-primary' }], cancel: 'Check again – पुन्हा तपासा' });
}
async function sendBuy() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const qtyWords = buyQtyWords(), venId = qv('buy-ven'), qty = qtyWords && !qv('buy-qty') ? 1 : Number(qv('buy-qty')), unit = qtyWords && !qv('buy-qty') ? 'pcs' : qv('buy-unit'), date = qv('buy-date'), est = qv('buy-est');
  const errs = {};
  if (!venId) errs['buy-ven'] = 'Choose a supplier – पुरवठादार निवडा';
  if (!buyItemName()) errs['buy-name'] = 'Write the item – वस्तू लिहा';
  if (!(qty > 0) || Math.round(qty * 1000) !== qty * 1000) errs['buy-qty'] = q('buy-qtext-f').hidden ? 'Enter the quantity – संख्या लिहा' : 'Enter the quantity, or write it in words below – संख्या लिहा';
  if (!UNIT_NAME[unit]) errs['buy-unit'] = 'Choose a unit – एकक निवडा';
  if (!date) errs['buy-date'] = 'Delivery date – दिनांक';
  if (!/^\d{2}:\d{2}$/.test(qv('buy-time'))) errs['buy-time-t'] = 'Deliver by: type a time like 7:30 or 7:05 and tap AM or PM – वेळ लिहा';
  if (est !== '' && !(Number(est) >= 0 && Math.round(Number(est) * 100) === Number(est) * 100)) errs['buy-est'] = 'An amount in ₹ (up to 2 decimals) – रक्कम';
  const more = buyMore.filter(m => m.on);
  if (more.some(m => !String(m.name || '').trim() || !(Number(m.qty) > 0) || Math.round(Number(m.qty) * 1000) !== Number(m.qty) * 1000)) errs['buy-more'] = 'Each added item needs its name and quantity – नाव व संख्या लिहा';
  if (buyEdit && !buyEdit.text.trim()) errs['buy-text'] = 'The message is empty: write it, or tap Use CaterDesk\'s words – संदेश रिकामा';
  else if (buyEdit && buyEdit.base !== buyAuto) errs['buy-text'] = WORDS_STALE_ERR;
  if (Object.keys(errs).length) { showFieldErrors(errs); return; }
  if (buyEdit && !await confirmEditedWords('items')) return;
  const ven = D.vendors.find(v => v.id === venId), phoneOk = !!phoneDigits(ven?.phone);
  const id = qv('buy-id') || uid('PO'), old = (ev.purchases || []).find(x => x.id === id);
  const all = eventServices(ev).services, s = qv('buy-svc') ? all.find(x => x.id === qv('buy-svc')) : null;
  const now = new Date().toISOString();
  const status = !old || old.status === 'cancelled' ? 'prepared' : old.status;   // saved first, sent second (offerWhatsApp)
  const p = { ...(old || {}), id, item: buyItemName(), src: qv('buy-src'), venId, qty, unit, date, forDate: forTarget(ev, qv('buy-svc')), status, at: now, ...(q('buy-item').dataset.free ? { extra: true } : {}),
    basis: { item: buyItemName(), src: qv('buy-src'), meal: s?.meal || '' } };
  if (qv('buy-svc')) p.svc = qv('buy-svc'); else delete p.svc;
  for (const [k, v] of [['time', qv('buy-time')], ['notes', qv('buy-notes').trim()], ['qtyText', qtyWords]]) if (v) p[k] = v; else delete p[k];
  if (est !== '') p.estCost = Number(est); else delete p.estCost;
  // The other items in this order: same supplier, delivery and instructions; each its own quantity
  const grp = more.length ? old?.grp || id : old?.grp;
  if (grp) p.grp = grp; else delete p.grp;
  const mates = more.map(m => { const was = m.id ? ev.purchases.find(x => x.id === m.id) : null;
    const x = { ...(was || {}), id: was?.id || uid('PO'), item: String(m.name).trim().slice(0, 80), src: m.src || 'buy', venId, qty: Number(m.qty), unit: UNIT_NAME[m.unit] ? m.unit : 'pcs', date, forDate: forTarget(ev, m.svc),
      status: !was || was.status === 'cancelled' ? 'prepared' : was.status, at: now, grp, basis: { item: String(m.name).trim(), src: m.src || 'buy', meal: (all.find(z => z.id === m.svc) || {}).meal || '' } };
    if (m.svc) x.svc = m.svc; else delete x.svc;
    if (m.free || m.extra) x.extra = true;
    for (const [k, v] of [['time', p.time], ['notes', p.notes]]) if (v) x[k] = v; else delete x[k];
    return { x, was }; });
  const dropped = old?.grp ? ev.purchases.filter(x => x.grp === old.grp && x.id !== id && x.status !== 'cancelled' && !mates.some(m => m.x.id === x.id)).map(x => x.id) : [];
  const pos = x => { const i = (ev.purchases || []).findIndex(y => y.id === x.id); return i < 0 ? 1e6 : i; };   // the order's items in the order they were added
  const L = BUY_WORDS[qv('buy-lang')] ? qv('buy-lang') : 'en';
  const msg = buyEdit ? nameFreeGreeting(buyEdit.text.trim()) : buyMessage(ev, p, ven, [p, ...mates.map(m => m.x)].map((x, i) => [x, i]).sort((a, b) => pos(a[0]) - pos(b[0]) || a[1] - b[1]).map(([x]) => x), L);
  // 6.6.1: new words alone (another language, the owner's edit) with the same supplier, items, quantities, date, time and
  // note keep the order's status; a real change is not sent or confirmed yet, as before
  const same = (x, was) => !!was && ['venId', 'item', 'qty', 'unit', 'qtyText', 'date', 'time', 'notes'].every(k => (x[k] ?? '') === (was[k] ?? ''));
  // One message for the whole order: one changed, added or removed item makes it a real change for every item on it
  const wordsOnly = same(p, old) && mates.every(m => same(m.x, m.was)) && !dropped.length;
  const stamp = (x, was) => { const v = addOrderMessage(was?.messages, msg, false, now); x.messages = v.messages;
    if (x.messages?.length && x.messages.at(-1).text === msg) x.messages[x.messages.length - 1] = { ...x.messages.at(-1), lang: L };
    // A changed instruction is not sent or confirmed yet; a menu-change warning stays until it is marked sent
    if (v.changed && was && ['sent', 'confirmed', 'opened'].includes(was.status) && !wordsOnly) x.status = 'prepared'; };
  stamp(p, old); for (const m of mates) stamp(m.x, m.was);
  const saved = new Map([[p.id, p], ...mates.map(m => [m.x.id, m.x])]);
  const next = [...(ev.purchases || []).map(x => saved.get(x.id) || (dropped.includes(x.id) ? (({ grp: _g, ...y }) => y)(x) : x)), ...[...saved.values()].filter(x => !(ev.purchases || []).some(y => y.id === x.id))];
  try { await patchEvent(ev.id, { purchases: next }); }
  catch (e) { showToast(e.message || 'Could not save the purchase. Nothing was changed and nothing was sent.', 'error'); return; }
  await closeModals(); refreshCurrent();
  if (!phoneOk) showToast(`Purchase saved, not sent. ${ven?.name || 'This supplier'} has no phone number – add it to send on WhatsApp.`, 'error');
  else await offerWhatsApp(ev.id, 'purchases', id, 'The purchase order');
}
async function setBuyStatus(ev, id, next) {
  const p = ev.purchases.find(x => x.id === id), ids = new Set(next === 'cancelled' ? [id] : buyGroup(ev, p).filter(x => x.id === id || x.status !== 'delivered').map(x => x.id));
  await patchEvent(ev.id, { purchases: ev.purchases.map(x => { if (!ids.has(x.id)) return x; const y = { ...x, status: next };
    if (['sent', 'confirmed'].includes(next)) { delete y.changed; if (y.messages?.length) y.messages = markOrderMessage(y.messages, next, new Date().toISOString()); }
    return y; }) });
}
async function buyAction(id) {
  const ev = D.events.find(e => e.id === curRef); const p = ev?.purchases?.find(x => x.id === id); if (!p) return;
  const ven = D.vendors.find(v => v.id === p.venId);
  const next = await askSheet({ title: `${p.item} · ${ven?.name || ''} – ${buyStatus(p).en}`, message: `${qtyText(p)} · ${fmtDate(p.date)}${p.time ? ' ' + fmtTime(p.time) : ''}${p.estCost != null ? ` · estimate ${fmtCurrency(p.estCost)}` : ''}\n${orderSteps(p)}`,
    actions: [
      // Not sent yet: open the saved message in WhatsApp inside this tap
      ...(['prepared', 'opened'].includes(p.status) && !p.changed && p.messages?.length && phoneDigits(ven?.phone)
        ? [{ label: 'Send on WhatsApp – पाठवा', style: 'btn-wa', run: () => openWa(phoneDigits(ven.phone), p.messages.at(-1).text) }] : []),
      ...(['prepared', 'opened'].includes(p.status) || p.changed ? [{ label: 'I have sent it – पाठवले', value: 'sent', style: 'btn-secondary' }] : []),
      ...(['prepared', 'opened', 'sent'].includes(p.status) || p.changed ? [{ label: 'Supplier confirmed – पक्के', value: 'confirmed', style: 'btn-secondary' }] : []),
      ...(p.status !== 'delivered' ? [{ label: 'Delivered · record bill – आले, बिल नोंदवा', value: 'delivered', style: 'btn-primary' }] : []),
      ...(['opened', 'sent'].includes(p.status) && !p.changed ? [{ label: 'Remind to confirm – आठवण द्या', value: 'remind', style: 'btn-secondary' }] : []),
      { label: 'Edit / send again – बदला', value: 'edit', style: 'btn-secondary' },
      ...((p.messages || []).length ? [{ label: `Message history (${p.messages.length}) – संदेशांचा इतिहास`, value: 'history', style: 'btn-secondary' }] : []),
      ...(p.status === 'delivered' && !purchaseBillOf(p) ? [{ label: 'Record / link its bill – बिल नोंदवा', value: 'bill', style: 'btn-primary' }] : []),
      ...(p.status !== 'delivered' ? [{ label: 'Cancel purchase – रद्द', value: 'cancelled', style: 'btn-danger' }] : [])], cancel: 'Go back – मागे' });
  if (!next) return;
  if (next === 'wa' || next === 'blocked') { await waOpened(ev.id, 'purchases', id, next); return; }   // opened is still not sent
  if (next === 'edit') { openBuyModal({ id }); return; }
  if (next === 'bill') { purchaseBill(ev, p); return; }
  if (next === 'history') {
    const MSG = { prepared: 'Not sent yet', opened: 'WhatsApp opened (not confirmed sent)', sent: 'Sent (you confirmed)', confirmed: 'Supplier confirmed' };
    await askSheet({ title: `${p.item} · messages – संदेश`, message: [...p.messages].reverse().map(m => `Version ${m.v} · ${fmtDate(localDay(m.at))} · ${MSG[m.status]}\n${m.text}`).join('\n\n— — —\n\n'), actions: [] });
    return;
  }
  if (next === 'remind') {
    const phone = phoneDigits(ven?.phone);
    if (!phone) { showToast(`${ven?.name || 'This supplier'} has no phone number – add it to send a reminder on WhatsApp.`, 'error'); return; }
    { const r = await composeWa({ title: 'Reminder – आठवण', text: `Namaste! A reminder for this purchase:\nItem: ${p.item}\nQuantity: ${qtyText(p)}\nDate: ${fmtDate(p.date)}\nDeliver by: ${fmtTime(p.time) || '-'}\nVenue: ${placeOf(ev, true) || '-'}\n\nPlease confirm everything is on track. Thank you!`, phone });
      if (r === 'blocked') showToast('WhatsApp did not open. Try again. – व्हॉट्सॲप उघडले नाही', 'error');
      if (r !== 'wa') return; }
    await patchEvent(ev.id, { purchases: ev.purchases.map(x => x.id === id ? { ...x, reminded: [...(x.reminded || []), new Date().toISOString()].slice(-20) } : x) });
    refreshCurrent(); return;
  }
  await setBuyStatus(ev, id, next);
  refreshCurrent();
  if (next === 'delivered') purchaseBill(D.events.find(e => e.id === ev.id) || ev, { ...p, status: 'delivered' });
}
/* Delivered: its bill. If this supplier already has an unlinked bill on the event (entered from the bill itself),
   link it instead of recording it again; otherwise record it, linked. A bill is linked to one order or one purchase. */
async function purchaseBill(ev, p) {
  if (p.grp) p = (ev.purchases || []).find(x => x.id === p.grp) || p;
  if (purchaseBillOf(p)) { showToast('Its bill is already recorded – बिल आधीच नोंदवले'); return; }
  const ven = D.vendors.find(v => v.id === p.venId);
  const open = D.expenses.filter(x => x.evId === ev.id && x.venId === p.venId && !x.order && !x.purchase && !x.draft).slice(0, 3);
  if (open.length) {
    const pick = await askSheet({ title: 'Bill already recorded? – बिल आधीच नोंदवले?',
      message: `${ven?.name || 'This supplier'} already has ${open.length === 1 ? 'a bill' : 'bills'} on this event. If this delivery's bill is one of these, link it so it is not counted twice.`,
      actions: [...open.map(x => ({ label: `Link: ${short(x.head || x.cat)} · ${fmtCurrency(x.split?.total ?? x.amt)} · ${fmtDate(x.date)}`, value: x.id, style: 'btn-primary' })),
        { label: 'No, record a new bill – नवीन बिल', value: 'new', style: 'btn-secondary' }] });
    if (!pick) return;
    if (pick !== 'new') {
      const x = D.expenses.find(e => e.id === pick); if (!x) return;
      const { _rev, ...rec } = x;
      await commitChanges([{ store: 'expenses', record: { ...rec, purchase: p.id }, expected: x }], { check: true, extraStores: ['events', 'vendors'] });
      await loadAll(); refreshCurrent(); showToast('Bill linked to the purchase – बिल खरेदीला जोडले'); return;
    }
  }
  openExpModal({ prefill: { evId: ev.id, cat: 'Raw Material', venId: p.venId, purchase: p.id, ...(p.estCost != null ? {} : {}) } });
}
async function cancelBuyFromSheet() {
  const id = qv('buy-id'); const ev = D.events.find(e => e.id === curRef); if (!ev || !id) return;
  await patchEvent(ev.id, { purchases: ev.purchases.map(x => x.id === id ? { ...x, status: 'cancelled' } : x) });
  closeModals(); refreshCurrent();
}

// Save changed menu/orders on the event currently open
async function patchEvent(id, patch, drop = []) {
  const ev = D.events.find(e => e.id === id); if (!ev) return null;
  let record = { ...ev, ...patch };
  for (const k of drop) delete record[k];
  record = keepForDates(ev, keepPaidMilestones(ev, syncServices(record), D.cPays));   // meal-by-meal menus follow a menu edited here; % milestones already paid keep their amount if the bill changes
  await putChecked('events', record, ev);
  D.events = D.events.map(e => e.id === id ? record : e);
  return record;
}

/* Menu: paste or type the dishes; each is shown for review (counter, meal) before saving. Earlier choices for
   dishes that stay are kept; new dishes are matched to counters from what you chose before. */
let menuDraft = [];
let menuUnsure = [];   // lines that look like a meal heading but name no meal we know (5.2.1): shown for the user to check
function openMenuModal() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  menuDraft = (ev.dishes || []).map(d => ({ ...d }));
  syncMenuText(ev);
  renderMenuReview();
  openSheet('menu-modal');
  q('menu-text').focus({ preventScroll: true });
}
// The text box lists each meal's dishes under its heading, so the same dish can be listed for two meals
function syncMenuText(ev) {
  q('menu-text').value = menuText(menuDraft, MEAL_ORDER.filter(m => (ev.meals || []).includes(m)), MEALS);
}
const draftKey = (name, meal) => `${meal || ''}|${String(name).toLowerCase()}`;
// Parsed dishes for this event. A heading for a meal the event doesn't have keeps that meal: those dishes are not
// served at any meal until you choose one (never quietly moved to every meal)
function parsedDishes(ev) {
  const seen = new Set();
  return parseMenu(qv('menu-text')).filter(p => { const k = draftKey(p.name, p.meal); if (seen.has(k)) return false; seen.add(k); return true; });
}
function readMenuText() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const learned = learnedDishes(D.events);
  const prior = [...(ev.dishes || []), ...menuDraft];
  // Earlier choices belong to a dish at its meal; the same dish at another meal only borrows its counter as a start
  const exact = new Map(prior.map(d => [draftKey(d.name, d.meal), d]));
  const byName = new Map(prior.map(d => [d.name.toLowerCase(), d]));
  const meals = MEAL_ORDER.filter(m => (ev.meals || []).includes(m));
  menuUnsure = parseMenu(qv('menu-text')).unsure || [];
  menuDraft = parsedDishes(ev).map(({ name, meal }) => {
    const d = exact.get(draftKey(name, meal));
    if (d) return { ...d, name };
    const same = byName.get(name.toLowerCase());
    if (!meal && same) return { ...same, name };   // listed without a heading: keep the dish as it was
    const m = meal || (meals.length === 1 ? meals[0] : '');
    return { name, ...(same ? { head: same.head || '', ...(same.src ? { src: same.src } : {}), ...(same.at ? { at: same.at } : {}), ...(same.part ? { part: same.part } : {}), ...(same.manual ? { manual: true } : {}) } : dishSource(name, learned)), ...(m ? { meal: m } : {}) };
  });
  renderMenuReview();
}
function renderMenuReview() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const meals = MEAL_ORDER.filter(m => (ev.meals || []).includes(m));
  const heads = EXPENSE_HEADS['Live Counter'].filter(h => !/counter setup/i.test(h));
  const sel = (i, k, opts, v) => `<div class="field md-sel"><select data-md="${i}" data-k="${k}">${opts.map(([val, label]) => `<option value="${esc(val)}"${val === v ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></div>`;
  // A heading we could not read: its dishes were not added to the meal above it; the user chooses (5.2.1)
  const unsure = menuUnsure.length ? `<div class="meta due" role="status" data-menu-unsure style="margin:var(--s2) 0">${tr(
    `Not sure which meal: ${menuUnsure.map(h => `“${esc(h)}”`).join(', ')}. The dishes after it are not added to the meal above. Choose their meal below, or write the heading as Breakfast, Lunch, High tea, Dinner or Late night.`,
    `कोणते जेवण ते कळले नाही: ${menuUnsure.map(h => `“${esc(h)}”`).join(', ')}. खालील पदार्थांचे जेवण निवडा.`)}</div>` : '';
  q('menu-review').innerHTML = (menuDraft.length ? unsure : '') + (menuDraft.length ? `<div class="label" style="margin:var(--s2) 0">${tr(`Check ${menuDraft.length} dish${menuDraft.length > 1 ? 'es' : ''}`, `${menuDraft.length} पदार्थ तपासा`)}</div>`
    + menuDraft.map((d, i) => `<div class="check-row" style="flex-direction:column;align-items:stretch;gap:6px;cursor:default">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:var(--s2)"><span class="title-sm trunc" data-nl>${esc(d.name)}</span>
        <button type="button" class="icon-btn" data-md-del="${i}" aria-label="Remove dish">${icon('x', 16)}</button></div>
      <div class="md-sels">
        ${ev.outsourced ? '' : sel(i, 'head', [['', 'Our kitchen – आपले किचन'], ['@venue', 'We cook it at the venue – साइटवर'], OUT_PICK, ...SRC_OPTS, ...heads.map(h => [h, h])], whoValue(d))}${d.part ? `<span class="meta md-part">${tr('part', 'थोडे')}</span>` : ''}
        ${meals.length > 1 || isUnassigned(ev, d) ? sel(i, 'meal', [...(isUnassigned(ev, d) ? [[d.meal, `${MEALS[d.meal]} (not in this event) – choose`]] : []), ['', 'All meals – सर्व जेवण'], ...meals.map(m => [m, MEALS[m]])], d.meal || '') : ''}
      </div></div>`).join('') : '');
}

async function saveMenu() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  // Re-read only if the text lists different dishes (the text groups dishes by meal, so its order can differ)
  const keys = list => list.map(d => draftKey(d.name, d.meal)).sort().join('\n');
  if (keys(parsedDishes(ev)) !== keys(menuDraft)) readMenuText();
  const meals = MEAL_ORDER.filter(m => (ev.meals || []).includes(m));
  // A dish for a meal the event no longer has keeps that meal until you choose another (it is not served meanwhile)
  const dishes = menuDraft.map(d => { const x = { ...d }; if (!x.meal) delete x.meal; return x; });
  const before = ev.dishes || [];
  const changed = JSON.stringify(before) !== JSON.stringify(dishes);
  const patch = { dishes };
  if (changed && before.length) {
    // Keep the previous menu (G-11) and mark sent/confirmed orders whose counter's dishes changed; nothing is re-sent
    patch.menuVersions = [...(ev.menuVersions || []), { at: new Date().toISOString(), dishes: before }].slice(-20);
    const hit = new Set(ordersHit(ev, { ...ev, dishes }));
    if (hit.size) patch.orders = ev.orders.map(o => hit.has(o.id) ? { ...o, menuChanged: true } : o);
    flagPurchases(ev, { ...ev, dishes }, patch);
  }
  await patchEvent(ev.id, patch);
  closeModals();
  const flagged = (patch.orders || []).filter(o => o.menuChanged).length;
  const n = ev.outsourced ? 1 : new Set(dishes.filter(d => d.head).map(d => d.head)).size;
  showToast(flagged ? `Menu saved · ${flagged} order${flagged > 1 ? 's' : ''} sent earlier may need updating – ऑर्डर तपासा`
    : n ? `Menu saved · ${n} counter order${n > 1 ? 's' : ''} to send – ${n} ऑर्डर` : 'Menu saved – मेनू जतन झाला', flagged ? 'error' : 'success');
  refreshCurrent();
}

// 6.3.1: "Outside caterer makes these N": every dish of this meal's kitchen (not a part-made one) goes to the caterer
async function kitchenToCaterer(svcId) {
  const ev = D.events.find(e => e.id === curRef); if (!ev || ev.outsourced) return;
  const s = eventServices(ev).services.find(x => x.id === svcId); if (!s) return;
  const refs = new Set(s.dishes.filter(d => Number.isInteger(d.ref) && !d.preview && !d.shared && !d.head && !d.src && !d.part).map(d => d.ref));
  if (!refs.size) return;
  const ok = await askSheet({ title: `Outside caterer makes these ${refs.size}? – बाहेरचा केटरर`,
    message: `${[...refs].map(j => ev.dishes[j].name).join(', ')}\n\nThey move from Our kitchen to one "Outside caterer" row with its own order. Your counters stay as they are. You can change any dish back later.`,
    actions: [{ label: 'Yes, move them – हो', value: true, style: 'btn-primary' }] });
  if (!ok) return;
  const dishes = ev.dishes.map((x, j) => { if (!refs.has(j)) return x; const y = { ...x }; setWho(y, OUT_HEAD); delete y.at; return y; });
  const patch = { dishes };
  const hit = new Set(ordersHit(ev, { ...ev, dishes }));
  if (hit.size) patch.orders = ev.orders.map(o => hit.has(o.id) ? { ...o, menuChanged: true } : o);
  flagPurchases(ev, { ...ev, dishes }, patch);
  try { await patchEvent(ev.id, patch); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  refreshCurrent(); showToast(`${refs.size} dish${refs.size > 1 ? 'es' : ''} now made by the outside caterer – जतन`);
}
async function assignDish(i) {
  const ev = D.events.find(e => e.id === curRef); const d = ev?.dishes?.[i]; if (!d) return;
  const heads = EXPENSE_HEADS['Live Counter'].filter(h => !/counter setup/i.test(h));
  // One tap for the usual choice; "Only part from outside" asks who supplies it and where the rest is made (owner, 4.31.24)
  const sources = [...SRC_OPTS.map(([v, l]) => ({ label: l, value: v })), ...heads.map(h => ({ label: h, value: h }))];
  let head = await askSheet({
    title: `${d.name} – comes from?`,
    actions: [{ label: 'Our kitchen – आपले किचन', value: '__kitchen', style: !d.src && !d.head && d.at !== 'venue' ? 'btn-primary' : 'btn-secondary' },
              { label: 'We cook it at the venue – साइटवर बनवू', value: '@venue', style: !d.src && !d.head && d.at === 'venue' ? 'btn-primary' : 'btn-secondary' },
              { label: OUT_PICK[1], value: OUT_HEAD, style: !d.part && d.head === OUT_HEAD ? 'btn-primary' : 'btn-secondary' },
              { label: 'Only part from outside, rest by us – थोडे बाहेरून', value: '__part', style: d.part ? 'btn-primary' : 'btn-secondary' },
              ...sources.map(x => ({ ...x, style: !d.part && whoValue(d) === x.value ? 'btn-primary' : 'btn-secondary' }))]
  });
  if (!head) return;
  let share = '';
  if (head === '__part') {
    head = await askSheet({ title: `${d.name} – part from whom?`, message: 'Put their quantity on the order or purchase; the rest shows under Our kitchen.',
      actions: sources.map(x => ({ ...x, style: d.part && whoValue(d) === x.value ? 'btn-primary' : 'btn-secondary' })) });
    if (!head) return;
    share = await askSheet({ title: `${d.name} – the rest is made`,
      actions: [{ label: 'In our kitchen – आपल्या किचनमध्ये', value: 'kitchen', style: d.at !== 'venue' ? 'btn-primary' : 'btn-secondary' },
                { label: 'At the venue – साइटवर', value: 'venue', style: d.at === 'venue' ? 'btn-primary' : 'btn-secondary' }] });
    if (!share) return;
  }
  const dishes = ev.dishes.map((x, j) => { if (j !== i) return x; const y = { ...x }; setWho(y, head === '__kitchen' ? '' : head);
    if (share && share !== 'all') { y.part = true; if (share === 'venue') y.at = 'venue'; } return y; });
  const patch = { dishes };
  const hit = new Set(ordersHit(ev, { ...ev, dishes }));   // a counter order or purchase that lost this dish is flagged; nothing is resent
  if (hit.size) patch.orders = ev.orders.map(o => hit.has(o.id) ? { ...o, menuChanged: true } : o);
  flagPurchases(ev, { ...ev, dishes }, patch);
  await patchEvent(ev.id, patch);
  refreshCurrent();
}

function openOrderModal({ head, svc = '', orderId }) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const o = orderId ? (ev.orders || []).find(x => x.id === orderId) : null;
  head = o?.head || head; svc = o ? o.svc || '' : svc;
  const all = eventServices(ev).services, s = svc ? all.find(x => x.id === svc) : null;
  // An event with one meal has no meal on its rows: that meal's own date and time still go on the order
  const when = s || (svc ? null : rowOf(ev, { head })?.svc) || null;
  q('ord-id').value = o?.id || '';
  q('ord-head').value = head; q('ord-svc').value = svc;
  q('ord-mtitle').textContent = ev.outsourced ? 'Menu to caterer – केटररला मेनू' : `${headName(head)} order${s ? ` · ${svcLabel(ev, s, all)}` : ''} – ऑर्डर`;
  q('ord-items').textContent = orderItems(ev, { head, svc }).join(', ');
  const [usual, inCat, others] = rankVendors('Live Counter', head, o?.venId || '');
  const opt = v => ({ v: v.id, l: v.name + (v.oneTime ? ' (one-time)' : '') + (v.phone ? '' : ' (no phone)') });
  populateSelect('ord-ven', [{ v: '', l: 'Choose vendor – विक्रेता निवडा' }, ...[...usual, ...inCat, ...others].map(opt), ...NEW_VENDOR_OPTS],
    o?.venId || (ev.outsourced ? ev.outVenId : counterVendor(head)));
  q('ord-ven').dataset.prev = qv('ord-ven');
  // Counter plan: this event's, else the last one used for this counter (a starting point; nothing assumed)
  const own = ev.counterPlan?.[head], prev = own ? null : lastCounterPlan(D.events, head, ev.id);
  const plan = own || prev || {};
  q('ord-plan-fields').hidden = noPlan(ev, head);
  q('ord-takeup').value = !noPlan(ev, head) && plan.takeUp ? plan.takeUp : '';
  q('ord-min').value = !noPlan(ev, head) && plan.minimum ? plan.minimum : '';
  ordAuto = '';
  q('ord-plates').value = o?.plates || '';
  updateCounterPlan();
  // No plan: start from this counter's guests (its meal's count if known), still replaceable by a plan
  if (!q('ord-plates').value) { const g = orderGuests(ev, head, svc).guests || ''; q('ord-plates').value = g; ordAuto = String(g); }
  q('ord-date').value = o?.date || when?.date || ev.date;
  q('ord-time').value = o?.time || when?.time || '';
  q('ord-notes').value = o?.notes || '';
  q('ord-price').value = o?.price || '';
  q('ord-price').closest('.field').hidden = !!ev.outsourced;   // an outsourced event's charge is recorded when it is booked
  q('btn-cancel-ord').hidden = !o;
  const ordWas = (o?.messages || []).at(-1);
  q('ord-lang').value = BUY_WORDS[ordWas?.lang] ? ordWas.lang : ordWas ? 'en' : cmLangDefault();
  ordEdit = null;
  clearFieldErrors();
  openSheet('ord-modal'); renderOrdText();
}
/* 6.6.2 (owner): the vendor order's message is shown and can be changed before it is saved and sent, like item orders
   and staff bookings. The plates, date and time CaterDesk keeps still come from the boxes. */
let ordEdit = null, ordWords = '';
const ordDraft = () => ({ head: qv('ord-head'), venId: qv('ord-ven'), plates: Number(qv('ord-plates')) || '', date: qv('ord-date'), time: qv('ord-time'), notes: qv('ord-notes'), ...(qv('ord-svc') ? { svc: qv('ord-svc') } : {}) });
function renderOrdText() {
  const ev = D.events.find(e => e.id === curRef); if (!ev || !q('ord-modal').classList.contains('active')) return;
  ordWords = orderMessage(ev, ordDraft(), D.vendors.find(v => v.id === qv('ord-ven')), qv('ord-lang'));
  const box = q('ord-text');
  if (!ordEdit) { if (box.value !== ordWords) box.value = ordWords; }
  else if (box.value !== ordEdit.text) box.value = ordEdit.text;
  const el = q('ord-edited'); el.hidden = !ordEdit;
  if (ordEdit) el.innerHTML = wordsHint('ord', ordEdit.base !== ordWords, ['The plates, date and time CaterDesk keeps come from the boxes above.', 'ताटे, दिनांक, वेळ वरील बॉक्समधूनच धरले जातात.']);
}

let ordAuto = '';   // plates last filled from the plan, so a number typed by hand is never replaced; null once typed by hand
function updateCounterPlan() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const hint = q('ord-plan');
  if (noPlan(ev, qv('ord-head'))) { hint.hidden = true; return; }
  const { guests, meal } = orderGuests(ev, qv('ord-head'), qv('ord-svc'));
  const s = counterSuggestion(guests, qv('ord-takeup'), qv('ord-min'));
  const plates = Number(qv('ord-plates')) || 0, min = Math.floor(Number(qv('ord-min')) || 0);
  if (s && ordAuto !== null && (!qv('ord-plates') || qv('ord-plates') === ordAuto)) { q('ord-plates').value = String(s.proposed); ordAuto = String(s.proposed); }
  const parts = [];
  if (s) parts.push(tr(`${guests} ${meal ? MEALS[meal].toLowerCase() + ' ' : ''}guests × ${Number(qv('ord-takeup'))}% = ${s.forecast} suggested`, `${guests} पाहुणे × ${Number(qv('ord-takeup'))}% = ${s.forecast}`)
    + (s.minimumApplied ? tr(` · vendor minimum ${min}`, ` · किमान ${min}`) : ''));
  if (!s && guests) parts.push(tr(`Based on ${guests} ${meal ? MEALS[meal].toLowerCase() + ' ' : ''}guests; change it if needed`, `${guests} पाहुण्यांवर आधारित`));
  if (min && plates && plates < min) parts.push(`<span class="due">${tr(`Below the vendor minimum of ${min}: add a note why`, `किमान ${min} पेक्षा कमी: कारण लिहा`)}</span>`);
  hint.innerHTML = parts.join('<br>'); hint.hidden = !parts.length;
}

// "19:30" → "7:30 PM" (stored times stay HH:MM, 24-hour)
function fmtTime(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); if (!m) return '';
  const h = Number(m[1]); return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}
/* Time: one box to type the time in ("7:30", "7.30", "730" or just "7") and an AM / PM switch (owner, 4.31.22: no
   clock dial, no hour/minute lists). A 24-hour time ("19:30") is understood too and sets the switch. The hidden
   input keeps its id and HH:MM value, so every place that reads or sets it works as before. Nothing is guessed:
   without AM or PM (for 1–12) the time stays empty and the form asks for it, and minutes after ":" or "." need two
   digits — "7:5" could mean 7:05 or 7:50, so it is not taken (independent review of 4.31.22). */
function splitTime(text) {
  const t = String(text || '').trim().replace(/\s+/g, '');
  const sep = /^(\d{1,2})[:.](\d{2})$/.exec(t);
  if (sep) return { h: Number(sep[1]), m: Number(sep[2]) };
  if (/^\d{1,2}$/.test(t)) return { h: Number(t), m: 0 };
  if (/^\d{3,4}$/.test(t)) return { h: Number(t.slice(0, -2)), m: Number(t.slice(-2)) };
  return null;
}
function parseTimeText(text, ap) {
  const x = splitTime(text); if (!x || !(x.h >= 0 && x.h <= 23) || !(x.m >= 0 && x.m <= 59)) return '';
  const mm = String(x.m).padStart(2, '0');
  if (x.h === 0 || x.h >= 13) return `${String(x.h).padStart(2, '0')}:${mm}`;   // already 24-hour
  if (ap !== 'AM' && ap !== 'PM') return '';
  return `${String((x.h % 12) + (ap === 'PM' ? 12 : 0)).padStart(2, '0')}:${mm}`;
}
function initTimePickers() {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  for (const box of document.querySelectorAll('.time-pick[data-time]')) {
    const id = box.dataset.time, inp = q(id);
    box.innerHTML = `<input type="text" id="${id}-t" inputmode="decimal" autocomplete="off" placeholder="e.g. 7:30" aria-label="Time" maxlength="5">`
      + `<div class="seg time-ap" role="group" aria-label="AM or PM"><button type="button" id="${id}-am" data-ap="AM" aria-pressed="false">AM</button><button type="button" id="${id}-pm" data-ap="PM" aria-pressed="false">PM</button></div>`;
    const txt = q(`${id}-t`), am = q(`${id}-am`), pm = q(`${id}-pm`);
    const apNow = () => am.getAttribute('aria-pressed') === 'true' ? 'AM' : pm.getAttribute('aria-pressed') === 'true' ? 'PM' : '';
    const setAp = v => { am.setAttribute('aria-pressed', String(v === 'AM')); pm.setAttribute('aria-pressed', String(v === 'PM')); };
    const show = v => { const x = /^(\d{1,2}):(\d{2})$/.exec(String(v || ''));
      if (!x) { txt.value = ''; setAp(''); return; }
      const hh = Number(x[1]); txt.value = `${hh % 12 || 12}:${x[2]}`; setAp(hh < 12 ? 'AM' : 'PM'); };
    Object.defineProperty(inp, 'value', { configurable: true, get() { return desc.get.call(inp); }, set(v) { desc.set.call(inp, v); show(v); } });
    const pick = () => {
      const x = splitTime(txt.value);
      if (x && (x.h === 0 || (x.h >= 13 && x.h <= 23))) setAp(x.h >= 13 ? 'PM' : 'AM');   // a 24-hour time sets the switch
      desc.set.call(inp, parseTimeText(txt.value, apNow()));
      inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); };
    txt.addEventListener('input', pick);
    txt.addEventListener('blur', () => { const v = desc.get.call(inp); if (v) show(v); });   // "730" PM shows as 7:30
    for (const b of [am, pm]) b.addEventListener('click', () => { setAp(b.dataset.ap); pick(); });
  }
}

// The vendor order in Marathi or Hindi (6.8.5), the same facts in the same order as the English one
const ORD_WORDS = {
  mr: { hi: 'नमस्कार! नवीन ऑर्डर:', order: 'ऑर्डर', full: 'पूर्ण कार्यक्रमाचे केटरिंग', part: 'केटरिंग (कार्यक्रमाचा काही भाग)', menu: 'मेनू', counter: 'काउंटर', items: 'पदार्थ', qty: 'संख्या', guests: 'पाहुणे', plates: 'ताटे', by: 'कधीपर्यंत तयार' },
  hi: { hi: 'नमस्ते! नया ऑर्डर:', order: 'ऑर्डर', full: 'पूरे कार्यक्रम की केटरिंग', part: 'केटरिंग (कार्यक्रम का एक हिस्सा)', menu: 'मेनू', counter: 'काउंटर', items: 'पकवान', qty: 'मात्रा', guests: 'मेहमान', plates: 'प्लेट', by: 'कब तक तैयार' } };
function orderMessageL(ev, o, L) {
  const W = ORD_WORDS[L], B = BUY_WORDS[L], items = orderItems(ev, o).map(x => devName(x, L)).join(', ') || '-', n = o.plates || '-';
  const all = eventServices(ev).services, s = o.svc ? all.find(x => x.id === o.svc) : null;
  const meal = s?.meal ? cmMeal(s.meal, L) : (ev.meals || []).length === 1 ? cmMeal(ev.meals[0], L) : '', venue = venueNotes(ev, 'counter', L);
  const [en, mr] = String(o.head).split(' – '), head = L === 'mr' ? mr || en : devName(en, L);
  return `${W.hi}\n` + (ev.outsourced || o.head === OUT_HEAD ? `${W.order}: ${ev.outsourced ? W.full : W.part}\n${W.menu}: ${items}\n${W.qty}: ${n} ${W.guests}\n` : `${W.counter}: ${head}\n${W.items}: ${items}\n${W.qty}: ${n} ${W.plates}\n`)
    + `${B.date}: ${fmtDate(o.date)}${meal ? ` (${meal})` : ''}\n${W.by}: ${fmtTime(o.time) || '-'}\n${B.venue}: ${placeOf(ev, true) || '-'}\n`
    + (venue ? `${B.at}: ${venue}\n` : '') + (o.notes ? `${B.note}: ${o.notes}\n` : '') + `\n${B.close}`;
}
function orderMessage(ev, o, ven, L = 'en') {
  if (ORD_WORDS[L]) return orderMessageL(ev, o, L);
  const items = orderItems(ev, o).join(', ');
  const all = eventServices(ev).services, s = o.svc ? all.find(x => x.id === o.svc) : null;
  const meal = s ? svcLabel(ev, s, all) : ev.meals?.length ? mealLabel(ev) : '';
  const venue = venueNotes(ev, 'counter');
  // One fact per line, always in this order, never left out (owner's phone review): what, items, how many, date, ready-by time, venue.
  // Never the client's or event's name, the guest count or the client's approval (owner, 4.31.24)
  return `Namaste! New order:\n`
    + (ev.outsourced ? `Order: Full event catering\nMenu: ${items || '-'}\nQuantity: ${o.plates || '-'} guests\n`
       : o.head === OUT_HEAD ? `Order: Catering (part of the event)\nMenu: ${items || '-'}\nQuantity: ${o.plates || '-'} guests\n`
                     : `Counter: ${short(o.head)}\nItems: ${items || '-'}\nQuantity: ${o.plates || '-'} plates\n`)
    + `Date: ${fmtDate(o.date)}${meal ? ' (' + meal + ')' : ''}\nReady by: ${fmtTime(o.time) || '-'}\nVenue: ${placeOf(ev, true) || '-'}\n`
    + (venue ? `At the venue: ${venue}\n` : '')
    + (o.notes ? `Note: ${o.notes}\n` : '') + `\nPlease confirm. Thank you!`;
}

// Plates ordered below the vendor's minimum: a note why is then required
function orderBelowMinimum(ev) {
  const minimum = Math.floor(Number(qv('ord-min')) || 0);
  return !!ev && !noPlan(ev, qv('ord-head')) && minimum > 0 && (Number(qv('ord-plates')) || 0) < minimum;
}
/* Save order keeps it as prepared (nothing sent). Send on WhatsApp saves it first, then offers Send, which opens
   WhatsApp from that tap (a phone blocks a window opened after an await; full-event test #7). Only you mark it sent. */
async function sendOrder(mode = 'send') {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  renderOrdText();
  if (ordEdit && !ordEdit.text.trim()) { showFieldErrors({ 'ord-text': 'The message is empty: write it, or tap Use CaterDesk’s words – संदेश रिकामा' }); return; }
  if (ordEdit && ordEdit.base !== ordWords) { showFieldErrors({ 'ord-text': WORDS_STALE_ERR }); return; }
  const venId = qv('ord-ven');
  if (!venId) { showFieldErrors({ 'ord-ven': 'Choose a vendor – विक्रेता निवडा' }); return; }
  const ven = D.vendors.find(v => v.id === venId);
  const takeUp = Number(qv('ord-takeup')) || 0, minimum = Math.floor(Number(qv('ord-min')) || 0);
  if (!noPlan(ev, qv('ord-head')) && qv('ord-takeup') && !(takeUp > 0 && takeUp <= 100)) { showFieldErrors({ 'ord-takeup': 'Between 1 and 100 – १ ते १००' }); return; }
  // Plates: a whole number, 1 or more (the box's min is not checked when a script saves); a real delivery date
  const platesTxt = String(qv('ord-plates')).trim(), plates = Number(platesTxt), dd = qv('ord-date');
  if (!platesTxt || !Number.isInteger(plates) || plates < 1) { showFieldErrors({ 'ord-plates': 'Plates: a whole number, 1 or more – ताटांची संख्या' }); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dd) || localDay(new Date(dd + 'T00:00:00')) !== dd) { showFieldErrors({ 'ord-date': 'Choose the delivery date – दिनांक निवडा' }); return; }
  if (!/^\d{2}:\d{2}$/.test(qv('ord-time'))) { showFieldErrors({ 'ord-time-t': 'Ready by: type a time like 7:30 or 7:05 and tap AM or PM – वेळ लिहा' }); return; }
  const priceTxt = String(qv('ord-price')).trim(), price = Number(priceTxt);
  if (priceTxt && !(/^\d+(\.\d{1,2})?$/.test(priceTxt) && price < 1e9)) { showFieldErrors({ 'ord-price': 'Price: an amount in rupees, or leave it empty – किंमत' }); return; }
  const below = orderBelowMinimum(ev);
  if (below && !qv('ord-notes')) { showFieldErrors({ 'ord-notes': `Below the vendor minimum of ${minimum}: add a note why – कारण लिहा` }); return; }
  if (ordEdit && !await confirmEditedWords('order')) return;
  const id = qv('ord-id') || uid('OR');
  const old = (ev.orders || []).find(x => x.id === id);
  const phoneOk = mode === 'send' && !!phoneDigits(ven?.phone);
  // Saved first, sent second: the order is saved as 'prepared', and WhatsApp opens only for the saved order, from a
  // tap after the save (offerWhatsApp). Opening WhatsApp makes it 'opened', never 'sent': only you mark it sent, or
  // the vendor's confirmation moves it on. A menu-change warning stays until then.
  const status = !old || old.status === 'cancelled' ? 'prepared' : old.status;
  const o = { ...(old || {}), id, head: qv('ord-head'), venId, plates, date: qv('ord-date'), time: qv('ord-time'), forDate: forTarget(ev, qv('ord-svc')),
              notes: qv('ord-notes'), status, at: new Date().toISOString() };
  // The meal it is for, the approved menu it follows (only when the menu is unchanged since), the guests it is planned on
  if (qv('ord-svc')) o.svc = qv('ord-svc'); else delete o.svc;
  const ap = menuSinceApproved(ev); if (ap.last && !ap.count) o.menuVersion = ap.last.id; else delete o.menuVersion;
  const g = orderGuests(ev, o.head, o.svc); if (g.guests && !ev.outsourced) o.basis = { guests: g.guests, from: g.from }; else delete o.basis;
  // Keep every different message sent for this order (G-26); the latest version starts as opened/prepared
  const now = new Date().toISOString();
  const versioned = addOrderMessage(old?.messages, ordEdit ? nameFreeGreeting(ordEdit.text.trim()) : orderMessage(ev, o, ven, qv('ord-lang')), false, now);
  versioned.messages[versioned.messages.length - 1] = { ...versioned.messages.at(-1), lang: qv('ord-lang') || 'en' };
  o.messages = versioned.messages;
  // A new instruction is not yet sent or confirmed. An order from before message versions (no recorded messages) can't
  // be shown to be unchanged, so a resend of it is treated the same way.
  const unproven = old && !(old.messages || []).length;
  if ((versioned.changed || unproven) && old && ['sent', 'confirmed', 'opened'].includes(old.status)) o.status = 'prepared';
  if (below) o.belowMinimum = minimum; else delete o.belowMinimum;
  if (price > 0 && !ev.outsourced) o.price = money(price); else delete o.price;
  const sugg = noPlan(ev, o.head) ? null : counterSuggestion(orderGuests(ev, o.head, o.svc).guests, takeUp, minimum);
  if (sugg) o.suggested = sugg.proposed; else delete o.suggested;   // what the plan proposed; the order (plates) is yours
  const orders = old ? ev.orders.map(x => x.id === id ? o : x) : [...(ev.orders || []), o];
  const patch = { orders };
  if (!noPlan(ev, o.head) && (takeUp || minimum)) patch.counterPlan = { ...(ev.counterPlan || {}), [o.head]: { ...(takeUp ? { takeUp } : {}), ...(minimum ? { minimum } : {}) } };
  // A failed save opens nothing: the sheet stays open with what was typed, so trying again saves this same order
  let costNote = '';
  try { costNote = await commitOrder(ev, patch, o); } catch (e) { showToast(e.message || 'Could not save the order. Nothing was changed and nothing was sent.', 'error'); return; }
  await closeModals();
  refreshCurrent();
  if (mode === 'save') showToast(`Order saved, not sent.${costNote} Tap its status to send it on WhatsApp. – ऑर्डर जतन, पाठवली नाही`);
  else if (!phoneOk) showToast(`Order saved, not sent. ${ven?.name || 'This vendor'} has no phone number – add it to send on WhatsApp.`, 'error');
  else await offerWhatsApp(ev.id, 'orders', id, 'The order');
}

/* Vendor orders and purchases: saved first, then sent. WhatsApp opens from a tap on a record that is already saved
   (a phone blocks a window opened after an await), so a message can never go out for a record that failed to save.
   Opening WhatsApp moves 'prepared' to 'opened', never to 'sent'; a blocked window leaves it 'prepared'. */
function openWa(phone, text) {
  // 6.4.0 (owner): never a saved name after Namaste. A message kept from before still has one in its history; it goes without it.
  const w = window.open(`https://wa.me/${phone}?text=${encodeURIComponent(nameFreeGreeting(text))}`, '_blank');
  if (w) try { w.opener = null; } catch { /* another origin */ }
  return w ? 'wa' : 'blocked';
}
/* 6.6.2 (owner): every message to a vendor, contractor or client can be read and changed before WhatsApp opens. One
   sheet: the words CaterDesk wrote, editable; a note when they were changed; "Use CaterDesk’s words" puts them back.
   send: the Send tap opens WhatsApp inside that tap (a phone blocks it after a wait) and nothing is saved.
   save: for a message CaterDesk keeps (a guest-count request), the tap returns the words to be saved first; WhatsApp
   then opens from the next sheet, so a failed save opens nothing. Returns 'wa' / 'blocked' (send), the words (save),
   'empty', or null when closed. share: a document (quote, menu, function sheet, closing report) goes to the phone's share
   list where there is one ('shared'), else to WhatsApp. Changing the words changes only what is sent, never the saved record. */
function composeWa({ title, text, phone = '', mode = 'send', label, note = '', share = '', langs = MSG_LANGS }) {
  // text: the words, or (6.8.5) a function giving them in a language, which adds the language choice above them
  const by = typeof text === 'function' ? text : null;
  if (by) { const l = msgLang(); text = by(langs.some(([k]) => k === l) ? l : 'en'); }
  const html = (by ? `<div class="field" style="margin:var(--s3) 0 0"><label for="wa-lang">${tr('Message language', 'संदेशाची भाषा')}</label><select id="wa-lang">${langs.map(([k, l]) => `<option value="${k}"${k === msgLang() ? ' selected' : ''}>${l}</option>`).join('')}</select></div>` : '') + (note ? `<p class="meta" style="white-space:pre-line;margin:0">${esc(note)}</p>` : '') + `<div class="field" style="margin:var(--s3) 0 0;white-space:normal"><label for="wa-words">${tr('Message – you can change the words', 'संदेश – शब्द बदलू शकता')}</label>`
    + `<textarea id="wa-words" rows="9" style="white-space:pre-wrap">${esc(text)}</textarea></div>`
    + `<div class="meta" id="wa-edited" hidden style="white-space:normal;margin-top:var(--s2)"><span>${tr('You changed the words: check names, numbers, dates and times before sending.', 'तुम्ही शब्द बदलले: नावे, आकडे, दिनांक व वेळ तपासा.')}</span> `
    + `<button type="button" class="btn-sm" id="wa-reset">${tr('Use CaterDesk’s words', 'CaterDesk चे शब्द वापरा')}</button></div>`;
  const words = () => { const v = q('wa-words')?.value || ''; return v === text ? text : v.trim(); };   // unchanged: exactly what CaterDesk wrote
  const out = askSheet({ title, html, cancel: 'Cancel – रद्द करा',
    actions: [mode === 'save'
      ? { label: label || 'Save – जतन', style: 'btn-primary', run: () => words() || 'empty' }
      : { label: label || 'Send on WhatsApp – पाठवा', style: 'btn-wa', run: () => { const w = words(); if (!w) return 'empty'; composeWa.last = nameFreeGreeting(w);
          if (share && navigator.share) { navigator.share({ title: share, text: w }).catch(() => {}); return 'shared'; }   // inside the tap
          return openWa(phone, w); } }] });
  const box = q('wa-words'), hint = q('wa-edited');
  box.addEventListener('input', () => { hint.hidden = box.value === text; });
  if (by) { if (!langs.some(([k]) => k === msgLang())) q('wa-lang').value = 'en';
    q('wa-lang').addEventListener('change', e => { writePref('ffv2_msglang', e.target.value); text = by(e.target.value); box.value = text; hint.hidden = true; }); }
  q('wa-reset').addEventListener('click', () => { box.value = text; hint.hidden = true; box.focus(); });
  return out.then(r => { if (r === 'empty') showToast('The message is empty: nothing was sent. – संदेश रिकामा', 'error'); return r; });
}
// A WhatsApp link with words (dues, receipts, reminders, rate questions): the words are checked in the sheet first
function composeFromLink(href, title = 'Check the message – संदेश तपासा') {
  let u; try { u = new URL(href); } catch { return false; }
  if (u.hostname !== 'wa.me' || !u.searchParams.get('text')) return false;
  composeWa({ title, text: MSG_BY.get(u.href) || u.searchParams.get('text'), phone: u.pathname.replace(/\D/g, '') });
  return true;
}
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href^="https://wa.me/"]'); if (!a || e.defaultPrevented) return;
  if (composeFromLink(a.href)) { e.preventDefault(); e.stopPropagation(); }
}, true);
async function offerWhatsApp(evId, list, recId, what) {
  const ev = D.events.find(e => e.id === evId), r = ev?.[list]?.find(x => x.id === recId);
  const ven = D.vendors.find(v => v.id === r?.venId), phone = phoneDigits(ven?.phone);
  if (!r?.messages?.length || !phone) return;
  const res = await askSheet({ title: 'Saved – now send it – जतन, आता पाठवा',
    message: `${what} is saved in CaterDesk as not sent yet. Tap Send to open it in WhatsApp for ${ven.name}. It counts as sent only when you mark it sent.`,
    actions: [{ label: 'Send on WhatsApp – पाठवा', style: 'btn-wa', run: () => openWa(phone, r.messages.at(-1).text) }],
    cancel: 'Later – नंतर' });
  await waOpened(evId, list, recId, res);
}
async function waOpened(evId, list, recId, res) {
  if (res === 'blocked') { showToast('WhatsApp did not open. It is saved as not sent: tap its status to try again. – व्हॉट्सॲप उघडले नाही', 'error'); return; }
  if (res !== 'wa') return;
  const ev = D.events.find(e => e.id === evId), r = ev?.[list]?.find(x => x.id === recId);
  if (r?.status !== 'prepared') return;
  const at = new Date().toISOString();
  try { await patchEvent(evId, { [list]: ev[list].map(x => x.id === recId || (r.grp && x.grp === r.grp && x.status === 'prepared') ? { ...x, status: 'opened', openedAt: at, messages: markOrderMessage(x.messages, 'opened', at) } : x) }); }
  catch (e) { showToast(e.message || 'WhatsApp opened, but its status could not be saved. Mark it sent once it has gone.', 'error'); }
  refreshCurrent();
}

async function orderAction(orderId) {
  const ev = D.events.find(e => e.id === curRef); const o = ev?.orders?.find(x => x.id === orderId); if (!o) return;
  const ven = D.vendors.find(v => v.id === o.venId);
  const all = eventServices(ev).services, s = o.svc ? all.find(x => x.id === o.svc) : null;
  const next = await askSheet({
    title: `${headName(o.head)}${s ? ` · ${svcLabel(ev, s, all)}` : ''} · ${ven?.name || ''} – ${ORDER_STATUS[o.status].en}`,
    message: orderSteps(o),
    actions: [
      // Not sent yet: open the saved message in WhatsApp inside this tap (a phone blocks it after an await)
      ...(['prepared', 'opened'].includes(o.status) && !o.menuChanged && o.messages?.length && phoneDigits(ven?.phone)
        ? [{ label: 'Send on WhatsApp – पाठवा', style: 'btn-wa', run: () => openWa(phoneDigits(ven.phone), o.messages.at(-1).text) }] : []),
      ...(['prepared', 'opened'].includes(o.status) || o.menuChanged ? [{ label: 'I have sent it – पाठवले', value: 'sent', style: 'btn-secondary' }] : []),
      ...(['prepared', 'opened', 'sent'].includes(o.status) || o.menuChanged ? [{ label: 'Vendor confirmed – पक्के', value: 'confirmed', style: 'btn-secondary' }] : []),
      ...(o.status !== 'delivered' ? [{ label: 'Delivered · record bill – आले, बिल नोंदवा', value: 'delivered', style: 'btn-primary' }] : []),
      ...(['opened', 'sent'].includes(o.status) && !o.menuChanged ? [{ label: 'Remind to confirm – आठवण द्या', value: 'remind', style: 'btn-secondary' }] : []),
      { label: 'Edit / send again – बदला', value: 'edit', style: 'btn-secondary' },
      ...((o.messages || []).length ? [{ label: `Message history (${o.messages.length}) – संदेशांचा इतिहास`, value: 'history', style: 'btn-secondary' }] : []),
      ...(o.status === 'delivered' && !orderBillOf(o) ? [{ label: 'Record / link its bill – बिल नोंदवा', value: 'bill', style: 'btn-primary' }] : []),
      ...(o.status !== 'delivered' ? [{ label: 'Cancel order – रद्द', value: 'cancelled', style: 'btn-danger' }] : [])
    ]
  });
  if (!next) return;
  if (next === 'edit') { openOrderModal({ orderId }); return; }
  if (next === 'wa' || next === 'blocked') { await waOpened(ev.id, 'orders', orderId, next); return; }   // opened is still not sent
  if (next === 'remind') { await remindOrder(ev.id, orderId); return; }
  if (next === 'bill') { orderBill(ev, o); return; }
  if (next === 'history') {
    const MSG = { prepared: 'Not sent yet', opened: 'WhatsApp opened (not confirmed sent)', sent: 'Sent (you confirmed)', confirmed: 'Vendor confirmed' };
    await askSheet({ title: `${headName(o.head)} · messages – संदेश`,
      message: [...o.messages].reverse().map(m => `Version ${m.v} · ${fmtDate(localDay(m.at))} ${localTime(m.at)} · ${MSG[m.status]}\n${m.text}`).join('\n\n— — —\n\n'), actions: [] });
    return;
  }
  // Marking it sent or vendor-confirmed is what clears a menu-change warning (the latest menu went out)
  await setOrderStatus(ev, orderId, next);
  refreshCurrent();
  if (next !== 'delivered') return;
  // Outsourced: their charge was recorded when the event was booked; don't count it twice
  if (ev.outsourced && D.expenses.some(x => x.evId === ev.id && x.venId === o.venId)) { showToast('Done. Their charge is already recorded for this event.'); return; }
  orderBill(D.events.find(e => e.id === ev.id) || ev, o);
}

// The bill recorded for an order (an expense carrying `order: id`). The order's own price is not a bill (audit F-01).
const orderBillOf = o => D.expenses.find(x => billOrderIds(x).includes(o.id)) || null;
/* Bills this order's vendor already has on the event that could be its bill (5.1.1, F-COM-01): not linked to anything,
   or linked to another order of the same vendor (one combined bill for several orders). Never an order's price, a
   purchase's bill or a draft. Unlinked ones first. */
const linkableBills = (ev, o) => D.expenses.filter(x => x.evId === ev.id && x.venId && x.venId === o.venId && !x.draft && !x.fromOrder && !x.purchase && !billOrderIds(x).includes(o.id))
  .sort((a, b) => !!a.order - !!b.order);
/* An order's price (owner, 4.31.24): an order with a price is saved as an expense to pay its vendor, linked to the order
   and marked as the order's price (`fromOrder`), so the event's costs and the vendor's dues show it before the bill
   comes. It is an estimate, not a bill: the order still reads "bill not in" and the event cannot be closed on it.
   Saving it in the expense sheet (Record its bill) confirms it as the vendor's bill; from then on, and whenever it has
   a bill photo or is marked paid, the order never changes or removes it. The order and its price are written in one
   step, so one is never saved without the other (independent audit of #102, F-01 to F-03). */
const orderPriceOf = o => D.expenses.find(x => x.order === o.id && x.fromOrder && !(x.billIds || []).length && x.pay !== 'paid' && !x.billNo) || null;
function orderCostChanges(ev, o) {
  const est = orderPriceOf(o);
  if (D.expenses.some(x => (x.order === o.id && x.id !== est?.id) || billOrderIds(x).includes(o.id))) return { changes: [], note: '' };   // its bill is in: the bill decides
  const want = o.status !== 'cancelled' && o.price > 0 && !ev.outsourced;
  if (!want) return est ? { changes: [{ store: 'expenses', id: est.id, expected: est }], note: ' Its price was removed from the expenses.' }
    : { changes: [], note: o.status === 'cancelled' || ev.outsourced ? '' : ' No price yet: the cost is added when you record its bill.' };
  const { _rev, ...base } = est || {};
  const record = { ...base, id: est?.id || uid('EX'), evId: ev.id, cat: 'Live Counter', head: o.head, amt: money(o.price),
    date: est?.date || o.date, pay: 'credit', mode: '', venId: o.venId, dueDate: est?.dueDate || '', billIds: [],
    order: o.id, fromOrder: true, notes: `Price on the order: ${o.plates} plates (not the bill yet)` };
  if (est && ['amt', 'venId', 'head', 'notes'].every(k => est[k] === record[k])) return { changes: [], note: '' };
  return { changes: [{ store: 'expenses', record, expected: est || null }],
    note: ` ${fmtCurrency(o.price)} saved as an expense to pay ${D.vendors.find(v => v.id === o.venId)?.name || 'the vendor'}.` };
}
// The event with its changed order, and that order's price, in one database step (nothing half-saved)
async function commitOrder(ev, patch, o) {
  const record = keepForDates(ev, keepPaidMilestones(ev, syncServices({ ...ev, ...patch }), D.cPays));
  const { changes, note } = orderCostChanges(record, o);
  await commitChanges([{ store: 'events', record, expected: ev }, ...changes], { check: true, extraStores: ['vendors'] });
  if (changes.length) await loadAll(); else D.events = D.events.map(e => e.id === ev.id ? record : e);
  return note;
}
/* Delivered: the vendor's actual bill. If a bill from this vendor is already on the event (entered from the bill
   itself, or a shared bill), link it instead of recording it again (G-23); otherwise record it, linked. */
/* A bill already on the event is never taken as the order's bill on its own (5.1.1, F-COM-01): the owner picks it.
   A bill linked to another order of the same vendor can be linked to this one too (one combined bill for several
   orders); it is still counted once. If the order has a price saved as an expense, linking a bill removes that price
   in the same step, so the cost is not counted twice. */
async function orderBill(ev, o) {
  if (orderBillOf(o)) { showToast('Its bill is already recorded – बिल आधीच नोंदवले'); return; }
  const priced = D.expenses.find(x => x.order === o.id && x.fromOrder);
  const ven = D.vendors.find(v => v.id === o.venId);
  const open = linkableBills(ev, o).slice(0, 4);
  const usePrice = () => { openExpModal(priced); showToast('This is the order\'s price. Change it to the bill amount if it differs; saving it records it as the vendor\'s bill – बिल म्हणून जतन'); };
  if (!open.length) { if (priced) usePrice(); else openExpModal({ prefill: { evId: ev.id, cat: ev.outsourced || o.head === OUT_HEAD ? 'Operations' : 'Live Counter', head: o.head, venId: o.venId, order: o.id } }); return; }
  const orderName = id => short((ev.orders || []).find(x => x.id === id)?.head) || 'another order';
  const pick = await askSheet({ title: 'Which bill is it? – कोणते बिल?',
    message: `${ven?.name || 'This vendor'} already has ${open.length === 1 ? 'a bill' : 'bills'} on this event. If this delivery's bill is one of these (one bill can cover several orders), link it so it is not counted twice.`
      + (priced ? ` Linking a bill removes this order's price (${fmtCurrency(priced.amt)}) from the expenses.` : ''),
    actions: [...open.map(x => ({ label: `Link: ${short(x.head || x.cat)} · ${fmtCurrency(x.split?.total ?? x.amt)} · ${fmtDate(x.date)}${x.order ? ` · also for ${orderName(x.order)}` : ''}`, value: x.id, style: 'btn-primary' })),
      priced ? { label: 'Use the order\'s price as the bill – किंमत हेच बिल', value: 'price', style: 'btn-secondary' } : { label: 'No, record a new bill – नवीन बिल', value: 'new', style: 'btn-secondary' }] });
  if (!pick) return;
  if (pick === 'price') { usePrice(); return; }
  if (pick === 'new') { openExpModal({ prefill: { evId: ev.id, cat: ev.outsourced || o.head === OUT_HEAD ? 'Operations' : 'Live Counter', head: o.head, venId: o.venId, order: o.id } }); return; }
  const x = D.expenses.find(e => e.id === pick); if (!x) return;
  const { _rev, ...rec } = x;
  const record = rec.order ? { ...rec, alsoOrders: [...(rec.alsoOrders || []), o.id] } : { ...rec, order: o.id };
  const est = priced && orderPriceOf(o);
  if (priced && !est) { showToast('This order\'s price has a bill photo or a payment: open it from the expenses first – आधी खर्च उघडा'); return; }
  await commitChanges([{ store: 'expenses', record, expected: x }, ...(est ? [{ store: 'expenses', id: est.id, expected: est }] : [])], { check: true, extraStores: ['events', 'vendors'] });
  await loadAll(); refreshCurrent();
  showToast(est ? 'Bill linked to the order; its price was removed from the expenses – बिल ऑर्डरला जोडले' : 'Bill linked to the order – बिल ऑर्डरला जोडले');
}

async function cancelOrderFromSheet() {
  const id = qv('ord-id'); const ev = D.events.find(e => e.id === curRef); if (!ev || !id) return;
  const orders = ev.orders.map(x => x.id === id ? { ...x, status: 'cancelled' } : x);
  await commitOrder(ev, { orders }, orders.find(x => x.id === id));
  closeModals(); refreshCurrent();
}

// Home: orders due today or tomorrow that haven't arrived yet
/* Home: deliveries today and tomorrow, and every order not yet confirmed by its vendor for the next 2 days, with a
   one-tap reminder (WhatsApp opens with the order details; you send it) and Confirmed for when the vendor replies */
const UNCONFIRMED = ['prepared', 'opened', 'sent'];
function deliveriesCard() {
  const t = today(), tm = addDays(t, 1), t2 = addDays(t, 2);
  const due = D.events.flatMap(ev => (ev.orders || []).filter(o => ACTIVE_ORDER.includes(o.status)
      && (o.date === t || o.date === tm || (UNCONFIRMED.includes(o.status) && o.date === t2))).map(o => ({ ev, o })))
    .sort((a, b) => (a.o.date + (a.o.time || '')).localeCompare(b.o.date + (b.o.time || '')));
  if (!due.length) return '';
  const open = due.filter(({ o }) => UNCONFIRMED.includes(o.status)).length;
  const when = d => d === t ? tr('Today', 'आज') : d === tm ? tr('Tomorrow', 'उद्या') : esc(fmtDate(d));
  return `
    <div class="sec"><span class="sec-title">Deliveries – पुरवठा</span><span class="meta">${due.length}${open ? tr(` · ${open} to confirm`, ` · ${open} पक्की करायची`) : ''}</span></div>
    <div class="card list" id="deliveries">${due.map(({ ev, o }) => {
      const ven = D.vendors.find(v => v.id === o.venId), st = ORDER_STATUS[o.status], pending = UNCONFIRMED.includes(o.status), last = (o.reminded || []).at(-1);
      return `<div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(ev.id)}">
        <div class="row-ic">${icon('truck', 18)}</div>
        <div class="row-body"><div class="title-sm trunc">${when(o.date)}${o.time ? ' ' + esc(o.time) : ''} · <span data-nl>${esc(ven?.name || '')}</span></div>
          <div class="meta trunc">${esc(headName(o.head))} · ${o.plates || ''} ${tr('plates', 'ताट')} · <span data-nl>${esc(ev.name)}</span></div></div>
        <span class="chip ${st.tone}">${tr(st.en, st.mr)}</span>
      </div>${pending ? `<div class="dl-acts" data-order="${esc(o.id)}">
        ${o.status === 'prepared' || o.menuChanged
          ? `<button type="button" class="btn-sm" data-action="order-status" data-id="${esc(o.id)}" data-ev="${esc(ev.id)}">${icon('message', 16)}${tr(o.menuChanged ? 'Send new menu' : 'Send order', o.menuChanged ? 'नवा मेनू पाठवा' : 'ऑर्डर पाठवा')}</button>`
          : `<button type="button" class="btn-sm" data-action="order-remind" data-id="${esc(o.id)}" data-ev="${esc(ev.id)}">${icon('message', 16)}${tr('Remind', 'आठवण')}</button>`}
        <button type="button" class="btn-sm" data-action="order-confirm" data-id="${esc(o.id)}" data-ev="${esc(ev.id)}">${icon('check', 16)}${tr('Confirmed', 'पक्के')}</button>
        ${last ? `<span class="meta">${tr(`Reminded ${fmtDate(localDay(last))} ${localTime(last)}`, `आठवण ${fmtDate(localDay(last))}`)}</span>` : ''}
      </div>` : ''}`;
    }).join('')}</div>`;
}
// The reminder: the same order details, asking the vendor to confirm (WhatsApp opens; nothing is sent by the app)
function reminderMessage(ev, o, ven) {
  const all = eventServices(ev).services, s = o.svc ? all.find(x => x.id === o.svc) : null;
  const meal = s ? svcLabel(ev, s, all) : ev.meals?.length ? mealLabel(ev) : '', items = orderItems(ev, o).join(', ');
  // The same fixed lines as the order itself (owner's rule, 4.31.23): what, items, quantity, date, ready-by time, venue
  return `Namaste! A reminder for this order:\n`
    + (ev.outsourced ? `Order: Full event catering\nMenu: ${items || '-'}\nQuantity: ${o.plates || '-'} guests\n`
       : o.head === OUT_HEAD ? `Order: Catering (part of the event)\nMenu: ${items || '-'}\nQuantity: ${o.plates || '-'} guests\n`
                     : `Counter: ${short(o.head)}\nItems: ${items || '-'}\nQuantity: ${o.plates || '-'} plates\n`)
    + `Date: ${fmtDate(o.date)}${meal ? ' (' + meal + ')' : ''}\nReady by: ${fmtTime(o.time) || '-'}\nVenue: ${placeOf(ev, true) || '-'}\n`
    + `\nPlease confirm everything is on track. Thank you!`;
}
async function remindOrder(evId, orderId) {
  const ev = D.events.find(e => e.id === evId), o = ev?.orders?.find(x => x.id === orderId); if (!o) return;
  const ven = D.vendors.find(v => v.id === o.venId), phone = phoneDigits(ven?.phone);
  if (!phone) { showToast(`${ven?.name || 'This vendor'} has no phone number – add it to send a reminder on WhatsApp.`, 'error'); return; }
  const r = await composeWa({ title: 'Reminder – आठवण', text: reminderMessage(ev, o, ven), phone });
  if (r === 'blocked') showToast('WhatsApp did not open. Try again. – व्हॉट्सॲप उघडले नाही', 'error');
  if (r !== 'wa') return;   // only a reminder that went to WhatsApp is noted
  await patchEvent(ev.id, { orders: ev.orders.map(x => x.id === orderId ? { ...x, reminded: [...(x.reminded || []), new Date().toISOString()].slice(-20) } : x) });
  showToast(`WhatsApp opened with a reminder for ${ven.name}. Tap Confirmed when they reply – उत्तर आल्यावर पक्के करा`);
  refreshCurrent();
}
// Vendor confirmed: the same step as in the order's status sheet (it also clears a menu-change warning)
async function setOrderStatus(ev, orderId, next) {
  if (next === 'cancelled') { const orders = ev.orders.map(x => x.id === orderId ? { ...x, status: 'cancelled' } : x); await commitOrder(ev, { orders }, orders.find(x => x.id === orderId)); return; }
  await patchEvent(ev.id, { orders: ev.orders.map(x => { if (x.id !== orderId) return x; const y = { ...x, status: next };
    if (['sent', 'confirmed'].includes(next)) { delete y.menuChanged; if (y.messages?.length) y.messages = markOrderMessage(y.messages, next, new Date().toISOString()); }
    return y; }) });
}
async function confirmOrder(evId, orderId) {
  const ev = D.events.find(e => e.id === evId), o = ev?.orders?.find(x => x.id === orderId); if (!o) return;
  await setOrderStatus(ev, orderId, 'confirmed');
  showToast(`${D.vendors.find(v => v.id === o.venId)?.name || 'Vendor'} confirmed – पक्के`);
  refreshCurrent();
}

// Quiet comparison, per category, of this event's cost per plate with the usual for its menu/type
// Costing reminders from the venue logistics (prompts only; nothing is added by itself)
function logisticsCard(ev) {
  const list = logisticsPrompts(ev, D.expenses);
  if (!list.length) return '';
  return `<div class="sec"><span class="sec-title">Venue costs to check – ठिकाणाचा खर्च</span></div>
    <div class="card list" id="logi-card">${list.map((p, i) => `<div class="row" style="min-height:52px">
      <div class="row-ic">${icon(p.recorded ? 'check' : 'alert', 18)}</div>
      <div class="row-body"><div class="title-sm">${tr(p.en, p.mr)}</div><div class="meta">${p.recorded ? tr('Recorded', 'नोंदवले') : tr('Not recorded yet', 'अजून नोंदवले नाही')}</div></div>
      ${p.recorded ? '' : `<button type="button" class="btn-sm" data-action="logi-add" data-id="${i}">${icon('plus', 16)}${tr('Cost', 'खर्च')}</button>`}
    </div>`).join('')}</div>`;
}

/* ── FINAL SETTLEMENT (spec §6.7, G-35) ── */
// Event page: once the event is over, what is settled and what is still owed or disputed
function settleLine(ev) {
  const st = settlementStatus(ev, D.cPays);
  if (!settleDue(ev)) return '';
  const lines = [
    ...st.adjustments.map(c => `${SETTLE_KINDS[c.kind][0]} ${fmtCurrency(c.from - c.to)} · <span data-nl>${esc(c.reason)}</span>`),
    ...(st.disputed ? [`<span class="due">${tr(`Disputed ${fmtCurrency(st.disputed)}`, `वादग्रस्त ${fmtCurrency(st.disputed)}`)}</span> · <span data-nl>${esc(ev.dispute.reason)}</span>`] : []),
    ...(st.over ? [`<span class="due">${tr(`Received ${fmtCurrency(st.over)} more than the bill`, `बिलापेक्षा ${fmtCurrency(st.over)} जास्त मिळाले`)}</span>`] : []),
    ...(st.taxReview ? [`<span class="due">${tr('Tax / invoice review needed (ask your accountant)', 'कर / बिल तपासणी आवश्यक')}</span>`] : [])];
  return `<div style="margin-top:var(--s3)" id="settle-line">${lines.map(l => `<div class="meta">${l}</div>`).join('')}</div>`;
}
const settleDue = ev => { if (!billSet(ev)) return false; const st = settlementStatus(ev, D.cPays); return (ev.date <= today() || st.adjustments.length) && !!(st.outstanding || st.over || st.adjustments.length); };
// The event's tools in one wrapping row of equal buttons (each opens its own sheet)
function eventTools(ev) {
  const b = (action, ic, en, mr) => `<button type="button" class="btn-sm" data-action="${action}">${icon(ic, 16)}${tr(en, mr)}</button>`;
  return `<div id="ev-tools"><div class="tool-row">
    ${b('quote-open', 'receipt', 'Quote', 'दरपत्रक')}
    ${b('fs-open', 'clipboard', 'Function sheet', 'फंक्शन शीट')}
    ${billSet(ev) ? b('bill-open', 'receipt', ev.date > today() ? 'Bill for client' : 'Final bill', 'ग्राहकाचे बिल') : ''}
    ${settleDue(ev) ? b('settle-open', 'check', 'Final settlement', 'अंतिम हिशोब') : ''}</div>
    ${fold('tools', tr('More', 'आणखी'), '', `<div class="tool-row">
    ${paymentSchedule(ev, D.cPays).scheduled ? '' : b('plan-edit', 'calendar', 'Payment plan', 'हप्ते ठरवा')}
    ${b('count-open', 'users', 'Guest count', 'पाहुणे मोजणी')}
    ${b('close-open', 'chart', 'Closing report', 'हिशोब अहवाल')}</div>`, 'fold-flat')}
  </div>`;
}

/* ── QUOTATIONS (spec §6.1, §6.5–6.6) ── */
// Event page: one line on where the quote stands
function quoteLine(ev) {
  const sent = (ev.quotes || []).filter(x => x.status !== 'draft'); if (!sent.length) return '';
  const accepted = acceptedQuote(ev);
  const latest = accepted ? [accepted, ...sent.filter(x => x.status === 'sent' && x.v > accepted.v).slice(-1)] : quoteOptions(ev).map(o => sent.filter(x => quoteOption(x) === o).at(-1)).filter(Boolean);
  const many = quoteOptions(ev).length > 1;
  return `<div class="meta" style="margin-top:var(--s2)" id="quote-line">${latest.map(q => { const st = QUOTE_STATUS[q.status], name = esc(`${many ? `Option ${quoteOption(q)} ` : ''}v${q.v}`);
    return tr(`Quote ${name} · ${st[0]} · ${fmtCurrency(quoteTotal(q).total)} before tax`, `दरपत्रक ${name} · ${st[1]} · ${fmtCurrency(quoteTotal(q).total)}`); }).join('<br>')}</div>`;
}
let quoteView = null, quoteDraft = null;   // the version on screen; the working copy of a draft
function openQuote() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const qs = ev.quotes || [];
  const draft = qs.find(q => q.status === 'draft');
  if (draft) { quoteDraft = structuredClone(draft); quoteView = draft.v; }
  else if (qs.length) { quoteDraft = null; quoteView = qs.at(-1).v; }
  else { quoteDraft = nextQuoteDraft(ev); quoteView = quoteDraft.v; }
  renderQuote(); openSheet('quote-modal');
}
const renderQuoteFit = () => { renderQuote(); requestAnimationFrame(() => fitSelects(q('quote-modal'))); };
/* 6.2.0: a quote item can be charged per piece (300 bags × ₹40) or as one amount. In the editor the ₹ box is the rate
   when a quantity is given, else the amount; the amount is always worked out in whole paise (the same as client extras). */
const itemQtyText = l => `${Number(l.qty)}${l.unit ? ' ' + l.unit : ''} × ${fmtCurrency(l.rate)}`;
const hasQty = l => l.qty !== undefined && l.qty !== null && String(l.qty).trim() !== '' && Number(l.qty) > 0;
// With a quantity the ₹ box is the rate (data-k="rate") and the amount is worked out; without one it is the amount (data-k="amt")
function normItem(l, typed) {
  if (l.kind !== 'item') return l;
  if (typed === 'qty') { if (hasQty(l) && l.rate === undefined) l.rate = l.amt; if (!hasQty(l) && l.rate !== undefined) { l.amt = l.rate; delete l.rate; } }
  if (hasQty(l)) l.amt = l.rate === '' || l.rate == null ? '' : extraAmountP({ charge: 'piece', qty: Number(l.qty), rate: Number(l.rate) }) / 100;
  return l;
}
// What the client sees: no costs or margins; per-plate rates (and an item's quantity × rate) only if chosen
function quoteText(ev, q) {
  const opt = quoteOptions({ quotes: [...(ev.quotes || []), q] }).length > 1 ? `Option ${quoteOption(q)}, ` : '';
  const t = quoteTotal(q), L = [`Quotation (${opt}version ${q.v}) – ${quoteEvent(ev, q).name}`, `${fmtDate(quoteEvent(ev, q).date)}${quoteEvent(ev, q).venue ? ' · ' + quoteEvent(ev, q).venue : ''}`, ''];
  for (const l of t.lines) {
    // Rates hidden: each line shows its amount only (no guest count or per-plate rate)
    const mealName = l.kind === 'meal' ? qMealName(l) + (l.menu && quoteMenu(q, l.menu) ? ` (${quoteMenu(q, l.menu).name} menu)` : '') : '';
    // With a menu annexure the dishes come from it alone (the approved event menu), never also from the library menu
    const dishes = l.kind === 'meal' && q.showItems && l.menu && !q.annex ? (quoteMenu(q, l.menu)?.items || []) : [];
    if (l.kind === 'meal') L.push(q.showRates !== false ? `${mealName}: ${l.guests} guests × ${fmtCurrency(l.rate)} = ${fmtCurrency(l.total)}` : `${mealName}: ${fmtCurrency(l.total)}`);
    else if (l.kind === 'item') L.push(q.showRates !== false && l.qty ? `${l.label}: ${itemQtyText(l)} = ${fmtCurrency(l.amt)}` : `${l.label}: ${fmtCurrency(l.amt)}`);
    else L.push(`${l.label}: −${fmtCurrency(l.amt)}`);
    for (const d of dishes) L.push(`  • ${d}`);
  }
  if (t.gstP) L.push('', `Subtotal: ${fmtCurrency(t.total)}`, `GST @ ${q.gst.rate}% on ${fmtCurrency(q.gst.taxable)}: ${fmtCurrency(t.gst)}`, `Total: ${fmtCurrency(t.grand)}`);
  else L.push('', `Total: ${fmtCurrency(t.total)} (before any applicable GST)`);
  if (q.terms?.trim()) L.push('', q.terms.trim());
  const annex = q.annex ? q.snap?.annex || clientMenu(ev, q.annex) : null;
  if (annex) L.push('', '— Menu —', clientMenuText(annex));
  return L.join('\n');
}
function renderQuote() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const qs = ev.quotes || [];
  const all = quoteDraft && !qs.some(q => q.v === quoteDraft.v) ? [...qs, quoteDraft] : qs;
  const many = quoteOptions({ quotes: all }).length > 1;
  q('quote-versions').innerHTML = all.map(x => { const st = QUOTE_STATUS[x.status], sup = x.status === 'sent' ? quoteSuperseded({ quotes: all }, x) : x.status === 'accepted' && x.v !== acceptedQuote(ev)?.v;
    return `<button type="button" class="f-chip" data-qv="${x.v}" aria-pressed="${x.v === quoteView}">${many ? quoteOption(x) + ' · ' : ''}v${x.v} · ${sup === 'notchosen' ? tr('Not chosen', 'निवडले नाही') : sup ? tr('Replaced', 'बदलले') : tr(st[0], st[1])}</button>`; }).join('')
    + (all.some(x => x.status === 'draft') ? '' : `<button type="button" class="f-chip" data-action="quote-new">+ ${all.some(x => x.status === 'accepted') ? tr('Change this quote', 'दरपत्रक बदला') : tr('New version', 'नवीन आवृत्ती')}</button>${all.some(x => x.status === 'accepted') ? '' : `<button type="button" class="f-chip" data-action="quote-option">+ ${tr('Another option', 'दुसरा पर्याय')}</button>`}`);
  const cur = quoteDraft && quoteDraft.v === quoteView ? quoteDraft : qs.find(x => x.v === quoteView);
  if (!cur) { q('quote-body').innerHTML = ''; return; }
  const t = quoteTotal(cur);
  if (cur.status === 'draft') {
    const mealOpts = sel => Object.entries(MEALS).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${v}</option>`).join('');
    q('quote-body').innerHTML = `
      ${cur.lines.some(l => l.kind === 'meal') ? `<div class="q-head" aria-hidden="true"><span>${tr('Meal', 'जेवण')}</span><span>${tr('Guests', 'पाहुणे')}</span><span>${tr('₹ / plate', '₹ / ताट')}</span><span></span></div>` : ''}
      <div id="quote-lines">${cur.lines.map((l, i) => `${l.kind === 'item' && cur.lines.findIndex(x => x.kind === 'item') === i ? `<div class="q-head q-items" aria-hidden="true"><span>${tr('Item', 'बाब')}</span><span>${tr('Qty', 'नग')}</span><span>${tr('₹ / amount', '₹ / रक्कम')}</span><span></span></div>` : ''}<div class="q-line${l.kind === 'discount' ? ' discount' : ''}" data-ql="${i}">
        ${l.kind === 'discount' ? `<div class="q-tag">${tr('Discount (taken off the total)', 'सवलत (एकूणमधून वजा)')}</div>` : ''}
        ${l.kind === 'meal'
          ? `<div class="field" style="margin:0">${l.svc ? `<div class="q-svc" data-q-svc="${esc(l.svc)}">${esc(qMealName(l))}</div>` : `<select data-k="meal" aria-label="Meal">${mealOpts(l.meal)}</select>`}</div>
             <div class="field" style="margin:0"><input type="number" data-k="guests" min="1" inputmode="numeric" placeholder="Guests" aria-label="Guests" value="${l.guests ?? ''}"></div>
             <div class="field" style="margin:0"><input type="number" data-k="rate" min="0" inputmode="decimal" placeholder="₹ / plate" aria-label="Rate per plate" value="${l.rate ?? ''}"></div>`
          : l.kind === 'item'
          ? `<div class="field" style="margin:0"><input type="text" data-k="label" maxlength="200" placeholder="Item, e.g. Thamboolam" aria-label="Item" value="${esc(l.label || '')}"></div>
             <div class="field" style="margin:0"><input type="number" data-k="qty" min="0" step="any" inputmode="decimal" placeholder="Qty" aria-label="Quantity (optional)" value="${l.qty ?? ''}"></div>
             <div class="field" style="margin:0"><input type="number" data-k="${hasQty(l) ? 'rate' : 'amt'}" min="0" inputmode="decimal" placeholder="${hasQty(l) ? '₹ each' : '₹ amount'}" aria-label="${hasQty(l) ? 'Rate each' : 'Amount'}" value="${hasQty(l) ? l.rate ?? '' : l.amt ?? ''}"></div>`
          : `<div class="field" style="margin:0"><input type="text" data-k="label" maxlength="200" placeholder="Reason, e.g. loyal client" aria-label="Discount reason" value="${esc(l.label || '')}"></div>
             <div class="field" style="margin:0;grid-column:span 2"><input type="number" data-k="amt" min="0" inputmode="decimal" placeholder="− ₹ amount" aria-label="Amount" value="${l.amt ?? ''}"></div>`}
        <button type="button" class="icon-btn" data-ql-del="${i}" aria-label="Remove line">${icon('x', 16)}</button></div>`).join('')}</div>
      ${cur.gst ? `<div class="q-head q-gst-head" aria-hidden="true"><span>${tr('GST charged on ₹', 'जीएसटी रकमेवर ₹')}</span><span>${tr('Rate %', 'दर %')}</span><span style="text-align:right">${tr('GST', 'जीएसटी')}</span><span></span></div>
      <div class="q-line" id="quote-gst">
        <div class="field" style="margin:0"><input type="number" data-g="taxable" min="0" inputmode="decimal" placeholder="₹" aria-label="Amount GST is charged on" value="${cur.gst.taxable ?? ''}"></div>
        <div class="field" style="margin:0"><input type="number" data-g="rate" min="0" max="100" inputmode="decimal" placeholder="%" aria-label="GST rate %" value="${cur.gst.rate ?? ''}"></div>
        <div class="q-gst-amt" id="quote-gst-amt">${fmtCurrency(t.gst)}</div>
        <button type="button" class="icon-btn" data-gst-del aria-label="Remove GST">${icon('x', 16)}</button></div>
      <div class="chips-row q-gst-fill" style="flex-wrap:wrap;margin:var(--s1) 0 0;padding:0"><span class="meta">${tr('GST on:', 'जीएसटी:')}</span>
        <button type="button" class="f-chip" data-gst-fill="meals">${tr('Meals only', 'फक्त जेवण')}</button>
        ${cur.lines.some(l => l.kind === 'item') ? `<button type="button" class="f-chip" data-gst-fill="all">${tr('Meals + extras', 'जेवण + अतिरिक्त')}</button>` : ''}
        <span class="meta">${tr('or type your amount', 'किंवा रक्कम लिहा')}</span></div>` : ''}
      <div class="tool-row${cur.gst ? ' three' : ''}" style="margin:var(--s2) 0 var(--s3)">
        <button type="button" class="btn-sm" data-ql-add="meal">+ ${tr('Meal', 'जेवण')}</button>
        <button type="button" class="btn-sm" data-ql-add="item">+ ${tr('Item', 'बाब')}</button>
        <button type="button" class="btn-sm" data-ql-add="discount">+ ${tr('Discount', 'सवलत')}</button>
        ${cur.gst ? '' : `<button type="button" class="btn-sm" data-gst-add>+ ${tr('GST', 'जीएसटी')}</button>`}
      </div>
      ${cur.lines.some(l => l.kind === 'item') ? `<div class="meta" style="margin:0 0 var(--s2)">${tr('When the client accepts this quote, its items become the event\u2019s extras for the client.', 'ग्राहकाने मान्य केल्यावर या बाबी कार्यक्रमाच्या अतिरिक्त होतात.')}</div>` : ''}
      <label class="check-row"><input type="checkbox" id="quote-rates"${cur.showRates !== false ? ' checked' : ''}><span>${tr('Show rates to the client: per plate, and quantity × rate for items', 'ग्राहकाला दर दाखवा: प्रति ताट व नग × दर')}</span></label>
      ${cur.lines.some(l => l.kind === 'meal' && l.menu) ? `<label class="check-row"><input type="checkbox" id="quote-items"${cur.showItems ? ' checked' : ''}><span>${tr('List each menu\'s dishes for the client (not used when a menu annexure is added: it lists the event\'s own dishes)', 'मेनूचे पदार्थ दाखवा')}</span></label>` : ''}
      ${approvedMenus(ev).length || (m => m.shared.length || m.services.some(s => s.dishes.length))(menuSnapshot(ev)) ? `<div class="field"><label for="quote-annex">${tr('Menu annexure (pages after the quotation)', 'मेनू परिशिष्ट')}</label><select id="quote-annex">
        <option value="">No menu annexure</option>${[...approvedMenus(ev)].reverse().map(v => `<option value="${esc(v.id)}"${cur.annex === v.id ? ' selected' : ''}>Menu version ${v.n} · approved ${fmtDate(localDay(v.at))}</option>`).join('')}
        <option value="draft"${cur.annex === 'draft' ? ' selected' : ''}>Current menu – not yet approved</option></select></div>` : ''}
      <div class="field"><label for="quote-terms">${tr('Terms / note for the client', 'अटी / टीप')}</label><textarea id="quote-terms" maxlength="2000" placeholder="e.g. 50% advance to confirm; valid for 15 days">${esc(cur.terms || '')}</textarea></div>
      <div id="quote-total">${quoteTotalsHtml(cur)}</div>
      <div class="btn-row" style="margin-top:var(--s3)">
        <button type="button" class="btn btn-secondary" data-action="quote-save">${tr('Save draft', 'मसुदा जतन')}</button>
        <button type="button" class="btn btn-wa" data-action="quote-share">${icon('message', 18)}${tr('Share', 'पाठवा')}</button>
      </div>
      <button type="button" class="btn btn-secondary" style="width:100%;margin-top:var(--s2)" data-action="quote-print">${icon('download', 18)}${tr('Print / Save as PDF', 'प्रिंट / PDF')}</button>
      <button type="button" class="btn btn-primary" style="width:100%;margin-top:var(--s2)" data-action="quote-sent">${tr('I have sent it – lock this version', 'पाठवले – ही आवृत्ती पक्की')}</button>`;
    return;
  }
  const sup = cur.status === 'sent' && quoteSuperseded(ev, cur);
  const acceptedOther = sup === 'notchosen' ? acceptedQuote(ev) : null;
  const when = at => at ? fmtDate(localDay(at)) : '';
  q('quote-body').innerHTML = `
    <div class="list" style="padding:0">${t.lines.map(l => `<div class="row" style="min-height:44px"><div class="row-body"><div class="title-sm">${l.kind === 'meal' ? esc(qMealName(l)) : esc(l.label)}</div>
      ${l.kind === 'meal' ? `<div class="meta">${l.guests} × ${fmtCurrency(l.rate)}</div>` : l.kind === 'item' && l.qty ? `<div class="meta">${esc(itemQtyText(l))}</div>` : ''}</div><div class="amt-sm">${l.kind === 'discount' ? '−' : ''}${fmtCurrency(Math.abs(l.total))}</div></div>`).join('')}</div>
    <div style="margin-top:var(--s2)">${quoteTotalsHtml(cur)}</div>
    ${cur.annex ? `<div class="meta" style="margin-top:var(--s2)">${tr(`With menu annexure: ${esc((cur.snap?.annex || clientMenu(ev, cur.annex))?.label || '')}`, 'मेनू परिशिष्टासह')}</div>` : ''}
    <button type="button" class="btn btn-secondary" style="width:100%;margin-top:var(--s3)" data-action="quote-print">${icon('download', 18)}${tr('Print / Save as PDF', 'प्रिंट / PDF')}</button>
    <div class="meta" id="quote-status">${tr(`Sent ${when(cur.sentAt)}`, `पाठवले ${when(cur.sentAt)}`)}${cur.status === 'accepted' ? ` · ${tr(`accepted ${when(cur.acceptedAt)} · ${cur.evidence}${cur.by ? ` (${esc(cur.by)})` : ''}`, `मान्य ${when(cur.acceptedAt)}`)}` : cur.status === 'declined' ? ` · ${tr('declined', 'नाकारले')}` : ''}${sup === 'notchosen' ? ` · ${tr(`not chosen (client accepted Option ${quoteOption(acceptedOther)})`, 'निवडले नाही')}` : sup ? ` · ${tr('replaced by a later version', 'नंतरच्या आवृत्तीने बदलले')}` : ''}</div>
    ${cur.status === 'sent' && !sup ? `
      <div class="f2" style="margin-top:var(--s3)">
        <div class="field" style="margin:0"><select id="quote-evidence" aria-label="How the client accepted"><option value="">Written / verbal?</option><option value="written">Written reply / signed</option><option value="verbal">Verbal (in person or call)</option></select></div>
        <div class="field" style="margin:0"><input type="text" id="quote-by" maxlength="200" placeholder="Who accepted / ref." aria-label="Who accepted"></div>
      </div>
      <div class="btn-row" style="margin-top:var(--s2)">
        <button type="button" class="btn btn-secondary" data-action="quote-decline">${tr('Client declined', 'नाकारले')}</button>
        <button type="button" class="btn btn-primary" data-action="quote-accept">${tr('Client accepted', 'मान्य केले')}</button>
      </div>` : ''}`;
}
// Subtotal, GST and the total the client pays, right-aligned in one column
function quoteTotalsHtml(qt) {
  const t = quoteTotal(qt), row = (l, v, cls = '') => `<div class="q-sum${cls}"><span>${l}</span><span>${v}</span></div>`;
  return t.gstP
    ? row(tr('Subtotal', 'उप-एकूण'), fmtCurrency(t.total)) + row(tr(`GST @ ${qt.gst.rate}% on ${fmtCurrency(qt.gst.taxable)}`, `जीएसटी ${qt.gst.rate}%`), fmtCurrency(t.gst)) + row(tr('Total incl. GST', 'एकूण (जीएसटीसह)'), fmtCurrency(t.grand), ' grand')
    : row(tr('Total · before any GST', 'एकूण · कराशिवाय'), fmtCurrency(t.total), ' grand');
}
function readQuoteForm() {
  if (!quoteDraft) return;
  quoteDraft.showRates = q('quote-rates')?.checked !== false;
  if (q('quote-items')) quoteDraft.showItems = q('quote-items').checked;
  if (q('quote-annex')) { if (qv('quote-annex')) quoteDraft.annex = qv('quote-annex'); else delete quoteDraft.annex; }
  quoteDraft.terms = q('quote-terms')?.value || '';
}
async function saveQuotes(mutate, extra = {}) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return null;
  const qs = structuredClone(ev.quotes || []);
  mutate(qs, ev);
  try { return await patchEvent(ev.id, { quotes: qs, ...(typeof extra === 'function' ? extra(qs, ev) : extra) }); }
  catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return null; }
}
// A repeated meal's name on a quote (6.2.2): its own label, e.g. "Dinner · 12 Dec"
const qMealName = l => l.svc ? String(l.label || MEALS[l.meal]) : MEALS[l.meal];
const cleanLines = lines => lines.map(l => l.kind === 'meal' ? { kind: 'meal', meal: l.meal, ...(l.svc ? { svc: l.svc, label: String(l.label || '').slice(0, 80) } : {}), guests: Number(l.guests), rate: Number(l.rate), ...(l.menu ? { menu: l.menu } : {}) }
  : l.kind === 'item' && hasQty(l) ? (q2 => ({ kind: 'item', ...(l.xid ? { xid: String(l.xid) } : {}), label: String(l.label).trim(), qty: q2, rate: toPaise(l.rate) / 100, ...(l.unit ? { unit: String(l.unit).slice(0, 20) } : {}),
      amt: extraAmountP({ charge: 'piece', qty: q2, rate: toPaise(l.rate) / 100 }) / 100 }))(Math.round(Number(l.qty) * 100) / 100)
  : { kind: l.kind, ...(l.kind === 'item' && l.xid ? { xid: String(l.xid) } : {}), label: String(l.label).trim(), amt: Number(l.amt) });
/* 6.3.2: a quote line names at most one extra and an extra is named by at most one line. A repeated reference (a copied
   line) or one longer than an extra's id is dropped, so that line is matched like a line typed by hand. */
const XID_MAX = 64;
const oneXidEach = lines => { const seen = new Set();
  return lines.map(l => { if (!l.xid) return l; if (seen.has(l.xid) || l.xid.length > XID_MAX) { const { xid, ...rest } = l; return rest; } seen.add(l.xid); return l; }); };
async function saveQuoteDraft() {
  readQuoteForm();
  const err = checkQuote(quoteDraft); if (err) { showToast(err + ' – तपासा', 'error'); return null; }
  const d = { ...quoteDraft, lines: oneXidEach(cleanLines(quoteDraft.lines)), at: new Date().toISOString() };
  if (d.gst) d.gst = { rate: Number(d.gst.rate), taxable: Number(d.gst.taxable) };
  const saved = await saveQuotes(qs => { const i = qs.findIndex(x => x.v === d.v); if (i >= 0) qs[i] = d; else qs.push(d); });
  if (saved) quoteDraft = structuredClone(d);
  return saved ? d : null;
}
/* 6.2.0 (owner's phone test): the accepted quote is the agreement, so its items become the event's charged extras (as its
   meals become the meal plan). An extra already on the event keeps its team details (work, meal, time, note) by name;
   extras included in the package stay as they are. Drafts and sent quotes change nothing on the event. */
/* 6.3.2 (CTO review of #129): each quote line finds its own extra. A line drafted from an extra carries its id (xid) and
   gets that extra back; a line without one (older quotes, or typed by hand) takes an unclaimed extra of the same name.
   One extra is never given to two lines, so two "Counter setup" extras for lunch and dinner keep their own id, meal and
   notes. */
/* 6.3.2 (second review): where an older quote line (no reference, or one to an extra since removed) could be any of
   several same-named extras with different team details, the app does not guess: matchQuoteExtras reports it and the
   owner picks (picks: line index → extra id, or 'new'). Identical extras need no question. */
const XT_DETAIL = ['work', 'meal', 'time', 'note', 'unit'];
function matchQuoteExtras(e, qt, picks = {}) {
  const old = Array.isArray(e.extras) ? e.extras : [], key = n => String(n || '').trim().toLowerCase();
  const lines = (qt.lines || []).filter(l => l.kind === 'item'), used = new Set(), ask = [];
  const claimed = new Set(lines.map(l => l.xid).filter(id => old.some(x => x.id === id && x.charge !== 'included')));
  const sameTeam = (a, b) => XT_DETAIL.every(k => String(a[k] ?? '') === String(b[k] ?? ''));
  const charged = lines.map((l, i) => {
    const mine = l.xid && !used.has(l.xid) ? old.find(x => x.id === l.xid && x.charge !== 'included') : null;
    let was = mine;
    if (!was) {
      const cands = old.filter(x => x.charge !== 'included' && !used.has(x.id) && !claimed.has(x.id) && key(x.name) === key(l.label));
      const pick = picks[i];
      if (pick === 'new') was = null;
      else if (pick && cands.some(x => x.id === pick)) was = cands.find(x => x.id === pick);
      else if (cands.length > 1 && !cands.every(x => sameTeam(x, cands[0]))) { ask.push({ i, label: String(l.label).trim(), cands }); was = null; }
      else was = cands[0] || null;
    }
    if (was) used.add(was.id);
    const keep = { id: was?.id || uid('XT'), ...Object.fromEntries(['work', 'meal', 'time', 'note', 'unit'].filter(k => was?.[k] !== undefined).map(k => [k, was[k]])) };
    const name = String(l.label).trim().slice(0, 80);
    return l.qty ? { ...keep, name, charge: 'piece', qty: l.qty, rate: l.rate, ...(l.unit ? { unit: l.unit } : {}) } : { ...keep, name, charge: 'fixed', amt: l.amt };
  });
  return { list: [...old.filter(x => x.charge === 'included'), ...charged], ask };
}
const extrasFromQuote = (e, qt, picks) => matchQuoteExtras(e, qt, picks).list;
// Ask the owner, one unclear line at a time, which extra it is; null if they cancel
async function pickQuoteExtras(e, qt) {
  const picks = {};
  for (let n = 0; n < 50; n++) {
    const { ask } = matchQuoteExtras(e, qt, picks); if (!ask.length) return picks;
    const a = ask[0], team = x => [x.meal && MEALS[x.meal], x.time, x.work, x.note].filter(Boolean).join(' · ') || 'no team details – तपशील नाही';
    const v = await askSheet({ title: `Which "${a.label}" is this? – कोणते?`,
      message: `This quote line could be any of these extras. Pick the one it charges for, so its team details stay with it. – हे कोणत्या अतिरिक्त सेवेसाठी आहे ते निवडा.`,
      actions: [...a.cands.map(x => ({ label: `${x.name} · ${team(x)}`, value: x.id, style: 'btn-secondary' })), { label: 'A new extra – नवीन', value: 'new', style: 'btn-ghost' }] });
    if (v == null) return null;
    picks[a.i] = v;
  }
  return null;
}
async function quoteAction(action) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const now = new Date().toISOString();
  if (action === 'quote-new' || action === 'quote-option') {
    const from = (ev.quotes || []).find(x => x.v === quoteView) || null;
    const agreed = acceptedQuote(ev);   // 6.8.5: a change after acceptance starts from the event as it is now
    quoteDraft = agreed ? nextRevision(ev, agreed) : nextQuoteDraft(ev, { from, newOption: action === 'quote-option' }); quoteView = quoteDraft.v; renderQuoteFit(); return;
  }
  if (action === 'quote-save') { if (await saveQuoteDraft()) { refreshCurrent(); renderQuote(); showToast('Draft saved – मसुदा जतन'); } return; }
  if (action === 'quote-share') {
    const d = await saveQuoteDraft(); if (!d) return;
    refreshCurrent(); renderQuote();
    const text = quoteText(D.events.find(e => e.id === ev.id), d), phone = phoneDigits(ev.mobile);
    await composeWa({ title: `Quote v${d.v} saved – जतन`, text, phone, label: 'Open WhatsApp – पाठवा',
      note: 'Sharing does not mark it sent: tap "I have sent it" after you send it. Changing the words here does not change the saved quote.' });
    return;
  }
  if (action === 'quote-sent') {
    const d = await saveQuoteDraft(); if (!d) return;
    const text = quoteText(D.events.find(e => e.id === ev.id), d);
    const prof = getProfile();
    const ok = await saveQuotes(qs => { const x = qs.find(y => y.v === d.v); Object.assign(x, { status: 'sent', sentAt: now, text, snap: { ...quoteSnapshot(ev, d), ...(d.annex && clientMenu(ev, d.annex) ? { annex: clientMenu(ev, d.annex) } : {}), layout: DOC_LAYOUT }, ...(Object.keys(prof).length ? { profile: prof } : {}) }); });
    if (!ok) return;
    quoteDraft = null; refreshCurrent(); renderQuote(); showToast(`Quote v${d.v} locked as sent. Changes now make a new version. – पक्की`); return;
  }
  const cur = (ev.quotes || []).find(x => x.v === quoteView); if (!cur || cur.status !== 'sent') return;
  if (action === 'quote-decline') {
    if (await saveQuotes(qs => { Object.assign(qs.find(y => y.v === cur.v), { status: 'declined', declinedAt: now }); })) { refreshCurrent(); renderQuote(); }
    return;
  }
  if (action === 'quote-accept') {
    const evidence = qv('quote-evidence'), by = qv('quote-by').trim();
    if (!evidence) { showToast('Say how the client accepted: written or verbal – मान्यता कशी मिळाली?', 'error'); return; }
    if (evidence === 'verbal' && !by) { showToast('For a verbal acceptance, write who accepted – कोणी मान्य केले?', 'error'); return; }
    const t = quoteTotal(cur), to = t.total;   // the bill is the business's income, before GST
    const picks = await pickQuoteExtras(ev, cur); if (!picks) return;
    const xs = extrasFromQuote(ev, cur, picks), xsText = xs.filter(x => x.charge !== 'included').map(x => `${x.name} ${x.charge === 'piece' ? `${x.qty} × ${fmtCurrency(x.rate)}` : fmtCurrency(x.amt)}`).join(', ');
    const meals = Object.fromEntries(cur.lines.filter(l => l.kind === 'meal' && !l.svc).map(l => [l.meal, { guests: l.guests, rate: l.rate, ...(l.menu ? { menu: l.menu } : {}) }]));
    const svcLines = cur.lines.filter(l => l.kind === 'meal' && l.svc), repeats = repeatServices(ev);
    const mealText = [...Object.entries(meals).map(([m, v]) => `${MEALS[m]} ${v.guests} @ ${fmtCurrency(v.rate)}`), ...svcLines.map(l => `${qMealName(l)} ${l.guests} @ ${fmtCurrency(l.rate)}`)].join(', ');
    const dropped = repeats.filter(s => !svcLines.some(l => l.svc === s.id));
    const ok = await askSheet({ title: `Use quote v${cur.v} for this event? – वापरायचे?`,
      message: `Bill ${fmtCurrency(ev.billing)} → ${fmtCurrency(to)} (before GST). ${t.gstP ? `GST ${fmtCurrency(t.gst)} (${cur.gst.rate}% on ${fmtCurrency(cur.gst.taxable)}) is added to what the client pays: ${fmtCurrency(t.grand)}. GST is not your income, so contribution uses ${fmtCurrency(to)}. ` : ev.gst ? 'This quote has no GST, so the GST recorded on the event is removed. ' : ''}Agreed meals: ${mealText || 'none'}. Client extras: ${xsText || 'none'} (their team details are kept).${dropped.length ? ` Not in this quote, so no longer charged: ${dropped.map(s => svcLabel(ev, s, eventServices(ev).services)).join(', ')}.` : ''} Guest counts already started keep their own contracted figures. A reconciled event becomes provisional again.`,
      actions: [{ label: 'Yes, use it – हो', value: true, style: 'btn-primary' }] });
    if (!ok) return;
    const saved = await saveQuotes(qs => { Object.assign(qs.find(y => y.v === cur.v), { status: 'accepted', acceptedAt: now, evidence, ...(by ? { by } : {}) }); },
      (qs, e) => ({ ...(toPaise(e.billing) !== t.totalP ? { billing: to, billChanges: [...(e.billChanges || []), { at: now, from: e.billing, to, reason: `Quote v${cur.v} accepted` }] } : {}), billFrom: 'quote',
        // 6.2.2: each repeated meal takes the quote's guests and rate; one the quote does not charge keeps its guests, no rate
        ...(Array.isArray(e.services) && (svcLines.length || dropped.length) ? { services: e.services.map(s => { const l = svcLines.find(x => x.svc === s.id);
          return l ? { ...s, guests: l.guests, rate: l.rate } : dropped.some(d => d.id === s.id) ? { ...s, rate: 0 } : s; }) } : {}),
        ...(Object.keys(meals).length ? { mealPlan: meals, meals: MEAL_ORDER.filter(m => meals[m] || (e.meals || []).includes(m)) } : {}),
        ...(xs.length || (e.extras || []).length ? { extras: extrasFromQuote(e, cur, picks) } : {}),
        ...(t.gstP ? { gst: { rate: cur.gst.rate, taxable: cur.gst.taxable, amount: t.gst, from: `Quote v${cur.v}` } } : {}) }));
    if (!saved) return;
    if (!t.gstP && ev.gst) await patchEvent(ev.id, {}, ['gst']);
    closeModals(); refreshCurrent(); showToast(`Quote v${cur.v} accepted · bill ${fmtCurrency(to)} – मान्य`);
  }
}


/* ── MENU LIBRARY ── */
/* Your menus: start from the starter menus, change any of them, add your own, hide what you don't use. Each menu
   says which meals it suits, its price per plate by guest count, and its dishes. */
let menuEditBase = null, menuEditMeals = [], menuEditSlabs = [];
function openMenus() { renderMenus(); openSheet('menus-modal'); }
const slabText = m => (m.slabs || []).map(s => `${fmtCurrency(s.rate)}${s.min > 1 ? ` (${s.min}+)` : ''}`).join(' · ');
function renderMenus() {
  const list = allMenus({ hidden: true }), shown = list.filter(m => !m.hidden), hidden = list.filter(m => m.hidden);
  const row = m => `<div class="row" role="button" tabindex="0" data-menu-edit="${esc(m.id)}">
      <div class="row-ic">${icon('clipboard', 18)}</div>
      <div class="row-body"><div class="title-sm trunc" data-nl>${esc(m.name)}</div>
        <div class="meta trunc">${(m.items || []).length} ${tr('dishes', 'पदार्थ')}${(m.meals || []).length ? ' · ' + (m.meals || []).map(x => MEALS[x]).join(', ') : ''}${m.leaf ? ' · ' + tr('banana leaf', 'केळीचे पान') : ''}</div>
        ${(m.slabs || []).length > 1 ? `<div class="meta trunc">${esc(slabText(m))}</div>` : ''}</div>
      <div class="row-end">${Math.max(0, ...(m.slabs || []).map(x => x.rate)) > 0 ? `<div class="amt-sm">${(m.slabs || []).length > 1 ? tr('from ', 'पासून ') : ''}${fmtCurrency(Math.min(...(m.slabs || [{ rate: 0 }]).map(x => x.rate)))}</div><div class="meta">${tr('per plate', 'प्रति ताट')}</div>` : `<div class="meta">${tr('No price', 'दर नाही')}</div>`}</div></div>`;
  q('menus-body').innerHTML = `<div class="card list">${shown.map(row).join('') || `<div class="list-empty">${tr('No menus', 'मेनू नाहीत')}</div>`}</div>
    ${hidden.length ? `<div class="sec"><span class="sec-title">${tr('Hidden', 'लपवलेले')}</span></div><div class="card list">${hidden.map(row).join('')}</div>` : ''}
    ${extrasLibraryHtml()}`;
}
/* 6.2.0: the usual client extras, worked out from the events themselves (so they are in every backup): what was charged
   most recently for each, and how often. A few common ones are offered with no price assumed. They are added on an
   event (Extras for the client), where the last rate fills in and can be changed. */
function extrasLibraryHtml() {
  const lib = usualExtras(D.events);
  const how = l => l.charge === 'piece' ? (l.rate ? `${fmtCurrency(l.rate)} each${l.unit ? ` (${esc(l.unit)})` : ''}` : tr('Per piece', 'नगानुसार'))
    : l.charge === 'fixed' ? (l.amt ? fmtCurrency(l.amt) : tr('Fixed · no usual rate yet', 'ठरलेली · दर नाही')) : tr('Included in the package', 'पॅकेजमध्ये');
  return `<div class="sec" id="extras-lib-sec"><span class="sec-title">${tr('Usual extras', 'नेहमीचे अतिरिक्त')}</span></div>
    <div class="card list" id="extras-lib">${lib.map(l => `<div class="row" style="min-height:52px"><div class="row-body"><div class="title-sm trunc" data-nl>${esc(l.name)}</div>
      <div class="meta trunc">${l.used ? tr(`Used ${l.used} time${l.used > 1 ? 's' : ''} · last ${fmtDate(l.last)}`, `${l.used} वेळा`) : tr('Example', 'उदाहरण')}${l.work ? ` · ${esc(l.work)}` : ''}</div></div>
      <div class="amt-sm" style="font-size:var(--fs-sm)">${how(l)}</div></div>`).join('')}</div>
    <div class="meta" style="margin:var(--s2) var(--s1)">${tr('Add an extra on an event (Extras for the client); its last rate fills in there and can be changed.', 'कार्यक्रमात "ग्राहकासाठी अतिरिक्त" मधून जोडा.')}</div>`;
}
function openMenuEdit(id, { copyOf = null } = {}) {
  const src = copyOf ? menuById(copyOf) : id ? menuById(id) : null;
  menuEditBase = id ? (D.menus || []).find(m => m.id === id) || null : null;
  q('me-id').value = copyOf ? '' : id || '';
  q('me-name').value = src ? (copyOf ? `${src.name} (copy)` : src.name) : '';
  menuEditMeals = [...(src?.meals || [])];
  menuEditSlabs = src ? src.slabs.map(s => ({ min: s.min, rate: s.rate })) : [{ min: 1, rate: '' }];
  q('me-leaf').checked = !!src?.leaf;
  q('me-items').value = (src?.items || []).join('\n');
  q('me-mtitle').textContent = copyOf ? 'Copy menu – मेनू प्रत' : id ? 'Edit menu – मेनू बदला' : 'New menu – नवीन मेनू';
  const editing = !!id && !copyOf, starter = editing && allMenus({ hidden: true }).find(m => m.id === id)?.starter;
  q('btn-me-copy').hidden = !editing;
  q('btn-me-hide').hidden = !editing; q('btn-me-hide').textContent = menuById(id)?.hidden ? 'Show again – पुन्हा दाखवा' : 'Hide – लपवा';
  q('btn-me-reset').hidden = !(editing && starter && isEditedStarter(id));
  renderMenuEdit(); clearFieldErrors();
  closeOverlay().then(() => openSheet('menu-edit-modal'));
}
function renderMenuEdit() {
  q('me-meals').innerHTML = Object.entries(MEALS).map(([k, v]) => `<button type="button" class="f-chip" data-me-meal="${k}" aria-pressed="${menuEditMeals.includes(k)}">${v}</button>`).join('');
  q('me-slabs').innerHTML = `<div class="q-head me-head" aria-hidden="true"><span>${tr('From guests', 'पाहुण्यांपासून')}</span><span>${tr('₹ / plate', '₹ / ताट')}</span><span></span></div>`
    + menuEditSlabs.map((s, i) => `<div class="me-slab" data-ms="${i}">
      <div class="field" style="margin:0"><input type="number" data-k="min" min="0" inputmode="numeric" aria-label="From guests" value="${s.min ?? ''}"></div>
      <div class="field" style="margin:0"><input type="number" data-k="rate" min="0" inputmode="decimal" aria-label="Rate per plate" placeholder="₹" value="${s.rate ?? ''}"></div>
      ${menuEditSlabs.length > 1 ? `<button type="button" class="icon-btn" data-ms-del="${i}" aria-label="Remove price">${icon('x', 16)}</button>` : '<span></span>'}</div>`).join('');
}
async function saveMenuEdit() {
  const id = qv('me-id'), name = qv('me-name').trim(), slabs = cleanSlabs(menuEditSlabs);
  const items = qv('me-items').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 120);
  const errs = {};
  if (!name) errs['me-name'] = 'Give the menu a name – नाव लिहा';
  if (!slabs.length) errs['me-slabs-err'] = 'Add a price per plate – दर लिहा';
  if (allMenus({ hidden: true }).some(m => m.id !== id && m.name.trim().toLowerCase() === name.toLowerCase())) errs['me-name'] = 'Another menu has this name – हे नाव आधीच आहे';
  if (Object.keys(errs).length) { showFieldErrors(errs); return; }
  const prev = id ? menuById(id) : null;
  const rec = { id: id || uid('MN'), name: name.slice(0, 80), meals: MEAL_ORDER.filter(m => menuEditMeals.includes(m)), slabs, items, ...(q('me-leaf').checked ? { leaf: true } : {}), ...(prev?.hidden ? { hidden: true } : {}) };
  try { await putChecked('menus', rec, menuEditBase); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  await loadAll(); closeModals(); showToast(`${rec.name} saved – मेनू जतन`); refreshCurrent();
  openMenus();
}
async function menuHide() {
  const id = qv('me-id'), cur = menuById(id); if (!cur) return;
  const { starter, ...base } = cur;
  const rec = { ...base, id }; delete rec._rev;
  if (cur.hidden) delete rec.hidden; else rec.hidden = true;
  try { await putChecked('menus', rec, menuEditBase); } catch (e) { showToast(e.message || 'Could not save.', 'error'); return; }
  await loadAll(); closeModals(); showToast(rec.hidden ? `${rec.name} hidden; events that use it keep it – लपवले` : `${rec.name} shown again – पुन्हा दाखवले`); refreshCurrent(); openMenus();
}
async function menuReset() {
  const id = qv('me-id'); if (!menuEditBase) return;
  const ok = await askSheet({ title: 'Back to the starter menu? – मूळ मेनू?', message: 'Your changes to this starter menu (name, prices, dishes) are removed; events that use it keep their own prices.', actions: [{ label: 'Reset – मूळ करा', value: true, style: 'btn-primary' }] });
  if (!ok) return;
  try { await commitChanges([{ store: 'menus', id, expected: menuEditBase }], {}); } catch (e) { showToast(e.message || 'Could not reset.', 'error'); return; }
  await loadAll(); closeModals(); refreshCurrent(); openMenus();
}
/* ── MENU BY MEAL (event page) ── */
/* Each meal of the event with its own dishes, grouped by course. A library menu chosen for a meal that has no dishes
   of its own yet is shown as "not confirmed": one tap makes those its dishes, so counters and vendor orders see them.
   Food type is shown as a mark with its name for screen readers; diet marks as text. Nothing is guessed. */
const CAT_NAME = Object.fromEntries(DISH_CATS);
const TYPE_NAME = Object.fromEntries(FOOD_TYPES), DIET_NAME = Object.fromEntries(DIET_TAGS);
const svcTitle = (s, services) => {
  const same = services.filter(x => x.meal === s.meal);
  return (MEALS[s.meal] || 'Menu') + (same.length > 1 ? ` ${same.findIndex(x => x.id === s.id) + 1}` : '');   // by id: the lists are rebuilt
};
function dishPill(d) {
  const diet = (d.diet || []).map(x => DIET_NAME[x]).join(', ');
  return `<span class="dish-pill${d.preview ? ' preview' : ''}" data-nl>${d.type ? `<i class="ft ft-${d.type}" aria-hidden="true"></i><span class="sr">${TYPE_NAME[d.type]}: </span>` : ''}${esc(d.name)}${diet ? ` <small>${esc(diet)}</small>` : ''}${d.head ? ` <small class="by">· ${esc(short(d.head))}</small>` : ''}</span>`;
}
function dishCourses(dishes) {
  const groups = new Map();
  for (const d of dishes) { const k = d.cat || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
  const order = [...DISH_CATS.map(([k]) => k).filter(k => groups.has(k)), ...[...groups.keys()].filter(k => k && !CAT_NAME[k]), ...(groups.has('') ? [''] : [])];
  const single = order.length === 1 && order[0] === '';
  return order.map(k => `<div class="svc-cat">${single ? '' : `<div class="cat-l">${esc(k ? CAT_NAME[k] || k : 'Other dishes')}</div>`}
    <div class="dish-pills">${groups.get(k).map(dishPill).join('')}</div></div>`).join('');
}
/* ── MENU & ORDERS (event page, 6.1.0) ──
   Owner, 29 Nov 2026: "Menu by meal", "Menu & orders" and "To buy" listed the same dishes three times; with a full
   package and several meals the page ran to about 12 screens. They are one section now. Meal tabs show one meal at a
   time (a dot marks a meal with something still to do). Each meal lists its dishes once, under whoever makes them: our
   kitchen (by course), each counter with its vendor order, each bought item with its purchase. A dish is tapped to
   change where it comes from, as before. Orders and purchases no longer on the menu stay under Other orders. Only the
   screen changed: menus, orders, purchases, guests and rates are stored exactly as before. */
const mealTab = {};          // event id → the meal tab on screen (this visit only)
const KITCHEN_FOLD = 8;      // more kitchen dishes than this: the list folds to one line until tapped
const kitchenOpen = new Map();   // "event|meal" → kitchen list opened or closed by hand (kept while the page is redrawn, this visit)
document.addEventListener('toggle', e => { const d = e.target;
  if (d?.matches?.('details.mo-fold[data-fold]')) kitchenOpen.set(d.dataset.fold, d.open); }, true);
const dishName = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim();
/* Our kitchen for one meal, the same way in every meal (owner's phone test, 29 Nov 2026): "Our kitchen · N dishes" with
   how many per course, opening to a line per course. Open at first up to 8 dishes, folded above; a list opened or closed
   by hand stays so. Once cooks are given dishes for the meal (cooking assignments on the labour sheet), it also says how
   many of its kitchen dishes no cook has yet. */
function kitchenRow(ev, s, kitchen) {
  if (!kitchen.length) return '';
  // Only cooks given dishes for this meal (or the whole event) count: no assignments for a meal, nothing is said
  const jobs = (ev.labour?.rows || []).filter(r => r?.job === true && ['*', s.id, s.meal].includes(jobScope(r)));
  const cooked = d => jobs.some(r => (r.dishes || []).some(n => dishName(n) === dishName(d.name)));
  const mainCook = jobs.some(r => r.role === MAIN_COOK && !(r.dishes || []).length && !String(r.items || '').trim());   // 6.6.0: cooks the whole menu
  const noCook = jobs.length && !mainCook ? kitchen.filter(d => !cooked(d)).length : 0;
  const need = noCook ? `<div class="meta due" data-no-cook>${tr(`${noCook} not given to a cook yet`, `${noCook} पदार्थ अजून आचाऱ्याला नाहीत`)}</div>` : '';
  const per = new Map(); for (const d of kitchen) { const k = d.cat || ''; per.set(k, (per.get(k) || 0) + 1); }
  const order = [...DISH_CATS.map(([k]) => k).filter(k => per.has(k)), ...[...per.keys()].filter(k => k && !CAT_NAME[k]), ...(per.has('') ? [''] : [])];
  const counts = order.length === 1 && !order[0] ? '' : order.map(k => `${esc(k ? CAT_NAME[k] || k : 'No type')} ${per.get(k)}`).join(' · ');   // 6.8.5: dishes with no type say so
  const key = `${ev.id}|${s.id}`, open = kitchenOpen.has(key) ? kitchenOpen.get(key) : false;   // 6.2.0 phone test: the same in every meal, folded until opened
  return `<div class="row mo-row" data-kitchen><div class="row-body"><details class="mo-fold" data-fold="${esc(key)}"${open ? ' open' : ''}><summary><span class="title-sm mo-ft">${tr(`Our kitchen · ${kitchen.length} dish${kitchen.length === 1 ? '' : 'es'}`, `आपले किचन · ${kitchen.length} पदार्थ`)}</span><span class="meta mo-sum" data-courses>${counts}</span></summary>
      <div class="meta mo-dishes">${moCourses(ev, kitchen)}</div>${ev.outsourced || !kitchen.some(d => !d.part) ? '' : `<button type="button" class="btn-sm mo-out" data-action="kitchen-out" data-id="${esc(s.id)}">${tr(`Outside caterer makes these ${kitchen.filter(d => !d.part).length}`, `बाहेरचा केटरर हे ${kitchen.filter(d => !d.part).length} बनवेल`)}</button>`}</details>${need}</div></div>`;
}
const sepJoin = parts => parts.join('<span class="mo-sep">, </span>');
// One dish as a tap target (where it comes from), with its food-type mark and diet marks
let moMarks = true;   // food-type marks: shown only where a meal mixes veg with non-veg or egg
function moDish(ev, d, name = d.name) {
  const diet = (d.diet || []).map(x => DIET_NAME[x]).join(', ');
  const inner = `${d.type && moMarks ? `<i class="ft ft-${d.type}" aria-hidden="true"></i><span class="sr">${TYPE_NAME[d.type]}: </span>` : ''}${esc(name)}${diet ? ` <small>${esc(diet)}</small>` : ''}`;
  return ev.outsourced || !Number.isInteger(d.ref) ? `<span class="mo-dish${d.preview ? ' preview' : ''}" data-nl>${inner}</span>`
    : `<button type="button" class="mo-dish" data-action="dish-assign" data-id="${d.ref}" data-nl>${inner}</button>`;
}
// Our kitchen's dishes, a line per course ("Starter: …"); one plain line when no course is set
function moCourses(ev, dishes) {
  const groups = new Map();
  for (const d of dishes) { const k = d.cat || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
  const order = [...DISH_CATS.map(([k]) => k).filter(k => groups.has(k)), ...[...groups.keys()].filter(k => k && !CAT_NAME[k]), ...(groups.has('') ? [''] : [])];
  const list = k => sepJoin(groups.get(k).map(d => moDish(ev, d, kitchenName(d))));
  if (order.length === 1 && order[0] === '') return `<div class="mo-line">${list('')}</div>`;
  return order.map(k => `<div class="mo-line"><b class="mo-cl">${esc(k ? CAT_NAME[k] || k : 'No type')}:</b> ${list(k)}</div>`).join('');
}
// The newest order still standing for a counter row
const rowOrder = (ev, r, rows) => [...(ev.orders || [])].reverse().find(x => x.status !== 'cancelled' && rowOf(ev, x, rows)?.key === r.key);
const orderChip = (ev, o) => { const st = orderStatus(o, ev);
  return `<button type="button" class="chip ${o.menuChanged ? 'due' : st.tone}" data-action="order-status" data-id="${esc(o.id)}">${o.menuChanged ? tr('Menu changed · resend', 'मेनू बदलला · पुन्हा पाठवा') : (x => tr(st.en + x, st.mr + x))(o.plates ? ' · ' + o.plates : '')}</button>`; };
const buyChip = p => { const st = buyStatus(p);
  return `<button type="button" class="chip ${p.changed ? 'due' : st.tone}" data-action="buy-status" data-id="${esc(p.id)}">${p.changed ? tr('Menu changed · review', 'मेनू बदलला · तपासा') : tr(st.en, st.mr)}</button>`; };
/* An order still open with the vendor whose meal's guests changed since it was prepared (6.1.0 review): the order is
   kept exactly as it was; the row asks to check its plates. Worked out on screen from the order's own guest basis. */
function guestsMoved(ev, o) {
  if (!o?.basis?.guests || ev.outsourced || !ACTIVE_ORDER.includes(o.status)) return 0;
  const g = orderGuests(ev, o.head, o.svc || '').guests;
  return g && g !== o.basis.guests ? g : 0;
}
function moCounterRow(ev, r, rows) {
  const o = rowOrder(ev, r, rows), moved = guestsMoved(ev, o);
  const ven = D.vendors.find(v => v.id === (o?.venId || (ev.outsourced ? ev.outVenId : counterVendor(r.head))));
  return `<div class="row mo-row" data-counter="${esc(r.key)}">
      <div class="row-body"><div class="mo-top"><div class="title-sm trunc">${ev.outsourced ? tr('Whole event', 'संपूर्ण कार्यक्रम') : esc(headName(r.head))}${ven ? ` · <span data-nl>${esc(ven.name)}</span>` : ''}</div>
        ${o ? orderChip(ev, o) : `<button type="button" class="btn-sm" data-action="order-new" data-id="${esc(r.head)}" data-svc="${esc(r.svcId)}">${icon('message', 16)}${tr('Order', 'ऑर्डर')}</button>`}</div>
        <div class="meta mo-dishes">${ev.outsourced ? `<span data-nl>${esc(r.names.join(', '))}</span>` : sepJoin(r.dishes.map(d => moDish(ev, d)))}</div>${counterPlanLine(ev, r.head, o, r.svcId)}${offDate(ev, o) ? `<div class="meta due" data-off-date>${offDateText(o.date)}</div>` : '' }${earlyGuess(ev, o) ? `<div class="meta" data-early-guess>${earlyGuessText(ev, o)}</div>` : ''}${moved ? `<div class="meta due" data-guests-moved>${tr(`Ordered for ${o.basis.guests} guests, now ${moved}: check the plates`, `${o.basis.guests} पाहुण्यांसाठी ऑर्डर, आता ${moved}: प्लेट तपासा`)}</div>` : ''}</div>
    </div>`;
}
function moBuyRow(ev, r, withMeal = false) {
  const p = buyOf(ev, r.key), ven = p && D.vendors.find(v => v.id === p.venId);
  const meta = [withMeal ? r.label : '', SRC_NAME[r.src], p ? `${ven?.name || ''} · ${qtyText(p)}` : ''].filter(Boolean).map(esc).join(' · ');
  const d = Number.isInteger(r.ref) ? (ev.dishes || [])[r.ref] : null;
  return `<div class="row mo-row" data-buy="${esc(r.key)}">
      <div class="row-body"><div class="mo-top"><div class="title-sm trunc">${d ? moDish(ev, { ...d, ref: r.ref }) : `<span data-nl>${esc(r.name)}</span>`}</div>
        ${p ? buyChip(p) : `<button type="button" class="btn-sm" data-action="buy-new" data-id="${esc(r.key)}">${icon('message', 16)}${tr('Order', 'ऑर्डर')}</button>`}</div>
        <div class="meta trunc" data-nl>${meta}</div>${offDate(ev, p) ? `<div class="meta due" data-off-date>${offDateText(p.date)}</div>` : '' }${earlyGuess(ev, p) ? `<div class="meta" data-early-guess>${earlyGuessText(ev, p)}</div>` : ''}</div></div>`;
}
// Orders and purchases whose dishes are no longer on the menu (or items bought apart from the menu): kept in view
function otherOrders(ev) {
  const keys = new Set(buyRows(ev).map(r => r.key)), off = new Map();
  for (const p of ev.purchases || []) if (p.status !== 'cancelled' && !keys.has(buyKey(p.svc, p.item))) off.set(buyKey(p.svc, p.item), p);
  const buys = [...off.values()].map(p => `<div class="row mo-row" data-buy-off="${esc(p.id)}">
      <div class="row-body"><div class="mo-top"><div class="title-sm trunc" data-nl>${esc(p.item)}</div>${buyChip(p)}</div><div class="meta trunc" data-nl>${p.extra ? tr('Other item', 'इतर वस्तू') : tr('Not on the current menu', 'सध्याच्या मेनूत नाही')} · ${esc(qtyText(p))}${p.grp ? ` · ${esc(D.vendors.find(v => v.id === p.venId)?.name || '')}` : ''}</div>${offDate(ev, p) ? `<div class="meta due" data-off-date>${offDateText(p.date)}</div>` : '' }${earlyGuess(ev, p) ? `<div class="meta" data-early-guess>${earlyGuessText(ev, p)}</div>` : ''}</div></div>`).join('');
  const orders = offMenuOrders(ev);
  if (!orders && !buys) return '';
  return `<div class="card list" id="other-orders">${orders}${buys ? `<div class="meta" style="padding:var(--s3) var(--s4) 0">${tr('Other things bought', 'इतर खरेदी')}</div>${buys}` : ''}</div>`;
}
// What a meal still needs: a library menu not confirmed, a counter or bought item not ordered, or an order to look at again
/* Where each counter order or purchase of a meal stands (6.1.0 review: an order only prepared, or a WhatsApp only
   opened, is not "ordered"): to order (none yet), to send (prepared / WhatsApp opened, or the menu changed since),
   sent (waiting for the vendor), confirmed (confirmed, delivered or billed). */
function sendStage(ev, x, changed) {
  if (!x) return 'order';
  if (changed || offDate(ev, x) || x.status === 'prepared' || x.status === 'opened') return 'send';
  return x.status === 'sent' ? 'sent' : 'confirmed';
}
function mealStages(ev, cs, bs, rows) {
  const n = { order: 0, send: 0, sent: 0, confirmed: 0, check: 0 };
  for (const r of cs) { const o = rowOrder(ev, r, rows); n[sendStage(ev, o, o?.menuChanged)]++; if (guestsMoved(ev, o)) n.check++; }
  for (const r of bs) { const p = buyOf(ev, r.key); n[sendStage(ev, p, p?.changed)]++; }
  return n;
}
// A meal still needs something: a library menu not confirmed, or a counter or bought item to order or to send
const mealToDo = (s, n) => !!s.fromTemplate || n.order + n.send + n.check > 0;
// The meal's progress in one line: only what applies, e.g. "1 to order · 1 to send · 2 sent · 3 confirmed"
function stagesLine(n) {
  const part = [[n.order, 'to order', 'ऑर्डर करायची'], [n.send, 'to send', 'पाठवायची'], [n.sent, 'sent', 'पाठवले'], [n.confirmed, 'confirmed', 'पक्के'],
    [n.check, 'to check (guests changed)', 'तपासायची (पाहुणे बदलले)']].filter(([k]) => k);
  const tone = n.order + n.send + n.check ? 'due' : n.sent ? '' : 'pos';
  return `<span class="chip ${tone}" data-progress>${tr(part.map(([k, en]) => `${k} ${en}`).join(' · '), part.map(([k, , mr]) => `${k} ${mr}`).join(' · '))}</span>`;
}
function showMealTab(id) {
  mealTab[curRef] = id;
  document.querySelectorAll('#meal-menus .svc-card').forEach(c => { c.hidden = c.dataset.svc !== id; });
  document.querySelectorAll('#meal-tabs [data-action="meal-tab"]').forEach(b => { const on = b.dataset.id === id; b.setAttribute('aria-selected', String(on)); b.setAttribute('aria-pressed', String(on)); });
}
function menuSection(ev) {
  const dishes = ev.dishes || [], noMeals = !(ev.meals || []).length;
  const other = otherOrders(ev);
  if (noMeals && !dishes.length && !(ev.orders || []).length) return `
    <div class="sec"><span class="sec-title">Menu & orders – मेनू व ऑर्डर</span></div>
    <div class="card pad"><div class="meta">${tr('Add the dishes agreed with the client. Counter items become vendor orders you can send on WhatsApp.', 'ग्राहकाशी ठरलेले पदार्थ जोडा. काउंटरचे पदार्थ विक्रेत्यांना ऑर्डर म्हणून WhatsApp वर पाठवता येतात.')}</div>
      <button type="button" class="btn-sm" style="margin-top:var(--s3)" data-action="menu-edit">${icon('plus', 16)}${tr('Add menu', 'मेनू जोडा')}</button></div>${other}`;   // purchases already made stay reachable when the menu is emptied
  const { services, unassigned, changedElsewhere } = eventServices(ev);
  const rows = counterRows(ev), buys = buyRows(ev), many = services.length > 1;
  const sel = services.some(s => s.id === mealTab[ev.id]) ? mealTab[ev.id] : services[0].id;
  const shared = many ? (services[0]?.dishes || []).filter(d => d.shared) : [];
  const todo = {};
  const cards = services.map(s => {
    const own = s.dishes.filter(d => !d.preview && !(many && d.shared));
    moMarks = new Set(s.dishes.filter(d => !d.preview).map(d => d.type || 'veg')).size > 1;
    const kitchen = ev.outsourced ? [] : own.filter(d => d.part || (!d.head && !d.src));
    const cs = ev.outsourced ? [] : rows.filter(r => r.svc?.id === s.id);
    const bs = buys.filter(r => r.svc === s.id || (!many && r.svc === ''));
    const stages = mealStages(ev, cs, bs, rows), total = cs.length + bs.length;
    todo[s.id] = !ev.outsourced && !eventOver(ev) && mealToDo(s, stages);
    const facts = [s.date ? fmtDate(s.date) : '', s.time || '', s.guests ? `${s.guests} guests` : '', own.length ? `${own.length} dish${own.length > 1 ? 'es' : ''}` : ''].filter(Boolean).join(' · ');
    // the label read out for the Edit button is plain text: tr() gives markup, which cannot go inside an attribute
    const title = noMeals ? tr('Menu', 'मेनू') : esc(svcTitle(s, services)), plainTitle = noMeals ? 'Menu' : esc(svcTitle(s, services));
    const kRow = kitchenRow(ev, s, kitchen);
    const list = kRow + cs.map(r => moCounterRow(ev, r, rows)).join('') + bs.map(r => moBuyRow(ev, r)).join('');
    const tplLine = s.fromTemplate
      ? `<div class="meta svc-from" data-nl>${tr(`From ${esc(s.template.name)} menu · ${s.dishes.filter(d => d.preview).length} dishes · not confirmed yet`, `${esc(s.template.name)} मेनू · अजून पक्के नाही`)}</div>`
      : s.template ? `<div class="meta svc-tpl">${tr(`Started from ${esc(s.template.name)} menu`, `${esc(s.template.name)} मेनूवरून`)}</div>` : '';
    return `<div class="card svc-card mo-card" data-svc="${esc(s.id)}" data-meal-menu="${esc(s.meal || 'all')}"${many && s.id !== sel ? ' hidden' : ''}>
      <div class="mo-h"><div class="title-sm">${title}</div>
        <button type="button" class="btn-sm mo-edit" ${noMeals ? 'data-action="menu-edit"' : `data-action="svc-edit" data-id="${esc(s.id)}"`} aria-label="Edit ${plainTitle} menu">${icon('pencil', 14)}${tr('Edit', 'बदला')}</button></div>
      ${facts ? `<div class="meta" data-nl>${esc(facts)}</div>` : ''}
      ${s.fromTemplate ? `<div class="mo-prog"><span class="chip due" data-preview>${tr('Preview · not saved', 'फक्त पाहणी')}</span></div>` : total && eventOver(ev) && stages.order ? `<div class="mo-prog"><span class="chip" data-progress data-over>${tr(`Event over · ${stages.order} order${stages.order > 1 ? 's' : ''} not recorded`, `कार्यक्रम झाला · ${stages.order} ऑर्डर नोंदल्या नाहीत`)}</span></div>` : total ? `<div class="mo-prog">${stagesLine(stages)}</div>` : own.length && !ev.outsourced ? `<div class="mo-prog"><span class="chip" data-progress>${tr('Nothing to order: all from our kitchen', 'ऑर्डर नाही: सर्व आपल्या किचनमध्ये')}</span></div>` : ''}
      ${s.fromTemplate ? `<div class="list mo-list"><div class="row mo-row" data-preview-row><div class="row-body">
        <div class="mo-top"><div class="title-sm">${tr('Package dishes', 'पॅकेजचे पदार्थ')}</div><button type="button" class="btn-sm" data-action="svc-use" data-id="${esc(s.id)}">${icon('check', 16)}${tr('Use these dishes', 'हे पदार्थ घ्या')}</button></div>
        <div class="meta mo-dishes">${moCourses(ev, s.dishes.filter(d => d.preview))}</div>${tplLine}</div></div></div>` : ''}
      ${ev.outsourced && own.length ? dishCourses(own) : ''}
      ${list ? `<div class="list mo-list">${list}</div>` : !own.length && !s.fromTemplate ? `<div class="meta">${tr('No dishes yet', 'अजून पदार्थ नाहीत')}</div>` : ''}
      ${s.fromTemplate ? '' : tplLine}
    </div>`;
  }).join('');
  const tabs = many ? `<div class="meal-tabs" id="meal-tabs" role="tablist" aria-label="Meals" style="--tabs:${Math.min(services.length, 4)}">${services.map(s => `<button type="button" class="f-chip" role="tab" data-action="meal-tab" data-id="${esc(s.id)}" aria-selected="${s.id === sel}" aria-pressed="${s.id === sel}"${todo[s.id] ? ` data-todo aria-label="${esc(svcTitle(s, services))}, needs action"` : ''}>${esc(svcTitle(s, services))}</button>`).join('')}</div>` : '';
  moMarks = new Set(dishes.map(d => d.type || 'veg')).size > 1;
  const sharedBuys = many ? buys.filter(r => r.svc === '') : [];
  const outRow = ev.outsourced && rows.length ? `<div class="card list">${rows.map(r => moCounterRow(ev, r, rows)).join('')}
      <div class="meta" style="padding:var(--s3) 0">${tr('Outsourced event: the full menu goes to the caterer doing the event.', 'आउटसोर्स कार्यक्रम: संपूर्ण मेनू त्या केटररला जातो.')}</div></div>` : '';
  const tip = !ev.outsourced && dishes.some(d => !isUnassigned(ev, d)) ? `<div class="meta guide mo-tip">${tr('Tap a dish to change where it comes from', 'पदार्थ कुठून येतो ते बदलण्यासाठी टॅप करा')}</div>` : '';
  // Two ways in, as before: Add menu (one meal) and Edit (every meal at once, e.g. a pasted menu with meal headings)
  return `<div class="sec"><span class="sec-title">Menu & orders – मेनू व ऑर्डर</span>
      <div class="row-btns mo-btns">${noMeals ? '' : `<button type="button" class="btn-sm" data-action="svc-add">${icon('plus', 16)}${tr('Add menu', 'मेनू जोडा')}</button>`}
        <button type="button" class="btn-sm" data-action="menu-edit" aria-label="Edit the whole menu, every meal">${icon('pencil', 16)}${tr('All meals', 'सर्व जेवण')}</button></div></div>
    ${approvalBar(ev)}
    ${changedElsewhere ? `<div class="card pad due-note" role="status">${tr('This menu was changed in an older version of the app. Check each meal before sending it to the client or vendors.', 'हा मेनू जुन्या आवृत्तीत बदलला. पाठवण्याआधी प्रत्येक जेवण तपासा.')}</div>` : ''}
    <div class="mo" id="menu-orders">${outRow}${tabs}
      <div class="svc-list" id="meal-menus">${cards}
        ${shared.length ? `<div class="meta svc-shared" data-nl>${tr('Every meal', 'सर्व जेवण')}: ${sepJoin(shared.map(d => moDish(ev, d, kitchenName(d))))}</div>` : ''}
        ${sharedBuys.length ? `<div class="card list mo-list" data-shared-buys>${sharedBuys.map(r => moBuyRow(ev, r, true)).join('')}</div>` : ''}
        ${unassigned.length ? `<div class="card pad due-note" id="svc-unassigned"><div class="title-sm">${tr('Not in any meal', 'कोणत्याही जेवणात नाही')}</div>
          <div class="meta" data-nl>${esc(unassigned.map(d => `${d.name} (${MEALS[d.meal] || d.meal})`).join(', '))}</div>
          <div class="meta">${tr('Their meal is no longer in this event. They are kept, but not served or ordered. Choose a meal for them in Event menu.', 'त्यांचे जेवण आता कार्यक्रमात नाही. ठेवले आहेत, पण वाढले/ऑर्डर होत नाहीत.')}</div></div>` : ''}
        ${tip}
      </div>${other}</div>`;
}

/* ── CLIENT-APPROVED MENU (event page) ── */
// A meal's name in a kept copy: "Dinner 2 · 06 Dec 2026" when the copy has more than one dinner or its own date
function snapLabel(ev, snap, s) {
  const same = (snap.services || []).filter(x => x.meal === s.meal);
  return (MEALS[s.meal] || 'Menu') + (same.length > 1 ? ` ${same.findIndex(x => x.id === s.id) + 1}` : '') + (same.length > 1 || (s.date && s.date !== ev.date) ? ` · ${fmtDate(s.date || ev.date)}` : '');
}
const FACT = { date: 'Date', time: 'Time', guests: 'Guests', rate: '₹ / plate' };
// One dish's change, in words: who makes it, its diet marks, its food type or its course
function dishChangeText(c) {
  const name = { type: v => TYPE_NAME[v] || 'not set', course: v => CAT_NAME[v] || v || 'not set', counter: v => short(v) || 'Our kitchen', diet: v => v || 'no marks', source: v => SRC_NAME[v] || v }[c.what];
  return `${c.what === 'type' ? 'food type ' : c.what === 'course' ? 'course ' : c.what === 'source' ? 'sourcing ' : ''}${esc(name(c.from))} → ${esc(name(c.to))}${c.internal ? ` <span class="meta">(${tr('internal, not for the client', 'अंतर्गत')})</span>` : ''}`;
}
const factVal = (k, v) => v === '' ? '–' : k === 'date' ? fmtDate(v) : k === 'rate' ? fmtCurrency(v) : String(v);
function menuDiffHtml(ev, diff, newer, older) {
  if (!diff.meals.length) return `<div class="meta">${tr('No changes.', 'बदल नाहीत.')}</div>`;
  const lab = m => m.shared ? 'Every meal' : snapLabel(ev, m.gone ? older : newer, (m.gone ? older : newer).services.find(s => s.id === m.id) || m);
  return diff.meals.map(m => `<div class="mv-meal"><div class="title-sm">${esc(lab(m))}${m.isNew ? ` <span class="meta">· ${tr('new', 'नवीन')}</span>` : ''}${m.gone ? ` <span class="meta">· ${tr('removed', 'काढले')}</span>` : ''}</div>
    ${m.facts.map(f => `<div class="mv-line"><span class="sym c" aria-label="changed">~</span><span>${FACT[f.what]} ${esc(factVal(f.what, f.from))} → ${esc(factVal(f.what, f.to))}</span></div>`).join('')}
    ${m.added.map(n => `<div class="mv-line"><span class="sym p" aria-label="added">+</span><span data-nl>${esc(n)}</span></div>`).join('')}
    ${m.removed.map(n => `<div class="mv-line"><span class="sym m" aria-label="removed">−</span><span data-nl>${esc(n)}</span></div>`).join('')}
    ${m.changed.map(c => `<div class="mv-line"><span class="sym c" aria-label="changed">~</span><span data-nl>${esc(c.name)}: ${dishChangeText(c)}</span></div>`).join('')}
  </div>`).join('');
}
function approvalBar(ev) {
  if (eventOver(ev)) return '';   // 6.3.1: a past event is not asked for menu approval any more
  const st = menuSinceApproved(ev), last = st.last;
  if (!last && !st.now.services.some(s => s.dishes.length) && !st.now.shared.length) return '';
  // Escape only what was typed (who approved); the line itself is tr()'s English/Marathi markup and must stay HTML
  const when = last ? esc(`${fmtDate(localDay(last.at))} · ${last.by}${last.who ? ` (${last.who})` : ''}`) : '';
  const text = !last ? tr('Not approved by the client yet', 'ग्राहकाने अजून मान्य केला नाही')
    : !st.count ? tr(`Approved v${last.n} · ${when}`, `मान्य आवृत्ती ${last.n} · ${when}`)
    : tr(`Changed since approved v${last.n} · ${st.count} change${st.count > 1 ? 's' : ''}`, `मान्य आवृत्ती ${last.n} नंतर ${st.count} बदल`);
  return `<div class="card pad ma-bar ${!last ? '' : st.count ? 'due-note' : 'ok-note'}" id="menu-approval" role="status">
    <div class="meta ma-text" data-nl>${!last ? '' : st.count ? '' : icon('check', 16)}<span>${text}</span></div>
    <div class="row-btns">${!last || st.count ? `<button type="button" class="btn-sm" data-action="menu-approve">${tr(!last ? 'Mark approved' : 'Review & approve', !last ? 'मान्य झाले' : 'तपासा व मान्य')}</button>` : ''}
      <button type="button" class="btn-sm" data-action="menu-send">${icon('message', 16)}${tr('Send menu', 'मेनू पाठवा')}</button>
      ${last ? `<button type="button" class="btn-sm" data-action="menu-versions">${tr(`Versions (${approvedMenus(ev).length})`, `आवृत्त्या (${approvedMenus(ev).length})`)}</button>` : ''}</div>
  </div>`;
}
function openApproveSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const st = menuSinceApproved(ev), n = (st.last?.n || 0) + 1;
  const dishes = st.now.services.reduce((k, s) => k + s.dishes.length, 0) + st.now.shared.length;
  if (!dishes) { showToast('Add the dishes first – आधी पदार्थ जोडा', 'error'); return; }
  const pending = st.now.pending.map(id => st.now.services.find(s => s.id === id)).filter(Boolean);
  q('ma-mtitle').textContent = `Client approved the menu? · version ${n} – मान्य`;
  q('ma-body').innerHTML = `
    <div class="meta" style="margin-bottom:var(--s2)">${st.last ? tr(`Changes since approved version ${st.last.n}:`, `आवृत्ती ${st.last.n} नंतरचे बदल:`) : tr(`First approved version: ${st.now.services.length} meal${st.now.services.length > 1 ? 's' : ''}, ${dishes} dishes.`, `पहिली मान्य आवृत्ती.`)}</div>
    ${st.last ? menuDiffHtml(ev, st, st.now, st.last) : ''}
    ${pending.length ? `<div class="card pad due-note" style="margin-top:var(--s2)">${tr(`Not included: ${pending.map(s => snapLabel(ev, st.now, s)).join(', ')} only ${pending.length > 1 ? 'have' : 'has'} a library menu shown, not confirmed. Use its dishes first to include them.`, 'पक्के न केलेले मेनू समाविष्ट नाहीत.')}</div>` : ''}
    <div class="meta" style="margin-top:var(--s3)">${tr('The approved copy is kept as it is; later changes are approved as a new version. Nothing is sent to anyone.', 'मान्य प्रत तशीच ठेवली जाते. काहीही पाठवले जात नाही.')}</div>`;
  q('ma-by').value = ''; q('ma-who').value = '';
  q('btn-save-approval').textContent = `Save approved version ${n} – जतन`;
  clearFieldErrors();
  openSheet('ma-modal');
}
async function saveApproval() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const by = qv('ma-by'), who = qv('ma-who').trim();
  if (!by) { showFieldErrors({ 'ma-by': 'Written or verbal? – कसे मान्य केले?' }); return; }
  if (by === 'verbal' && !who) { showFieldErrors({ 'ma-who': 'For a verbal approval, write who approved – कोणी?' }); return; }
  const v = approvedVersion(ev, { by, who });
  const btn = q('btn-save-approval'), label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Saving… – जतन होत आहे';
  try { await patchEvent(ev.id, { menuApproved: [...approvedMenus(ev), v] }); }
  catch (e) { btn.disabled = false; btn.textContent = label; showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  btn.disabled = false; btn.textContent = label;
  closeModals(); showToast(`Menu approved as version ${v.n} – मान्य आवृत्ती ${v.n}`); refreshCurrent();
}
function openVersionsSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const list = approvedMenus(ev);
  q('mv-body').innerHTML = [...list].reverse().map(v => {
    const prev = list[v.n - 2] || null, d = menuDiff(prev, v);
    return `<details class="mv-ver"${v.n === list.length ? ' open' : ''}><summary><span class="title-sm">${tr(`Version ${v.n}`, `आवृत्ती ${v.n}`)}</span>
      <span class="meta">${fmtDate(localDay(v.at))} · ${esc(v.by)}${v.who ? ` (${esc(v.who)})` : ''} · ${v.services.reduce((k, s) => k + s.dishes.length, 0) + v.shared.length} dishes</span></summary>
      <div class="mv-diff">${prev ? `<div class="meta">${tr(`Changes from version ${prev.n}:`, `आवृत्ती ${prev.n} पासूनचे बदल:`)}</div>${menuDiffHtml(ev, d, v, prev)}` : menuDiffHtml(ev, d, v, null)}</div></details>`; }).join('');
  openSheet('mv-modal');
}

/* ── CLIENT DOCUMENTS: menu annexure to a quotation, menu on its own (PDF or WhatsApp) ── */
/* A client document shows the menu from one approved version (or the current menu, clearly marked as a draft): each
   meal with its date, time and guests, and the dish names with diet marks. Never the kitchen or counter that makes a
   dish, vendors, costs, rates or margins. When it is marked sent, the exact content and layout are kept, so printing
   it again later shows what went to the client. */
const DOC_LAYOUT = 1;
const clientDish = d => ({ name: d.name, ...(d.diet?.length ? { diet: [...d.diet] } : {}) });
function menuSource(ev, v) {
  if (v === 'draft') return { src: menuSnapshot(ev), label: 'Draft menu – not yet approved by the client' };
  const ver = approvedMenus(ev).find(x => x.id === v);
  return ver ? { src: ver, label: `Menu version ${ver.n} · approved ${fmtDate(localDay(ver.at))}` } : null;
}
function clientMenu(ev, v) {
  const m = menuSource(ev, v); if (!m) return null;
  // A meal served only the dishes common to every meal is still listed (its dishes are under "Served at every meal")
  const shared = m.src.shared || [];
  return { v, label: m.label, meals: m.src.services.filter(s => s.dishes.length || shared.length).map(s => ({ title: snapLabel(ev, m.src, s),
      when: [s.date && s.date !== ev.date ? fmtDate(s.date) : '', s.time || ''].filter(Boolean).join(' · '), guests: s.guests || 0, dishes: s.dishes.map(clientDish) })),
    shared: shared.map(clientDish) };
}
const dietText = d => (d.diet || []).map(k => DIET_NAME[k] || k).join(', ');
function clientMenuHtml(cm) {
  return `<div class="pd-menu-label">${esc(cm.label)}</div>
    ${cm.meals.map(m => `<section class="pd-meal"><h2>${esc(m.title)}</h2>${m.when || m.guests ? `<div class="pd-muted">${esc([m.when, m.guests ? `${m.guests} guests` : ''].filter(Boolean).join(' · '))}</div>` : ''}
      ${m.dishes.length ? '' : '<div class="pd-muted">Dishes served at every meal (listed below)</div>'}<ul>${m.dishes.map(d => `<li>${esc(d.name)}${d.diet ? ` <span class="pd-muted">(${esc(dietText(d))})</span>` : ''}</li>`).join('')}</ul></section>`).join('')}
    ${cm.shared.length ? `<section class="pd-meal"><h2>Served at every meal</h2><ul>${cm.shared.map(d => `<li>${esc(d.name)}${d.diet ? ` <span class="pd-muted">(${esc(dietText(d))})</span>` : ''}</li>`).join('')}</ul></section>` : ''}`;
}
function clientMenuText(cm) {
  const L = [cm.label];
  for (const m of cm.meals) { L.push('', `*${m.title}*${m.when ? ` · ${m.when}` : ''}${m.guests ? ` · ${m.guests} guests` : ''}`); if (!m.dishes.length) L.push('_Dishes served at every meal (listed below)_'); for (const d of m.dishes) L.push(`• ${d.name}${d.diet ? ` (${dietText(d)})` : ''}`); }
  if (cm.shared.length) { L.push('', '*Served at every meal*'); for (const d of cm.shared) L.push(`• ${d.name}${d.diet ? ` (${dietText(d)})` : ''}`); }
  return L.join('\n');
}
// Business letterhead shared by the quotation and the menu
function docHead(p) {
  return `<header class="pd-head"><div><div class="pd-biz">${esc(p.name || 'Your business name')}</div>${p.tagline ? `<div class="pd-muted">${esc(p.tagline)}</div>` : ''}</div>
      <div class="pd-contact">${[p.contact && `Contact: ${p.contact}`, p.address, p.phone, p.email].filter(Boolean).map(esc).join('<br>')}${p.gstin ? `<br>GSTIN ${esc(p.gstin)}` : ''}</div></header>`;
}
function menuDocHtml(ev, cm, profile, { date, draft = false, eventInfo }) {
  const E = eventInfo || ev;
  return `<div class="pd">
    ${draft ? '<div class="pd-draft">DRAFT – menu not yet approved by the client</div>' : ''}
    ${docHead(profile || {})}
    <h1 class="pd-title">Menu</h1>
    <div class="pd-meta"><div><b>${esc(E.name)}</b><br>${fmtDate(E.date)}${E.venue ? ` · ${esc(E.venue)}` : ''}</div><div class="n">Date ${fmtDate(date)}</div></div>
    ${clientMenuHtml(cm)}
    ${profile?.footer ? `<footer class="pd-foot">${esc(profile.footer)}</footer>` : ''}
  </div>`;
}
function printDoc(html) {
  q('print-doc').innerHTML = html;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  try { window.print(); } finally { setTimeout(done, 1500); }
}
function needProfile(profile, what, back = null) {
  if (profile.name) return false;
  askSheet({ title: 'Add your business details first – आधी व्यवसाय तपशील', message: `The ${what} shows your business name, address, phone and GSTIN at the top. None are saved yet, so the PDF would have no name on it. It takes a minute and is asked only once.`,
    actions: [{ label: 'Add business details – तपशील भरा', value: true, style: 'btn-primary' }] }).then(ok => { if (ok) closeOverlay().then(() => { openProfile(); afterProfile = back; }); });
  return true;
}

/* ── SEND THE MENU TO THE CLIENT (menu only) ── */
// The date on the PDF last printed from this sheet, for that exact menu: kept with the copy when it is marked sent, so a
// menu printed before midnight and marked sent after it keeps the date the client saw
let mdPrinted = null;
const mdKey = cm => `${cm.v}
${clientMenuText(cm)}`;
function openMenuDocSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  mdPrinted = null;
  const vers = [...approvedMenus(ev)].reverse();
  q('md-ver').innerHTML = vers.map(v => `<option value="${esc(v.id)}">Version ${v.n} · approved ${fmtDate(localDay(v.at))}</option>`).join('')
    + `<option value="draft">Current menu – not yet approved</option>`;
  q('md-ver').value = vers[0]?.id || 'draft';
  renderMenuDocSheet();
  openSheet('md-modal');
}
function renderMenuDocSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const cm = clientMenu(ev, qv('md-ver'));
  q('md-preview').textContent = cm ? clientMenuText(cm) : '';
  const issued = [...(ev.menuDocs || [])].reverse();
  q('md-issued').innerHTML = issued.length ? `<div class="label" style="margin:var(--s3) 0 var(--s1)">${tr('Sent before', 'आधी पाठवलेले')}</div>`
    + issued.map(d => `<div class="row" style="min-height:48px"><div class="row-body"><div class="title-sm">${esc(d.menu.label)}</div><div class="meta">${tr(`Sent ${fmtDate(localDay(d.at))}`, `पाठवले ${fmtDate(localDay(d.at))}`)}</div></div>
        <button type="button" class="btn-sm" data-md-reprint="${esc(d.id)}">${icon('download', 16)}${tr('Print again', 'पुन्हा')}</button></div>`).join('') : '';
}
function printMenuDoc() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const profile = getProfile(); if (needProfile(profile, 'menu')) return;
  const cm = clientMenu(ev, qv('md-ver')); if (!cm) return;
  const date = today(); mdPrinted = { key: mdKey(cm), date };
  printDoc(menuDocHtml(ev, cm, profile, { date, draft: cm.v === 'draft' }));   // an approved version prints clean; the current menu says DRAFT
}
function shareMenuDoc() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const cm = clientMenu(ev, qv('md-ver')); if (!cm) return;
  const text = `Menu for ${ev.name} – ${evWhere(ev)}\n\n${clientMenuText(cm)}`, phone = phoneDigits(ev.mobile);
  composeWa({ title: 'Send the menu – मेनू पाठवा', text, phone, note: 'Changing the words here does not change the saved menu.' }).then(r => {
    if (r === 'wa') showToast('WhatsApp opened. Tap "I have sent it" after you send it, to keep a copy – पाठवल्यावर नोंदवा');
  });
}
async function markMenuDocSent() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const cm = clientMenu(ev, qv('md-ver')); if (!cm) return;
  const prof = getProfile();
  const date = mdPrinted?.key === mdKey(cm) ? mdPrinted.date : today();
  const doc = { id: uid('MD'), at: new Date().toISOString(), date, v: cm.v, layout: DOC_LAYOUT, menu: cm, text: clientMenuText(cm),
    event: { name: ev.name, date: ev.date, venue: ev.venue || '' }, ...(Object.keys(prof).length ? { profile: prof } : {}) };
  try { await patchEvent(ev.id, { menuDocs: [...(ev.menuDocs || []), doc] }); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  renderMenuDocSheet(); refreshCurrent();
  showToast('Copy kept: printing it again shows exactly this menu – प्रत ठेवली');
}
function reprintMenuDoc(id) {
  const ev = D.events.find(e => e.id === curRef); const d = ev?.menuDocs?.find(x => x.id === id); if (!d) return;
  const profile = d.profile || getProfile(); if (needProfile(profile, 'menu')) return;
  printDoc(menuDocHtml(ev, d.menu, profile, { date: d.date || localDay(d.at), eventInfo: d.event, draft: d.v === 'draft' }));   // the issue date kept with it (older copies: the local day kept); sent unapproved: still says DRAFT
}

/* ── ADD OR CHANGE A MEAL'S MENU ── */
/* One sheet, in order: 1 the meal (each service of the event; a repeated meal shows its date; the stable service id is
   used inside), 2 a menu from the Menu Library (best matches for that meal first, each with its dish count) or a new
   one, 3 the dishes by course, editable, 4 save for this event only, or also as a new library menu. Dishes the meal
   already has stay unless you choose to replace them, and an existing library menu is never changed. Nothing is
   saved until the Save button, which names the meal. */
let svcState = null;
const LIVE_HEADS = () => EXPENSE_HEADS['Live Counter'].filter(h => !/counter setup/i.test(h));
/* Where a dish comes from (4.28.0): our kitchen (no counter), a vendor's live counter (its counter), bought ready-made
   or bought and finished by us (`src`). One select in the menu editors; no supplier is asked here (that is the order). */
const SRC_OPTS = [['@buy', 'Buy ready-made – तयार विकत'], ['@finish', 'Buy & finish – विकत, आपण तयार करू']];
const SRC_NAME = { kitchen: 'Our kitchen', buy: 'Buy ready-made', finish: 'Buy & finish', counter: 'Counter' };
const whoValue = d => d.src ? '@' + d.src : d.head || (d.at === 'venue' ? '@venue' : '');
function setWho(d, v) { delete d.part; delete d.at;
  if (v === '@buy' || v === '@finish') { d.src = v.slice(1); d.head = ''; } else if (v === '@venue') { delete d.src; d.head = ''; d.at = 'venue'; } else { delete d.src; d.head = v; } d.manual = true; }
const svcDishKey = list => list.map(d => JSON.stringify([d.name.trim(), d.cat || '', d.type || '', d.diet || [], d.head || '', d.src || '', d.part || false, d.at || ''])).join('\n');
function svcLabel(ev, s, all) {
  const repeat = all.filter(x => x.meal === s.meal).length > 1, other = s.date && s.date !== ev.date;
  return svcTitle(s, all) + (repeat || other ? ` · ${fmtDate(s.date || ev.date)}` : '');
}
// Limits for a meal's guests and price per plate in the meal menu sheet (6.1.0 review: reasonable, never overflowing)
const SVC_MAX_GUESTS = 100000, SVC_MAX_RATE = 100000;
const svcDirty = () => !!svcState?.id && (svcDishKey(svcState.draft) !== svcState.base || q('svc-date').value !== svcState.date0 || q('svc-time').value !== svcState.time0 || q('svc-tpl').value !== svcState.tpl0
  || q('svc-guests').value !== svcState.guests0 || q('svc-rate').value !== svcState.rate0);
/* 6.8.5: a second sitting, or a meal on another day (a two-day wedding, a festival): a repeated meal of the same event, with
   its own date, guests, price and dishes. It exists only once its menu is saved. */
let svcNew = null;
const svcList = ev => { const all = eventServices(ev).services; return svcNew?.evId === ev.id && !all.some(s => s.id === svcNew.s.id) ? [...all, svcNew.s] : all; };
async function addSitting() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const all = eventServices(ev).services, meal = await askSheet({ title: 'Which meal? – कोणते जेवण?', message: 'Another sitting, or a meal on another day of this event. You set its date, guests and dishes next.',
    actions: Object.keys(MEALS).map(m => ({ label: MEAL_NAME(m), value: m, style: 'btn-secondary' })), cancel: 'Go back – मागे' });
  if (!meal) { q('svc-meal').value = svcState?.id || ''; return; }
  const first = all.find(s => s.meal === meal), next = new Date((ev.date || today()) + 'T00:00:00'); next.setDate(next.getDate() + 1);
  svcNew = { evId: ev.id, s: { id: uid('SV'), meal, main: false, date: localDay(next), guests: first?.guests || 0, rate: first?.rate || 0, template: null, dishes: [] } };
  fillSvcMeals(ev, svcNew.s.id); loadService(svcNew.s.id);
}
// A repeated meal can be taken away again, unless something was ordered or booked for it
async function removeSitting() {
  const ev = D.events.find(e => e.id === curRef), id = svcState?.id, s = ev && svcList(ev).find(x => x.id === id); if (!s || s.main) return;
  if (svcNew?.s.id === id) { svcNew = null; svcState = { id: '' }; closeModals(); return; }
  const used = [...(ev.orders || []), ...(ev.purchases || []), ...(ev.labour?.rows || [])].some(x => x.svc === id && x.status !== 'cancelled');
  if (used) { showToast('This meal has orders, purchases or a cook: cancel or move them first. – आधी ऑर्डर रद्द करा', 'error'); return; }
  if (!await askSheet({ title: `Remove ${svcState.label}? – काढायचे?`, message: 'This meal and its dishes are removed from the event.', actions: [{ label: 'Remove – काढा', value: true, style: 'btn-danger' }] })) return;
  const patch = applyServices(ev, eventServices(ev).services.filter(x => x.id !== id).map(x => ({ ...x, dishes: x.dishes.filter(d => !d.preview) })));
  const nextP = billParts(syncServices({ ...ev, ...patch })).totalP;
  if (ev.billFrom === 'calc' && !ev.recon && !(ev.quotes || []).some(x => x.status === 'accepted') && nextP > 0 && nextP !== toPaise(ev.billing || 0))
    Object.assign(patch, { billing: nextP / 100, billChanges: [...(ev.billChanges || []), { at: new Date().toISOString(), from: Number(ev.billing) || 0, to: nextP / 100, reason: 'Meal removed' }], ...gstForBill(ev, nextP / 100) });
  try { await patchEvent(ev.id, patch); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  svcState = null; closeModals(); refreshCurrent(); showToast('Meal removed – जेवण काढले');
}
function fillSvcMeals(ev, pick) {
  const all = svcList(ev);
  q('svc-meal').innerHTML = `<option value="">Choose a meal – जेवण निवडा</option>` + all.map(s => {
    const n = s.dishes.filter(d => !d.shared && !d.preview).length;
    return `<option value="${esc(s.id)}">${esc(svcLabel(ev, s, all))} · ${n ? `${n} dish${n > 1 ? 'es' : ''}` : 'no dishes yet'}</option>`; }).join('')
    + (all.some(s => s.meal) ? '<option value="__more">+ Another day or sitting – दुसरा दिवस / पंगत</option>' : '');
  q('svc-meal').value = pick;
}
function openServiceSheet(id = '') {
  svcNew = null;
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const all = eventServices(ev).services;
  svcState = { id: '' };
  const pick = id || (all.length === 1 ? all[0].id : '');
  fillSvcMeals(ev, pick);
  loadService(pick);
  openSheet('svc-modal');
}
function libraryOptions(meal, sel) {
  const g = menusForMeal(meal), opt = m => `<option value="${esc(m.id)}"${m.id === sel ? ' selected' : ''}>${esc(m.name)} · ${(m.items || []).length} dishes</option>`;
  const kept = sel && !allMenus().some(m => m.id === sel) && menuById(sel) ? opt(menuById(sel)) : '';
  // 6.1.0: the empty choice says how many packages suit this meal, so breakfast and high tea packages are found (owner, 29 Nov 2026)
  return `<option value="">${g.suited.length ? `Choose a package · ${g.suited.length} for ${esc(MEALS[meal] || 'this meal')} – पॅकेज निवडा` : 'No package – पॅकेज नाही'}</option>${kept}`
    + (g.suited.length ? `<optgroup label="For ${MEALS[meal] || 'this meal'}">${g.suited.map(opt).join('')}</optgroup>` : '')
    + (g.general.length ? `<optgroup label="Any meal">${g.general.map(opt).join('')}</optgroup>` : '')
    + (g.other.length ? `<optgroup label="Other meals">${g.other.map(opt).join('')}</optgroup>` : '')
    + `<option value="__new">+ Create new menu – नवीन मेनू</option>`;
}
function loadService(id) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const all = svcList(ev), s = all.find(x => x.id === id);
  q('svc-body').hidden = !s; q('btn-svc-remove').hidden = !s || s.main || (!s.main && !s.meal);
  if (!s) { svcState = { id: '' }; setServiceTitle('Add a menu – मेनू जोडा', 'Save menu – जतन करा', true); return; }
  const own = s.dishes.filter(d => !d.shared && !d.preview).map(({ ref, ...d }) => d);
  const label = svcLabel(ev, s, all);
  q('svc-date').value = s.date || ev.date || ''; q('svc-time').value = s.time || '';
  q('svc-tpl').innerHTML = libraryOptions(s.meal || 'dinner', s.template?.id || '');
  q('svc-libname').value = ''; q('svc-libprice').value = ''; clearFieldErrors();
  // Guests and price per plate of this meal (6.1.0): the same numbers as in Edit event; fixed once guests are being counted
  const counting = guestCountStatus(ev, s.meal || 'all').started;
  q('svc-guests').value = s.guests > 0 ? String(s.guests) : ''; q('svc-rate').value = s.rate > 0 ? String(s.rate) : '';
  q('svc-guests').disabled = q('svc-rate').disabled = counting;
  q('svc-gr-note').hidden = !counting; q('svc-gr-note').textContent = counting ? 'Guests are being counted at the event: guests and price stay as booked – मोजणी सुरू' : '';
  svcState = { id: s.id, meal: s.meal, label, rate: s.rate || 0, guests0: q('svc-guests').value, rate0: q('svc-rate').value, main: !!s.main, existing: own.length, draft: structuredClone(own), base: svcDishKey(own), shared: s.dishes.filter(d => d.shared).map(d => d.name),
    date0: q('svc-date').value, time0: '' + (s.time || ''), tpl0: q('svc-tpl').value, from: '', mode: 'event' };
  // A meal whose library menu was chosen but has no dishes yet: its dishes are shown to review (saved only with Save)
  if (!own.length && s.fromTemplate) svcState.draft = s.dishes.filter(d => d.preview).map(d => ({ name: d.name, ...dishSource(d.name, learnedDishes(D.events)) })), svcState.from = s.template.name, svcState.previewKey = svcDishKey(svcState.draft);
  q('svc-facts').textContent = [own.length ? `${own.length} dish${own.length > 1 ? 'es' : ''} saved` : 'No dishes saved yet'].filter(Boolean).join(' · ');
  setServiceMode('event');
  setServiceTitle(`${label} menu – मेनू`, `Save ${label} menu – जतन करा`, false);
  q('svc-add').value = '';
  renderServiceSheet();
}
function setServiceTitle(title, button, disabled) {
  q('svc-mtitle').textContent = title;
  const b = q('btn-save-svc'); b.textContent = button; b.disabled = disabled;
}
function setServiceMode(mode) {
  if (!svcState?.id) return;
  svcState.mode = mode;
  q('svc-save').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.save === mode)));
  q('svc-lib').hidden = mode !== 'library';
  if (mode === 'library' && !q('svc-libprice').value && svcState.rate) q('svc-libprice').value = svcState.rate;
}
// The chosen library menu: added straight in when the meal has no dishes yet; otherwise only on a tap (add or replace)
function chooseServiceMenu() {
  if (!svcState?.id) return;
  const v = q('svc-tpl').value;
  // Dishes only listed from the previous menu choice (never saved, not edited) give way to the new choice
  if (!svcState.existing && svcState.previewKey && svcState.previewKey === svcDishKey(svcState.draft)) { svcState.draft = []; svcState.from = ''; svcState.previewKey = ''; }
  if (v === '__new') { setServiceMode('library'); q('svc-libname').focus({ preventScroll: false }); renderServiceSheet(); return; }
  const tpl = v ? menuById(v) : null;
  if (tpl && !svcState.draft.length) { addServiceDishes(tpl.items || [], tpl.name); return; }
  renderServiceSheet();
}
function renderServiceSheet() {
  if (!svcState?.id) return;
  const outsourced = !!D.events.find(e => e.id === curRef)?.outsourced;
  const v = q('svc-tpl').value, tpl = v && v !== '__new' ? menuById(v) : null;
  const d = svcState.draft, missing = tpl ? (tpl.items || []).filter(n => !d.some(x => x.name.toLowerCase() === n.toLowerCase())) : [];
  q('svc-tpl-note').innerHTML = v === '__new'
    ? `<div class="meta">${tr('A new library menu is made from the dishes below when you save. Give it a name and a price per plate under Save.', 'खालील पदार्थांतून नवीन मेनू बनेल.')}</div>`
    : tpl && missing.length && d.length
    ? `<div class="svc-from"><div class="meta">${tr(svcState.existing
        ? `${esc(svcState.label)} has ${d.length} dish${d.length > 1 ? 'es' : ''}; they stay unless you replace them. ${esc(tpl.name)} has ${missing.length} more.`
        : `${d.length} dish${d.length > 1 ? 'es are' : ' is'} listed below, not saved yet; they stay unless you replace them. ${esc(tpl.name)} has ${missing.length} more.`, `${d.length} पदार्थ तसेच राहतील.`)}</div>
        <div class="row-btns"><button type="button" class="btn-sm" id="btn-svc-addtpl">${icon('plus', 16)}${tr(`Add ${missing.length}`, `${missing.length} जोडा`)}</button>
        <button type="button" class="btn-sm" id="btn-svc-replace">${tr(`Replace with ${esc(tpl.name)}`, 'बदला')}</button></div></div>`
    : svcState.from ? `<div class="meta">${tr(`${d.length} dishes from ${esc(svcState.from)} below. Nothing is saved until you tap Save.`, `${esc(svcState.from)} मधील पदार्थ. जतन केल्यावरच साठवले जातील.`)}</div>` : '';
  const opt = (list, val) => list.map(([k, label]) => `<option value="${esc(k)}"${k === val ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const row = (x, i) => {
    const marks = (x.diet || []).map(k => DIET_NAME[k]), open = svcState.dietOpen?.has(i);
    return `<div class="svc-dish field" data-sd="${i}">
      <div class="svc-dish-h"><input type="text" data-k="name" value="${esc(x.name)}" maxlength="200" aria-label="Dish name"><button type="button" class="icon-btn" data-sd-del="${i}" aria-label="Remove ${esc(x.name)}">${icon('x', 16)}</button></div>
      <div class="svc-dish-who">
        ${outsourced ? '' : `<select data-k="head" aria-label="${esc(x.name)}: prepared by"><option value="">Our kitchen – आपले किचन</option>${opt([['@venue', 'We cook it at the venue – साइटवर'], OUT_PICK], whoValue(x))}${opt(SRC_OPTS, whoValue(x))}${opt(LIVE_HEADS().map(h => [h, h]), whoValue(x))}${x.head && !LIVE_HEADS().includes(x.head) ? opt([[x.head, x.head]], x.head) : ''}</select>`}
        <button type="button" class="f-chip svc-diet-btn" data-diet-toggle="${i}" aria-expanded="${!!open}">${esc(marks.length ? marks.join(', ') : 'Diet')}</button>
      </div>
      ${open ? `<div class="chips-row svc-diet" role="group" aria-label="${esc(x.name)}: diet marks">${DIET_TAGS.map(([k, label]) => {
        const on = (x.diet || []).includes(k), clash = ['jain', 'no_onion_garlic', 'vegan'].includes(k) && (x.type === 'egg' || x.type === 'nonveg');
        return `<button type="button" class="f-chip" data-diet="${k}" aria-pressed="${on}"${clash && !on ? ` disabled title="This dish is marked ${esc(TYPE_NAME[x.type])}"` : ''}>${esc(label)}</button>`; }).join('')}</div>` : ''}
    </div>`; };
  q('svc-count').textContent = d.length ? `${d.length} dish${d.length > 1 ? 'es' : ''}` : '';
  q('svc-dishes').innerHTML = (d.length ? d.map(row).join('')
      : `<div class="meta">${tr('No dishes yet. Type them above or choose a library menu.', 'अजून पदार्थ नाहीत.')}</div>`)
    + (svcState.shared.length ? `<div class="meta" style="margin-top:var(--s2)" data-nl>${tr(`Also served: ${esc(svcState.shared.join(', '))} (every meal; change in Event menu)`, `सर्व जेवणात: ${esc(svcState.shared.join(', '))}`)}</div>` : '');
}
function addServiceDishes(names, from = '') {
  const learned = learnedDishes(D.events), have = new Set(svcState.draft.map(d => d.name.toLowerCase()));
  for (const name of names) if (!have.has(name.toLowerCase())) { have.add(name.toLowerCase()); svcState.draft.push({ name, ...dishSource(name, learned) }); }
  if (from) { svcState.from = from; if (!svcState.existing && svcState.draft.length === names.length) svcState.previewKey = svcDishKey(svcState.draft); }
  renderServiceSheet();
}
async function replaceServiceDishes() {
  const tpl = menuById(q('svc-tpl').value); if (!tpl || !svcState?.id) return;
  const ok = await askSheet({ title: `Replace ${svcState.label}'s dishes? – बदलायचे?`, message: `The ${svcState.draft.length} dishes listed now are taken off and ${tpl.name}'s ${(tpl.items || []).length} dishes are listed instead. Nothing is saved until you tap Save; closing without saving keeps the meal as it was.`,
    actions: [{ label: `Replace with ${tpl.name} – बदला`, value: true, style: 'btn-primary' }] });
  if (!ok) return;
  svcState.draft = []; addServiceDishes(tpl.items || [], tpl.name);
}
async function switchServiceMeal() {
  const next = q('svc-meal').value;
  if (next === '__more' && !svcDirty()) { await addSitting(); return; }
  if (svcDirty()) {
    const ok = await askSheet({ title: `Discard changes to ${svcState.label} menu? – बदल सोडायचे?`, message: 'They are not saved yet. Save them first, or discard them to open another meal.',
      actions: [{ label: 'Discard changes – सोडा', value: true, style: 'btn-danger' }] });
    if (!ok) { q('svc-meal').value = svcState.id; return; }
  }
  if (next === '__more') { await addSitting(); return; }
  loadService(next);
}
async function saveServiceSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev || !svcState?.id) return;
  // Dishes typed in the box but not yet added (Add dishes not tapped) are never dropped by Save: they are added to the
  // list and the sheet stays open so each can be set to kitchen, bought or a counter before saving (full-event test #4)
  // One tap saves (owner's phone review): dishes typed in the box but not added yet are added and saved with the rest;
  // each starts as kitchen, or where you served it before, and can be changed later from the event page
  const pending = parseMenu(q('svc-add').value).map(d => d.name);
  if (pending.length) { q('svc-add').value = ''; addServiceDishes(pending); }
  const st = svcState, lib = st.mode === 'library';
  st.draft = st.draft.map(d => ({ ...d, name: String(d.name).replace(/\s+/g, ' ').trim() })).filter(d => d.name);
  for (const d of st.draft) { const why = dishProblem(d); if (why) { showToast(`${d.name}: ${why} – तपासा`, 'error'); renderServiceSheet(); return; } }
  // A new library menu: a name no other menu has, a price per plate and at least one dish
  let menuRec = null;
  if (lib) {
    const name = q('svc-libname').value.trim(), price = Number(q('svc-libprice').value), errs = {};
    if (!name) errs['svc-libname'] = 'Give the menu a name – नाव लिहा';
    else if (allMenus({ hidden: true }).some(m => m.name.trim().toLowerCase() === name.toLowerCase())) errs['svc-libname'] = 'A library menu already has this name; existing menus are never changed here – दुसरे नाव';
    if (!(price > 0) || validate({ p: { numeric: true, max: SVC_MAX_RATE } }, { p: q('svc-libprice').value }).errors.p) errs['svc-libprice'] = 'Price per plate, up to 2 decimals – दर लिहा';   // shared money check (6.1.0 review)
    if (!st.draft.length) errs['svc-libname'] ||= 'Add dishes first – आधी पदार्थ जोडा';
    if (Object.keys(errs).length) { showFieldErrors(errs); return; }
    menuRec = { id: uid('MN'), name: name.slice(0, 80), meals: st.meal ? [st.meal] : [], slabs: [{ min: 0, rate: price }], items: st.draft.map(d => d.name).slice(0, 120) };
  }
  const date = q('svc-date').value, time = q('svc-time').value, v = q('svc-tpl').value;
  // Guests and price per plate: a whole number of guests; a price needs guests (a meal is priced per guest)
  // The shared money check (finite, not negative, at most 2 decimals with float tolerance, size cap), then whole paise
  const gRaw = q('svc-guests').value.trim(), rRaw = q('svc-rate').value.trim(), guests = Number(gRaw);
  const gErr = validate({
    'svc-guests': { numeric: true, integer: true, min: 1, max: SVC_MAX_GUESTS, numericMsg: 'Guests: a whole number, 1 or more – पाहुण्यांची संख्या', minMsg: 'Guests: a whole number, 1 or more – पाहुण्यांची संख्या', maxMsg: `Guests: up to ${SVC_MAX_GUESTS.toLocaleString('en-IN')} – संख्या तपासा` },
    'svc-rate': { numeric: true, max: SVC_MAX_RATE, numericMsg: 'Price per plate: a number with up to 2 decimals – दर लिहा', maxMsg: `Price per plate: up to ${fmtCurrency(SVC_MAX_RATE)} – दर तपासा` },
  }, { 'svc-guests': gRaw, 'svc-rate': rRaw }).errors;
  if (gErr['svc-guests']?.endsWith('must be a whole number')) gErr['svc-guests'] = 'Guests: a whole number, 1 or more – पाहुण्यांची संख्या';
  const rate = gErr['svc-rate'] || !rRaw ? 0 : toPaise(rRaw) / 100;
  if (!gRaw && !gErr['svc-rate'] && (rate > 0 || st.guests0)) gErr['svc-guests'] = 'Enter the guests for this meal – पाहुणे लिहा';
  if (Object.keys(gErr).length) { showFieldErrors(gErr); return; }
  const grChanged = gRaw !== st.guests0 || rRaw !== st.rate0;
  const tplId = menuRec ? menuRec.id : v && v !== '__new' ? v : '';
  const all = svcList(ev).filter(s => s.id !== svcNew?.s.id || s.id === st.id).map(s => {
    if (s.id !== st.id) return { ...s, dishes: s.dishes.filter(d => !d.preview) };
    const clean = st.draft.map(d => { const x = { ...d, head: d.head || '' }; if (!x.cat) delete x.cat; if (!x.type) delete x.type; if (!x.diet?.length) delete x.diet; return x; });
    return { ...s, date: date && date !== ev.date ? date : undefined, time: time || undefined, ...(grChanged ? { guests: gRaw ? guests : 0, rate: gRaw ? rate : 0 } : {}), template: tplId ? { id: tplId, name: menuRec?.name || menuById(tplId)?.name || tplId } : null,
      dishes: [...clean, ...s.dishes.filter(d => d.shared)] };
  });
  const patch = applyServices(ev, all);
  const before = ev.dishes || [], sig = list => list.map(d => JSON.stringify([d.name, d.meal || '', d.svc || '', d.head || '', d.src || '', d.cat || '', d.type || '', d.diet || [], !!d.part, d.at || ''])).sort().join('\n');   // part, at: audit F-04
  if (sig(before) === sig(patch.dishes)) patch.dishes = before;   // same dishes: kept in their order, no new menu version
  else if (before.length) {
    // Keep the previous menu and mark sent orders whose counter's dishes changed; nothing is re-sent
    patch.menuVersions = [...(ev.menuVersions || []), { at: new Date().toISOString(), dishes: before }].slice(-20);
    const hit = new Set(ordersHit(ev, { ...ev, ...patch }));
    if (hit.size) patch.orders = ev.orders.map(o => hit.has(o.id) ? { ...o, menuChanged: true } : o);
    flagPurchases(ev, { ...ev, ...patch }, patch);
  }
  /* 6.2.2: a calculated bill follows the meals (main and repeated) as it follows extras; an agreed or quoted bill, or a
     reconciled event, never changes here */
  const nextBillP = billParts(syncServices({ ...ev, ...patch })).totalP, billFollows = ev.billFrom === 'calc' && !ev.recon
    && !(ev.quotes || []).some(x => x.status === 'accepted') && nextBillP > 0 && nextBillP !== toPaise(ev.billing || 0);
  if (billFollows) Object.assign(patch, { billing: nextBillP / 100, billChanges: [...(ev.billChanges || []), { at: new Date().toISOString(), from: Number(ev.billing) || 0, to: nextBillP / 100, reason: 'Meal prices changed' }], ...gstForBill(ev, nextBillP / 100) });
  const btn = q('btn-save-svc'), label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Saving… – जतन होत आहे';
  try {
    if (menuRec) {
      const record = syncServices({ ...ev, ...patch }); delete record._rev;
      await commitChanges([{ store: 'events', record, expected: ev }, { store: 'menus', record: menuRec, expected: null }], { check: true });
      await loadAll();
    } else await patchEvent(ev.id, patch);
  } catch (e) { btn.disabled = false; btn.textContent = label; showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  btn.disabled = false; btn.textContent = label;
  closeModals(); svcState = null; mealTab[ev.id] = st.id;   // the saved meal is the one shown
  const flagged = (patch.orders || []).filter(o => o.menuChanged).length;
  // The bill is never changed from here: when the meal prices no longer add up to it, say so (the event page shows it too)
  const after = D.events.find(e => e.id === ev.id);
  const calcP = after ? billParts(after).totalP : 0, billOff = !billFollows && grChanged && calcP > 0 && toPaise(after.billing || 0) !== calcP;
  const recheck = grChanged && after ? (after.orders || []).filter(o => guestsMoved(after, o)).length : 0;   // orders kept as they were
  showToast(`${st.label} menu saved${menuRec ? ` · ${menuRec.name} added to the Menu Library` : ' for this event'}${flagged ? ` · ${flagged} order${flagged > 1 ? 's' : ''} sent earlier may need updating` : ''}${billFollows ? ` · bill now ${fmtCurrency(nextBillP / 100)} (meals + extras)` : ''}${billOff ? ` · meals + extras now come to ${fmtCurrency(calcP / 100)}; the bill is unchanged (Edit event to change it)` : ''}${recheck ? ` · ${recheck} order${recheck > 1 ? 's' : ''} made for the old guests: check the plates` : ''} – जतन झाले`, flagged || billOff || recheck ? 'error' : 'success');
  refreshCurrent();
}
// "Use these dishes" on the event page: the library menu's dishes become the meal's own dishes
async function useServiceTemplate(id) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const all = eventServices(ev).services, s = all.find(x => x.id === id); if (!s?.fromTemplate) return;
  const learned = learnedDishes(D.events);
  const next = all.map(x => x.id !== id ? { ...x, dishes: x.dishes.filter(d => !d.preview) }
    : { ...x, dishes: x.dishes.map(d => d.preview ? { name: d.name, ...dishSource(d.name, learned) } : d) });
  const patch = applyServices(ev, next);
  try { await patchEvent(ev.id, patch); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  showToast(`${svcTitle(s, all)}: ${s.dishes.filter(d => d.preview).length} dishes added from ${s.template.name}. Next: kitchen, counters and orders below – पदार्थ जोडले`, 'success');
  refreshCurrent();
  // 5.5.0: straight on to who makes each dish and what to order
  requestAnimationFrame(() => q('menu-orders')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }));
}


/* ── FROM YOUR PAST EVENTS (Phase 5) ── */
const monthYear = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '';
function srcLine(src) {
  const span = src.from && src.to && monthYear(src.from) !== monthYear(src.to) ? `${monthYear(src.from)} – ${monthYear(src.to)}` : monthYear(src.to);
  return `${src.n} reconciled event${src.n === 1 ? '' : 's'} · ${span} · ${src.names.slice(0, 2).map(esc).join(', ')}${src.names.length > 2 ? ` +${src.names.length - 2}` : ''}`;
}
function pastCard(ev) {
  if (reconStatus(ev, D.expenses).state === 'reconciled') return '';
  const list = pastSuggestions(ev, D.events, D.expenses); if (!list.length) return '';
  const g = eventPlates(ev), basisText = s => s.basis === 'menu' ? `on the ${esc(menuById(ev.menu)?.name || 'same')} menu` : `of this type (${esc(short(ev.type))})`;
  const row = (s, body, action = '') => `<div class="tip" data-tip="${esc(s.key)}"><div class="tip-body">${body}${s.src ? `<div class="meta">${srcLine(s.src)}</div>` : ''}</div>
    <div class="tip-act">${action}<button type="button" class="icon-btn" data-tip-ignore="${esc(s.key)}" aria-label="Ignore this suggestion">${icon('x', 16)}</button></div></div>`;
  const rows = list.map(s => {
    if (s.kind === 'insufficient') return row(s, `<div class="title-sm">${tr('Expected cost: not enough history yet', 'अंदाजे खर्च: पुरेसा इतिहास नाही')}</div><div class="meta">${tr(`Needs 2 reconciled events ${s.basis === 'menu' ? 'on this menu or ' : ''}of this type with a similar guest count (found ${s.n}).`, `२ जुळवलेले कार्यक्रम हवेत (${s.n})`)}</div>`);
    if (s.kind === 'cost') return row(s, `<div class="title-sm">${tr(`Expected cost ${fmtCurrency(s.perPlate)}/plate`, `अंदाजे खर्च ${fmtCurrency(s.perPlate)}/ताट`)}${g ? ` · ${fmtCurrency(s.total)} ${tr(`for ${g} plates`, `${g} ताटांसाठी`)}` : ''}</div><div class="meta">${tr(`Middle value of events ${basisText(s)}`, 'तुलनात्मक कार्यक्रमांचे मधले मूल्य')}</div>`,
      g && Number(ev.budget) !== s.total ? `<button type="button" class="btn-sm" data-tip-use="cost">${tr('Use as budget', 'बजेट म्हणून')}</button>` : '');
    if (s.kind === 'price') return row(s, `<div class="title-sm">${tr(`Similar events billed ${fmtCurrency(s.perPlate)}/plate${s.margin != null ? ` · ${s.margin}% contribution` : ''}`, `तत्सम कार्यक्रम ${fmtCurrency(s.perPlate)}/ताट`)}</div><div class="meta">${tr('Before overheads; for your pricing, not a rule', 'ओव्हरहेडपूर्वी')}</div>`);
    if (s.kind === 'counter') { const v = D.vendors.find(x => x.id === s.venId);
      return row(s, `<div class="title-sm">${esc(short(s.head))}: <span data-nl>${esc(v?.name || 'vendor')}</span>${s.perPlate ? ` · ${fmtCurrency(s.perPlate)}/plate ordered` : ''}</div>`); }
    if (s.kind === 'labour') return row(s, `<div class="title-sm">${tr('Labour rates last paid', 'शेवटचे मजुरी दर')}</div><div class="meta" style="color:var(--text)">${s.roles.slice(0, 5).map(r => `${esc(short(r.role))} ${fmtCurrency(r.rate)}`).join(' · ')}</div>`);
    if (s.kind === 'venue') return row(s, `<div class="title-sm">${tr(`Charges at ${esc(ev.venue)} before`, 'या ठिकाणचे खर्च')}</div><div class="meta" style="color:var(--text)">${s.charges.slice(0, 5).map(c => `${esc(short(c.head))} ${fmtCurrency(c.amt)}${c.n > 1 ? ` (${c.n}×)` : ''}`).join(' · ')}</div>`);
    return '';
  }).join('');
  return `<div class="sec"><span class="sec-title">From your past events – मागील अनुभव</span></div><div class="card list" id="past-card">${rows}</div>`;
}
async function tipAction(el) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  if (el.dataset.tipIgnore) {
    await patchEvent(ev.id, { hiddenTips: [...new Set([...(ev.hiddenTips || []), el.dataset.tipIgnore])] });
    refreshCurrent(); showToast('Hidden for this event – या कार्यक्रमासाठी लपवले'); return;
  }
  if (el.dataset.tipUse === 'cost') {
    const s = pastSuggestions(ev, D.events, D.expenses).find(x => x.kind === 'cost'); if (!s?.total) return;
    await patchEvent(ev.id, { budget: s.total }); refreshCurrent(); showToast(`Budget set to ${fmtCurrency(s.total)} – बजेट ठरवले`);
  }
}

/* ── BUSINESS DETAILS + QUOTE DOCUMENT (spec §6.5, D-3, G-27) ── */
/* Your business details as you enter them (nothing is invented). They head the printable quote; a sent quote keeps a
   copy of the details it went out with, so changing them later never changes an old quote. */
const PROFILE_FIELDS = ['name', 'tagline', 'contact', 'address', 'phone', 'email', 'gstin', 'pay', 'footer'];
function getProfile() { const p = readPref('ffv2_profile', {}); return p && typeof p === 'object' ? Object.fromEntries(PROFILE_FIELDS.filter(k => typeof p[k] === 'string' && p[k]).map(k => [k, p[k]])) : {}; }
let afterProfile = null;   // where to go back to once the business details are saved (6.8.5)
function openProfile() {
  afterProfile = null;
  const p = getProfile();
  for (const k of PROFILE_FIELDS) q('pf-' + k).value = p[k] || '';
  clearFieldErrors(); openSheet('profile-modal');
}
async function saveProfile() {
  const p = Object.fromEntries(PROFILE_FIELDS.map(k => [k, qv('pf-' + k).trim()]).filter(([, v]) => v));
  if (p.gstin) p.gstin = p.gstin.toUpperCase();
  if (p.gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(p.gstin)) { showFieldErrors({ 'pf-gstin': 'A GSTIN has 15 letters and numbers, starting with the 2-digit state code – तपासा' }); return; }
  if (!p.name) { showFieldErrors({ 'pf-name': 'Write your business name – व्यवसायाचे नाव' }); return; }
  writePref('ffv2_profile', p); const back = afterProfile; afterProfile = null;
  await closeModals(); showToast('Business details saved – जतन'); refreshCurrent(); back?.();
}
/* An issued (sent) quote carries a frozen copy of what it said: the event's name, date and venue and each menu's name
   and dishes at that moment (`snap`), beside the business details (`profile`). Reprinting it uses the copy, so later
   changes to the event, menus or business details never alter an issued quote. Quotes sent before this existed have
   no copy and print from current data (nothing is invented for them). */
function quoteSnapshot(ev, qt) {
  const menus = {};
  for (const l of qt.lines) if (l.kind === 'meal' && l.menu && menuById(l.menu)) { const m = menuById(l.menu); menus[l.menu] = { name: m.name, items: [...(m.items || [])] }; }
  return { event: { name: ev.name, date: ev.date, venue: ev.venue || '' }, menus };
}
const quoteEvent = (ev, qt) => qt.snap?.event || ev;
const quoteMenu = (qt, id) => qt.snap ? qt.snap.menus?.[id] || null : menuById(id);
// The quote as a printable A4 document: no costs, margins or internal notes
function quoteDocHtml(ev, qt, profile) {
  // The menu annexure: the frozen copy of a sent quote; a draft (or a quote sent before copies) uses the chosen version
  const annex = qt.annex ? qt.snap?.annex || clientMenu(ev, qt.annex) : null;
  const t = quoteTotal(qt), p = profile || {}, many = quoteOptions({ quotes: [...(ev.quotes || []), qt] }).length > 1, E = quoteEvent(ev, qt);
  const line = (a, b, c, cls = '') => `<tr class="${cls}"><td>${a}</td><td class="n">${b}</td><td class="n">${c}</td></tr>`;
  const rows = t.lines.map(l => {
    if (l.kind === 'meal') { const mn = l.menu && quoteMenu(qt, l.menu), dishes = qt.showItems && mn && !annex ? mn.items || [] : [];
      return line(`<b>${esc(qMealName(l))}</b>${mn ? ` – ${esc(mn.name)} menu` : ''}${dishes.length ? `<div class="pd-dishes">${dishes.map(esc).join(' · ')}</div>` : ''}${annex ? '<div class="pd-dishes">Dishes: see the menu annexure</div>' : ''}`,
        qt.showRates !== false ? `${l.guests} × ${fmtCurrency(l.rate)}` : '', fmtCurrency(l.total)); }
    if (l.kind === 'item') return line(esc(l.label), qt.showRates !== false && l.qty ? esc(itemQtyText(l)) : '', fmtCurrency(l.amt));
    return line(`${esc(l.label)} <span class="pd-muted">(discount)</span>`, '', `−${fmtCurrency(l.amt)}`);
  }).join('');
  const totals = t.gstP
    ? line('Subtotal', '', fmtCurrency(t.total), 'pd-sub') + line(`GST @ ${qt.gst.rate}% on ${fmtCurrency(qt.gst.taxable)}`, '', fmtCurrency(t.gst), 'pd-sub') + line('<b>Total</b>', '', `<b>${fmtCurrency(t.grand)}</b>`, 'pd-total')
    : line('<b>Total</b> <span class="pd-muted">(before any applicable GST)</span>', '', `<b>${fmtCurrency(t.total)}</b>`, 'pd-total');
  const when = qt.sentAt || qt.at ? localDay(qt.sentAt || qt.at) : today();
  return `<div class="pd">
    ${qt.status === 'draft' ? '<div class="pd-draft">DRAFT – not yet sent to the client</div>' : ''}
    ${qt.status !== 'draft' && !qt.snap ? '<div class="pd-draft pd-rebuilt">Rebuilt from current data: this quotation was sent before CaterDesk kept copies, so details may differ from what was sent.</div>' : ''}
    ${docHead(p)}
    <h1 class="pd-title">Quotation</h1>
    <div class="pd-meta"><div><b>${esc(E.name)}</b><br>${fmtDate(E.date)}${E.venue ? ` · ${esc(E.venue)}` : ''}</div>
      <div class="n">${many ? `Option ${quoteOption(qt)} · ` : ''}Version ${qt.v}<br>Date ${fmtDate(when)}</div></div>
    <table class="pd-table"><thead><tr><th>Item</th><th class="n">${qt.showRates !== false ? 'Guests × rate' : ''}</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody><tfoot>${totals}</tfoot></table>
    ${qt.terms?.trim() ? `<div class="pd-block"><b>Terms</b><div>${esc(qt.terms.trim()).replace(/\n/g, '<br>')}</div></div>` : ''}
    ${p.pay ? `<div class="pd-block"><b>Payment details</b><div>${esc(p.pay).replace(/\n/g, '<br>')}</div></div>` : ''}
    ${p.footer ? `<footer class="pd-foot">${esc(p.footer)}</footer>` : ''}
  </div>${annex ? `<div class="pd pd-break">
    ${docHead(p)}
    <h1 class="pd-title">Menu – annexure to the quotation</h1>
    <div class="pd-meta"><div><b>${esc(E.name)}</b><br>${fmtDate(E.date)}${E.venue ? ` · ${esc(E.venue)}` : ''}</div><div class="n">${many ? `Option ${quoteOption(qt)} · ` : ''}Version ${qt.v}</div></div>
    ${clientMenuHtml(annex)}
  </div>` : ''}`;
}
// Print it (Android: the print screen offers "Save as PDF"); a sent quote prints with the details it was sent with
function printQuote() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const cur = quoteDraft && quoteDraft.v === quoteView ? (readQuoteForm(), quoteDraft) : (ev.quotes || []).find(x => x.v === quoteView); if (!cur) return;
  const profile = cur.status !== 'draft' && cur.profile ? cur.profile : getProfile();
  // No business details yet: the quotation would go out with no name on it. Ask for them first.
  if (!profile.name) {
    const kept = quoteDraft && structuredClone(quoteDraft), view = quoteView, id = ev.id;
    needProfile(profile, 'quotation', () => { if (curRef !== id) return; openQuote(); if (kept) { quoteDraft = kept; quoteView = view; renderQuoteFit(); } });
    return;
  }
  printDoc(quoteDocHtml(ev, cur, profile));
}
/* ── FINAL BILL FOR THE CLIENT (6.8.5) ── */
/* One tap from the event: what the client is charged, what they paid and what is left, to print / save as PDF or send as a
   message. It is made from the event each time, so it always matches the bill; nothing is stored. No costs or margins. */
function billDocHtml(ev, p) {
  const B = clientBill(ev, D.cPays), line = (a, b, c, cls = '') => `<tr class="${cls}"><td>${a}</td><td class="n">${b}</td><td class="n">${c}</td></tr>`;
  return `<div class="pd">
    ${docHead(p)}
    <h1 class="pd-title">${ev.date > today() ? 'Bill' : 'Final bill'}</h1>
    <div class="pd-meta"><div><b>${esc(ev.name)}</b><br>${fmtDate(ev.date)}${ev.venue ? ` · ${esc(ev.venue)}` : ''}</div><div class="n">Date ${fmtDate(today())}</div></div>
    <table class="pd-table"><thead><tr><th>Item</th><th class="n">${B.showRates ? 'Quantity × rate' : ''}</th><th class="n">Amount</th></tr></thead>
      <tbody>${B.rows.map(r => line(esc(r.label), B.showRates ? esc(r.detail) : '', fmtCurrency(r.amt))).join('')}</tbody>
      <tfoot>${B.gst ? line('Subtotal', '', fmtCurrency(B.bill), 'pd-sub') + line(`GST @ ${B.gst.rate}% on ${fmtCurrency(B.gst.taxable)}`, '', fmtCurrency(B.gst.amount), 'pd-sub') : ''}${line('<b>Total</b>', '', `<b>${fmtCurrency(B.total)}</b>`, 'pd-total')}</tfoot></table>
    <table class="pd-table"><thead><tr><th>Payments</th><th class="n"></th><th class="n">Amount</th></tr></thead>
      <tbody>${B.pays.map(x => line(`${fmtDate(x.date)}${x.refund ? ' – refund given' : ''}`, esc(String(x.mode || 'Cash').split(' – ')[0]), fmtCurrency(x.amt))).join('') || line('No payment received yet', '', '')}</tbody>
      <tfoot>${line('Received', '', fmtCurrency(B.received), 'pd-sub')}${line(`<b>${B.over ? 'To be returned to you' : 'Balance due'}</b>`, '', `<b>${fmtCurrency(B.over || B.balance)}</b>`, 'pd-total')}</tfoot></table>
    ${B.gst ? '<div class="pd-block pd-muted">This is a bill summary. A GST tax invoice, if you need one, is issued separately.</div>' : ''}
    ${p.pay && B.balance ? `<div class="pd-block"><b>Payment details</b><div>${esc(p.pay).replace(/\n/g, '<br>')}</div></div>` : ''}
    ${p.footer ? `<footer class="pd-foot">${esc(p.footer)}</footer>` : ''}
  </div>`;
}
function billText(ev, lang = msgLang()) {
  const B = clientBill(ev, D.cPays), W = BILL_WORDS[lang] || BILL_WORDS.en, p = getProfile();
  return [`${W.hello} ${ev.date > today() ? W.bill : W.final}: ${ev.name}`, [fmtDate(ev.date), ev.venue].filter(Boolean).join(' · '), '',
    ...B.rows.map(r => `${r.label}${B.showRates && r.detail ? ` (${r.detail})` : ''}: ${fmtCurrency(r.amt)}`),
    ...(B.gst ? ['', `${W.sub}: ${fmtCurrency(B.bill)}`, `GST ${B.gst.rate}%: ${fmtCurrency(B.gst.amount)}`] : ['']),
    `${W.total}: ${fmtCurrency(B.total)}`, `${W.got}: ${fmtCurrency(B.received)}`, B.over ? `${W.back}: ${fmtCurrency(B.over)}` : B.balance ? `${W.left}: ${fmtCurrency(B.balance)}` : W.done,
    ...(p.pay && B.balance ? ['', p.pay] : []), '', W.thanks, ...(p.name ? [p.name] : [])].join('\n');
}
const BILL_WORDS = {
  en: { hello: 'Namaste!', final: 'Final bill', bill: 'Bill', sub: 'Subtotal', total: 'Total', got: 'Received', left: 'Balance due', back: 'To be returned to you', done: 'Fully paid', thanks: 'Thank you!' },
  mr: { hello: 'नमस्कार!', final: 'अंतिम बिल', bill: 'बिल', sub: 'उप-एकूण', total: 'एकूण', got: 'मिळाले', left: 'बाकी', back: 'तुम्हाला परत द्यायचे', done: 'पूर्ण देयक मिळाले', thanks: 'धन्यवाद!' },
  hi: { hello: 'नमस्ते!', final: 'फाइनल बिल', bill: 'बिल', sub: 'उप-योग', total: 'कुल', got: 'मिला', left: 'बाकी', back: 'आपको लौटाना है', done: 'पूरा भुगतान मिल गया', thanks: 'धन्यवाद!' }
};
async function openClientBill() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  if (!billSet(ev)) { showToast('Set the bill first: tap Edit on the event – आधी बिल ठरवा', 'error'); return; }
  const B = clientBill(ev, D.cPays), row = (l, v, cls = '') => `<div class="q-sum${cls}"><span>${l}</span><span>${v}</span></div>`;
  const pick = await askSheet({ title: ev.date > today() ? 'Bill for the client – ग्राहकाचे बिल' : 'Final bill for the client – अंतिम बिल',
    html: `<div id="bill-view" style="white-space:normal"><div class="list" style="padding:0">${B.rows.map(r => `<div class="row" style="min-height:44px"><div class="row-body"><div class="title-sm" data-nl>${esc(r.label)}</div>${r.detail ? `<div class="meta" data-nl>${esc(r.detail)}</div>` : ''}</div><div class="amt-sm">${fmtCurrency(r.amt)}</div></div>`).join('')}</div>
      <div style="margin-top:var(--s2)">${B.gst ? row(tr('Subtotal', 'उप-एकूण'), fmtCurrency(B.bill)) + row(`GST ${esc(String(B.gst.rate))}%`, fmtCurrency(B.gst.amount)) : ''}${row(tr('Total', 'एकूण'), fmtCurrency(B.total), ' grand')}${row(tr('Received', 'मिळाले'), fmtCurrency(B.received))}${B.over ? row(tr('To give back', 'परत द्यायचे'), fmtCurrency(B.over), ' grand') : row(tr('Balance', 'बाकी'), fmtCurrency(B.balance), ' grand')}</div></div>`,
    actions: [{ label: 'Print / Save as PDF – प्रिंट', value: 'print', style: 'btn-secondary' }, { label: 'Send on WhatsApp – पाठवा', value: 'send', style: 'btn-wa' }] });
  if (pick === 'print') { const p = getProfile(), id = ev.id; if (needProfile(p, 'bill', () => { if (curRef === id) openClientBill(); })) return; printDoc(billDocHtml(ev, p)); }
  if (pick === 'send') composeWa({ title: 'Send the bill – बिल पाठवा', text: l => billText(ev, l), phone: phoneDigits(ev.mobile), langs: MSG_LANGS.slice(1) });
}

function openSettle() { renderSettle(); openSheet('settle-modal'); }
function renderSettle() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const st = settlementStatus(ev, D.cPays);
  const row = (l, v, cls = '') => `<div style="display:flex;justify-content:space-between;gap:var(--s2);margin-top:6px"><span class="meta">${l}</span><span class="amt-sm ${cls}">${v}</span></div>`;
  q('settle-body').innerHTML = `
    ${st.changes.length ? row(tr('Bill as agreed', 'मूळ बिल'), fmtCurrency(st.original)) : ''}
    ${st.changes.map(c => row(`${c.kind ? SETTLE_KINDS[c.kind][0] : tr('Change', 'बदल')} · <span data-nl>${esc(c.reason)}</span> · ${fmtDate(localDay(c.at))}${c.ack ? ` · ${c.ack === 'none' ? tr('client not acknowledged', 'ग्राहकाची संमती नाही') : tr(`client ${c.ack}`, c.ack)}` : ''}`,
      `${c.to >= c.from ? '+' : '−'}${fmtCurrency(Math.abs(c.to - c.from))}`)).join('')}
    ${st.gst ? row(tr('Bill (before GST)', 'बिल (जीएसटीशिवाय)'), fmtCurrency(ev.billing)) + row(tr(`GST ${ev.gst.rate}%`, 'जीएसटी'), fmtCurrency(st.gst)) : ''}
    ${row(st.gst ? tr('Client pays', 'ग्राहकाने द्यायचे') : tr('Bill now', 'आताचे बिल'), fmtCurrency(st.billed))}
    ${row(tr('Received', 'मिळाले'), fmtCurrency(st.received), 'pos')}
    ${row(tr('Still owed', 'बाकी'), fmtCurrency(st.outstanding), st.outstanding ? 'due' : 'muted')}
    ${st.outstanding ? `<button type="button" class="btn btn-secondary" style="margin-top:var(--s3);width:100%" data-action="settle-pay">${tr('+ Record a payment received', '+ मिळालेले पेमेंट नोंदवा')}</button>` : ''}
    ${st.over ? `<div class="meta due" style="margin-top:var(--s2)">${tr(`Received ${fmtCurrency(st.over)} more than the bill. Check for a refund due or a bill change.`, `बिलापेक्षा ${fmtCurrency(st.over)} जास्त मिळाले.`)}</div>
      <button type="button" class="btn btn-secondary" style="margin-top:var(--s3);width:100%" data-action="settle-refund">${tr('Record money given back', 'परत दिलेले पैसे नोंदवा')}</button>` : ''}
    ${st.outstanding ? `
    <div class="ask-msg" style="margin:var(--s4) 0 var(--s2)">${tr('If the client paid less, the rest stays owed until you decide. Only an agreed discount, waiver or write-off lowers the bill; payments received are never changed.', 'ग्राहकाने कमी दिल्यास, तुम्ही ठरवेपर्यंत बाकी तशीच राहते.')}</div>
    <div class="f2">
      <div class="field"><label for="st-amt">Amount ₹ – रक्कम</label><input type="number" id="st-amt" min="0" inputmode="decimal" value="${st.outstanding}"></div>
      <div class="field"><label for="st-kind">What was agreed – काय ठरले</label><select id="st-kind"><option value="">Choose – निवडा</option>${Object.entries(SETTLE_KINDS).map(([k, [en, mr]]) => `<option value="${k}">${en} – ${mr}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label for="st-reason">Reason – कारण</label><input type="text" id="st-reason" maxlength="300" placeholder="e.g. client paid a round figure" value="${esc(ev.dispute?.reason || '')}"></div>
    <div class="field"><label for="st-ack">Client agreed – ग्राहकाची संमती</label><select id="st-ack"><option value="written">In writing (message / signed)</option><option value="verbal">Verbally</option><option value="none">Not acknowledged</option></select></div>
    <div class="btn-row">
      <button type="button" class="btn btn-secondary" data-action="settle-dispute">${ev.dispute ? tr('Update dispute', 'वाद बदला') : tr('Mark disputed', 'वादग्रस्त')}</button>
      <button type="button" class="btn btn-primary" data-action="settle-adjust">${tr('Lower the bill', 'बिल कमी करा')}</button>
    </div>
    ${ev.dispute ? `<button type="button" class="btn-sm" style="margin-top:var(--s2)" data-action="settle-undispute">${tr('Dispute resolved – clear it', 'वाद मिटला')}</button>` : ''}` : ''}`;
}
async function settleAction(action) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const st = settlementStatus(ev, D.cPays), now = new Date().toISOString();
  if (action === 'settle-undispute') { await patchEvent(ev.id, {}, ['dispute']); refreshCurrent(); renderSettle(); return; }
  const amt = qf('st-amt'), reason = qv('st-reason').trim();
  if (!(amt > 0) || toPaise(amt) > toPaise(st.outstanding)) { showFieldErrors({ 'st-amt': `Up to ${fmtCurrency(st.outstanding)} still owed – बाकीपर्यंत` }); return; }
  if (!reason) { showFieldErrors({ 'st-reason': 'Write the reason – कारण लिहा' }); return; }
  if (action === 'settle-dispute') {
    await patchEvent(ev.id, { dispute: { amt, reason, at: now } }); refreshCurrent(); renderSettle();
    showToast(`${fmtCurrency(amt)} marked disputed; still owed – वादग्रस्त`); return;
  }
  const kind = qv('st-kind'), ack = qv('st-ack');
  if (!kind) { showFieldErrors({ 'st-kind': 'Choose what was agreed – निवडा' }); return; }
  const to = fromPaiseLocal(toPaise(ev.billing) - toPaise(amt));
  const ok = await askSheet({ title: 'Lower the bill? – बिल कमी करायचे?',
    message: `${SETTLE_KINDS[kind][0]}: bill ${fmtCurrency(ev.billing)} → ${fmtCurrency(to)}. The event's contribution falls by ${fmtCurrency(amt)}; payments received stay as they are. A reconciled event becomes provisional again. GST / invoice treatment of this change needs your accountant's review.`,
    actions: [{ label: `Lower by ${fmtCurrency(amt)} – कमी करा`, value: true, style: 'btn-primary' }] });
  if (!ok) return;
  const left = toPaise(st.outstanding) - toPaise(amt);
  await patchEvent(ev.id, { billing: to, billFrom: 'agreed', billChanges: [...(ev.billChanges || []), { at: now, from: ev.billing, to, reason, kind, ack, taxReview: true }],
    ...(ev.dispute && left > 0 ? { dispute: { ...ev.dispute, amt: Math.min(ev.dispute.amt, left / 100) } } : {}) }, ev.dispute && left <= 0 ? ['dispute'] : []);
  closeModals(); refreshCurrent(); showToast(`Bill is now ${fmtCurrency(to)} – बिल अद्ययावत`);
}
const fromPaiseLocal = p => p / 100;

/* ── GUEST COUNT / EXTRA PLATES (spec §6.7) ── */
const MEAL_NAME = k => k === 'all' ? 'Guests' : MEALS[k];
const countKeys = ev => ev.meals?.length ? COUNT_MEALS.filter(m => ev.meals.includes(m)) : ['all'];
// Event page: one concise line per counted meal, plus the action
// The guests registered for a meal ('all' = the event without meals): the meal's own number, else the event's (as counted)
const bookedGuests = (ev, k) => k === 'all' ? Number(ev.guests) || 0 : Number(ev.mealPlan?.[k]?.guests) || Number(ev.guests) || 0;
function guestsLine(ev) {
  const keys = countKeys(ev), missing = keys.filter(k => !bookedGuests(ev, k) && !guestCountStatus(ev, k).started);
  const known = keys.filter(k => bookedGuests(ev, k)).map(k => keys.length > 1 || k !== 'all' ? `${MEALS[k]} ${bookedGuests(ev, k)}` : `${bookedGuests(ev, k)}`);
  if (missing.length && ev.date >= today()) return `<div class="guests-miss" id="guests-line"><span class="meta due">${tr(`Guest count not entered${keys.length > 1 || missing[0] !== 'all' ? ` (${missing.map(k => MEALS[k]).join(', ')})` : ''}`, 'पाहुण्यांची संख्या नोंदलेली नाही')}</span>
    <button type="button" class="btn-sm" data-action="count-open">${tr('Enter guests', 'पाहुणे नोंदवा')}</button></div>`;
  return known.length ? `<div class="meta" id="guests-line" data-nl>${tr(`Guests: ${known.join(' · ')}`, `पाहुणे: ${known.join(' · ')}`)}</div>` : '';
}
function countLine(ev) {
  const lines = countKeys(ev).map(k => ({ k, s: guestCountStatus(ev, k) })).filter(x => x.s.started);
  return `<div style="margin-top:var(--s3)" id="count-line">${guestsLine(ev)}${lines.map(({ k, s }) => `<div class="meta" data-nl>${MEAL_NAME(k)}: ${tr(`contracted ${s.contracted} · counted ${s.counted ?? '—'}${s.extra ? ` · extra ${s.extra}` : ''}${s.accepted ? ` · approved ${s.accepted}` : ''}${s.disputed ? ` · disputed ${s.disputed}` : ''}${s.billed ? ` · billed ${s.billed}` : ''}`,
    `करार ${s.contracted} · मोजले ${s.counted ?? '—'}${s.extra ? ` · जास्त ${s.extra}` : ''}`)}</div>`).join('')}
    ${ev.date >= today() && !countPolicyAgreed(ev.countPolicy) ? `<div class="meta due" id="count-policy-flag">${tr('Count method not agreed with the client yet', 'मोजणीची पद्धत ग्राहकाशी ठरलेली नाही')}</div>` : ''}</div>`;
}
let countMeal = 'all';
function openCountModal() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const keys = countKeys(ev);
  if (!keys.includes(countMeal)) countMeal = keys.includes('dinner') ? 'dinner' : keys[0];
  renderCount(); openSheet('count-modal');
}
function renderCount() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const keys = countKeys(ev), k = countMeal, s = guestCountStatus(ev, k);
  q('count-meals').innerHTML = keys.length > 1 ? keys.map(m => `<button type="button" class="f-chip" data-count-meal="${m}" aria-pressed="${m === k}">${MEALS[m]}</button>`).join('') : '';
  const fmtAt = at => `${fmtDate(localDay(at))} ${localTime(at)}`;
  const reqRows = s.requests.map(r => `<div class="meta" style="margin-top:6px" data-req="${esc(r.id)}">
    ${tr(`Asked ${r.qty} extra @ ${fmtCurrency(r.rate)} on ${fmtAt(r.at)}`, `${r.qty} जास्त @ ${fmtCurrency(r.rate)} विचारले`)}${r.forOlderCount ? ` · <span class="due">${tr('made for an earlier count', 'आधीच्या मोजणीसाठी')}</span>` : ''}
    ${r.status === 'requested'
      ? `<div class="f2" style="margin-top:4px"><div class="field" style="margin:0"><input type="number" data-accept="${esc(r.id)}" min="0" max="${r.qty}" inputmode="numeric" placeholder="Accepted" aria-label="Extra plates the client accepted"></div>
           <div class="field" style="margin:0"><select data-evidence="${esc(r.id)}" aria-label="How the client approved"><option value="">Written / verbal?</option><option value="written">Written reply / signed sheet</option><option value="verbal">Verbal (said in person or on call)</option></select></div></div>
         <div style="display:flex;gap:var(--s2);align-items:center;margin-top:4px"><div class="field" style="margin:0;flex:1"><input type="text" data-by="${esc(r.id)}" maxlength="200" placeholder="Who approved / ref." aria-label="Who approved, or a reference to the reply"></div>
         <button type="button" class="btn-sm" data-action="count-accept" data-id="${esc(r.id)}">${tr('Record', 'नोंदवा')}</button></div>`
      : ` · <b>${tr(`accepted ${r.accepted}`, `मान्य ${r.accepted}`)}</b>${r.evidence ? ` · ${r.evidence === 'written' ? tr('written', 'लेखी') : tr('verbal', 'तोंडी')}${r.by ? ` (<span data-nl>${esc(r.by)}</span>)` : ''}` : ''}${r.disputed ? ` · <span class="neg">${tr(`disputed ${r.disputed}`, `वाद ${r.disputed}`)}</span>` : ''}${r.billedAt ? ` · ${tr('added to bill', 'बिलात जोडले')}` : ''}`}
  </div>`).join('');
  const cp = ev.countPolicy || {}, agreed = countPolicyAgreed(cp);
  // One highlighted (primary) button: the next step. Booked guests first, then billing approved plates, asking approval
  // for extra plates, or saving a count; the others stay secondary (full-event test #12: actions looked alike)
  const step = !s.started && !bookedGuests(ev, k) ? 'booked' : s.unbilled ? 'bill' : s.unrequested ? 'request' : 'save';
  const kind = x => x === step ? 'btn-primary' : 'btn-secondary';
  q('count-body').innerHTML = `
    <div class="card pad" id="count-booked" style="margin:0 0 var(--s3)">
      <div class="label">${tr(`Booked guests${k === 'all' ? '' : ` · ${MEALS[k]}`}`, 'नोंदलेले पाहुणे')}</div>
      ${s.started ? `<div class="amt-md" style="margin-top:2px">${s.contracted}</div><div class="meta">${tr('Fixed when counting started', 'मोजणी सुरू झाल्यावर ठरले')}</div>`
        : `<div class="booked-row"><div class="field" style="margin:0;flex:1"><input type="number" id="count-booked-n" min="1" inputmode="numeric" aria-label="Booked guests" placeholder="e.g. 300" value="${bookedGuests(ev, k) || ''}"></div>
          <button type="button" class="btn ${kind('booked')}" data-action="count-booked-save">${tr('Save', 'जतन')}</button></div>
          ${bookedGuests(ev, k) ? '' : `<div class="meta due" style="margin-top:6px">${tr('Not entered yet: enter the guests booked by the client', 'अजून नोंदलेले नाही')}</div>`}`}
    </div>
    ${s.started || bookedGuests(ev, k) ? `<div class="card pad" style="margin:0 0 var(--s3)" id="count-day">
      <div class="label">${tr(`${MEAL_NAME(k)} · contracted ${s.contracted} @ ${fmtCurrency(s.rate)}`, `करार ${s.contracted} @ ${fmtCurrency(s.rate)}`)}</div>
      <div class="meta" style="margin-top:4px">${s.counted == null ? tr('Not counted yet', 'अजून मोजले नाही') : tr(`Counted ${s.counted} (${fmtAt(s.last.at)})`, `मोजले ${s.counted}`)}${s.extra ? ` · <b>${tr(`${s.extra} over the contract (proposed, not billed)`, `${s.extra} जास्त (प्रस्तावित)`)}</b>` : ''}</div>
      ${s.counts.length > 1 ? `<details style="margin-top:6px"><summary class="meta" style="cursor:pointer">${tr(`Count history (${s.counts.length})`, `मोजणी इतिहास (${s.counts.length})`)}</summary>
        ${[...s.counts].reverse().map(x => `<div class="meta" data-nl>${fmtAt(x.at)} · ${x.n}${x.reason ? ` · ${tr('correction', 'दुरुस्ती')}: ${esc(x.reason)}` : x.note ? ` · ${esc(x.note)}` : ''}</div>`).join('')}</details>` : ''}
      ${reqRows}
    </div>` : ''}
    <div class="f2"><div class="field"><label for="count-n">${tr('New count', 'नवीन मोजणी')}</label><input type="number" id="count-n" min="0" inputmode="numeric" placeholder="${s.counted ?? s.contracted}"></div>
      <div class="field"><label for="count-note">${tr(s.counted == null ? 'Note (optional)' : 'Reason if correcting', 'कारण')}</label><input type="text" id="count-note" placeholder="${s.counted == null ? 'e.g. plates issued at 9 pm' : 'e.g. recount at the gate'}"></div></div>
    <div class="btn-row">
      <button type="button" class="btn ${kind('save')}" data-action="count-save">${tr('Save count', 'मोजणी जतन')}</button>
      ${s.unrequested ? `<button type="button" class="btn ${kind('request')}" data-action="count-request">${tr(`Ask approval for ${s.unrequested} extra`, `${s.unrequested} जास्त मान्यता`)}</button>` : ''}
    </div>
    ${s.unbilled ? `<button type="button" class="btn btn-primary" style="width:100%;margin-top:var(--s3)" data-action="count-bill">${tr(`Add ${s.unbilled} approved plates to the bill (+${fmtCurrency(s.requests.filter(r => r.unbilled).reduce((t, r) => t + toPaise(r.rate) * r.unbilled, 0) / 100)})`, `${s.unbilled} मान्य ताटे बिलात जोडा`)}</button>` : ''}
    <details class="card pad" id="count-policy" style="margin:var(--s4) 0 0">
      <summary class="label" style="cursor:pointer">${agreed ? tr(`Count method: ${COUNT_METHODS.find(m => m.id === cp.method).en} · agreed`, `मोजणी: ${COUNT_METHODS.find(m => m.id === cp.method).mr} · ठरले`) : tr('Count method not agreed with the client yet', 'मोजणीची पद्धत ठरलेली नाही')}</summary>
      <div class="field" style="margin-top:var(--s2)"><label for="cp-method">${tr('How plates are counted', 'मोजणीची पद्धत')}</label><select id="cp-method"><option value="">Choose – निवडा</option>${COUNT_METHODS.map(m => `<option value="${m.id}"${m.id === cp.method ? ' selected' : ''}>${esc(m.en + ' – ' + m.mr)}</option>`).join('')}</select></div>
      <div class="field"><label for="cp-counter">${tr('Who counts, and where', 'कोण व कुठे मोजणार')}</label><input type="text" id="cp-counter" maxlength="200" value="${esc(cp.counter || '')}" placeholder="e.g. supervisor at plate counter"></div>
      <div class="f2"><div class="field"><label for="cp-rep">${tr('Client representative', 'ग्राहक प्रतिनिधी')}</label><input type="text" id="cp-rep" maxlength="100" value="${esc(cp.rep || '')}" placeholder="Name"></div>
        <div class="field"><label for="cp-rep-phone">${tr('Their phone', 'फोन')}</label><input type="tel" id="cp-rep-phone" maxlength="20" inputmode="tel" value="${esc(cp.repPhone || '')}" placeholder="Mobile"></div></div>
      <div class="field"><label for="cp-rules">${tr('Rules agreed', 'ठरलेले नियम')}</label><textarea id="cp-rules" rows="2" maxlength="1000" placeholder="Second servings, kids, staff and vendor meals, tolerance">${esc(cp.rules || '')}</textarea></div>
      <label class="check-row"><input type="checkbox" id="cp-confirmed"${cp.confirmed ? ' checked data-agreed="1"' : ''}><span>${tr('The client agreed to this method', 'ग्राहकाने ही पद्धत मान्य केली')}</span></label>
      <button type="button" class="btn btn-secondary" style="width:100%;margin-top:var(--s2)" data-action="count-policy-save">${tr('Save count method', 'पद्धत जतन')}</button>
    </details>`;
}
async function saveGuestCounts(mutate, extra = {}) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return null;
  const k = countMeal, all = structuredClone(ev.guestCounts || {});
  if (!all[k]) { const d = contractedFor(ev, k); all[k] = { contracted: d.contracted, rate: d.rate, counts: [], requests: [] }; }   // the guarantee as it stands now, kept from here on
  const res = mutate(all[k], ev);
  if (res === false) return null;
  try { return await patchEvent(ev.id, { guestCounts: all, ...(typeof extra === 'function' ? extra(all[k], ev) : extra) }); }
  catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return null; }
}
async function countAction(action, id) {
  const now = new Date().toISOString();
  if (action === 'count-save') {
    { const ev = D.events.find(e => e.id === curRef);   // counting is measured against the guests booked: register them first
      if (ev && !guestCountStatus(ev, countMeal).started && !bookedGuests(ev, countMeal)) { showFieldErrors({ 'count-booked-n': 'Enter the booked guests first – आधी पाहुणे नोंदवा' }); return; } }
    const raw = qv('count-n'), n = Math.floor(Number(raw)), note = qv('count-note');
    if (raw === '' || !(n >= 0)) { showFieldErrors({ 'count-n': 'Enter the count – संख्या लिहा' }); return; }
    const had = guestCountStatus(D.events.find(e => e.id === curRef), countMeal).counted;
    if (had != null && !note) { showFieldErrors({ 'count-note': 'Say why the count changed – कारण लिहा' }); return; }
    await saveGuestCounts(c => { c.counts.push({ at: now, n, ...(had != null ? { reason: note, correctionOf: c.counts.at(-1).at } : note ? { note } : {}) }); });
  } else if (action === 'count-request') {
    const ev = D.events.find(e => e.id === curRef), s = guestCountStatus(ev, countMeal); if (!s.unrequested) return;
    const phone = phoneDigits(ev.countPolicy?.repPhone) || phoneDigits(ev.mobile);
    // 6.6.2: the words are checked (and can be changed) before the request is saved; the saved words are the ones sent
    const text = await composeWa({ title: 'Request extra plates – जास्त ताटांची विनंती', text: extraPlatesMessage(ev, countMeal, s, s.unrequested), mode: 'save', label: 'Save request – विनंती नोंदवा' });
    if (!text || text === 'empty') return;
    // Saved first: a message is never sent for a request that wasn't recorded
    const saved = await saveGuestCounts(c => { c.requests.push({ id: uid('XR'), at: now, qty: s.unrequested, rate: c.rate, countAt: c.counts.at(-1).at, status: 'requested', text }); });
    if (!saved) return;
    refreshCurrent(); renderCount();
    if (phone) {
      await askSheet({ title: 'Request saved – विनंती नोंदवली', message: 'Send it to the client on WhatsApp. Opening WhatsApp is not approval: record their reply when it comes.',
        actions: [{ label: 'Open WhatsApp – पाठवा', style: 'btn-wa', run: () => window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener') }] });
    } else showToast('Approval request recorded. Nothing is billed until the client accepts and you add it. – विनंती नोंदवली');
    return;
  } else if (action === 'count-accept') {
    const input = document.querySelector(`[data-accept="${CSS.escape(id)}"]`); const n = Math.floor(Number(input?.value));
    const r = (D.events.find(e => e.id === curRef).guestCounts?.[countMeal]?.requests || []).find(x => x.id === id);
    if (!r || input.value === '' || !(n >= 0) || n > r.qty) { showToast(`Enter 0 to ${r?.qty ?? ''} plates – संख्या तपासा`, 'error'); return; }
    const evidence = document.querySelector(`[data-evidence="${CSS.escape(id)}"]`)?.value || '', by = (document.querySelector(`[data-by="${CSS.escape(id)}"]`)?.value || '').trim();
    if (!evidence) { showToast('Say how the client approved: written or verbal – मान्यता कशी मिळाली?', 'error'); return; }
    if (evidence === 'verbal' && !by) { showToast('For a verbal approval, write who approved – कोणी मान्य केले?', 'error'); return; }
    await saveGuestCounts(c => { const x = c.requests.find(y => y.id === id); Object.assign(x, { status: 'approved', accepted: n, acceptedAt: now, evidence, ...(by ? { by } : {}) }); });
  } else if (action === 'count-bill') {
    const ev = D.events.find(e => e.id === curRef), s = guestCountStatus(ev, countMeal);
    const add = s.requests.filter(r => r.unbilled).reduce((t, r) => t + toPaise(r.rate) * r.unbilled, 0);
    if (!add) return;
    const to = (toPaise(ev.billing) + add) / 100;
    const ok = await askSheet({ title: 'Add to the bill? – बिलात जोडायचे?',
      message: `${s.unbilled} approved extra ${MEAL_NAME(countMeal).toLowerCase()} plates: bill ${fmtCurrency(ev.billing)} → ${fmtCurrency(to)}.${gstText(gstForBill(ev, to))} A reconciled event becomes provisional again.`,
      actions: [{ label: `Add ${fmtCurrency(add / 100)} – जोडा`, value: true, style: 'btn-primary' }] });
    if (!ok) return;
    const saved = await saveGuestCounts(c => { for (const r of c.requests) if (r.status === 'approved' && !r.billedAt && r.accepted > 0) r.billedAt = now; },
      (c, e) => ({ billing: to, billFrom: 'agreed', billChanges: [...(e.billChanges || []), { at: now, from: e.billing, to, reason: `${s.unbilled} approved extra ${MEAL_NAME(countMeal).toLowerCase()} plates` }], ...gstForBill(e, to) }));
    if (!saved) return;   // saveGuestCounts already said why; the bill is unchanged
    closeModals(); refreshCurrent(); showToast(`Bill is now ${fmtCurrency(to)} – बिल अद्ययावत`); return;
  }
  refreshCurrent(); renderCount();
}

async function saveBookedGuests() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const k = countMeal, raw = qv('count-booked-n'), n = Number(raw);
  if (guestCountStatus(ev, k).started) return;
  if (!(Number.isInteger(n) && n >= 1)) { showFieldErrors({ 'count-booked-n': 'Enter the guests booked (1 or more) – पाहुण्यांची संख्या लिहा' }); return; }
  let patch;
  if (k === 'all') patch = { guests: n };
  else {
    const plan = { ...(ev.mealPlan || {}), [k]: { ...(ev.mealPlan?.[k] || { rate: 0 }), guests: n } };
    patch = { mealPlan: plan };   // the meal's own guests; meals are never added up into the event's number
  }
  try { await patchEvent(ev.id, patch); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  refreshCurrent(); renderCount(); showToast('Guests saved – पाहुणे नोंदवले');
}
async function saveCountPolicy() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const p = { method: qv('cp-method'), counter: qv('cp-counter'), rep: qv('cp-rep'), repPhone: qv('cp-rep-phone'), rules: qv('cp-rules') };
  for (const k of Object.keys(p)) if (!p[k]) delete p[k];
  const confirmed = q('cp-confirmed').checked;
  if (confirmed && !p.method) { showFieldErrors({ 'cp-method': 'Choose the method the client agreed – पद्धत निवडा' }); return; }
  const old = ev.countPolicy || {};
  // The agreement covers the method, who counts and the rules; if any of them changed it is a new agreement
  const sameTerms = ['method', 'counter', 'rules'].every(k => (old[k] || '') === (p[k] || ''));
  if (confirmed) { p.confirmed = true; p.confirmedAt = old.confirmed && sameTerms ? old.confirmedAt : new Date().toISOString(); }
  try { await patchEvent(ev.id, Object.keys(p).length ? { countPolicy: p } : {}, Object.keys(p).length ? [] : ['countPolicy']); }
  catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  refreshCurrent(); renderCount(); showToast('Count method saved – मोजणी पद्धत जतन');
}
// Prefilled, editable request to the client's representative; amounts come from the agreed data (spec §11.5)
function extraPlatesMessage(ev, k, s, qty) {
  const cp = ev.countPolicy || {}, meal = MEAL_NAME(k).toLowerCase(), method = COUNT_METHODS.find(m => m.id === cp.method);
  return `Hello${cp.rep ? ' ' + cp.rep : ''}, for ${ev.name}${k === 'all' ? '' : ' ' + meal}${placeOf(ev, true) ? ' at ' + placeOf(ev, true) : ''} on ${fmtDate(ev.date)}, the confirmed quantity is ${s.contracted} covers at ${fmtCurrency(s.rate)} per additional cover, before any applicable tax. `
    + `Our ${method ? method.en.toLowerCase() : 'count'} currently shows ${s.counted}, i.e. ${qty} more (estimated ${fmtCurrency(toPaise(s.rate) * qty / 100)}). `
    + `Please reply "Approved: ${qty} extra ${k === 'all' ? '' : meal + ' '}covers at ${fmtCurrency(s.rate)} each" (or call us to discuss) so we can record your approval.`;
}

/* ── QUICK EVENT (5.6.0, owner's requirements) ──
   A small, one-time or outsourced job in a few fields, saved as an ordinary event (same store, same money rules):
   type Other, `quick: true`. A bill, money received now (a client payment) and an outsourced caterer's charge (a
   credit expense to them, as on the full form) are optional and saved with the event in one go. Everything else can
   be added later from the event; nothing here is a second kind of record. */
function openQuickEvent() {
  for (const id of ['qev-name', 'qev-guests', 'qev-venue', 'qev-bill', 'qev-rec', 'qev-out-charge']) q(id).value = '';
  q('qev-date').value = today(); q('qev-out').checked = false; q('qev-out-box').hidden = true; q('qev-mode-field').hidden = true;
  populateSelect('qev-mode', PAY_MODES);
  populateSelect('qev-out-ven', [{ v: '', l: 'Choose – निवडा' }, ...D.vendors.filter(v => !isPerson(v)).sort((a, b) => a.name.localeCompare(b.name)).map(v => ({ v: v.id, l: v.name }))]);
  clearFieldErrors(); openSheet('qev-modal');
}
async function saveQuickEvent() {
  const name = qv('qev-name').trim(), date = qv('qev-date'), guests = qv('qev-guests'), bill = qv('qev-bill'), rec = qv('qev-rec');
  const out = q('qev-out').checked, venId = out ? qv('qev-out-ven') : '', charge = out ? qv('qev-out-charge') : '';
  /* The same rules as the full forms (review of #121): the event's name, date, bill and guests (EVENT_RULES), a client
     payment (PAYMENT_RULES) and an expense (EXPENSE_RULES): two decimals, at least ₹1, at most the shared upper limit.
     Only what a quick event leaves optional is relaxed: the place, and an amount left blank. */
  const opt = r => ({ ...r, required: false });
  const { errors } = validate({ name: EVENT_RULES.name, date: EVENT_RULES.date, billing: EVENT_RULES.billing, guests: EVENT_RULES.guests,
    rec: opt(PAYMENT_RULES.amt), charge: opt(EXPENSE_RULES.amt) }, { name, date, billing: bill, guests, rec, charge });
  const errs = Object.fromEntries(Object.entries(errors).map(([k, v]) => [{ name: 'qev-name', date: 'qev-date', billing: 'qev-bill', guests: 'qev-guests', rec: 'qev-rec', charge: 'qev-out-charge' }[k], v]));
  if (out && !venId) errs['qev-out-ven'] = 'Choose who does it – निवडा';
  if (Object.keys(errs).length) { showFieldErrors(errs); return; }
  const record = { id: uid('EV'), name: name.slice(0, 80), date, type: 'Other – इतर', venue: qv('qev-venue').trim().slice(0, 120), billing: Number(bill) || 0, ...(Number(bill) > 0 ? { billFrom: 'agreed' } : {}),
    guests: Number(guests) || 0, photoIds: [], quick: true, _v: 2, ...(out ? { outsourced: true, outVenId: venId } : {}) };
  const pay = rec !== '' ? { id: uid('CP'), evId: record.id, amt: Number(rec), date: today(), mode: qv('qev-mode'), notes: '' } : null;
  const owed = charge !== '' ? { id: uid('EX'), evId: record.id, cat: 'Operations', head: 'Outsourced Event – आउटसोर्स कार्यक्रम', amt: Number(charge),
    date, pay: 'credit', mode: '', venId, dueDate: '', notes: '', billIds: [] } : null;
  try {
    await commitChanges([{ store: 'events', record, expected: null }, ...(pay ? [{ store: 'cPays', record: pay, expected: null }] : []),
      ...(owed ? [{ store: 'expenses', record: owed, expected: null }] : [])], { check: true, extraStores: ['vendors'] });
  } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  await closeModals(); await loadAll(); refreshCurrent();
  showToast('Quick event saved – details can be added later – जतन', 'success', CT !== 'evdetail' ? { label: 'Open – उघडा', run: () => showEvDetail(record.id) } : null);
}

/* ── TYPE IT IN WORDS (v6.0-B) ──
   Type what happened, or use the keyboard's 🎤 (works offline, Hindi and Marathi come out in English letters).
   understand() in nl.js only proposes; this sheet shows "I understood", asks for what it can't decide (which event,
   paid or credit, who was paid), then opens the ordinary form filled in. Nothing is saved here: the form is checked
   and saved as always. Rules (roadmap, v6): paid/credit never guessed, an advance is a client payment and never the
   bill, two events or vendors that fit are asked about, "paid X to <vendor>" is a payment with a switch to a new expense. */
const SAY_KIND = {
  expense: ['Expense', 'खर्च'], cpay: ['Money received from the client (the bill stays as it is)', 'ग्राहकाकडून मिळाले (बिल तसेच)'],
  payven: ['Payment to a vendor or contractor', 'विक्रेत्याला देयक'], event: ['New quick event', 'छोटा कार्यक्रम'],
  labour: ['Workers', 'मजूर'], cook: ['Cooking work by order', 'आचारी काम'], order: ['Supplier order (draft)', 'ऑर्डर (मसुदा)'],
  guests: ['Guest count change (for approval)', 'पाहुणे बदल (मंजुरीसाठी)'], vendor: ['New vendor', 'नवीन विक्रेता'], unknown: ['Not understood yet', 'समजले नाही'] };
const SAY_MEAL = { breakfast: 'Breakfast', lunch: 'Lunch', hightea: 'High tea', dinner: 'Dinner', latenight: 'Late night' };
let say = null;   // { r: understood, ev, pay, mode, ven }
// Several entries said together: the ones still to do, and the one being done
let sayQueue = [], sayPart = null, sayTotal = 0;
function sayNextPart() {
  const part = sayQueue.shift(); if (!part) { sayTotal = 0; return; }
  const no = sayTotal - sayQueue.length;
  const go = () => { q('say-text').value = part.text; q('say-result').innerHTML = ''; sayPart = { ...part, no, total: sayTotal }; runSay(); };
  if (document.querySelector('#say-modal.active')) go(); else { sayMicSetup(); openSheet('say-modal', () => { stopMic(); if (!sayGoing) { sayQueue = []; sayTotal = 0; } }); go(); }
}
let sayGoing = false;   // closing the sheet to open a form is not cancelling the rest
function openSay() {
  sayQueue = []; sayTotal = 0; sayPart = null;
  q('say-text').value = String(readPref('ffv2_saytext', '') || '');   // typed before a reload and never used (6.8.5)
  q('say-result').innerHTML = ''; say = null; sayLangOnce = ''; q('say-lang').hidden = true; q('btn-say-langs').setAttribute('aria-expanded', 'false');
  clearFieldErrors(); sayMicSetup(); openSheet('say-modal', stopMic);
  q('say-text').focus({ preventScroll: true });
}
function runSay() {
  const text = qv('say-text').trim();
  if (!text) { q('say-result').innerHTML = `<div class="say-err">${tr('Write what happened first', 'आधी काय झाले ते लिहा')}</div>`; return; }
  const r = understand(text, { events: D.events, vendors: D.vendors, today: today() });
  // Nothing owed and no advance said: a new paid purchase. An advance to a supplier stays a payment to them (CTO review)
  if (r.kind === 'payven' && r.vendor?.id && !hasDues(r.vendor.id) && !r.advance) { r.kind = 'expense'; r.fromPay = true; r.pay = r.mode ? 'paid' : ''; }
  // Paid money to someone who is owed money, but understood as a new expense: they may be paying what is owed – ask (phone test)
  if (r.kind === 'expense' && r.vendor?.id && hasDues(r.vendor.id) && r.pay !== 'credit') r.owedAsk = true;
  say = { r, text, ev: r.event?.id || '', pay: r.pay || '', mode: r.mode || '', ven: r.vendor?.id || '', evGuess: false };
  if (sayPart) { say.part = sayPart; if (!say.ev && sayPart.event) say.ev = sayPart.event; sayPart = null; }   // one of several: its number, the event said once
  // No event said, and only one event today: shown chosen, marked "check". Never when two could fit, when a day or date
  // was said, or when a word was left that may name another place or event (CTO review, v6.0)
  if (!say.ev && !(r.event?.candidates || []).length && !r.daySaid && !(r.unknownWords || []).length && ['expense', 'cpay', 'labour', 'cook', 'order'].includes(r.kind)) {
    const todays = D.events.filter(e => e.date === today());
    if (todays.length === 1) { say.ev = todays[0].id; say.evGuess = true; }
  }
  renderSay();
  if (sayClear()) { sayDirect = true; sayGo(); }   // nothing to ask: straight to the filled form (one step)
}
/* v6.0-D: the money around this entry, so it is checked before the form opens.
   - Paying a vendor: what they are owed and which bills this settles, oldest first (as payments are applied);
     more than owed: the extra stays with them as an advance; nothing owed: say so and offer a new purchase.
   - Money from the client: bill, received and balance, before and after; more than the balance is flagged;
     no bill set yet: it counts as an advance. Nothing here changes any record. */
function sayMoney() {
  const { r } = say, k = r.kind, amt = Number(r.amount) || 0, rows = [];
  if (k === 'payven' && say.ven) {
    const owed = calcVendorBalance(say.ven, D.expenses, D.vPays).balance;
    if (!(owed > 0)) return `<div class="say-money due" data-say-money>${tr('Nothing is owed to them now. If this was a new purchase, tap "It was a new purchase".', 'सध्या काही देणे नाही. नवीन खरेदी असल्यास "नवीन खर्च" निवडा.')}</div>`;
    let left = amt;
    const bills = unpaidCredit(D.expenses, D.vPays).filter(u => u.x.venId === say.ven).sort((a, b) => (a.x.date || '').localeCompare(b.x.date || ''));
    for (const u of bills) { if (left <= 0) break; const ev = D.events.find(e => e.id === u.x.evId), take = Math.min(left, u.left); left -= take;
      rows.push(`<li>${esc(short(u.x.head || u.x.cat))}${ev ? ' · ' + esc(evWhere(ev)) : ''} · ${fmtCurrency(u.left)}${take < u.left ? ` <span class="meta">(${fmtCurrency(take)} of it)</span>` : ''}</li>`); }
    const extra = Math.round((amt - owed) * 100) / 100;
    return `<div class="say-money" data-say-money><div>${tr('Owed to them now', 'सध्या देणे')}: <b>${fmtCurrency(owed)}</b></div>
      ${rows.length ? `<div class="meta">${tr('This pays, oldest first:', 'हे देयक जुन्या बिलांपासून:')}</div><ul>${rows.join('')}</ul>` : ''}
      ${extra > 0 ? `<div class="due">${tr(`${fmtCurrency(extra)} more than owed: the extra stays with them as an advance.`, `देण्यापेक्षा ${fmtCurrency(extra)} जास्त: आगाऊ म्हणून राहील.`)}</div>` : ''}</div>`;
  }
  if (k === 'cpay' && say.ev) {
    const ev = D.events.find(e => e.id === say.ev); if (!ev) return '';
    const got = calcEventReceived(ev.id, D.cPays);
    if (!billSet(ev)) return `<div class="say-money" data-say-money>${tr(`No bill set yet: received so far ${fmtCurrency(got)}. This counts as an advance.`, `बिल अजून नाही: आतापर्यंत ${fmtCurrency(got)}. ही आगाऊ रक्कम.`)}</div>`;
    const bill = clientDue(ev), left = Math.max(0, bill - got), after = Math.round((left - amt) * 100) / 100;
    return `<div class="say-money" data-say-money><div>${tr('Bill', 'बिल')} ${fmtCurrency(bill)} · ${tr('received', 'मिळाले')} ${fmtCurrency(got)} · ${tr('balance', 'बाकी')} <b>${fmtCurrency(left)}</b></div>
      ${after < 0 ? `<div class="due">${tr(`This is ${fmtCurrency(-after)} more than the balance. Check the amount.`, `हे बाकीपेक्षा ${fmtCurrency(-after)} जास्त आहे. रक्कम तपासा.`)}</div>`
        : `<div class="meta">${tr(`After this: ${fmtCurrency(after)} left.`, `यानंतर बाकी ${fmtCurrency(after)}.`)}</div>`}</div>`;
  }
  return '';
}
const hasDues = venId => calcVendorBalance(venId, D.expenses, D.vPays).balance > 0;
function renderSay() {
  const UNCLEAR = { negative: ['This says it was not done, or should not be done ("nahi", "mat"). Nothing to record. If it did happen, write it again without that word.', 'हे झाले नाही असे दिसते. काहीही नोंदवले जाणार नाही.'],
    cancel: ['This says it was cancelled. Nothing is recorded here: open the entry itself to cancel it.', 'रद्द झाले असे दिसते. इथे काहीही नोंदवले जाणार नाही.'],
    refund: ['Money coming back is not recorded by typing. For money you gave back to a client: open the event, tap Add under Payments received, and tick Refund.', 'परतावा इथे नोंदवला जात नाही. ग्राहकाला पैसे परत दिले असतील तर कार्यक्रमात देयक जोडा व परतावा निवडा. इतर वेळी ते बिल किंवा देयक उघडून दुरुस्त करा.'],
    remind: ['Reminders are not sent from here, and nothing is recorded. Open the event: each contractor and supplier there has a button to send them a message.', 'आठवण इथून पाठवली जात नाही. कार्यक्रम उघडा: प्रत्येक ठेकेदार व विक्रेत्याला संदेश पाठवण्याचे बटण तिथे आहे.'],
    document: ['Bills and quotations are made from the event page, not here. Nothing is recorded.', 'बिल आणि कोटेशन कार्यक्रमाच्या पानावरून बनवा. काहीही नोंदवले नाही.'],
    future: ['This sounds like money still to be paid or still to come, not paid yet. Nothing to record now. To note what you owe a supplier, write it with "udhaar".', 'हे अजून द्यायचे आहे असे दिसते. आता काहीही नोंदवले जाणार नाही.'] };
  const R0 = say.r;
  // Several expenses in one sentence: listed, then recorded one after the other (owner, phone test)
  if (R0.kind === 'multi' && R0.parts) {
    q('say-result').innerHTML = `<div class="sec"><span class="sec-title">${tr(`${R0.parts.length} entries found`, `${R0.parts.length} नोंदी`)}</span></div>
      <div class="card pad say-card" data-say-parts>${R0.parts.map((x, i) => `<div class="say-line"><span class="k">${i + 1}</span><span class="v" data-nl>${esc(short(x.head) || 'Expense')} · ${fmtCurrency(x.amount)}</span></div>`).join('')}
      <div class="meta">${tr('Each opens on its own to check and save, one after the other. Nothing is saved together.', 'प्रत्येक नोंद एकामागून एक उघडेल; प्रत्येक तपासून जतन करा.')}</div></div>
      <div class="btn-row"><button type="button" class="btn btn-primary" id="btn-say-parts">${tr('Record them one by one', 'एकेक करून नोंदवा')}</button></div>`;
    return;
  }
  if (R0.kind === 'unclear' || R0.kind === 'multi') {
    q('say-result').innerHTML = `<div class="card pad say-card" data-say-stop><div class="say-err">${R0.kind === 'multi'
      ? tr(`${R0.amounts.length} amounts found (${R0.amounts.map(a => fmtCurrency(a)).join(', ')}). Please write one entry at a time.`, `${R0.amounts.length} रकमा सापडल्या. एका वेळी एकच नोंद लिहा.`)
      : tr(...UNCLEAR[R0.reason])}</div>${R0.kind === 'multi' ? SAY_FIX() : ''}</div>`;
    return;
  }
  const { r } = say, k = r.kind, line = (en, mr, v, need) => `<div class="say-line"><span class="k">${tr(en, mr)}</span><span class="${v ? 'v' : 'miss'}" data-nl>${v ? esc(String(v)) : need}</span></div>`;
  const need = (en, mr) => tr(en, mr);
  const evPick = ['expense', 'cpay', 'payven', 'labour', 'cook', 'order', 'guests'].includes(k);
  const fits = (r.event?.candidates || []).length > 1 && !say.ev ? `<div class="meta">${tr('More than one event fits: ', 'एकापेक्षा जास्त कार्यक्रम: ')}${r.event.candidates.map(e => `<span data-nl>${esc(e.name)}</span>`).join(', ')}</div>` : '';
  const evSel = evPick ? `<div class="field"><label for="say-ev">${k === 'payven' ? tr('Event (optional)', 'कार्यक्रम (ऐच्छिक)') : tr('Which event', 'कोणता कार्यक्रम')}</label>
    <select id="say-ev">${[{ v: '', l: k === 'payven' ? 'No event – कार्यक्रम नाही' : 'Choose – निवडा' }, ...eventOptions()].map(o => `<option value="${esc(o.v)}"${o.v === say.ev ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select>${fits}</div>` : '';
  const vens = [...(r.vendor?.candidates || []).map(c => D.vendors.find(v => v.id === c.id)).filter(Boolean), ...D.vendors.filter(v => !(r.vendor?.candidates || []).some(c => c.id === v.id)).sort((a, b) => a.name.localeCompare(b.name))];
  const venSel = ['payven', 'expense'].includes(k) || (k === 'order' && !r.counter) ? `<div class="field"><label for="say-ven">${k === 'order' ? tr('Supplier (optional)', 'पुरवठादार (ऐच्छिक)') : k === 'payven' ? tr('Paid to', 'कोणाला दिले') : say.pay === 'credit' ? tr('Owed to', 'कोणाला देणे') : tr('Vendor (optional)', 'विक्रेता (ऐच्छिक)')}</label>
    <select id="say-ven">${[{ v: '', l: 'Choose – निवडा' }, ...vens.map(v => ({ v: v.id, l: v.name }))].map(o => `<option value="${esc(o.v)}"${o.v === say.ven ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select>
    ${!say.ven && r.vendor?.candidates?.length ? `<div class="meta">${tr('Check: ', 'तपासा: ')}${r.vendor.candidates.map(c => `<span data-nl>${esc(c.name)}</span>`).join(', ')}</div>` : r.who && !say.ven ? `<div class="meta">${tr('You wrote: ', 'तुम्ही लिहिले: ')}<span data-nl>${esc(r.who)}</span></div>` : ''}</div>` : '';
  const paySeg = k === 'expense' ? `<div class="field"><div class="seg" role="group" aria-label="Paid now or on credit" id="say-pay">
      <button type="button" data-say-pay="paid" aria-pressed="${say.pay === 'paid'}">Paid now – दिले</button><button type="button" data-say-pay="credit" aria-pressed="${say.pay === 'credit'}">On credit – उधार</button></div>
      ${!say.pay ? `<div class="meta">${r.payHint ? tr('It sounds like credit – please choose.', 'उधार वाटते – कृपया निवडा.') : tr('Not said – please choose.', 'सांगितले नाही – निवडा.')}</div>` : ''}</div>` : '';
  const wantsMode = (k === 'expense' && say.pay === 'paid') || k === 'cpay' || k === 'payven' || (k === 'event' && r.advance);
  const modeSel = wantsMode ? `<div class="field"><label for="say-mode">${tr('How', 'कसे')}</label><select id="say-mode">${[{ v: '', l: 'Choose – निवडा' }, ...PAY_MODES.map(m => ({ v: m, l: m }))].map(o => `<option value="${esc(o.v)}"${o.v === say.mode ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select></div>` : '';
  const amt = r.amount ? fmtCurrency(r.amount) : '';
  let lines = line('What', 'काय', SAY_KIND[k][0] + ' – ' + SAY_KIND[k][1], '');
  if (['expense', 'cpay', 'payven'].includes(k)) lines += line('Amount', 'रक्कम', amt, need('not said', 'सांगितले नाही'));
  if (k === 'expense') lines += line('For', 'कशासाठी', r.head ? short(r.head.head) + (r.head.fromVendor ? ' (usual for this vendor)' : '') : '', need('choose in the form', 'फॉर्ममध्ये निवडा'));
  if (k === 'cpay' && r.advance) lines += `<div class="meta">${tr('An advance is money received. The bill is not changed.', 'आगाऊ म्हणजे मिळालेली रक्कम; बिल बदलत नाही.')}</div>`;
  if (k === 'event') lines += line('Type', 'प्रकार', short(r.type), '') + line('Date', 'दिनांक', r.date ? fmtDate(r.date) + (r.kal ? ' (check: "kal")' : r.dateCheck ? ' (check)' : '') : '', need('choose', 'निवडा'))
    + line('Plates', 'ताटे', r.guests || '', need('optional', 'ऐच्छिक')) + (r.name ? line('Name', 'नाव', r.name, '') : '') + line('Place', 'ठिकाण', r.venue, need('optional', 'ऐच्छिक'))
    + (r.bill ? line('Bill', 'बिल', fmtCurrency(r.bill), '') : '') + (r.advance ? line('Advance', 'आगाऊ', fmtCurrency(r.advance) + ' (money received, not the bill)', '') : '');
  if (k === 'labour' && (r.simple || (r.shifts || []).length)) lines += line('Workers', 'मजूर', r.shifts.length ? r.shifts.map(x => `${x.n} ${short(x.role)} ${SHIFTS[x.shift].split(' – ')[0].toLowerCase()}${x.date ? ` (${fmtDate(x.date)})` : ''}`).join(', ') : r.count ? `${r.count} ${short(r.role)}` : short(r.role), '')
    + (r.bill ? line('Bill', 'बिल', fmtCurrency(r.bill), '') : '') + (r.paid ? line('Paid', 'दिले', fmtCurrency(r.paid) + (r.mode ? ` · ${short(r.mode)}` : ''), '') : '') + (r.rate ? line('Rate', 'दर', fmtCurrency(r.rate), '') : '');
  else if (k === 'labour') lines += line('Workers', 'मजूर', `${r.count} ${short(r.role)}`, '') + line('Meal', 'जेवण', SAY_MEAL[r.meal], need('choose on the sheet', 'शीटवर निवडा')) + (r.rate ? line('Rate', 'दर', fmtCurrency(r.rate), '') : '');
  if (k === 'cook') lines += line('Cook', 'आचारी', `${short(r.role)} · ${r.people} ${r.people === 1 ? 'person' : 'people'}`, '') + line('Dishes', 'पदार्थ', (r.dishes || []).join(', '), need('choose on the sheet', 'शीटवर निवडा'));
  if (k === 'order') lines += line('Items', 'वस्तू', r.items.map(i => `${i.qty} ${i.unit} ${i.name}`).join(', '), '');
  if (k === 'guests') lines += line('Guests', 'पाहुणे', `${r.from} → ${r.to}`, '') + line('Meal', 'जेवण', SAY_MEAL[r.meal], need('check', 'तपासा'));
  if (k === 'vendor') lines += line('Supplies', 'पुरवतो', short(r.specialty) || short(r.cat), need('choose in the form', 'फॉर्ममध्ये निवडा')) + line('Name', 'नाव', r.name, need('type it in the form', 'फॉर्ममध्ये लिहा'));
  const go = { expense: ['Check and save', 'तपासून जतन'], cpay: ['Check and save', 'तपासून जतन'], payven: ['Check and pay', 'तपासून देयक'], event: ['Check and create', 'तपासून तयार करा'],
    labour: r.rate ? ['Add to the labour sheet', 'मजूर शीटवर जोडा'] : ['Check and save', 'तपासून जतन'], cook: ['Add to the labour sheet', 'मजूर शीटवर जोडा'], order: r.counter ? ['Open the event', 'कार्यक्रम उघडा'] : ['Prepare the order', 'ऑर्डर तयार करा'], guests: ['Open the guest count', 'पाहुणे मोजणी उघडा'], vendor: ['Check and add', 'तपासून जोडा'] }[k];
  q('say-result').innerHTML = k === 'unknown'
    ? `<div class="card pad say-card"><div class="say-err">${tr('Not understood. Add the amount and what it was for, e.g. "Gas 1200 cash" – रक्कम आणि कशासाठी ते लिहा.', 'समजले नाही.')}</div>${SAY_FIX()}</div>`
    : `<div class="sec"><span class="sec-title">${say.part ? tr(`Entry ${say.part.no} of ${say.part.total}`, `नोंद ${say.part.no} / ${say.part.total}`) + ' · ' : ''}I understood – समजले</span></div><div class="card pad say-card">${lines}${r.fromPay ? `<div class="meta">${tr('Nothing is owed to this vendor, so this is a new purchase.', 'या विक्रेत्याचे काही देणे नाही: नवीन खर्च.')}</div>` : ''}
      ${evSel}${say.evGuess && say.ev ? `<div class="meta due" data-say-guess>${tr("Today's only event – check it is the right one.", 'आजचा एकमेव कार्यक्रम – बरोबर आहे का ते तपासा.')}</div>` : ''}${sayNotes()}${paySeg}${venSel}${sayMoney()}${modeSel}<div class="say-err" id="say-err" role="alert"></div></div>
      <div class="btn-row"><button type="button" class="btn btn-primary" id="btn-say-go">${go[0]} – ${go[1]}</button></div>
      ${k === 'payven' ? `<button type="button" class="btn btn-secondary" id="btn-say-alt" style="width:100%;margin-top:var(--s2)">It was a new purchase – नवीन खर्च</button>` : ''}
      ${k === 'expense' && r.owedAsk ? `<div class="meta due" data-say-owed style="margin-top:var(--s2)">${tr(`${esc(D.vendors.find(v => v.id === say.ven)?.name || '')} is owed ${fmtCurrency(calcVendorBalance(say.ven, D.expenses, D.vPays).balance)}. Was this paying that?`, 'यांचे देणे बाकी आहे. हे त्याचे देयक होते का?')}</div>
        <button type="button" class="btn btn-secondary" id="btn-say-topay" style="width:100%;margin-top:var(--s2)">Yes, a payment of what's owed – देयक</button>` : ''}
      ${k === 'payven' && !say.ven && r.who ? `<button type="button" class="btn btn-secondary" id="btn-say-newven" style="width:100%;margin-top:var(--s2)">Add "${esc(r.who)}" as a new vendor – नवीन विक्रेता</button>` : ''}`;
}
/* v6.0-C: the page microphone (roadmap v6 rules). Online-first: the button shows only where the browser can turn
   speech into text and the phone is online; offline, the keyboard's 🎤 still works (English best). Speech goes to the
   browser's own speech service; CaterDesk keeps no audio, and says so before the first use. What is heard goes into
   the text box, where it can be corrected, and is then understood like typed text: nothing is saved from speech. */
const SpeechRec = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;
let mic = null, micOn = false, micText = '', micSession = 0;
// The microphone listens in the app language (owner, phone test): मराठी and English–मराठी → Marathi (it also catches English
// words), हिंदी / Hinglish → Hindi, English → English. A different language for one entry is behind a small link.
const appSpeech = () => ({ mr: 'mr-IN', both: 'mr-IN', hi: 'hi-IN', hd: 'hi-IN' }[getLang()] || 'en-IN');
let sayLangOnce = '';
function sayLang() { return sayLangOnce || appSpeech(); }
function sayMicSetup() {
  const can = !!SpeechRec(), online = navigator.onLine !== false;
  q('say-mic-row').hidden = !(can && online);
  q('say-lang').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sayLang === sayLang())));
  q('say-heard').textContent = '';
  q('say-mic-note').textContent = !can ? 'To speak, tap 🎤 on your keyboard. – बोलण्यासाठी कीबोर्डवरील 🎤 वापरा.'
    : !online ? "Offline: tap 🎤 on your keyboard and speak (English works best), or type. – ऑफलाइन: कीबोर्डचा 🎤 वापरा."
    : !readPref('ffv2_mic_told', false) ? "Your speech goes to your browser's speech service to be turned into text. CaterDesk keeps no audio. – आवाज साठवला जात नाही." : '';
  setMicBtn();
}
function setMicBtn() { const b = q('btn-say-mic'); if (!b) return; b.setAttribute('aria-pressed', String(micOn)); b.textContent = micOn ? '■ Listening – tap to stop' : '🎤 Tap and speak – बोला'; }
function stopMic() {
  micSession++;   // late results or errors from this session are ignored from now on
  if (micText) { const box = q('say-text'); if (box) box.value = (box.value.trim() + ' ' + micText).trim(); micText = ''; }   // keep what was heard
  if (mic) { try { mic.abort(); } catch {} } mic = null; micOn = false; setMicBtn(); if (q('say-heard')) q('say-heard').textContent = '';
}
document.addEventListener('visibilitychange', () => { if (document.hidden && micOn) stopMic(); });
const MIC_ERR = { 'not-allowed': "The microphone is blocked for CaterDesk. Allow it in the browser's site settings, or use your keyboard's 🎤.",
  'service-not-allowed': "The microphone is blocked for CaterDesk. Allow it in the browser's site settings, or use your keyboard's 🎤.",
  network: "No connection to the speech service. Use your keyboard's 🎤, or type.", 'no-speech': 'Nothing heard. Tap and speak again.',
  'audio-capture': "No microphone found. Use your keyboard's 🎤, or type.", 'language-not-supported': "This language isn't available here. Try English, or your keyboard's 🎤." };
function toggleMic() {
  if (micOn) { try { mic?.stop(); } catch {} return; }
  const SR = SpeechRec(); if (!SR) return;
  if (navigator.onLine === false) { sayMicSetup(); return; }
  writePref('ffv2_mic_told', true); q('say-mic-note').textContent = '';
  micText = ''; q('say-heard').textContent = '';
  const sess = ++micSession, live = () => sess === micSession;
  mic = new SR(); mic.lang = sayLang(); mic.interimResults = true; mic.continuous = false; mic.maxAlternatives = 1;
  mic.onresult = e => { if (!live()) return; let fin = '', part = '';
    for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0]?.transcript || ''; if (e.results[i].isFinal) fin += ' ' + t; else part += ' ' + t; }
    if (fin) micText = (micText + ' ' + fin).replace(/\s+/g, ' ').trim();
    q('say-heard').textContent = (micText + ' ' + part).replace(/\s+/g, ' ').trim(); };
  mic.onerror = e => { if (!live()) return; q('say-mic-note').textContent = MIC_ERR[e.error] || "The microphone stopped. Try again, or use your keyboard's 🎤."; };
  mic.onend = () => { if (!live()) return; micOn = false; mic = null; setMicBtn(); q('say-heard').textContent = '';
    if (micText) { const box = q('say-text'); box.value = (box.value.trim() + ' ' + micText).trim(); micText = ''; runSay(); } };
  try { mic.start(); micOn = true; setMicBtn(); } catch { mic = null; q('say-mic-note').textContent = "The microphone didn't start. Try again, or use your keyboard's 🎤."; }
}
// What the review must point out before anything opens (CTO review, v6.0)
function sayNotes() {
  const { r } = say, n = [];
  if (r.event?.dateConflict) n.push(tr(`${r.event.candidates.map(e => `${esc(e.name)} is on ${fmtDate(e.date)}`).join('; ')}, not the day you said. Choose the event.`, 'तुम्ही सांगितलेल्या दिवशी हा कार्यक्रम नाही. कार्यक्रम निवडा.'));
  if (r.repeated) n.push(tr('The same words were heard more than once. They are used once.', 'तेच शब्द पुन्हा ऐकू आले. एकदाच धरले आहेत.'));
  if (r.forDay) n.push(tr(`${fmtDate(r.forDay)} is still to come, so it is read as the event's day. The entry gets today's date.`, `${fmtDate(r.forDay)} अजून यायची आहे, म्हणून ती कार्यक्रमाची तारीख धरली. नोंद आजच्या तारखेची होईल.`));
  if (r.payConflict) n.push(tr('You said both credit and a way of paying. Which is it?', 'उधार आणि पैसे दिले दोन्ही सांगितले. कोणते?'));
  if (r.modeConflict) n.push(tr(`You said ${r.modeConflict.map(m => short(m)).join(' and ')}. Choose how it was paid.`, 'कसे दिले ते निवडा.'));
  if (r.txDate) n.push(tr(`Date of this entry: ${fmtDate(r.txDate)}${r.dateCheck ? ' – check it' : ''}.`, `नोंदीची तारीख: ${fmtDate(r.txDate)}`));
  if (r.dateWritten) n.push(tr(`A date was written ("${esc(r.dateWritten)}"): set it in the form.`, 'लिहिलेली तारीख फॉर्ममध्ये भरा.'));
  return n.map(x => `<div class="meta due" data-say-note>${x}</div>`).join('');
}
const SAY_FIX = () => `<div class="meta">${tr('Correct the words above, then tap Understand again.', 'वरचे शब्द दुरुस्त करा, मग पुन्हा "समजून घ्या" दाबा.')}</div>`;
function sayErr(msg) { const e = q('say-err'); if (e) e.textContent = msg; }
function sayRead() { if (!say) return; say.ev = q('say-ev')?.value ?? say.ev; say.mode = q('say-mode')?.value ?? say.mode; say.ven = q('say-ven')?.value ?? say.ven; }
async function sayGo() {
  sayRead(); const { r } = say, k = r.kind;
  if (['expense', 'cpay', 'payven'].includes(k) && !(r.amount > 0)) return sayErr('Write the amount – रक्कम लिहा');
  if (['expense', 'cpay', 'labour', 'cook', 'order', 'guests'].includes(k) && !say.ev) return sayErr('Choose the event – कार्यक्रम निवडा');
  if (k === 'expense' && !say.pay) return sayErr('Choose paid now or on credit – दिले की उधार ते निवडा');
  if (k === 'payven' && !say.ven) return sayErr('Choose who was paid – कोणाला दिले ते निवडा');
  if (((k === 'expense' && say.pay === 'paid') || k === 'cpay' || k === 'payven' || (k === 'event' && r.advance)) && !say.mode) return sayErr('Choose how it was paid – कसे दिले ते निवडा');
  if (qv('say-text').trim() !== say.text) { say = null; q('say-result').innerHTML = ''; return; }   // the text changed after it was understood
  sayGoing = true; await closeOverlay(); sayGoing = false; writePref('ffv2_saytext', '');
  if (k === 'expense') {
    openExpModal({ prefill: { evId: say.ev, cat: r.head?.cat || '', head: r.head?.head || '', venId: say.ven, pay: say.pay, mode: say.pay === 'paid' ? say.mode : '', ...(r.txDate ? { date: r.txDate } : {}) } });
    q('exp-amt').value = r.amount; expTouched.pay = true;
    if (say.pay === 'paid' && say.mode) q('exp-mode').value = say.mode;
  } else if (k === 'cpay') {
    openCPayModal(say.ev); q('cpay-amt').value = r.amount; q('cpay-mode').value = say.mode; if (r.txDate) q('cpay-date').value = r.txDate;
  } else if (k === 'payven') {
    openVPayModal(say.ven, null, '', { amt: r.amount, evId: say.ev }); if (q('vpay-mode')) q('vpay-mode').value = say.mode; if (r.txDate && q('vpay-date')) q('vpay-date').value = r.txDate;
  } else if (k === 'event') {
    openQuickEvent();
    q('qev-name').value = [short(r.type) === 'Other' ? (r.name ? '' : 'Event') : short(r.type), r.name || r.venue].filter(Boolean).join(' – ');
    if (r.date) q('qev-date').value = r.date; if (r.guests) q('qev-guests').value = r.guests; if (r.venue) q('qev-venue').value = r.venue; if (r.bill) q('qev-bill').value = r.bill;
    if (r.advance) { q('qev-rec').value = r.advance; q('qev-rec').dispatchEvent(new Event('input', { bubbles: true })); if (say.mode) q('qev-mode').value = say.mode; }
  } else if (k === 'vendor') {
    openVenModal(null, 'vendor', { cat: r.cat || '' });
    if (r.name) q('ven-name').value = r.name; if (r.phone && q('ven-phone')) q('ven-phone').value = r.phone;
    if (r.specialty && [...q('ven-specialty').options].some(o => o.value === r.specialty)) q('ven-specialty').value = r.specialty;
  } else {
    // v6.0-E: labour, cooking work, supplier orders and guest changes open on the event, filled in, for checking and saving
    await showEvDetail(say.ev);
    if (k === 'labour' && sayWorkers(r)) sayIntoWorkers(r);
    else if (k === 'labour' || k === 'cook') { openLabModal(); sayIntoLabour(r); }
    else if (k === 'order' && !r.counter) { openBuyModal({ free: { items: r.items, venId: say.ven || r.vendor?.id || '' } }); if (r.date) q('buy-date').value = r.date; }
    else if (k === 'guests') {
      const ev = D.events.find(e => e.id === say.ev), keys = ev ? countKeys(ev) : [];
      if (r.meal && keys.includes(r.meal)) countMeal = r.meal;
      openCountModal();
      if (q('count-n')) q('count-n').value = r.to;
      if (q('count-note') && r.from) q('count-note').value = `${r.from} → ${r.to}`;
      showToast(`Check the meal, then Save count. Extra plates need the client's approval. – जेवण तपासा, मग मोजणी जतन करा.`);
    } else {   // counter plates (dosa, chaat…): the event's menu and counter orders
      showToast(`${r.items.map(i => `${i.qty} ${i.unit} ${i.name}`).join(', ')}: add them as counter orders from the menu.`);
    }
  }
  sayFilledNote();
}
/* One step (owner, 28 Nov 2026): when the sentence leaves nothing to decide, the review is skipped and the ordinary form
   opens filled in, with this line at its top; it is still checked and saved there. Anything to ask or check keeps the review:
   a missing or guessed event, paid / credit or how it was paid, a conflict, a date to check, two amounts, a payment above
   what is owed or above the balance, nothing owed, workers who came with no meal said, counter plates. */
function sayClear() {
  const { r } = say, k = r.kind;
  if (['unknown', 'unclear', 'multi'].includes(k)) return false;
  if (r.event?.dateConflict || r.payConflict || r.modeConflict || r.dateCheck || r.dateWritten || say.evGuess || r.fromPay || r.owedAsk) return false;
  if (['expense', 'cpay', 'labour', 'cook', 'order', 'guests'].includes(k) && !say.ev) return false;
  if (k === 'expense' && (!(r.amount > 0) || !say.pay || (say.pay === 'paid' && !say.mode) || (say.pay === 'credit' && !say.ven) || !r.head)) return false;
  if (k === 'cpay') { const ev = D.events.find(e => e.id === say.ev);
    if (!(r.amount > 0) || !say.mode || !ev || (billSet(ev) && r.amount > Math.max(0, clientDue(ev) - calcEventReceived(ev.id, D.cPays)))) return false; }
  if (k === 'payven') { const owed = say.ven ? calcVendorBalance(say.ven, D.expenses, D.vPays).balance : 0;
    if (!(r.amount > 0) || !say.ven || !say.mode || !(owed > 0) || r.amount > owed) return false; }
  if (k === 'event' && (!r.date || (r.advance && !say.mode))) return false;
  if (r.repeated) return false;
  if (k === 'labour' && r.labour === 'came' && !SAY_SHIFT[r.meal] && !(r.shifts || []).length) return false;
  if (k === 'order' && r.counter) return false;
  return true;
}
let sayDirect = false;
function sayAfterForm() {   // with entries still to do, the next opens when this form closes (saved or not)
  if (!sayQueue.length) { sayTotal = 0; return; }
  const ov = [...document.querySelectorAll('.modal-ov.active')].filter(o => o.id !== 'say-modal').pop();
  if (!ov) { setTimeout(sayNextPart, 300); return; }
  const watch = new MutationObserver(() => { if (!ov.classList.contains('active')) { watch.disconnect(); setTimeout(sayNextPart, 350); } });
  watch.observe(ov, { attributes: true, attributeFilter: ['class'] });
}
function sayFilledNote() {
  sayAfterForm(); saveDraft();   // 6.10: the words are gone from the box, so what they filled is kept at once
  if (!sayDirect) return; sayDirect = false;
  const ov = [...document.querySelectorAll('.modal-ov.active')].filter(o => o.id !== 'say-modal').pop(); if (!ov) return;
  ov.querySelector('.say-filled')?.remove();
  const note = document.createElement('div'); note.className = 'meta say-filled'; note.setAttribute('role', 'status');
  note.innerHTML = tr('Filled in from what you said – check and save.', 'तुम्ही सांगितल्याप्रमाणे भरले आहे – तपासून जतन करा.');
  const head = ov.querySelector('.s-head'); head ? head.after(note) : ov.querySelector('.sheet')?.prepend(note);
  const watch = new MutationObserver(() => { if (!ov.classList.contains('active')) { note.remove(); watch.disconnect(); } });   // only for this opening
  watch.observe(ov, { attributes: true, attributeFilter: ['class'] });
}
// Shift for a meal on the labour sheet: breakfast and lunch are the morning shift, high tea and dinner the evening, late night the night
/* 6.10: workers said by shift, with their bill and what was paid, fill the simple Workers form; it is checked and saved
   there. An event already kept the detailed way (lines, plan or orders) stays on its sheet, unless a shift or money was said. */
const sayWorkers = r => { const ev = evById(say.ev); if (!ev || r.rate) return false;
  return !!r.simple || !((ev.labour?.rows || []).some(x => !isExtra(x) && !isJob(x)) || (LO.planOf(ev)?.needs || []).some(n => !n.cancel) || LO.ordersOf(ev).length); };
function sayDays(r, ev) {   // the day of each shift: the one said, else the event's days (loading, and anything before a first "morning", the day before)
  const days = [...new Set(eventServices(ev).services.map(s => s.date || ev.date))].filter(Boolean).sort(), first = days[0] || ev.date;
  const free = r.shifts.filter(x => !x.date), n = Math.max(0, ...free.map(x => x.grp)) + 1, g0 = free.filter(x => x.grp === 0);
  const before = g0.some(x => x.shift === 'l') || n > Math.max(1, days.length);
  return r.shifts.map(x => ({ ...x, date: x.date || (x.said && !days.includes(x.said) ? slShiftDay(x.said, x.grp) : '') || slShiftDay(first, x.grp - (before && (n > 1 || x.shift === 'l' || (x.shift === 'n' && !g0.some(y => 'me'.includes(y.shift)))) ? 1 : 0)) }));
}
function sayIntoWorkers(r) {
  const ev = evById(say.ev), shifts = sayDays(r, ev), roles = [...new Set([r.role, ...shifts.map(x => x.role)])];
  // One entry of these workers already there with no bill, and nothing said that differs: it is completed, not repeated
  const same = slOf(ev).filter(b => roles.length === 1 && slRoles(b).every(x => x === r.role) && !slMoney(b).x && (!say.ven || !b.venId || b.venId === say.ven));
  const fits = same.length === 1 && shifts.every(x => { const l = same[0].lines.find(l => l.date === x.date && l.shift === x.shift); return !l || l.n === x.n; });
  openSimpleLabour(fits ? same[0].id : ''); const d = slDraft; if (!d) return;
  if (!fits) d.groups = roles.map(role => ({ role, n: {} }));
  for (const x of shifts) { d.groups.find(g => g.role === x.role).n[`${x.date}|${x.shift}`] = String(x.n); if (!d.days.includes(x.date)) d.days.push(x.date); }
  d.days.sort(); if (say.ven && !d.venId) d.venId = say.ven;
  if (r.bill) d.bill = String(r.bill); if (r.paid) { d.paid = String(r.paid); d.mode = say.mode || r.mode || ''; }
  renderSl();
  const say1 = !shifts.length && r.count ? `Type the ${r.count} ${short(r.role)} under the right day and shift. – योग्य दिवस व शिफ्ट निवडा.`
    : fits ? 'Added to the workers already here. Check and save. – आधीच्या नोंदीत जोडले, तपासून जतन करा.' : '';
  if (say1) showToast(say1);   // otherwise the note in the form says to check and save
}
const SAY_SHIFT = { breakfast: 'm', lunch: 'm', hightea: 'e', dinner: 'e', latenight: 'n' };
function sayIntoLabour(r) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  if (!(ev.labour?.rows || []).length && labRows.length === 1 && !heads(labRows[0]) && !(Number(labRows[0].rate) > 0)) labRows = [];   // the empty starter line
  let said = null;   // the line said, opened for a check
  if (r.kind === 'labour') {
    /* CTO review (v6.0): "15 boys bulana" is a requirement, "12 boys aaye" is attendance. A requirement sets only how many
       were asked for: shift counts (who came, and the cost) are never touched. Attendance sets the meal's shift on the
       one line of that worker type; with several lines (contractors), or no meal said, nothing is guessed. */
    const same = labRows.filter(x => !isExtra(x) && !isJob(x) && x.role === r.role), shift = SAY_SHIFT[r.meal];
    if (same.length > 1) { showToast(`${short(r.role)} is on ${same.length} lines (different contractors). Enter ${r.count} on the right one.`); renderLabRows(); return; }
    if (r.labour === 'came' && !shift) { showToast(`Enter the ${r.count} ${short(r.role)} who came in the right shift.`); renderLabRows(); return; }
    const row = same[0] || newWorkerRow(r.role);
    if (r.labour === 'came') row.counts = { ...(row.counts || {}), [shift]: r.count };
    else row.asked = r.count;
    if (!same.length) labRows.push(row);
    said = row;
    showToast(r.labour === 'came' ? `${r.count} ${short(r.role)} came: ${SHIFTS[shift].split(' – ')[0].toLowerCase()} shift. Check the contractor and save.`
      : `${r.count} ${short(r.role)} asked for${r.meal ? ' (' + SAY_MEAL[r.meal] + ')' : ''}. Who came is entered later. Check the contractor and save.`);
  } else {
    const row = newWorkerRow(r.role);
    row.people = r.people; row.dishes = [...(r.dishes || [])];
    if (r.meal) { row.meal = r.meal; const svcs = eventServices(ev).services.filter(x => x.meal === r.meal); if (svcs.length === 1) row.svc = svcs[0].id; }
    labRows.push(row); said = row;
    showToast(`${short(r.role)} added: ${r.people} ${r.people === 1 ? 'person' : 'people'}${row.dishes.length ? ' for ' + row.dishes.join(', ') : ''}. Check and save.`);
  }
  openLabLine(labRows.indexOf(said), false);   // 6.2.1 compact sheet: the line just said opens, ready to check (CTO review)
}
document.addEventListener('click', e => {
  const b = e.target.closest('#say-modal [data-say-pay]');
  if (b) { sayRead(); say.pay = b.dataset.sayPay; renderSay(); return; }
  const lb = e.target.closest('#say-modal [data-say-lang]');
  if (lb) { sayLangOnce = lb.dataset.sayLang; stopMic(); sayMicSetup(); return; }
  if (e.target.closest('#btn-say-langs')) { const g = q('say-lang'), show = g.hidden; g.hidden = !show; q('btn-say-langs').setAttribute('aria-expanded', String(show)); return; }
  if (e.target.closest('#btn-say-mic')) { toggleMic(); return; }
  if (e.target.closest('#btn-say-parts') && say?.r?.parts) { sayQueue = say.r.parts.slice(); sayTotal = sayQueue.length; sayNextPart(); return; }
  if (e.target.closest('#btn-say')) runSay();
  else if (e.target.closest('#btn-say-go')) sayGo();
  else if (e.target.closest('#btn-say-newven')) { const who = say?.r?.who || ''; closeOverlay().then(() => { openVenModal(null, 'vendor', { cat: say?.r?.head?.cat || '' }); q('ven-name').value = who; }); }
  else if (e.target.closest('#btn-say-topay')) { sayRead(); say.r = { ...say.r, kind: 'payven', owedAsk: false, alt: 'expense' }; renderSay(); }
  else if (e.target.closest('#btn-say-alt')) { sayRead(); say.r = { ...say.r, kind: 'expense', head: say.r.head || null }; say.pay = say.mode ? 'paid' : ''; renderSay(); }
});
document.addEventListener('input', e => { if (e.target.id === 'say-text') writePref('ffv2_saytext', e.target.value.slice(0, 1000)); if (e.target.id !== 'say-text' || !say) return;
  say = null; q('say-result').innerHTML = `<div class="meta due" data-say-stale>${tr('The text changed. Tap Understand again.', 'मजकूर बदलला. पुन्हा "समजून घ्या" दाबा.')}</div>`; });
document.addEventListener('change', e => { const sel = e.target.closest('#say-modal select'); if (!sel || !say) return;
  sayRead(); if (sel.id === 'say-ev') say.evGuess = false;
  if (sel.id === 'say-ev' || sel.id === 'say-ven') renderSay(); });

/* ── EVENT CLOSING REPORT (5.6.0): closureReport() in utils.js, shown, shared as text or printed ── */
const RECON_NAME = { reconciled: 'Reconciled', reopened: 'Reopened after changes – check again', pending: 'Not reconciled yet' };
const ADJ_NAME = { discount: 'Discount', waiver: 'Waived', writeoff: 'Written off' };
function closureText(r) {
  const L = [], c = fmtCurrency, line = (label, v) => L.push(`${label}: ${v}`);
  L.push(`EVENT CLOSING REPORT – ${r.ev.name}`, 'For internal use: shows costs, margins and supplier balances. Not for the client.', [fmtDate(r.ev.date), r.ev.venue, r.ev.guests ? `${r.ev.guests} guests` : ''].filter(Boolean).join(' · '));
  L.push(`Status: ${RECON_NAME[r.recon]}${r.recon === 'reconciled' && r.reconAt ? ` (${fmtDate(localDay(r.reconAt))})` : ''}${r.provisional ? ' · figures are PROVISIONAL' : ''}`);
  L.push('', 'BILLING');
  if (r.quote) line(`Quotation v${r.quote.v}${r.quote.option !== 'A' ? ` (option ${r.quote.option})` : ''}, ${r.quote.status}`, `${c(r.quote.total)}${r.quote.gst ? ` + GST ${c(r.quote.gst)}` : ''}`);
  if (!r.billSet) L.push('Final bill: not set yet'); else {
    line('Final bill (income)', c(r.bill)); if (r.gst) line('GST (collected for the government, not income)', c(r.gst)); line('Client pays', c(r.due)); }
  line('Received', `${c(r.received)}${r.payments ? ` (${r.payments} payment${r.payments > 1 ? 's' : ''})` : ''}`);
  for (const a of r.adjustments) line(ADJ_NAME[a.kind] || a.kind, c(a.amt));
  if (r.over) line('Overpaid by client', c(r.over)); else if (r.billSet) line('Outstanding', c(r.outstanding));
  if (r.disputed) line('Disputed', c(r.disputed));
  L.push('', 'COSTS OF THIS EVENT');
  if (!r.byCat.length) L.push('- None recorded');
  for (const x of r.byCat) L.push(`- ${short(x.key)}: ${c(x.amt)}`);
  line('Total costs', c(r.costs));
  const party = v => `- ${v.name}: ${c(v.amt)}${v.credit ? ` · on credit ${c(v.credit)} · settled ${c(v.settled)} · still to pay ${c(v.outstanding)}` : ' · paid'}`;
  if (r.suppliers.length) { L.push('', 'By supplier (this event only)'); for (const v of r.suppliers) L.push(party(v)); }
  if (r.contractors.length) { L.push('', 'Labour contractors (this event only)'); for (const v of r.contractors) L.push(party(v)); }
  if (r.payable) line('Still to pay for this event', c(r.payable));
  if (r.noVendor) line('Paid with no vendor named', c(r.noVendor));
  if (r.shared.length) { L.push('', 'Shared bills (this event\'s part)'); for (const x of r.shared) L.push(`- ${short(x.head)}: ${c(x.part)} of ${c(x.total)}`); }
  if (r.budget || r.purchaseEst) { L.push('', 'ESTIMATED AGAINST ACTUAL');
    if (r.budget) line('Expected cost (budget)', `${c(r.budget)} · actual ${c(r.costs)} · ${r.costs > r.budget ? `${c(r.costs - r.budget)} over` : `${c(r.budget - r.costs)} under`}`);
    if (r.purchaseEst) line('Purchase estimates', c(r.purchaseEst)); }
  L.push('', 'RESULT');
  if (r.perPlate.cost != null) line('Cost per plate', c(r.perPlate.cost));
  if (r.billSet && r.perPlate.bill != null) line('Bill per plate', c(r.perPlate.bill));
  const noCost = !r.ev.outsourced && !r.costs;   // 6.3.2: no cost recorded yet: the margin is not known, not 100%
  if (r.billSet) { line(`${r.ev.outsourced ? 'Commission' : 'Contribution'}${noCost ? ' (no costs recorded yet)' : r.provisional ? ' (provisional)' : ''}`, `${c(r.contribution)}${r.bill > 0 ? (noCost ? ' · margin not known' : ` · margin ${r.margin}%`) : ''}`);
    if (r.perPlate.contribution != null) line('Contribution per plate', c(r.perPlate.contribution)); }
  else L.push('Contribution: not known until the bill is set');
  if (r.open.length) { L.push('', 'STILL OPEN (costs may be incomplete)'); for (const o of r.open) L.push(`- ${o.en}`); }
  const ctx = r.context;
  if (ctx.balances.length || ctx.stock || ctx.unallocated) {
    L.push('', 'FOR REFERENCE – NOT COUNTED IN THIS EVENT');
    for (const b of ctx.balances) L.push(`- ${b.name}: ${c(b.balance)} owed in total (all events)`);
    if (ctx.stock) L.push(`- Common stock, not given to any event: ${c(ctx.stock)}`);
    if (ctx.unallocated) L.push(`- Expenses on no event: ${c(ctx.unallocated)}`);
  }
  return L.join('\n');
}
const closureOf = ev => closureReport(ev, { events: D.events, expenses: [...D.expenses, ...(D.drafts || []).filter(x => !D.expenses.some(y => y.id === x.id))], cPays: D.cPays, vPays: D.vPays, vendors: D.vendors });
function openClosure() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const r = closureOf(ev);
  q('close-note').innerHTML = r.provisional ? `<div class="card pad due-note" role="status">${tr('Provisional: the event is not reconciled or something is still open (listed at the end).', 'अंदाजे: हिशोब पूर्ण नाही.')}</div>` : '';
  q('close-text').textContent = closureText(r);
  openSheet('closing-modal');
}
function printClosure() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const profile = getProfile();
  printDoc(`<div class="pd"><header class="pd-head"><div class="pd-biz">${esc(profile.name || 'CaterDesk')}</div></header>
    ${closureOf(ev).provisional ? '<div class="pd-draft">PROVISIONAL – NOT FINAL</div>' : ''}<pre style="white-space:pre-wrap;font:inherit;margin:12px 0 0">${esc(closureText(closureOf(ev)))}</pre></div>`);
}
function shareClosure() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const text = closureText(closureOf(ev));
  composeWa({ title: 'Share the closing report – अहवाल पाठवा', text, share: `Closing report – ${ev.name}`, label: 'Share – पाठवा', note: 'Changing the words here does not change the report.' });
}
async function copyClosure() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  try { await navigator.clipboard.writeText(closureText(closureOf(ev))); showToast('Copied – कॉपी केले'); }
  catch { showToast('Could not copy. Use Share instead. – कॉपी झाले नाही', 'error'); }
}

/* ── CLIENT EXTRAS (event page, 6.2.0) ──
   Owner, 29 Nov 2026: besides the meals the client is charged for counter setup, a bhatji package, nadaswaram,
   thamboolam or single items. Each extra says how it is charged (per piece, fixed, or included in the package) and,
   separately, what the team needs (4 artists, 2 hours · 7 PM). The bill follows meals + extras only while it is the
   app's own figure: a bill typed by hand, an accepted quote or a reconciled event is never changed here. */
const xtCharge = k => (EXTRA_CHARGES.find(c => c[0] === k) || EXTRA_CHARGES[1]);
// The row's second line: how it is charged, what the team needs, when. Typed text is escaped; tr() labels are markup.
function extraRowText(x) {
  const how = x.charge === 'piece' ? esc(`${x.qty}${x.unit ? ' ' + x.unit : ''} × ${fmtCurrency(x.rate)}`) : x.charge === 'included' ? tr('Included in the package', 'पॅकेजमध्ये') : tr('Fixed', 'ठरलेली');
  return [how, x.work ? esc(x.work) : '', x.meal ? esc(MEALS[x.meal]) : tr('Whole event', 'संपूर्ण कार्यक्रम'), x.time ? esc(fmtTime(x.time)) : ''].filter(Boolean).join(' · ');
}
function extrasCard(ev) {
  const xs = Array.isArray(ev.extras) ? ev.extras : [];
  if (ev.outsourced && !xs.length) return '';
  const totalP = extrasTotalP(ev);
  return `<div class="sec"><span class="sec-title">${tr('Extras for the client', 'ग्राहकासाठी अतिरिक्त')}</span>
      <span style="display:flex;gap:var(--s2);flex-wrap:wrap"><button type="button" class="btn-sm" data-action="items-order">${icon('message', 16)}${tr('Order items', 'वस्तू ऑर्डर')}</button>
      <button type="button" class="btn-sm" data-action="extra-add">${icon('plus', 16)}${tr('Add extra', 'जोडा')}</button></span></div>
    ${xs.length ? (h => xs.length > 3 ? fold('extras', tr(`${xs.length} extras`, `${xs.length} अतिरिक्त`), fmtCurrency(totalP / 100), h) : h)(`<div class="card list" id="extras-list">${xs.map(x => { const po = extraPurchase(ev, x);
      return `<div class="row${x.charge === 'included' && !po ? '' : ' lab-cook-row'}" role="button" tabindex="0" data-action="extra-edit" data-id="${esc(x.id)}">
        <div class="row-body"><div class="title-sm trunc" data-nl>${esc(x.name)}</div><div class="meta t-flow" data-nl>${extraRowText(x)}</div>${x.note ? `<div class="meta" data-nl>${esc(x.note)}</div>` : ''}</div>
        <div class="amt-sm">${x.charge === 'included' ? `<span class="meta">${tr('Included', 'पॅकेजमध्ये')}</span>` : fmtCurrency(extraAmountP(x) / 100)}</div></div>
      <div class="lab-cook-btns xt-order" data-xt-order="${esc(x.id)}" style="padding-left:var(--s4)">${po ? `<span class="meta" data-nl>${esc(D.vendors.find(v => v.id === po.venId)?.name || '')} · ${esc(qtyText(po))}</span> ${buyChip(po)}`
        : `<button type="button" class="btn-sm" data-action="extra-order" data-id="${esc(x.id)}">${icon('message', 16)}${tr('Order from a vendor', 'विक्रेत्याकडून मागवा')}</button>`}</div>`; }).join('')}
      <div class="row" style="min-height:44px"><div class="row-body"><div class="title-sm">${tr('Extras total', 'एकूण अतिरिक्त')}</div></div><div class="amt-sm" data-extras-sum>${fmtCurrency(totalP / 100)}</div></div></div>`)
    : ''}`;
}
/* 6.6.1 (owner): an extra (counter setup, rented utensils, a tent…) is ordered from its vendor with the same purchase order
   as anything bought: one WhatsApp message, in English, Marathi or Hindi, editable, saved before it goes. Its order is the
   latest one for an item of the same name not taken off the menu (stored purchases are unchanged: no new field). */
const extraPurchase = (ev, x) => [...(ev.purchases || [])].reverse().find(p => p.extra && p.status !== 'cancelled' && p.item.trim().toLowerCase() === String(x.name).trim().toLowerCase()) || null;
function orderExtra(id) {
  const ev = D.events.find(e => e.id === curRef), x = (ev?.extras || []).find(e => e.id === id); if (!x) return;
  const unit = BUY_UNITS.find(([k, l]) => [k, ...l.split(' – ')].some(w => w.toLowerCase() === String(x.unit || '').trim().toLowerCase()))?.[0] || 'pcs';
  const s = x.meal ? eventServices(ev).services.find(z => z.meal === x.meal) : null;
  const last = [...D.events].flatMap(e => e.purchases || []).filter(p => p.extra && p.item.trim().toLowerCase() === x.name.trim().toLowerCase() && p.venId).at(-1);
  openBuyModal({ free: { items: [{ name: x.name, qty: x.charge === 'piece' && x.qty > 0 ? x.qty : 1, unit }], venId: last?.venId || '',
    title: `${esc(x.name)} · ${tr('order', 'ऑर्डर')}`, date: s?.date || ev.date, time: x.time || s?.time || '' } });
}
let xtState = null;
function setXtCharge(k) {
  q('xt-charge').querySelectorAll('[data-charge]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.charge === k)));
  q('xt-piece').hidden = k !== 'piece'; q('xt-fixed').hidden = k !== 'fixed';
  if (xtState) xtState.charge = k;
  xtTotal();
}
function xtRead() {
  const ch = xtState?.charge || 'fixed', num = id => qv(id).trim() === '' ? NaN : Number(qv(id));
  return { name: qv('xt-name').trim(), charge: ch,
    ...(ch === 'piece' ? { qty: num('xt-qty'), rate: num('xt-rate'), ...(qv('xt-unit').trim() ? { unit: qv('xt-unit').trim() } : {}) } : {}),
    ...(ch === 'fixed' ? { amt: num('xt-amt') } : {}),
    ...(qv('xt-work').trim() ? { work: qv('xt-work').trim() } : {}), ...(qv('xt-meal') ? { meal: qv('xt-meal') } : {}),
    ...(qv('xt-time') ? { time: qv('xt-time') } : {}), ...(qv('xt-note').trim() ? { note: qv('xt-note').trim() } : {}) };
}
function xtTotal() {
  const x = xtRead();
  q('xt-total').innerHTML = x.charge === 'included' ? tr('Included in the package: no charge to the client; still on the function sheet', 'पॅकेजमध्ये: वेगळी आकारणी नाही')
    : checkExtra({ ...x, name: x.name || 'x' }) ? '' : tr(`Amount ${fmtCurrency(extraAmountP(x) / 100)}`, `रक्कम ${fmtCurrency(extraAmountP(x) / 100)}`);
}
function xtFill(x) {
  q('xt-name').value = x.name || ''; q('xt-qty').value = x.qty ?? ''; q('xt-unit').value = x.unit || ''; q('xt-rate').value = x.rate ?? '';
  q('xt-amt').value = x.amt ?? ''; q('xt-work').value = x.work || ''; q('xt-time').value = x.time || ''; q('xt-note').value = x.note || '';
  if ([...q('xt-meal').options].some(o => o.value === (x.meal || ''))) q('xt-meal').value = x.meal || '';
  setXtCharge(x.charge || 'fixed');
}
function openExtra(id = '') {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const x = id ? (ev.extras || []).find(e => e.id === id) : null; if (id && !x) return;
  xtState = { id: x?.id || '', charge: x?.charge || 'fixed' };
  q('xt-mtitle').textContent = x ? `${x.name} – अतिरिक्त` : 'Extra for the client – अतिरिक्त';
  q('xt-meal').innerHTML = `<option value="">Whole event – संपूर्ण कार्यक्रम</option>` + MEAL_ORDER.filter(m => (ev.meals || []).includes(m) || x?.meal === m).map(m => `<option value="${m}">${MEALS[m]}</option>`).join('');
  const lib = usualExtras(D.events);
  q('xt-lib-f').hidden = !!x;
  q('xt-lib').innerHTML = lib.slice(0, 12).map((l, i) => `<button type="button" class="f-chip" data-xt-lib="${i}">${esc(l.name)}</button>`).join('');
  xtState.lib = lib;
  xtFill(x || { charge: 'fixed' });
  q('xt-hint').textContent = ''; q('btn-del-extra').hidden = !x; clearFieldErrors();
  openSheet('xt-modal');
}
// A usual extra: its name, how it is charged and its last rate fill in; everything can be changed for this event
function pickUsualExtra(i) {
  const l = xtState?.lib?.[i]; if (!l) return;
  xtFill({ name: l.name, charge: l.charge, unit: l.unit, rate: l.rate, amt: l.amt, work: l.work, meal: qv('xt-meal'), time: qv('xt-time'), qty: qv('xt-qty') || '' });
  q('xt-lib').querySelectorAll('[data-xt-lib]').forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.xtLib) === i)));
  q('xt-hint').innerHTML = l.used ? tr(`Last charged ${l.charge === 'piece' ? `${fmtCurrency(l.rate)} each` : l.charge === 'fixed' ? fmtCurrency(l.amt) : 'as included'} (${fmtDate(l.last)}) · change it for this event if needed`, 'मागील दर भरला आहे; बदलता येतो')
    : tr('No usual rate yet: enter this event\'s', 'दर लिहा');
}
// The bill after an extras change: the app's own figure follows meals + extras; anything else is left as the owner set it
/* 6.2.2 (CTO review; owner: "remember it"): only a calculated bill follows meals + extras. An agreed or quoted bill is
   never changed here, even when its amount happens to match. An older event (no record of where its bill came from)
   whose bill matches meals + extras is asked about once (ask). Removing the last charged extra when nothing else is
   priced takes a calculated bill back to ₹0 instead of leaving the extras' amount as income. */
function billAfterExtras(ev, list) {
  const before = billParts(ev), after = billParts({ ...ev, extras: list });
  const accepted = (ev.quotes || []).some(qt => qt.status === 'accepted'), billP = toPaise(ev.billing || 0);
  const from = BILL_FROM.includes(ev.billFrom) ? ev.billFrom : '';
  const ours = !accepted && !ev.recon && (!billSet(ev) || from === 'calc');
  const ask = !accepted && !ev.recon && billSet(ev) && !from && billP === before.totalP && after.totalP !== billP;
  return { follow: ours && after.totalP !== billP && (after.totalP > 0 || billP > 0), ask, after, billP, why: accepted ? 'accepted' : ev.recon ? 'reconciled' : !ours ? 'typed' : '' };
}
async function saveExtra() {
  const ev = D.events.find(e => e.id === curRef); if (!ev || !xtState) return;
  const x = xtRead(), err = checkExtra(x);
  if (err) {
    const field = /Quantity/.test(err) ? 'xt-qty' : /Rate/.test(err) ? 'xt-rate' : /Amount/.test(err) ? 'xt-amt' : /Time/.test(err) ? 'xt-time' : 'xt-name';
    showFieldErrors({ [field]: err + ' – तपासा' }); return;
  }
  if (x.charge === 'piece') { x.qty = Math.round(x.qty * 100) / 100; x.rate = toPaise(x.rate) / 100; }
  if (x.charge === 'fixed') x.amt = toPaise(x.amt) / 100;
  const rec = { id: xtState.id || uid('XT'), ...x };
  const list = xtState.id ? (ev.extras || []).map(e => e.id === xtState.id ? rec : e) : [...(ev.extras || []), rec];
  await commitExtras(ev, list, xtState.id ? 'changed' : 'added', rec.name);
}
async function deleteExtra() {
  const ev = D.events.find(e => e.id === curRef); if (!ev || !xtState?.id) return;
  const x = (ev.extras || []).find(e => e.id === xtState.id); if (!x) return;
  const ok = await askSheet({ title: `Remove ${x.name}? – काढायचे?`, message: 'It is taken off the client extras and the function sheet. Expenses you recorded for it stay.', actions: [{ label: 'Remove – काढा', value: true, style: 'btn-danger' }] });
  if (!ok) return;
  await commitExtras(ev, (ev.extras || []).filter(e => e.id !== x.id), 'removed', x.name);
}
async function commitExtras(ev, list, what, name) {
  const b = billAfterExtras(ev, list), now = new Date().toISOString(), to = b.after.totalP / 100;
  let from = '';
  if (b.ask) {
    const how = await askSheet({ title: `Bill ${fmtCurrency(ev.billing)}: worked out or agreed? – बिल`,
      message: `It equals the meals + extras. Is it the app's calculation (it then becomes ${fmtCurrency(to)} with this change), or the amount agreed with the client (it stays ${fmtCurrency(ev.billing)})? Asked once for this event.`,
      actions: [{ label: `Calculated – make it ${fmtCurrency(to)}`, value: 'calc', style: 'btn-primary' }, { label: `Agreed – keep ${fmtCurrency(ev.billing)}`, value: 'agreed', style: 'btn-secondary' }] });
    if (!how) return;   // closed: nothing saved
    from = how; b.follow = how === 'calc'; b.why = how === 'calc' ? '' : 'typed';
  }
  const patch = { extras: list, ...(from ? { billFrom: from } : {}),
    ...(b.follow ? { billing: to, billChanges: [...(ev.billChanges || []), { at: now, from: Number(ev.billing) || 0, to, reason: 'Client extras changed' }], ...gstForBill(ev, to), ...(to === 0 ? { billClearedAt: now } : { billFrom: 'calc' }) } : {}) };
  const btn = q('btn-save-extra'); btn.disabled = true;
  try { await patchEvent(ev.id, list.length ? patch : { ...patch, extras: [] }, b.follow && to === 0 ? ['billFrom'] : []); }
  catch (e) { btn.disabled = false; showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  btn.disabled = false; closeModals(); xtState = null;
  const off = !b.follow && b.after.totalP !== b.billP;
  showToast(`${name} ${what}${b.follow ? ` · bill now ${fmtCurrency(to)} (meals + extras)` : off ? ` · bill unchanged at ${fmtCurrency(b.billP / 100)}${b.why === 'accepted' ? ' (from the accepted quote: make a new version to change it)' : b.why === 'reconciled' ? ' (event reconciled)' : ''}; meals + extras come to ${fmtCurrency(to)}` : ''} – जतन`, off ? 'error' : 'success');
  refreshCurrent();
}

/* ── FUNCTION SHEET (spec §9.3; 6.2.0 views) ──
   One light internal summary for the team; no money on it. 6.2.0 (owner, 29 Nov 2026): it is chosen for who reads it
   (Everything, Kitchen, Vendors) and for all meals or one, then copied, sent on WhatsApp or sent as pictures.
   - Kitchen: each meal's dishes by course, what is cooked at the venue, cooks and their dishes, client extras the team
     handles (quantity, time, details; never a rate), staff, setup and timings. No vendor phone numbers.
   - Vendors: each counter with its vendor, plates and where the order stands (not sent / WhatsApp opened / sent /
     confirmed / delivered), bought items with quantities, other items, and each phone number once under Contacts.
   - Everything: both, plus guests, counting, client phone and notes.
   One model feeds the text and the picture, so both say the same. */
const FS_WHO = [['all', 'Everything', 'सर्व'], ['kitchen', 'Kitchen', 'किचन'], ['vendors', 'Vendors', 'विक्रेते']];
const fsStatus = o => o ? (ORDER_STATUS[o.status]?.en || o.status) : '';
function fsModel(ev, extra = ev.functionSheet || {}, { who = 'all', meal = '' } = {}) {
  const K = who !== 'vendors', V = who !== 'kitchen', A = who === 'all';
  const contacts = new Map(), addContact = v => { if (v?.name) contacts.set(v.name, v.phone || ''); };
  // The Vendors copy may be passed to suppliers: like vendor orders (5.6.2) it names the venue and date, never the client
  const head = { title: V && !K ? [[ev.venue, ev.locality].filter(Boolean).join(', ') || 'Event', fmtDate(ev.date)].join(' · ') : ev.name, date: fmtDate(ev.date), type: ev.typeOther || short(ev.type),
    venue: [ev.venue, ev.locality].filter(Boolean).join(', ') + (ev.venueType ? ` (${venueTypeLabel(ev).split(' – ')[0]})` : ''),
    phone: A ? ev.mobile || '' : '', timings: extra.timings || '' };
  const plan = ev.mealPlan || {}, countMeals = countKeys(ev).filter(k => k !== 'all');
  const guests = A ? (countMeals.length ? countMeals.map(m => `${MEALS[m]} ${plan[m]?.guests || ev.guests || '—'}`) : [`${ev.guests || '—'}`]) : [];
  const cp = ev.countPolicy || {}, method = COUNT_METHODS.find(m => m.id === cp.method);
  const counting = A ? [`Method: ${method ? method.en : 'not set'}${countPolicyAgreed(cp) ? ' (agreed with client)' : ' – NOT AGREED WITH CLIENT YET'}`,
    ...(cp.counter ? [`Who counts: ${cp.counter}`] : []), ...(cp.rep ? [`Client representative: ${cp.rep}${cp.repPhone ? ', ' + cp.repPhone : ''}`] : []), ...(cp.rules ? [`Rules: ${cp.rules}`] : [])] : [];
  const crows = counterRows(ev), live = [...(ev.orders || [])].reverse().filter(x => x.status !== 'cancelled'), bought = buyRows(ev);
  const cooks = (ev.labour?.rows || []).map(labRow).filter(isJob);
  const xs = Array.isArray(ev.extras) ? ev.extras : [];
  const extraItem = x => ({ t: 'extra', name: x.name, detail: [x.charge === 'piece' ? `${x.qty}${x.unit ? ' ' + x.unit : ''}` : '', x.work, x.time ? fmtTime(x.time) : '', x.note, x.charge === 'included' ? 'included' : ''].filter(Boolean).join(' · ') });
  const counterItem = (r, title) => { const own = live.find(x => rowOf(ev, x, crows)?.key === r.key), o = own || live.find(x => !x.svc && x.head === r.head), ven = D.vendors.find(v => v.id === o?.venId);
    addContact(ven); return { t: 'counter', name: title, dishes: r.names, ven: ven?.name || '', plates: o?.plates || 0, status: fsStatus(o), older: !!(o && !own) }; };
  const buyItem = r => { const pu = buyOf(ev, r.key), sv = pu && D.vendors.find(v => v.id === pu.venId); addContact(sv);
    return { t: 'buy', kind: SRC_NAME[r.src], name: r.name, ven: pu ? sv?.name || 'Supplier' : '', qty: pu ? qtyText(pu) : '', status: fsStatus(pu) }; };
  const cookItem = r => (addContact(D.vendors.find(v => v.id === r.venId)), { t: 'cook', name: `${short(r.role)}${r.venId ? ` (${venName(r.venId)})` : ''}`, detail: [jobWork(r) || (r.role === MAIN_COOK ? 'whole menu' : 'work not set'), heads(r) ? `${heads(r)} ${heads(r) === 1 ? 'person' : 'people'}` : '', r.time ? fmtTime(r.time) : '', JOB_STAGES[jobStage(r)][0]].filter(Boolean).join(' · ') });
  const sections = [];
  const groups = dishGroups(ev), menu = menuById(ev.menu);
  if (ev.outsourced && groups.size) { if (V) sections.push({ title: 'WHOLE EVENT', items: crows.map(r => counterItem(r, 'Whole event')) }); }
  else if (groups.size || bought.length || xs.length) {
    const all = eventServices(ev).services, multi = all.length > 1;
    for (const sv of all) {
      if (meal && sv.meal !== meal) continue;
      const own = sv.dishes.filter(d => !d.preview && !(d.shared && multi));
      const ours = d => (!d.head || d.part) && d.src !== 'buy';   // a part-bought dish is also partly ours
      const kit = own.filter(d => ours(d) && d.src !== 'finish' && d.at !== 'venue'), atVenue = own.filter(d => ours(d) && !d.src && d.at === 'venue').map(d => d.name);
      const cr = crows.filter(r => (r.svc?.id || '') === sv.id), br = bought.filter(r => r.svc === sv.id || (!r.svc && !multi));
      const ck = sv.meal ? cooks.filter(r => r.meal === sv.meal && (r.svc ? r.svc === sv.id : sv.main)) : [];
      const ex = xs.filter(x => sv.meal && x.meal === sv.meal && sv.main);
      const items = [];
      if (K) {
        if (kit.length) {
          const per = new Map(); for (const d of kit) { const k = d.cat || ''; if (!per.has(k)) per.set(k, []); per.get(k).push(d.name + (d.part ? ' (part)' : '')); }
          const order = [...DISH_CATS.map(([k]) => k).filter(k => per.has(k)), ...[...per.keys()].filter(k => k && !CAT_NAME[k]), ...(per.has('') ? [''] : [])];
          items.push({ t: 'kitchen', count: kit.length, courses: order.map(k => [k ? CAT_NAME[k] || k : '', per.get(k)]) });
        }
        if (atVenue.length) items.push({ t: 'venue', dishes: atVenue });
        if (!V) for (const r of cr.filter(r => r.head === OUT_HEAD)) items.push({ ...counterItem(r, 'Outside caterer'), ven: '', plates: 0, status: '' });
        for (const r of ck) items.push(cookItem(r));
        for (const x of ex) items.push(extraItem(x));
      }
      if (V) { for (const r of br) items.push(buyItem(r)); for (const r of cr) items.push(counterItem(r, headName(r.head))); }
      if (!items.length) continue;
      sections.push({ title: sv.meal ? [svcLabel(ev, sv, all).toUpperCase(), sv.time ? fmtTime(sv.time) : '', `${sv.guests || ev.guests || '—'} guests`].filter(Boolean).join(' · ') : 'MENU', items });
    }
    // Dishes served at every meal, cooks for the whole event, extras for the whole event, other items bought
    const shared = multi ? (all[0]?.dishes || []).filter(d => d.shared && !d.preview) : [];
    const sk = shared.filter(d => !d.head && !d.src).map(d => d.name), sb = multi ? bought.filter(r => !r.svc) : [];
    const every = [...(K && sk.length ? [{ t: 'venue', label: 'Our kitchen', dishes: sk }] : []), ...(V ? sb.map(buyItem) : [])];
    if (every.length) sections.push({ title: 'EVERY MEAL', items: every });
    const wk = cooks.filter(r => !r.meal || !all.some(x => x.meal === r.meal));
    if (K && wk.length && !meal) sections.push({ title: 'COOKS FOR THE WHOLE EVENT', items: wk.map(cookItem) });
    const wx = xs.filter(x => !x.meal || !all.some(s => s.meal === x.meal));
    if (K && wx.length && !meal) sections.push({ title: 'EXTRAS FOR THE WHOLE EVENT', items: wx.map(extraItem) });
    const others = (ev.purchases || []).filter(x => x.extra && x.status !== 'cancelled');
    if (V && others.length && !meal) sections.push({ title: 'OTHER ITEMS', items: others.map(x => { const sv = D.vendors.find(v => v.id === x.venId); addContact(sv);
      return { t: 'buy', kind: '', name: x.item, ven: sv?.name || 'Supplier', qty: qtyText(x), status: fsStatus(x) }; }) });
  } else if (menu && K) sections.push({ title: 'MENU', items: [{ t: 'venue', label: menu.name, dishes: menu.items }] });
  const staff = K ? (ev.labour?.rows || []).map(labRow).filter(r => !isExtra(r) && heads(r)).map(r => `${short(r.role)} ${heads(r)}`)
    .concat(slOf(ev).flatMap(b => slRoles(b).map(r => { const ls = b.lines.filter(l => l.role === r); return `${short(r)}: ${slDays(ls).map(x => `${fmtDayDate(x, 'en')} ${slDayText(ls, x, 'en').join(', ')}`).join('; ')}`; }))) : [];
  const logi = ev.logistics || {}, setup = K ? [...LOGISTICS.filter(x => logi[x.id] && logi[x.id] !== 'unknown').map(x => `${x.en}: ${(x.opts.find(o => o[0] === logi[x.id]) || [, logi[x.id]])[1]}`), ...(extra.setup ? [extra.setup] : [])] : [];
  return { who, meal, head, guests, counting, sections, empty: !sections.length && !(groups.size || bought.length), staff, setup, notes: A ? ev.notes || '' : '', contacts: V ? [...contacts] : [] };
}
// The model as WhatsApp text: *bold* headings, one line per counter or item, each phone once at the end
function fsText(m) {
  const L = [`*FUNCTION SHEET · ${m.head.title}*`, [m.head.date, m.head.venue].filter(Boolean).join(' · ')];
  if (m.head.type) L.push(`Event: ${m.head.type}`);
  if (m.head.phone) L.push(`Client phone: ${m.head.phone}`);
  L.push(`⏰ Timings: ${m.head.timings || 'not set'}`);
  if (m.who !== 'all') L.push(`(${m.who === 'kitchen' ? 'Kitchen' : 'Vendors'} copy${m.meal ? ` · ${MEALS[m.meal]} only` : ''})`);
  else if (m.meal) L.push(`(${MEALS[m.meal]} only)`);
  if (m.guests.length) L.push('', `*GUESTS* ${m.guests.join(' · ')}`);
  if (m.counting.length) L.push('', '*COUNTING*', ...m.counting.map(c => `- ${c}`));
  for (const s of m.sections) {
    L.push('', `*${s.title}*`);
    for (const it of s.items) {
      if (it.t === 'kitchen') {
        if (it.count <= 8 || it.courses.length === 1) L.push(`🍳 Our kitchen: ${it.courses.flatMap(c => c[1]).join(', ')}`);
        else { L.push(`🍳 Our kitchen (${it.count})`); for (const [c, ds] of it.courses) L.push(`   ${c || 'Other'}: ${ds.join(', ')}`); }
      } else if (it.t === 'venue') L.push(`${it.label ? `🍳 ${it.label}` : '🔥 Cooked at the venue'}: ${it.dishes.join(', ')}`);
      else if (it.t === 'cook') L.push(`👨‍🍳 ${it.name}: ${it.detail}`);
      else if (it.t === 'extra') L.push(`🎁 ${it.name}${it.detail ? ` · ${it.detail}` : ''}`);
      else if (it.t === 'counter') L.push(`🧑‍🍳 ${it.name}: ${it.dishes.join(', ')} — ${it.ven ? `${it.ven}${it.plates ? ` · ${it.plates} plates` : ''} · ${it.status}${it.older ? ' (older order, all meals)' : ''}` : '⚠ not ordered'}`);
      else if (it.t === 'buy') L.push(`🛒 ${it.kind ? `${it.kind}: ` : ''}${it.name} — ${it.ven ? `${it.ven} · ${it.qty} · ${it.status}` : '⚠ not ordered'}`);
    }
  }
  if (m.empty) L.push('', '*MENU*', '- Not entered');
  if (m.staff.length) L.push('', `*STAFF* ${m.staff.join(' · ')}`);
  if (m.setup.length) L.push('', '*SETUP*', ...m.setup.map(x => `- ${x}`));
  if (m.notes) L.push('', '*NOTES*', m.notes);
  if (m.contacts.length) L.push('', '*CONTACTS*', ...m.contacts.map(([n, p]) => `${n}${p ? ' ' + p : ''}`));
  return L.join('\n');
}
/* The model as pictures (made on the phone, no internet): a table per meal, Dish | Who · quantity, like the owner's
   paper sheet. A long sheet is split into numbered pictures (1 of 3…) so nothing is shrunk too small to read. */
async function fsPictures(m) {
  const W = 1080, PAD = 40, MAXH = 1900, F = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const wrap = (text, font, width) => { x.font = font; const out = []; for (const para of String(text).split('\n')) { let line = '';
    for (const w of para.split(' ')) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > width && line) { out.push(line); line = w; } else line = t; } out.push(line); } return out; };
  // Rows: [kind, left, right]; kinds set the look (band = meal heading)
  const rows = [];
  for (const s of m.sections) {
    rows.push(['band', s.title, '']);
    for (const it of s.items) {
      if (it.t === 'kitchen') for (const [cname, ds] of it.courses) rows.push(['row', `${cname ? cname + ': ' : ''}${ds.join(', ')}`, 'Kitchen']);
      else if (it.t === 'venue') rows.push(['row', `${it.label || 'Cooked at the venue'}: ${it.dishes.join(', ')}`, it.label ? 'Kitchen' : 'At the venue']);
      else if (it.t === 'cook') rows.push(['row', it.name, it.detail]);
      else if (it.t === 'extra') rows.push(['extra', `Extra: ${it.name}`, it.detail]);
      else if (it.t === 'counter') rows.push([it.ven ? 'row' : 'warn', `${it.name}: ${it.dishes.join(', ')}`, it.ven ? `${it.ven}${it.plates ? `\n${it.plates} plates` : ''}\n${it.status}` : '⚠ not ordered']);
      else if (it.t === 'buy') rows.push([it.ven ? 'row' : 'warn', `${it.kind ? it.kind + ': ' : ''}${it.name}`, it.ven ? `${it.ven}\n${it.qty} · ${it.status}` : '⚠ not ordered']);
    }
  }
  const foot = [...(m.staff.length ? [`Staff: ${m.staff.join(' · ')}`] : []), ...(m.setup.length ? [`Setup: ${m.setup.join(' · ')}`] : []), ...(m.contacts.length ? [`Contacts: ${m.contacts.map(([n, p]) => `${n}${p ? ' ' + p : ''}`).join(' · ')}`] : [])];
  const LW = 640, RW = W - PAD * 2 - LW - 24, BODY = `30px ${F}`, BOLD = `600 30px ${F}`, SMALL = `26px ${F}`;
  const measured = rows.map(([k, l, r]) => { const ll = wrap(l, k === 'band' ? BOLD : BODY, k === 'band' ? W - PAD * 2 : LW), rl = k === 'band' ? [] : wrap(r, SMALL, RW);
    return { k, ll, rl, h: Math.max(ll.length * 40, rl.length * 36) + 24 }; });
  const footLines = foot.flatMap(f => wrap(f, SMALL, W - PAD * 2));
  const headH = 210, footH = footLines.length ? footLines.length * 36 + 40 : 0;
  // Pages: rows until the page is full; the heading repeats on each page with "page n of N"
  // A meal carried onto the next picture repeats its heading there ("… continued")
  const pages = []; let cur = [], h = headH, band = null;
  for (const r of measured) {
    if (cur.length && h + r.h > MAXH - 60) { pages.push(cur); cur = []; h = headH;
      if (band && r.k !== 'band') { const cont = { k: 'band', ll: [`${band.ll[0]} (continued)`], rl: [], h: 64 }; cur.push(cont); h += cont.h; } }
    if (r.k === 'band') band = r;
    cur.push(r); h += r.h;
  }
  if (cur.length || !pages.length) pages.push(cur);
  const blobs = [];
  for (let i = 0; i < pages.length; i++) {
    const last = i === pages.length - 1, H = headH + pages[i].reduce((s, r) => s + r.h, 0) + (last ? footH : 0) + 30;
    c.width = W; c.height = H; x.textBaseline = 'top';
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#123d3a'; x.fillRect(0, 0, W, 130);
    x.fillStyle = '#ffffff'; x.font = `700 36px ${F}`; x.fillText(`FUNCTION SHEET${pages.length > 1 ? `  ·  ${i + 1} of ${pages.length}` : ''}`, PAD, 22);
    x.font = `30px ${F}`; x.fillText(wrap(m.head.title, `30px ${F}`, W - PAD * 2)[0], PAD, 74);
    x.fillStyle = '#13302d'; x.font = `26px ${F}`;
    x.fillText(wrap([m.head.date, m.head.venue].filter(Boolean).join(' · '), `26px ${F}`, W - PAD * 2)[0], PAD, 142);
    x.fillText(wrap(`Timings: ${m.head.timings || 'not set'}${m.who !== 'all' ? ` · ${m.who === 'kitchen' ? 'Kitchen' : 'Vendors'} copy` : ''}`, `26px ${F}`, W - PAD * 2)[0], PAD, 176);
    let y = headH;
    for (const r of pages[i]) {
      if (r.k === 'band') { x.fillStyle = '#f2efe8'; x.fillRect(0, y, W, r.h); x.fillStyle = '#13302d'; x.font = BOLD; r.ll.forEach((t, j) => x.fillText(t, PAD, y + 12 + j * 40)); }
      else {
        if (r.k === 'extra') { x.fillStyle = '#fbf6ea'; x.fillRect(0, y, W, r.h); }
        x.fillStyle = '#13302d'; x.font = BODY; r.ll.forEach((t, j) => x.fillText(t, PAD, y + 12 + j * 40));
        x.fillStyle = r.k === 'warn' ? '#b45309' : '#3f4f4c'; x.font = r.k === 'warn' ? `600 26px ${F}` : SMALL; r.rl.forEach((t, j) => x.fillText(t, PAD + LW + 24, y + 14 + j * 36));
        x.fillStyle = '#e5e0d6'; x.fillRect(PAD + LW + 10, y + 8, 2, r.h - 16);
      }
      x.fillStyle = '#e5e0d6'; x.fillRect(0, y + r.h - 2, W, 2); y += r.h;
    }
    if (last && footLines.length) { x.fillStyle = '#13302d'; x.font = SMALL; footLines.forEach((t, j) => x.fillText(t, PAD, y + 20 + j * 36)); }
    blobs.push(await new Promise(res => c.toBlob(res, 'image/png')));
  }
  return blobs;
}
let fsView = { who: 'all', meal: '' };
function openFunctionSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  q('fs-timings').value = ev.functionSheet?.timings || ''; q('fs-setup').value = ev.functionSheet?.setup || '';
  const meals = eventServices(ev).services.map(s => s.meal).filter((m, i, a) => m && a.indexOf(m) === i);
  if (fsView.meal && !meals.includes(fsView.meal)) fsView.meal = '';
  q('fs-who').innerHTML = FS_WHO.map(([k, en, mr]) => `<button type="button" data-fs-who="${k}" aria-pressed="${fsView.who === k}">${tr(en, mr)}</button>`).join('');
  q('fs-meals').innerHTML = meals.length > 1 ? `<button type="button" class="f-chip" data-fs-meal="" aria-pressed="${!fsView.meal}">${tr('All meals', 'सर्व')}</button>`
    + meals.map(m => `<button type="button" class="f-chip" data-fs-meal="${m}" aria-pressed="${fsView.meal === m}">${MEALS[m]}</button>`).join('') : '';
  q('fs-meals-f').hidden = meals.length < 2;
  renderFunctionSheet(); openSheet('fs-modal');
}
const fsDraft = () => { const t = qv('fs-timings'), s = qv('fs-setup'); return { ...(t ? { timings: t } : {}), ...(s ? { setup: s } : {}) }; };
const functionSheetText = (ev, extra = ev.functionSheet || {}, view = { who: 'all', meal: '' }) => fsText(fsModel(ev, extra, view));
function renderFunctionSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  q('fs-who').querySelectorAll('[data-fs-who]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.fsWho === fsView.who)));
  q('fs-meals').querySelectorAll('[data-fs-meal]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.fsMeal === fsView.meal)));
  q('fs-text').textContent = functionSheetText(ev, fsDraft(), fsView);
}
async function saveFunctionSheet(quiet) {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const d = fsDraft(), old = ev.functionSheet || {};
  if ((old.timings || '') === (d.timings || '') && (old.setup || '') === (d.setup || '')) { if (!quiet) showToast('Function sheet saved – जतन'); return; }
  try { await patchEvent(ev.id, Object.keys(d).length ? { functionSheet: d } : {}, Object.keys(d).length ? [] : ['functionSheet']); }
  catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  if (!quiet) showToast('Function sheet saved – जतन');
}
function shareFunctionSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const text = functionSheetText(ev, fsDraft(), fsView);
  composeWa({ title: 'Share the function sheet – पाठवा', text, share: `Function sheet – ${ev.name}`, label: 'Share – पाठवा', note: 'Changing the words here does not change the saved sheet.' });
  saveFunctionSheet(true);
}
// Pictures: shared as image files where the phone allows it, else saved one by one; made offline on the phone
async function pictureFunctionSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  // A few seconds on a phone for a long sheet: the button says it is working (6.2.0 phone test: about 7 s for 3 pictures)
  const btn = q('fs-modal').querySelector('[data-action="fs-picture"]'), label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'Making pictures… – तयार होत आहे'; btn.setAttribute('aria-busy', 'true'); }
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));   // let the label show before drawing
  try {
    const blobs = await fsPictures(fsModel(ev, fsDraft(), fsView));
    const base = `function-sheet-${String(fsView.who === 'vendors' ? `${ev.venue || 'event'} ${ev.date || ''}` : ev.name).replace(/[^\w]+/g, '-').slice(0, 40)}${fsView.meal ? '-' + fsView.meal : ''}`;
    const files = blobs.map((b, i) => new File([b], `${base}${blobs.length > 1 ? `-${i + 1}-of-${blobs.length}` : ''}.png`, { type: 'image/png' }));
    window.__fsPictures = files.map(f => ({ name: f.name, size: f.size }));   // what was made (tests)
    if (navigator.canShare?.({ files })) await navigator.share({ files, title: `Function sheet – ${ev.name}` }).catch(() => {});
    else for (const f of files) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    showToast(files.length > 1 ? `${files.length} pictures made (numbered) – चित्रे तयार` : 'Picture made – चित्र तयार');
    saveFunctionSheet(true);
  } catch (e) { showToast('Could not make the picture. Use Copy or WhatsApp instead. – चित्र झाले नाही', 'error'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = label; btn.removeAttribute('aria-busy'); } }
}
async function copyFunctionSheet() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  try { await navigator.clipboard.writeText(functionSheetText(ev, fsDraft(), fsView)); showToast('Copied – कॉपी केले'); }
  catch { showToast('Could not copy. Use Share instead. – कॉपी झाले नाही', 'error'); }
  saveFunctionSheet(true);
}

/* ── SHARED BILL EDITOR (G-13) ── */
let splitDraft = null;   // { anchor: the expense that holds the bill photo, total, rows: [{ id?, evId, amt }] }
function openSplitModal(id = qv('exp-id')) {
  const ex = D.expenses.find(x => x.id === id); if (!ex) return;
  const parts = ex.split ? splitParts(D.expenses, ex.split.id) : [ex];
  const anchor = parts.find(x => (x.billIds || []).length) || parts[0];
  splitDraft = { anchorId: anchor.id, total: ex.split ? ex.split.total : ex.amt,
    rows: [anchor, ...parts.filter(x => x.id !== anchor.id)].map(x => ({ id: x.id, evId: x.stock ? STOCK : x.evId, amt: x.amt })) };
  if (splitDraft.rows.length === 1) splitDraft.rows.push({ evId: '', amt: '' });
  closeOverlay().then(() => { renderSplitRows(); openSheet('split-modal'); });
}
function renderSplitRows() {
  const opts = [...eventOptions(), { v: STOCK, l: 'Common stock (no event yet) – साठा' }];
  q('split-rows').innerHTML = splitDraft.rows.map((r, i) => `<div class="f2" data-sp="${i}" style="align-items:end;margin-bottom:var(--s2)">
    <div class="field" style="margin:0"><select data-k="evId" aria-label="Event">${[{ v: '', l: 'Choose event – कार्यक्रम' }, ...opts].map(o => `<option value="${esc(o.v)}"${o.v === r.evId ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select></div>
    <div style="display:flex;gap:var(--s2);align-items:center"><div class="field" style="margin:0;flex:1;min-width:0"><input type="number" data-k="amt" aria-label="Amount for this event" min="0" inputmode="decimal" value="${r.amt === '' ? '' : r.amt}" placeholder="₹"></div>
      ${i ? `<button type="button" class="icon-btn" data-sp-del="${i}" aria-label="Remove event">${icon('x', 16)}</button>` : '<span style="width:var(--tap)"></span>'}</div></div>`).join('');
  updateSplitSum();
}
function updateSplitSum() {
  const sumP = splitDraft.rows.reduce((s, r) => s + toPaise(r.amt || 0), 0), totalP = toPaise(splitDraft.total);
  const left = (totalP - sumP) / 100;
  q('split-sum').textContent = `Bill ${fmtCurrency(splitDraft.total)} · split ${fmtCurrency(sumP / 100)}` + (left > 0 ? ` · ${fmtCurrency(left)} still to assign` : left < 0 ? ` · ${fmtCurrency(-left)} too much` : ' · all assigned');
}
async function saveSplit() {
  const rows = splitDraft.rows.filter(r => r.evId || r.amt !== '');
  // A labour-sheet entry stays on the event whose sheet made it (re-saving the sheet updates that entry)
  const sheetOwner = id => D.events.find(e => Object.values(e.labour?.expIds || {}).includes(id));
  for (const r of splitDraft.rows) {
    const owner = r.id && sheetOwner(r.id);
    if (owner && !rows.some(x => x.id === r.id && x.evId === owner.id)) {
      showToast(`This entry comes from ${owner.name}'s labour sheet, so its part stays on that event – मजूर यादीचा भाग त्याच कार्यक्रमावर`, 'error'); return;
    }
  }
  const err = checkSplit(rows, splitDraft.total);
  if (err) { showToast(err + ' – रक्कम तपासा', 'error'); return; }
  const anchor = D.expenses.find(x => x.id === splitDraft.anchorId); if (!anchor) return;
  const before = anchor.split ? splitParts(D.expenses, anchor.split.id) : [anchor];
  const groupId = anchor.split?.id || uid('SP');
  const shared = rows.length > 1;
  const strip = ({ _rev, ...r }) => r;
  const common = strip(anchor);
  // Who got what, each time the bill is (re)divided: moving value out of common stock leaves a trail (spec I-01)
  const dest = r => ({ evId: r.evId === STOCK ? '' : r.evId, amt: Number(r.amt) });
  const prevLog = before.find(x => x.allocLog)?.allocLog || [];
  const allocLog = [...prevLog, { at: new Date().toISOString(), from: before.map(x => ({ evId: x.evId || '', amt: x.amt })), parts: rows.map(dest) }].slice(-50);
  let purchaseKept = false;   // a purchase's bill stays linked from one part only, on the purchase's own event
  const changes = rows.map((r, i) => {
    const old = r.id ? before.find(x => x.id === r.id) : null;
    const { evId, amt } = dest(r);
    const rec = old ? { ...strip(old), evId, amt } : { ...common, id: uid('EX'), evId, amt, billIds: [] };
    if (i !== 0) rec.billIds = old ? old.billIds || [] : [];   // the bill photo stays with the first part
    if (shared) rec.split = { id: groupId, total: Number(splitDraft.total) }; else delete rec.split;
    if (r.evId === STOCK) rec.stock = true; else delete rec.stock;
    if (i === 0 && (shared || prevLog.length || r.evId === STOCK)) rec.allocLog = allocLog; else delete rec.allocLog;
    delete rec.logi; delete rec.adj;
    if (rec.purchase) { if (!purchaseKept && (D.events.find(e => e.id === rec.evId)?.purchases || []).some(x => x.id === rec.purchase)) purchaseKept = true; else delete rec.purchase; }
    return { store: 'expenses', record: rec, expected: old || null };
  });
  const kept = new Set(changes.map(c => c.record.id));
  const drops = before.filter(x => !kept.has(x.id)).map(x => ({ store: 'expenses', id: x.id, expected: x }));
  try { await commitChanges([...changes, ...drops], { check: true, extraStores: ['events', 'vendors'] }); }
  catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  await loadAll(); changesChannel?.postMessage('changed');
  closeModals(); refreshCurrent();
  const stockP = rows.filter(r => r.evId === STOCK).reduce((t, r) => t + toPaise(r.amt), 0);
  showToast(stockP ? `${fmtCurrency(stockP / 100)} kept as common stock, on no event – साठ्यात ठेवले`
    : shared ? `Bill split across ${rows.length} events – बिल वाटले` : 'Bill is on one event again – एका कार्यक्रमावर');
}

/* ── RECONCILIATION (D-4) ── */
// Event contribution = bill − this event's recorded costs, before overheads. Provisional until reconciled.
// 6.3.2: billed events of one's own with no cost recorded yet (drafts do not count), at any date
const costlessIds = (events, expenses) => { const has = new Set(expenses.filter(x => !x.draft && x.evId).map(x => x.evId));
  return new Set(events.filter(e => billSet(e) && !e.outsourced && !has.has(e.id)).map(e => e.id)); };
function contributionLabel(ev, recon) {
  const base = ev.outsourced ? ['Commission', 'कमिशन'] : ['Contribution', 'योगदान'];
  return recon.state === 'reconciled' ? `${base[0]} – ${base[1]}` : `${base[0]} · provisional – ${base[1]} · अंदाजे`;
}

const RECON_WHAT = { costs: ['Costs', 'खर्च'], bill: ['Bill', 'बिल'], guests: ['Guests', 'पाहुणे'] };
function changeText(c) {
  if (c.what === 'details') return tr('A cost’s vendor, category or item changed', 'खर्चाचा विक्रेता/प्रकार/वस्तू बदलली');
  if (c.what === 'labour') return tr('Labour costs to check again', 'मजुरी खर्च पुन्हा तपासा');
  const v = n => c.what === 'guests' ? String(n) : fmtCurrency(n);
  return tr(`${RECON_WHAT[c.what][0]} ${v(c.from)} → ${v(c.to)}`, `${RECON_WHAT[c.what][1]} ${v(c.from)} → ${v(c.to)}`);
}

function reconHistoryList(ev) {
  const h = Array.isArray(ev.reconHistory) ? ev.reconHistory : [];
  if (!h.length) return '';
  const line = e => e.action === 'reconciled'
    ? tr(`Reconciled · costs ${fmtCurrency((e.costPaise || 0) / 100)} · bill ${fmtCurrency((e.billPaise || 0) / 100)}`, `जुळवले · खर्च ${fmtCurrency((e.costPaise || 0) / 100)}`)
    : (e.changes?.length ? tr('Reopened: ', 'पुन्हा उघडले: ') + e.changes.map(changeText).join(', ') : tr('Reopened by you', 'तुम्ही पुन्हा उघडले'));
  return `<details style="margin-top:var(--s3)"><summary class="meta" style="cursor:pointer">${tr(`History (${h.length})`, `इतिहास (${h.length})`)}</summary>
    ${[...h].reverse().map(e => `<div class="meta" style="margin-top:4px">${fmtDate(e.at ? localDay(e.at) : '')} · ${line(e)}</div>`).join('')}</details>`;
}

function reconCard(ev, recon) {
  if (eventStage(ev) === 'upcoming') return '';
  const head = (chip, text) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:var(--s2)">${chip}${text}</div>`;
  if (recon.state === 'reconciled') return `<div class="card pad" id="recon-card">
    ${head(`<span class="chip pos">${tr('Reconciled', 'जुळवले')}</span>`, `<button type="button" class="btn-sm" data-action="recon-reopen">${tr('Reopen', 'पुन्हा उघडा')}</button>`)}
    <div class="meta" style="margin-top:var(--s2)">${tr(`All costs confirmed on ${fmtDate(localDay(recon.at))}. This contribution is final for the event (before overheads).`, `${fmtDate(localDay(recon.at))} रोजी सर्व खर्च निश्चित. हे योगदान अंतिम आहे.`)}</div>
    ${reconHistoryList(ev)}</div>`;
  const reopened = recon.state === 'reopened', gaps = costGaps(ev, D.events, D.expenses);
  return `<div class="card pad" id="recon-card">
    ${head(`<span class="chip ${reopened || gaps.length ? 'neg' : 'due'}">${reopened ? tr('Changed after reconciling', 'जुळवल्यानंतर बदल') : gaps.length ? tr('Costs incomplete', 'खर्च अपूर्ण') : tr('Costs pending', 'खर्च बाकी')}</span>`,
      `<button type="button" class="btn-sm" data-action="recon-open">${reopened ? tr('Review', 'तपासा') : tr('Reconcile', 'जुळवा')}</button>`)}
    <div class="meta" style="margin-top:var(--s2)">${reopened
      ? `${recon.changes.map(changeText).join(' · ')} · ${tr(`since you reconciled on ${fmtDate(localDay(recon.at))}. The contribution is provisional again until you review it.`, 'पुन्हा तपासेपर्यंत योगदान अंदाजे.')}`
      : tr('The contribution is provisional until you confirm every bill is in. Unpaid bills count as costs.', 'सर्व बिले आल्याचे निश्चित करेपर्यंत योगदान अंदाजे आहे. न भरलेली बिलेही खर्चच.')}</div>
    ${gaps.length ? `<div class="recon-gaps" id="recon-gaps">${gaps.map(g => `<div class="note warning" style="margin-top:var(--s2)"><span class="note-ic">${icon('warn', 16)}</span><div>${tr(esc(g.en), esc(g.mr))}</div></div>`).join('')}</div>` : ''}
    ${reconHistoryList(ev)}</div>`;
}

let reconBase = null;   // the event as it was when the checklist opened
function openReconModal() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  reconBase = structuredClone(ev);
  const pl = calcEventPL(ev, D.cPays, D.expenses);
  const exps = D.expenses.filter(x => x.evId === ev.id);
  // Still to pay to vendors on this event's bills, after what has been paid (not every bill entered on credit)
  const credit = (pendingCredit().filter(u => u.x.evId === ev.id).reduce((s, u) => s + toPaise(u.left), 0)) / 100;
  const blockers = reconBlockers(ev, D.expenses, D.drafts);
  q('recon-sum').innerHTML = `
    <div>${tr(`Costs recorded: <b>${fmtCurrency(pl.expTotal)}</b> in ${exps.length} entr${exps.length === 1 ? 'y' : 'ies'}`, `नोंदलेला खर्च: <b>${fmtCurrency(pl.expTotal)}</b> (${exps.length})`)}${credit ? tr(` · ${fmtCurrency(credit)} still to pay to vendors (counted)`, ` · ${fmtCurrency(credit)} देणे बाकी (मोजले)`) : ''}</div>
    <div>${tr(`Bill <b>${fmtCurrency(ev.billing)}</b>${eventGuests(ev) ? ` · ${eventGuests(ev)} guests` : ''} · contribution <b>${fmtCurrency(pl.profit)}</b>${ev.billing > 0 ? ` (${pl.margin}%)` : ''}`, `बिल <b>${fmtCurrency(ev.billing)}</b> · योगदान <b>${fmtCurrency(pl.profit)}</b>`)}</div>`;
  // 5.3.3: what looks missing is shown as a warning (not a block); saving then asks to confirm
  const gaps = blockers.length ? [] : costGaps(ev, D.events, D.expenses);
  q('recon-block').innerHTML = blockers.map(b => `<div class="note alert" style="margin-top:var(--s2)"><span class="note-ic">${icon('alert', 16)}</span><div>${tr(b.en, b.mr)}</div></div>`).join('')
    + (gaps.length ? `<div id="recon-gap-list">${gaps.map(g => `<div class="note warning" style="margin-top:var(--s2)"><span class="note-ic">${icon('warn', 16)}</span><div>${tr(esc(g.en), esc(g.mr))}</div></div>`).join('')}
      <div class="meta" style="margin-top:var(--s2)">${tr('Add them first, or reconcile anyway if they really were not spent.', 'आधी जोडा, किंवा खरोखर खर्च झाला नसेल तरच जुळवा.')}</div></div>` : '');
  q('recon-checks').innerHTML = RECON_CHECKS.map(c => `<label class="check-row"><input type="checkbox" data-check="${c.id}"${blockers.length ? ' disabled' : ''}><span>${tr(c.en, c.mr)}</span></label>`).join('');
  updateReconSave();
  openSheet('recon-modal');
}
function updateReconSave() {
  const boxes = [...document.querySelectorAll('#recon-checks input')];
  q('btn-save-recon').disabled = !boxes.length || boxes.some(b => !b.checked || b.disabled);
}
async function saveRecon() {
  const ev = D.events.find(e => e.id === curRef); if (!ev || !reconBase) return;
  const checks = [...document.querySelectorAll('#recon-checks input:checked')].map(b => b.dataset.check);
  if (checks.length !== RECON_CHECKS.length || reconBlockers(ev, D.expenses, D.drafts).length) return;
  // Costs, bill or guests changed while the checklist was open: show the new figures instead of confirming old ones
  const changed = JSON.stringify(reconStatus(reconBase, D.expenses)) !== JSON.stringify(reconStatus(ev, D.expenses))
    || ev.billing !== reconBase.billing || ev.guests !== reconBase.guests || ev._rev !== reconBase._rev;
  if (changed) { showToast('This event changed while the checklist was open. Check the figures again.', 'error'); openReconModal(); return; }
  const gaps = costGaps(ev, D.events, D.expenses);
  if (gaps.length) {
    const ok = await askSheet({ title: 'Costs look incomplete – खर्च अपूर्ण दिसतो',
      message: `${gaps.map(g => '• ' + g.en).join('\n')}\n\nReconcile only if these really were not spent. The contribution becomes final.`,
      actions: [{ label: 'Reconcile anyway – तरीही जुळवा', value: true, style: 'btn-danger' }], cancel: 'Go back – मागे' });
    if (!ok) return;
  }
  try {
    await patchEvent(ev.id, reconcileFields(ev, D.expenses, checks));
  } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  closeModals(); refreshCurrent();
  showToast('Reconciled: contribution is final – जुळवले: योगदान अंतिम');
}
async function reopenRecon() {
  const ev = D.events.find(e => e.id === curRef); if (!ev?.recon) return;
  const ok = await askSheet({ title: 'Reopen reconciliation? – पुन्हा उघडायचे?',
    message: 'The contribution becomes provisional until you reconcile again. The history is kept.',
    actions: [{ label: 'Reopen – पुन्हा उघडा', value: true, style: 'btn-primary' }] });
  if (!ok) return;
  try { await patchEvent(ev.id, reopenFields(ev)); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  refreshCurrent();
}

function costVsUsualCard(ev) {
  const cmp = costVsUsual(ev, D.events, costByCategory(D.events, D.expenses), reconciledIds(D.events, D.expenses));
  if (!cmp) return '';
  const basis = esc(cmp.basis === 'menu' ? (menuById(ev.menu)?.name || 'menu') : (ev.type || '').split(' – ')[0]);   // typed names are text, not markup
  return `
    <div class="sec"><span class="sec-title">Cost vs usual – नेहमीच्या तुलनेत</span><span class="meta">${tr(`per plate · ${basis}, ${cmp.n} event${cmp.n > 1 ? 's' : ''}`, `प्रति ताट · ${cmp.n} कार्यक्रम`)}</span></div>
    <div class="card list" id="cost-vs-usual">${cmp.rows.map(r => `
      <div class="row" style="min-height:48px">
        <div class="row-ic">${catIcon(r.cat)}</div>
        <div class="row-body"><div class="title-sm trunc">${esc(r.cat)}</div>
          <div class="meta">${tr(`${fmtCurrency(r.mine)} · usual ${fmtCurrency(r.usual)}`, `${fmtCurrency(r.mine)} · नेहमी ${fmtCurrency(r.usual)}`)}</div></div>
        <div class="meta" style="font-variant-numeric:tabular-nums">${r.pct === null ? tr('new', 'नवीन') : r.pct === 0 ? '±0%' : (r.pct > 0 ? '↑ +' : '↓ ') + r.pct + '%'}</div>
      </div>`).join('')}</div>`;
}

// Usual costs (from the last similar event) not yet recorded here, each one tap from the form
let CHECKLIST = [];
function checklistCard(ev) {
  const cl = costChecklist(ev, D.events, D.expenses);
  CHECKLIST = cl ? cl.list.filter(i => !i.done) : [];
  if (!cl || !cl.list.length) return '';
  const done = cl.list.length - cl.missing;
  return `
    <div class="sec"><span class="sec-title">Cost checklist – खर्च यादी</span>
      <span class="meta">${cl.missing ? tr(`${cl.missing} to check`, `${cl.missing} तपासा`) : tr('All recorded', 'सर्व नोंदवले')}</span></div>
    <div class="card list">
      <div class="meta" style="padding:var(--s3) var(--s4)${CHECKLIST.length ? ' 0' : ''}">${CHECKLIST.length ? '' : icon('check', 14) + ' '}${tr('Usual costs, from', 'नेहमीचे खर्च, यावरून:')} <span data-nl>${esc(cl.ref.name)}</span>${done ? tr(` · ${done} already recorded`, ` · ${done} नोंदवले`) : ''}</div>
      ${CHECKLIST.map((it, i) => {
        const ven = D.vendors.find(v => v.id === it.venId);
        return `<div class="row">
          <div class="row-ic">${catIcon(it.cat)}</div>
          <div class="row-body"><div class="title-sm trunc">${esc(it.head || it.cat)}</div>
            <div class="meta trunc">${tr(`Last time ${fmtCurrency(it.amt)}`, `मागील वेळी ${fmtCurrency(it.amt)}`)}${ven ? ` · <span data-nl>${esc(ven.name)}</span>` : ''}</div></div>
          <button type="button" class="btn-sm" data-action="check-add" data-id="${i}">${icon('plus', 16)}${tr('Add', 'जोडा')}</button>
        </div>`;
      }).join('')}
    </div>`;
}

/* Home: past events not yet reconciled that have some costs but look incomplete (5.3.3: every such event, not
   only the last two weeks; usual costs missing, no labour cost, labour lines without a rate). Most recent first. */
function checkCostsCard() {
  const done = reconciledIds(D.events, D.expenses);
  const all = D.events.filter(e => isOverdue(e) && !done.has(e.id) && D.expenses.some(x => x.evId === e.id))
    .map(e => ({ e, gaps: costGaps(e, D.events, D.expenses) })).filter(r => r.gaps.length)
    .sort((a, b) => b.e.date.localeCompare(a.e.date));
  if (!all.length) return '';
  const shown = all.slice(0, 5), more = all.length - shown.length;
  const line = g => g.kind === 'usual' ? tr(`${g.n} usual cost${g.n > 1 ? 's' : ''} not recorded`, `${g.n} नेहमीचे खर्च बाकी`) : tr(esc(g.en), esc(g.mr));
  return `
    <div class="sec"><span class="sec-title">Check costs – खर्च तपासा</span><span class="meta">${all.length}</span></div>
    <div class="card list" id="check-costs">${shown.map(({ e, gaps }) => `
      <div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(e.id)}">
        <div class="row-ic" style="background:var(--due-soft);color:var(--due)">${icon('receipt', 18)}</div>
        <div class="row-body"><div class="title-sm trunc" data-nl>${esc(e.name)}</div>
          <div class="meta">${esc(fmtDate(e.date))} · ${gaps.map(line).join(' · ')}</div></div>
        ${icon('chevron', 18)}
      </div>`).join('')}${more ? `<div class="row" role="button" tabindex="0" data-action="go" data-id="events" style="min-height:48px"><div class="row-body title-sm">${tr(`${more} more event${more > 1 ? 's' : ''} to check`, `आणखी ${more} कार्यक्रम`)}</div>${icon('chevron', 18)}</div>` : ''}</div>`;
}


/* ── EXPENSES ────────────────────────────────────── */
// One expense row; tap to edit, bin to delete (with Undo)
function expenseRow(x, { showEvent = true } = {}) {
  const ev  = D.events.find(e => e.id === x.evId);
  const ven = D.vendors.find(v => v.id === x.venId);
  const bits = [
    showEvent ? (x.stock ? tr('Common stock', 'साठा') : `<span data-nl>${esc(ev?.name || '—')}</span>`) : '',
    fmtDate(x.date),
    ven ? `<span data-nl>${esc(ven.name)}</span>` : '',
    x.split ? tr(`shared · ${fmtCurrency(x.split.total)} bill`, `वाटलेले · ${fmtCurrency(x.split.total)}`) : '',
    x.additional ? tr('extra to labour sheet', 'मजूर यादीशिवाय') : '',
    (x.billCovers || []).some(id => D.expenses.some(y => y.id === id)) ? tr(`bill photo covers ${1 + x.billCovers.filter(id => D.expenses.some(y => y.id === id)).length} entries`, 'एका बिलात अनेक नोंदी') : '',
    x.billOn && D.expenses.some(y => y.id === x.billOn) ? tr('bill photo on another entry', 'बिल फोटो दुसऱ्या नोंदीवर') : ''
  ].filter(Boolean).join(' · ');
  return `<div class="row" role="button" tabindex="0" data-action="edit-exp" data-id="${esc(x.id)}">
    <div class="row-ic">${catIcon(x.cat)}</div>
    <div class="row-body">
      <div class="title-sm trunc">${esc(x.head || x.cat)}${(x.billIds || []).length ? `<span class="clip" aria-label="Bill attached">${icon('paperclip', 14)}</span>` : ''}</div>
      <div class="meta trunc">${bits}</div>
    </div>
    <div class="row-end">
      <div class="amt-sm">${fmtCurrency(x.amt)}</div>
      ${creditChip(x)}
    </div>
    <button type="button" class="del-btn" data-action="delete" data-type="expenses" data-id="${esc(x.id)}" aria-label="Delete expense">${icon('trash', 16)}</button>
  </div>`;
}

// Credit status on an expense row: paid off, overdue, due on a date, or just "credit"
function creditChip(x) {
  if (!isOnCredit(x)) return '';
  const left = CREDIT_LEFT.get(x.id) || 0;
  if (left <= 0) return `<span class="chip pos">${tr('Credit paid', 'उधार फेडले')}</span>`;
  const part = left < Number(x.amt) ? `<span class="chip info" data-part>${tr(`${fmtCurrency(left)} left`, `${fmtCurrency(left)} बाकी`)}</span>` : '';   // 6.8.5
  if (x.dueDate) {
    const d = daysUntil(x.dueDate);
    if (d < 0)  return `<span class="chip neg">${tr(`Overdue ${-d}d`, `${-d} दिवस थकीत`)}</span>`;
    if (d === 0) return `<span class="chip neg">${tr('Due today', 'आज द्यायचे')}</span>`;
    return `<span class="chip due">${tr(`Due ${fmtDate(x.dueDate).slice(0, 6)}`, `${fmtDate(x.dueDate).slice(0, 6)} पर्यंत`)}</span>`;
  }
  return part || `<span class="chip due">${tr('Credit', 'उधार')}</span>`;
}

function vendorDuesTotal() {
  return D.vendors.reduce((s, v) => s + Math.max(0, calcVendorBalance(v.id, D.expenses, D.vPays).balance), 0);
}

function rExp() {
  const words = new Set(F.expQ ? findHeads(F.expQ, 99).map(h => h.head) : []);
  const cats = Object.keys(EXPENSE_HEADS).filter(c => D.expenses.some(x => x.cat === c));
  const creditN = D.expenses.filter(isOnCredit).length;
  q('exp-filters').innerHTML = D.expenses.length ? [
    `<button type="button" class="f-chip" data-action="exp-filter" data-id="all" aria-pressed="${F.exp === 'all'}">${tr('All', 'सर्व')}</button>`,
    creditN ? `<button type="button" class="f-chip" data-action="exp-filter" data-id="credit" aria-pressed="${F.exp === 'credit'}">${tr('On credit', 'उधार')}<span class="n">${creditN}</span></button>` : '',
    ...cats.map(c => `<button type="button" class="f-chip" data-action="exp-filter" data-id="${esc(c)}" aria-pressed="${F.exp === c}">${catIcon(c, 15)}${esc(c)}</button>`)
  ].join('') : '';

  const hasStock = D.expenses.some(x => x.stock);
  if (F.expEv && !D.events.some(e => e.id === F.expEv) && !(F.expEv === STOCK && hasStock)) F.expEv = '';
  populateSelect('exp-ev-filter', [{ v: '', l: 'All events – सर्व कार्यक्रम' }, ...eventOptions(), ...(hasStock ? [{ v: STOCK, l: 'Common stock – साठा' }] : [])], F.expEv);
  q('exp-ev-filter').parentElement.hidden = !D.events.length;
  const list = D.expenses
    .filter(x => !F.expEv || (F.expEv === STOCK ? x.stock : x.evId === F.expEv))
    .filter(x => F.exp === 'all' || (F.exp === 'credit' ? isOnCredit(x) : x.cat === F.exp))
    .filter(x => {
      if (!F.expQ) return true;
      const ev = D.events.find(e => e.id === x.evId), ven = D.vendors.find(v => v.id === x.venId);
      if (words.has(x.head)) return true;   // 6.8.5: "sabzi" finds Vegetable
      return matches(F.expQ, x.head, L(x.head || ''), x.cat, x.notes, ev?.name, ven?.name, x.amt, x.billNo);
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  q('exp-tot').textContent    = fmtCurrency(list.reduce((s, x) => s + x.amt, 0));
  q('exp-credit').textContent = fmtCurrency(vendorDuesTotal());

  if (!D.expenses.length) {
    q('exp-list').innerHTML = draftsCard() + emptyState({
      ic: 'receipt', text: 'No expenses yet – खर्च नाही',
      action: `<button type="button" class="btn btn-primary" data-action="quick" data-id="expense">${icon('plus', 18)}Add expense – खर्च जोडा</button>`
    });
    return;
  }
  if (!list.length) {
    q('exp-list').innerHTML = emptyState({ ic: 'search', text: 'No matching expenses – काहीही सापडले नाही' });
    return;
  }

  // Group by month, newest first
  const groups = new Map();
  expensePage = Math.max(1, Math.min(expensePage, Math.ceil(list.length / PAGE_SIZE)));
  list.slice((expensePage - 1) * PAGE_SIZE, expensePage * PAGE_SIZE).forEach(x => {
    const k = (x.date || '').slice(0, 7);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x);
  });

  // Pending first: what's still owed, then bills waiting to be filled in, then the history
  const top = (F.exp === 'all' && !F.expQ ? toPayCard(F.expEv) : '') + (F.expEv ? '' : draftsCard());
  q('exp-list').innerHTML = top + [...groups].map(([k, xs]) => {
    const d = new Date(k + '-01');
    const month = !isNaN(d)
      ? tr(d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), d.toLocaleDateString('mr-IN', { month: 'long', year: 'numeric' }))
      : 'No date – दिनांक नाही';
    return `<div class="sec"><span class="sec-title">${month}</span><span class="sec-amt">${fmtCurrency(xs.reduce((s, x) => s + x.amt, 0))}</span></div>
    <div class="card list">${xs.map(x => expenseRow(x)).join('')}</div>`;
  }).join('') + (list.length > PAGE_SIZE ? `<div class="btn-row" style="margin:16px 0"><button type="button" class="btn btn-secondary" data-action="expense-prev" ${expensePage === 1 ? 'disabled' : ''}>Previous – मागील</button><span role="status">${expensePage} / ${Math.ceil(list.length / PAGE_SIZE)}</span><button type="button" class="btn btn-secondary" data-action="expense-next" ${expensePage * PAGE_SIZE >= list.length ? 'disabled' : ''}>Next – पुढील</button></div>` : '');
}

/* ── VENDORS ─────────────────────────────────────── */
function balanceView({ balance: bal, entries }) {
  // A vendor with nothing recorded isn't "settled" — there's simply no history
  if (!entries) return `<span class="chip">${tr('No entries', 'नोंद नाही')}</span>`;
  if (bal > 0)  return `<div class="amt-sm due">${fmtCurrency(bal)}</div><div class="meta">${tr('to pay', 'देणे')}</div>`;
  if (bal < 0)  return `<div class="amt-sm info">${fmtCurrency(-bal)}</div><div class="meta">${tr('advance', 'आगाऊ')}</div>`;
  return `<span class="chip pos">${tr('Settled', 'पूर्ण')}</span>`;
}

/* The Vendors tab: what you owe suppliers and the advances you have given them (people who lent money or paid a bill
   for you are kept apart, in their own section and total), then the list. Balances come from calcVendorBalance(),
   the same figure as the vendor's own page; nothing here changes a bill or a payment. */
const VEN_STEP = 30;
const isContractor = v => !!v && !isPerson(v) && v.cat === 'Labour';
const VEN_FILTERS = [['all', 'All', 'सर्व'], ['pay', 'To pay', 'देणे'], ['adv', 'Advances', 'आगाऊ'], ['settled', 'Settled', 'पूर्ण'], ['none', 'No activity', 'नोंद नाही']];
const VEN_SORTS = { pay: 'Highest payable – जास्त देणे', name: 'Name A–Z – नाव अ–ज्ञ', recent: 'Recently used – अलीकडे वापरलेले' };
let venShown = VEN_STEP;
const venState = b => !b.entries ? 'none' : b.balance > 0 ? 'pay' : b.balance < 0 ? 'adv' : 'settled';
// Suppliers' totals in paise: only what you owe counts as payable; advances are kept separate
function vendorTotals(rows) {
  let payP = 0, advP = 0;
  for (const { b } of rows) { const p = toPaise(b.balance); if (p > 0) payP += p; else advP -= p; }
  return { pay: payP / 100, adv: advP / 100 };
}
function rVen() {
  q('ven-sum').innerHTML = ''; q('ven-tools').hidden = !D.vendors.length;
  if (!D.vendors.length) {
    q('ven-list').innerHTML = emptyState({
      ic: 'store', text: 'No vendors yet – विक्रेते नाही',
      action: `<button type="button" class="btn btn-primary" data-action="quick" data-id="vendor">${icon('plus', 18)}Add vendor – विक्रेता जोडा</button>`
    });
    return;
  }
  // When each vendor was last used: their latest bill or payment
  const last = new Map(), seen = (id, d) => { if (id && d && d > (last.get(id) || '')) last.set(id, d); };
  for (const x of D.expenses) seen(x.venId, x.date);
  for (const p of D.vPays) seen(p.venId, p.date);
  const everyone = D.vendors.map(v => ({ v, b: calcVendorBalance(v.id, D.expenses, D.vPays), last: last.get(v.id) || '' }));
  /* 5.4.0 (owner, 27 Nov 2026): suppliers and labour contractors are two lists, each with its own totals, so labour
     dues never mix with supplier dues. A contractor is a vendor saved under Labour; nothing about any record changes. */
  const nCon = everyone.filter(r => isContractor(r.v)).length;
  if (F.venKind === 'con' && !nCon && !D.vendors.length) F.venKind = 'sup';
  const con = F.venKind === 'con';
  q('ven-split').innerHTML = [['sup', 'Suppliers', 'पुरवठादार', everyone.filter(r => !isPerson(r.v) && !isContractor(r.v)).length], ['con', 'Contractors', 'ठेकेदार', nCon]]
    .map(([k, en, mr, n]) => `<button type="button" data-action="ven-kind" data-id="${k}" aria-pressed="${F.venKind === k}">${tr(en, mr)} <span class="n">${n}</span></button>`).join('');
  if (CT === 'vendors') q('fab-label').innerHTML = con ? tr('Add contractor', 'ठेकेदार जोडा') : tr('Add vendor', 'विक्रेता जोडा');
  const all = everyone.filter(r => con ? isContractor(r.v) : !isContractor(r.v));
  const suppliers = all.filter(r => !isPerson(r.v)), people = all.filter(r => isPerson(r.v));
  const t = vendorTotals(suppliers);
  q('ven-sum').innerHTML = `<div class="card pad ven-sum"><div class="metrics" style="margin:0;padding:0;border:0">
    <div class="metric"><div class="label">${con ? 'Labour payable – मजुरी देणे' : 'Total payable – एकूण देणे'}</div><div class="amt-md ${t.pay > 0 ? 'due' : 'muted'}">${fmtCurrency(t.pay)}</div></div>
    <div class="metric"><div class="label">${con ? 'Advances – आगाऊ दिले' : 'Vendor advances – आगाऊ दिले'}</div><div class="amt-md ${t.adv > 0 ? 'info' : 'muted'}">${fmtCurrency(t.adv)}</div></div>
    <div class="metric"><div class="label">${con ? 'Contractors – ठेकेदार' : 'Total vendors – एकूण विक्रेते'}</div><div class="amt-md">${suppliers.length}</div></div></div></div>`;

  const digits = s => String(s || '').replace(/\D/g, '');
  const qDigits = digits(F.venQ);
  const found = all.filter(({ v }) => matches(F.venQ, v.name, v.legalName, v.cat, v.specialty, v.phone, v.gstin)
    || (qDigits.length >= 3 && qDigits === F.venQ.replace(/[\s+-]/g, '') && digits(v.phone).includes(qDigits)));
  const count = k => found.filter(r => k === 'all' || venState(r.b) === k).length;
  q('ven-filters').innerHTML = VEN_FILTERS.map(([k, en, mr]) =>
    `<button type="button" class="f-chip" data-action="ven-filter" data-id="${k}" aria-pressed="${F.ven === k}">${tr(en, mr)}<span class="n">${count(k)}</span></button>`).join('');
  const sortSel = q('ven-sort'); if (sortSel.value !== F.venSort) sortSel.value = F.venSort;

  const list = found.filter(r => F.ven === 'all' || venState(r.b) === F.ven);
  const byName = (a, b) => a.v.name.localeCompare(b.v.name, 'en', { sensitivity: 'base' });
  const sorter = { pay: (a, b) => (Math.max(0, b.b.balance) - Math.max(0, a.b.balance)) || byName(a, b),
    name: byName, recent: (a, b) => (b.last > a.last ? 1 : b.last < a.last ? -1 : 0) || byName(a, b) }[F.venSort] || byName;
  const sup = list.filter(r => !isPerson(r.v)).sort(sorter), ppl = list.filter(r => isPerson(r.v)).sort(sorter);
  const row = ({ v, b }) => `
    <div class="row" role="button" tabindex="0" data-action="vendetail" data-id="${esc(v.id)}">
      <div class="avatar" data-nl>${esc(initials(v.name))}</div>
      <div class="row-body">
        <div class="title-sm ven-name" data-nl>${esc(v.name)}</div>
        <div class="meta trunc">${isPerson(v) ? tr('Other person', 'इतर व्यक्ती') : (v.oneTime ? tr('One-time · ', 'एकदाच · ') : '') + esc(v.cat || '') + (v.specialty ? ' · ' + esc(v.specialty) : '')}</div>
      </div>
      <div class="row-end">${balanceView(b)}</div>
    </div>`;
  const addCon = `<button type="button" class="btn btn-secondary" data-action="ven-add-con">${icon('plus', 18)}${tr('Add contractor', 'ठेकेदार जोडा')}</button>`;
  if (con && !all.length) {
    q('ven-list').innerHTML = emptyState({ ic: 'users', text: 'No labour contractors yet. A vendor saved under Labour is a contractor. – अजून ठेकेदार नाहीत', action: addCon });
    return;
  }
  if (con && list.length) {
    // Contractors grouped by the worker type they supply (Ghati, Rojiya, Boys…), in the labour list's order
    const order = EXPENSE_HEADS.Labour, typeOf = r => r.v.specialty || '';
    const types = [...new Set(sup.map(typeOf))].sort((a, b) => (a ? (order.indexOf(a) + 1 || 99) : 100) - (b ? (order.indexOf(b) + 1 || 99) : 100) || a.localeCompare(b));
    q('ven-list').innerHTML = types.map(k => { const rows = sup.filter(r => typeOf(r) === k);
      return `<div class="sec"><span class="sec-title">${k ? esc(k) : tr('Worker type not set', 'प्रकार नाही')}</span><span class="meta">${rows.length}</span></div>
      <div class="card list ven-con" data-type="${esc(k)}">${rows.map(row).join('')}</div>`; }).join('')
      + `<div style="margin-top:var(--s3)">${addCon}</div>`;
    return;
  }
  if (!list.length) {
    q('ven-list').innerHTML = emptyState({ ic: 'search', text: 'No matching vendors – काहीही सापडले नाही',
      action: F.ven !== 'all' ? `<button type="button" class="btn btn-secondary" data-action="ven-filter" data-id="all">${tr('Show all', 'सर्व दाखवा')}</button>` : '' });
    return;
  }
  const shown = sup.slice(0, venShown), more = sup.length - shown.length;
  const owedPeople = vendorTotals(people).pay;
  q('ven-list').innerHTML =
    (sup.length ? `<div class="sec"><span class="sec-title">${tr('Vendors', 'विक्रेते')}</span><span class="meta" role="status">${more > 0 ? tr(`${shown.length} of ${sup.length}`, `${sup.length} पैकी ${shown.length}`) : sup.length}</span></div>
      <div class="card list" id="ven-sup">${shown.map(row).join('')}</div>
      ${more > 0 ? `<button type="button" class="btn btn-secondary ven-more" data-action="ven-more">${tr(`Show more (${more} more)`, `आणखी दाखवा (${more})`)}</button>` : ''}` : '') +
    (ppl.length ? `<div class="sec"><span class="sec-title">Other people – इतर व्यक्ती</span>${owedPeople > 0 ? `<span class="sec-amt due"><small>${tr('you owe', 'देणे')}</small>${fmtCurrency(owedPeople)}</span>` : `<span class="meta">${tr('lent or paid for you', 'उधार / तुमच्यासाठी भरले')}</span>`}</div>
      <div class="card list" id="ven-ppl">${ppl.map(row).join('')}</div>` : '');
}

/* ── VENDOR DETAIL ───────────────────────────────── */
function showVenDetail(id, { fromHistory = false } = {}) {
  const vn = D.vendors.find(v => v.id === id); if (!vn) return;
  refreshCredit();
  const exps = D.expenses.filter(x => x.venId === id).sort((a, b) => new Date(b.date) - new Date(a.date));
  const pays = D.vPays.filter(p => p.venId === id).sort((a, b) => new Date(b.date) - new Date(a.date));
  const bal = calcVendorBalance(id, D.expenses, D.vPays);
  const phone = phoneDigits(vn.phone);

  q('tab-vendetail').innerHTML = `
    <div class="card pad" style="display:flex;gap:var(--s3);align-items:center">
      <div class="avatar" style="width:52px;height:52px;font-size:18px" data-nl>${esc(initials(vn.name))}</div>
      <div style="min-width:0">
        <div class="detail-name" data-nl>${esc(vn.name)}</div>
        <div class="facts" style="margin-top:4px">
          <span class="chip">${isPerson(vn) ? tr('Other person', 'इतर व्यक्ती') : esc(vn.cat) + (vn.specialty ? ' · ' + esc(vn.specialty) : '')}</span>
          ${phone ? `<a class="fact" href="tel:+${esc(phone)}">${icon('phone', 16)}${esc(vn.phone)}</a>` : ''}
        </div>
      </div>
    </div>
    ${!isPerson(vn) && (vn.gstin || vn.legalName) ? `<div class="card pad" id="ven-gst">
      ${vn.legalName ? `<div class="label">Registered name – नोंदणीकृत नाव</div><div class="title-sm" data-nl style="overflow-wrap:anywhere">${esc(vn.legalName)}</div>` : ''}
      ${vn.gstin ? `<div class="label"${vn.legalName ? ' style="margin-top:var(--s3)"' : ''}>GSTIN</div>
        <div class="gstin-row"><span class="gstin" data-nl>${esc(vn.gstin)}</span>
          <button type="button" class="btn-sm" data-action="copy-gstin" data-id="${esc(vn.gstin)}" aria-label="Copy GSTIN">${icon('clipboard', 16)}${tr('Copy', 'कॉपी')}</button></div>
        <a class="meta gst-link" href="https://services.gst.gov.in/services/searchtp" target="_blank" rel="noopener noreferrer">${tr('Check on the official GST portal (paste the GSTIN there)', 'अधिकृत जीएसटी पोर्टलवर तपासा')} ↗</a>` : ''}
    </div>` : ''}
    ${vn.notes ? `<div class="card pad"><div class="label">Notes – नोंदी</div><div class="notes-text" data-nl>${esc(vn.notes)}</div></div>` : ''}

    <div class="card pad">
      ${bal.entries ? `<div class="metrics" style="margin:0;padding:0;border:0">
        <div class="metric"><div class="label">${isPerson(vn) ? 'Lent / paid – उधार दिले' : 'Supplied – पुरवले'}</div><div class="amt-md">${fmtCurrency(bal.supplied)}</div></div>
        <div class="metric"><div class="label">Paid – दिले</div><div class="amt-md pos">${fmtCurrency(bal.paid)}</div></div>
        <div class="metric"><div class="label">${bal.balance < 0 ? 'Advance – आगाऊ' : 'You owe – देणे'}</div><div class="amt-md ${bal.balance > 0 ? 'due' : bal.balance < 0 ? 'info' : 'muted'}">${fmtCurrency(Math.abs(bal.balance))}</div></div>
      </div>${bal.credits ? `<div class="meta" style="margin-top:var(--s2)">${tr(`Credit notes ${fmtCurrency(bal.credits)} lower what you owe; event costs stay as billed.`, `क्रेडिट नोट ${fmtCurrency(bal.credits)} देणे कमी करतात.`)}</div>` : ''}`
      : `<div class="meta">${tr('Nothing recorded with this vendor yet. Add an expense and pick this vendor, or record a payment.', 'या विक्रेत्याची अजून नोंद नाही.')}</div>`}
      ${phone ? `<div class="btn-row" style="margin-top:var(--s4)" id="ven-contact">
        <a class="btn btn-secondary" href="tel:+${esc(phone)}">${icon('phone', 18)}${tr('Call', 'कॉल')}</a>
        <a class="btn btn-wa" href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener">${icon('message', 18)}WhatsApp</a>
      </div>
      ${bal.balance > 0 ? `<a class="btn btn-ghost" style="margin-top:var(--s2);width:100%" href="${esc(vendorDuesLink(vn, bal))}" target="_blank" rel="noopener">${icon('message', 18)}${tr('Share dues on WhatsApp', 'देणे WhatsApp वर पाठवा')}</a>` : ''}`
      : `<button type="button" class="btn-sm" style="margin-top:var(--s3)" data-action="open-ven-edit" data-id="${esc(vn.id)}">${icon('phone', 16)}${tr('Add phone for Call / WhatsApp', 'कॉल / WhatsApp साठी नंबर जोडा')}</button>`}
    </div>

    ${priceCheckCard(vn)}

    <div class="sec"><span class="sec-title">${isPerson(vn) ? 'Paid for you – तुमच्यासाठी भरलेले खर्च' : 'Supplied – पुरवलेले खर्च'}</span>
      <span class="row-btns" style="margin:0">${isPerson(vn) ? '' : `<button type="button" class="btn-sm" data-action="ven-bill" data-id="${esc(vn.id)}">${icon('plus', 16)}${tr('Bill', 'बिल')}</button>`}<button type="button" class="btn-sm" data-action="open-link" data-id="${esc(vn.id)}">${icon('link', 16)}Link – जोडा</button></span></div>
    <div class="card list">
      ${rowsOrEmpty(exps.map(x => expenseRow(x)).join(''), 'No expenses linked – खर्च नाही')}
    </div>

    <div class="sec"><span class="sec-title">Payments made – दिलेली देयके</span>
      <button type="button" class="btn-sm" data-action="open-vpay" data-id="${esc(vn.id)}">${icon('plus', 16)}Add – जोडा</button></div>
    <div class="card list">
      ${rowsOrEmpty(pays.map(p => {
        const ev = D.events.find(e => e.id === p.evId);
        const bill = p.billKey ? D.expenses.find(x => billKeyOf(x) === p.billKey) : null;
        return `<div class="row" role="button" tabindex="0" data-action="edit-vpay" data-id="${esc(p.id)}">
          <div class="row-ic">${icon(p.kind === 'credit' ? 'receipt' : 'wallet', 18)}</div>
          <div class="row-body">
            <div class="amt-sm">${fmtCurrency(p.amt)}${p.kind === 'credit' ? ` <span class="chip info">${tr('Credit note', 'क्रेडिट नोट')}</span>` : ''}</div>
            <div class="meta trunc">${fmtDate(p.date)}${p.mode ? ' · ' + esc(p.mode) : ''}${bill ? ` · ${tr('for', 'साठी')} ${esc(short(bill.head || bill.cat))}${bill.billNo ? ' #' + esc(bill.billNo) : ''}` : ''}${ev ? ` · <span data-nl>${esc(ev.name)}</span>` : ''}${p.head ? ' · ' + esc(p.head) : ''}${p.kind === 'credit' && p.notes ? ' · ' + esc(p.notes) : ''}</div>
          </div>
          <button type="button" class="del-btn" data-action="delete" data-type="vPays" data-id="${esc(p.id)}" aria-label="Delete payment">${icon('trash', 16)}</button>
        </div>`;
      }).join(''), 'No payments yet – देयक नाही')}
    </div>
  `;

  q('tab-vendetail').dataset.vnid = id;
  go('vendetail', { ref: id, fromHistory });
}

/* ── REPORTS ─────────────────────────────────────── */
// Cost and profit per plate: by event type (what to quote next time), then per event.
// Only events with a guest count and recorded costs count.
// Menus by profit per plate (bill − cost), with margin; the most rewarding package first
function menuRanking(rows) {
  const by = new Map();
  for (const r of rows) {
    const m = menuById(r.ev.menu); if (!m) continue;
    const g = by.get(m.name) || { n: 0, guests: 0, cost: 0, bill: 0 };
    g.n++; g.guests += r.plates; g.cost += r.expTotal; g.bill += r.ev.billing;
    by.set(m.name, g);
  }
  return [...by].map(([name, g]) => ({ name, ...g, profit: Math.round((g.bill - g.cost) / g.guests), margin: Math.round((g.bill - g.cost) / g.bill * 100) }))
    .sort((a, b) => b.profit - a.profit).map((g, i) => `
    <div class="row" style="min-height:52px">
      <div class="row-body"><div class="title-sm">${i + 1}. ${esc(g.name)}</div>
        <div class="meta">${tr(`${g.n} event${g.n > 1 ? 's' : ''} · bill ${fmtCurrency(Math.round(g.bill / g.guests))} · cost ${fmtCurrency(Math.round(g.cost / g.guests))} per plate`,
          `${g.n} कार्यक्रम · बिल ${fmtCurrency(Math.round(g.bill / g.guests))} · खर्च ${fmtCurrency(Math.round(g.cost / g.guests))} प्रति ताट`)}</div></div>
      <div class="row-end"><div class="amt-sm ${g.profit >= 0 ? 'pos' : 'neg'}">${fmtCurrency(g.profit)}</div><div class="meta">${tr(`contribution/plate · ${g.margin}%`, `योगदान/ताट · ${g.margin}%`)}</div></div>
    </div>`).join('');
}

// Reports: vendors whose cost per plate has gone up (all time), largest rise first
function priceCreepReport() {
  const list = priceCreep(D.expenses, D.events).slice(0, 6);
  if (!list.length) return '';
  return `<div class="card pad" style="padding-bottom:var(--s2)" id="price-creep">
    <div class="chart-title">${icon('store', 18)}Vendor spend per plate rising – प्रति ताट खर्च वाढ</div>
    <div class="meta">${tr('Spend per plate at the latest reconciled event against the same vendor’s earlier ones. Not the vendor’s rate: menu or quantity changes also move it.', 'त्याच विक्रेत्याच्या आधीच्या जुळवलेल्या कार्यक्रमांशी प्रति ताट खर्च तुलना. हा विक्रेत्याचा दर नव्हे.')}</div>
    ${list.map(r => {
      const ven = D.vendors.find(v => v.id === r.venId);
      return `<div class="row" role="button" tabindex="0" data-action="vendetail" data-id="${esc(r.venId)}" style="min-height:48px">
        <div class="row-body"><div class="title-sm trunc"><span data-nl>${esc(ven?.name || '')}</span> · ${esc(headName(r.head))}</div>
          <div class="meta">${fmtCurrency(r.latest)}/plate · ${tr('before', 'आधी')} ${fmtCurrency(r.avg)}</div></div>
        <div class="meta" style="font-variant-numeric:tabular-nums">↑ +${r.pct}%</div>
      </div>`;
    }).join('')}</div>`;
}

// Categories that cost more than usual in this period, summed over events (shown quietly)
function costsHigherReport(P) {
  const costs = costByCategory(D.events, D.expenses), done = reconciledIds(D.events, D.expenses);
  const over = new Map();
  for (const ev of P.events) {
    const cmp = costVsUsual(ev, D.events, costs, done); if (!cmp) continue;
    for (const r of cmp.rows) if (r.diff > 0 && r.usual) {
      const o = over.get(r.cat) || { amt: 0, events: 0 };
      o.amt += r.diff * cmp.plates; o.events++; over.set(r.cat, o);
    }
  }
  const list = [...over].sort((a, b) => b[1].amt - a[1].amt).slice(0, 5);
  if (!list.length) return '';
  return `<div class="card pad" style="padding-bottom:var(--s2)" id="costs-higher">
    <div class="chart-title">${icon('chart', 18)}Where costs ran higher – जास्त खर्च कुठे</div>
    <div class="meta">${tr('Compared with your usual cost per plate for the same menu or event type.', 'त्याच मेनू/प्रकाराच्या नेहमीच्या प्रति ताट खर्चाशी तुलना.')}</div>
    ${list.map(([cat, o]) => `<div class="row" style="min-height:48px">
      <div class="row-ic">${catIcon(cat)}</div>
      <div class="row-body"><div class="title-sm trunc">${esc(cat)}</div><div class="meta">${tr(`in ${o.events} event${o.events > 1 ? 's' : ''}`, `${o.events} कार्यक्रमांत`)}</div></div>
      <div class="row-end"><div class="amt-sm">${fmtCurrency(Math.round(o.amt))}</div><div class="meta">${tr('more than usual', 'नेहमीपेक्षा जास्त')}</div></div>
    </div>`).join('')}</div>`;
}

function perPlateReport(P, missing) {
  const done = reconciledIds(D.events, D.expenses);
  const rows = P.events
    .map(ev => ({ ev, ...calcEventPL(ev, P.cPays, P.expenses), final: done.has(ev.id) }))
    .filter(r => r.guests && !r.ev.outsourced && !missing.has(r.ev.id) && r.expTotal > 0 && billSet(r.ev));
  const finals = rows.filter(r => r.final);   // menu and type benchmarks: reconciled events only (G-22)
  if (!rows.length) {
    return `<div class="card pad"><div class="chart-title">${icon('utensils', 18)}Per plate – प्रति ताट</div>
      <div class="meta">${tr('Add a guest count to your events to see cost and contribution per plate here.', 'प्रति ताट खर्च पाहण्यासाठी कार्यक्रमात पाहुण्यांची संख्या जोडा.')}</div></div>`;
  }
  const group = keyOf => {
    const by = new Map();
    finals.forEach(r => {
      const t = keyOf(r.ev); if (!t) return;
      const g = by.get(t) || { n: 0, guests: 0, cost: 0, bill: 0 };
      g.n++; g.guests += r.plates; g.cost += r.expTotal; g.bill += r.ev.billing;
      by.set(t, g);
    });
    return [...by].sort((a, b) => b[1].n - a[1].n).map(([t, g]) => `
    <div class="row" style="min-height:52px">
      <div class="row-body"><div class="title-sm">${esc(t)}</div><div class="meta">${tr(`${g.n} event${g.n > 1 ? 's' : ''} · avg bill ${fmtCurrency(Math.round(g.bill / g.guests))}/plate`, `${g.n} कार्यक्रम · सरासरी बिल ${fmtCurrency(Math.round(g.bill / g.guests))}/ताट`)}</div></div>
      <div class="row-end"><div class="amt-sm">${fmtCurrency(Math.round(g.cost / g.guests))}</div><div class="meta">${tr('cost/plate', 'खर्च/ताट')}</div></div>
    </div>`).join('');
  };
  const menuRows = menuRanking(finals);
  const typeRows = group(ev => (ev.typeOther || ev.type || 'Other').split(' – ')[0]);
  const venueRows = group(ev => venueTypeLabel(ev));   // only events with a venue type, reconciled only
  const noFinal = finals.length ? '' : `<div class="meta">${tr('Menu and type averages use reconciled events only. Reconcile finished events to see them.', 'मेनू व प्रकार सरासरी फक्त जुळवलेल्या कार्यक्रमांवरून.')}</div>`;
  const eventRows = rows.sort((a, b) => b.profitPerPlate - a.profitPerPlate).map(r => `
    <div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(r.ev.id)}" style="min-height:52px">
      <div class="row-body"><div class="title-sm trunc" data-nl>${esc(r.ev.name)}</div><div class="meta">${tr(`${r.plates} plates · cost ${fmtCurrency(r.costPerPlate)}/plate${r.final ? '' : ' · provisional'}`, `${r.plates} ताट · खर्च ${fmtCurrency(r.costPerPlate)}/ताट${r.final ? '' : ' · अंदाजे'}`)}</div></div>
      <div class="row-end"><div class="amt-sm ${r.profitPerPlate >= 0 ? 'pos' : 'neg'}">${fmtCurrency(r.profitPerPlate)}</div><div class="meta">${tr('contribution/plate', 'योगदान/ताट')}</div></div>
    </div>`).join('');
  return `<div class="card pad" style="padding-bottom:var(--s2)">
    ${menuRows ? `<div class="chart-title">${icon('utensils', 18)}Menu contribution ranking – मेनू योगदान क्रम</div>${menuRows}
    <div class="chart-title" style="margin-top:var(--s4)">` : '<div class="chart-title">'}${icon('utensils', 18)}Per plate by type – प्रकारानुसार प्रति ताट</div>${typeRows || noFinal}
    ${venueRows ? `<div class="chart-title" style="margin-top:var(--s4)">${icon('pin', 18)}Per plate by venue type – ठिकाणानुसार प्रति ताट</div>${venueRows}` : ''}
    <div class="chart-title" style="margin-top:var(--s4)">${icon('calendar', 18)}Per plate by event – कार्यक्रमनिहाय</div>${eventRows}
  </div>`;
}

/* Reports: does the money add up? All time, one line each; a red line is something to look at */
function booksCard(b) {
  if (!b.spent && !b.receivable && !b.owed && !b.advance) return '';
  const line = (ok, en, mr, amt = '') => `<div class="row" style="min-height:44px"><div class="row-ic" style="color:var(${ok ? '--pos' : '--due'})">${icon(ok ? 'check' : 'alert', 16)}</div>
    <div class="row-body"><div class="meta" style="color:var(--ink)">${tr(en, mr)}</div></div>${amt ? `<div class="amt-sm">${amt}</div>` : ''}</div>`;
  return `<div class="card" style="margin-top:var(--s3)" id="books-check"><div class="chart-title" style="padding:var(--s3) var(--s4) 0">${icon('receipt', 18)}${tr('Books check · all time', 'हिशोब तपासणी')}</div><div class="list">
    ${line(!b.unplaced, b.unplaced ? `${fmtCurrency(b.unplaced)} of bills is on no event and not in stock` : `Bills ${fmtCurrency(b.spent)} = event costs ${fmtCurrency(b.eventCosts)}${b.stock ? ` + common stock ${fmtCurrency(b.stock)}` : ''}`, 'बिले = कार्यक्रम खर्च + साठा')}
    ${b.splits ? line(!b.badSplits, b.badSplits ? `${b.badSplits} shared bill${b.badSplits > 1 ? 's do' : ' does'} not add up to its parts` : `${b.splits} shared bill${b.splits > 1 ? 's' : ''}, every part adds up`, 'वाटलेली बिले जुळतात') : ''}
    ${line(true, `Owed to vendors${b.creditNotes ? ` (after ${fmtCurrency(b.creditNotes)} credit notes)` : ''}`, 'विक्रेत्यांना देणे', fmtCurrency(b.owed))}
    ${b.advance ? line(true, 'Advances paid to vendors', 'विक्रेत्यांना आगाऊ', fmtCurrency(b.advance)) : ''}
    ${line(true, `Clients still owe${b.disputed ? `, ${fmtCurrency(b.disputed)} disputed` : ''}`, 'ग्राहकांकडून येणे', fmtCurrency(b.receivable))}
    ${b.overReceived ? line(false, 'Received more than the bill (refund or bill change?)', 'बिलापेक्षा जास्त मिळाले', fmtCurrency(b.overReceived)) : ''}
    ${b.adjusted ? line(false, 'Discounts / waivers / write-offs agreed (tax review needed)', 'सवलत / माफी (कर तपासणी)', fmtCurrency(b.adjusted)) : ''}
    ${b.unbilled ? line(false, `${b.unbilled} delivered order${b.unbilled > 1 ? 's have' : ' has'} no bill yet`, 'आलेल्या ऑर्डरचे बिल नाही') : ''}
  </div></div>`;
}

function rSummary() {
  renderPeriodSegs();
  const P = sliceByPeriod(D, period);
  const bs = billingSplit(P.events, P.expenses, P.cPays);   // contribution and margin: events with a bill only
  const totalBill = bs.billP / 100;
  const profit    = bs.contribP / 100;
  const done      = reconciledIds(P.events, P.expenses);
  const noData    = t => `<div class="list-empty">${t}</div>`;
  const missing   = new Set(eventsMissingCosts(P.events, P.expenses).map(e => e.id));
  const costless  = costlessIds(P.events, P.expenses), billedN = P.events.filter(billSet).length;   // 6.3.2: upcoming ones too
  const books     = booksCheck(D.events, D.expenses, D.cPays, D.vPays);

  const byCat = {};
  P.expenses.forEach(x => { byCat[x.cat] = (byCat[x.cat] || 0) + x.amt; });
  const maxCat = Math.max(...Object.values(byCat), 1);
  const catBars = Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([cat, amt]) => `
    <div class="bar-row">
      <div class="bar-label trunc">${esc(cat)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${amt / maxCat * 100}%;background:var(--text-3)"></div></div>
      <div class="bar-val">${fmtCurrency(amt)}</div>
    </div>`).join('') || noData('No data – माहिती नाही');

  const evPL = P.events.map(ev => ({ ev, ...calcEventPL(ev, P.cPays, P.expenses) })).sort((a, b) => billSet(b.ev) - billSet(a.ev) || b.profit - a.profit);
  // Bar length is the size of the profit (or loss) relative to the largest one; events without a bill have none
  const maxAbsPL = Math.max(...evPL.filter(r => billSet(r.ev)).map(r => Math.abs(r.profit)), 1);
  const plRows = evPL.map(r => `
    <div class="bar-row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(r.ev.id)}">
      <div style="min-width:0"><div class="bar-label trunc" style="color:var(--text)" data-nl>${esc(r.ev.name)}</div>
        <div class="meta">${!billSet(r.ev) ? `<span class="due">${tr('no bill yet', 'बिल नाही')}</span>` : missing.has(r.ev.id) ? `<span class="neg">${tr('no costs', 'खर्च नाही')}</span>` : costless.has(r.ev.id) ? `<span class="due">${tr('no costs yet', 'अजून खर्च नाही')}</span>` : fmtDate(r.ev.date) + (done.has(r.ev.id) ? '' : tr(' · provisional', ' · अंदाजे'))}</div></div>
      <div class="bar-track"><div class="bar-fill" style="width:${billSet(r.ev) ? Math.abs(r.profit) / maxAbsPL * 100 : 0}%;background:var(${missing.has(r.ev.id) || costless.has(r.ev.id) ? '--line-strong' : r.profit >= 0 ? '--pos' : '--neg'})"></div></div>
      <div class="bar-val ${!billSet(r.ev) || missing.has(r.ev.id) || costless.has(r.ev.id) ? 'muted' : r.profit >= 0 ? 'pos' : 'neg'}">${billSet(r.ev) ? fmtCurrency(r.profit) : '—'}</div>
    </div>`).join('') || noData('No events – कार्यक्रम नाही');

  const byMode = {};
  P.cPays.forEach(p => { byMode[p.mode] = (byMode[p.mode] || 0) + p.amt; });
  const maxMode = Math.max(...Object.values(byMode), 1);
  const modeRows = Object.entries(byMode).sort((a, b) => b[1] - a[1]).map(([m, a]) => `
    <div class="bar-row">
      <div class="bar-label trunc">${esc(m)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${a / maxMode * 100}%;background:var(--pos)"></div></div>
      <div class="bar-val">${fmtCurrency(a)}</div>
    </div>`).join('') || noData('No data – माहिती नाही');

  const board = P.events.filter(billSet).sort((a, b) => b.billing - a.billing).slice(0, 10).map((e, i) => `
    <div class="row" role="button" tabindex="0" data-action="evdetail" data-id="${esc(e.id)}">
      <div class="rank ${i < 3 ? 'top' : ''}">${i + 1}</div>
      <div class="row-body"><div class="title-sm trunc" data-nl>${esc(e.name)}</div><div class="meta trunc">${fmtDate(e.date)} · <span data-nl>${esc(e.venue)}</span></div></div>
      <div class="amt-sm">${fmtCurrency(e.billing)}</div>
    </div>`).join('');

  q('summary-content').innerHTML = `
    <div class="metric-tiles">
      <div class="card"><div class="label">Contribution – योगदान</div><div class="amt-lg ${costless.size ? 'muted' : profit >= 0 ? 'pos' : 'neg'}">${fmtCurrency(profit)}</div>
        ${costless.size ? `<div class="meta due" id="contrib-costless">${tr(`${costless.size} billed event${costless.size > 1 ? 's have' : ' has'} no costs yet: not established`, `${costless.size} कार्यक्रमांचा खर्च अजून नाही: अंतिम नाही`)}</div>` : ''}
        ${P.events.length ? `<div class="meta" id="contrib-final">${tr(`${done.size} of ${P.events.length} final · before overheads`, `${P.events.length} पैकी ${done.size} अंतिम`)}</div>` : ''}
        ${bs.unbilled ? `<div class="meta due" id="contrib-awaiting">${tr(`${fmtCurrency(bs.awaitP / 100)} of costs awaiting billing (${bs.unbilled} event${bs.unbilled > 1 ? 's' : ''} without a bill): not included`, `बिल नसलेल्या कार्यक्रमांचा खर्च ${fmtCurrency(bs.awaitP / 100)} समाविष्ट नाही`)}</div>` : ''}</div>
      <div class="card"><div class="label">Margin – मार्जिन</div><div class="amt-lg ${totalBill > 0 && !costless.size ? (profit >= 0 ? 'pos' : 'neg') : 'muted'}"${costless.size >= billedN && totalBill > 0 ? ' data-margin-unknown' : ''}>${totalBill > 0 && costless.size < billedN ? Math.round(profit / totalBill * 100) + '%' : '—'}</div>${costless.size && costless.size < billedN ? `<div class="meta">${tr('so far', 'आतापर्यंत')}</div>` : ''}</div>
      <div class="card"><div class="label">Billed – बिल</div><div class="amt-lg">${fmtCurrency(totalBill)}</div></div>
      <div class="card"><div class="label">Events – कार्यक्रम</div><div class="amt-lg">${P.events.length}</div>${bs.unbilled ? `<div class="meta">${tr(`${bs.unbilled} without a bill`, `${bs.unbilled} बिलाशिवाय`)}</div>` : ''}</div>
    </div>
    ${missing.size ? `<div class="card" style="margin-top:var(--s3)"><div class="note alert"><span class="note-ic">${icon('receipt', 16)}</span>
      <div>${tr(`${missing.size} event${missing.size > 1 ? 's have' : ' has'} no expenses, so contribution here is overstated.`, `${missing.size} कार्यक्रमांचा खर्च नोंदवलेला नाही, त्यामुळे नफा जास्त दिसतो.`)}</div></div></div>` : ''}
    ${booksCard(books)}
    <div class="sec"></div>
    ${perPlateReport(P, missing)}
    ${costsHigherReport(P)}
    ${priceCreepReport()}
    <div class="card pad"><div class="chart-title">${icon('calendar', 18)}Contribution by event – कार्यक्रमनिहाय नफा</div>${plRows}</div>
    <div class="card pad"><div class="chart-title">${icon('receipt', 18)}Spending by category – खर्चाचे प्रकार</div>${catBars}</div>
    <div class="card pad"><div class="chart-title">${icon('wallet', 18)}Collections by mode – पद्धतीनुसार वसुली</div>${modeRows}</div>
    <div class="card pad" style="padding-bottom:var(--s2)"><div class="chart-title">${icon('trophy', 18)}Biggest events – सर्वात मोठे कार्यक्रम</div>
      <div>${board || noData('No events – कार्यक्रम नाही')}</div></div>
  `;
}

/* ── SHEETS ──────────────────────────────────────── */
let sheetSeq = 0;
function openSheet(id, after, guard) {
  const el = q(id);
  after = keepWhileOpen(id, after);
  el.dataset.openedAt = String(++sheetSeq); el.style.zIndex = String(200 + Math.min(overlays.length, 50));   // above any sheet already open
  el.classList.add('active');
  el.querySelector('.sheet').scrollTop = 0;
  openOverlay(() => { el.classList.remove('active'); el.style.zIndex = ''; delete el.dataset.openedAt; }, after, guard);
  requestAnimationFrame(() => { fitSelects(el); syncRequired(); });
}

// What a sheet's fields and toggles hold, as one string: compared with its value at opening to tell whether the
// user changed anything (typing a value and then deleting it again is no change). Opening a section is not a change.
function sheetState(id) {
  return JSON.stringify([...q(id).querySelectorAll('input, select, textarea, [aria-pressed], [data-value]')].map(el =>
    el.matches('input[type=checkbox], input[type=radio]') ? el.checked
    : el.matches('input[type=file]') ? ''
    : el.matches('input, select, textarea') ? el.value.trim()
    : `${el.getAttribute('aria-pressed') ?? ''}|${el.dataset.value ?? ''}`));
}

/* A dropdown can't wrap its text, so a long chosen name (vendor, event) is cut off at the box's edge. Its text keeps
   the normal 16px size; when the chosen name doesn't fit, it is written out in full on a line under the box (only
   then, so short names change nothing). A screen reader already reads the full name from the dropdown, so that line
   is hidden from it. */
let fitCanvas = null;
function fitSelects(root = document) {
  fitCanvas ||= document.createElement('canvas').getContext('2d');
  for (const sel of root.querySelectorAll('.field > select')) {
    const text = sel.selectedOptions[0]?.text || '', cs = getComputedStyle(sel);
    const room = sel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    fitCanvas.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const cut = !!text && room > 0 && fitCanvas.measureText(text).width > room;
    let full = sel.nextElementSibling?.classList.contains('sel-full') ? sel.nextElementSibling : null;
    if (!cut) { full?.remove(); continue; }
    if (!full) { full = document.createElement('div'); full.className = 'sel-full'; full.setAttribute('aria-hidden', 'true'); sel.after(full); }
    full.textContent = text;
  }
}
document.addEventListener('change', e => { if (e.target.matches?.('.field > select')) fitSelects(e.target.closest('.field')); });
// a turned phone or a resized window changes the room each dropdown has
let fitQueued = 0;
addEventListener('resize', () => { cancelAnimationFrame(fitQueued); fitQueued = requestAnimationFrame(() => document.querySelectorAll('.modal-ov.active').forEach(el => fitSelects(el))); });
// Quote editor: typing updates the working draft and its total; version chips and line buttons
function quoteInput(e) {
  if (!quoteDraft) return;
  if (e.target.dataset.g) { quoteDraft.gst[e.target.dataset.g] = e.target.value; quoteDraft.gst.auto = false; }
  else { const row = e.target.closest?.('[data-ql]'); if (!row) return; const ln = quoteDraft.lines[Number(row.dataset.ql)]; ln[e.target.dataset.k] = e.target.value; normItem(ln, e.target.dataset.k);
    if (e.target.dataset.k === 'qty') { const pr = row.querySelector('[data-k="rate"], [data-k="amt"]'); if (pr) { pr.dataset.k = hasQty(ln) ? 'rate' : 'amt'; pr.placeholder = hasQty(ln) ? '₹ each' : '₹ amount'; pr.setAttribute('aria-label', hasQty(ln) ? 'Rate each' : 'Amount'); } }
    // GST follows the subtotal until its amount is typed by hand
    if (quoteDraft.gst?.auto !== false && quoteDraft.gst) quoteDraft.gst.taxable = quoteTotal({ lines: quoteDraft.lines.map(l => ({ ...l, guests: Number(l.guests) || 0 })) }).total; }
  const t = quoteTotal({ lines: quoteDraft.lines.map(l => ({ ...l, guests: Number(l.guests) || 0 })) });
  q('quote-total').innerHTML = quoteTotalsHtml({ ...quoteDraft, lines: quoteDraft.lines.map(l => ({ ...l, guests: Number(l.guests) || 0 })) });
  if (q('quote-gst-amt')) q('quote-gst-amt').textContent = fmtCurrency(quoteTotal({ ...quoteDraft, lines: quoteDraft.lines.map(l => ({ ...l, guests: Number(l.guests) || 0 })) }).gst);
}
document.addEventListener('input', e => { if (e.target.closest?.('#quote-lines, #quote-gst')) quoteInput(e); });
document.addEventListener('change', e => { if (e.target.closest?.('#quote-lines, #quote-gst')) quoteInput(e); });
document.addEventListener('click', e => {
  if (!e.target.closest?.('#quote-modal')) return;
  const v = e.target.closest('[data-qv]'), add = e.target.closest('[data-ql-add]'), del = e.target.closest('[data-ql-del]');
  if (e.target.closest('[data-gst-add]') && quoteDraft) { readQuoteForm(); quoteDraft.gst = { rate: '', taxable: quoteTotal({ lines: quoteDraft.lines.map(l => ({ ...l, guests: Number(l.guests) || 0 })) }).total }; renderQuoteFit(); q('quote-modal').querySelector('[data-g="rate"]')?.focus(); return; }
  if (e.target.closest('[data-gst-del]') && quoteDraft) { readQuoteForm(); delete quoteDraft.gst; renderQuoteFit(); return; }
  if (v) { readQuoteForm(); quoteView = Number(v.dataset.qv); renderQuoteFit(); }
  else if (add && quoteDraft) { readQuoteForm(); const k = add.dataset.qlAdd;
    quoteDraft.lines.push(k === 'meal' ? { kind: 'meal', meal: Object.keys(MEALS).find(m => !quoteDraft.lines.some(l => l.meal === m)) || 'dinner', guests: '', rate: '' } : { kind: k, label: '', amt: '' }); renderQuoteFit(); }
  // 6.2.0: GST shortcuts fill the taxable amount; the owner still checks it and the rate before saving
  else if (e.target.closest('[data-gst-fill]') && quoteDraft?.gst) { readQuoteForm(); const w = e.target.closest('[data-gst-fill]').dataset.gstFill;
    const ls = quoteDraft.lines.map(l => ({ ...l, guests: Number(l.guests) || 0 }));
    quoteDraft.gst.taxable = quoteTotal({ lines: w === 'meals' ? ls.filter(l => l.kind === 'meal') : ls.filter(l => l.kind !== 'discount') }).total; quoteDraft.gst.auto = false; renderQuoteFit(); }
  else if (del && quoteDraft) { readQuoteForm(); quoteDraft.lines.splice(Number(del.dataset.qlDel), 1); renderQuoteFit(); }
});
// Count method: editing an agreed term un-ticks "client agreed" – the client must agree to the changed terms again
document.addEventListener('input', e => {
  if (!e.target.matches?.('#cp-method, #cp-counter, #cp-rules')) return;
  const box = q('cp-confirmed'); if (!box?.checked || !box.dataset.agreed) return;   // only terms the client had already agreed
  box.checked = false; delete box.dataset.agreed;
  showToast('Terms changed: tick "client agreed" again once they accept – पुन्हा संमती घ्या');
});

function closeModals() {
  return closeOverlay();
}

// In-app replacement for confirm(): resolves to the chosen action's value, or null on Cancel / Back.
// An action with `run` calls it inside the tap itself (Android allows some things, like the share menu,
// only directly from a tap) and resolves to what it returns.
// `cancel: null` leaves out the Cancel button (the actions then include the safe choice; Back / Escape still give null).
function askSheet({ title, message = '', html = '', actions, cancel = 'Cancel – रद्द करा' }) {
  return new Promise(resolve => {
    let result = null;
    q('ask-title').textContent = title;
    q('ask-msg').textContent   = message;
    if (html) q('ask-msg').insertAdjacentHTML('beforeend', html);   // built by the caller with esc()
    const box = q('ask-actions');
    box.innerHTML = '';
    [...actions, ...(cancel ? [{ label: cancel, value: null, style: 'btn-ghost' }] : [])].forEach(a => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.style || 'btn-primary');
      b.textContent = a.label;
      b.addEventListener('click', () => { result = a.run ? a.run() : a.value; closeOverlay(); });
      box.appendChild(b);
    });
    openSheet('ask-modal', () => resolve(result));
  });
}

function populateSelect(id, options, selected = '') {
  q(id).innerHTML = options.map(o =>
    typeof o === 'string'
      ? `<option value="${esc(o)}"${o === selected ? ' selected' : ''}>${esc(o)}</option>`
      : `<option value="${esc(o.v)}"${o.v === selected ? ' selected' : ''}>${esc(o.l)}</option>`
  ).join('');
}

/* Field errors: each message is tied to its field (aria-invalid + aria-describedby, so a screen reader reads it with
   the field), the first one in the form gets focus, and a message goes away as soon as its field is edited. The rules
   themselves stay in each save function. A message slot written into the page (e.g. #me-slabs-err) is filled and
   hidden again rather than created and removed. */
const shownErrors = [];   // { box: element whose edits clear it, only: which fields in it count (data-ctrl), ctrl: the field, msg: the message element, made }
// A message slot names its own fields (data-ctrl): the first of them without a usable value (empty, 0 or less) is the
// one to fix — e.g. the menu price slot points at the rate boxes, never at the valid 'From guests' box beside them.
const errCtrl = el => {
  if (el.matches('input, select, textarea')) return el;
  const box = el.closest('.field') || el;
  if (el.dataset.ctrl) { const c = [...box.querySelectorAll(el.dataset.ctrl)]; return c.find(x => !(Number(x.value) > 0)) || c[0]; }
  const all = [...box.querySelectorAll('input:not([type=hidden]), select, textarea')];
  return all.find(c => !c.value) || all[0];
};
function linkDescribedBy(el, id, on) {
  const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(x => x && x !== id);
  if (on) ids.push(id);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby');
}
function dropFieldError(e) {
  if (e.made) e.msg.remove(); else { e.msg.hidden = true; e.msg.textContent = ''; }
  if (e.ctrl) { e.ctrl.classList.remove('error'); e.ctrl.removeAttribute('aria-invalid'); linkDescribedBy(e.ctrl, e.msg.id, false); }
}
function clearFieldErrors() {
  shownErrors.splice(0).forEach(dropFieldError);
  document.querySelectorAll('.field-error:not([id$="-err"])').forEach(el => el.remove());   // any left by an older build's render
  document.querySelectorAll('.field .error').forEach(el => el.classList.remove('error'));
}

function showFieldErrors(errors) {
  clearFieldErrors();
  for (const [field, msg] of Object.entries(errors)) {
    if (!msg) continue;
    const inp = document.getElementById(field) || document.querySelector(`[name="${field}"]`);
    if (!inp) continue;
    let err, made = false;
    if (inp.matches('.field-error')) { err = inp; err.hidden = false; }
    else {
      err = document.createElement('div'); made = true;
      err.className = 'field-error'; err.id = `${inp.id || field}-error`;
      inp.parentNode.appendChild(err);
    }
    err.textContent = msg;
    const ctrl = errCtrl(inp);
    if (ctrl) { ctrl.classList.add('error'); ctrl.setAttribute('aria-invalid', 'true'); linkDescribedBy(ctrl, err.id, true); }
    shownErrors.push({ box: made ? inp : (inp.closest('.field') || inp), only: made ? '' : (inp.dataset.ctrl || ''), ctrl, msg: err, made });
  }
  // the first error in the form's order, not the order the rules ran in
  const first = shownErrors.filter(e => e.ctrl?.isConnected)
    .sort((a, b) => a.ctrl.compareDocumentPosition(b.ctrl) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)[0];
  if (first) first.ctrl.focus({ preventScroll: true });
  (first?.msg || shownErrors[0]?.msg)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  syncRequired();
}
// Editing a field takes its message away (the rules run again on the next save). A slot that names its fields
// (data-ctrl) goes away only when one of those is edited: changing 'From guests' leaves a price of 0 marked.
function onFieldEdited(e) {
  for (let i = shownErrors.length - 1; i >= 0; i--) {
    const err = shownErrors[i];
    const inBox = err.box === e.target || err.box.contains(e.target);
    if (inBox && (!err.only || e.target.matches?.(err.only))) { dropFieldError(err); shownErrors.splice(i, 1); }
  }
}

/* Required fields for assistive technology: a label marked with * makes its field aria-required (the * itself is
   hidden from screen readers), and the fields that are required only in some cases follow the same conditions the
   save functions check. */
const REQUIRED_WHEN = [
  ['#ma-by, #count-n, #st-amt, #st-reason', () => true],
  ['#ma-who', () => qv('ma-by') === 'verbal'],
  ['#vpay-notes', () => q('vpay-kind').dataset.value === 'credit'],
  ['#ev-out-ven', () => q('ev-handling').dataset.value === 'out'],
  ['#ord-notes', () => orderBelowMinimum(D.events.find(e => e.id === curRef))],
  ['#cp-method', () => q('cp-confirmed').checked],
  ['#count-note', () => { const ev = D.events.find(e => e.id === curRef); return !!ev && guestCountStatus(ev, countMeal).counted != null; }],
  ['#ev-guests', () => eventNeedsGuests() && !evMeals().length],
  ['#ev-g-meals input', () => eventNeedsGuests() && !!evMeals().length && !(Number(qv('ev-guests')) >= 1)]
];
function eventNeedsGuests() { const date = qv('ev-date'); return !qv('ev-id') || !date || date >= today(); }
function syncRequired() {
  const want = new Map();
  document.querySelectorAll('label .req').forEach(star => {
    star.setAttribute('aria-hidden', 'true');
    const ctrl = star.closest('label').control;
    if (ctrl) want.set(ctrl, true);
  });
  for (const [sel, when] of REQUIRED_WHEN) {
    let on = false;
    try { on = !!when(); } catch { continue; }   // that sheet is not in the page
    document.querySelectorAll(sel).forEach(el => want.set(el, on));
  }
  document.querySelectorAll('[aria-required]').forEach(el => { if (!want.get(el)) el.removeAttribute('aria-required'); });
  want.forEach((on, el) => { if (on) el.setAttribute('aria-required', 'true'); });
}
let requiredQueued = false;
function queueSyncRequired() {
  if (requiredQueued || !overlays.length) return;
  requiredQueued = true;
  setTimeout(() => { requiredQueued = false; syncRequired(); });   // after the sheet's own handlers have run
}
document.addEventListener('input', e => { onFieldEdited(e); queueSyncRequired(); }, true);
document.addEventListener('change', e => { onFieldEdited(e); queueSyncRequired(); }, true);
document.addEventListener('click', queueSyncRequired, true);

/* 5.6.2 (owner): event pickers for expenses, expense filters, shared bills and vendor payments say where and when
   ("Sample Hall, Vashi · 12 Dec 2026"), the way the owner thinks of a function. Presentation only: the option value is
   still the event's ID, and the order (newest first) is unchanged.
   - The locality is added unless the venue already says it; a long venue drops the locality to stay readable.
   - Two events at the same venue on the same day add their start time when it tells them apart, else their name.
   - No venue recorded: the event name and date, as before. */
const placeOf = (e, full = false) => {
  // 6.6.1 (owner): a comma typed at the end of the venue or area no longer doubles up ("Jawahar Nagar,, Goregaon")
  const tidy = v => String(v || '').trim().replace(/[\s,]+$/, ''), venue = tidy(e?.venue), loc = tidy(e?.locality);
  if (!venue) return loc;
  return loc && !venue.toLocaleLowerCase().includes(loc.toLocaleLowerCase()) && (full || venue.length + loc.length <= 40) ? `${venue}, ${loc}` : venue;
};
// The same words in WhatsApp messages (5.6.2, owner): "Sample Lawns, Vashi · 12 Dec 2026". Vendors never get the
// client's or event's name; clients see their event's name followed by this.
const evWhere = e => [placeOf(e, true), fmtDate(e.date)].filter(Boolean).join(' · ');
const firstTime = e => (e.services || []).map(s => s.time).filter(Boolean).sort()[0] || e.time || '';
function eventOptions() {
  const evs = [...D.events].sort((a, b) => b.date.localeCompare(a.date));
  return evs.map(e => {
    const place = placeOf(e);
    if (!place) return { v: e.id, l: `${e.name} · ${fmtDate(e.date)}` };
    // 6.8.5: the event's name always, so two events at one hall are told apart; its time when even the name is the same
    const t = firstTime(e), twin = evs.some(x => x !== e && x.date === e.date && x.name === e.name && placeOf(x) === place);
    return { v: e.id, l: `${place} · ${fmtDate(e.date)} · ${e.name}${twin && t ? ` · ${fmtTime(t)}` : ''}` };
  });
}

/* ── EVENT SHEET ─────────────────────────────────── */
function openEvModal(id) {
  const ev = id ? D.events.find(e => e.id === id) : null;
  formBase.ev = snapshot(ev);
  billAutoOk = !ev; billTyped = false;
  q('ev-id').value      = ev?.id      || '';
  q('ev-name').value    = ev?.name    || '';
  q('ev-date').value    = ev?.date    || '';
  q('ev-venue').value   = ev?.venue   || '';
  q('ev-billing').value = ev?.billing || '';
  q('ev-mobile').value  = ev?.mobile  || '';
  q('ev-guests').value  = ev?.guests  || '';
  q('ev-budget').value  = ev?.budget  || '';
  q('ev-notes').value   = ev?.notes   || '';
  // A type not in today's list (older or custom) stays selectable, so editing never changes it
  populateSelect('ev-type', ev?.type && !EVENT_TYPES.includes(ev.type) ? [...EVENT_TYPES, ev.type] : EVENT_TYPES, ev?.type || '');
  q('ev-type-other').value = ev?.typeOther || '';
  populateSelect('ev-vtype', [{ v: '', l: 'Not set – निवडलेले नाही' }, ...VENUE_TYPES.map(t => ({ v: t.id, l: `${t.en} – ${t.mr}` }))], ev?.venueType || '');
  q('ev-vtype-other').value = ev?.venueTypeOther || '';
  q('ev-locality').value = ev?.locality || '';
  fillLogistics(ev?.logistics || {});
  q('ev-logi').open = !!(ev?.logistics && Object.keys(ev.logistics).length);
  syncEvTypeFields(); updateVenueHint();
  setEvMeals(ev?.meals || []);
  mpAuto = '';
  renderMealPlan(ev?.mealPlan || {});
  q('ev-mp').open = !!(ev?.mealPlan && Object.keys(ev.mealPlan).length);
  const menuOpts = leaf => allMenus().filter(m => !!m.leaf === leaf || m.id === ev?.menu && !!m.leaf === leaf).map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
  q('ev-menu').innerHTML = '<option value="">No package – पॅकेज नाही</option>'
    + `<optgroup label="Buffet – बुफे">${menuOpts(false)}</optgroup><optgroup label="Banana leaf – केळीचे पान">${menuOpts(true)}</optgroup>`;
  q('ev-menu').value = menuById(ev?.menu) ? ev.menu : '';
  evAuto = { bill: '', budget: '' };
  updateMenuHint();
  // Advance only when booking; later payments go through the event's "Payments received"
  q('ev-adv-field').hidden = !!ev;
  fillOutVendors(ev?.outVenId || '');
  q('ev-out-charge').value = '';
  q('ev-out-charge-field').hidden = !!ev;   // their bill is an expense once saved; edit it there
  setEvHandling(ev?.outsourced ? 'out' : 'own');
  q('ev-adv').value = '';
  populateSelect('ev-adv-mode', PAY_MODES, '');
  q('ev-mtitle').textContent = ev ? 'Edit event – संपादित करा' : 'New event – नवीन कार्यक्रम';
  clearFieldErrors();
  // A new or edited event that was changed asks before it is dismissed unsaved (not while its save is being written:
  // that save closes the sheet itself)
  const opened = sheetState('ev-modal');
  openSheet('ev-modal', null, () => !activeSaves.has('event') && sheetState('ev-modal') !== opened);
}

// Event page: client payment schedule (due now vs outstanding vs overdue)
const PAY_STATE = { paid: ['Paid', 'भरले', 'pos'], due: ['Due now', 'आता देय', 'due'], overdue: ['Overdue', 'थकीत', 'neg'], upcoming: ['Upcoming', 'आगामी', ''] };
function whenText(r) {
  if (r.when === 'booking') return tr('On booking', 'बुकिंगला');
  return fmtDate(r.dueDate) + (r.when === 'before' ? tr(' · before event', ' · आधी') : r.when === 'after' && !r.unscheduled ? tr(' · after event', ' · नंतर') : '');
}
function scheduleBlock(ev) {
  const s = paymentSchedule(ev, D.cPays);
  if (s.paused) return `<div id="pay-schedule" style="margin-top:var(--s4);padding-top:var(--s4);border-top:1px solid var(--line)">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:var(--s2)">
      <span class="meta" id="pay-paused">${tr(`Payment plan paused until the bill is set (${(ev.payPlan || []).length} milestone${(ev.payPlan || []).length > 1 ? 's' : ''} kept)`, 'बिल ठरेपर्यंत हप्ते थांबवले')}</span>
      <button type="button" class="btn-sm" data-action="plan-edit">${icon('pencil', 16)}${tr('Edit', 'बदला')}</button></div></div>`;
  if (!s.scheduled) return '';   // its button sits in the event's action row
  return `<div id="pay-schedule" style="margin-top:var(--s4);padding-top:var(--s4);border-top:1px solid var(--line)">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:var(--s2)">
      <span class="label">${tr(`Due now ${fmtCurrency(s.dueNow)}`, `आता देय ${fmtCurrency(s.dueNow)}`)}${s.overdue > 0 ? ` · <span class="neg">${tr(`overdue ${fmtCurrency(s.overdue)}`, `थकीत ${fmtCurrency(s.overdue)}`)}</span>` : ''}</span>
      <button type="button" class="btn-sm" data-action="plan-edit">${icon('pencil', 16)}${tr('Edit', 'बदला')}</button></div>
    ${s.rows.map(r => `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:var(--s2);margin-top:6px">
      <div class="meta" style="min-width:0"><span data-nl>${esc(r.label || (r.unscheduled ? 'Balance' : 'Milestone'))}</span> · ${whenText(r)}${r.fixed ? ` · <span class="pay-fixed">${tr('kept as paid', 'भरल्याप्रमाणे')}</span>` : ''}</div>
      <div style="white-space:nowrap"><span class="amt-sm">${fmtCurrency(r.amount)}</span> <span class="chip ${PAY_STATE[r.state][2]}">${(rest => tr(PAY_STATE[r.state][0] + rest, PAY_STATE[r.state][1] + rest))(r.paid > 0 && r.rest > 0 ? ` · ${fmtCurrency(r.rest)}` : '')}</span></div></div>`).join('')}
    ${s.overScheduled > 0 ? `<div class="meta due" style="margin-top:6px">${tr(`The schedule adds up to ${fmtCurrency(s.overScheduled)} more than the bill`, `हप्ते बिलापेक्षा ${fmtCurrency(s.overScheduled)} जास्त`)}</div>` : ''}
  </div>`;
}

let planDraft = [];
function openPlanModal() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  if (!billSet(ev) && !(ev.payPlan || []).length) { showToast('Set the event\u2019s total bill first: a payment plan divides the bill. – आधी बिल भरा', 'error'); return; }
  planDraft = (ev.payPlan || []).map(m => ({ ...m }));
  if (!planDraft.length) planDraft = [{ id: uid('PM'), label: 'Advance', when: 'booking', amt: '' }];
  renderPlanRows();
  openSheet('plan-modal');
}
function renderPlanRows() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const whenOpts = [['booking', 'On booking – बुकिंगला'], ['date', 'On a date – तारखेला'], ['before', 'Days before event – आधी'], ['after', 'Days after event – नंतर']];
  q('plan-rows').innerHTML = planDraft.map((m, i) => `<div data-pm="${i}" style="display:flex;flex-direction:column;gap:var(--s2);padding:var(--s3) 0;border-bottom:1px solid var(--line)">
    <div style="display:flex;gap:var(--s2);align-items:center"><div class="field" style="flex:1;min-width:0;margin:0"><input type="text" data-k="label" aria-label="Milestone name" value="${esc(m.label || '')}" placeholder="e.g. Second payment"></div>
      <button type="button" class="icon-btn" data-pm-del="${i}" aria-label="Remove milestone">${icon('x', 16)}</button></div>
    <div class="f2" style="margin:0"><div class="field" style="margin:0"><label for="pm-amt-${i}">${planUnit(m) === 'pct' ? tr('% of the bill', 'बिलाचे %') : tr('Amount ₹', 'रक्कम ₹')}</label>
        <div style="display:flex;gap:var(--s1)"><input type="text" id="pm-amt-${i}" data-k="amt" inputmode="decimal" style="flex:1;min-width:0" value="${esc(planAmtText(m))}" placeholder="${planUnit(m) === 'pct' ? 'e.g. 25' : 'e.g. 50000'}">
        <select data-k="unit" aria-label="Rupees or percent of the bill" style="width:auto;flex:none"><option value="amt"${planUnit(m) === 'amt' ? ' selected' : ''}>₹</option><option value="pct"${planUnit(m) === 'pct' ? ' selected' : ''}>%</option></select></div></div>
      <div class="field" style="margin:0"><label for="pm-when-${i}">${tr('When', 'केव्हा')}</label><select id="pm-when-${i}" data-k="when">${whenOpts.map(([v, l]) => `<option value="${v}"${m.when === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div>
    ${m.when === 'date' ? `<div class="field" style="margin:0"><label for="pm-date-${i}">${tr('Due date – tap to pick', 'देय तारीख')}</label><input type="date" id="pm-date-${i}" data-k="date" value="${esc(m.date || '')}"></div>` : ['before', 'after'].includes(m.when) ? `<div class="field" style="margin:0"><label for="pm-days-${i}">${m.when === 'before' ? tr('Days before the event', 'कार्यक्रमाच्या किती दिवस आधी') : tr('Days after the event', 'कार्यक्रमानंतर किती दिवस')}</label><input type="number" id="pm-days-${i}" data-k="days" min="0" inputmode="numeric" placeholder="e.g. 7" value="${m.days ?? ''}"></div>` : ''}
  </div>`).join('');
  updatePlanSum();
}
/* A milestone is in rupees or a % of the bill, chosen beside the amount (phone number keyboards have no % key).
   Typing "25%" still works. What was typed is kept as it is across re-renders (changing "when" or the unit). */
const planUnit = m => m.unit || (m.pct != null ? 'pct' : 'amt');
// A typed amount: "25%" chooses % for this row and is kept as 25 with the unit stored, so no later re-render, row
// added or removed, or due-date change can turn 25% into ₹25. Only the ₹ / % choice itself changes the unit.
function setPlanAmt(m, value, row) {
  const v = String(value ?? '');
  if (/%\s*$/.test(v)) { m.unit = 'pct'; const sel = row?.querySelector('[data-k="unit"]'); if (sel) sel.value = 'pct'; }
  else if (!m.unit) m.unit = planUnit(m);
  m.amtRaw = v.replace(/%\s*$/, '');
}
const planAmtText = m => String(m.amtRaw ?? (m.pct != null ? m.pct : m.amt ?? '')).replace(/%\s*$/, '');
function readPlanRow(m) {
  const raw = planAmtText(m).trim();
  const out = { id: m.id, label: (m.label || '').trim(), when: m.when };
  if (planUnit(m) === 'pct') out.pct = raw === '' ? NaN : Number(raw); else out.amt = raw === '' ? NaN : Number(raw);
  if (m.when === 'date') out.date = m.date || '';
  if (['before', 'after'].includes(m.when)) out.days = m.days === '' || m.days == null ? NaN : Math.floor(Number(m.days));
  if (out.pct != null && m.fixedAmt != null && Number(m.pct) === out.pct) out.fixedAmt = m.fixedAmt;   // paid at the old bill: kept while its % is unchanged
  if (!out.label) delete out.label;
  return out;
}
function updatePlanSum() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const rows = planDraft.map(readPlanRow);
  const total = rows.reduce((s, r) => s + (r.fixedAmt != null ? toPaise(r.fixedAmt) : r.pct != null ? Math.round(toPaise(clientDue(ev)) * (r.pct || 0) / 100) : toPaise(r.amt || 0)), 0) / 100;
  // 6.8.5: the instalments divide what the client pays (GST included), as the schedule on the event does; money already in is said
  const due = clientDue(ev), diff = money(due - total), got = money(D.cPays.filter(x => x.evId === ev.id).reduce((s, x) => s + x.amt, 0));
  q('plan-sum').textContent = `Bill ${fmtCurrency(due)}${ev.gst?.amount && billSet(ev) ? ' with GST' : ''} · scheduled ${fmtCurrency(total)}` + (diff > 0 ? ` · ${fmtCurrency(diff)} left as balance after the event` : diff < 0 ? ` · ${fmtCurrency(-diff)} more than the bill` : ' · all of the bill') + (got > 0 ? ` · ${fmtCurrency(got)} already received` : '');
}
async function savePlan() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const rows = planDraft.map(readPlanRow).filter(r => !(Number.isNaN(r.pct ?? r.amt) && !r.label));
  for (const r of rows) {
    const bad = r.pct != null ? !(r.pct > 0 && r.pct <= 100) : !(r.amt > 0) || Math.abs(r.amt * 100 - Math.round(r.amt * 100)) > .001;
    if (bad || (r.when === 'date' && !r.date) || (['before', 'after'].includes(r.when) && !(r.days >= 0))) {
      showToast('Each milestone needs an amount (₹ or % of the bill) and when it is due – रक्कम व तारीख लिहा', 'error'); return;
    }
  }
  // Bill not set: the paused plan can only be removed; milestones wait for the bill
  if (!billSet(ev) && rows.length) { showToast('Set the bill before changing the plan. To remove it, clear every milestone and save. – आधी बिल भरा', 'error'); return; }
  const total = rows.reduce((s, r) => s + (r.fixedAmt != null ? toPaise(r.fixedAmt) : r.pct != null ? Math.round(toPaise(clientDue(ev)) * r.pct / 100) : toPaise(r.amt)), 0);
  // With a milestone kept as paid, open % milestones give up any excess (as the schedule shows); only fixed amounts can be too much
  const firm = rows.reduce((s, r) => s + (r.fixedAmt != null ? toPaise(r.fixedAmt) : r.pct != null ? 0 : toPaise(r.amt)), 0);
  if (rows.some(r => r.fixedAmt != null) ? firm > toPaise(clientDue(ev)) : total > toPaise(clientDue(ev))) { showToast('The schedule is more than the bill – हप्ते बिलापेक्षा जास्त', 'error'); return; }
  try { await patchEvent(ev.id, { payPlan: rows }, rows.length ? [] : ['payPlan']); } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  closeModals(); refreshCurrent();
  showToast(rows.length ? 'Payment schedule saved – हप्ते जतन' : 'Payment schedule removed – हप्ते काढले');
}

// Event page: the bill by meal; the bill itself stays the one commercial amount
// Meals as a small table: meal (and its menu) · guests × rate · amount, then the total
function mealTable(t) {
  return `<div class="meal-table">${t.lines.map(l => `<div class="mt-row"${l.svc ? ` data-repeat="${esc(l.svc)}"` : ''}><span class="mt-meal">${l.label ? esc(l.label) : MEALS[l.meal]}${l.menu && menuById(l.menu) ? `<small>${esc(menuById(l.menu).name)}</small>` : ''}</span>
      <span class="mt-calc">${l.guests} × ${fmtCurrency(l.rate)}</span><span class="mt-amt">${fmtCurrency(l.total)}</span></div>`).join('')}
    ${t.lines.length > 1 ? `<div class="mt-row mt-total"><span class="mt-meal">${tr('Meals total', 'एकूण')}</span><span class="mt-calc"></span><span class="mt-amt">${fmtCurrency(t.total)}</span></div>` : ''}</div>`;
}
// The bill next to what it is made of: each priced meal, then the client extras (6.2.0); a bill that differs is pointed out
/* 6.2.2: where the bill came from (owner: "remember it"), under the amount. A calculated bill that no longer adds up
   (e.g. approved plates were added) is pointed out below it instead. */
function billFromText(ev) {
  const qt = ev.billFrom === 'quote' ? acceptedQuote(ev) : null;
  const txt = ev.billFrom === 'calc' ? tr('Calculated: meals + extras', 'जेवण + अतिरिक्त यावरून') : ev.billFrom === 'agreed' ? tr('Agreed with the client', 'ग्राहकाशी ठरलेले')
    : ev.billFrom === 'quote' ? tr(`From accepted quote${qt ? ` v${qt.v}` : ''}`, 'मान्य कोटेशनवरून') : '';
  return txt ? `<div class="meta" data-bill-from="${esc(ev.billFrom)}">${txt}</div>` : '';
}
// The meal plan's lines plus each priced repeated meal (6.2.2), as the event page's table shows them
function mealLines(ev) {
  const t = mealPlanTotal(ev.mealPlan || {}), all = eventServices(ev).services;
  const reps = repeatServices(ev).map(s => ({ meal: s.meal, svc: s.id, label: svcLabel(ev, s, all), guests: Number(s.guests), rate: Number(s.rate), total: Number(s.guests) * toPaise(s.rate) / 100, ...(s.template?.id ? { menu: s.template.id } : {}) }));
  return { lines: [...t.lines, ...reps], total: (t.totalPaise + repeatTotalP(ev)) / 100 };
}
// 6.8.5: a bill that no longer matches its meals and extras can take their sum in one step, asked first. Never on an
// accepted quote (a changed quote does that) or a reconciled event.
const canMatchBill = (ev, totalP) => totalP > 0 && billSet(ev) && !ev.recon && ev.billFrom !== 'quote' && !(ev.quotes || []).some(x => x.status === 'accepted');
async function matchBill() {
  const ev = D.events.find(e => e.id === curRef); if (!ev) return;
  const to = billParts(ev).totalP / 100; if (!canMatchBill(ev, toPaise(to)) || toPaise(ev.billing) === toPaise(to)) return;
  const gst = gstForBill(ev, to);
  if (!await askSheet({ title: 'Change the bill? – बिल बदलायचे?', message: `Bill ${fmtCurrency(ev.billing)} → ${fmtCurrency(to)} (meals + extras).${gstText(gst)}`,
    actions: [{ label: 'Yes, change it – हो', value: true, style: 'btn-primary' }] })) return;
  try { await patchEvent(ev.id, { billing: to, billFrom: 'calc', billChanges: [...(ev.billChanges || []), { at: new Date().toISOString(), from: Number(ev.billing) || 0, to, reason: 'Matched to meals + extras' }], ...gst }); }
  catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  refreshCurrent(); showToast(`Bill now ${fmtCurrency(to)} – बिल बदलले`);
}
function mealPlanLine(ev) {
  const t = mealLines(ev), parts = billParts(ev), xs = (ev.extras || []).filter(x => x.charge !== 'included');
  if (!t.lines.length && !xs.length) return '';
  const diff = toPaise(ev.billing) - parts.totalP;
  const extrasRow = xs.length ? `<div class="mt-row" data-extras-total><span class="mt-meal">${tr(`Extras (${xs.length})`, `अतिरिक्त (${xs.length})`)}</span><span class="mt-calc"></span><span class="mt-amt">${fmtCurrency(parts.extrasP / 100)}</span></div>`
    + (t.lines.length ? `<div class="mt-row mt-total"><span class="mt-meal">${tr('Meals + extras', 'जेवण + अतिरिक्त')}</span><span class="mt-calc"></span><span class="mt-amt">${fmtCurrency(parts.totalP / 100)}</span></div>` : '') : '';
  const table = t.lines.length ? mealTable(t).replace(/<\/div>$/, `${extrasRow}</div>`) : `<div class="meal-table">${extrasRow}</div>`;
  const what = xs.length ? tr('meals + extras', 'जेवण + अतिरिक्त') : tr('the meal prices (extras or a discount?)', 'जेवणाच्या दरांपेक्षा');
  return `<div id="meal-plan" data-nl style="margin-top:var(--s3)">${table}
    ${diff ? `<div class="meta due" style="margin-top:6px">${tr(`Bill is ${fmtCurrency(Math.abs(diff) / 100)} ${diff > 0 ? 'more' : 'less'} than ${what}`, `बिल ${what} पेक्षा ${fmtCurrency(Math.abs(diff) / 100)} ${diff > 0 ? 'जास्त' : 'कमी'}`)}</div>${canMatchBill(ev, parts.totalP) ? `<button type="button" class="btn-sm" style="margin-top:6px" data-action="bill-match">${tr(`Make the bill ${fmtCurrency(parts.totalP / 100)}`, `बिल ${fmtCurrency(parts.totalP / 100)} करा`)}</button>` : ''}` : ''}</div>`;
}

/* ── Price by meal in the event form (spec §6.4) ── */
let mpAuto = '';
// Opening an existing event never changes its bill: prices fill an empty bill only after a pricing change in this
// sheet (meals, guests, menu or rate). A new event fills it as before (Codex P2 on c00549c).
let billAutoOk = true;
let billTyped = false;   // 6.2.2: the bill was typed in this form (an agreed figure), not filled from the meals
const pricing = fn => e => { billAutoOk = true; fn(e); };   // the bill value last filled from the meal total, so a typed bill is never overwritten
function readMealPlan() {
  const plan = {};
  for (const m of MEAL_ORDER) {
    const gIn = document.querySelector(`#ev-g-meals [data-gm="${m}"]`), row = document.querySelector(`#ev-mp-rows [data-mp="${m}"]`);
    if (!gIn && !row) continue;
    const g = gIn?.value || '', r = row?.querySelector('[data-k="rate"]').value || '', mn = row?.querySelector('[data-k="menu"]').value || '';
    if (g || r || mn) plan[m] = { guests: g === '' ? 0 : Math.max(0, Math.floor(Number(g))), rate: r === '' ? 0 : Number(r), ...(mn ? { menu: mn } : {}) };
  }
  return plan;
}

// A meal's menu choices: menus marked for that meal first, then general ones, then the rest (a hidden menu already chosen stays)
function mealMenuOptions(meal, sel) {
  const g = menusForMeal(meal), opt = x => `<option value="${esc(x.id)}"${x.id === sel ? ' selected' : ''}>${esc(x.name)}</option>`;
  const kept = sel && !allMenus().some(x => x.id === sel) && menuById(sel) ? opt(menuById(sel)) : '';
  return kept + (g.suited.length ? `<optgroup label="For ${MEALS[meal]}">${g.suited.map(opt).join('')}</optgroup>` : '')
    + (g.general.length ? `<optgroup label="${g.suited.length ? 'Any meal' : 'Menus'}">${g.general.map(opt).join('')}</optgroup>` : '')
    + (g.other.length ? `<optgroup label="Other meals">${g.other.map(opt).join('')}</optgroup>` : '');
}
function renderMealPlan(values) {
  const meals = MEAL_ORDER.filter(m => evMeals().includes(m));
  q('ev-mp').hidden = !meals.length;
  q('ev-menu').closest('.field').hidden = !!meals.length;   // with meals, each meal has its own menu
  if (meals.length) q('ev-menu-hint').hidden = true;
  // Guests: with meals, one required box per meal (an older event's guest number is only a hint: saving unchanged adds
  // nothing); else one box
  const hint = meals.length ? Number(qv('ev-guests')) || '' : '';
  q('ev-guests').hidden = !!meals.length;
  q('ev-g-lbl').htmlFor = meals.length ? `ev-mp-${meals[0]}-g` : 'ev-guests';
  q('ev-g-meals').innerHTML = meals.map(m => `<div class="g-meal"><label for="ev-mp-${m}-g">${MEALS[m]}</label>
    <input type="number" id="ev-mp-${m}-g" data-gm="${m}" min="1" inputmode="numeric" placeholder="${hint ? esc(String(hint)) : 'Guests'}" value="${values[m]?.guests || ''}"></div>`).join('');
  // Menu and rate per meal (optional; a day can have breakfast, lunch, high tea, dinner, late night)
  q('ev-mp-rows').innerHTML = `<div class="q-head mp-head" aria-hidden="true"><span>${tr('Meal · menu', 'जेवण · मेनू')}</span><span>${tr('₹ / plate', '₹ / ताट')}</span></div>`
    + meals.map(m => `<div class="mp-row" data-mp="${m}"><div class="mp-name">${MEALS[m]}</div>
    <div class="field" style="margin:0"><select id="ev-mp-${m}-m" data-k="menu" aria-label="${MEALS[m]} menu"><option value="">No menu – मेनू नाही</option>${mealMenuOptions(m, values[m]?.menu)}</select></div>
    <div class="field" style="margin:0"><input type="number" id="ev-mp-${m}-r" data-k="rate" min="0" inputmode="decimal" aria-label="${MEALS[m]} rate per plate" placeholder="0" value="${values[m]?.rate || ''}"></div></div>`).join('');
  updateMealPlan();
}
// The event's main menu (used for costing comparisons): the menu of its biggest priced meal
function mainMealMenu() {
  const plan = mealPlanFields(MEAL_ORDER.filter(m => evMeals().includes(m)));
  const best = Object.entries(plan).filter(([, v]) => v.menu).sort((a, b) => b[1].guests * b[1].rate - a[1].guests * a[1].rate)[0];
  return best ? best[1].menu : '';
}
// Meals still ticked with their guests are kept (a rate is optional: 0 until priced; only priced meals add to the bill)
function mealPlanFields(meals) {
  const plan = readMealPlan(), out = {};
  for (const m of meals) if (plan[m]?.guests > 0) out[m] = { guests: plan[m].guests, rate: plan[m].rate > 0 ? Math.round(plan[m].rate * 100) / 100 : 0, ...(plan[m].menu ? { menu: plan[m].menu } : {}) };
  return out;
}
// What the event form's meals come to with the event's repeated meals and extras (6.2.2: one calculation everywhere)
function formCalc() {
  const meals = MEAL_ORDER.filter(m => evMeals().includes(m)), base = D.events.find(e => e.id === qv('ev-id'));
  const t = mealPlanTotal(mealPlanFields(meals));
  const rest = base ? billParts({ ...base, meals, mealPlan: mealPlanFields(meals) }) : null;
  return { t, repeatP: rest?.repeatP || 0, extrasP: rest?.extrasP || 0, totalP: t.totalPaise + (rest?.repeatP || 0) + (rest?.extrasP || 0) };
}
function updateMealPlan() {
  const c = formCalc(), t = c.t, full = c.totalP / 100;
  const more = [c.repeatP ? tr(`repeated meals ${fmtCurrency(c.repeatP / 100)}`, `पुन्हा जेवण ${fmtCurrency(c.repeatP / 100)}`) : '', c.extrasP ? tr(`extras ${fmtCurrency(c.extrasP / 100)}`, `अतिरिक्त ${fmtCurrency(c.extrasP / 100)}`) : ''].filter(Boolean);
  q('ev-mp-total').innerHTML = t.lines.length ? mealTable(t) + `<div class="meta" style="margin-top:4px">${more.length ? `${tr('Plus', 'अधिक')} ${more.join(' + ')} = ${fmtCurrency(full)} · ` : ''}${tr('Before tax', 'कराआधी')}</div>` : '';
  // The calculation fills the bill only if the bill is empty or still holds the last filled total
  const bill = q('ev-billing').value;
  if (billAutoOk && full > 0 && (!bill || bill === mpAuto || bill === evAuto.bill)) { q('ev-billing').value = String(full); mpAuto = String(full); evAuto.bill = ''; updateQuote(); }
}

/* ── Venue details in the event form (CD5-VEN-01) ── */
function fillLogistics(values) {
  q('ev-logi-fields').innerHTML = LOGISTICS.map(g => `<div class="field" style="flex:1 1 45%"><label for="ev-logi-${g.id}">${g.en} – ${g.mr}</label>
    <select id="ev-logi-${g.id}" data-logi="${g.id}"><option value="">Unknown – माहीत नाही</option>${g.opts.map(([v, en, mr]) => `<option value="${v}"${values[g.id] === v ? ' selected' : ''}>${en} – ${mr}</option>`).join('')}</select></div>`).join('');
}
function readLogistics() {
  const out = {};
  document.querySelectorAll('#ev-logi-fields [data-logi]').forEach(s => { if (s.value) out[s.dataset.logi] = s.value; });
  return out;
}
function syncEvTypeFields() {
  q('ev-type-other-field').hidden = qv('ev-type') !== 'Other – इतर';
  q('ev-vtype-other-field').hidden = qv('ev-vtype') !== 'other';
}
// Only what the user chose is stored; blanks are left out so older events are not given empty fields
function venueFields() {
  const f = {}, vt = qv('ev-vtype'), logi = readLogistics();
  if (vt) f.venueType = vt;
  if (vt === 'other' && qv('ev-vtype-other')) f.venueTypeOther = qv('ev-vtype-other');
  if (qv('ev-locality')) f.locality = qv('ev-locality');
  if (qv('ev-type') === 'Other – इतर' && qv('ev-type-other')) f.typeOther = qv('ev-type-other');
  if (Object.keys(logi).length) f.logistics = logi;
  return f;
}
function emptyVenueFields() {
  const f = venueFields();
  return ['venueType', 'venueTypeOther', 'locality', 'typeOther', 'logistics'].filter(k => !(k in f));
}
// Repeat venue: offer the last event's details there; the user decides, and past events are never changed
let venueOffer = null;
function updateVenueHint() {
  const hint = q('ev-venue-hint');
  const filled = qv('ev-vtype') || qv('ev-locality') || Object.keys(readLogistics()).length;
  const offer = filled ? null : venueSuggestion(D.events, qv('ev-venue'), qv('ev-id'));
  // Same suggestion already showing: leave it as it is. Re-drawing it here (this runs when the venue box loses
  // focus, i.e. on the way to tapping "Use") would replace the button under the finger and lose the tap.
  if (offer && venueOffer && offer.from === venueOffer.from && !hint.hidden) return;
  venueOffer = offer;
  hint.hidden = !venueOffer;
  if (!venueOffer) { hint.innerHTML = ''; return; }
  const what = [venueTypeLabel(venueOffer), venueOffer.locality, Object.keys(venueOffer.logistics).length ? `${Object.keys(venueOffer.logistics).length} logistics` : ''].filter(Boolean).join(' · ');
  hint.innerHTML = `<span>${tr(`Used before (${fmtDate(venueOffer.date)}): ${esc(what)}`, `आधी वापरले (${fmtDate(venueOffer.date)}): ${esc(what)}`)}</span>
    <button type="button" class="btn-sm" data-action="venue-fill">${tr('Use', 'वापरा')}</button>`;
}
function useVenueOffer() {
  if (!venueOffer) return;
  q('ev-vtype').value = venueOffer.venueType; q('ev-vtype-other').value = venueOffer.venueTypeOther;
  q('ev-locality').value = venueOffer.locality; fillLogistics(venueOffer.logistics);
  q('ev-logi').open = !!Object.keys(venueOffer.logistics).length;
  syncEvTypeFields(); venueOffer = null; q('ev-venue-hint').hidden = true;
}

let expLogi = '';
let expOrder = '', expPurchase = '';
// A bill's purchase link is valid only on the purchase's own event, and never together with an order link
const purchaseOwned = x => !x.order && (D.events.find(e => e.id === x.evId)?.purchases || []).some(p => p.id === x.purchase);

// Values the menu last filled in, so a changed menu or guest count updates them
// but never overwrites a figure typed by hand
let evAuto = { bill: '', budget: '' };

/* Quote helper, from your own events (never the card alone):
   what this menu (or event type) usually costs per plate, the margin at the bill typed,
   the lowest per-plate price for a 30% margin, and what you have actually billed on this menu. */
const TARGET_MARGIN = 30;               // own events: minimum margin
const COMMISSION_MARGIN = [10, 20];     // outsourced (commission) work: usual range
// The plates of the event being edited, counted as eventPlates() counts a saved one
function formPlates() {
  const meals = MEAL_ORDER.filter(m => evMeals().includes(m)), base = D.events.find(e => e.id === qv('ev-id'));
  return eventPlates({ ...base, guests: Number(qv('ev-guests')) || 0, meals, mealPlan: mealPlanFields(meals) });
}
function updateQuote() {
  const box = q('ev-quote');
  const id = qv('ev-id'), menu = menuById(qv('ev-menu')), type = qv('ev-type');
  const guests = Number(qv('ev-guests')) || 0, plates = formPlates(), bill = Number(qv('ev-billing')) || 0;
  if (q('ev-handling').dataset.value === 'out') { box.hidden = true; return; }
  const spent = new Map();
  for (const x of D.expenses) spent.set(x.evId, (spent.get(x.evId) || 0) + x.amt);
  const peers = D.events.filter(e => e.id !== id && !e.outsourced && eventGuests(e) > 0);
  const avg = (list, val) => {
    const g = list.reduce((s, e) => s + eventPlates(e), 0);
    return g ? { n: list.length, perPlate: Math.round(list.reduce((s, e) => s + val(e), 0) / g) } : null;
  };
  const done = reconciledIds(D.events, D.expenses);
  const costed = peers.filter(e => spent.get(e.id) && done.has(e.id));   // reconciled: complete costs only
  const byMenu = menu ? costed.filter(e => e.menu === menu.id) : [];
  const basis = byMenu.length ? menu.name : (type || '').split(' – ')[0];
  const cost = avg(byMenu.length ? byMenu : costed.filter(e => e.type === type), e => spent.get(e.id));
  const billed = menu ? avg(peers.filter(e => e.menu === menu.id && billSet(e)), e => e.billing) : null;
  const lines = [];
  if (cost) {
    lines.push(`${esc(basis)} usually costs you <b>${fmtCurrency(cost.perPlate)}/plate</b> (${cost.n} reconciled event${cost.n > 1 ? 's' : ''})`);
    if (bill && plates) {
      const pp = Math.round(bill / plates), m = Math.round((pp - cost.perPlate) / pp * 100);
      lines.push(`At ${fmtCurrency(pp)}/plate your margin is about <b class="${m < TARGET_MARGIN ? 'due' : 'pos'}">${m}%</b> · minimum ${TARGET_MARGIN}%`);
    }
    const pm = priceForMargin(cost.perPlate, TARGET_MARGIN), pu = priceForMarkup(cost.perPlate, TARGET_MARGIN);
    lines.push(`For a ${TARGET_MARGIN}% margin, quote at least <b>${fmtCurrency(pm)}/plate</b>`);
    lines.push(`<span class="meta">(${TARGET_MARGIN}% markup on cost would be only ${fmtCurrency(pu)}/plate, a ${marginPct(pu, cost.perPlate)}% margin)</span>`);
  }
  if (billed) lines.push(`${menuRate(menu, guests) > 0 ? `Card ${fmtCurrency(menuRate(menu, guests))} · ` : ''}you actually billed <b>${fmtCurrency(billed.perPlate)}/plate</b> on average (${billed.n} event${billed.n > 1 ? 's' : ''})`);
  box.innerHTML = lines.map(l => `<div>${l}</div>`).join('');
  box.hidden = !lines.length;
}

function updateMenuHint() {
  const menu = menuById(qv('ev-menu'));
  const guests = Number(qv('ev-guests')) || 0;
  const hint = q('ev-menu-hint');
  if (!menu) { hint.hidden = true; updateQuote(); return; }
  const rate = menuRate(menu, guests);
  const past = menuCostPerPlate(menu.id, D.events, D.expenses, qv('ev-id'));
  const fill = (id, key, value) => {
    const cur = q(id).value;
    if (value && (!cur || cur === evAuto[key]) && (key !== 'bill' || billAutoOk)) { q(id).value = String(value); evAuto[key] = String(value); }
  };
  if (guests) {
    fill('ev-billing', 'bill', rate * guests);
    if (past) fill('ev-budget', 'budget', past.perPlate * formPlates());
  }
  hint.textContent = `${menu.name} @ ${fmtCurrency(rate)}/plate` + (guests ? ` × ${guests} = ${fmtCurrency(rate * guests)}` : ' · add guests to fill the bill')
    + (past ? ` · usually costs ${fmtCurrency(past.perPlate)}/plate (${past.n} reconciled event${past.n > 1 ? 's' : ''})` : ' · cost per plate shows once an event on this menu is reconciled');
  hint.hidden = false;
  updateQuote();
}

// "Done by" choices for an outsourced event, with "+ New vendor" to add one without leaving the form
function fillOutVendors(selected) {
  populateSelect('ev-out-ven', [{ v: '', l: 'Choose vendor – विक्रेता निवडा' },
    ...D.vendors.filter(v => !isPerson(v)).sort((a, b) => String(a.name).localeCompare(String(b.name))).map(v => ({ v: v.id, l: v.name })),
    { v: '__new', l: '+ New vendor – नवीन विक्रेता' }], selected);
  q('ev-out-ven').dataset.prev = q('ev-out-ven').value;
}

function setEvHandling(h) {
  q('ev-handling').dataset.value = h;
  q('ev-handling').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.h === h)));
  q('ev-out-field').hidden = h !== 'out';
  updateOutHint();
  updateQuote();
}

// Outsourced: what you keep = bill − their charge (or, once saved, − the event's costs)
function updateOutHint() {
  const hint = q('ev-out-hint');
  if (q('ev-handling').dataset.value !== 'out') { hint.hidden = true; return; }
  const bill = Number(qv('ev-billing')) || 0;
  const id = qv('ev-id');
  const cost = id ? D.expenses.filter(x => x.evId === id).reduce((s, x) => s + x.amt, 0) : Number(qv('ev-out-charge')) || 0;
  const pct = bill && cost ? Math.round((bill - cost) / bill * 100) : null;
  hint.innerHTML = pct !== null
    ? `Your commission ${fmtCurrency(bill - cost)} · <b class="${pct < COMMISSION_MARGIN[0] ? 'due' : 'pos'}">${pct}%</b> · target ${COMMISSION_MARGIN[0]}–${COMMISSION_MARGIN[1]}%`
    : 'Bill = what the client pays. Their charge is saved as credit to the vendor. If the client pays them directly, enter your commission as the bill and leave their charge blank.';
  hint.hidden = false;
}

/* Fill a name and number from the phone's contact list (Contact Picker API, Android Chrome).
   Only the contact chosen is shared with the app. The name fills an empty name field only. */
const canPickContact = 'contacts' in navigator && 'ContactsManager' in window;
function cleanPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}
async function pickContact(nameId, phoneId) {
  let picked;
  try { [picked] = await navigator.contacts.select(['name', 'tel'], { multiple: false }); }
  catch { showToast('Could not open contacts – संपर्क उघडता आले नाहीत', 'error'); return; }
  if (!picked) return;
  const numbers = [...new Set((picked.tel || []).map(cleanPhone).filter(Boolean))];
  const phone = numbers.length > 1
    ? await askSheet({ title: 'Which number? – कोणता नंबर?', actions: numbers.map(n => ({ label: n, value: n, style: 'btn-secondary' })) })
    : numbers[0];
  if (phone) { q(phoneId).value = phone; q(phoneId).dispatchEvent(new Event('input')); }
  const name = (picked.name || [])[0];
  if (name && !qv(nameId)) q(nameId).value = name;
}

async function saveEvent() {
  const data = {
    name:    qv('ev-name'),
    date:    qv('ev-date'),
    venue:   qv('ev-venue'),
    billing: qv('ev-billing') === '' ? '' : Number(qv('ev-billing')),   // empty: not set yet (stored as 0); a typed 0 is refused
    mobile:  qv('ev-mobile'),
    budget: qf('ev-budget'),
    guests: qf('ev-guests')
  };
  const id = qv('ev-id');
  // Guests are registered first: required (per meal when meals are chosen) for a new or upcoming event; a past event
  // can still be corrected without them
  const chosen = MEAL_ORDER.filter(m => evMeals().includes(m)), guestErrs = {}, needGuests = !id || !data.date || data.date >= today();
  if (chosen.length) {
    // an event that already has a guest number (used for each meal) is not blocked; a new one needs each meal's guests
    if (needGuests && !(Number(qv('ev-guests')) >= 1)) for (const m of chosen) { const v = Number(qv(`ev-mp-${m}-g`)); if (!(Number.isInteger(v) && v >= 1)) guestErrs[`mp-${m}-g`] = `${MEALS[m]}: guests – पाहुणे आवश्यक`; }
  }
  const adv = id || !qv('ev-adv') ? '' : qf('ev-adv');   // optional: blank means no advance
  const { valid: rulesOk, errors } = validate({ ...EVENT_RULES, adv: { numeric: true, min: 1, minMsg: 'Advance must be > 0' } }, { ...data, adv });
  if (needGuests && !chosen.length && !errors.guests && !(Number(data.guests) >= 1)) errors.guests = 'Guests – पाहुण्यांची संख्या आवश्यक';
  Object.assign(errors, guestErrs);
  const valid = rulesOk && !errors.guests && !Object.keys(guestErrs).length;
  if (!errors.adv && !errors.billing && adv !== '' && Number(data.billing) > 0 && Number(adv) > Number(data.billing)) errors.adv = 'Advance is more than the total bill – अॅडव्हान्स बिलापेक्षा जास्त';
  // Rule keys are field names; the inputs are ev-<name>
  const out = q('ev-handling').dataset.value === 'out';
  const outVenId = out ? qv('ev-out-ven') : '';
  const charge = out && !id && qv('ev-out-charge') ? qf('ev-out-charge') : '';
  if (out && !outVenId) errors['out-ven'] = 'Choose who does the event – विक्रेता निवडा';
  if (charge !== '' && !(charge > 0)) errors['out-charge'] = 'Enter their charge – रक्कम लिहा';
  else if (charge !== '' && !errors.billing && Number(data.billing) > 0 && charge > Number(data.billing)) errors['out-charge'] = 'Their charge is more than the bill – बिलापेक्षा जास्त';
  if (!valid || errors.adv || errors['out-ven'] || errors['out-charge']) { showFieldErrors(Object.fromEntries(Object.entries(errors).map(([k, v]) => ['ev-' + k, v]))); return; }

  const base = id ? formBase.ev : null;
  const meals = Object.keys(MEALS).filter(m => evMeals().includes(m));
  // 6.2.2: a bill left as it was keeps where it came from; typed here it is agreed; filled from the meals it is calculated
  const billP = toPaise(Number(data.billing) || 0), sameBill = !!base && toPaise(base.billing || 0) === billP;
  const billFrom = !(billP > 0) ? '' : sameBill && !billTyped ? base.billFrom || '' : billTyped ? 'agreed' : billP === formCalc().totalP ? 'calc' : 'agreed';
  const record = keepForDates(base, keepPaidMilestones(base, syncServices(editedRecord(base, {
    id:       id || uid('EV'),
    name:     data.name,
    date:     data.date,
    type:     qv('ev-type'),
    ...(meals.length ? { meals } : {}),
    venue:    data.venue,
    ...venueFields(),
    ...(Object.keys(mealPlanFields(meals)).length ? { mealPlan: mealPlanFields(meals) } : {}),
    billing:  Number(data.billing) || 0,
    ...gstForBill(base, Number(data.billing) || 0),
    ...(billFrom ? { billFrom } : {}),
    // A set bill cleared by hand: noted, so an older waiver to ₹0 in its history no longer counts as today's bill
    ...(base && Number(base.billing) > 0 && !(Number(data.billing) > 0) ? { billClearedAt: new Date().toISOString() } : {}),
    mobile:   data.mobile,
    guests:   data.guests,
    budget:   data.budget,
    menu:     mainMealMenu() || qv('ev-menu'),
    ...(out ? { outsourced: true, outVenId } : {}),
    notes:    qv('ev-notes'),
    photoIds: base?.photoIds || [],
    _v: 2
  }, [...(meals.length ? [] : ['meals']), ...(out ? [] : ['outsourced', 'outVenId']), ...emptyVenueFields(), ...(Object.keys(mealPlanFields(meals)).length ? [] : ['mealPlan']),
      // Older events keep their shape: an empty mobile or budget, or the format marker, is not added to them
      ...['mobile', 'notes', 'menu'].filter(k => !(base && k in base) && !{ mobile: data.mobile, notes: qv('ev-notes'), menu: mainMealMenu() || qv('ev-menu') }[k]),
      ...(!(Number(data.budget) > 0) && !(base && 'budget' in base) ? ['budget'] : []), ...(billFrom ? [] : ['billFrom']),
      ...(base && !('_v' in base) ? ['_v'] : [])])), D.cPays));

  // The advance is saved with the event in one go, as its first payment received
  const advance = adv !== '' ? { id: uid('CP'), evId: record.id, amt: adv, date: today(), mode: qv('ev-adv-mode'), notes: 'Advance – अॅडव्हान्स' } : null;
  // An outsourced event's vendor charge is one credit expense to that vendor, saved with the event
  const vendorBill = charge !== '' ? { id: uid('EX'), evId: record.id, cat: 'Operations', head: 'Outsourced Event – आउटसोर्स कार्यक्रम', amt: charge,
    date: record.date, pay: 'credit', mode: '', venId: outVenId, dueDate: '', notes: '', billIds: [] } : null;
  if (advance || vendorBill) await commitChanges([{ store: 'events', record, expected: null },
      ...(advance ? [{ store: 'cPays', record: advance, expected: null }] : []),
      ...(vendorBill ? [{ store: 'expenses', record: vendorBill, expected: null }] : [])], { check: true, extraStores: ['vendors'] });
  else await putChecked('events', record, id ? base : null);
  if (id) D.events = D.events.map(e => e.id === id ? record : e);
  else    D.events.push(record);
  if (advance) D.cPays.push(advance);
  if (vendorBill) D.expenses.push(vendorBill);

  closeModals();
  const gstNew = base ? gstText(gstForBill(base, record.billing)) : '';
  const msg = gstNew ? `Event saved.${gstNew} – जतन झाला` : advance ? `Event saved with ${fmtCurrency(advance.amt)} advance – अॅडव्हान्ससह जतन` : 'Event saved – कार्यक्रम जतन झाला';
  // A new event saved from another page: one tap to open it
  showToast(msg, 'success', !id && CT !== 'evdetail' ? { label: 'Open – उघडा', run: () => showEvDetail(record.id) } : null);
  if (!id && CT !== 'evdetail') setTimeout(hideToast, 6000);
  refreshCurrent();
  const moved = id && base && base.date !== record.date ? [...movedOrders(record), ...staffOnOldDate(record, base.date)] : [];
  // Plain text: the notice shows its words as written (tr() returns markup for the language switch)
  if (moved.length) await askSheet({ title: 'Tell your vendors about the new date – विक्रेत्यांना नवी तारीख कळवा',
    message: `The event is now on ${fmtDate(record.date)}. These were sent for another date and keep it until you change them:\n`
      + moved.map(m => `• ${m.what}${m.ven ? ` · ${m.ven}` : ''} · ${fmtDate(m.date)}`).join('\n')
      + '\n\nOpen each one and use Edit / send again if the vendor must come on the new date. – गरज असल्यास प्रत्येक ऑर्डर उघडून पुन्हा पाठवा.',
    actions: [{ label: 'OK – ठीक', value: true, style: 'btn-primary' }], cancel: null });
}

/* ── EXPENSE SHEET ───────────────────────────────── */
// The event an expense most likely belongs to: the one whose date is nearest today
// (catering costs land in the days just before and after an event).
function defaultEventId() {
  if (!D.events.length) return '';
  const t = new Date(today());
  let best = null;
  for (const e of D.events) {
    const d = Math.abs(new Date(e.date) - t);
    if (!best || d < best.d || (d === best.d && e.date > best.e.date)) best = { e, d };
  }
  return best.e.id;
}

function setExpCat(cat, head = '') {
  q('exp-cat').value = cat;
  q('exp-cats').innerHTML = Object.keys(EXPENSE_HEADS).map(c =>
    `<button type="button" class="cat-chip" data-cat="${esc(c)}" aria-pressed="${c === cat}">${catIcon(c, 20)}${esc(c)}</button>`).join('');
  setHeadOptions(cat, head);
  populateVendorSelect(qv('exp-vendor'));
  renderItemQuick();
}

/* 5.2.0: the items you record most, across all categories, for one-tap entry (category and item together).
   Counted from expenses you entered: labour-sheet lines (the sheet writes those) and order prices (estimates)
   are left out. Ties go to the item used most recently. Nothing is chosen until tapped. */
const USUAL_ITEMS = 6;
function usualItems() {
  const sheet = new Set(D.events.flatMap(e => Object.values(e.labour?.expIds || {})));
  const uses = new Map();
  for (const x of D.expenses) {
    // A retired item counts as its successor ("Paneer / Dairy" → Milk & Dairy); "Ice + Milk" has none and is not offered (5.2.2)
    const cat = catNow(x.cat, x.head), head = headNow(x.head);
    if (!cat || !head || x.fromOrder || sheet.has(x.id) || !(EXPENSE_HEADS[cat] || []).includes(head)) continue;
    const k = cat + '\u0000' + head, u = uses.get(k) || { cat, head, n: 0, last: '' };
    u.n++; if (String(x.date || '') > u.last) u.last = String(x.date || '');
    uses.set(k, u);
  }
  return [...uses.values()].sort((a, b) => (b.n - a.n) || b.last.localeCompare(a.last)).slice(0, USUAL_ITEMS);
}
// 5.5.0: find an item by any name for it; tapping one sets category and item together
/* 6.8.0 (owner): buying on the go and paying labour take one tap from the first day. After the items you record most come
   these everyday ones; boys, ghati and cook are always offered (the labour sheet's own lines are not counted as use).
   An item chosen another way is shown first, so what will be saved is always on screen. */
const EVERYDAY = [['Raw Material', 'Vegetable – भाजी'], ['Labour', 'Boys – बॉईज'], ['Labour', 'Ghati – घाटी'], ['Labour', 'Cook – स्वयंपाकी'],
  ['Operations', 'Gas / Cylinder – सिलिंडर'], ['Operations', 'Transport – वाहतूक'], ['Raw Material', 'Milk & Dairy – दूध व दुग्धजन्य पदार्थ'], ['Raw Material', 'Ice – बर्फ']]
  .map(([cat, head]) => ({ cat, head }));
function quickItems() {
  const list = usualItems(), has = i => list.some(x => x.cat === i.cat && x.head === i.head);
  EVERYDAY.forEach((i, n) => { if (!has(i) && (n < 4 || list.length < 8)) list.push(i); });
  const now = { cat: qv('exp-cat'), head: qv('exp-head') };
  if (now.cat && now.head && !has(now)) list.unshift(now);
  return list;
}
const headLabel = head => { const [en, mr] = String(head).split(' – '); return tr(esc(en), esc(mr || en)); };
function renderExpFind() {
  const hits = findHeads(qv('exp-find'));
  q('exp-find-res').innerHTML = hits.map(h => `<button type="button" class="f-chip" data-qcat="${esc(h.cat)}" data-qhead="${esc(h.head)}">${headLabel(h.head)} <span class="n">${esc(h.cat)}</span></button>`).join('')
    || (qv('exp-find').trim().length > 1 ? `<button type="button" class="f-chip" data-qcat="Admin" data-qhead="Misc – इतर खर्च" data-qnote="${esc(qv('exp-find').trim().slice(0, 80))}"><span>${tr('Other', 'इतर')}: <span data-nl>${esc(qv('exp-find').trim().slice(0, 80))}</span></span></button> <span class="meta">${tr('No match: save it as Other with this name, or choose under More details', 'यादीत नाही: या नावाने “इतर” म्हणून जतन करा, किंवा आणखी माहितीत निवडा')}</span>` : '');
}
function renderItemQuick() {
  const cat = qv('exp-cat'), head = qv('exp-head');
  q('exp-item-quick').innerHTML = quickItems().map(u =>
    `<button type="button" class="f-chip" data-qcat="${esc(u.cat)}" data-qhead="${esc(u.head)}" aria-pressed="${u.cat === cat && u.head === head}">${headLabel(u.head)}</button>`).join('');
  syncExpShort();
}

/* The short form (6.8.0). Who it is from shows for labour (optional) and credit (needed); the number of people shows for a
   new labour entry and is kept in its notes. The line under "More details" says what is filled in for you there. */
function syncExpShort() {
  const m = q('exp-modal'), labour = qv('exp-cat') === 'Labour', credit = q('exp-pay').dataset.value === 'credit';
  m.classList.toggle('exp-ask-who', labour || credit);
  q('exp-n-field').hidden = !labour || !!qv('exp-id') || /tips|fee/i.test(qv('exp-head'));
  q('exp-bills-field').classList.toggle('exp-on', expWork.bills.length > 0);
  q('exp-usual-credit').hidden = !usualCredit || credit || !qv('exp-vendor');
  const d = qv('exp-date'), mode = qv('exp-mode'), [en, mr] = String(mode).split(' – ');
  q('exp-more-sum').innerHTML = tr(`Photo, date, notes. Now: ${d === today() ? 'today' : esc(fmtDate(d))}${credit || !mode ? '' : `, ${esc(en)}`}`,
    `फोटो, दिनांक, नोंदी. सध्या: ${d === today() ? 'आज' : esc(fmtDate(d))}${credit || !mode ? '' : `, ${esc(mr || en)}`}`);
}
function setExpMore(open) {
  q('exp-modal').classList.toggle('exp-more', open);
  q('btn-exp-more').setAttribute('aria-expanded', String(open));
  syncExpShort();
}
// Entries saved one after another with "+ Next" while this form is open
let expAdded = [];
function renderExpAdded() {
  q('exp-added').hidden = !expAdded.length;
  q('exp-added').innerHTML = expAdded.length ? `<b>${tr('Added now', 'आत्ता जोडले')} · ${fmtCurrency(expAdded.reduce((s, x) => s + toPaise(x.amt), 0) / 100)}</b>: `
    + [...expAdded].reverse().map(x => `<span class="it">${headLabel(x.head)} ${fmtCurrency(x.amt)}</span>`).join(' · ') : '';
}

// Compare category / item names ignoring the Marathi half, spacing and case
const normal = value => String(value || '').normalize('NFKC').split(' – ')[0].trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/* A category's items with the ones you record most at the top (the rest keep their usual order). `keep` is the item of
   the entry being opened: if it is not in today's list (a retired item such as "Ice + Milk"), it is added at the end, so
   opening and saving an old record never changes its item (the list would otherwise fall back to its first item). */
/* 5.6.0 (progressive disclosure): the item list puts the items used before first, then every other item under
   "All items", so a long list stays short in daily use without hiding anything. */
function setHeadOptions(cat, head = '') {
  const used = new Set(D.expenses.filter(x => catNow(x.cat, x.head) === cat && x.head).map(x => headNow(x.head)));
  const list = headsByUse(cat, head), top = list.filter(h => used.has(h) || h === head), rest = list.filter(h => !top.includes(h));
  const opt = h => `<option value="${esc(h)}"${h === head ? ' selected' : ''}>${esc(h)}</option>`;
  q('exp-head').innerHTML = !cat ? '<option value="">Choose the category first – आधी प्रकार निवडा</option>' : top.length && rest.length
    ? `<optgroup label="Used before – नेहमीचे">${top.map(opt).join('')}</optgroup><optgroup label="All items – सर्व">${rest.map(opt).join('')}</optgroup>`
    : list.map(opt).join('');
}
function headsByUse(cat, keep = '') {
  const heads = EXPENSE_HEADS[cat] || [];
  const uses = new Map();
  for (const x of D.expenses) if (catNow(x.cat, x.head) === cat && x.head) { const h = headNow(x.head); uses.set(h, (uses.get(h) || 0) + 1); }
  const list = heads.map((h, i) => ({ h, i, n: uses.get(h) || 0 })).sort((a, b) => (b.n - a.n) || (a.i - b.i)).map(r => r.h);
  return keep && !list.includes(keep) ? [...list, keep] : list;
}

/* Vendors ranked for the chosen category and item:
   [0] usual for this item — its listed speciality, or who has supplied it before
   [1] same category        — listed category, or who has supplied this category before
   [2] everyone else
   Within a group: speciality match first, then most used, then name. */
function rankVendors(cat, head, keep = '') {
  const c = normal(cat), h = normal(head);
  const usesFor = new Map(), usesIn = new Map();
  // Retired items count as their successor here, so a "Paneer / Dairy" or "Ice Blocks" supplier stays usual (5.2.2)
  for (const x of D.expenses) {
    if (!x.venId) continue;
    if (c && normal(catNow(x.cat, x.head)) === c) {
      usesIn.set(x.venId, (usesIn.get(x.venId) || 0) + 1);
      if (h && normal(headNow(x.head)) === h) usesFor.set(x.venId, (usesFor.get(x.venId) || 0) + 1);
    }
  }
  const groups = [[], [], []];
  for (const v of D.vendors) {
    if (isPerson(v) || (v.oneTime && v.id !== keep)) continue;
    const specialty = c && h && normal(catNow(v.cat, v.specialty)) === c && normal(headNow(v.specialty)) === h;
    const forItem = specialty || usesFor.has(v.id);
    const inCat = (c && normal(v.cat) === c) || usesIn.has(v.id);
    groups[forItem ? 0 : inCat ? 1 : 2].push({ v, specialty, n: (usesFor.get(v.id) || 0) * 100 + (usesIn.get(v.id) || 0) });
  }
  const order = (a, b) => (b.specialty - a.specialty) || (b.n - a.n) || String(a.v.name || '').localeCompare(String(b.v.name || ''));
  return groups.map(g => g.sort(order).map(r => r.v));
}

// One-tap buttons for the usual vendors (or, if none yet, the category's vendors)
function renderVendorQuick() {
  const [usual, inCat] = rankVendors(qv('exp-cat'), qv('exp-head'));
  const picks = (usual.length ? usual : inCat).slice(0, 4);
  q('exp-ven-quick-field').hidden = !picks.length;
  q('exp-ven-quick').innerHTML = picks.map(v =>
    `<button type="button" class="f-chip" data-ven="${esc(String(v.id))}" aria-pressed="${String(v.id) === qv('exp-vendor')}" data-nl>${esc(v.name)}</button>`).join('');
}

function setExpDue(date) {
  q('exp-due').value = date || '';
  const days = date ? daysUntil(date) : '';
  q('exp-due-chips').querySelectorAll('[data-due]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.due === '' ? !date : Number(b.dataset.due) === days)));
}

// One line under the event picker: how much this event has cost so far, against its budget
function updateExpEvHint() {
  const ev = D.events.find(e => e.id === qv('exp-ev'));
  if (!ev) { q('exp-ev-hint').textContent = ''; return; }
  const pl = calcEventPL(ev, D.cPays, D.expenses);
  let text = `Spent so far ${fmtCurrency(pl.expTotal)}`;
  if (pl.budget) text += ` of ${fmtCurrency(pl.budget)} budget (${pl.budgetUsed}%)`;
  if (pl.costPerPlate !== null) text += ` · ${fmtCurrency(pl.costPerPlate)}/plate`;
  q('exp-ev-hint').textContent = text;
  q('exp-ev-hint').className = 'meta' + (pl.budget && pl.overBudget > 0 ? ' neg' : '');
}

function setExpPay(pay) {
  q('exp-pay').dataset.value = pay; if (pay === 'credit') usualCredit = false;
  q('exp-pay').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pay === pay)));
  const credit = pay === 'credit';
  q('exp-mode-field').hidden = credit;
  q('exp-due-field').hidden = !credit;
  syncExpShort();
  populateVendorSelect(qv('exp-vendor'));
}

// "Owed to" for credit, "Whose staff" for a vendor-staff tip, otherwise "Vendor"
function setVendorLabel() {
  const credit = q('exp-pay').dataset.value === 'credit';
  q('exp-vendor-lbl').innerHTML = credit ? 'Owed to – कोणाला देणे <span class="req">*</span>'
    : normal(qv('exp-head')) === 'vendor staff tips' ? 'Whose staff – कोणाचा स्टाफ'
    : qv('exp-cat') === 'Labour' ? 'From (optional) – कोणाकडून'
    : 'Vendor (optional) – विक्रेता';
}

function populateVendorSelect(selected = '') {
  const selStr = String(selected ?? '').trim();
  const groups = rankVendors(qv('exp-cat'), qv('exp-head'));
  const labels = ['Usual for this item – नेहमीचे विक्रेते', 'Same category – त्याच प्रकारातील', 'Other vendors – इतर विक्रेते'];
  const option = vendor => `<option value="${esc(String(vendor.id))}">${esc(vendor.name)}</option>`;
  // Lenders only make sense for credit (or an entry already linked to one)
  const credit = q('exp-pay').dataset.value === 'credit';
  const people = D.vendors.filter(v => isPerson(v) && (credit || String(v.id) === selStr))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  q('exp-vendor').innerHTML = (credit ? '<option value="">Choose who you owe – कोणाला देणे</option>' : '<option value="">No vendor (one-off purchase) – विक्रेता नाही</option>') +
    groups.map((vendors, i) => vendors.length ? `<optgroup label="${esc(labels[i])}">${vendors.map(option).join('')}</optgroup>` : '').join('') +
    (people.length ? `<optgroup label="${esc('Other people – इतर व्यक्ती')}">${people.map(option).join('')}</optgroup>` : '') +
    '<option value="__new">+ New vendor – नवीन विक्रेता</option>' +
    (credit ? '<option value="__newperson">+ Other person (lent / paid for you) – इतर व्यक्ती</option>' : '');
  setVendorLabel();
  // Reordering suggestions must not replace an edited or explicitly chosen vendor.
  q('exp-vendor').value = D.vendors.some(v => String(v.id) === selStr) ? selStr : '';
  q('exp-vendor').dataset.prev = q('exp-vendor').value;
  renderVendorQuick();
  fitSelects(q('exp-vendor').closest('.field'));
}

function openExpModal(arg) {
  if (!D.events.length) {
    showToast('Create an event first – आधी कार्यक्रम जोडा', 'error');
    return;
  }
  // { prefill } comes from the cost checklist: a new entry with item and vendor filled in
  const pre  = arg && typeof arg === 'object' && (arg.prefill || arg.resume) || null;
  const ex   = arg && typeof arg === 'object' && !pre ? arg : null;
  formBase.exp = snapshot(ex);   // an expense or bill draft being edited; null for a new entry
  q('exp-find').value = ''; q('exp-find-res').innerHTML = '';
  expLogi = pre?.logi || '';
  expOrder = pre?.order || ''; expPurchase = pre?.purchase || '';   // the delivered order this new bill is for (G-23)     // which venue reminder a new expense answers (one expense per reminder)
  expTouched = { item: !!(ex || pre?.head), pay: !!(ex || arg?.resume) };
  const evId = ex?.evId || pre?.evId || (typeof arg === 'string' && arg) || defaultEventId();
  const last = readPref('ffv2_lastexp', {});

  q('exp-id').value    = ex?.id || '';
  q('exp-amt').value   = ex?.amt || '';
  populateSelect('exp-ev', ex?.stock ? [{ v: '', l: 'Common stock (no event yet) – साठा' }] : eventOptions(), ex?.stock ? '' : evId);
  // 6.8.0: a new entry starts with no item chosen, so last time's item is never saved by mistake
  setExpCat(ex?.cat || pre?.cat || '', ex?.head || pre?.head || '');
  q('exp-n').value = pre?.n || '';
  expAdded = []; renderExpAdded();
  populateSelect('exp-mode', PAY_MODES, ex?.mode || pre?.mode || last.mode || '');
  populateVendorSelect(ex?.venId || pre?.venId || '');
  q('exp-amt').placeholder = arg?.prefill && pre.amt ? `Last time ${fmtCurrency(pre.amt)}` : '0';
  setExpPay(ex ? (isOnCredit(ex) ? 'credit' : 'paid') : pre?.pay || 'paid');
  if (pre?.venId) populateVendorSelect(pre.venId);
  q('exp-date').value  = ex?.date || pre?.date || today();
  setExpDue(ex?.dueDate || pre?.dueDate || '');
  if (arg?.resume) { q('exp-amt').value = pre.amt || ''; }
  updateExpEvHint();
  q('exp-notes').value = ex?.notes || pre?.notes || '';
  q('exp-billno').value = ex?.billNo || '';
  q('exp-mtitle').textContent = ex?.draft ? 'Fill in bill – बिल भरा'
                              : ex ? 'Edit expense – संपादित करा' : 'Record expense – खर्च नोंदवा';
  q('btn-del-exp').hidden       = !ex;
  // A part of a shared bill: its amount and event come from the split; change them with "Share bill"
  const part = ex?.split ? splitParts(D.expenses, ex.split.id) : null;
  // A purchase's bill stays on the purchase's event (4.28.1): its event cannot be changed here
  q('exp-amt').disabled = !!part; q('exp-ev').disabled = !!part || !!ex?.stock || !!(ex?.purchase || (!ex && expPurchase));
  q('exp-split-note').hidden = !part && !ex?.stock;
  // A purchase link removed by the 4.28.1 repair: say when and why, so the bill's history is never a mystery
  const fix = ex?.linkRepair;
  q('exp-repair-note').hidden = !fix;
  q('exp-repair-note').textContent = fix ? `Purchase link removed on ${fmtDate(localDay(fix.at))} (${fix.from === 'restore' ? 'when a backup was restored' : fix.from === 'edit' ? 'when this bill was saved' : 'by the app’s data check'}): ${REPAIR_REASONS[fix.reason] || 'it was not valid'}. The bill and amount were not changed.` : '';
  q('exp-split-note').innerHTML = part && ex.stock ? tr(`Shared bill: the common-stock part of ${fmtCurrency(ex.split.total)}, on no event yet. To use it for an event, move it with Split bill; the bill total stays the same.`,
    `वाटलेले बिल: ${fmtCurrency(ex.split.total)} पैकी साठ्याचा भाग.`)
    : part ? tr(`Shared bill: this event's part of ${fmtCurrency(ex.split.total)} across ${part.length} events. Changes to vendor, item, date or payment apply to every part.`,
    `वाटलेले बिल: ${fmtCurrency(ex.split.total)} पैकी या कार्यक्रमाचा वाटा (${part.length} कार्यक्रम).`)
    : ex?.stock ? tr('Common stock, on no event yet. To use it for an event, move it with Split bill.', 'साठा – अजून कोणत्याही कार्यक्रमावर नाही.') : '';
  q('btn-share-exp').hidden = false;   // a new entry (or a bill draft) is saved first, then split
  q('btn-save-exp-next').hidden = !!ex;
  clearFieldErrors();
  startExpSession(ex);
  // Anything already filled in that the short form would hide opens the full form, so nothing is saved unseen
  setExpMore(!!(ex && !ex.draft) || !!(pre && ((pre.venId && pre.pay !== 'credit' && pre.cat !== 'Labour') || pre.dueDate || pre.notes || pre.purchase || (pre.date && pre.date !== today())))
    || !!(ex?.draft && (ex.notes || ex.venId)));
  openSheet('exp-modal', endExpSession);
  // Keyboard opens straight onto the amount (focus must happen inside the tap)
  if (!ex || ex.draft) q('exp-amt').focus({ preventScroll: true });
}

// What the person has chosen by hand in this sheet; vendor habits never override those
let expTouched = { item: false, pay: false };

/* Picking a vendor first fills what you usually record with them: their most common item,
   and whether you usually pay them now (and how) or take credit. New entries only. */
let usualCredit = false;   // the vendor just chosen is usually on credit, while Paid now is chosen
function applyVendorHabits(venId) {
  usualCredit = false; syncExpShort();
  if (qv('exp-id')) return;
  const mine = D.expenses.filter(x => x.venId === venId);
  if (!mine.length) return;
  const top = key => {
    const n = new Map();
    for (const x of mine) { const k = key(x); if (k) n.set(k, (n.get(k) || 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  if (!expTouched.item) {
    const item = top(x => x.cat && x.head ? x.cat + '\u0000' + x.head : '');
    if (item) { const [cat, head] = item.split('\u0000'); setExpCat(cat, head); }
  }
  if (!expTouched.pay) {
    // 6.8.5: choosing a vendor never turns "Paid now" into credit by itself (a bill already paid would show as owed);
    // it only says that this vendor is usually on credit
    if (top(x => isOnCredit(x) ? 'credit' : 'paid') === 'credit' && q('exp-pay').dataset.value !== 'credit') usualCredit = true;
    const mode = top(x => !isOnCredit(x) ? x.mode : '');
    if (mode) q('exp-mode').value = mode;
    syncExpShort();
  }
  q('exp-vendor').value = venId; q('exp-vendor').dataset.prev = venId;
  renderVendorQuick();
}

/* Bill photos inside the expense sheet */
function startExpSession(ex) {
  expWork = { id: ex?.id || uid('EX'), bills: [], added: [], removed: [], saved: false, ready: Promise.resolve(), pending: 0 };
  renderExpBills();
  if (ex && (ex.billIds || []).length) {
    const id = ex.id;
    const session = expWork;
    expWork.ready = getBillsForExpense(id).then(bills => {
      if (expWork !== session) return;            // sheet moved on meanwhile
      expWork.bills = bills.map(b => ({ id: b.id, data: b.data }));
      renderExpBills();
    });
    // Observe rejection while retaining it for Save, which must not discard bills.
    expWork.ready.catch(err => console.warn('Could not load bill attachments:', err));
  }
}

// Sheet closed: drop bills taken for an entry that was never saved
function endExpSession() {
  if (!expWork.saved) expWork.added.forEach(id => deletePhoto(id));
  try { localStorage.removeItem('ffv2_expdraft'); } catch {}   // closed on purpose: nothing to resume
  expWork = { id: '', bills: [], added: [], removed: [], saved: true };
}

function renderExpBills() {
  q('exp-bills').innerHTML =
    expWork.bills.map(b => `<img class="bill-thumb" src="${esc(b.data)}" alt="Bill photo" role="button" tabindex="0" data-action="bill-view" data-id="${esc(b.id)}">`).join('') +
    `<button type="button" class="bill-add" data-action="bill-cam">${icon('camera', 20)}<span class="t-en">Camera</span><span class="t-mr">कॅमेरा</span></button>` +
    `<button type="button" class="bill-add" data-action="bill-gal">${icon('image', 20)}<span class="t-en">Gallery</span><span class="t-mr">गॅलरी</span></button>`;
  const base = formBase.exp && formBase.exp.id === expWork.id ? formBase.exp : null;
  syncExpShort();
  q('btn-exp-match').hidden = !(expWork.bills.length && (!base || base.draft) && !base?.split);
}
/* 5.5.0: a bill photo whose items were already entered one by one, when the automatic check did not find them: tick
   the entries it covers. Same safeguards as the automatic attach (attachBillTo): one save, amounts untouched. */
async function manualMatch() {
  const session = expWork; await session.ready; if (expWork !== session) return;
  const base = formBase.exp && formBase.exp.id === expWork.id ? formBase.exp : null;
  const venId = qv('exp-vendor').startsWith('__new') ? '' : qv('exp-vendor'), evId = qv('exp-ev'), amt = Number(qv('exp-amt')) || 0;
  if (!venId && !evId) { showToast('Choose the vendor or the event first – आधी विक्रेता / कार्यक्रम निवडा', 'error'); return; }
  const list = billCandidates(D.expenses, { id: expWork.id, venId, evId, date: qv('exp-date') });
  if (!list.length) { showToast('No entries from them in the last 60 days – नोंदी सापडल्या नाहीत', 'error'); return; }
  const item = x => `${short(x.head || x.cat)} ${fmtCurrency(x.amt)} · ${fmtDate(x.date)}${x.evId && x.evId !== evId ? ` · ${D.events.find(e => e.id === x.evId)?.name || ''}` : ''}${(x.billIds || []).length ? ' · has a photo' : ''}`;
  const html = `<div id="match-list" style="margin-top:var(--s3)">${list.map(x => `<label class="check-row" style="margin:0 0 var(--s2)"><input type="checkbox" data-match="${esc(x.id)}" data-p="${toPaise(x.amt)}"><span>${esc(item(x))}</span></label>`).join('')}</div>
    <div class="meta" id="match-sum" data-bill="${toPaise(amt)}" aria-live="polite"></div>`;
  const pick = await askSheet({ title: 'Which entries does this bill cover? – कोणत्या नोंदी?',
    message: 'Tick the entries already recorded from this bill. The photo goes on them; their amounts, dates and payment stay exactly as they are, and nothing is counted twice.',
    html, actions: [{ label: 'Attach the bill photo – फोटो जोडा', style: 'btn-primary', run: () => [...document.querySelectorAll('#match-list [data-match]:checked')].map(c => c.dataset.match) }],
    cancel: 'Go back – मागे' });
  if (!Array.isArray(pick)) return;
  if (!pick.length) { showToast('Tick at least one entry – किमान एक नोंद निवडा', 'error'); return; }
  const chosen = pick.map(id => D.expenses.find(x => x.id === id)).filter(Boolean);
  await attachBillTo(chosen, base, { billNo: qv('exp-billno').trim().slice(0, 60), note: qv('exp-notes').trim() });
}

async function addBillsToSheet(files) {
  const session = expWork;
  session.pending++;
  try {
    await session.ready;
    for (const file of Array.from(files)) {
      const b = await saveBill(session.id, file);
      if (expWork !== session) { await deletePhoto(b.id); continue; }
      session.bills.push(b); session.added.push(b.id);
    }
  } catch (e) { showToast('Could not save that photo. Check storage and try again.', 'error'); }
  finally { session.pending--; if (expWork === session) renderExpBills(); }
}

function viewBill(billId) {
  const b = expWork.bills.find(x => x.id === billId); if (!b) return;
  openLightbox(b.data, async () => {
    const ok = await askSheet({
      title: 'Remove this bill photo? – बिल फोटो काढायचा?',
      actions: [{ label: 'Remove – काढा', value: true, style: 'btn-danger' }]
    });
    if (!ok) return;
    expWork.bills = expWork.bills.filter(x => x.id !== billId);
    expWork.removed.push(billId);
    await closeOverlay();     // the lightbox
    renderExpBills();
  });
}

/* "Snap now, fill later": each photo becomes a draft expense to complete later */
async function snapBills(files) {
  const made = [];
  for (const file of Array.from(files)) {
    const id = uid('EX');
    try {
      const b = await saveBill(id, file);
      const draft = { id, draft: true, createdAt: new Date().toISOString(), evId: defaultEventId(), date: today(),
                      amt: 0, cat: '', head: '', pay: 'paid', mode: '', venId: '', notes: '', billIds: [b.id] };
      await putOne('expenses', draft);
      D.drafts.unshift(draft);
      made.push(draft);
    } catch { showToast('Could not read that photo – फोटो वाचता आला नाही', 'error'); }
  }
  if (!made.length) return;
  refreshCurrent();
  showToast(made.length > 1 ? `${made.length} bills saved — fill in later – ${made.length} बिल जतन, नंतर भरा` : 'Bill saved — fill in later – नंतर भरा', 'success',
    { label: 'Fill now – आता भरा', run: () => openExpModal(made[0]) });
}

/* The bill photo(s) of the open form go to entries already recorded (5.3.4). A photo belongs to one entry: the first of
   the chosen ones holds it (`billCovers` lists the others it also covers); each other entry points to it (`billOn`).
   A bill number typed in the form is kept on that entry when it has none; a typed note is added to it. Amounts, items,
   dates, payment and vendor of every entry stay exactly as recorded. One save: entries, photos and the removed draft
   together, each checked against its revision, so nothing is half-done. No expense is created. */
async function attachBillTo(chosen, base, { billNo = '', note = '' } = {}) {
  const [owner, ...others] = chosen;
  const photos = (await getBillsForExpense(expWork.id)).filter(ph => expWork.bills.some(b => b.id === ph.id));
  const moved = photos.map(ph => ({ store: 'photos', record: { ...ph, expenseId: owner.id }, expected: ph }));
  const label = x => `${short(x.head || x.cat)} ${fmtCurrency(x.amt)} (${fmtDate(x.date)})`;
  const total = fmtCurrency(chosen.reduce((s, x) => s + toPaise(x.amt), 0) / 100);
  const add = (text, line) => [String(text || '').trim(), line].filter(Boolean).join(' · ');
  const strip = ({ _rev, ...x }) => x;
  const ownerRec = { ...strip(owner), billIds: [...new Set([...(owner.billIds || []), ...photos.map(ph => ph.id)])],
    ...(others.length ? { billCovers: [...new Set([...(owner.billCovers || []), ...others.map(x => x.id)])],
      notes: add(owner.notes, `Bill photo (${total}) also covers ${others.map(label).join(', ')}`) } : {}),
    ...(billNo && !owner.billNo ? { billNo } : {}) };
  if (note) ownerRec.notes = add(ownerRec.notes ?? owner.notes, note);
  const otherRecs = others.map(x => ({ store: 'expenses', record: { ...strip(x), billOn: owner.id, notes: add(x.notes, `Bill photo (${total}) is on ${label(owner)}`) }, expected: x }));
  try {
    await commitChanges([{ store: 'expenses', record: ownerRec, expected: owner }, ...otherRecs, ...moved,
      ...(base?.draft ? [{ store: 'expenses', id: base.id, expected: base }] : [])], { check: true, extraStores: ['events', 'vendors'] });
  } catch (e) { showToast(e.message || 'Could not save. Nothing was changed.', 'error'); return; }
  D.drafts = D.drafts.filter(d => d.id !== expWork.id);
  expWork.saved = true;
  try { localStorage.removeItem('ffv2_expdraft'); } catch {}
  closeModals(); await loadAll(); refreshCurrent();
  showToast(others.length ? `Bill photo attached; it covers ${chosen.length} entries (${total}). Nothing counted twice – फोटो जोडला`
    : `Bill photo attached to ${short(owner.head || owner.cat)} ${fmtCurrency(owner.amt)}; nothing counted twice – फोटो जोडला`, 'success');
}

// From the expense form to the payment of one bill, with what was typed
async function payBillFromExpense(venId, key, { amt, mode = '', date = '', notes = '' }) {
  try { localStorage.removeItem('ffv2_expdraft'); } catch {}
  await closeOverlay();
  openVPayModal(venId, null, key, { amt });
  if (mode) q('vpay-mode').value = mode;
  if (date) q('vpay-date').value = date;
  if (notes) q('vpay-notes').value = notes;
}
async function saveExpense({ next = false, split = false } = {}) {
  const session = expWork;
  await session.ready;
  if (expWork !== session) return;
  if (session.pending) { showToast('Please wait for the bill photo to finish saving.', 'error'); return; }
  const pay  = q('exp-pay').dataset.value || 'paid';
  const data = { evId: qv('exp-ev'), amt: qf('exp-amt'), date: qv('exp-date') };
  const base = formBase.exp && formBase.exp.id === expWork.id ? formBase.exp : null;
  if (base?.split) { data.amt = base.amt; data.evId = base.evId; }   // set by the split, not this form
  if (base?.stock) data.evId = '';                                   // common stock moves to an event only through the split
  if (base?.purchase && purchaseOwned(base)) data.evId = base.evId;  // a purchase's bill stays on the purchase's event
  const { errors } = validate(EXPENSE_RULES, data);
  if (base?.stock) delete errors.evId;
  const venId = qv('exp-vendor').startsWith('__new') ? '' : qv('exp-vendor');
  if (pay === 'credit' && !venId) errors['exp-vendor'] = 'Choose who you owe – कोणाला देणे ते निवडा';
  // What it was for is asked on a new entry (6.8.0), never assumed
  if ((!base || base.draft) && !(qv('exp-cat') && qv('exp-head'))) errors['exp-find'] = 'Tap what it was for – कशासाठी ते निवडा';
  if (errors.date) setExpMore(true);
  if (Object.keys(errors).length) {
    // validate() keys errors by field name; map them onto this sheet's inputs
    const map = { evId: 'exp-ev', amt: 'exp-amt', date: 'exp-date' };
    showFieldErrors(Object.fromEntries(Object.entries(errors).map(([k, v]) => [map[k] || k, v])));
    // Only the item is missing: go to its buttons, not the search box, whose keyboard would cover them (6.8.1)
    if (Object.keys(errors).join() === 'exp-find') q('exp-item-quick').querySelector('button')?.focus({ preventScroll: true });
    return;
  }

  // 6.8.5: an amount far beyond the usual (an extra zero) is asked about once, never blocked
  const evBill = Number(D.events.find(e => e.id === data.evId)?.billing) || 0;
  if ((!base || base.draft || base.amt !== data.amt) && (data.amt >= 1e6 || (evBill && data.amt >= 1e5 && data.amt > evBill))) {
    const sure = await askSheet({ title: 'Check the amount – रक्कम तपासा', message: `${fmtCurrency(data.amt)} for ${short(qv('exp-head'))}${evBill && data.amt > evBill ? ` is more than this event's whole bill (${fmtCurrency(evBill)})` : ' is a very large amount'}. Is it right?`,
      actions: [{ label: 'Yes, it is right – बरोबर आहे', value: true, style: 'btn-secondary' }], cancel: 'Go back – मागे' });
    if (!sure) return;
  }

  // The same vendor's bill number already recorded: warn, never block (numbers can repeat across years)
  const billNo = qv('exp-billno').trim().slice(0, 60);
  const dup = billNo && billNo !== (base?.billNo || '') ? duplicateBill(D.expenses, { id: expWork.id, venId, billNo, date: data.date, splitId: base?.split?.id }) : null;
  if (dup) {
    const vn = D.vendors.find(v => v.id === venId)?.name || 'this vendor';
    const again = await askSheet({ title: 'Same bill number – तोच बिल क्रमांक',
      message: `${vn}: bill no. ${billNo} is already recorded on ${fmtDate(dup.date)} for ${fmtCurrency(dup.split?.total ?? dup.amt)}. If it is the same bill, saving it again counts it twice; to put it on more events, open that entry and use Split bill.`,
      actions: [{ label: 'Different bill, save – वेगळे बिल', value: true, style: 'btn-secondary' }] });
    if (!again) return;
  }
  /* 6.9.0 (owner, 23 Dec 2026): money given for a bill recorded earlier is that bill's payment, wherever it is entered.
     A new "paid" cost from a contractor or vendor who is still owed for the same kind of thing on this event: ask which it is. */
  let newCost = false;
  if (!base && pay === 'paid' && venId && data.evId && !expWork.bills.length && !expOrder && !expPurchase && !split) {
    const due = unpaidBills(D.expenses, D.vPays).filter(b => b.venId === venId && b.x.cat === qv('exp-cat') && !b.x.fromOrder && b.parts.some(x => x.evId === data.evId)).slice(0, 3);
    if (due.length) {
      const what = b => `${short(b.x.head || b.x.cat)} ${fmtCurrency(b.left)}`;
      const v = await askSheet({ title: 'Paying an earlier bill? – आधीचे बिल देताय?',
        message: `${venName(venId)} is still to be paid for this event: ${due.map(b => `${what(b)} (${fmtDate(b.x.date)})`).join(', ')}. If this money is for that, record it as the payment, so the cost is not counted twice.`,
        actions: [...due.map(b => ({ label: `Yes, pay ${what(b)} – हो, त्याचेच`, value: 'pay:' + b.key, style: 'btn-primary' })), { label: 'No, a new cost – नाही, नवीन खर्च', value: 'new', style: 'btn-secondary' }], cancel: 'Go back – मागे' });
      if (!v) return;
      if (v !== 'new') { await payBillFromExpense(venId, v.slice(4), { amt: data.amt, mode: qv('exp-mode'), date: data.date, notes: qv('exp-notes') }); return; }
      newCost = true;
    }
  }
  /* 5.3.3 (owner's phone): a new entry, or a bill photo being filled in, whose amount equals what is already recorded
     from this vendor for this event (one entry, or 2–4 added together) is probably the same bill again. Ask; the bill
     photo can go to those entries instead, so nothing is counted twice. */
  const combos = !newCost && (!base || base.draft) && !base?.split ? repeatBills(D.expenses, { id: expWork.id, venId, evId: data.evId, amt: data.amt, date: data.date }) : [];
  if (combos.length) {
    const vn = D.vendors.find(v => v.id === venId)?.name || 'this vendor', evn = D.events.find(e => e.id === data.evId)?.name || 'this event';
    const item = x => `${short(x.head || x.cat)} ${fmtCurrency(x.amt)} (${fmtDate(x.date)})`;
    const list = c => c.map(item).join(' + ');
    const PAY = { paid: 'paid', credit: 'on credit' };
    const photos = expWork.bills.length, noteText = qv('exp-notes').trim();
    // What attaching keeps, what it adds, and any payment status that differs (shown, never changed)
    const told = c => {
      const owner = c[0], lines = [];
      const pays = [...new Set(c.map(x => x.pay || 'paid'))];
      if (pays.length > 1 || pays[0] !== pay) lines.push(`Payment differs: ${c.map(x => `${short(x.head || x.cat)} ${fmtCurrency(x.amt)} is ${PAY[x.pay] || 'paid'}`).join(', ')}; this bill is marked ${PAY[pay]}. Nothing is changed: check it if needed.`);
      if (photos) lines.push(`Attaching keeps their amounts, items, dates, payment and vendor exactly. The photo goes on ${item(owner)}${c.length > 1 ? '; each entry notes that this one bill covers them' : ''}.`);
      if (billNo) lines.push(owner.billNo && owner.billNo !== billNo ? `Bill no. ${billNo} is not saved: that entry already has bill no. ${owner.billNo}.` : owner.billNo ? '' : `Bill no. ${billNo} is saved on that entry.`);
      if (noteText) lines.push('Your note is added to that entry.');
      return lines.filter(Boolean);
    };
    const one = combos.length === 1;
    const choice = await askSheet({ title: 'Already recorded? – आधीच नोंदवले?',
      message: one
        ? [`${vn} for ${evn}: ${list(combos[0])}${combos[0].length > 1 ? ` = ${fmtCurrency(data.amt)}` : ''} is already recorded. If this is the same bill, saving it counts it twice.`, ...told(combos[0])].join('\n\n')
        : [`${vn} for ${evn}: ${fmtCurrency(data.amt)} matches ${combos.length} combinations already recorded. If this is the same bill, choose which entries it covers:`,
          ...combos.map((c, k) => `${k + 1}) ${list(c)}`), ...told(combos[0]).filter(l => l.startsWith('Payment')).length ? ['Payment differs on some entries: nothing is changed.'] : []].join('\n'),
      actions: [...(photos ? combos.map((c, k) => ({ label: one ? `Attach the bill photo to ${c.length > 1 ? 'those entries' : 'that entry'} – फोटो जोडा` : `Attach to ${k + 1}) ${c.length} entr${c.length > 1 ? 'ies' : 'y'} – फोटो जोडा`, value: 'attach:' + k, style: 'btn-primary' })) : []),
        ...(photos ? [{ label: 'Choose the entries myself – मी निवडतो', value: 'pick', style: 'btn-secondary' }] : []),
        { label: 'Different bill, save – वेगळे बिल', value: 'save', style: 'btn-secondary' }], cancel: 'Go back – मागे' });
    if (!choice) return;
    if (choice === 'pick') { await manualMatch(); return; }
    if (choice.startsWith('attach:')) { await attachBillTo(combos[Number(choice.slice(7))], base, { billNo, note: noteText }); return; }
  }
  // The event's labour sheet already includes this item (G-14): only save it if it is on top of the sheet
  let additional = !!base?.additional;
  const sheetLine = labourCovers(D.events.find(e => e.id === data.evId), D.expenses, qv('exp-cat'), qv('exp-head'), expWork.id);
  if (sheetLine && !additional) {
    const extra = await askSheet({ title: 'Already in the labour sheet – मजूर यादीत आहे',
      message: `This event's labour sheet already includes ${short(qv('exp-head'))}: ${fmtCurrency(sheetLine.amt)} (contractor's bill). Saving this too counts it twice unless it is on top of that bill.`,
      actions: [{ label: 'It is extra, on top – वेगळा खर्च', value: true, style: 'btn-secondary' }] });
    if (!extra) return;   // nothing saved; the form stays as it was
    additional = true;
  }
  if (!sheetLine) additional = false;
  const people = q('exp-n-field').hidden ? 0 : Math.max(0, Math.floor(Number(qv('exp-n')) || 0));
  const record = editedRecord(base, {
    ...(!base && expLogi ? { logi: expLogi } : {}),
    ...(!base && expOrder ? { order: expOrder } : {}),
    ...(!base && expPurchase ? { purchase: expPurchase } : {}),
    id:    expWork.id,
    evId:  data.evId,
    cat:   qv('exp-cat'),
    head:  qv('exp-head'),
    amt:   data.amt,
    date:  data.date,
    pay,
    mode:  pay === 'paid' ? qv('exp-mode') : '',
    venId,
    dueDate: pay === 'credit' ? qv('exp-due') : '',
    notes: [people ? `${people} people` : '', qv('exp-notes')].filter(Boolean).join(' · '),
    ...(billNo ? { billNo } : {}),
    billIds: expWork.bills.map(b => b.id),
    ...(additional ? { additional: true } : {})
  }, ['draft', 'fromOrder', ...(additional ? [] : ['additional']), ...(billNo ? [] : ['billNo'])]);   // a filled-in bill draft becomes a normal expense; an order's price saved here is now its bill (audit F-01)
  if (record.adj && record.amt !== base.amt) { record.notes = withAdj(record, 0).notes; delete record.adj; }   // 6.9.0: a new amount is the new bill
  if (record.purchase && !purchaseOwned(record)) Object.assign(record, withoutPurchaseLink(record, record.order ? 'also-order' : 'other-event', 'edit')), delete record.purchase;   // a link 4.28.0 left pointing at another event's purchase

  // A saved credit bill marked Paid: the bill stays as it was and the money is recorded as its payment (6.9.0)
  const settles = base && !base.draft && pay === 'paid' && isOnCredit(base) && base.venId && base.venId === venId ? { left: unpaidBills(D.expenses, D.vPays).find(b => b.key === billKeyOf(base))?.left || 0 } : null;
  if (settles) Object.assign(record, { pay: 'credit', mode: '', dueDate: base.dueDate || '' }, settles.left > 0 ? { amt: base.amt } : {});

  // One shared bill: vendor, item, date and payment stay the same on every part
  const siblings = base?.split ? splitParts(D.expenses, base.split.id).filter(x => x.id !== record.id).map(s => {
    const { _rev, billNo: _no, ...r } = s;
    if (r.purchase && !purchaseOwned(r)) { Object.assign(r, withoutPurchaseLink(r, r.order ? 'also-order' : 'other-event', 'edit')); delete r.purchase; }
    return { store: 'expenses', record: { ...r, cat: record.cat, head: record.head, date: record.date, pay: record.pay, mode: record.mode, venId: record.venId, dueDate: record.dueDate, notes: record.notes, ...(billNo ? { billNo } : {}) }, expected: s };
  }) : [];
  await commitChanges([{ store: 'expenses', record, expected: base }, ...siblings, ...expWork.removed.map(id => ({ store: 'photos', id, unchecked: true }))], { check: true, extraStores: ['events', 'vendors'] });
  for (const c of siblings) { const j = D.expenses.findIndex(x => x.id === c.record.id); if (j >= 0) D.expenses[j] = c.record; }
  // A filled-in draft becomes a real expense
  D.drafts = D.drafts.filter(d => d.id !== record.id);
  const i = D.expenses.findIndex(x => x.id === record.id);
  if (i >= 0) D.expenses[i] = record; else D.expenses.push(record);
  expWork.saved = true;
  expLogi = ''; expOrder = ''; expPurchase = '';   // a "+Next" entry answers no reminder or order unless opened from one
  try { localStorage.removeItem('ffv2_expdraft'); } catch {}   // saved: nothing left to resume
  writePref('ffv2_lastexp', { cat: record.cat, head: record.head, mode: record.mode || readPref('ffv2_lastexp', {}).mode });

  refreshCurrent();

  // Say so the moment an entry pushes the event past its expected cost
  const ev = D.events.find(e => e.id === record.evId);
  const pl = ev ? calcEventPL(ev, D.cPays, D.expenses) : null;
  const over = pl && pl.budget && pl.overBudget > 0
    ? `${ev.name} is ${fmtCurrency(pl.overBudget)} over budget – बजेटपेक्षा जास्त` : '';

  if (next) {
    // Full form: the event, date, item, vendor and payment stay (one bill, many items). Short form (6.8.0): only the event
    // stays; the next cost starts clean, so it is never put on the last item, contractor or credit by mistake
    formBase.exp = null; q('exp-id').value = '';
    expAdded.push({ head: record.head, amt: record.amt }); renderExpAdded();
    q('exp-n').value = ''; q('exp-find').value = ''; q('exp-find-res').innerHTML = '';
    if (!q('exp-modal').classList.contains('exp-more')) {
      expTouched = { item: false, pay: false };
      setExpCat(''); populateVendorSelect(''); setExpPay('paid'); setExpDue(''); q('exp-billno').value = '';
    }
    q('exp-amt').value = '';
    q('exp-amt').placeholder = '0';
    q('exp-notes').value = '';
    clearFieldErrors();
    startExpSession(null);
    q('exp-ev').disabled = false;   // the next entry is an ordinary expense: its event can be chosen (a purchase's bill locked it)
    updateExpEvHint();
    q('exp-amt').focus({ preventScroll: true });
    // "Added now" at the top says it is saved; a message over the form would cover that and the amount (6.8.1)
    if (over) showToast(`Saved · ${over}`, 'error');
    return;
  }
  // "Split bill" on a new entry: saved first, then straight on to dividing it between events or stock
  if (split) { openSplitModal(record.id); showToast('Saved. Now divide the bill – जतन, आता वाटा', 'success'); return; }
  if (settles?.left > 0) {
    await payBillFromExpense(venId, billKeyOf(record), { amt: !base.split && settles.left === base.amt ? data.amt : settles.left, mode: qv('exp-mode') });
    showToast('Now save the payment for this bill – आता या बिलाचे पैसे जतन करा'); return;
  }
  closeModals();
  if (settles) { showToast('Saved. This bill is already paid in full – जतन, बिल आधीच दिले आहे'); return; }
  showToast(over ? `Saved · ${over}` : `Expense saved – खर्च नोंदवला`, over ? 'error' : 'success');
}

/* ── CLIENT PAYMENT SHEET ────────────────────────── */
function openCPayModal(evId, payId, { refund = false, amt = '' } = {}) {
  const p = payId ? D.cPays.find(x => x.id === payId) : null;
  formBase.cpay = snapshot(p);
  q('cpay-evid').value  = p?.evId || evId;
  q('cpay-id').value    = p?.id || '';
  q('cpay-amt').value   = p ? Math.abs(p.amt) || '' : amt;
  q('cpay-refund').checked = p ? !!p.refund : refund;
  // 6.8.5: which event this is for, and what is still to come, so money never goes to the wrong event unseen
  const ev = D.events.find(e => e.id === (p?.evId || evId)), st = ev && settlementStatus(ev, D.cPays);
  q('cpay-for').innerHTML = !ev ? '' : `${esc(ev.name)} · ${esc(evWhere(ev))}${!billSet(ev) ? '' : st.outstanding ? ` · ${tr(`${fmtCurrency(st.outstanding)} to collect`, `${fmtCurrency(st.outstanding)} बाकी`)}` : st.over ? ` · ${tr(`${fmtCurrency(st.over)} received extra`, `${fmtCurrency(st.over)} जास्त मिळाले`)}` : ` · ${tr('Fully paid', 'पूर्ण')}`}`;
  q('cpay-date').value  = p?.date || today();
  q('cpay-notes').value = p?.notes || '';
  populateSelect('cpay-mode', PAY_MODES, p?.mode || '');
  cpayTitle();
  q('btn-del-cpay').hidden = !p;
  clearFieldErrors();
  openSheet('cpay-modal');
  if (!p) q('cpay-amt').focus({ preventScroll: true });
}

function cpayTitle() {
  const edit = !!qv('cpay-id'), refund = q('cpay-refund').checked;
  q('cpay-mtitle').textContent = refund ? (edit ? 'Edit refund – परतावा बदला' : 'Refund to client – ग्राहकाला परतावा') : edit ? 'Edit payment – संपादित करा' : 'Payment received – देयक मिळाले';
  q('btn-save-cpay').textContent = refund ? 'Save refund – जतन करा' : edit ? 'Save changes – जतन करा' : 'Save payment – जोडा';
}
document.addEventListener('change', e => { if (e.target.id === 'cpay-refund') cpayTitle(); });
async function saveCPay() {
  const evId = qv('cpay-evid');
  const data = { evId, amt: qf('cpay-amt'), date: qv('cpay-date') };
  const { valid, errors } = validate(PAYMENT_RULES, data);
  if (!valid) { showFieldErrors({ 'cpay-amt': errors.amt, 'cpay-date': errors.date }); return; }

  const id = qv('cpay-id'), refund = q('cpay-refund').checked;
  // A refund can only give back what came in
  const inHand = toPaise(calcEventReceived(evId, D.cPays.filter(x => x.id !== id)));
  if (refund && toPaise(data.amt) > inHand) { showFieldErrors({ 'cpay-amt': inHand > 0 ? `Up to ${fmtCurrency(inHand / 100)} was received – मिळालेल्या रकमेपर्यंत` : 'Nothing has been received for this event yet – अजून काही मिळालेले नाही' }); return; }
  if (data.date > today()) { showFieldErrors({ 'cpay-date': 'This date is still to come. Record it on the day it is paid – पुढची तारीख आहे' }); return; }
  const base = id ? formBase.cpay : null;
  const record = editedRecord(base, { id: id || uid('CP'), evId, amt: refund ? -data.amt : data.amt, ...(refund ? { refund: true } : {}), date: data.date, mode: qv('cpay-mode'), notes: qv('cpay-notes') });

  if (!refund) delete record.refund;   // a refund changed back into a payment
  await putChecked('cPays', record, base);
  if (id) D.cPays = D.cPays.map(p => p.id === id ? record : p);
  else    D.cPays.push(record);

  closeModals();
  const ev = D.events.find(e => e.id === evId);
  showToast(refund ? 'Refund saved – परतावा नोंदवला' : 'Payment saved – देयक जोडले', 'success',
    ev ? { label: 'Send receipt – पावती', run: () => composeFromLink(receiptLink(ev, record), 'Send receipt – पावती') } : null);
  refreshCurrent();
}

/* ── VENDOR SHEET ────────────────────────────────── */
function setVenKind(kind) {
  const person = kind === 'person';
  q('ven-kind').dataset.value = kind;
  q('ven-kind').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
  q('ven-kind-hint').hidden = !person;
  q('ven-cat-row').hidden = person;
  q('ven-tax').hidden = person;   // a person (lender) has no GSTIN
  q('ven-name-lbl').innerHTML = person ? 'Name – नाव <span class="req">*</span>' : 'Vendor name – विक्रेत्याचे नाव <span class="req">*</span>';
  q('ven-name').placeholder = person ? 'Friend, relative, financier…' : 'Business / supplier name';
  q('btn-save-ven').textContent = person ? 'Save – जतन करा' : 'Save vendor – जतन करा';
}

function openVenModal(id, kind = 'vendor', { cat = '' } = {}) {
  const vn = id ? D.vendors.find(v => v.id === id) : null;
  formBase.ven = snapshot(vn);
  q('ven-id').value    = vn?.id    || '';
  q('ven-name').value  = vn?.name  || '';
  q('ven-phone').value = vn?.phone || '';
  q('ven-notes').value = vn?.notes || '';
  q('ven-gstin').value = vn?.gstin || '';
  q('ven-legal').value = vn?.legalName || '';
  const fromOrder = !vn && pickVendorForOrder === 'ord', fromBuy = !vn && pickVendorForOrder === 'buy', fromLab = !vn && pickVendorForOrder.startsWith('lab:');
  const labLine = fromLab ? labRows[Number(pickVendorForOrder.slice(4))] : null;
  populateSelect('ven-cat', Object.keys(EXPENSE_HEADS), vn?.cat || cat || (pickVendorForExpense ? qv('exp-cat') : pickVendorForEvent ? 'Operations' : fromOrder ? 'Live Counter' : fromBuy ? 'Raw Material' : fromLab ? 'Labour' : ''));
  loadVenSpecialty(vn?.specialty || (pickVendorForExpense ? qv('exp-head') : pickVendorForEvent ? 'Outsourced Event – आउटसोर्स कार्यक्रम' : fromOrder ? qv('ord-head') : labLine && !isExtra(labLine) ? labLine.role : ''));
  setVenKind(vn ? (isPerson(vn) ? 'person' : 'vendor') : kind);
  q('ven-mtitle').textContent = vn ? 'Edit – संपादित करा' : kind === 'person' ? 'New person – नवीन व्यक्ती' : newVendorOneTime ? 'One-time vendor – एकदाच' : 'New vendor – नवीन विक्रेता';
  q('ven-onetime-note').hidden = !(vn ? vn.oneTime : newVendorOneTime);
  clearFieldErrors();
  openSheet('ven-modal', () => { pickVendorForExpense = null; pickVendorForEvent = false; pickVendorForOrder = ''; newVendorOneTime = false; });
  if (!vn) q('ven-name').focus({ preventScroll: true });
}

function loadVenSpecialty(selected = '') {
  // A vendor saved with a retired speciality keeps it when edited (5.2.2); it is not offered to others
  const specs = EXPENSE_HEADS[qv('ven-cat')] || [];
  populateSelect('ven-specialty', [{ v: '', l: 'Not set – निवडा' }, ...specs, ...(selected && !specs.includes(selected) && RETIRED_HEADS[selected] ? [selected] : [])], selected);
}

async function saveVendor() {
  const data = { name: qv('ven-name'), phone: qv('ven-phone') };
  const { valid, errors } = validate(VENDOR_RULES, data);
  const person = q('ven-kind').dataset.value === 'person';
  // GSTIN: optional, kept in capitals without spaces; checked (shape and check character) before saving
  const gstin = person ? '' : normGstin(qv('ven-gstin')), legalName = person ? '' : qv('ven-legal').trim();
  const gstErr = gstin && !gstinValid(gstin) ? (gstin.length !== 15 ? 'GSTIN has 15 characters – जीएसटीआयएन १५ अक्षरी असतो' : 'This GSTIN is not valid – please check it – जीएसटीआयएन तपासा') : '';
  if (!valid || gstErr) { showFieldErrors({ 'ven-name': errors.name, 'ven-phone': errors.phone, ...(gstErr ? { 'ven-gstin': gstErr } : {}) }); return; }

  const id = qv('ven-id');
  const base = id ? formBase.ven : null;
  // Same id, so every bill and payment stays linked; empty GST fields are removed rather than kept blank
  const record = editedRecord(base, { id: id || uid('VN'), name: data.name, cat: person ? '' : qv('ven-cat'), specialty: person ? '' : qv('ven-specialty'),
                   phone: data.phone, notes: qv('ven-notes'), ...(person ? { kind: 'person' } : {}), ...(gstin ? { gstin } : {}), ...(legalName ? { legalName } : {}),
                   ...(!id && !person && newVendorOneTime ? { oneTime: true } : {}) },
                   [...(person ? [] : ['kind']), ...(gstin ? [] : ['gstin']), ...(legalName ? [] : ['legalName'])]);

  await putChecked('vendors', record, base);
  if (id) D.vendors = D.vendors.map(v => v.id === id ? record : v);
  else    D.vendors.push(record);

  // Opened from the expense sheet's "+ New vendor": go back to it with this vendor picked
  const backToExpense = pickVendorForExpense, backToEvent = pickVendorForEvent, backToOrder = pickVendorForOrder;
  await closeModals();
  if (backToExpense) populateVendorSelect(record.id);
  if (backToEvent) { fillOutVendors(record.id); updateOutHint(); }
  if (backToOrder.startsWith('lab:')) {   // back on the labour line, with this contractor picked (5.1.0)
    const line = labRows[Number(backToOrder.slice(4))]; if (line) { line.venId = record.id; line.venAuto = false; renderLabRows(); }
  } else if (backToOrder === 'ck' || backToOrder === 'aw' || backToOrder === 'sl') {
    if (backToOrder === 'sl' && slDraft) { slDraft.venId = record.id; renderSl(); }
    if (backToOrder === 'ck' && ckDraft) { ckDraft.venId = record.id; renderAddCook(); }
    if (backToOrder === 'aw' && awDraft) { awDraft.venId = record.id; renderAddWorkers(); }
  } else if (backToOrder) {   // back in the order or purchase, with this vendor picked
    const box = q(backToOrder === 'ord' ? 'ord-ven' : 'buy-ven');
    box.querySelector('option[value="__new"]').insertAdjacentHTML('beforebegin', `<option value="${esc(record.id)}">${esc(record.name + (record.oneTime ? ' (one-time)' : ''))}</option>`);
    box.value = record.id; box.dataset.prev = record.id; box.dispatchEvent(new Event('change', { bubbles: true })); fitSelects(box.closest('.field'));
  }
  if (!id && !person && CT === 'vendors') F.venKind = record.cat === 'Labour' ? 'con' : 'sup';   // the list shows the one just added (6.8.5)
  const openIt = !id && !backToExpense && !backToEvent && !backToOrder && CT !== 'vendetail';
  showToast(person ? 'Saved – जतन झाले' : 'Vendor saved – विक्रेता जतन झाला', 'success',
    openIt ? { label: 'Open – उघडा', run: () => showVenDetail(record.id) } : null);
  refreshCurrent();
}

/* ── VENDOR PAYMENT SHEET ────────────────────────── */
/* 6.9.0 (owner, 23 Dec 2026): a bill recorded earlier and paid later, a little more or less than the bill. The one bill this
   payment is for, as if this payment had not been made: the bill chosen. None chosen (oldest first), several bills together,
   a bill shared between events, or a credit note: no choice, as before. Contractors: paid more means settled with
   an adjustment unless changed; other vendors: it stays an advance unless changed (as before). */
let vpayClose = '';
function vpayBills(p, vid) {
  const raw = p?.billKey ? D.expenses.map(x => x.id === p.billKey && x.adj ? { ...x, amt: billOf(x) } : x) : D.expenses;
  return unpaidBills(raw, D.vPays.filter(x => x.id !== p?.id)).filter(b => b.venId === vid);
}
function vpayCalc() {
  const p = D.vPays.find(x => x.id === qv('vpay-id')), vid = qv('vpay-venid'), key = qv('vpay-bill'), now = Number(qf('vpay-amt')) || 0;
  if (q('vpay-kind').dataset.value === 'credit' || !(now > 0)) return null;
  const bills = vpayBills(p, vid), b = key ? bills.find(x => x.key === key) : null;
  if (!b || b.parts.length > 1 || b.x.split || b.x.fromOrder) return null;
  const x = D.expenses.find(e => e.id === b.x.id), bill = b.x.amt, was = p?.billKey === x.id ? Number(x.adj) || 0 : 0, con = D.vendors.find(v => v.id === vid)?.cat === 'Labour';
  const over = now > b.left, close = vpayClose || (over ? (p ? was > 0 : con) : was < 0) && 'adj' || 'open';
  return { x, bill, ...labourBillMoney({ bill, already: money(bill - b.left), now, close }) };
}
/* The vendor, the event and the bill always go together (owner, 23 Dec 2026), wherever the payment is opened from: choosing the
   event picks that event's bill, choosing a bill picks its event. Several bills of theirs on one event: 'ev:<event>' pays them
   together, oldest first, as one payment per bill. The amount follows until it is typed. */
let vpayTyped = false;
const vpayNow = () => vpayBills(D.vPays.find(x => x.id === qv('vpay-id')), qv('vpay-venid'));
const vpayEvBills = (evId, bills = vpayNow()) => evId ? bills.filter(b => b.parts.some(x => x.evId === evId)).sort((a, b) => (a.x.date || '').localeCompare(b.x.date || '') || a.key.localeCompare(b.key)) : [];
function setVpayBills(sel, evId) {
  const bills = vpayNow(), mine = vpayEvBills(evId, bills), all = mine.length > 1 && !qv('vpay-id') ? [{ v: 'ev:' + evId, l: `All ${mine.length} bills of this event · ${fmtCurrency(money(mine.reduce((s, b) => s + b.left, 0)))} left` }] : [];
  const where = b => [...new Set(b.parts.map(x => D.events.find(e => e.id === x.evId)?.name).filter(Boolean))].join(', ');
  const opts = [{ v: '', l: 'Oldest bills first – जुनी बिले आधी' }, ...all, ...bills.map(b => ({ v: b.key,
    l: `${short(b.x.head || b.x.cat)}${b.x.billNo ? ' #' + b.x.billNo : ''} · ${fmtDate(b.x.date)} · ${fmtCurrency(b.left)} left${where(b) ? ' · ' + where(b) : ''}` }))];
  populateSelect('vpay-bill', opts, opts.some(o => o.v === sel) ? sel : '');
}
function vpayPickEvent(evId) {
  if (!evId) { setVpayBills(qv('vpay-bill').startsWith('ev:') ? '' : qv('vpay-bill'), ''); return; }
  const mine = vpayEvBills(evId);
  setVpayBills(mine.length > 1 ? (qv('vpay-id') ? '' : 'ev:' + evId) : mine[0]?.key || '', evId);
  if (!vpayTyped && mine.length) q('vpay-amt').value = money(mine.reduce((s, b) => s + b.left, 0));
}
function vpayPickBill(key) {
  const b = vpayNow().find(x => x.key === key); if (!b) return;
  const evs = [...new Set(b.parts.map(x => x.evId || ''))], cur = qv('vpay-ev'), ev = evs.includes(cur) ? cur : evs.length === 1 ? evs[0] : '';
  populateSelect('vpay-ev', [{ v: '', l: 'No event – कार्यक्रम नाही' }, ...eventOptions()], ev);
  setVpayBills(key, ev);
  if (!vpayTyped) q('vpay-amt').value = b.left;
}
function renderVpayAdj() {
  const c = vpayCalc(), F = fmtCurrency, el = q('vpay-adj'), pick = (v, en, mr) => `<button type="button" data-vpay-close="${v}" aria-pressed="${c.close === v}">${tr(en, mr)}</button>`;
  el.hidden = !(c && (c.over || c.short));
  if (el.hidden) {
    const none = !c && !qv('vpay-id') && qv('vpay-ev') && !qv('vpay-bill') && !vpayEvBills(qv('vpay-ev')).length;
    el.innerHTML = none ? `<div class="meta">${tr('Nothing is due to them on this event. The money goes to their oldest unpaid bill, or stays with them as an advance.', 'या कार्यक्रमाचे त्यांचे काही देणे नाही. पैसे जुन्या बिलाला लागतील किंवा आगाऊ राहतील.')}</div>` : '';
    el.hidden = !none; return;
  }
  el.innerHTML = c.over ? `<div class="meta">${tr(`<b>${F(c.over)} more than the bill of ${F(c.bill)}.</b>`, `<b>${F(c.bill)} बिलापेक्षा ${F(c.over)} जास्त.</b>`)}</div>
      <div class="seg" role="group" aria-label="Paid more than the bill">${pick('adj', 'Adjust, all settled', 'फरक धरा, हिशोब पूर्ण')}${pick('open', 'Keep as advance', 'आगाऊ ठेवा')}</div>
      <div class="meta">${c.close === 'adj' ? tr(`Cost becomes ${F(c.cost)}. Nothing left to pay.`, `खर्च ${F(c.cost)} होईल. काही देणे नाही.`) : tr(`Cost stays ${F(c.cost)}. ${F(c.over)} stays with them for next time.`, `खर्च ${F(c.cost)}. ${F(c.over)} पुढच्या वेळेसाठी त्यांच्याकडे.`)}</div>`
    : `<div class="meta">${tr(`<b>${F(c.short)} less than what is due.</b>`, `<b>देण्यापेक्षा ${F(c.short)} कमी.</b>`)}</div>
      <div class="seg" role="group" aria-label="Paid less than the bill">${pick('open', 'Pay the rest later', 'बाकी नंतर')}${pick('adj', 'Adjust, all settled', 'फरक धरा, हिशोब पूर्ण')}</div>
      <div class="meta">${c.close === 'adj' ? tr(`Cost becomes ${F(c.cost)}. Nothing left to pay.`, `खर्च ${F(c.cost)} होईल. काही देणे नाही.`) : tr(`${F(c.short)} left to pay.`, `${F(c.short)} देणे बाकी.`)}</div>`;
}
// From a labour card (5.1.3): `amt` is what this event's sheet owes the contractor, `evId` the event it is for
function openVPayModal(venId, payId, billKey = '', { amt = 0, evId = '' } = {}) {
  const p  = payId ? D.vPays.find(x => x.id === payId) : null;
  formBase.vpay = snapshot(p);
  const vid = p?.venId || venId;
  const bal = calcVendorBalance(vid, D.expenses, D.vPays).balance;
  q('vpay-venid').value = vid;
  q('vpay-id').value    = p?.id || '';
  q('vpay-amt').value   = p?.amt || (amt > 0 ? amt : bal > 0 ? bal : '');
  q('vpay-date').value  = p?.date || today();
  q('vpay-notes').value = p?.notes || '';
  q('vpay-due').innerHTML = `<b data-nl>${esc(venName(vid))}</b>${bal > 0 ? ` · ${tr(`You owe ${fmtCurrency(bal)}`, `देणे ${fmtCurrency(bal)}`)}` : ''}`;
  populateSelect('vpay-ev', [{ v: '', l: 'No event – कार्यक्रम नाही' }, ...eventOptions()], p?.evId || evId);
  // The bill it is for: the one opened, this event's, or the only one they have
  vpayTyped = !!p || amt > 0;
  const only = p || billKey || evId ? '' : vpayNow().length === 1 ? vpayNow()[0].key : '';
  if (p) setVpayBills(p.billKey || '', p.evId || ''); else if (billKey || only) vpayPickBill(billKey || only); else if (evId) vpayPickEvent(evId); else setVpayBills('', '');
  populateSelect('vpay-mode', PAY_MODES, p?.mode || '');
  q('vpay-mtitle').textContent = p ? 'Edit payment – संपादित करा'
    : isPerson(D.vendors.find(v => v.id === vid)) ? 'Repay – परत करा' : D.vendors.find(v => v.id === vid)?.cat === 'Labour' ? 'Pay contractor – ठेकेदार देयक' : 'Pay vendor – विक्रेता देयक';
  q('btn-del-vpay').hidden = !p;
  clearFieldErrors();
  setVPayKind(p?.kind === 'credit' ? 'credit' : 'pay');
  openSheet('vpay-modal');
}

// Payment (money paid) or credit note (the vendor lowered what you owe; no money moved)
function setVPayKind(kind) {
  q('vpay-kind').dataset.value = kind;
  q('vpay-kind').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
  q('vpay-mode').closest('.field').hidden = kind === 'credit';
  q('vpay-notes').placeholder = kind === 'credit' ? 'Credit note no. / reason' : 'Reference';
  vpayClose = ''; renderVpayAdj();
}

async function saveVPay() {
  const venId = qv('vpay-venid');
  const data = { venId, amt: qf('vpay-amt'), date: qv('vpay-date') };
  const { valid, errors } = validate(VPAY_RULES, data);
  if (!valid) { showFieldErrors({ 'vpay-amt': errors.amt, 'vpay-date': errors.date }); return; }

  const id  = qv('vpay-id');
  const base = id ? formBase.vpay : null;
  const credit = q('vpay-kind').dataset.value === 'credit', calc = vpayCalc(), chosen = qv('vpay-bill'), many = chosen.startsWith('ev:') ? vpayEvBills(chosen.slice(3)) : [], billKey = many.length ? many[0].key : chosen;
  if (credit && !qv('vpay-notes').trim()) { showFieldErrors({ 'vpay-notes': 'Write the credit note number or reason – क्रमांक / कारण लिहा' }); return; }
  const record = editedRecord(base, { id: id || uid('VP'), venId, evId: qv('vpay-ev'), cat: base?.cat || '', head: base?.head || '', amt: data.amt, date: data.date,
    mode: credit ? '' : qv('vpay-mode'), notes: qv('vpay-notes'), ...(billKey ? { billKey } : {}), ...(credit ? { kind: 'credit' } : {}) }, [...(billKey ? [] : ['billKey']), ...(credit ? [] : ['kind'])]);

  // The bill follows in the same save: closed with its adjustment, or back to its own amount when this payment no longer closes it
  const wasFor = base?.billKey && D.expenses.find(x => x.id === base.billKey && x.adj), fixes = [];
  if (wasFor && calc?.x.id !== wasFor.id) fixes.push([wasFor, 0]);
  if (calc && calc.adj !== (Number(calc.x.adj) || 0)) fixes.push([calc.x, calc.adj]);
  const bills = fixes.map(([x, adj]) => ({ store: 'expenses', record: withAdj(x, adj), expected: x }));
  // Several bills of one event paid together: one payment per bill, oldest first; anything over stays with the last one
  const records = [record];
  if (many.length) {
    let leftP = toPaise(record.amt); records.length = 0;
    for (const [i, b] of many.entries()) {
      const useP = i === many.length - 1 ? leftP : Math.min(leftP, toPaise(b.left)); if (useP <= 0) break;
      leftP -= useP; records.push({ ...record, id: i ? uid('VP') : record.id, billKey: b.key, amt: useP / 100 });
    }
  }
  await commitChanges([...records.map(r => ({ store: 'vPays', record: r, expected: base })), ...bills], { check: true, extraStores: ['events', 'vendors'] });
  if (id) D.vPays = D.vPays.map(p => p.id === id ? record : p);
  else    D.vPays.push(...records);
  D.expenses = D.expenses.map(x => bills.find(b => b.record.id === x.id)?.record || x);

  closeModals();
  showToast(credit ? 'Credit note saved – क्रेडिट नोट जतन' : 'Vendor payment saved – विक्रेता देयक जतन');
  refreshCurrent();
}

/* ── DELETE (with Undo) ──────────────────────────── */
async function deleteRow(type, id) {
  const rec = D[type].find(x => x.id === id); if (!rec) return;
  if (type === 'vendors' && (D.expenses.some(x => x.venId === id) || D.vPays.some(x => x.venId === id))) {
    showToast('This vendor has accounting history. Keep the vendor to preserve balances.', 'error'); return;
  }
  if (type === 'events' && (D.cPays.some(x => x.evId === id) || D.expenses.some(x => x.evId === id) || D.vPays.some(x => x.evId === id))) {
    showToast('This event has accounting history. Remove its entries individually first.', 'error'); return;
  }
  // 6.8.5: a payment goes only after a yes (the bin sits beside the receipt button)
  if (type === 'cPays' || type === 'vPays') {
    const who = type === 'cPays' ? D.events.find(e => e.id === rec.evId)?.name : D.vendors.find(v => v.id === rec.venId)?.name;
    const ok = await askSheet({ title: `Delete this payment of ${fmtCurrency(Math.abs(rec.amt))}? – हटवायचे का?`,
      message: `${fmtDate(rec.date)}${who ? ` · ${who}` : ''}. The balance changes at once. Undo is offered for a few seconds.`,
      actions: [{ label: 'Delete – हटवा', value: true, style: 'btn-danger' }] });
    if (!ok) return;
  }
  const removed = { [type]: [rec] };
  let photos = [];
  // 5.3.4: this entry holds a bill photo that also covers other entries: say so before the photo goes with it
  const covered = type === 'expenses' ? (rec.billCovers || []).map(cid => D.expenses.find(x => x.id === cid)).filter(Boolean) : [];
  if (covered.length && (rec.billIds || []).length) {
    const ok = await askSheet({ title: 'This bill photo covers other entries – फोटो इतर नोंदींचाही',
      message: `The bill photo on this entry also covers ${covered.map(x => `${short(x.head || x.cat)} ${fmtCurrency(x.amt)}`).join(', ')}. Deleting this entry deletes the photo too (Undo brings both back). The other entries and their amounts stay.`,
      actions: [{ label: 'Delete with the photo – फोटोसह हटवा', value: true, style: 'btn-danger' }] });
    if (!ok) return;
  }
  if (type === 'expenses' && rec.split) {
    const parts = splitParts(D.expenses, rec.split.id);
    if (parts.length > 1) {
      const ok = await askSheet({ title: 'Delete shared bill? – वाटलेले बिल हटवायचे?',
        message: `This bill of ${fmtCurrency(rec.split.total)} is shared across ${parts.length} events. It is deleted from all of them (Undo brings it back).`,
        actions: [{ label: 'Delete from all – सर्वांतून हटवा', value: true, style: 'btn-danger' }] });
      if (!ok) return;
      removed.expenses = parts;
    }
  }

  // Events and vendors own other records — say what goes with them, and take it too
  if (type === 'events') {
    removed.cPays    = D.cPays.filter(p => p.evId === id);
    removed.expenses = D.expenses.filter(x => x.evId === id);
    removed.drafts = D.drafts.filter(x => x.evId === id);
    photos = await getPhotosForEvent(id);
  } else if (type === 'vendors') {
    removed.vPays = D.vPays.filter(p => p.venId === id);
  }
  if (type === 'events' || type === 'vendors') {
    const n = (len, w) => len ? `${len} ${w}${len > 1 ? 's' : ''}` : '';
    const billCount = (removed.expenses || []).reduce((s, x) => s + (x.billIds || []).length, 0);
    const extra = [n(removed.cPays?.length, 'payment'), n(removed.expenses?.length, 'expense'),
                   n(removed.vPays?.length, 'payment'), n(photos.length, 'photo'), n(billCount, 'bill photo')].filter(Boolean);
    const ok = await askSheet({
      title: `Delete ${rec.name}? – हटवायचे का?`,
      message: extra.length ? `This also deletes ${extra.join(', ')} recorded for it.` : '',
      actions: [{ label: 'Delete – हटवा', value: true, style: 'btn-danger' }]
    });
    if (!ok) return;
  }

  // Bill photos go with their expenses (and come back with Undo)
  for (const x of [...(removed.expenses || []), ...(removed.drafts || [])]) {
    if ((x.billIds || []).length) photos.push(...await getBillsForExpense(x.id));
  }

  const deletions = Object.entries(removed).flatMap(([store, recs]) => recs.map(r => ({ store: storeOf(store), id: r.id, expected: r })));
  deletions.push(...photos.map(p => ({ store: 'photos', id: p.id, expected: p })));
  const closed = type === 'vPays' && rec.billKey && D.expenses.find(x => x.id === rec.billKey && x.adj) || null, reopened = closed && withAdj(closed, 0);   // 6.9.0
  if (closed) deletions.push({ store: 'expenses', record: reopened, expected: closed });
  await commitChanges(deletions, { check: true, ...(closed ? { extraStores: ['events', 'vendors'] } : {}) });
  if (closed) D.expenses = D.expenses.map(x => x.id === closed.id ? reopened : x);
  for (const [store, recs] of Object.entries(removed)) {
    const ids = new Set(recs.map(r => r.id));
    D[store] = D[store].filter(x => !ids.has(x.id));
  }
  changesChannel?.postMessage('changed');

  // Deleting the record whose page is open → leave that page
  const leaving = (type === 'events' && CT === 'evdetail' && curRef === id) ||
                  (type === 'vendors' && CT === 'vendetail' && curRef === id);
  if (leaving) goBack(type === 'events' ? 'events' : 'vendors');
  else refreshCurrent();

  showToast('Deleted – हटवले', 'success', {
    label: 'Undo – परत',
    run: async () => {
      const restores = Object.entries(removed).flatMap(([store, recs]) => recs.map(record => ({ store: storeOf(store), record, expected: null })));
      restores.push(...photos.map(record => ({ store: 'photos', record, expected: null })));
      if (closed) { const { _rev, ...was } = closed; restores.push({ store: 'expenses', record: was, expected: reopened }); }
      await commitChanges(restores, { check: true, extraStores: ['events', 'vendors'] });
      await loadAll(); changesChannel?.postMessage('changed');
      refreshCurrent();
      showToast('Restored – परत आणले');
    }
  });
}

// Delete from inside an edit sheet: close the sheet first, then delete with Undo
async function deleteFromSheet(type, idField) {
  const id = qv(idField);
  await closeOverlay();
  if (id) deleteRow(type, id);
}

/* ── PHOTOS ──────────────────────────────────────── */
function triggerPhoto(evId, camera = false) {
  pendingPhotoEvId = evId;
  q(camera ? 'photo-cam' : 'photo-input').click();
}

async function handlePhotoInput(files) {
  if (!files.length || !pendingPhotoEvId) return;
  const ev = D.events.find(e => e.id === pendingPhotoEvId); if (!ev) return;

  showLoading(true);
  try {
    const expected = { ...ev };
    const urls = [];
    for (const file of Array.from(files)) urls.push(await readFileAsDataUrl(file));
    const saved = await saveEventPhotos(expected, urls);
    D.events = D.events.map(e => e.id === saved.id ? saved : e);
    changesChannel?.postMessage('changed');
    showToast('Photo added – फोटो जोडला');
    showEvDetail(pendingPhotoEvId, { fromHistory: true });
  } finally {
    showLoading(false);
    q('photo-input').value = '';
  }
}

function readFileAsDataUrl(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload  = e => res(e.target.result);
    r.onerror = () => rej(new Error('Read failed'));
    r.readAsDataURL(file);
  });
}

// Full-screen photo; onDelete (optional) runs when its Delete button is tapped
function openLightbox(src, onDelete) {
  lbOnDelete = onDelete || null;
  q('lb-delete').hidden = !onDelete;
  q('lb-img').src = src;
  q('lightbox').style.display = 'flex';
  q('lightbox').classList.add('active');
  openOverlay(() => { q('lightbox').style.display = 'none'; q('lightbox').classList.remove('active'); lbOnDelete = null; });
}

function openEventPhoto(evId, photoId) {
  const photos = document.querySelectorAll(`[data-action="lightbox"][data-evid="${CSS.escape(evId)}"]`);
  const ids    = Array.from(photos).map(p => p.dataset.photoid);
  const idx    = ids.indexOf(photoId);
  lightboxState = { evId, photoIds: ids, idx: Math.max(0, idx) };
  const src = photos[lightboxState.idx]?.src;
  if (src) openLightbox(src, deleteCurrentPhoto);
}

async function deleteCurrentPhoto() {
  const { evId, photoIds, idx } = lightboxState;
  const photoId = photoIds[idx];
  const ok = await askSheet({
    title: 'Delete photo? – फोटो हटवायचा का?',
    message: 'This cannot be undone.',
    actions: [{ label: 'Delete – हटवा', value: true, style: 'btn-danger' }]
  });
  if (!ok) return;
  const ev = D.events.find(e => e.id === evId);
  if (!ev) throw new Error('Event was removed. Refresh before changing its photos.');
  const record = { ...ev, photoIds: (ev.photoIds || []).filter(id => id !== photoId) };
  await commitChanges([{ store: 'events', record, expected: ev }, { store: 'photos', id: photoId, unchecked: true }], { check: true });
  D.events = D.events.map(e => e.id === evId ? record : e);
  changesChannel?.postMessage('changed');
  await closeOverlay();
  showToast('Photo deleted – फोटो हटवला');
  showEvDetail(evId, { fromHistory: true });
}

/* ── LINK EXPENSES TO VENDOR ─────────────────────── */
function openLinkModal(venId) {
  const vn = D.vendors.find(v => v.id === venId); if (!vn) return;
  const unlinked = D.expenses.filter(x => !x.venId);
  if (!unlinked.length) { showToast('No unlinked expenses – न जोडलेले खर्च नाही'); return; }

  q('link-ven-id').value = venId;
  q('link-exp-list').innerHTML = unlinked.map(x => {
    const ev       = D.events.find(e => e.id === x.evId);
    const sameSpec = vn.specialty && x.head === vn.specialty;
    const sameCat  = x.cat === vn.cat;
    return `<label class="check-row">
      <input type="checkbox" value="${esc(x.id)}" ${sameSpec ? 'checked' : ''}>
      <div style="flex:1;min-width:0">
        <div class="title-sm">${esc(x.head)}</div>
        <div class="meta"><span data-nl>${esc(ev?.name || '—')}</span> · ${fmtDate(x.date)} · ${fmtCurrency(x.amt)}</div>
        <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">
          <span class="chip ${sameCat ? 'info' : ''}">${esc(x.cat)}</span>
          ${sameSpec ? `<span class="chip pos">${tr('Matches', 'जुळते')}</span>` : ''}
        </div>
      </div>
    </label>`;
  }).join('');
  openSheet('link-modal');
}

async function saveLinkExpenses() {
  const venId   = qv('link-ven-id');
  const checked = [...document.querySelectorAll('#link-exp-list input[type=checkbox]:checked')].map(cb => cb.value);
  if (!checked.length) { showToast('Select an expense – खर्च निवडा', 'error'); return; }

  const edits = checked.map(id => D.expenses.find(e => e.id === id)).filter(Boolean).map(expected => ({
    store: 'expenses', expected, record: { ...expected, venId, pay: expected.pay || 'paid' }
  }));
  await commitChanges(edits, { check: true, extraStores: ['events', 'vendors'] });
  await loadAll();
  closeModals();
  showToast(`${checked.length} expense${checked.length > 1 ? 's' : ''} linked – जोडले`);
  refreshCurrent();
}

/* ── EXPORT / IMPORT ─────────────────────────────── */
// Opens the phone's share sheet (WhatsApp, Drive, email…) so the backup leaves the
// phone; where sharing files isn't supported (most desktops) it downloads instead.
const MAX_BACKUP_BYTES = 300 * 1024 * 1024;
// Settings that travel with a backup (G-15). Per-device choices (error-report consent, PIN, drafts) do not.
const BACKUP_PREFS = ['ffv2_theme', 'ffv2_lang', 'ffv2_period', 'ffv2_lastexp', 'ffv2_profile'];
function backupPrefs() {
  const prefs = {};
  for (const k of BACKUP_PREFS) { try { const v = localStorage.getItem(k); if (v !== null) prefs[k] = v; } catch {} }
  return prefs;
}
function restorePrefs(prefs) {
  if (!prefs || typeof prefs !== 'object') return;
  for (const k of BACKUP_PREFS) if (typeof prefs[k] === 'string' && prefs[k].length < (k === 'ffv2_profile' ? 6000 : 2000)) { try { localStorage.setItem(k, prefs[k]); } catch {} }
  if (['light', 'dark'].includes(prefs.ffv2_theme)) applyTheme(prefs.ffv2_theme);
  if (typeof prefs.ffv2_lang === 'string') { try { setLang(prefs.ffv2_lang); } catch {} }
  period = readPref('ffv2_period', period);
  syncSettingsUI();
}

async function exportData() {
  if (!launched || q('pin-screen').classList.contains('active')) { showToast('Unlock the app before exporting.', 'error'); return; }
  let file, text;
  showLoading(true);
  try {
    const payload = { ...await exportAllData(), prefs: backupPrefs() };
    text = JSON.stringify(payload);
    file = new File([text], `caterdesk-backup-${today()}.json`, { type: 'application/json' });
  } finally { showLoading(false); }

  // The share menu always gets the .txt copy (same content; CaterDesk imports both). Android Chrome says it
  // can share a .json file (canShare is true) but then refuses it with "Permission denied", because .json is
  // not on its list of shareable file types; .txt is. Building a backup with photos takes longer than Android allows
  // between a tap and opening the share sheet, so the user picks where it goes with a fresh tap here.
  let how = 'download', refused = '';
  const asText = new File([text], `caterdesk-backup-${today()}.txt`, { type: 'text/plain' });
  const shareable = navigator.canShare?.({ files: [asText] }) ? asText : null;
  if (shareable) {
    const size = file.size > 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.ceil(file.size / 1024)} KB`;
    // The share menu is opened inside the Share tap itself; opening it after the sheet closes is refused on Android
    const why = e => ({ refused: `${e?.name || 'Error'}${e?.message ? ': ' + String(e.message).slice(0, 120) : ''}` });
    const share = () => {
      try { return navigator.share({ files: [shareable], title: 'CaterDesk backup', text: `CaterDesk backup ${fmtDate(today())}` }).then(() => 'shared', e => e?.name === 'AbortError' ? 'aborted' : why(e)); }
      catch (e) { return Promise.resolve(why(e)); }
    };
    const where = await askSheet({
      title: 'Backup ready – बॅकअप तयार',
      message: `${size}. Share sends it to another app (Drive, WhatsApp, Files); Save to phone downloads it here. A copy outside this phone is what protects you.`,
      actions: [
        { label: 'Share – Drive, Files, WhatsApp – पाठवा', run: share, style: 'btn-primary' },
        { label: 'Save to phone (Downloads) – फोनवर जतन', value: 'download', style: 'btn-secondary' }
      ]
    });
    const outcome = await where;
    if (!outcome || outcome === 'aborted') return;   // cancelled or closed the share menu: nothing was saved
    if (outcome === 'shared') how = 'shared';
    else if (outcome.refused) refused = outcome.refused;   // phone refused: save to Downloads and say why
  }
  if (how === 'download') {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  lastExport = new Date().toISOString();
  await setMeta('last_export', lastExport);
  const size = file.size > 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.ceil(file.size / 1024)} KB`;
  await setMeta('last_export_how', how);
  // Three different facts: the file was handed to another app (we can't see whether that app stored it), or a
  // download was started (the browser saves it; we can't see the file). Neither is a confirmed copy outside the phone.
  showToast(how === 'shared' ? `Backup handed to the app you chose (${size}). Check it arrived there, e.g. in Drive. – बॅकअप पाठवला`
    : refused ? `The phone did not open the share menu (${refused}). A download to this phone's Downloads was started instead (${size}).`
    : `Backup download started (${size}). It goes to this phone's Downloads; copy it outside the phone too. – डाउनलोड सुरू`, refused ? 'error' : 'success');
  if (CT === 'home') rHome();
}

/* ── ENCRYPTED BACKUP FILE (recovery key) ── */
/* A backup can be saved as an encrypted file (.cdbk) that only the recovery key opens: the step before encrypted
   Google Drive backups, and safe to keep anywhere. The key is made on this phone, shown once, and must be typed
   back in full before it is used. This phone keeps it so it can encrypt without asking, as a key that can be used
   but not read back out. It is never in a backup, never sent anywhere, and without it nobody can open the files. */
let rkDraft = null;
// The key and its id are one record, written in one step, so a backup can never be labelled with another key's id
const keyPair = v => v && v.key instanceof CryptoKey && typeof v.id === 'string' && /^[0-9a-f]{16}$/.test(v.id) ? { key: v.key, id: v.id } : null;
async function backupKey() {
  const v = await getMeta('backup_key');
  if (v instanceof CryptoKey) {
    // Set up by an earlier 4.29.0 test build as two records: join them into one, in a single transaction
    const id = await getMeta('backup_key_id'), pair = keyPair({ key: v, id });
    if (!pair) return null;
    await commitChanges([{ store: 'meta', record: { id: 'backup_key', value: pair } }, { store: 'meta', id: 'backup_key_id' }]);
    return pair;
  }
  return keyPair(v);
}
async function refreshEncMeta() {
  const k = await backupKey();
  q('enc-meta').textContent = k ? `· recovery key set (${k.id.slice(0, 4).toUpperCase()}…)` : '· not set up';
}
// Forget every shown or typed copy of a key once its sheet is done: finished, closed, cancelled or Back
function clearKeySetup() { rkDraft = null; q('rk-key').textContent = ''; q('rk-typed').value = ''; q('rk-result').textContent = ''; }
async function openKeySetup() {
  // Replacing a working key is a deliberate, confirmed step; the current key stays in use until the new one is verified
  const k = await backupKey();
  if (k && !await askSheet({ title: 'Replace the recovery key? – की बदलायची?',
    message: `A recovery key is already set up (${k.id.slice(0, 4).toUpperCase()}…). Every encrypted backup saved so far opens only with that key, and after a change this phone will ask for it when restoring one of them. Keep the current key safe. It stays in use until the new key has been typed back correctly.`,
    actions: [{ label: 'Make a new key – नवीन की', value: true, style: 'btn-danger' }] })) return;
  rkDraft = await newRecoveryKey();
  q('rk-key').textContent = rkDraft.text;
  q('rk-step1').hidden = false; q('rk-step2').hidden = true;
  q('rk-written').checked = false; q('btn-rk-next').disabled = true;
  q('rk-typed').value = ''; q('rk-result').textContent = '';
  openSheet('rk-modal', clearKeySetup);
}
function keySetupNext() { q('rk-step1').hidden = true; q('rk-step2').hidden = false; q('rk-key').textContent = ''; q('rk-typed').focus(); }
async function keySetupVerify() {
  if (!rkDraft) return;
  const typed = q('rk-typed').value, wrong = differingGroups(rkDraft.text, typed);
  if (wrong.length) {
    q('rk-result').textContent = wrong.length > 4 ? 'This does not match the key shown. Check it against what you wrote down. – जुळत नाही'
      : `Group${wrong.length > 1 ? 's' : ''} ${wrong.join(', ')} ${wrong.length > 1 ? 'do' : 'does'} not match what was shown. Correct ${wrong.length > 1 ? 'them' : 'it'} from what you wrote down. – जुळत नाही`;
    return;
  }
  let raw;
  try { raw = await parseRecoveryKey(typed); } catch (e) { q('rk-result').textContent = e.message; return; }
  const id = await keyIdOf(raw);
  if (id !== await keyIdOf(rkDraft.raw)) { q('rk-result').textContent = 'This does not match the key shown.'; return; }
  // Typed in full and identical: keep it on this phone (usable, not readable) and forget the shown copy
  const replaced = (await backupKey())?.id;
  // One record, one write: if it fails or the app closes, the current key (or none) stays complete and in use
  try { await setMeta('backup_key', { key: await importBackupKey(raw), id }); }
  catch (e) { q('rk-result').textContent = `The new key could not be saved (${e.message || e}). ${replaced ? 'The current key is still in use.' : 'Try again.'}`; return; }
  clearKeySetup();
  closeModals(); await refreshEncMeta();
  showToast(replaced && replaced !== id
    ? 'New recovery key is in use. Keep the old key too: encrypted backups saved before today still need it. – नवीन की'
    : 'Encrypted backup is set up. Keep the recovery key safe: without it, encrypted backups cannot be opened. – तयार');
}
/* Encrypted backup: the same backup as the readable one, encrypted with the recovery key (D1 .cdbk format).
   'phone': downloaded to this phone. 'drive': handed to Android's share menu, where the owner picks Google Drive (or any
   app), the account and the folder; CaterDesk uses no Google sign-in for this. Android's share menu refuses file types
   it does not know (.cdbk), so the shared copy is named .cdbk.txt; the bytes are the same encrypted file, and Restore
   recognises it by its contents. CaterDesk cannot see whether the other app kept the file, so it never says "saved". */
const SHARE_PROBE = () => new File(['x'], 'probe.txt', { type: 'text/plain' });
async function exportEncrypted(target = 'phone') {
  if (!launched || q('pin-screen').classList.contains('active')) { showToast('Unlock the app before exporting.', 'error'); return; }
  if (target === 'drive' && !navigator.canShare?.({ files: [SHARE_PROBE()] })) {
    showToast('This device cannot hand files to Google Drive from CaterDesk. Use "Backup to phone", then upload that file in the Drive app. Nothing was saved.', 'error');
    return;
  }
  const k = await backupKey();
  if (!k) { showToast('Set up the recovery key first: backups are encrypted with it.'); openKeySetup(); return; }
  let file;
  showLoading(true);
  try {
    const json = JSON.stringify({ ...await exportAllData(), prefs: backupPrefs() });
    const out = await encryptBackup(k.key, k.id, json, { appVersion: APP_BUILD });
    const stamp = localStamp();
    file = target === 'drive'
      ? new File(out.parts, `caterdesk-backup-${stamp}.cdbk.txt`, { type: 'text/plain' })
      : new File(out.parts, `caterdesk-backup-${stamp}.cdbk`, { type: 'application/octet-stream' });
  } catch (e) { showToast(`The encrypted backup could not be made (${e.message || e}). Nothing was saved.`, 'error'); return; }
  finally { showLoading(false); }
  const size = file.size > 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.ceil(file.size / 1024)} KB`;
  let how = 'download';
  if (target === 'drive') {
    // Android opens the share menu only straight from a tap, and building a backup takes longer than it allows: one more tap
    const why = e => ({ refused: `${e?.name || 'Error'}${e?.message ? ': ' + String(e.message).slice(0, 120) : ''}` });
    const share = () => { try { return navigator.share({ files: [file], title: 'CaterDesk encrypted backup' }).then(() => 'shared', e => e?.name === 'AbortError' ? 'aborted' : why(e)); } catch (e) { return Promise.resolve(why(e)); } };
    const outcome = await (await askSheet({ title: 'Backup to Google Drive – ड्राइव्हवर बॅकअप',
      message: `Encrypted backup ready (${size}). Tap Share, choose Drive, then pick your Google account and folder and tap Save.\n\nDrive shows it as a .txt file. It is encrypted: it opens only in CaterDesk, with your recovery key.`,
      actions: [{ label: 'Share to Google Drive – पाठवा', style: 'btn-primary', run: share }] }));
    if (!outcome || outcome === 'aborted') return;   // cancelled: nothing was handed anywhere, nothing recorded
    if (outcome.refused) { showToast(`This phone did not open the share menu (${outcome.refused}). Nothing was saved. Use "Backup to phone", then upload that file in the Drive app.`, 'error'); return; }
    how = 'shared';
  } else {
    const url = URL.createObjectURL(file), a = document.createElement('a'); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  lastExport = new Date().toISOString(); await setMeta('last_export', lastExport); await setMeta('last_export_how', how);
  showToast(how === 'shared'
    ? `Encrypted backup handed to the app you chose (${size}). CaterDesk cannot see whether it was saved: check it is in your Drive.`
    : `Encrypted backup download started (${size}). Check it is in this phone's Downloads, and keep a copy outside the phone too.`);
  if (CT === 'home') rHome();
}
// Ask for the recovery key (restoring on any device). Resolves with the key, or null if cancelled.
function askRecoveryKey(keyId) {
  return new Promise(resolve => {
    q('rki-typed').value = ''; q('rki-result').textContent = '';
    let done = false;
    // The typed key is never left in the page once the prompt is answered, closed, cancelled or Back
    const forget = () => { q('rki-typed').value = ''; q('rki-result').textContent = ''; };
    const finish = v => { forget(); if (done) return; done = true; q('btn-rki-ok').onclick = null; resolve(v); };
    q('btn-rki-ok').onclick = async () => {
      let raw;
      try { raw = await parseRecoveryKey(q('rki-typed').value); } catch (e) { q('rki-result').textContent = e.message; return; }
      if (await keyIdOf(raw) !== keyId) { q('rki-result').textContent = 'This backup was made with a different recovery key.'; return; }
      // Mark it answered before closing: closing the sheet runs its "cancelled" callback, which must not win
      const key = await importBackupKey(raw); done = true; q('btn-rki-ok').onclick = null; forget();
      closeOverlay().then(() => resolve(key));
    };
    openSheet('rki-modal', () => finish(null));
  });
}
// An encrypted backup file → the backup JSON text (the stored key if it is the one used, else the typed one)
async function openEncrypted(bytes) {
  const { header } = readHeader(bytes);
  const k = await backupKey();
  const key = k && k.id === header.keyId ? k.key : await askRecoveryKey(header.keyId);
  if (!key) return null;
  showLoading(true);
  try { return await decryptBackup(key, header.keyId, bytes); } finally { showLoading(false); }
}

/* Before a restore replaces this phone's data: if there is anything Replace would remove (events, bills,
   drafts, vendors, payments, photos, the menu library or business details), the owner saves a copy of it first and
   confirms that copy is saved. The browser cannot tell whether a download was kept, so nothing is replaced until
   the owner says it is there. Resolves true to go ahead, false to stop (nothing changed), null if it stopped with its own message.
   With a recovery key set up, the copy is encrypted with it (.cdbk, the same file as Backup to phone: it opens only in
   CaterDesk, with that key, and the key is never in it). Without a key, or if the owner deliberately chooses it after a
   warning, the copy is a readable file. If the encrypted copy cannot be made, nothing is replaced. */
async function safetyCopyFirst() {
  const now = { ...await exportAllData(), prefs: backupPrefs() };
  const records = Object.values(now.manifest?.counts || {}).reduce((n, c) => n + (Number(c) || 0), 0);
  const profile = typeof now.prefs.ffv2_profile === 'string' && now.prefs.ffv2_profile.trim() && now.prefs.ffv2_profile.trim() !== '{}';
  if (!records && !profile) return true;   // nothing on this phone that Replace would remove
  const stamp = localStamp();
  const what = [records ? `${records} record${records > 1 ? 's' : ''}` : '', profile ? 'business details' : ''].filter(Boolean).join(' and ');
  const k = await backupKey();
  const READABLE_WARN = 'The copy is a plain backup file, not encrypted: anyone who opens it can read your business records. Keep it private.';
  let kind = await askSheet({ title: 'First, save a copy of this phone\'s data – आधी प्रत',
    message: `Replace removes what is on this phone now (${what}). Save a copy first so it can be brought back.\n\n` + (k
      ? `The copy is encrypted with your recovery key (${k.id.slice(0, 4).toUpperCase()}…): it opens only in CaterDesk, with that key.`
      : `${READABLE_WARN}\nTo make this copy encrypted, cancel and set up the recovery key in Backup & Recovery first.`),
    actions: k
      ? [{ label: 'Save a copy to this phone – प्रत जतन', value: 'enc', style: 'btn-primary' },
        { label: 'Readable copy instead (not encrypted) – साधी प्रत', value: 'plain-ask', style: 'btn-secondary' }]
      : [{ label: 'Save a copy to this phone – प्रत जतन', value: 'plain', style: 'btn-primary' }] });
  // The readable copy with a key set up is an emergency option: say plainly what it means before saving it
  if (kind === 'plain-ask') kind = await askSheet({ title: 'Save a readable copy? – साधी प्रत?',
    message: `${READABLE_WARN}\n\nUse it only if the encrypted copy cannot be saved or opened on this phone. Delete it once you no longer need it.`,
    actions: [{ label: 'Save a readable copy – साधी प्रत जतन', value: 'plain', style: 'btn-danger' }] });
  if (kind !== 'enc' && kind !== 'plain') return false;
  let file;
  if (kind === 'enc') {
    showLoading(true);
    try {
      const out = await encryptBackup(k.key, k.id, JSON.stringify(now), { appVersion: APP_BUILD });
      file = new File(out.parts, `caterdesk-before-restore-${stamp}.cdbk`, { type: 'application/octet-stream' });
    } catch (e) {
      showToast(`The encrypted copy could not be made (${e?.message || e}). Nothing was replaced. Try again, or choose the readable copy.`, 'error');
      return null;   // its own message is showing: the caller adds none
    } finally { showLoading(false); }
  } else file = new File([JSON.stringify(now)], `caterdesk-before-restore-${stamp}.json`, { type: 'application/json' });
  for (;;) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    const answer = await askSheet({ title: 'Is the copy saved? – प्रत जतन झाली?',
      message: `Check that ${file.name} is in this phone's Downloads (or where your browser saves files). Only then replace. If it is not there, cancel: nothing will be replaced.`
        + (kind === 'enc' ? '\n\nTo bring it back later: Restore backup, choose this file; it opens with your recovery key.' : ''),
      actions: [{ label: 'The copy is saved – replace now – बदला', value: 'go', style: 'btn-danger' },
        { label: 'Save the copy again – पुन्हा', value: 'again', style: 'btn-secondary' }] });
    if (answer === 'go') return true;
    if (answer !== 'again') return false;
  }
}

/* A backup's text (from a file or from Google Drive) → checked, previewed, then merged or replacing this phone's data.
   Throws a plain-language reason if it is not a usable backup; nothing is changed until the owner chooses. Replace
   first asks for a confirmed copy of this phone's data whenever there is any (safetyCopyFirst). */
async function restoreText(text, { safetyCopy = false } = {}) {
  let payload;
  try { payload = JSON.parse(text); }
  catch { throw new Error('This file is not a CaterDesk backup, or it is cut off. Your data was not changed.'); }
  const info = await inspectBackup(payload);   // throws a plain-language reason; nothing is changed
  const c = info.counts;
  const made = info.exportedAt ? `Made ${fmtDate(localDay(info.exportedAt))}${info.appVersion ? ` · CaterDesk v${info.appVersion}` : ''}` : 'Older backup';
  const counts = `${c.events} events · ${c.expenses} expenses · ${c.cPays} client payments · ${c.vendors} vendors · ${c.vPays} vendor payments · ${c.photos} photos`;
  const check = info.verified ? '✓ Checked: complete and undamaged' : 'Made by an older version: it cannot be checked for damage, but every record is still validated before import.';
  // What is on this phone now, and what Replace would remove: records here that the backup does not have
  const STORES = [['events', 'event'], ['expenses', 'expense'], ['cPays', 'client payment'], ['vendors', 'vendor'], ['vPays', 'vendor payment']];
  const nowText = STORES.map(([k, l]) => `${(D[k] || []).length} ${l}s`).join(' · ');
  const gone = STORES.map(([k, l]) => { const ids = new Set((Array.isArray(payload[k]) ? payload[k] : []).map(r => r?.id));
    const list = (D[k] || []).filter(r => !ids.has(r.id)); return { k, l, list }; }).filter(g => g.list.length);
  const goneEvents = gone.find(g => g.k === 'events')?.list || [];
  const goneText = gone.length ? `Replace would remove ${gone.map(g => `${g.list.length} ${g.l}${g.list.length > 1 ? 's' : ''}`).join(', ')} that the backup does not have${goneEvents.length ? ` (events: ${goneEvents.slice(0, 3).map(e => e.name || 'unnamed').join(', ')}${goneEvents.length > 3 ? ` and ${goneEvents.length - 3} more` : ''})` : ''}; records in both are set back to the backup's version.`
    : 'Everything on this phone is also in the backup; Replace sets each record back to the backup\'s version.';
  const mode = await askSheet({
    title: 'Import backup – आयात',
    message: `Backup: ${made}\n${counts}\n${check}\n\nThis phone now: ${nowText}\n${goneText}\n\nMerge adds the backup's records and removes nothing: everything added on this phone since the backup stays.
Replace makes this phone exactly like the backup: everything added since it was made is removed${safetyCopy ? '; if this phone has data, you will save a copy of it before anything is replaced' : ''}.`,
    actions: [
      { label: 'Merge – जोडा', value: 'merge', style: 'btn-secondary' },
      { label: 'Replace all data – सर्व बदला', value: 'replace', style: 'btn-danger' }
    ]
  });
  if (!mode) return false;
  if (mode === 'replace' && safetyCopy) { const ok = await safetyCopyFirst(); if (ok !== true) { if (ok === false) showToast('Not replaced. Your data was not changed.'); return false; } }

  showLoading(true);
  try {
    const { repaired = 0 } = await importAllData(payload, mode) || {};
    if (mode === 'replace') restorePrefs(payload.prefs);   // merge keeps this phone's settings
    await loadAll();
    changesChannel?.postMessage('changed');
    go('home');
    renderPage('home');
    showToast(mode === 'merge' && !repaired ? 'Merged: nothing on this phone was removed. To go back to the backup exactly, import it again with Replace. – जोडले' : repaired ? `Imported. ${repaired} bill${repaired > 1 ? 's were' : ' was'} linked to a purchase on another event; the bill${repaired > 1 ? 's are' : ' is'} kept, the link removed. – आयात झाली` : 'Imported – आयात झाली');
  } finally { showLoading(false); }
  return true;
}

async function handleImport(file) {
  if (!launched || q('pin-screen').classList.contains('active')) return;
  if (!file) return;
  // Bounded read (G-28): a backup with many bill photos is a few hundred MB at most
  if (file.size > MAX_BACKUP_BYTES) { showToast('This file is too large to be a CaterDesk backup. Your data was not changed.', 'error'); q('import-input').value = ''; return; }
  const reader = new FileReader();
  reader.onload = async e => {
    try {
      let text;
      const bytes = new Uint8Array(e.target.result);
      if (bytes[0] === 0x43 && bytes[1] === 0x44 && bytes[2] === 0x42 && bytes[3] === 0x4b) {   // "CDBK": encrypted
        text = await openEncrypted(bytes);
        if (text === null) return;   // no key given: nothing changed
      } else text = new TextDecoder().decode(bytes);
      await restoreText(text, { safetyCopy: true });
    } catch (err) {
      showToast(err.message || 'Import failed. Existing data was kept. – आयात अयशस्वी', 'error');
      console.error(err);
    } finally {
      showLoading(false);
      q('import-input').value = '';
    }
  };
  reader.readAsArrayBuffer(file);
}

/* ── GOOGLE DRIVE BACKUP (design D2) ── */
/* Hidden until the owner's Google client ID is set (drive-config.js) on a registered address. The Google sign-in
   library is loaded only when this sheet opens. Two records are kept apart: the last attempt (any result) and the
   last verified backup; a failed attempt never changes the verified one. Drive is never read automatically. */
const driveOn = () => drive.driveAvailable(DRIVE_CLIENT_ID, DRIVE_ORIGINS);
let driveBusy = false;
const mbText = n => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.ceil(n / 1024))} KB`;
const driveWhen = iso => { const d = new Date(iso); return `${fmtDate(localDay(d))}, ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`; };
async function refreshDriveMeta() {
  q('btn-drive').hidden = !driveOn();
  if (!driveOn()) return;
  const v = await getMeta('drive_last_verified');
  const days = v?.at ? daysSince(localDay(new Date(v.at))) : null;
  q('drive-meta').textContent = days === null ? '· no backup yet' : days === 0 ? '· verified today' : `· verified ${days}d ago`;
}
const driveButtons = () => ['btn-drive-backup', 'btn-drive-restore', 'btn-drive-connect', 'btn-drive-disconnect'].forEach(id => { q(id).disabled = driveBusy; });
async function renderDrive() {
  driveButtons();
  const [v, a] = await Promise.all([getMeta('drive_last_verified'), getMeta('drive_last_attempt')]);
  const lines = [drive.connected() ? 'Connected for this session.' : 'Not connected on this phone.',
    v ? `Last verified backup: ${driveWhen(v.at)} · ${mbText(v.size)} · key ${String(v.keyId).slice(0, 4).toUpperCase()}…` : 'No verified backup on Drive yet.'];
  if (a && !a.ok && (!v || a.at > v.at)) lines.push(`Last attempt ${driveWhen(a.at)} failed: ${a.reason}`);
  q('drive-status').textContent = lines.join('\n');
  q('btn-drive-connect').hidden = drive.connected();
  q('btn-drive-disconnect').hidden = !drive.connected();
}
function openDrive() {
  if (!driveOn()) return;
  q('drive-progress').textContent = '';
  openSheet('drive-modal');
  renderDrive();
  drive.loadGis().catch(() => {});   // ready before the owner taps Connect (Google opens its popup only inside a tap)
}
// Run Drive work, signing in first if needed (called straight from a tap). One job at a time.
async function withDrive(job) {
  if (driveBusy) return;
  if (!launched || q('pin-screen').classList.contains('active')) { showToast('Unlock the app first.', 'error'); return; }
  driveBusy = true; driveButtons(); q('drive-progress').textContent = '';
  try {
    if (!drive.connected()) { q('drive-progress').textContent = 'Connecting to Google…'; await drive.loadGis(); await drive.signIn(DRIVE_CLIENT_ID); }
    await job();
  } catch (e) {
    q('drive-progress').textContent = e.message || String(e);
    if (!(e instanceof drive.DriveError) || e.code !== 'cancelled') showToast(e.message || String(e), 'error');
    if (!(e instanceof drive.DriveError)) console.error(e);
  } finally { driveBusy = false; renderDrive(); refreshDriveMeta(); }
}
const hexOf = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function driveBackupNow() {
  if (driveBusy) return;
  const k = await backupKey();
  if (!k) { closeModals(); showToast('Set up the recovery key first: Drive backups are encrypted with it.'); openKeySetup(); return; }
  await withDrive(async () => {
    const at = new Date().toISOString(), say = t => { q('drive-progress').textContent = t; };
    try {
      say('Preparing backup…');
      const json = JSON.stringify({ ...await exportAllData(), prefs: backupPrefs() });
      say('Encrypting…');
      const out = await encryptBackup(k.key, k.id, json, { appVersion: APP_BUILD, createdAt: at });
      const blob = new Blob(out.parts, { type: 'application/octet-stream' });
      let bytes = new Uint8Array(await blob.arrayBuffer());
      await checkEnds(k.key, k.id, bytes);   // never upload a file this key cannot open
      const sha256 = hexOf(await crypto.subtle.digest('SHA-256', bytes)); bytes = null;
      say('Checking Google Drive…');
      const folder = await drive.ensureFolder();
      if (await drive.freeSpace() < blob.size) throw new drive.DriveError('full', `Google Drive storage is full: this backup needs ${mbText(blob.size)}. Free some space in Drive; nothing was deleted.`);
      let tag = await getMeta('drive_device');
      if (!tag) { tag = hexOf(crypto.getRandomValues(new Uint8Array(3))); await setMeta('drive_device', tag); }
      const d = new Date(at), pad = n => String(n).padStart(2, '0');
      const name = `CaterDesk-backup-${localDay(d)}-${pad(d.getHours())}${pad(d.getMinutes())}-${tag}.cdbk`;
      const file = await drive.uploadBackup(folder, blob, { name, sha256,
        appProperties: { caterdesk: '1', format: '1', keyId: k.id, createdAt: at, appVersion: APP_BUILD },
        onProgress: (sent, total) => say(sent < total ? `Uploading ${mbText(sent)} of ${mbText(total)}…` : 'Checking upload…') });
      await setMeta('drive_last_verified', { at, id: file.id, name: file.name, size: file.size, keyId: k.id });
      await setMeta('drive_last_attempt', { at, ok: true });
      // Tidy older copies into Drive's bin; a backup that is saved and verified stays a success even if this fails
      let moved = 0;
      try { for (const id of drive.toPrune(await drive.listBackups(folder))) { await drive.trash(id); moved++; } } catch { /* tried again next time */ }
      say(`Saved to Drive and verified · ${driveWhen(at)}`);
      showToast(`Saved to Google Drive and verified (${mbText(file.size)}).${moved ? ` ${moved} older cop${moved > 1 ? 'ies' : 'y'} moved to Drive's bin.` : ''} – ड्राइव्हवर जतन`);
    } catch (e) {
      await setMeta('drive_last_attempt', { at, ok: false, reason: e.message || String(e) });
      throw e;
    }
  });
}
async function driveRestore() {
  await withDrive(async () => {
    q('drive-progress').textContent = 'Looking for backups…';
    const folder = await drive.ensureFolder({ create: false });
    const files = folder ? await drive.listBackups(folder) : [];
    if (!files.length) { q('drive-progress').textContent = 'No CaterDesk backups were found on this Google Drive.'; return; }
    q('drive-progress').textContent = '';
    const pick = await askSheet({ title: 'Restore from Google Drive – परत आणा',
      message: `${files.length} backup${files.length > 1 ? 's' : ''} on Drive${files.length > 8 ? '; the 8 newest are shown' : ''}. Pick one. Nothing changes until you choose Merge or Replace.`,
      actions: files.slice(0, 8).map((f, i) => ({ label: `${driveWhen(f.createdAt)} · ${mbText(f.size)}${f.appVersion ? ` · v${f.appVersion}` : ''}`, value: f, style: i ? 'btn-secondary' : 'btn-primary' })) });
    if (!pick) return;
    // The key is checked before anything is downloaded: this phone's key if it made the backup, else the typed one
    const k = await backupKey();
    const key = k && k.id === pick.keyId ? k.key : await askRecoveryKey(pick.keyId);
    if (!key) return;
    q('drive-progress').textContent = `Downloading ${mbText(pick.size)}…`;
    const bytes = await drive.downloadBackup(pick.id, MAX_BACKUP_BYTES);
    let text;
    showLoading(true);
    try { text = await decryptBackup(key, pick.keyId, bytes); } finally { showLoading(false); }
    q('drive-progress').textContent = '';
    // The import preview is shown on its own, and the app is on Home afterwards
    if (q('drive-modal').classList.contains('active')) await closeOverlay();
    await restoreText(text, { safetyCopy: true });
  });
}
function driveDisconnect() {
  drive.signOut();
  q('drive-progress').textContent = '';
  renderDrive();
  showToast('Google Drive disconnected on this phone. Backups already on Drive stay there.');
}

/* ── SETTINGS PANEL ──────────────────────────────── */
function openDrawer() {
  const days = lastExport ? daysSince(localDay(lastExport)) : null;
  q('backup-meta').textContent = days === null ? '· never' : days === 0 ? '· today' : `· ${days}d ago`;
  refreshEncMeta();
  refreshDriveMeta();
  q('drawer').classList.add('active');
  q('drawer-toggle').setAttribute('aria-expanded', 'true');
  openOverlay(() => {
    q('drawer').classList.remove('active');
    q('drawer-toggle').setAttribute('aria-expanded', 'false');
  });
}

/* ── EVENT BINDING ───────────────────────────────── */
function bindAllEvents() {
  // Delegated click handler for the entire body
  document.body.addEventListener('click', async e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    e.stopPropagation();
    const action = el.dataset.action;
    const id     = el.dataset.id;

    switch (action) {
      case 'go':           go(id); break;
      case 'quick':
        // All three open right here: cancelling leaves you where you were; saving offers "Open"
        if (id === 'event')   openEvModal();
        if (id === 'expense') openExpModal();
        if (id === 'vendor')  openVenModal();
        if (id === 'qevent')  openQuickEvent();
        if (id === 'say')     openSay();
        break;
      case 'close-modal':
      case 'close-lightbox': dismissOverlay(); break;
      case 'evdetail':     showEvDetail(id); break;
      case 'vendetail':    showVenDetail(id); break;
      case 'open-cpay':    openCPayModal(id); break;
      case 'open-exp':     openExpModal(id); break;
      case 'ven-bill':     openExpModal({ prefill: { venId: id, pay: 'credit' } }); break;
      case 'bill-match':   matchBill(); break;
      case 'open-vpay':    openVPayModal(id, null, el.dataset.bill || '', { amt: Number(el.dataset.amt) || 0, evId: el.dataset.ev || '' }); break;
      case 'menu-edit':    openMenuModal(); break;
      case 'svc-edit':     openServiceSheet(id); break;
      case 'svc-add':      openServiceSheet(); break;
      case 'meal-tab':     showMealTab(id); break;
      case 'menu-approve': openApproveSheet(); break;
      case 'menu-versions': openVersionsSheet(); break;
      case 'menu-send':    openMenuDocSheet(); break;
      case 'svc-use':      useServiceTemplate(id); break;
      case 'kitchen-out':  kitchenToCaterer(id); break;
      case 'lab-edit':     openLabModal(); break;
      case 'sl-add':       labOvDone(); openSimpleLabour(); break;
      case 'sl-edit':      openSimpleLabour(id); break;
      case 'sl-pay':       openSimpleLabour(id, 'pay'); break;
      case 'sl-send':      sendSl(id); break;
      case 'lab-add':      labOvDone(); openAddWorkers(); break;
      case 'lab-new':      labOvAdd = !labOvAdd; redrawLabourCard(); break;
      case 'lab-ov-by':    labOvBy = id === 'day' ? 'day' : 'ven'; redrawLabourCard(); break;
      case 'lab-extra':    labOvDone(); openLabModal(); setLabView('costs'); setTimeout(() => q('btn-lab-extra')?.click(), 320); break;
      case 'dish-assign':  assignDish(Number(id)); break;
      case 'lab-send':     openLabourOrder(id); break;
      case 'lab-reply':    openReply(id); break;
      case 'lab-cook':     labOvDone(); openAddCook(); break;
      case 'cook-menu':    { const ev = D.events.find(e => e.id === curRef); openCookMenu(ev, (ev?.labour?.rows || []).find(r => r.id === id)); break; }
      case 'lab-go':       if (['awaiting', 'partly'].includes(el.dataset.issue) && curRef === id.split('|')[0] && rpCan(id.split('|')[3])) openReply(id.split('|')[3]); else labGo(id); break;
      case 'lab-view':     setLabView(id); break;
      case 'lo-wa':        sendLabourOrder(); break;
      case 'lo-copy':      copyLabourOrder(); break;
      case 'lo-reset-text': if (loDraft) { delete loDraft.text; renderLabourOrder(false); } break;
      case 'lo-keep-text': if (loDraft?.text != null) { loDraft.base = loDraft.auto; loMsg(''); renderLabourOrder(false); } break;
      case 'lo-sent':      loMarkSent(id); break;
      case 'lo-reply':     openReply(loState?.venId, id); break;
      case 'lo-give':      loGive(id); break;
      case 'lo-cancel':    loCancel(); break;
      case 'lo-cxl-send':  loCxlSend(); break;
      case 'lo-cxl-ack':   { const o = loOrder(); if (o) loDo(ev => LO.ackCancel(ev, o.id, loNow()), 'Saved – जतन'); break; }
      case 'lo-withdraw':  { const o = loOrder(); if (o) loDo(ev => LO.withdrawCancel(ev, o.id, loNow()), 'Cancellation taken back – रद्द मागे'); break; }
      case 'lo-days':      { const o = loOrder(); if (o) loDo(ev => LO.checkDays(ev, o.id, loNow()), 'Days checked: send the change and ask them to confirm again – बदल कळवा'); break; }
      case 'lo-again':     loAgain(); break;
      case 'lo-ack-rm':    { const o = loOrder(); if (o) loDo(ev => LO.ackRemoval(ev, o.id, id, loNow()), 'Saved: they accepted the removal – जतन'); break; }
      case 'lo-history':   loHistory(); break;
      case 'lo-delete':    loDelete(); break;
      case 'lo-add-day':   loAddDay(id); break;
      case 'lo-rm-day':    if (loDraft) { delete loDraft.rows[id]; renderLabourOrder(true); } break;
      case 'buy-new':      openBuyModal({ key: id }); break;
      case 'buy-status':   buyAction(id); break;
      case 'order-new':    openOrderModal({ head: id, svc: el.dataset.svc || '' }); break;
      case 'order-remind': remindOrder(el.dataset.ev, id); break;
      case 'order-confirm': confirmOrder(el.dataset.ev, id); break;
      case 'order-status': if (el.dataset.ev && el.dataset.ev !== curRef) { await showEvDetail(el.dataset.ev); } orderAction(id); break;   // from Home: its event first
      case 'recon-open':   openReconModal(); break;
      case 'plan-edit':    openPlanModal(); break;
      case 'count-open':   openCountModal(); break;
      case 'count-policy-save': saveCountPolicy(); break;
      case 'count-booked-save': saveBookedGuests(); break;
      case 'fs-open':  openFunctionSheet(); break;
      case 'extra-add':  openExtra(); break;
      case 'extra-edit': openExtra(id); break;
      case 'extra-order': orderExtra(id); break;
      case 'items-order': openBuyModal({ free: { items: [{ name: '', qty: '', unit: 'pcs' }], title: tr('Order items', 'वस्तू ऑर्डर') } }); break;
      case 'close-open': openClosure(); break;
      case 'close-print': printClosure(); break;
      case 'close-share': shareClosure(); break;
      case 'close-copy': copyClosure(); break;
      case 'settle-open': openSettle(); break;
      case 'quote-open': openQuote(); break;
      case 'quote-print': printQuote(); break;
      case 'quote-new': case 'quote-option': case 'quote-save': case 'quote-share': case 'quote-sent': case 'quote-accept': case 'quote-decline': quoteAction(action); break;
      case 'settle-pay':   { const id = curRef; closeOverlay().then(() => openCPayModal(id)); break; }
      case 'settle-refund': { const id = curRef, e = D.events.find(x => x.id === id), over = settlementStatus(e, D.cPays).over; closeOverlay().then(() => openCPayModal(id, null, { refund: true, amt: over })); break; }
      case 'bill-open': openClientBill(); break;
      case 'settle-adjust': case 'settle-dispute': case 'settle-undispute': settleAction(action); break;
      case 'fs-save':  saveFunctionSheet(); break;
      case 'fs-share': shareFunctionSheet(); break;
      case 'fs-picture': pictureFunctionSheet(); break;
      case 'fs-copy':  copyFunctionSheet(); break;
      case 'count-save': case 'count-request': case 'count-accept': case 'count-bill': countAction(action, id); break;
      case 'venue-fill':   useVenueOffer(); break;
      case 'logi-add': {
        const ev = D.events.find(e => e.id === curRef), p = ev && logisticsPrompts(ev, D.expenses)[Number(id)];
        if (p) openExpModal({ prefill: { evId: ev.id, cat: p.cat, head: p.head, logi: p.key } });
        break;
      }
      case 'recon-reopen': reopenRecon(); break;
      case 'check-add': {
        const it = CHECKLIST[Number(id)];
        // "Ice + Milk" from an older event is now two items: the sheet opens on its category and you choose which (5.2.2)
        if (it) openExpModal({ prefill: { evId: curRef, cat: it.cat, head: it.split ? '' : it.head, venId: it.venId, amt: it.amt } });
        break;
      }
      case 'open-link':    openLinkModal(id); break;
      case 'edit-exp':     openExpModal(D.expenses.find(x => x.id === id)); break;
      case 'edit-cpay':    openCPayModal(null, id); break;
      case 'edit-vpay':    openVPayModal(null, id); break;
      case 'add-photo':    triggerPhoto(id); break;
      case 'add-photo-cam': triggerPhoto(id, true); break;
      case 'lightbox':     openEventPhoto(el.dataset.evid, el.dataset.photoid); break;
      // Bill photos: the file picker must open inside the tap itself
      case 'snap':         billTarget = 'snap';  q('bill-cam').click(); break;
      case 'bill-cam':     billTarget = 'sheet'; q('bill-cam').click(); break;
      case 'bill-gal':     billTarget = 'sheet'; q('bill-gal').click(); break;
      case 'bill-view':    viewBill(id); break;
      case 'fill-draft':   openExpModal(D.drafts.find(d => d.id === id)); break;
      case 'open-ev-edit': openEvModal(curRef); break;
      case 'open-ven-edit': openVenModal(id); break;
      case 'delete':       await deleteRow(el.dataset.type, id); break;
      case 'export':       exportData(); break;
      case 'period':       period = id; writePref('ffv2_period', id); renderPage(CT); break;
      case 'ev-filter':    F.ev = id; rEvents(); break;
      case 'exp-filter': expensePage = 1; F.exp = id; rExp(); break;
      case 'ven-filter': venShown = VEN_STEP; F.ven = id; rVen(); break;
      case 'whatsnew-open': writePref('ffv2_intro_seen', APP_BUILD); openWhatsNew(); q('whatsnew-intro')?.remove(); break;
      case 'whatsnew-dismiss': writePref('ffv2_intro_seen', APP_BUILD); q('whatsnew-intro')?.remove(); break;
      case 'ven-kind': venShown = VEN_STEP; F.venKind = id === 'con' ? 'con' : 'sup'; rVen(); break;
      case 'ven-add-con': openVenModal(null, 'vendor', { cat: 'Labour' }); break;
      case 'ven-more': venShown += VEN_STEP; rVen(); break;
      case 'copy-gstin': copyText(id); break;
      case 'expense-prev': expensePage--; rExp(); window.scrollTo(0, 0); break;
      case 'expense-next': expensePage++; rExp(); window.scrollTo(0, 0); break;
    }
  });

  // Close sheets on backdrop tap
  document.querySelectorAll('.modal-ov').forEach(o => {
    o.addEventListener('click', e => { if (e.target === o) dismissOverlay(); });
  });

  // Phone Back button / gesture


  // Keyboard: Enter/Space on role=button cards, Escape closes the top overlay
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && overlays.length) { dismissOverlay(); return; }
    const el = e.target;
    if ((e.key === 'Enter' || e.key === ' ') && el.getAttribute?.('role') === 'button') {
      e.preventDefault();
      el.click();
    }
  });

  // Header hairline once content scrolls under it…
  // …and, on detail pages, the name fades into the header once its card scrolls away
  const hdr = q('hdr');
  window.addEventListener('scroll', () => {
    hdr.classList.toggle('scrolled', window.scrollY > 4);
    hdr.classList.toggle('past', window.scrollY > 64);
  }, { passive: true });

  // Header actions
  q('hdr-back').addEventListener('click', () => goBack(CT === 'vendetail' ? 'vendors' : 'events'));
  q('hdr-edit').addEventListener('click', () => {
    if (CT === 'evdetail')  openEvModal(curRef);
    if (CT === 'vendetail') openVenModal(curRef);
  });
  q('hdr-delete').addEventListener('click', () => {
    if (CT === 'evdetail')  deleteRow('events', curRef);
    if (CT === 'vendetail') deleteRow('vendors', curRef);
  });

  // Search boxes filter as you type
  q('ev-q').addEventListener('input', e => { F.evQ = e.target.value.trim(); rEvents(); });
  q('exp-q').addEventListener('input', e => { expensePage = 1; F.expQ = e.target.value.trim(); rExp(); });
  q('ven-q').addEventListener('input', e => { F.venQ = e.target.value.trim(); venShown = VEN_STEP; rVen(); });
  populateSelect('ven-sort', Object.entries(VEN_SORTS).map(([v, l]) => ({ v, l })), F.venSort);
  q('ven-sort').addEventListener('change', e => { F.venSort = VEN_SORTS[e.target.value] ? e.target.value : 'pay'; writePref('ffv2_ven_sort', F.venSort); venShown = VEN_STEP; rVen(); });

  ['fs-timings', 'fs-setup'].forEach(id => q(id).addEventListener('input', renderFunctionSheet));
  // Labour order sheet: every box changes only the unsaved draft (saved by Save & send or Copy)
  for (const type of ['input', 'change']) q('sl-modal').addEventListener(type, e => { if ((type === 'change') === (e.target.tagName === 'SELECT')) slInput(e.target); });
  q('sl-modal').addEventListener('click', e => { const b = e.target.closest('[data-sl-act]'); if (b) slAct(b); });
  q('sl-save').addEventListener('click', () => runSave('sl', saveSl));
  q('sl-del').addEventListener('click', () => runSave('sl', deleteSl));
  q('aw-modal').addEventListener('input', e => awInput(e.target));
  q('aw-modal').addEventListener('change', e => { if (e.target.matches('select, input[type=checkbox]')) awInput(e.target); });
  q('aw-modal').addEventListener('click', e => { const b = e.target.closest('[data-aw-act]'); if (b) awAct(b.dataset.awAct, b.dataset.awI || '', b); });
  for (const type of ['input', 'change']) q('ck-modal').addEventListener(type, e => { if ((type === 'change') === (e.target.tagName === 'SELECT')) ckInput(e.target); });
  q('ck-modal').addEventListener('click', e => { const b = e.target.closest('[data-ck-act],[data-ck-dish]'); if (b) ckAct(b); });
  q('ck-save').addEventListener('click', () => ckSave(false));
  q('ck-send').addEventListener('click', () => ckSave(true));
  q('rp-modal').addEventListener('input', e => rpInput(e.target));
  q('rp-modal').addEventListener('click', e => { const b = e.target.closest('[data-rp-act]'); if (b) rpAct(b); });
  q('rp-save').addEventListener('click', rpSave);
  q('aw-save').addEventListener('click', () => awSave(false));
  q('aw-book').addEventListener('click', () => awSave(true));
  q('lo-modal').addEventListener('input', e => { if (!loDraft) return; const t = e.target, line = t.closest('[data-lo-line]');
    if (t.id === 'lo-text') { loDraft.text = t.value; loDraft.base = loDraft.auto; renderLabourOrder(false); return; }   // typing = looked at against the order as it is now
    if (line && t.dataset.loK) loDraft.rows[line.dataset.loLine] = { ...loDraft.rows[line.dataset.loLine], [t.dataset.loK]: t.type === 'checkbox' ? t.checked : t.value };
    else if (t.id === 'lo-who' || t.closest('#ask-modal')) return; else if (t.id === 'lo-date') { loDraft.date = t.value; renderLabourOrder(true); return; } else if (t.id === 'lo-note') loDraft.note = t.value;
    else if (t.id === 'lo-rates') loDraft.rates = t.checked; else if (t.id === 'lo-ingr') loDraft.ingr = t.checked; else if (t.id === 'lo-lang') loDraft.lang = loLang(t.value);
    renderLabourOrder(false); });
  q('lo-who').addEventListener('change', e => { const ev = D.events.find(x => x.id === loState?.evId); if (ev) loShow(ev, e.target.value); });
  // Photo / import inputs
  q('photo-input').addEventListener('change', function () { handlePhotoInput(this.files); });
  q('photo-cam').addEventListener('change', function () { handlePhotoInput(this.files).finally(() => { this.value = ''; }); });
  ['bill-cam', 'bill-gal'].forEach(inputId => q(inputId).addEventListener('change', async function () {
    const files = [...this.files];
    this.value = '';
    if (!files.length) return;
    if (billTarget === 'snap') snapBills(files); else addBillsToSheet(files);
  }));
  q('import-input').addEventListener('change', function () { handleImport(this.files[0]); });
  q('btn-export-enc').addEventListener('click', () => exportEncrypted('phone'));
  q('btn-export-drive').addEventListener('click', () => exportEncrypted('drive'));
  q('btn-enc-setup').addEventListener('click', openKeySetup);
  q('btn-drive').addEventListener('click', () => { closeOverlay().then(openDrive); });
  q('btn-drive-backup').addEventListener('click', driveBackupNow);
  q('btn-drive-restore').addEventListener('click', driveRestore);
  q('btn-drive-connect').addEventListener('click', () => withDrive(async () => { q('drive-progress').textContent = 'Connected. – जोडले'; }));
  q('btn-drive-disconnect').addEventListener('click', driveDisconnect);
  q('rk-written').addEventListener('change', () => { q('btn-rk-next').disabled = !q('rk-written').checked; });
  q('btn-rk-next').addEventListener('click', keySetupNext);
  q('btn-rk-verify').addEventListener('click', keySetupVerify);

  // Expense sheet controls
  q('exp-cats').addEventListener('click', e => {
    const b = e.target.closest('[data-cat]'); if (b) { expTouched.item = true; setExpCat(b.dataset.cat); }
  });
  q('exp-pay').addEventListener('click', e => {
    const b = e.target.closest('[data-pay]'); if (b) { expTouched.pay = true; setExpPay(b.dataset.pay); }
  });
  ['input', 'change', 'click'].forEach(t => q('exp-modal').addEventListener(t, () => setTimeout(saveExpSnapshot, 0)));
  q('exp-due-chips').addEventListener('click', e => {
    const b = e.target.closest('[data-due]'); if (!b) return;
    setExpDue(b.dataset.due === '' ? '' : addDays(today(), Number(b.dataset.due)));
  });
  q('exp-due').addEventListener('change', e => setExpDue(e.target.value));
  q('exp-ev').addEventListener('change', updateExpEvHint);
  q('btn-exp-more').addEventListener('click', () => { setExpMore(true); q('exp-bills-field').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
  q('exp-head').addEventListener('change', () => { expTouched.item = true; populateVendorSelect(qv('exp-vendor')); renderItemQuick(); });
  // One tap: category and item together, exactly as choosing them below would (5.2.0)
  q('exp-find').addEventListener('input', renderExpFind);
  q('exp-find-res').addEventListener('click', e => {
    const b = e.target.closest('[data-qcat]'); if (!b) return;
    expTouched.item = true; setExpCat(b.dataset.qcat, b.dataset.qhead); if (b.dataset.qnote) q('exp-notes').value = [b.dataset.qnote, qv('exp-notes').trim()].filter(Boolean).join(' · ');   // the name typed is kept (6.8.5)
    q('exp-find').value = ''; q('exp-find-res').innerHTML = '';
  });
  q('exp-item-quick').addEventListener('click', e => {
    const b = e.target.closest('[data-qcat]'); if (!b) return;
    expTouched.item = true; setExpCat(b.dataset.qcat, b.dataset.qhead); onFieldEdited({ target: q('exp-find') });
  });
  // Tapping a usual-vendor button picks that vendor (tap again to clear)
  q('exp-ven-quick').addEventListener('click', e => {
    const b = e.target.closest('[data-ven]'); if (!b) return;
    const sel = q('exp-vendor');
    sel.value = sel.value === b.dataset.ven ? '' : b.dataset.ven;
    sel.dataset.prev = sel.value;
    renderVendorQuick();
    fitSelects(sel.closest('.field'));   // the full-name line under the picker follows the chip (Codex on #83)
  });
  q('ord-ven').addEventListener('change', e => vendorBoxChange('ord', e));
  q('buy-ven').addEventListener('change', e => vendorBoxChange('buy', e));
  q('exp-vendor').addEventListener('change', e => {
    const v = e.target.value;
    if (!v.startsWith('__new')) { e.target.dataset.prev = v; if (v) applyVendorHabits(v); renderVendorQuick(); return; }
    e.target.value = e.target.dataset.prev || '';
    pickVendorForExpense = true;
    openVenModal(null, v === '__newperson' ? 'person' : 'vendor');
  });

  // Sheet buttons
  q('btn-save-event').addEventListener('click', () => runSave('event', saveEvent));
  q('btn-save-menu').addEventListener('click', () => runSave('menu', saveMenu));
  q('btn-save-lab').addEventListener('click', () => runSave('labour', labView === 'att' ? saveLabAttendance : () => saveLabour()));
  // v6.5.0 Stage 3 workspace: the four views, Plan actions, attendance boxes
  q('lab-view').addEventListener('click', e => { const b = e.target.closest('[data-lab-view]'); if (b) setLabView(b.dataset.labView); });
  q('lab-v-plan').addEventListener('click', e => { const b = e.target.closest('[data-ln-act]'); if (!b) return;
    labPlanAction(b.dataset.lnAct, b.closest('[data-need]')?.dataset.need || ''); });
  q('lab-v-plan').addEventListener('change', e => { const k = e.target.dataset.ln, n = e.target.closest('[data-need]'); if (!k || !n) return;
    labNeedEdit(n.dataset.need, k, e.target.value); });
  q('lab-v-att').addEventListener('input', e => { const k = e.target.dataset.attK; if (!k) return; labAtt[k] = e.target.value; labAttRefresh(k); });
  q('lab-v-att').addEventListener('change', e => { const i = e.target.dataset.attVen; if (i === undefined) return;
    labRows[Number(i)].venId = e.target.value; labRows[Number(i)].venAuto = false; renderLabAtt(labEvent()); });
  q('lab-v-att').addEventListener('click', e => {
    const f = e.target.closest('[data-att-fill]');
    if (f) { labAtt[f.dataset.attFill] = f.dataset.v; const box = q('lab-v-att').querySelector(`[data-att-k="${CSS.escape(f.dataset.attFill)}"]`); if (box) box.value = f.dataset.v; labAttRefresh(f.dataset.attFill); return; }
    const sp = e.target.closest('[data-att-split]');
    if (sp) { labSplit = sp.dataset.attSplit; renderLabAtt(labEvent()); return; }
    const nl = e.target.closest('[data-att-line]');
    if (nl) { labRows.push({ ...newWorkerRow(nl.dataset.attLine), job: undefined }); delete labRows.at(-1).job; if (nl.dataset.attFor) { labRows.at(-1).venId = nl.dataset.attFor; labRows.at(-1).venAuto = false; } renderLabAtt(labEvent()); }
  });
  // v6.5.0 Stage 4: cost check decisions in the Costs view
  q('lab-check').addEventListener('click', e => {
    const d = e.target.closest('[data-chk-d]'), it = e.target.closest('[data-chk]');
    if (d && it) return labDecide(it.dataset.chk, d.dataset.chkD);
    if (e.target.closest('[data-chk-save]') && labChk) return labDecide(labChk.key, labChk.d);
    if (e.target.closest('[data-chk-cancel]')) { labChk = null; labErr(''); renderLabCheck(labEvent()); }
  });
  q('btn-lab-add').addEventListener('click', () => addLabWorker());
  q('btn-lab-cook').addEventListener('click', () => addLabWorker(true));
  q('btn-lab-extra').addEventListener('click', () => {
    const extra = ['travel', 'fee', 'other'].find(x => !labRows.some(r => isExtra(r) && r.extra === x)) || 'other';
    labRows.push({ id: uid('LB'), kind: 'x', extra, label: '', count: 1, rate: '' });
    openLabLine(labRows.length - 1, true);
  });
  q('btn-lab-copy').addEventListener('click', e => {
    const from = D.events.find(x => x.id === e.currentTarget.dataset.from);
    labRows = (from?.labour?.rows || []).map(r => ({ ...labRow(r), id: uid('LB'), rate: '' }));   // heads copied; rates come with this event's bill
    labRows = labRows.map(r => r.venId || !from?.labour?.venId ? r : { ...r, venId: from.labour.venId });
    labOpen = labRows.length === 1 ? 0 : -1;
    if (from?.labour) q('lab-mode').value = from.labour.mode || q('lab-mode').value;
    renderLabRows();
  });
  q('lab-bill').addEventListener('input', updateLabTotal);
  // Row edits: picking a type shows the rate used last time as a hint; it is never filled in (rates come with the bill)
  q('lab-rows').addEventListener('input', e => {
    const box = e.target.closest('[data-lab]'), k = e.target.dataset.k; if (!box || !k) return;
    const r = labRows[Number(box.dataset.lab)];
    const num = e.target.value === '' ? '' : Number(e.target.value);
    if (k.startsWith('c-')) r.counts = { ...r.counts, [k.slice(2)]: num };   // headcount for one shift
    else if (k === 'venId') {
      if (e.target.value.startsWith('__new')) { e.target.value = e.target.dataset.prev || ''; pickVendorForOrder = 'lab:' + box.dataset.lab; newVendorOneTime = e.target.value === '__newonce'; openVenModal(null, 'vendor'); return; }
      r.venId = e.target.value; r.venAuto = false; e.target.dataset.prev = r.venId; setLabModeField(); refreshLabSum(box.dataset.lab); return;
    }
    else if (k === 'fareIn') { r.fareIn = e.target.checked; renderLabRows(); return; }
    else if (k === 'confirmed') { r.confirmed = e.target.checked; renderLabRows(); return; }
    else r[k] = ['role', 'extra', 'label', 'meal', 'items', 'date', 'time', 'note'].includes(k) ? e.target.value : num;
    if (k === 'meal') { const [m, svc] = e.target.value.split('|'); r.meal = m || ''; if (svc) r.svc = svc; else delete r.svc; renderLabRows(); return; }
    if (k === 'role') { if (JOB_LABOUR.includes(r.role)) { if (r.job === undefined) Object.assign(r, { job: true, people: r.people || '', fare: r.fare || '' }); } else delete r.job;
      if (r.venAuto || !r.venId) { r.venId = autoContractor(r.role); r.venAuto = true; } renderLabRows(); return; }
    if (['role', 'extra'].includes(k)) box.querySelector('[data-k="rate"]').placeholder = rateHint(r);
    const filled = isJob(r) ? true : isExtra(r) ? r.count && r.rate : heads(r) && r.rate;
    const out = q('lab-rows').querySelector(`[data-lab-line="${box.dataset.lab}"]`);
    if (isJob(r)) out.innerHTML = `${stageChip(r)} ${esc(lineText(r))}`; else out.textContent = filled ? lineText(r) : '';
    refreshLabSum(box.dataset.lab);
    updateLabTotal();
  });
  q('lab-rows').addEventListener('click', e => {
    const op = e.target.closest('[data-lab-open]');
    if (op) { const i = Number(op.dataset.labOpen); openLabLine(i === labOpen ? -1 : i, false); return; }
    const us = e.target.closest('[data-lab-usual]');
    if (us) { labRows[Number(us.dataset.labUsual)].rate = Number(us.dataset.v); renderLabRows(); return; }
    const dsh = e.target.closest('[data-lab-dish]');
    if (dsh) { const r = labRows[Number(dsh.dataset.labDish)], n = dsh.dataset.name, k = x => x.toLowerCase().replace(/\s+/g, ' ').trim();
      r.dishes = (r.dishes || []).some(x => k(x) === k(n)) ? r.dishes.filter(x => k(x) !== k(n)) : [...(r.dishes || []), n]; renderLabRows(); return; }
    const j = e.target.closest('[data-lab-job]');
    if (j) { const r = labRows[Number(j.dataset.labJob)]; r.job = j.dataset.v === 'true'; if (r.job) { r.people = r.people || ''; r.fare = r.fare || ''; } renderLabRows(); return; }
    const cmb = e.target.closest('[data-lab-menu]');
    if (cmb) { openCookMenu(labEvent(), labRows[Number(cmb.dataset.labMenu)]); return; }
    const pk = e.target.closest('[data-lab-pkg]');
    if (pk) { labPackage(Number(pk.dataset.labPkg)); return; }
    const cc = e.target.closest('[data-lab-cc]');
    if (cc) { labCorrectContractor(Number(cc.dataset.labCc)); return; }
    const b = e.target.closest('[data-lab-del]'); if (!b) return;
    const d = Number(b.dataset.labDel); labRows.splice(d, 1); labOpen = labRows.length === 1 ? 0 : labOpen === d ? -1 : labOpen > d ? labOpen - 1 : labOpen; renderLabRows();   // one line left: open
  });
  q('cm-what').addEventListener('click', e => { const b = e.target.closest('[data-cm-what]'); if (!b || b.disabled || !cmState) return; cmState.whole = b.dataset.cmWhat === 'whole'; renderCookMenu(); });
  q('cm-lang').addEventListener('change', e => { if (!cmState) return; cmState.lang = loLang(e.target.value); try { localStorage.setItem('ffv2_cooklang', cmState.lang); } catch {} renderCookMenu(); });
  q('btn-cm-wa').addEventListener('click', () => sendCookMenu('wa'));
  q('btn-cm-copy').addEventListener('click', () => sendCookMenu('copy'));
  q('btn-send-ord').addEventListener('click', () => runSave('order', () => sendOrder('send')));
  ['input', 'change', 'click'].forEach(t => q('ord-modal').addEventListener(t, e => {
    if (e.target.id === 'ord-text') { if (t === 'input') { ordEdit = { text: e.target.value, base: ordWords }; renderOrdText(); } return; }
    if (e.target.closest?.('[data-action="ord-reset-text"]')) { ordEdit = null; clearFieldErrors(); }
    if (e.target.closest?.('[data-action="ord-keep-text"]') && ordEdit) { ordEdit = { ...ordEdit, base: ordWords }; clearFieldErrors(); }
    requestAnimationFrame(renderOrdText); }));
  q('btn-save-ord').addEventListener('click', () => runSave('order', () => sendOrder('save')));
  q('btn-send-buy').addEventListener('click', () => runSave('purchase', sendBuy));
  q('btn-save-qev').addEventListener('click', () => runSave('qevent', saveQuickEvent));
  q('qev-out').addEventListener('change', e => { q('qev-out-box').hidden = !e.target.checked; });
  q('qev-rec').addEventListener('input', e => { q('qev-mode-field').hidden = !e.target.value; });
  q('btn-exp-match').addEventListener('click', () => runSave('expense', manualMatch));
  // The running total of the ticked entries, against this bill's amount when it is typed
  q('ask-msg').addEventListener('change', () => { const out = q('match-sum'); if (!out) return;
    const p = [...document.querySelectorAll('#match-list [data-match]:checked')].reduce((s, c) => s + Number(c.dataset.p), 0), bill = Number(out.dataset.bill);
    out.textContent = !p ? '' : `Ticked ${fmtCurrency(p / 100)}${bill ? (p === bill ? ' = this bill' : ` · this bill ${fmtCurrency(bill / 100)} (differs by ${fmtCurrency(Math.abs(bill - p) / 100)})`) : ''}`; });
  q('buy-more').addEventListener('input', e => { const row = e.target.closest('[data-bm]'), k = e.target.dataset.bk; if (!row || !k) return;
    const m = buyMore[Number(row.dataset.bm)];
    if (k === 'on') m.on = e.target.checked; else { m[k] = e.target.value; if (k === 'qty' && e.target.value) { m.on = true; row.querySelector('[data-bk="on"]').checked = true; } } });
  q('btn-buy-other').addEventListener('click', () => { buyMore.push({ free: true, name: '', src: 'buy', svc: qv('buy-svc'), qty: '', unit: 'pcs', on: true }); renderBuyMore(); q('buy-more').querySelector('[data-bm]:last-child [data-bk="name"]')?.focus(); });
  q('btn-cancel-buy').addEventListener('click', cancelBuyFromSheet);
  // 6.6.1: the message follows every box; typing in it keeps the owner's words (looked at against the order as it is now)
  ['input', 'change', 'click'].forEach(t => q('buy-modal').addEventListener(t, e => {
    if (e.target.id === 'buy-text') { if (t === 'input') { buyEdit = { text: e.target.value, base: buyAuto }; renderBuyText(); } return; }
    if (e.target.closest?.('[data-action="buy-reset-text"]')) { buyEdit = null; clearFieldErrors(); }
    if (e.target.closest?.('[data-action="buy-keep-text"]') && buyEdit) { buyEdit = { ...buyEdit, base: buyAuto }; clearFieldErrors(); }
    requestAnimationFrame(renderBuyText); }));
  q('btn-cancel-ord').addEventListener('click', () => runSave('order', cancelOrderFromSheet));
  q('btn-save-exp').addEventListener('click', () => runSave('expense', () => saveExpense()));
  q('btn-save-exp-next').addEventListener('click', () => runSave('expense', () => saveExpense({ next: true })));
  q('btn-del-exp').addEventListener('click', () =>
    deleteFromSheet(D.drafts.some(d => d.id === qv('exp-id')) ? 'drafts' : 'expenses', 'exp-id'));
  q('btn-save-cpay').addEventListener('click', () => runSave('cpay', saveCPay));
  q('btn-del-cpay').addEventListener('click', () => deleteFromSheet('cPays', 'cpay-id'));
  q('btn-save-ven').addEventListener('click', () => runSave('vendor', saveVendor));
  q('btn-save-vpay').addEventListener('click', () => runSave('vpay', saveVPay));
  q('btn-del-vpay').addEventListener('click', () => deleteFromSheet('vPays', 'vpay-id'));
  q('vpay-amt').addEventListener('input', () => { vpayTyped = true; vpayClose = ''; renderVpayAdj(); });
  q('vpay-ev').addEventListener('change', () => { vpayPickEvent(qv('vpay-ev')); vpayClose = ''; renderVpayAdj(); });
  q('vpay-bill').addEventListener('change', () => { vpayPickBill(qv('vpay-bill')); vpayClose = ''; renderVpayAdj(); });
  q('vpay-adj').addEventListener('click', e => { const b = e.target.closest('[data-vpay-close]'); if (b) { vpayClose = b.dataset.vpayClose; renderVpayAdj(); } });
  q('vpay-kind').addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) setVPayKind(b.dataset.kind); });
  q('tab-evdetail').addEventListener('click', e => { const b = e.target.closest('[data-tip-ignore], [data-tip-use]'); if (b) tipAction(b); });
  q('open-profile').addEventListener('click', () => closeOverlay().then(openProfile));
  q('btn-save-profile').addEventListener('click', saveProfile);
  q('open-menus').addEventListener('click', () => closeOverlay().then(openMenus));
  q('open-whatsnew').addEventListener('click', () => closeOverlay().then(openWhatsNew));
  q('btn-menu-new').addEventListener('click', () => openMenuEdit(null));
  q('menus-body').addEventListener('click', e => { const r = e.target.closest('[data-menu-edit]'); if (r) openMenuEdit(r.dataset.menuEdit); });
  q('me-meals').addEventListener('click', e => { const b = e.target.closest('[data-me-meal]'); if (!b) return; const k = b.dataset.meMeal;
    menuEditMeals = menuEditMeals.includes(k) ? menuEditMeals.filter(x => x !== k) : [...menuEditMeals, k]; b.setAttribute('aria-pressed', String(menuEditMeals.includes(k))); });
  q('me-slabs').addEventListener('input', e => { const r = e.target.closest('[data-ms]'); if (r) menuEditSlabs[Number(r.dataset.ms)][e.target.dataset.k] = e.target.value; });
  q('me-slabs').addEventListener('click', e => { const d = e.target.closest('[data-ms-del]'); if (d) { menuEditSlabs.splice(Number(d.dataset.msDel), 1); renderMenuEdit(); } });
  q('btn-me-slab').addEventListener('click', () => { const last = menuEditSlabs.at(-1); menuEditSlabs.push({ min: (Number(last?.min) || 0) + 100, rate: '' }); renderMenuEdit(); });
  q('btn-me-save').addEventListener('click', () => runSave('menuedit', saveMenuEdit));
  q('btn-me-copy').addEventListener('click', () => openMenuEdit(null, { copyOf: qv('me-id') }));
  q('btn-me-hide').addEventListener('click', menuHide);
  q('btn-me-reset').addEventListener('click', menuReset);
  q('btn-save-link').addEventListener('click', () => runSave('link', saveLinkExpenses));

  // Settings panel / FAB
  q('drawer-toggle').addEventListener('click', openDrawer);
  q('drawer-bg').addEventListener('click', () => closeOverlay());
  // The brand at the top of Settings: close Settings (its history entry goes with it), then Home as the Home tab does
  q('drawer-home').addEventListener('click', () => closeOverlay().then(() => go('home')));
  q('fab').addEventListener('click', () => FAB[CT]?.run());

  // Bottom nav
  TOP_TABS.forEach(id => q('n-' + id).addEventListener('click', () => go(id)));

  // Dependent select
  q('ven-cat').addEventListener('change', () => loadVenSpecialty());
  q('ev-menu').addEventListener('change', pricing(updateMenuHint));
  q('ev-billing').addEventListener('input', e => { if (e.isTrusted) billTyped = true; updateQuote(); });
  q('ev-type').addEventListener('change', updateQuote);
  document.querySelectorAll('[data-contact]').forEach(b => {
    b.hidden = !canPickContact;
    b.addEventListener('click', () => b.dataset.contact === 'ev' ? pickContact('ev-name', 'ev-mobile') : pickContact('ven-name', 'ven-phone'));
  });
  // Meals toggle on and off, each on its own (6.8.5: Lunch no longer turns Breakfast on)
  q('ev-meals').addEventListener('click', e => {
    const b = e.target.closest('[data-meal]'); if (!b) return;
    billAutoOk = true;
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', String(on));
    renderMealPlan(readMealPlan());
  });
  q('ev-handling').addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (b) setEvHandling(b.dataset.h); });
  q('ev-out-ven').addEventListener('change', e => {
    if (e.target.value !== '__new') { e.target.dataset.prev = e.target.value; return; }
    e.target.value = e.target.dataset.prev || '';
    pickVendorForEvent = true;
    openVenModal();
  });
  // 4. expenses of one event
  q('exp-ev-filter').addEventListener('change', e => { expensePage = 1; F.expEv = e.target.value; rExp(); });
  // 2. refresh: header button, and pull down at the top of a page
  initPullToRefresh();
  ['ev-billing', 'ev-out-charge'].forEach(id => q(id).addEventListener('input', updateOutHint));
  q('ev-guests').addEventListener('input', pricing(updateMenuHint));
  q('ven-kind').addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) setVenKind(b.dataset.kind); });

  // Settings
  document.querySelectorAll('[data-theme-set]').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.themeSet)));
  document.querySelectorAll('[data-lang-set]').forEach(b => b.addEventListener('click', () => { setLang(b.dataset.langSet); syncSettingsUI(); }));
  document.querySelectorAll('[data-diag-set]').forEach(b => b.addEventListener('click', () => { writePref('ffv2_diagnostics', b.dataset.diagSet === 'on'); syncSettingsUI(); }));
  // Sharing must start within the tap, so begin the backup first, then close the panel
  q('btn-export').addEventListener('click', () => { exportData(); closeOverlay(); });
  q('recon-checks').addEventListener('change', updateReconSave);
  let menuTimer;
  q('menu-text').addEventListener('input', () => { clearTimeout(menuTimer); menuTimer = setTimeout(readMenuText, 300); });
  q('menu-review').addEventListener('change', e => { const s = e.target.closest('[data-md]'); if (!s) return;
    const d = menuDraft[Number(s.dataset.md)]; if (!d) return; if (s.dataset.k === 'head') setWho(d, s.value); else d[s.dataset.k] = s.value;
    // A dish moved to another meal moves under that meal's heading in the text box too
    if (s.dataset.k === 'meal') { if (!s.value) delete d.meal; const ev = D.events.find(x => x.id === curRef); if (ev) syncMenuText(ev); } });
  q('menu-review').addEventListener('click', e => { const b = e.target.closest('[data-md-del]'); if (!b) return;
    menuDraft.splice(Number(b.dataset.mdDel), 1); const ev = D.events.find(x => x.id === curRef); if (ev) syncMenuText(ev); renderMenuReview(); });
  // A meal's menu sheet: meal, library menu, dishes, save options
  q('svc-meal').addEventListener('change', switchServiceMeal);
  q('btn-svc-remove').addEventListener('click', removeSitting);
  q('svc-tpl').addEventListener('change', chooseServiceMenu);
  q('btn-save-svc').addEventListener('click', saveServiceSheet);
  q('btn-save-approval').addEventListener('click', saveApproval);
  q('md-ver').addEventListener('change', renderMenuDocSheet);
  q('btn-md-print').addEventListener('click', printMenuDoc);
  q('btn-md-wa').addEventListener('click', shareMenuDoc);
  q('btn-md-sent').addEventListener('click', markMenuDocSent);
  q('md-issued').addEventListener('click', e => { const b = e.target.closest('[data-md-reprint]'); if (b) reprintMenuDoc(b.dataset.mdReprint); });
  q('svc-save').addEventListener('click', e => { const b = e.target.closest('[data-save]'); if (!b || !svcState?.id) return;
    if (b.dataset.save === 'event' && q('svc-tpl').value === '__new') q('svc-tpl').value = svcState.tpl0 === '__new' ? '' : svcState.tpl0;
    setServiceMode(b.dataset.save); renderServiceSheet(); });
  // 6.2.0: function sheet views (who it is for, which meal)
  q('fs-who').addEventListener('click', e => { const b = e.target.closest('[data-fs-who]'); if (!b) return; fsView.who = b.dataset.fsWho; renderFunctionSheet(); });
  q('fs-meals').addEventListener('click', e => { const b = e.target.closest('[data-fs-meal]'); if (!b) return; fsView.meal = b.dataset.fsMeal; renderFunctionSheet(); });
  // 6.2.0: client extras sheet
  q('xt-charge').addEventListener('click', e => { const b = e.target.closest('[data-charge]'); if (b) setXtCharge(b.dataset.charge); });
  q('xt-lib').addEventListener('click', e => { const b = e.target.closest('[data-xt-lib]'); if (b) pickUsualExtra(Number(b.dataset.xtLib)); });
  ['xt-qty', 'xt-rate', 'xt-amt', 'xt-name'].forEach(id => q(id).addEventListener('input', xtTotal));
  q('btn-save-extra').addEventListener('click', saveExtra);
  q('btn-del-extra').addEventListener('click', deleteExtra);
  q('btn-svc-add').addEventListener('click', () => { const names = parseMenu(q('svc-add').value).map(d => d.name); if (!names.length || !svcState?.id) return; q('svc-add').value = ''; addServiceDishes(names); });
  q('svc-tpl-note').addEventListener('click', e => {
    if (e.target.closest('#btn-svc-replace')) { replaceServiceDishes(); return; }
    if (!e.target.closest('#btn-svc-addtpl')) return; const t = menuById(q('svc-tpl').value); if (t) addServiceDishes(t.items || [], t.name); });
  q('svc-dishes').addEventListener('input', e => { const row = e.target.closest('[data-sd]'); if (!row || e.target.dataset.k !== 'name' || !svcState?.id) return; svcState.draft[Number(row.dataset.sd)].name = e.target.value; });
  q('svc-dishes').addEventListener('change', e => { const row = e.target.closest('[data-sd]'), k = e.target.dataset.k; if (!row || !k || k === 'name' || !svcState?.id) return;
    const d = svcState.draft[Number(row.dataset.sd)]; if (k === 'head') setWho(d, e.target.value); else d[k] = e.target.value; if (k === 'type' || k === 'cat') renderServiceSheet(); });
  q('svc-dishes').addEventListener('click', e => { if (!svcState?.id) return;
    const del = e.target.closest('[data-sd-del]'); if (del) { const at = Number(del.dataset.sdDel); svcState.draft.splice(at, 1);
      svcState.dietOpen = new Set([...(svcState.dietOpen || [])].filter(i => i !== at).map(i => i > at ? i - 1 : i)); renderServiceSheet(); return; }
    const tog = e.target.closest('[data-diet-toggle]');
    if (tog) { const i = Number(tog.dataset.dietToggle); svcState.dietOpen ||= new Set(); if (svcState.dietOpen.has(i)) svcState.dietOpen.delete(i); else svcState.dietOpen.add(i); renderServiceSheet(); return; }
    const chip = e.target.closest('[data-diet]'); if (!chip || chip.disabled) return;
    const d = svcState.draft[Number(chip.closest('[data-sd]').dataset.sd)], k = chip.dataset.diet, set = new Set(d.diet || []);
    if (set.has(k)) set.delete(k); else set.add(k);
    d.diet = DIET_TAGS.map(([x]) => x).filter(x => set.has(x)); renderServiceSheet(); });
  q('ev-mp-rows').addEventListener('input', pricing(updateMealPlan));
  q('ev-g-meals').addEventListener('input', pricing(updateMealPlan));
  q('ev-mp-rows').addEventListener('change', pricing(e => {
    if (e.target.dataset.k !== 'menu') return;
    const row = e.target.closest('[data-mp]'), menu = menuById(e.target.value), rate = row.querySelector('[data-k="rate"]');
    const guests = qv(`ev-mp-${row.dataset.mp}-g`) || qv('ev-guests');
    if (menu && menuRate(menu, guests) > 0 && (!rate.value || rate.dataset.auto === rate.value)) { rate.value = String(menuRate(menu, guests)); rate.dataset.auto = rate.value; }   // a menu with no price fills nothing
    updateMealPlan();
  }));
  q('plan-rows').addEventListener('input', e => { const row = e.target.closest('[data-pm]'), k = e.target.dataset.k; if (!row || !k) return;
    const m = planDraft[Number(row.dataset.pm)]; if (k === 'amt') setPlanAmt(m, e.target.value, row); else m[k] = e.target.value; updatePlanSum(); });
  q('plan-rows').addEventListener('change', e => { const row = e.target.closest('[data-pm]'), k = e.target.dataset.k; if (!row || !['when', 'unit'].includes(k)) return;
    const m = planDraft[Number(row.dataset.pm)]; setPlanAmt(m, row.querySelector('[data-k="amt"]').value, row); m[k] = e.target.value; renderPlanRows();
    q('plan-rows').querySelector(`[data-pm="${row.dataset.pm}"] [data-k="${k}"]`)?.focus(); });
  q('plan-rows').addEventListener('click', e => { const b = e.target.closest('[data-pm-del]'); if (!b) return; planDraft.splice(Number(b.dataset.pmDel), 1); renderPlanRows(); });
  q('btn-plan-add').addEventListener('click', () => { planDraft.push({ id: uid('PM'), label: '', when: 'date', amt: '' }); renderPlanRows(); });
  q('btn-save-plan').addEventListener('click', savePlan);
  // One bill for several events: a saved entry opens the split; a new one (or a bill draft) is saved first
  q('btn-share-exp').addEventListener('click', () => D.expenses.some(x => x.id === qv('exp-id')) ? openSplitModal() : saveExpense({ split: true }));
  q('count-meals').addEventListener('click', e => { const b = e.target.closest('[data-count-meal]'); if (!b) return; countMeal = b.dataset.countMeal; renderCount(); });
  q('split-rows').addEventListener('input', e => { const row = e.target.closest('[data-sp]'), k = e.target.dataset.k; if (!row || !k) return;
    splitDraft.rows[Number(row.dataset.sp)][k] = e.target.value; updateSplitSum(); });
  q('split-rows').addEventListener('change', e => { const row = e.target.closest('[data-sp]'); if (row && e.target.dataset.k === 'evId') splitDraft.rows[Number(row.dataset.sp)].evId = e.target.value; });
  q('split-rows').addEventListener('click', e => { const b = e.target.closest('[data-sp-del]'); if (!b) return; splitDraft.rows.splice(Number(b.dataset.spDel), 1); renderSplitRows(); });
  q('btn-split-add').addEventListener('click', () => { splitDraft.rows.push({ evId: '', amt: '' }); renderSplitRows(); });
  q('btn-split-equal').addEventListener('click', () => { const parts = equalSplit(splitDraft.total, splitDraft.rows.length); splitDraft.rows.forEach((r, i) => { r.amt = parts[i]; }); renderSplitRows(); });
  q('btn-save-split').addEventListener('click', saveSplit);
  for (const id of ['ord-takeup', 'ord-min']) q(id).addEventListener('input', updateCounterPlan);
  // Plates typed by hand are the owner's: never refilled from the plan, even while the box is emptied to retype it
  q('ord-plates').addEventListener('input', () => { ordAuto = null; updateCounterPlan(); });
  q('ev-type').addEventListener('change', syncEvTypeFields);
  q('ev-vtype').addEventListener('change', () => { syncEvTypeFields(); updateVenueHint(); });
  q('ev-venue').addEventListener('change', updateVenueHint);
  q('ev-locality').addEventListener('input', updateVenueHint);
  q('btn-save-recon').addEventListener('click', saveRecon);
  // File picker must open inside the tap itself, so click first, then close the panel
  q('btn-import').addEventListener('click', () => { q('import-input').click(); closeOverlay(); });
  q('btn-set-pin').addEventListener('click', async () => { await closeOverlay(); showPinScreen('set'); });
  q('btn-remove-pin').addEventListener('click', async () => { await closeOverlay(); removePin(); });

  // Lightbox
  q('lb-delete').addEventListener('click', () => lbOnDelete?.());
  q('lightbox').addEventListener('click', e => { if (e.target === q('lightbox')) closeOverlay(); });
}

// The PIN screen exists before launchApp() binds everything else
function bindPinScreen() {
  document.querySelectorAll('.pin-key').forEach(key => {
    key.addEventListener('click', () => pinKey(key.dataset.val));
  });
  q('pin-alt').addEventListener('click', async () => {
    await askSheet({ title: 'Forgot PIN? – पिन विसरलात?',
      message: 'For privacy, this screen cannot remove your PIN. Your records remain on this device. A previously exported backup can be imported in a separate browser profile. Do not clear this app or browser data.',
      actions: [{ label: 'Keep my data – माहिती सुरक्षित ठेवा', value: true, style: 'btn-primary' }] });
  });
}

window.FF = { exportData };
navigator.storage?.persist?.().then(granted => { if (!granted) console.info('Storage is best effort; keep an off-device backup.'); }).catch(() => {});

bindPinScreen();
boot();
