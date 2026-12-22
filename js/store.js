// Local storage of cases. Everything stays on the device (IndexedDB).
// Every change also writes an entry to a hash-chained log, so later alterations can be detected.
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let dbp;
const db = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('dikaris-field', 1);
  r.onupgradeneeded = () => {
    const d = r.result;
    d.createObjectStore('cases', { keyPath: 'id' });
    d.createObjectStore('items', { keyPath: 'id' }).createIndex('caseId', 'caseId');
    d.createObjectStore('blobs', { keyPath: 'id' }).createIndex('caseId', 'caseId');
    d.createObjectStore('log', { keyPath: ['caseId', 'seq'] });
  };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const read = async (s, f) => req(f((await db()).transaction(s).objectStore(s)));
const range = id => IDBKeyRange.bound([id, 0], [id, Infinity]);

export const uid = () => crypto.randomUUID();
export const canonical = v => Array.isArray(v) ? '[' + v.map(x => canonical(x ?? null)).join() + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canonical(v[k])).join() + '}'
  : JSON.stringify(v ?? null);
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async d => hex(await crypto.subtle.digest('SHA-256', typeof d === 'string' ? new TextEncoder().encode(d) : d instanceof Blob ? await d.arrayBuffer() : d));
export const entryHash = e => sha256(canonical({ ...e, hash: undefined }));

export const listCases = async () => (await read('cases', s => s.getAll())).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const getCase = id => read('cases', s => s.get(id));
export const getItems = async id => (await read('items', s => s.index('caseId').getAll(id))).sort((a, b) => a.no - b.no);
export const getItem = id => read('items', s => s.get(id));
export const getLog = id => read('log', s => s.getAll(range(id)));
export const getBlob = async id => (await read('blobs', s => s.get(id)))?.blob;

const lock = f => navigator.locks ? navigator.locks.request('dikaris-write', f) : f();
const done = tx => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error || new Error('Storage failed')); });

// action: created | edited | withdrawn | closed | reopened | exported | ...
export const save = ({ kase, item, photos = [], action, by, detail }) => lock(async () => {
  const now = new Date().toISOString(), caseId = kase.id;
  if (item && item.no == null) item.no = Math.max(0, ...(await getItems(caseId)).map(i => i.no)) + 1;
  const subject = item || kase;
  subject.updatedAt = now; subject.createdAt ??= now;
  const log = await getLog(caseId), last = log.at(-1);
  const e = { caseId, seq: (last?.seq ?? 0) + 1, ts: now, action, subject: subject.id, no: item?.no ?? null, by: by || '', detail: detail ?? null, content: await sha256(canonical(contentOf(subject))), prev: last?.hash ?? '' };
  e.hash = await entryHash(e);
  const tx = (await db()).transaction(['cases', 'items', 'blobs', 'log'], 'readwrite');
  tx.objectStore('cases').put(item ? { ...await req(tx.objectStore('cases').get(caseId)) ?? kase, updatedAt: now } : kase);
  if (item) tx.objectStore('items').put(item);
  for (const p of photos) tx.objectStore('blobs').put({ id: p.id, caseId, blob: p.blob });
  tx.objectStore('log').put(e);
  await done(tx);
  return subject;
});
// A case's updatedAt moves with every item, so it is not part of the hashed content.
export const contentOf = s => ({ ...s, updatedAt: undefined });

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
  let photos = 0;
  for (const i of items) for (const p of i.photos || []) {
    photos++;
    const b = await blob(p.id);
    if (!b || await sha256(b) !== p.sha256) problems.push({ kind: 'photo', no: i.no });
  }
  return { ok: !problems.length, problems, entries: log.length, photos, seal: prev };
}
export async function importCase({ kase, items, log, blobs }) {
  if (await getCase(kase.id)) throw Object.assign(new Error('exists'), { code: 'exists' });
  const tx = (await db()).transaction(['cases', 'items', 'blobs', 'log'], 'readwrite');
  tx.objectStore('cases').put(kase);
  items.forEach(i => tx.objectStore('items').put({ ...i, caseId: kase.id }));
  blobs.forEach(b => tx.objectStore('blobs').put({ ...b, caseId: kase.id }));
  log.forEach(e => tx.objectStore('log').put({ ...e, caseId: kase.id }));
  await done(tx);
}
export const removeCase = id => lock(async () => {
  const tx = (await db()).transaction(['cases', 'items', 'blobs', 'log'], 'readwrite');
  tx.objectStore('cases').delete(id); tx.objectStore('log').delete(range(id));
  for (const s of ['items', 'blobs']) tx.objectStore(s).index('caseId').openKeyCursor(IDBKeyRange.only(id)).onsuccess = ev => {
    const c = ev.target.result; if (c) { tx.objectStore(s).delete(c.primaryKey); c.continue(); }
  };
  await done(tx);
});
