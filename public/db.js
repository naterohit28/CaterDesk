/**
 * db.js — CaterDesk v2
 * IndexedDB data layer with localStorage migration
 * Stores: events, expenses, vendors, cPays, vPays
 * Images stored separately in 'photos' store (blob/base64)
 */

import { gstinValid } from './utils.js';
import { checkLabourPlan, checkLabourOrders, labourHistoryProblem } from './labour-orders.js';
const DB_NAME    = 'FlavorFusionDB';
/* Version 4 is kept on purpose: raising it breaks an older app version still open in another tab or window (its save
   would be refused by the browser). New kinds of records go into existing stores instead – the menu library lives in
   `meta` under the `menu:` prefix and is read and written as a `menus` "store" through the functions below.
   v4.18.0 briefly created a real `menus` store (database version 5); such databases still open, and their menus are
   moved into `meta` once (migrateLegacyMenus). */
const DB_VERSION = 4;   // v3: photos indexed by eventId · v4: bill photos indexed by expenseId
const STORES     = ['events','expenses','vendors','cPays','vPays','photos','meta'];
const MENU_PREFIX = 'menu:';
const phys = name => name === 'menus' ? 'meta' : name;
const toMenu = r => r && String(r.id).startsWith(MENU_PREFIX) ? { ...r, id: r.id.slice(MENU_PREFIX.length) } : null;
const fromMenu = r => r && { ...r, id: MENU_PREFIX + r.id };

let _db = null;
let _opening = null;
let _openGeneration = 0;
const STORAGE_TIMEOUT_MS = 8000;

export function resetDB() {
  const old = _db;
  _db = null; _opening = null; _openGeneration++;
  try { old?.close(); } catch {}
}

export function openDB(force = false) {
  if (force) resetDB();
  if (_db) {
    try { _db.transaction('meta', 'readonly'); return Promise.resolve(_db); }
    catch { resetDB(); }
  }
  if (_opening) return _opening;
  const generation = ++_openGeneration;
  _opening = new Promise((resolve, reject) => {
    let req = indexedDB.open(DB_NAME, DB_VERSION);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (generation === _openGeneration) { _opening = null; _openGeneration++; }
      reject(new Error('Storage did not open. Your entries were kept. Close other app windows and retry.'));
    }, STORAGE_TIMEOUT_MS);
    req.onblocked = () => window.dispatchEvent(new CustomEvent('ffdb-blocked'));
    req.onupgradeneeded = e => {
      const db = e.target.result;
      STORES.forEach(name => { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' }); });
      const photos = e.target.transaction.objectStore('photos');
      if (!photos.indexNames.contains('eventId')) photos.createIndex('eventId', 'eventId');
      if (!photos.indexNames.contains('expenseId')) photos.createIndex('expenseId', 'expenseId');
    };
    req.onsuccess = () => onOpened(req);
    function onOpened(r) {
      const connection = r.result;
      if (settled || generation !== _openGeneration) { connection.close(); return; }
      settled = true; clearTimeout(timer);
      _db = connection; _opening = null;
      connection.onclose = () => { if (_db === connection) resetDB(); };
      connection.onversionchange = () => {
        if (_db === connection) resetDB(); else connection.close();
        window.dispatchEvent(new CustomEvent('ffdb-update-needed'));
      };
      resolve(connection);
    }
    req.onerror = e => {
      if (settled) return;
      // Already at a higher version (v4.18.0 made it 5): open it as it is; no upgrade is needed
      if (req.error?.name === 'VersionError') {
        e.preventDefault?.();
        const again = indexedDB.open(DB_NAME);
        again.onblocked = req.onblocked; again.onsuccess = () => { req = again; again.onsuccess = null; onOpened(again); };
        again.onerror = () => { if (settled) return; settled = true; clearTimeout(timer); if (generation === _openGeneration) _opening = null; reject(again.error || new Error('Failed to open storage')); };
        return;
      }
      settled = true; clearTimeout(timer);
      if (generation === _openGeneration) _opening = null;
      reject(req.error || new Error('Failed to open storage'));
    };
  });
  return _opening;
}

// Bound the transaction itself, not just the UI promise. A timed-out write must
// actually abort before Save can be retried, so it cannot commit unexpectedly later.
function transaction(db, names, mode) {
  const tx = db.transaction(names, mode);
  const timer = setTimeout(() => {
    const error = new Error('Storage was busy. The operation was cancelled; your entry is still here. Retry after closing other app windows.');
    error.name = 'TimeoutError';
    try { tx.abort(); tx.ffError = error; } catch { /* Already completed. */ }
  }, STORAGE_TIMEOUT_MS);
  const cleanup = () => clearTimeout(timer);
  tx.addEventListener('complete', cleanup, { once: true });
  tx.addEventListener('abort', cleanup, { once: true });
  return tx;
}

// Resilient transaction executor: catches InvalidStateError / connection dropped and retries once
async function withTx(run) {
  try {
    const db = await openDB();
    return await run(db);
  } catch (err) {
    // Only retry a definite closed-connection error, not messages such as
    // "close other app windows" from a cancelled transaction.
    const isConnLoss = err?.name === 'InvalidStateError';
    if (isConnLoss) {
      console.warn('IDB connection closed or invalid. Reopening and retrying...', err);
      const freshDb = await openDB(true);
      return await run(freshDb);
    }
    throw err;
  }
}

/* ── GENERIC CRUD ────────────────────────────────── */
export async function getAll(store) {
  return withTx(db => new Promise((resolve, reject) => {
    const tx  = transaction(db, phys(store), 'readonly');
    const req = tx.objectStore(phys(store)).getAll();
    req.onsuccess = () => resolve(store === 'menus' ? (req.result || []).map(toMenu).filter(Boolean) : req.result || []);
    req.onerror   = () => reject(tx.ffError || req.error);
    tx.onabort = () => reject(tx.ffError || tx.error || new Error('Storage read aborted'));
  }));
}

export async function getOne(store, id) {
  return withTx(db => new Promise((resolve, reject) => {
    const tx  = transaction(db, phys(store), 'readonly');
    const req = tx.objectStore(phys(store)).get(store === 'menus' ? MENU_PREFIX + id : id);
    req.onsuccess = () => resolve(store === 'menus' ? toMenu(req.result) : req.result || null);
    req.onerror   = () => reject(tx.ffError || req.error);
    tx.onabort = () => reject(tx.ffError || tx.error || new Error('Storage read aborted'));
  }));
}

