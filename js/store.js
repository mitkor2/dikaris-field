// Local storage of cases. Everything stays on the device (IndexedDB).
// Every change also writes an entry to a hash-chained log, so later alterations can be detected.
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let dbp;
const db = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('dikaris-field', 2);
  r.onupgradeneeded = e => {
    const d = r.result;
    if (e.oldVersion < 1) {
      d.createObjectStore('cases', { keyPath: 'id' });
      d.createObjectStore('items', { keyPath: 'id' }).createIndex('caseId', 'caseId');
      d.createObjectStore('blobs', { keyPath: 'id' }).createIndex('caseId', 'caseId');
      d.createObjectStore('log', { keyPath: ['caseId', 'seq'] });
    }
    // library: own protocols and report templates. meta: the wrapped key of the passcode lock.
    if (e.oldVersion < 2) { d.createObjectStore('library', { keyPath: 'id' }); d.createObjectStore('meta', { keyPath: 'id' }); }
  };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); };
  r.onerror = () => { dbp = null; no(r.error); };
});
const read = async (s, f) => req(f((await db()).transaction(s).objectStore(s)));
const range = id => IDBKeyRange.bound([id, 0], [id, Infinity]);
const write = async (stores, f) => { const tx = (await db()).transaction(stores, 'readwrite'), end = done(tx); f(tx); await end; };