// Every write resolves only after the entire transaction commits.
export async function commitChanges(changes, opts = {}) {
  // v6.5.0: an event's labour plan and orders are checked on every save; an invalid one refuses the whole save
  for (const c of changes) if (c.store === 'events' && c.record) { checkLabourPlan(c.record.labourPlan); checkLabourOrders(c.record.labourOrders); }
  if (!changes.some(c => c.store === 'menus') && !(opts.extraStores || []).includes('menus')) return commitPhysical(changes, opts);
  const mapped = changes.map(c => c.store !== 'menus' ? c : { ...c, store: 'meta', record: c.record && fromMenu(c.record), id: c.id != null ? MENU_PREFIX + c.id : c.id, expected: c.expected && fromMenu(c.expected) });
  await commitPhysical(mapped, { ...opts, extraStores: (opts.extraStores || []).map(phys) });
  mapped.forEach((m, i) => { if (changes[i].record && m.record && m.record._rev) changes[i].record._rev = m.record._rev; });
}
async function commitPhysical(changes, { clear = [], check = false, extraStores = [] } = {}) {
  const guardedDelete = check && changes.some(c => !c.record && ['events', 'vendors'].includes(c.store));
  const names = [...new Set([...clear, ...extraStores, ...(guardedDelete ? STORES : []), ...changes.map(c => c.store),
    ...(changes.some(c => c.store === 'expenses' && c.record?.purchase !== undefined) ? ['events'] : [])])];
  if (!names.length) return;
  return withTx(db => new Promise((resolve, reject) => {
    const tx = transaction(db, names, 'readwrite');
    let failure; const purchaseChecked = new Set();
    // The first reason is the one reported; aborting an already finished transaction is not a second error
    const fail = e => { if (!failure) failure = e; try { tx.abort(); } catch { /* already aborted */ } };
    tx.oncomplete = () => {
      changes.forEach(c => { if (c.record && c.nextRev) c.record._rev = c.nextRev; });
      resolve();
    };
    tx.onerror = tx.onabort = () => reject(failure || tx.ffError || tx.error || new Error('Storage transaction aborted. Nothing was saved.'));
    try {
      clear.forEach(name => tx.objectStore(name).clear());
      for (const c of changes) {
        const os = tx.objectStore(c.store);
        const id = c.record ? c.record.id : c.id;
        const req = os.get(id);
        req.onsuccess = () => {
          try {
            // A bill linked to a purchase (4.28.1): that purchase must be on the bill's own event, and the bill not also an order's
            if (c.store === 'expenses' && c.record?.purchase !== undefined && !purchaseChecked.has(c)) {
              const verdict = ev => {
                if (typeof c.record.purchase === 'string' && !c.record.order && (ev?.purchases || []).some(x => x.id === c.record.purchase)) return true;
                fail(new Error('This bill is linked to a purchase on another event. Nothing was saved.')); return false;
              };
              const own = changes.find(op => op.store === 'events' && op.record?.id === c.record.evId);
              if (own) { if (!verdict(own.record)) return; }
              else {
                const er = tx.objectStore('events').get(c.record.evId ?? '');
                er.onsuccess = () => { if (verdict(er.result)) { purchaseChecked.add(c); req.onsuccess(); } };
                er.onerror = e => { e.preventDefault?.(); fail(new Error('Could not verify the linked purchase. Nothing was saved.')); };
                return;
              }
            }
            const current = req.result;
            const canonicalObj = o => o ? JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k]) => k !== '_rev').sort(([a],[b]) => a.localeCompare(b)))) : '';
            const revMismatch = current && c.expected && current._rev !== undefined && c.expected._rev !== undefined && current._rev !== c.expected._rev;
            if (check && !c.unchecked && (c.expected === null ? !!current : (!current ||
                revMismatch || canonicalObj(current) !== canonicalObj(c.expected)))) {
              throw new Error('This record changed in another window. Close this form, refresh, and try again.');
            }
            // v6.5.0: what the contractor was shown, the order history and cost decisions can only be added to
            const history = c.store === 'events' && c.record && current ? labourHistoryProblem(current, c.record) : '';
            if (history) throw new Error(history + '. Nothing was saved.');
            const write = () => {
              if (c.record) {
                c.nextRev = (Number(current?._rev) || 0) + 1;
                os.put({ ...c.record, _rev: c.nextRev });
              } else os.delete(id);
            };
            const refs = check && c.record ? [
              ...(c.record.evId ? [['events', c.record.evId]] : []),
              ...(c.record.venId ? [['vendors', c.record.venId]] : []),
              ...(c.record.eventId ? [['events', c.record.eventId]] : []),
              ...(c.record.expenseId ? [['expenses', c.record.expenseId]] : [])
            ].filter(([parent, parentId]) => !changes.some(op => op.store === parent && op.record?.id === parentId)) : [];
            if (check && !c.record && ['events', 'vendors'].includes(c.store)) {
              const dependencies = c.store === 'events' ? ['expenses', 'cPays', 'vPays'] : ['expenses', 'vPays'];
              let pending = dependencies.length;
              for (const store of dependencies) {
                const children = tx.objectStore(store).getAll();
                children.onsuccess = () => {
                  const linked = children.result.some(r => r[c.store === 'events' ? 'evId' : 'venId'] === id && !changes.some(op => op.store === store && !op.record && op.id === r.id));
                  if (linked) { fail(new Error('This record has linked entries. Refresh before deleting.')); return; }
                  if (!--pending) write();
                };
              }
            } else if (!refs.length) write();
            else {
              let waiting = refs.length;
              for (const [parent, parentId] of refs) {
                const parentStore = tx.objectStore(parent);
                const checkKey = (key, onMiss) => {
                  try {
                    const r = parentStore.get(key);
                    r.onsuccess = () => {
                      if (r.result) {
                        if (parent === 'vendors' && c.record.venId && c.record.venId !== r.result.id) c.record.venId = r.result.id;
                        if (parent === 'events' && c.record.evId && c.record.evId !== r.result.id) c.record.evId = r.result.id;
                        if (!--waiting) write();
                      } else onMiss();
                    };
                    r.onerror = e => { e.preventDefault?.(); onMiss(); };
                  } catch { onMiss(); }
                };

                checkKey(parentId, () => {
                  const altKey = typeof parentId === 'string' && /^\d+$/.test(parentId.trim()) ? Number(parentId.trim())
                               : typeof parentId === 'number' ? String(parentId) : null;
                  const tryScan = () => {
                    try {
                      const allReq = parentStore.getAll();
                      allReq.onsuccess = () => {
                        const rows = allReq.result || [];
                        const match = rows.find(row => row && String(row.id).trim() === String(parentId).trim());
                        if (match) {
                          if (parent === 'vendors' && c.record.venId) c.record.venId = match.id;
                          if (parent === 'events' && c.record.evId) c.record.evId = match.id;
                          if (!--waiting) write();
                          return;
                        }
                        fail(new Error('The linked event or vendor was removed. Close this form and refresh.'));
                      };
                      allReq.onerror = () => { fail(new Error('Could not verify the linked record. Nothing was saved.')); };
                    } catch (e) { fail(e); }
                  };
                  if (altKey !== null) checkKey(altKey, tryScan);
                  else tryScan();
                });
              }
            }
          } catch (e) { fail(e); }
        };
      }
    } catch (e) { fail(e); }
  }));
}
export async function putOne(store, record) { await commitChanges([{ store, record }]); return record.id; }
export async function putChecked(store, record, expected = null) {
  await commitChanges([{ store, record, expected }], { check: true, extraStores: ['events', 'vendors'] });
  return record.id;
}
export async function putMany(store, records) { await commitChanges(records.map(record => ({ store, record }))); }
export async function deleteOne(store, id) { await commitChanges([{ store, id }]); }
export async function clearStore(store) { await commitChanges([], { clear: [store] }); }

/* ── META (app version, PIN, etc.) ──────────────── */
export async function getMeta(key) {
  const row = await getOne('meta', key);
  return row ? row.value : null;
}

export async function setMeta(key, value) {
  await putOne('meta', { id: key, value });
}

/* ── PHOTO STORAGE (compressed) ─────────────────── */
export async function savePhoto(eventId, dataUrl) {
  const compressed = await compressImage(dataUrl, 800, 0.72);
  const id = `photo_${eventId}_${crypto.randomUUID()}`;
  await putOne('photos', { id, eventId, data: compressed, createdAt: new Date().toISOString() });
  return id;
}

export async function getPhotosForEvent(eventId) {
  return withTx(db => new Promise((resolve, reject) => {
    const tx = transaction(db, 'photos', 'readonly');
    const req = tx.objectStore('photos').index('eventId').getAll(eventId);
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')));
    req.onerror   = () => reject(tx.ffError || req.error);
    tx.onabort = () => reject(tx.ffError || tx.error || new Error('Storage read aborted'));
  }));
}

export async function deletePhoto(photoId) {
  await deleteOne('photos', photoId);
}

export async function saveEventPhotos(event, dataUrls) {
  const photos = [];
  for (const raw of dataUrls) photos.push({ id: 'photo_' + crypto.randomUUID(), eventId: event.id,
    data: await compressImage(raw, 800, .72), createdAt: new Date().toISOString() });
  const record = { ...event, photoIds: [...(event.photoIds || []), ...photos.map(p => p.id)] };
  await commitChanges([{ store: 'events', record, expected: event }, ...photos.map(record => ({ store: 'photos', record, expected: null }))],
    { check: true, extraStores: ['events', 'expenses'] });
  return record;
}

// Why a bill's purchase link cannot stand, or '' if it is valid. A removed link leaves a note on the bill (linkRepair):
// when, which purchase, why, and whether on start, on restore or on saving, so its history can always be explained (4.28.1).
export const REPAIR_REASONS = { 'other-event': 'the purchase is on another event', 'also-order': 'the bill is also linked to a vendor order' };
export function purchaseLinkProblem(x, ev) {
  if (x.purchase === undefined) return '';
  if (x.order) return 'also-order';
  return (ev?.purchases || []).some(p => p.id === x.purchase) ? '' : 'other-event';
}
export function withoutPurchaseLink(x, reason, from, at = new Date().toISOString()) {
  const { purchase, ...kept } = x;
  return { ...kept, linkRepair: { at, purchase: String(purchase).slice(0, 40), reason, from } };
}
// 4.28.0 could move a purchase's bill to another event (4.28.1 fix): on start, such a bill keeps everything except the
// link to a purchase that is not on its event (or that is also an order's), so every later save and backup is valid.
export async function repairPurchaseLinks() {
  return withTx(db => new Promise((resolve, reject) => {
    const tx = transaction(db, ['events', 'expenses'], 'readwrite');
    let fixed = 0;
    tx.oncomplete = () => resolve(fixed);
    tx.onerror = tx.onabort = () => reject(tx.ffError || tx.error || new Error('Purchase link repair aborted'));
    const evs = tx.objectStore('events').getAll(), exs = tx.objectStore('expenses').getAll();
    const run = () => {
      const byId = new Map((evs.result || []).map(e => [e.id, e]));
      for (const x of exs.result || []) {
        const why = purchaseLinkProblem(x, byId.get(x.evId)); if (!why) continue;
        tx.objectStore('expenses').put({ ...withoutPurchaseLink(x, why, 'start'), _rev: (Number(x._rev) || 0) + 1 }); fixed++;
      }
    };
    let waiting = 2; evs.onsuccess = exs.onsuccess = () => { if (!--waiting) run(); };
  }));
}
// If the OS stopped the app after a bill image committed but before its form was
// saved, preserve the attachment as a draft instead of leaving an invisible orphan.
export async function recoverUnlinkedBills() {
  return withTx(db => new Promise((resolve, reject) => {
    const tx = transaction(db, ['photos', 'expenses'], 'readwrite');
    const index = tx.objectStore('photos').index('expenseId');
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.ffError || tx.error || new Error('Bill recovery aborted'));
    const req = index.openKeyCursor();
    const groups = new Map();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const expenseId = cursor.key;
        const photoId = cursor.primaryKey;
        if (expenseId) {
          if (!groups.has(expenseId)) groups.set(expenseId, []);
          groups.get(expenseId).push(photoId);
        }
        cursor.continue();
      } else {
        if (!groups.size) return;
        for (const [id, ids] of groups) {
          const get = tx.objectStore('expenses').get(id);
          get.onsuccess = () => {
            const old = get.result;
            const missing = ids.filter(bid => !(old?.billIds || []).includes(bid));
            if (old && !missing.length) return;
            const d = new Date(); const date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
            const record = old || { id, draft: true, amt: 0, evId: '', date, createdAt: d.toISOString(), notes: 'Recovered bill attachment', billIds: [] };
            tx.objectStore('expenses').put({ ...record, billIds: [...(record.billIds || []), ...missing], _rev: (record._rev || 0) + 1 });
          };
        }
      }
    };
  }));
}