// ---------- passcode lock ----------
// Optional. Case data is encrypted with a random key (AES-GCM); that key is stored wrapped with the passcode.
// Records written before the lock was turned on stay readable and are encrypted at the next unlock.
let key = null, vid = null; // vid: which lock this key belongs to
const te = new TextEncoder(), td = new TextDecoder(), ALL = ['cases', 'items', 'blobs', 'log'];
const IDX = { cases: ['id'], items: ['id', 'caseId'], blobs: ['id', 'caseId'], log: ['caseId', 'seq'], track: ['id'], sync: ['id'] };
// Other open windows must notice when the lock is turned on, off or erased.
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('dikaris-lock') : null;
export const onLockChange = f => { if (chan) chan.onmessage = f; };
const err = c => Object.assign(new Error(c), { code: c });
// Never write without the key that belongs to this device now: that would leave data in plain text or unreadable for good.
async function rightKey() { const v = await read('meta', s => s.get('vault')); if ((v?.vid ?? null) !== vid) throw err('lock-changed'); }
const wrapKey = async (code, salt, iter) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, await crypto.subtle.importKey('raw', te.encode(code.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
async function seal(store, rec, k = key) {
  if (!k || rec.enc) return rec;
  const iv = crypto.getRandomValues(new Uint8Array(12)), out = Object.fromEntries(IDX[store].map(f => [f, rec[f]]));
  // The place of a record is authenticated too, so records cannot be swapped unnoticed.
  const aad = te.encode(store + JSON.stringify(IDX[store].map(f => rec[f])));
  const plain = store === 'blobs' ? await rec.blob.arrayBuffer() : te.encode(JSON.stringify(rec));
  return { ...out, enc: { iv, ct: await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, k, plain), ...(store === 'blobs' ? { type: rec.blob.type } : {}) } };
}
async function unseal(store, rec) {
  if (!rec?.enc) return rec; if (!key) throw new Error('locked');
  const aad = te.encode(store + JSON.stringify(IDX[store].map(f => rec[f])));
  const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.enc.iv, additionalData: aad }, key, rec.enc.ct);
  return store === 'blobs' ? { id: rec.id, caseId: rec.caseId, blob: new Blob([p], { type: rec.enc.type }) } : JSON.parse(td.decode(p));
}
const unsealAll = (store, l) => Promise.all(l.map(r => unseal(store, r)));
// Record by record, so an interruption leaves a readable mix that the next unlock finishes.
async function sweep(convert, onprogress = () => {}) {
  let n = 0; for (const s of ALL) for (const k of await read(s, o => o.getAllKeys())) { const r = await read(s, o => o.get(k)), c = r && await convert(s, r); if (c && c !== r) await write([s], tx => tx.objectStore(s).put(c)); onprogress(++n); }
}
export const lockState = async () => ({ on: !!await read('meta', s => s.get('vault')), open: !!key });
export async function unlock(code) {
  const v = await read('meta', s => s.get('vault'));
  try { key = await crypto.subtle.importKey('raw', await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.iv }, await wrapKey(code, v.salt, v.iter), v.wrapped), 'AES-GCM', false, ['encrypt', 'decrypt']); vid = v.vid; } catch { return false; }
  if (v.pending) lock(async () => { await sweep(seal); await write(['meta'], tx => tx.objectStore('meta').put({ ...v, pending: false })); }).catch(e => console.warn('encryption not finished', e));
  return true;
}
export const enableLock = (code, onprogress) => lock(async () => {
  await rightKey(); if (vid) throw err('lock-changed');
  const raw = crypto.getRandomValues(new Uint8Array(32)), salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 600000;
  const v = { id: 'vault', vid: uid(), salt, iv, iter, wrapped: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await wrapKey(code, salt, iter), raw), pending: true };
  await write(['meta'], tx => tx.objectStore('meta').put(v));
  key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); vid = v.vid; chan?.postMessage(1);
  await sweep(seal, onprogress); const y = await read('meta', s => s.get('sync')), z = y && await seal('sync', y); await write(['meta'], tx => { if (z) tx.objectStore('meta').put(z); tx.objectStore('meta').put({ ...v, pending: false }); });
});
export const disableLock = onprogress => lock(async () => {
  await rightKey();
  const v = await read('meta', s => s.get('vault')); await write(['meta'], tx => tx.objectStore('meta').put({ ...v, pending: true }));
  await sweep(unseal, onprogress); const y = await unseal('sync', await read('meta', s => s.get('sync'))); await write(['meta'], tx => { if (y) tx.objectStore('meta').put(y); tx.objectStore('meta').delete('vault'); }); key = vid = null; chan?.postMessage(1);
});
export const eraseAll = () => lock(async () => { await write([...ALL, 'meta'], tx => [...ALL, 'meta'].forEach(s => tx.objectStore(s).clear())); key = vid = null; for (const k of ['track', 'name', 'backup', 'driveSkip', 'driveLast']) localStorage.removeItem('df.' + k); await caches.delete('df-tiles'); chan?.postMessage(1); });
// A running track, kept here instead of in localStorage while the lock is on.
export const keyed = () => !!key;
export const putTrack = s => lock(async () => { await rightKey(); const r = s && await seal('track', { id: 'track', s }); await write(['meta'], tx => s ? tx.objectStore('meta').put(r) : tx.objectStore('meta').delete('track')); });
export const getTrack = async () => (await unseal('track', await read('meta', s => s.get('track'))))?.s ?? null;

// The key for Google Drive, encrypted as well while the lock is on.
export const putMeta = (id, v) => lock(async () => { await rightKey(); const r = await seal(id, { id, v }); await write(['meta'], tx => tx.objectStore('meta').put(r)); });
export const getMeta = async id => (await unseal(id, await read('meta', s => s.get(id))))?.v ?? null;
export const dropMeta = id => write(['meta'], tx => tx.objectStore('meta').delete(id));

// ---------- library ----------
export const listLibrary = async kind => (await read('library', s => s.getAll())).filter(x => x.kind === kind);
export const putLibrary = x => write(['library'], tx => tx.objectStore('library').put(x));
export const removeLibrary = id => write(['library'], tx => tx.objectStore('library').delete(id));

export const uid = () => crypto.randomUUID();
export const canonical = v => Array.isArray(v) ? '[' + v.map(x => canonical(x ?? null)).join() + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonical(v[k])).join() + '}'
  : JSON.stringify(v ?? null);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async d => hex(await crypto.subtle.digest('SHA-256', typeof d === 'string' ? new TextEncoder().encode(d) : d instanceof Blob ? await d.arrayBuffer() : d));