/* ── BILL / INVOICE PHOTOS ───────────────────────── */
// Bills keep more detail than event photos so amounts stay readable (~150–300 KB each)
export async function saveBill(expenseId, file) {
  const data = await compressFile(file, 1400, 0.7);
  const id = `bill_${expenseId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await putOne('photos', { id, expenseId, data, createdAt: new Date().toISOString() });
  return { id, data };
}

export async function getBillsForExpense(expenseId) {
  return withTx(db => new Promise((resolve, reject) => {
    const tx = transaction(db, 'photos', 'readonly');
    const req = tx.objectStore('photos').index('expenseId').getAll(expenseId);
    req.onsuccess = () => resolve((req.result || []).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')));
    req.onerror   = () => reject(tx.ffError || req.error);
    tx.onabort = () => reject(tx.ffError || tx.error || new Error('Storage read aborted'));
  }));
}

// Decode straight from the File (no full-size data URL in memory), longest side capped
function compressFile(file, maxSide, quality) {
  const url = URL.createObjectURL(file);
  return compressImage(url, maxSide, quality).finally(() => URL.revokeObjectURL(url));
}

function compressImage(dataUrl, maxSide, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => { img.src = ''; reject(new Error('Image decoding timed out')); }, 15000);
    img.onerror = () => { clearTimeout(timer); reject(new Error('Invalid image')); };
    img.onload = () => {
      clearTimeout(timer);
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (e) { reject(e); }
    };
    img.src = dataUrl;
  });
}

/* ── MIGRATION: localStorage → IndexedDB ────────── */
const LS_KEYS = { EV:'ffv5_ev', CP:'ffv5_cp', EX:'ffv5_ex', VN:'ffv5_vn', VP:'ffv5_vp' };
const STORE_MAP = { EV:'events', CP:'cPays', EX:'expenses', VN:'vendors', VP:'vPays' };

export async function migrateFromLocalStorage() {
  if (await getMeta('ls_migrated')) return false;
  const payload = { version: 'ffv5', photos: [] };
  let any = false;
  for (const [key, store] of Object.entries(STORE_MAP)) {
    const raw = localStorage.getItem(LS_KEYS[key]);
    payload[store] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(payload[store])) throw new Error('Invalid legacy data: ' + store);
    any ||= payload[store].length > 0;
  }
  if (!any) return false;
  // No writes, including photos, occur before the entire migration is valid.
  await importAllData(payload, 'merge', { migration: true });
  return true;
}

/* ── FULL EXPORT (all stores) ────────────────────── */
export async function exportAllData() {
  const names = STORES.filter(s => s !== 'meta');
  const result = await withTx(db => new Promise((resolve, reject) => {
    const tx = transaction(db, [...names, 'meta'], 'readonly');
    const result = { version: 'ffv2', exportedAt: new Date().toISOString(), appVersion: APP_VERSION };
    names.forEach(name => { const req = tx.objectStore(name).getAll(); req.onsuccess = () => { result[name] = req.result; }; });
    const mreq = tx.objectStore('meta').getAll(); mreq.onsuccess = () => { result.menus = (mreq.result || []).map(toMenu).filter(Boolean); };
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(tx.ffError || tx.error || new Error('Backup read aborted'));
  }));
  result.manifest = await backupManifest(result);
  return result;
}

const DATA_STORES = ['events', 'expenses', 'vendors', 'cPays', 'vPays', 'photos', 'menus'];
// Backups made before the menu library have no `menus`; their check covers the six original stores
const BASE_STORES = DATA_STORES.filter(s => s !== 'menus');
const checkedStores = m => m?.counts && 'menus' in m.counts ? DATA_STORES : BASE_STORES;

/* Backup manifest (v5 backup format, manifest 1). The file keeps the legacy `version: 'ffv2'` layout so
   older app versions can still read it; the manifest adds a record count per store and a SHA-256 of
   all records, so a damaged, cut-off or edited file is caught before anything is imported. */
const MANIFEST_FORMAT = 'caterdesk-backup', MANIFEST_VERSION = 2;   // 2: menus included
async function digest(payload, stores = DATA_STORES) {
  const bytes = new TextEncoder().encode(JSON.stringify(stores.map(name => payload[name] || [])));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function backupManifest(payload) {
  return { format: MANIFEST_FORMAT, formatVersion: MANIFEST_VERSION,
    counts: Object.fromEntries(DATA_STORES.map(name => [name, (payload[name] || []).length])), sha256: await digest(payload) };
}

/* What a backup holds, checked before the user chooses to import it. Throws a plain-language error
   (nothing is changed) for a file from a newer app, a damaged or incomplete file, or not a backup. */
export async function inspectBackup(payload) {
  if (!payload || typeof payload !== 'object' || !['ffv2', 'ffv5'].includes(payload.version))
    throw new Error('This file is not a CaterDesk backup. Your data was not changed.');
  const m = payload.manifest;
  const counts = Object.fromEntries(DATA_STORES.map(name => [name, Array.isArray(payload[name]) ? payload[name].length : 0]));
  const info = { counts, exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : '', appVersion: typeof payload.appVersion === 'string' ? payload.appVersion : '', verified: false };
  if (m === undefined) return info;   // made before backups carried a manifest: readable, but cannot be checked
  if (!m || m.format !== MANIFEST_FORMAT || !Number.isSafeInteger(m.formatVersion))
    throw new Error('This backup is damaged (its check information is unreadable). Your data was not changed. Try another copy.');
  if (m.formatVersion > MANIFEST_VERSION)
    throw new Error('This backup was made by a newer CaterDesk. Update the app (Settings → Check for app updates), then import it again. Your data was not changed.');
  const stores = checkedStores(m);
  const damaged = stores.some(name => !Array.isArray(payload[name]) || m.counts?.[name] !== payload[name].length) || m.sha256 !== await digest(payload, stores);
  if (damaged) throw new Error('This backup is damaged or incomplete: it does not match its own check. Your data was not changed. Try another copy of the backup.');
  return { ...info, verified: true };
}
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
// A quantity: a finite number above 0, up to 1,00,000, with at most two decimals (6.2.0)
const qtyOk = q => typeof q === 'number' && Number.isFinite(q) && q > 0 && q <= 100000 && Math.abs(q * 100 - Math.round(q * 100)) < .001;
function amount(value, field) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1e12 || Math.abs(value * 100 - Math.round(value * 100)) > .001)
    throw new Error('Invalid money amount: ' + field + '. Use a finite number with at most two decimal places.');
}
export async function prepareImport(payload) {
  if (!payload || !['ffv2', 'ffv5'].includes(payload.version)) throw new Error('Unsupported backup version');
  const copy = structuredClone(payload);
  for (const name of DATA_STORES) {
    if (['photos', 'menus'].includes(name) && copy[name] === undefined) copy[name] = [];
    if (!Array.isArray(copy[name])) throw new Error('Missing or invalid field: ' + name);
    const seen = new Set();
    for (const row of copy[name]) {
      if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim() || row.id.length > 256 || seen.has(row.id))
        throw new Error('Missing or duplicate ID in ' + name);
      seen.add(row.id);
      if (row._rev !== undefined && (!Number.isSafeInteger(row._rev) || row._rev < 0)) throw new Error('Invalid record revision');
      for (const field of ['venue', 'mobile', 'type', 'notes', 'cat', 'head', 'mode', 'phone', 'specialty', 'dueDate', 'evId', 'venId', 'eventId', 'expenseId', 'createdAt', 'kind', 'menu', 'outVenId', 'logi', 'venueType', 'venueTypeOther', 'locality', 'typeOther', 'billKey', 'order']) {
        if (row[field] === null) row[field] = '';
        if (row[field] !== undefined && typeof row[field] !== 'string') throw new Error('Invalid text field: ' + field);
      }
      if (row.guests !== undefined && (!Number.isSafeInteger(row.guests) || row.guests < 0)) throw new Error('Invalid guest count');
      if (['events', 'vendors'].includes(name) && (typeof row.name !== 'string' || !row.name.trim())) throw new Error('Missing name in ' + name);
      // Vendor GSTIN and registered business name (4.27.0): optional; a person has neither
      if (name === 'vendors' && ((row.gstin !== undefined && !gstinValid(row.gstin)) || (row.legalName !== undefined && (typeof row.legalName !== 'string' || row.legalName.length > 200))
        || (row.kind === 'person' && (row.gstin !== undefined || row.legalName !== undefined)))) throw new Error('Invalid vendor GSTIN');
      if (name === 'vendors' && row.oneTime !== undefined && row.oneTime !== true) throw new Error('Invalid one-time vendor flag');   // 4.31.22
      if (name === 'expenses' && row.fromOrder !== undefined && (row.fromOrder !== true || !row.order)) throw new Error('Invalid order price');   // 4.31.24
      if (name === 'expenses' && ((row.billCovers !== undefined && (!Array.isArray(row.billCovers) || row.billCovers.length > 20 || row.billCovers.some(v => typeof v !== 'string' || !v || v.length > 80)))
        || (row.billOn !== undefined && (typeof row.billOn !== 'string' || !row.billOn || row.billOn.length > 80)))) throw new Error('Invalid bill photo link');   // 5.3.4
      // One bill for several orders of its vendor (5.1.1): the other orders, besides its own `order`, each once
      if (name === 'expenses' && row.alsoOrders !== undefined && (!row.order || row.fromOrder || row.purchase !== undefined || !Array.isArray(row.alsoOrders) || !row.alsoOrders.length || row.alsoOrders.length > 50
        || row.alsoOrders.some(id => typeof id !== 'string' || !id || id.length > 40 || id === row.order) || new Set(row.alsoOrders).size !== row.alsoOrders.length)) throw new Error('Invalid order links');
      if (name === 'events') { amount(row.billing, 'billing'); if (row.budget !== undefined) amount(row.budget, 'budget'); }
      // 6.8.5: money given back to a client is a client payment below zero, always marked as a refund (never one without the other)
      if (name === 'cPays' && row.refund !== undefined && (row.refund !== true || !(row.amt < 0))) throw new Error('Invalid refund');
      if (['expenses', 'cPays', 'vPays'].includes(name)) amount(name === 'cPays' && row.refund ? -row.amt : row.amt ?? (row.draft ? 0 : undefined), name);
      if (['events', 'expenses', 'cPays', 'vPays'].includes(name) && !row.draft && !validDate(row.date)) throw new Error('Invalid date in ' + name);
      for (const field of ['photoIds', 'billIds', 'photos', 'dishes', 'orders']) if (row[field] !== undefined && !Array.isArray(row[field])) throw new Error('Invalid ' + field);
      for (const field of ['photoIds', 'billIds']) if (row[field]?.some(id => typeof id !== 'string' || !id)) throw new Error('Invalid attachment ID');
      if (name === 'photos' && (typeof row.data !== 'string' || !/^data:image\/(jpeg|png|webp|gif);base64,/.test(row.data))) throw new Error('Invalid photo data');
      if (row.pay && !['paid', 'credit'].includes(row.pay)) throw new Error('Invalid payment state');
      if (row.outsourced !== undefined && typeof row.outsourced !== 'boolean') throw new Error('Invalid outsourced flag');
      if (row.meals !== undefined && (!Array.isArray(row.meals) || row.meals.some(m => !['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'].includes(m)))) throw new Error('Invalid meals');
      if (name === 'events') { checkLabourPlan(row.labourPlan); checkLabourOrders(row.labourOrders); }   // v6.5.0
      // 6.6.2: messages given to a vendor or contractor outside an order (a cook's menu), kept for reference
      if (row.sentLog !== undefined && (name !== 'events' || !Array.isArray(row.sentLog) || row.sentLog.length > 300 || row.sentLog.some(x => !x || typeof x.id !== 'string' || !x.id || x.id.length > 40
        || typeof x.at !== 'string' || x.at.length > 40 || x.kind !== 'menu' || typeof x.text !== 'string' || x.text.length > 8000 || !['wa', 'copy'].includes(x.how)
        || (x.row !== undefined && (typeof x.row !== 'string' || x.row.length > 40)) || (x.venId !== undefined && (typeof x.venId !== 'string' || x.venId.length > 40))
        || (x.lang !== undefined && !['en', 'mr', 'hi'].includes(x.lang))))) throw new Error('Invalid sent messages');
      // 6.9.0: what was paid over or under a bill, closed as an adjustment: amt = the bill + adj
      if (row.adj !== undefined && (name !== 'expenses' || !Number.isFinite(row.adj) || !row.adj || !(row.amt - row.adj > 0) || row.split)) throw new Error('Invalid bill adjustment');
      // 6.9.0: simple labour entries: a contractor's workers by day and shift, linked to their one expense
      if (row.labourBills !== undefined && (name !== 'events' || !Array.isArray(row.labourBills) || row.labourBills.length > 100 || row.labourBills.some(b => !b || [b.id, b.expId].some(v => typeof v !== 'string' || !v || v.length > 40)
        || (b.venId !== undefined && (typeof b.venId !== 'string' || !b.venId || b.venId.length > 40)) || typeof b.role !== 'string' || !b.role || b.role.length > 80
        || !Array.isArray(b.lines) || b.lines.length > 400 || b.lines.some(l => !l || typeof l.role !== 'string' || !l.role || l.role.length > 80 || !validDate(l.date) || !['l', 'm', 'e', 'n'].includes(l.shift) || !Number.isSafeInteger(l.n) || l.n < 1 || l.n > 10000))
        || new Set(row.labourBills.map(b => b.id)).size !== row.labourBills.length || new Set(row.labourBills.map(b => b.expId)).size !== row.labourBills.length)) throw new Error('Invalid labour entries');
      if (row.labour !== undefined && (typeof row.labour !== 'object' || !Array.isArray(row.labour?.rows)
        || row.labour.rows.some(r => r?.venId !== undefined && (typeof r.venId !== 'string' || !r.venId || r.venId.length > 40))
        || row.labour.rows.some(r => r?.asked !== undefined && (!Number.isSafeInteger(r.asked) || r.asked < 0 || r.asked > 10000))
        || row.labour.rows.some(r => r?.dishes !== undefined && (!Array.isArray(r.dishes) || r.dishes.length > 40 || r.dishes.some(n => typeof n !== 'string' || n.length > 80))))) throw new Error('Invalid labour sheet');   // venId: 5.1.0; dishes: 5.4.3
      if (row.kind && !(name === 'vPays' ? ['credit'] : ['vendor', 'person']).includes(row.kind)) throw new Error(name === 'vPays' ? 'Invalid payment kind' : 'Invalid vendor kind');
      if (row.guestCounts !== undefined && (typeof row.guestCounts !== 'object' || row.guestCounts === null || Array.isArray(row.guestCounts) || Object.entries(row.guestCounts).some(([k, c]) =>
        !['all', 'breakfast', 'lunch', 'hightea', 'dinner', 'latenight'].includes(k) || !c || !Number.isSafeInteger(c.contracted) || c.contracted < 0 || (amount(c.rate, 'plate rate'), false)
        || !Array.isArray(c.counts) || c.counts.some(x => !x || !Number.isSafeInteger(x.n) || x.n < 0 || typeof x.at !== 'string')
        || !Array.isArray(c.requests) || c.requests.some(r => !r || !Number.isSafeInteger(r.qty) || r.qty <= 0 || !['requested', 'approved'].includes(r.status)
          || (r.status === 'approved' && !(Number.isSafeInteger(r.accepted) && r.accepted >= 0 && r.accepted <= r.qty)) || (amount(r.rate, 'extra plate rate'), false))))) throw new Error('Invalid guest count');
      if (row.guestCounts && Object.values(row.guestCounts).some(c => c.requests.some(r => (r.evidence !== undefined && !['written', 'verbal'].includes(r.evidence)) || (r.text !== undefined && typeof r.text !== 'string')))) throw new Error('Invalid guest count');
      if (row.countPolicy !== undefined && (typeof row.countPolicy !== 'object' || row.countPolicy === null || Array.isArray(row.countPolicy)
        || ['method', 'counter', 'rep', 'repPhone', 'rules'].some(k => row.countPolicy[k] !== undefined && (typeof row.countPolicy[k] !== 'string' || row.countPolicy[k].length > 2000))
        || (row.countPolicy.method && !COUNT_METHOD_IDS.includes(row.countPolicy.method)))) throw new Error('Invalid count arrangement');
      /* 6.2.0: client extras (what is charged besides the meals): name, how it is charged, the team's details */
      if (row.extras !== undefined && (!Array.isArray(row.extras) || row.extras.length > 100 || row.extras.some(x => !x || typeof x.id !== 'string' || !x.id || x.id.length > 64
        || typeof x.name !== 'string' || !x.name.trim() || x.name.length > 80 || !['piece', 'fixed', 'included'].includes(x.charge)
        || (x.charge === 'piece' ? !qtyOk(x.qty) || x.qty <= 0 || (amount(x.rate, 'extra rate'), false) || !(x.rate > 0) || x.amt !== undefined
          : x.charge === 'fixed' ? (amount(x.amt, 'extra amount'), false) || !(x.amt > 0) || x.rate !== undefined : x.rate !== undefined || x.amt !== undefined)
        || (x.qty !== undefined && !qtyOk(x.qty)) || [['unit', 20], ['work', 120], ['note', 300], ['meal', 12]].some(([k, n]) => x[k] !== undefined && (typeof x[k] !== 'string' || x[k].length > n))
        || (x.meal && !['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'].includes(x.meal)) || (x.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time))))) throw new Error('Invalid client extras');
      if (row.functionSheet !== undefined && (typeof row.functionSheet !== 'object' || row.functionSheet === null || Array.isArray(row.functionSheet)
        || ['timings', 'setup'].some(k => row.functionSheet[k] !== undefined && (typeof row.functionSheet[k] !== 'string' || row.functionSheet[k].length > 4000)))) throw new Error('Invalid function sheet');
      if (row.billChanges !== undefined && (!Array.isArray(row.billChanges) || row.billChanges.some(b => !b || typeof b.reason !== 'string' || (amount(b.from, 'bill'), amount(b.to, 'bill'), false)
        || (b.kind !== undefined && !['discount', 'waiver', 'writeoff'].includes(b.kind)) || (b.ack !== undefined && !['written', 'verbal', 'none'].includes(b.ack))
        || (b.kind && !(b.to < b.from && b.reason.trim()))))) throw new Error('Invalid bill history');
      // A menu as the client saw it: meals with dish names and diet marks only (4.25.0). Names and text are checked no more
      // strictly than the event's own (any dish or event name, any number of dishes), so sending a menu never makes a backup unrestorable.
      const cmStr = (v, max) => typeof v === 'string' && v.length <= max;
      const badCmDish = d => !d || typeof d.name !== 'string' || (d.diet !== undefined && (!Array.isArray(d.diet) || d.diet.some(x => !cmStr(x, 40)))) || Object.keys(d).some(k => !['name', 'diet'].includes(k));
      const badClientMenu = m => !m || typeof m !== 'object' || !cmStr(m.v, 40) || typeof m.label !== 'string' || !Array.isArray(m.meals) || m.meals.length > 30
        || m.meals.some(x => !x || typeof x.title !== 'string' || typeof x.when !== 'string' || !Number.isSafeInteger(x.guests) || x.guests < 0 || !Array.isArray(x.dishes) || x.dishes.some(badCmDish))
        || !Array.isArray(m.shared) || m.shared.some(badCmDish);
      if (row.menuDocs !== undefined && (!Array.isArray(row.menuDocs) || row.menuDocs.length > 200 || row.menuDocs.some(d => !d || !cmStr(d.id, 40) || typeof d.at !== 'string' || (d.date !== undefined && !validDate(d.date)) || !cmStr(d.v, 40)
        || !Number.isSafeInteger(d.layout) || badClientMenu(d.menu) || typeof d.text !== 'string' || !d.event || typeof d.event.name !== 'string' || !cmStr(d.event.date, 10)
        || (d.profile !== undefined && (typeof d.profile !== 'object' || d.profile === null || Object.values(d.profile).some(v => typeof v !== 'string' || v.length > 1000)))))) throw new Error('Invalid menu sent to client');
      if (row.quotes !== undefined && (!Array.isArray(row.quotes) || row.quotes.length > 100 || row.quotes.some(qt => !qt || !Number.isSafeInteger(qt.v) || qt.v < 1
        || !['draft', 'sent', 'accepted', 'declined'].includes(qt.status) || !Array.isArray(qt.lines) || qt.lines.length > 50
        || qt.lines.some(l => !l || (l.menu !== undefined && (typeof l.menu !== 'string' || l.menu.length > 64)) || (l.kind === 'meal' ? !['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'].includes(l.meal) || !Number.isSafeInteger(l.guests) || l.guests < 0 || (amount(l.rate, 'quote rate'), false)
          : !['item', 'discount'].includes(l.kind) || typeof l.label !== 'string' || l.label.length > 200 || (amount(l.amt, 'quote amount'), false)
            // 6.2.0: an item charged per piece keeps its quantity × rate, and its amount is exactly that
            || (l.qty !== undefined && (l.kind !== 'item' || !qtyOk(l.qty) || (amount(l.rate, 'quote item rate'), false) || Math.round(Math.round(l.qty * 100) * Math.round(l.rate * 100) / 100) !== Math.round(l.amt * 100)))
            || (l.unit !== undefined && (typeof l.unit !== 'string' || l.unit.length > 20))))
        || [qt.terms, qt.text, qt.by].some(x => x !== undefined && (typeof x !== 'string' || x.length > 5000))
        || (qt.profile !== undefined && (typeof qt.profile !== 'object' || qt.profile === null || Object.values(qt.profile).some(v => typeof v !== 'string' || v.length > 1000)))
        || (qt.snap !== undefined && (!qt.snap || typeof qt.snap.event?.name !== 'string' || typeof qt.snap.event?.date !== 'string' || (qt.snap.event.venue !== undefined && typeof qt.snap.event.venue !== 'string')
          || typeof qt.snap.menus !== 'object' || qt.snap.menus === null || Object.values(qt.snap.menus).some(m => !m || typeof m.name !== 'string' || !Array.isArray(m.items) || m.items.length > 120 || m.items.some(i => typeof i !== 'string' || i.length > 200))))
        || (qt.annex !== undefined && (typeof qt.annex !== 'string' || !qt.annex || qt.annex.length > 40))
        || (qt.snap?.annex !== undefined && badClientMenu(qt.snap.annex)) || (qt.snap?.layout !== undefined && !Number.isSafeInteger(qt.snap.layout))
        || (qt.evidence !== undefined && !['written', 'verbal'].includes(qt.evidence)) || (qt.option !== undefined && !/^[A-H]$/.test(qt.option)))
        || new Set(row.quotes.map(qt => qt.v)).size !== row.quotes.length)) throw new Error('Invalid quote');
      if (name === 'menus' && (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 80
        || (row.meals !== undefined && (!Array.isArray(row.meals) || row.meals.some(m => !['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'].includes(m))))
        || !Array.isArray(row.slabs) || !row.slabs.length || row.slabs.length > 10 || row.slabs.some(s => !s || !Number.isSafeInteger(s.min) || s.min < 0 || (amount(s.rate, 'menu rate'), false))
        || !Array.isArray(row.items) || row.items.length > 120 || row.items.some(i => typeof i !== 'string' || i.length > 200)
        || (row.hidden !== undefined && typeof row.hidden !== 'boolean') || (row.leaf !== undefined && typeof row.leaf !== 'boolean'))) throw new Error('Invalid menu');
      if (row.hiddenTips !== undefined && (!Array.isArray(row.hiddenTips) || row.hiddenTips.length > 100 || row.hiddenTips.some(k => typeof k !== 'string' || k.length > 120))) throw new Error('Invalid suggestion settings');
      if (row.gst !== undefined && (!row.gst || !(Number(row.gst.rate) > 0 && Number(row.gst.rate) <= 100) || (amount(row.gst.taxable, 'GST taxable amount'), amount(row.gst.amount, 'GST'), false)
        || (row.gst.from !== undefined && typeof row.gst.from !== 'string'))) throw new Error('Invalid GST');
      if (row.quotes?.some(qt => qt.gst !== undefined && (!qt.gst || !(Number(qt.gst.rate) > 0 && Number(qt.gst.rate) <= 100) || (amount(qt.gst.taxable, 'GST taxable amount'), false)))) throw new Error('Invalid quote');
      // 6.3.2: a quote item drafted from an extra names it (xid: same limit as an extra's id, one line per extra)
      if (row.quotes?.some(qt => qt?.lines?.some(l => l?.xid !== undefined && (l.kind !== 'item' || typeof l.xid !== 'string' || !l.xid || l.xid.length > 64))
        || (xs => new Set(xs).size !== xs.length)((qt?.lines || []).map(l => l?.xid).filter(Boolean)))) throw new Error('Invalid quote');
      // 6.2.2: where the bill came from (calculated, agreed, accepted quote); a quote line for a repeated meal names its service
      if (row.billFrom !== undefined && !['calc', 'agreed', 'quote'].includes(row.billFrom)) throw new Error('Invalid bill');
      if (row.quotes?.some(qt => qt?.lines?.some(l => l?.kind === 'meal' && ((l.svc !== undefined && (typeof l.svc !== 'string' || !l.svc || l.svc.length > 40)) || (l.label !== undefined && (typeof l.label !== 'string' || l.label.length > 80)))))) throw new Error('Invalid quote');
      if (row.billClearedAt !== undefined && (typeof row.billClearedAt !== 'string' || row.billClearedAt.length > 40 || Number.isNaN(Date.parse(row.billClearedAt)))) throw new Error('Invalid bill history');
      if (row.dispute !== undefined && (!row.dispute || typeof row.dispute.reason !== 'string' || !row.dispute.reason.trim() || typeof row.dispute.at !== 'string' || (amount(row.dispute.amt, 'disputed amount'), false))) throw new Error('Invalid dispute');
      // An order's meal, the approved menu it follows and the guests it was planned on (4.26.0)
      if (row.orders?.some(o => o && ((o.svc !== undefined && (typeof o.svc !== 'string' || !o.svc || o.svc.length > 40)) || (o.menuVersion !== undefined && (typeof o.menuVersion !== 'string' || o.menuVersion.length > 40))
        || (o.basis !== undefined && (!o.basis || !Number.isSafeInteger(o.basis.guests) || o.basis.guests < 0 || !['meal', 'event'].includes(o.basis.from)))
        || (o.reminded !== undefined && (!Array.isArray(o.reminded) || o.reminded.length > 20 || o.reminded.some(t => typeof t !== 'string' || t.length > 40)))
        || (o.price !== undefined && !(typeof o.price === 'number' && Number.isFinite(o.price) && o.price > 0 && o.price < 1e9))
        || (o.forDate !== undefined && !validDate(o.forDate))))) throw new Error('Invalid order');   // price: 4.31.24; forDate (event date it was made for): 6.2.1
      if (row.purchases?.some(p => p?.forDate !== undefined && !validDate(p.forDate))) throw new Error('Invalid purchase');
      if (row.orders?.some(o => o?.messages !== undefined && (!Array.isArray(o.messages) || o.messages.some(m => !m || typeof m.text !== 'string' || !['prepared', 'opened', 'sent', 'confirmed'].includes(m.status))))) throw new Error('Invalid order messages');
      // Purchases of bought items (4.28.0)
      if (row.purchases !== undefined && (!Array.isArray(row.purchases) || row.purchases.length > 500 || new Set(row.purchases.map(p => p?.id)).size !== row.purchases.length
        || row.purchases.some(p => !p || typeof p.id !== 'string' || !p.id || p.id.length > 40 || typeof p.item !== 'string' || !p.item.trim() || !['buy', 'finish'].includes(p.src)
          || (p.svc !== undefined && (typeof p.svc !== 'string' || !p.svc || p.svc.length > 40)) || (p.venId !== undefined && typeof p.venId !== 'string')
          || typeof p.qty !== 'number' || !Number.isFinite(p.qty) || p.qty <= 0 || !['pcs', 'kg', 'litre', 'packet', 'bottle', 'carton', 'tub', 'box', 'dozen', 'ladi'].includes(p.unit)
          || !validDate(p.date) || (p.time !== undefined && (typeof p.time !== 'string' || p.time.length > 10)) || (p.notes !== undefined && (typeof p.notes !== 'string' || p.notes.length > 500))
          || (p.estCost !== undefined && (amount(p.estCost, 'estimated cost'), false)) || !['prepared', 'opened', 'sent', 'confirmed', 'delivered', 'cancelled'].includes(p.status)
          || (p.changed !== undefined && p.changed !== true) || (p.messages !== undefined && (!Array.isArray(p.messages) || p.messages.some(m => !m || typeof m.text !== 'string' || !['prepared', 'opened', 'sent', 'confirmed'].includes(m.status))))
          || (p.reminded !== undefined && (!Array.isArray(p.reminded) || p.reminded.length > 20 || p.reminded.some(t => typeof t !== 'string' || t.length > 40)))
          || (p.grp !== undefined && (typeof p.grp !== 'string' || !p.grp || p.grp.length > 40)) || (p.extra !== undefined && p.extra !== true)
          || (p.qtyText !== undefined && (typeof p.qtyText !== 'string' || !p.qtyText.trim() || p.qtyText.length > 60))))) throw new Error('Invalid purchase');   // grp, extra: 5.5.0; qtyText: 6.6.2
      if (row.additional !== undefined && typeof row.additional !== 'boolean') throw new Error('Invalid extra flag');
      if (name === 'events' && row.quick !== undefined && row.quick !== true) throw new Error('Invalid quick event flag');   // 5.6.0
      if (row.linkRepair !== undefined && (name !== 'expenses' || !row.linkRepair || typeof row.linkRepair !== 'object' || typeof row.linkRepair.at !== 'string' || row.linkRepair.at.length > 40
        || typeof row.linkRepair.purchase !== 'string' || row.linkRepair.purchase.length > 40 || !Object.hasOwn(REPAIR_REASONS, row.linkRepair.reason)
        || !['start', 'restore', 'edit'].includes(row.linkRepair.from))) throw new Error('Invalid link repair note');
      if (row.split !== undefined && (!row.split || typeof row.split.id !== 'string' || (amount(row.split.total, 'shared bill'), false))) throw new Error('Invalid shared bill');
      if (row.stock !== undefined && (row.stock !== true || name !== 'expenses' || row.evId)) throw new Error('Invalid common stock entry');
      if (row.billNo !== undefined && (typeof row.billNo !== 'string' || row.billNo.length > 60)) throw new Error('Invalid bill number');
      const badParts = list => !Array.isArray(list) || list.length > 100 || list.some(x => !x || typeof x.evId !== 'string' || (amount(x.amt, 'bill part'), false));
      if (row.allocLog !== undefined && (!Array.isArray(row.allocLog) || row.allocLog.length > 50
        || row.allocLog.some(l => !l || typeof l.at !== 'string' || badParts(l.parts) || (l.from !== undefined && badParts(l.from))))) throw new Error('Invalid bill allocation history');
      if (row.payPlan !== undefined && (!Array.isArray(row.payPlan) || row.payPlan.some(m => !m || typeof m.id !== 'string' || !['booking', 'date', 'before', 'after'].includes(m.when)
        || (m.pct != null ? !(typeof m.pct === 'number' && m.pct > 0 && m.pct <= 100) || (m.fixedAmt !== undefined && (amount(m.fixedAmt, 'milestone'), false)) : (amount(m.amt, 'milestone'), false))
        || (m.when === 'date' && !validDate(m.date)) || (['before', 'after'].includes(m.when) && !(Number.isSafeInteger(m.days) && m.days >= 0))))) throw new Error('Invalid payment schedule');
      if (row.counterPlan !== undefined && (typeof row.counterPlan !== 'object' || row.counterPlan === null || Array.isArray(row.counterPlan) || Object.values(row.counterPlan).some(c => !c || typeof c !== 'object'
        || (c.takeUp !== undefined && !(typeof c.takeUp === 'number' && c.takeUp > 0 && c.takeUp <= 100)) || (c.minimum !== undefined && !(Number.isSafeInteger(c.minimum) && c.minimum >= 0))))) throw new Error('Invalid counter plan');
      if (row.mealPlan !== undefined && (typeof row.mealPlan !== 'object' || row.mealPlan === null || Array.isArray(row.mealPlan) || Object.entries(row.mealPlan).some(([m, v]) => (v?.menu !== undefined && (typeof v.menu !== 'string' || v.menu.length > 64)) || !['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'].includes(m) || !v || !Number.isSafeInteger(v.guests) || v.guests < 0 || (amount(v.rate, 'meal rate'), false)))) throw new Error('Invalid meal pricing');
      if (row.dishes?.some(d => !d || typeof d.name !== 'string' || (d.meal !== undefined && !['breakfast', 'lunch', 'hightea', 'dinner', 'latenight'].includes(d.meal))
        || (d.part !== undefined && d.part !== true) || (d.at !== undefined && d.at !== 'venue'))) throw new Error('Invalid menu');   // part, at: 4.31.24
      if (row.menuVersions !== undefined && (!Array.isArray(row.menuVersions) || row.menuVersions.some(v => !v || !Array.isArray(v.dishes)))) throw new Error('Invalid menu history');
      /* Meal-by-meal menus (4.22.0). Dish details: one food type, diet marks (Jain, no onion-garlic and vegan never on
         an egg or non-veg dish), course (usual or your own), the service it belongs to. Services: unique ids, a meal (or none). */
      const MEAL_KEYS = ['', 'breakfast', 'lunch', 'hightea', 'dinner', 'latenight'];
      const str = (v, max) => typeof v === 'string' && v.length <= max;
      if (row.dishes?.some(d => (d.svc !== undefined && (!str(d.svc, 40) || !d.svc)) || (d.id !== undefined && !str(d.id, 40)) || (d.head !== undefined && !str(d.head, 120))
        || (d.cat !== undefined && (!str(d.cat, 40) || !d.cat.trim())) || (d.type !== undefined && !['veg', 'egg', 'nonveg'].includes(d.type))
        || (d.diet !== undefined && (!Array.isArray(d.diet) || new Set(d.diet).size !== d.diet.length || d.diet.some(x => !['jain', 'no_onion_garlic', 'vegan', 'gluten_free', 'nut_free'].includes(x))))
        || ((d.diet || []).some(x => ['jain', 'no_onion_garlic', 'vegan'].includes(x)) && (d.type === 'egg' || d.type === 'nonveg'))
        || (d.manual !== undefined && typeof d.manual !== 'boolean')
        // Bought dishes (4.28.0): ready-made or finished by us; never also a counter
        || (d.src !== undefined && (!['buy', 'finish'].includes(d.src) || (d.head || '') !== '')))) throw new Error('Invalid dish details');
      if (row.services !== undefined && (!Array.isArray(row.services) || row.services.length > 30 || new Set(row.services.map(s => s?.id)).size !== row.services.length
        || row.services.some(s => !s || !str(s.id, 40) || !s.id || !MEAL_KEYS.includes(s.meal) || (s.date !== undefined && !validDate(s.date)) || (s.time !== undefined && !str(s.time, 10))
          || (s.guests !== undefined && (!Number.isSafeInteger(s.guests) || s.guests < 0)) || (s.rate !== undefined && (amount(s.rate, 'meal rate'), false))
          || (s.template !== undefined && (!s.template || !str(s.template.id, 64) || !s.template.id || !str(s.template.name, 120)))))) throw new Error('Invalid meal menus');
      if (row.servicesSig !== undefined && !str(row.servicesSig, 16)) throw new Error('Invalid meal menus');
      // Client-approved menu versions (4.24.0): numbered 1, 2, … in order; each a copy of the meals and their dishes.
      // A copied dish is checked no more strictly than the event's own dishes (any name, any number), so approving never makes a backup unrestorable.
      const badSnapDish = d => !d || typeof d.name !== 'string' || !d.name.trim() || (d.src !== undefined && !['buy', 'finish'].includes(d.src)) || (d.head !== undefined && !str(d.head, 120)) || (d.cat !== undefined && !str(d.cat, 40))
        || (d.type !== undefined && !['veg', 'egg', 'nonveg'].includes(d.type)) || (d.diet !== undefined && (!Array.isArray(d.diet) || d.diet.some(x => !['jain', 'no_onion_garlic', 'vegan', 'gluten_free', 'nut_free'].includes(x))));
      if (row.menuApproved !== undefined && (!Array.isArray(row.menuApproved) || row.menuApproved.length > 200
        || row.menuApproved.some((v, i) => !v || !str(v.id, 40) || !v.id || v.n !== i + 1 || typeof v.at !== 'string' || !['written', 'verbal'].includes(v.by) || (v.who !== undefined && !str(v.who, 200))
          || !Array.isArray(v.services) || v.services.length > 30 || v.services.some(s => !s || !str(s.id, 40) || !MEAL_KEYS.includes(s.meal) || (s.date !== undefined && !validDate(s.date)) || (s.time !== undefined && !str(s.time, 10))
            || !Number.isSafeInteger(s.guests) || s.guests < 0 || (amount(s.rate, 'meal rate'), false) || (s.template !== undefined && (!s.template || !str(s.template.id, 64) || !str(s.template.name, 120)))
            || !Array.isArray(s.dishes) || s.dishes.some(badSnapDish))
          || !Array.isArray(v.shared) || v.shared.some(badSnapDish) || (v.pending !== undefined && (!Array.isArray(v.pending) || v.pending.some(x => !str(x, 40)))))
        || new Set(row.menuApproved.map(v => v.id)).size !== row.menuApproved.length)) throw new Error('Invalid approved menu');
      if (row.logistics !== undefined && (typeof row.logistics !== 'object' || row.logistics === null || Array.isArray(row.logistics) || Object.values(row.logistics).some(v => typeof v !== 'string'))) throw new Error('Invalid venue logistics');
      if (row.recon != null && (typeof row.recon !== 'object' || Array.isArray(row.recon) || !Number.isSafeInteger(row.recon.costPaise) || !Number.isSafeInteger(row.recon.billPaise) || typeof row.recon.sig !== 'string')) throw new Error('Invalid reconciliation');
      if (row.reconHistory !== undefined && (!Array.isArray(row.reconHistory) || row.reconHistory.some(h => !h || typeof h !== 'object' || !['reconciled', 'reopened'].includes(h.action)))) throw new Error('Invalid reconciliation history');
    }
  }
  for (const ev of copy.events) {
    if (!ev.photos?.length) continue;
    ev.photoIds = [...(ev.photoIds || [])];
    for (const raw of ev.photos) {
      const data = await compressImage(raw, 800, .72);
      const id = 'photo_' + crypto.randomUUID();
      copy.photos.push({ id, eventId: ev.id, data, createdAt: new Date().toISOString() });
      ev.photoIds.push(id);
    }
    delete ev.photos;
  }
  return copy;
}
export async function importAllData(payload, mode = 'replace', { migration = false } = {}) {
  if (!['replace', 'merge'].includes(mode)) throw new Error('Invalid import mode');
  await inspectBackup(payload);   // a damaged or newer-format file never reaches the database
  const data = await prepareImport(payload);
  return withTx(db => new Promise((resolve, reject) => {
    const tx = transaction(db, [...BASE_STORES, 'meta'], 'readwrite');
    let failure;
    const current = {}; let pending = DATA_STORES.length, repaired = 0;
    tx.oncomplete = () => resolve({ repaired });
    tx.onerror = tx.onabort = () => reject(failure || tx.ffError || tx.error || new Error('Import aborted; previous data retained'));
    DATA_STORES.forEach(name => {
      const req = tx.objectStore(phys(name)).getAll();
      req.onsuccess = () => {
        current[name] = name === 'menus' ? (req.result || []).map(toMenu).filter(Boolean) : req.result;
        if (--pending) return;
        try {
          const final = {};
          for (const store of DATA_STORES) {
            const rows = new Map((mode === 'merge' ? current[store] : []).map(r => [r.id, r]));
            for (const row of data[store]) {
              const prior = rows.get(row.id);
              const canonical = r => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => k !== '_rev').sort(([a],[b]) => a.localeCompare(b))));
              if (prior && canonical(prior) !== canonical(row)) throw new Error('Merge conflict in ' + store + ': ' + row.id + '. Current data was kept.');
              rows.set(row.id, { ...row, _rev: (prior?._rev || row._rev || 0) + 1 });
            }
            final[store] = rows;
          }
          for (const [store, rows] of Object.entries(final)) for (const row of rows.values()) {
            const ref = (field, target, required = false) => {
              if ((required || row[field]) && !final[target].has(row[field])) throw new Error('Missing ' + target + ' reference in ' + store + ': ' + row.id);
            };
            if (store === 'expenses') { ref('evId', 'events', !row.draft && !row.stock); ref('venId', 'vendors'); }
            // A bill linked to a purchase (4.28.0): that purchase exists on the bill's event, and the bill is not also an order's
            if (store === 'expenses' && row.purchase !== undefined && typeof row.purchase !== 'string') throw new Error('Invalid purchase link in expenses: ' + row.id);
            // 4.28.0 could move a purchase's bill to another event: such a backup still restores in full. The bill and its
            // amount are kept; only the link to a purchase that is not on its event (or that is also an order's) is removed.
            const why = store === 'expenses' ? purchaseLinkProblem(row, final.events.get(row.evId)) : '';
            if (why) { rows.set(row.id, withoutPurchaseLink(row, why, 'restore')); repaired++; }
            if (store === 'cPays') ref('evId', 'events', true);
            if (store === 'vPays') { ref('venId', 'vendors', true); ref('evId', 'events'); }
            if (store === 'photos') { ref('eventId', 'events'); ref('expenseId', 'expenses'); }
            for (const id of [...(row.photoIds || []), ...(row.billIds || [])]) if (!final.photos.has(id)) throw new Error('Missing attachment: ' + id);
          }
          for (const store of DATA_STORES) {
            const os = tx.objectStore(phys(store));
            if (store === 'menus') {
              if (mode === 'replace') for (const r of current.menus) os.delete(MENU_PREFIX + r.id);
              for (const row of final.menus.values()) os.put(fromMenu(row));
              continue;
            }
            if (mode === 'replace') os.clear();
            for (const row of final[store].values()) os.put(row);
          }
          if (migration) tx.objectStore('meta').put({ id: 'ls_migrated', value: new Date().toISOString() });
        } catch (e) { failure = e; tx.abort(); }
      };
    });
  }));
}
export const APP_VERSION = '6.10.0';
const COUNT_METHOD_IDS = ['tokens', 'tally', 'gate', 'coupons', 'joint', 'other'];
// v4.18.0 kept menus in their own store (database version 5): copy them into meta once and empty that store
export async function migrateLegacyMenus() {
  return withTx(db => new Promise((resolve, reject) => {
    if (!db.objectStoreNames.contains('menus')) { resolve(0); return; }
    const tx = transaction(db, ['menus', 'meta'], 'readwrite'), legacy = tx.objectStore('menus'), meta = tx.objectStore('meta');
    let moved = 0;
    const req = legacy.getAll();
    req.onsuccess = () => {
      for (const r of req.result || []) { const key = MENU_PREFIX + r.id; const has = meta.get(key);
        has.onsuccess = () => { if (!has.result) { meta.put({ ...r, id: key }); moved++; } }; }
      legacy.clear();
    };
    tx.oncomplete = () => resolve(moved);
    tx.onerror = tx.onabort = () => reject(tx.ffError || tx.error || new Error('Menu move aborted'));
  }));
}
export async function checkAndMigrate() {
  await openDB();
  const storedVer = await getMeta('app_version');
  try { await migrateFromLocalStorage(); } catch (e) {
    console.error('Legacy migration left unchanged:', e);
    setTimeout(() => window.dispatchEvent(new CustomEvent('ff-migration-error', { detail: e.message })), 500);
  }
  await setMeta('app_version', APP_VERSION);
  await recoverUnlinkedBills();
  try { const n = await repairPurchaseLinks(); if (n) setTimeout(() => window.dispatchEvent(new CustomEvent('ff-link-repair', { detail: n })), 600); }
  catch (e) { console.error('Purchase link repair left unchanged:', e); }
  return storedVer;
}