export const entryHash = e => sha256(canonical({ ...e, hash: undefined }));

export const listCases = async () => (await unsealAll('cases', await read('cases', s => s.getAll()))).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
export const getCase = async id => unseal('cases', await read('cases', s => s.get(id)));
export const getItems = async id => (await unsealAll('items', await read('items', s => s.index('caseId').getAll(id)))).sort((a, b) => a.no - b.no);
export const getItem = async id => unseal('items', await read('items', s => s.get(id)));
// Every evidence code on this device, to keep them unique.
export const allCodes = async () => (await unsealAll('items', await read('items', s => s.getAll()))).filter(i => i.code).map(i => ({ code: i.code, id: i.id, caseId: i.caseId }));
export const getLog = async id => unsealAll('log', await read('log', s => s.getAll(range(id))));
export const logLength = id => read('log', s => s.count(range(id)));
export const getBlob = async id => (await unseal('blobs', await read('blobs', s => s.get(id))))?.blob;

const lock = f => navigator.locks ? navigator.locks.request('dikaris-write', f) : f();
const done = tx => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error || new Error('Storage failed')); });

// action: created | edited | withdrawn | closed | reopened | exported | ...
export const save = ({ kase, item, photos = [], action, by, detail }) => lock(async () => {
  await rightKey(); const now = new Date().toISOString(), caseId = kase.id, was = await getCase(caseId);
  // Exporting is logged but changes nothing. Any other save must build on what is stored now, not on an older copy from another window.
  if (action === 'exported' && was) kase = was; else if (!item && was && (was.rev || 0) !== (kase.rev || 0)) throw err('changed');
  if (item) { const o = await getItem(item.id); if (o ? o.updatedAt !== item.updatedAt : item.updatedAt) throw err('changed'); if (!was) throw err('changed'); } else if (action !== 'exported') kase.rev = (kase.rev || 0) + 1;
  if (item && item.no == null) item.no = Math.max(0, ...(await getItems(caseId)).map(i => i.no)) + 1;
  const subject = item || kase;
  subject.updatedAt = now; subject.createdAt ??= now;
  const log = await getLog(caseId), last = log.at(-1);
  const e = { caseId, seq: (last?.seq ?? 0) + 1, ts: now, action, subject: subject.id, no: item?.no ?? null, by: by || '', detail: detail ?? null, content: await sha256(canonical(contentOf(subject))), prev: last?.hash ?? '' };
  e.hash = await entryHash(e);
  // Encrypting is asynchronous, so everything is prepared before the transaction opens; the lock keeps other tabs out.
  const c = await seal('cases', item ? { ...was, updatedAt: now } : kase), it = item && await seal('items', item), le = await seal('log', e);
  const bl = []; for (const p of photos) bl.push(await seal('blobs', { id: p.id, caseId, blob: p.blob }));
  await write(ALL, tx => {
    tx.objectStore('cases').put(c); if (it) tx.objectStore('items').put(it);
    bl.forEach(b => tx.objectStore('blobs').put(b)); tx.objectStore('log').put(le);
  });
  return subject;
});
// A case's updatedAt moves with every item, so it is not part of the hashed content.
export const contentOf = s => ({ ...s, updatedAt: undefined, rev: undefined });

export async function verify(caseId, src) {
  const kase = src?.kase ?? await getCase(caseId), items = src?.items ?? await getItems(caseId), log = src?.log ?? await getLog(caseId);
  const blob = src?.blob ?? getBlob, problems = [], latest = new Map();
  let prev = '', seq = 0;
  for (const e of log) {
    if (e.seq !== ++seq || e.prev !== prev || e.hash !== await entryHash(e)) problems.push({ kind: 'log', seq: e.seq });
    prev = e.hash; seq = e.seq; latest.set(e.subject, e.content);
  }
  for (const s of [kase, ...items]) if (latest.get(s.id) !== await sha256(canonical(contentOf(s)))) problems.push({ kind: s.no == null ? 'case' : 'item', no: s.no });
  const ids = new Set(items.map(i => i.id));
  for (const id of latest.keys()) if (id !== kase.id && !ids.has(id)) problems.push({ kind: 'missing' });
  let photos = 0, media = 0;
  for (const i of items) for (const p of [...(i.photos || []), ...(i.media || [])]) {
    if (p.kind) media++; else photos++;
    const b = await Promise.resolve(blob(p.id)).catch(() => null);
    if (!b || await sha256(b) !== p.sha256) problems.push({ kind: p.kind ? 'media' : 'photo', no: i.no });
  }
  return { ok: !problems.length, problems, entries: log.length, photos, media, seal: prev };
}
// An export of a case that is already here is an update when its log continues the log on this device.
// replace: the last hash of the log that may be thrown away, so nothing added since is lost by accident.
export const importCase = ({ kase, items, log, blobs }, { replace } = {}) => lock(async () => {
  await rightKey(); const mine = await getLog(kase.id);
  if (replace) { if (mine.at(-1)?.hash !== replace) throw err('changed'); } else if (mine.length) {
    const same = mine.every((e, n) => n >= log.length || e.hash === log[n].hash);
    if (!same) throw err('diverged'); if (mine.length >= log.length) throw err('exists');
  }
  // Nothing in the file may take the place of something from another case.
  for (const i of items) { const o = await read('items', s => s.get(i.id)); if (o && o.caseId !== kase.id) throw err('diverged'); }
  for (const b of blobs) { const o = await read('blobs', s => s.get(b.id)); if (o && o.caseId !== kase.id) throw err('diverged'); }
  const c = await seal('cases', kase), its = [], bl = [], lg = [];
  for (const i of items) its.push(await seal('items', { ...i, caseId: kase.id }));
  for (const b of blobs) bl.push(await seal('blobs', { ...b, caseId: kase.id }));
  for (const e of log) lg.push(await seal('log', { ...e, caseId: kase.id }));
  const old = replace ? await getItems(kase.id) : [], keep = new Set(items.flatMap(i => [i.id, ...(i.photos || []).map(p => p.id), ...(i.media || []).map(p => p.id)]));
  await write(ALL, tx => {
    if (replace) { tx.objectStore('log').delete(range(kase.id)); for (const i of old) { if (!keep.has(i.id)) tx.objectStore('items').delete(i.id); for (const p of [...(i.photos || []), ...(i.media || [])]) if (!keep.has(p.id)) tx.objectStore('blobs').delete(p.id); } }
    tx.objectStore('cases').put(c); its.forEach(i => tx.objectStore('items').put(i));
    bl.forEach(b => tx.objectStore('blobs').put(b)); lg.forEach(e => tx.objectStore('log').put(e));
  });
  return mine.length ? 'updated' : 'new';
});
// Exports made on another phone in the meantime. They changed nothing in the case, so they can be added to the end of this log.
export const addExports = (caseId, list) => lock(async () => {
  await rightKey(); let last = (await getLog(caseId)).at(-1); const content = await sha256(canonical(contentOf(await getCase(caseId)))), out = [];
  for (const x of list) { const e = { ...x, caseId, subject: caseId, no: null, seq: last.seq + 1, content, prev: last.hash, detail: { ...x.detail, addedBySync: true } }; e.hash = await entryHash(e); out.push(await seal('log', e)); last = e; }
  await write(['log'], tx => out.forEach(e => tx.objectStore('log').put(e)));
});
export const removeCase = id => lock(async () => {
  const tx = (await db()).transaction(['cases', 'items', 'blobs', 'log'], 'readwrite');
  tx.objectStore('cases').delete(id); tx.objectStore('log').delete(range(id));
  for (const s of ['items', 'blobs']) tx.objectStore(s).index('caseId').openKeyCursor(IDBKeyRange.only(id)).onsuccess = ev => {
    const c = ev.target.result; if (c) { tx.objectStore(s).delete(c.primaryKey); c.continue(); }
  };
  await done(tx);
});
