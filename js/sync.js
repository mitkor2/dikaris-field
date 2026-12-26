// Sync through the user's own Google Drive, without a server of ours.
// Everything is encrypted on the phone with the password before it is sent; Google only sees random-looking files.
// Access is limited to files this app made (scope drive.file). Photos and recordings are sent once; the case itself after every change.
import { L, settings } from './ui.js';
import * as store from './store.js';
import { checkCase } from './export.js';
import { DRIVE_CLIENT } from './config.js';

const API = 'https://www.googleapis.com/', SCOPE = 'https://www.googleapis.com/auth/drive.file', FOLDER = 'Dikaris Field';
const te = new TextEncoder(), MAGIC = te.encode('DFSYNC1\n'), ITER = 600000;
const err = c => Object.assign(new Error(c), { code: c });
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))), un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const goodClient = id => /^[\w-]{10,120}\.apps\.googleusercontent\.com$/.test(id || '');
export const clientId = () => settings.org?.drive || DRIVE_CLIENT;
// With the ID in the app itself nobody has to set anything up.
export const builtIn = () => !!DRIVE_CLIENT && !settings.org?.drive;
export const home = () => new URL('./', location.href.split('#')[0]).href;

// ---------- signing in: a full-page visit to Google, which also works in an installed app ----------
let token = null, until = 0; // only in memory, gone when the app closes
export const signedIn = () => !!token && Date.now() < until;
export function signIn() {
  const state = store.uid(); settings.driveState = state;
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: clientId(), redirect_uri: home(), response_type: 'token', scope: SCOPE, state }));
}
// Google comes back with the access in the address. Take it out of there at once.
export function comeBack() {
  const q = new URLSearchParams(location.hash.slice(1)); if (!q.has('state') || !(q.has('access_token') || q.has('error'))) return null;
  history.replaceState(null, '', '#/sync'); const ok = !!settings.driveState && q.get('state') === settings.driveState; settings.driveState = null;
  if (!ok || !q.get('access_token') || !(q.get('scope') || '').split(' ').includes(SCOPE)) return 'refused';
  token = q.get('access_token'); until = Date.now() + (Number(q.get('expires_in')) || 3600) * 1000 - 60000; return 'ok';
}

// ---------- Drive ----------
async function call(url, o = {}) {
  let r; try { r = await fetch(url.startsWith('http') ? url : API + url, { ...o, headers: { ...o.headers, Authorization: 'Bearer ' + token }, referrerPolicy: 'no-referrer' }); } catch { throw err('offline'); }
  if (r.status === 401) { token = null; throw err('signed-out'); }
  if (!r.ok) { const j = await r.json().catch(() => null), why = j?.error?.errors?.[0]?.reason || ''; throw Object.assign(err(why === 'storageQuotaExceeded' ? 'drive-full' : /accessNotConfigured|SERVICE_DISABLED/.test(why) ? 'api-off' : 'drive'), { status: r.status }); }
  return r;
}
const json = async (url, method, body) => (await call(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
async function list(q) {
  const l = []; let page = ''; do { const r = await json('drive/v3/files?' + new URLSearchParams({ q, spaces: 'drive', pageSize: '1000', orderBy: 'createdTime', fields: 'nextPageToken,files(id,name,size,appProperties)', ...(page && { pageToken: page }) }), 'GET'); l.push(...r.files); page = r.nextPageToken; } while (page); return l;
}
async function put(meta, blob, id) {
  const r = await call(`upload/drive/v3/files${id ? '/' + encodeURIComponent(id) : ''}?uploadType=resumable&fields=id`, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/octet-stream' }, body: JSON.stringify(meta) }), to = r.headers.get('Location');
  if (!to?.startsWith(API)) throw err('drive'); return (await call(to, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: blob })).json();
}
const get = async id => new Uint8Array(await (await call(`drive/v3/files/${encodeURIComponent(id)}?alt=media`)).arrayBuffer());

// ---------- encryption with the password ----------
const derive = async (pass, salt) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, await crypto.subtle.importKey('raw', te.encode(pass.normalize('NFC').trim()), 'PBKDF2', false, ['deriveBits']), 256));
const useKey = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
// The name is authenticated too, so files cannot be swapped unnoticed.
async function lockUp(key, name, data) { const iv = crypto.getRandomValues(new Uint8Array(12)); return new Blob([MAGIC, iv, await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(name) }, key, data)]); }
async function openUp(key, name, u8) { if (!MAGIC.every((b, n) => u8[n] === b)) throw err('damaged'); try { return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.slice(8, 20), additionalData: te.encode(name) }, key, u8.subarray(20)); } catch { throw err('damaged'); } }
const CHECK = te.encode('dikaris');

// Finds or makes the folder. ask(isNew) returns the password or null; it is only needed once per phone.
async function connect(ask) {
  const F = "trashed=false and mimeType='application/vnd.google-apps.folder' and appProperties has { key='df' and value='root' }"; let [dir] = await list(F), saved = await store.getMeta('sync');
  if (dir && saved?.salt === dir.appProperties.salt) return { dir: dir.id, key: await useKey(un64(saved.raw)) };
  if (!dir) {
    const pass = await ask(true); if (!pass) return null; const salt = crypto.getRandomValues(new Uint8Array(16)), raw = await derive(pass, salt), key = await useKey(raw), iv = crypto.getRandomValues(new Uint8Array(12));
    const check = b64(iv) + b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, CHECK));
    await json('drive/v3/files', 'POST', { name: FOLDER, mimeType: 'application/vnd.google-apps.folder', appProperties: { df: 'root', salt: b64(salt), check } });
    [dir] = await list(F); if (dir.appProperties.salt === b64(salt)) { await store.putMeta('sync', { salt: b64(salt), raw: b64(raw) }); return { dir: dir.id, key }; } // else another phone was first
  }
  for (let again = false; ; again = true) {
    const pass = await ask(false, again); if (!pass) return null; const { salt, check } = dir.appProperties, raw = await derive(pass, un64(salt)), key = await useKey(raw);
    try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(check.slice(0, 16)) }, key, un64(check.slice(16))); } catch { continue; }
    await store.putMeta('sync', { salt, raw: b64(raw) }); return { dir: dir.id, key };
  }
}

// ---------- the sync itself ----------
const caseName = id => `case-${id}.dfx`, blobName = id => `blob-${id}.dfx`;
const marks = (id, log) => ({ df: 'case', c: id, seq: String(log.length), head: log.at(-1)?.hash || '' });
async function send(S, id, remote) {
  const kase = await store.getCase(id), items = await store.getItems(id), log = await store.getLog(id);
  // Photos first: a case on Drive never points to something that is not there yet.
  for (const m of items.flatMap(i => [...(i.photos || []), ...(i.media || [])])) if (!S.blobs.has(m.id)) { const b = await store.getBlob(m.id); if (!b) continue; const n = blobName(m.id), f = await put({ name: n, parents: [S.dir], appProperties: { df: 'blob', c: id, b: m.id } }, await lockUp(S.key, n, await b.arrayBuffer())); S.blobs.set(m.id, f.id); S.step(); }
  // Did another phone write in the meantime? Then look again next time instead of overwriting.
  if (remote) { const now = await json(`drive/v3/files/${encodeURIComponent(remote.id)}?fields=appProperties`, 'GET'); if (now.appProperties?.head !== remote.appProperties.head) throw err('busy'); }
  const n = caseName(id), body = await lockUp(S.key, n, te.encode(JSON.stringify({ format: 'dikaris-field/1', case: kase, items, log }))), meta = { name: n, appProperties: marks(id, log) };
  await put(remote ? meta : { ...meta, parents: [S.dir] }, body, remote?.id); synced(id, log.length);
}
const synced = (id, n) => { settings.backup = { ...settings.backup, [id]: n }; };
async function fetchCase(S, f) { const id = f.appProperties.c, d = JSON.parse(new TextDecoder().decode(await openUp(S.key, caseName(id), await get(f.id)))); if (d.case?.id !== id) throw err('damaged'); checkCase(d); return d; }
async function fetchBlobs(S, d) {
  const out = []; for (const i of d.items) for (const m of [...(i.photos || []), ...(i.media || [])]) {
    if (await store.getBlob(m.id)) continue; const f = S.blobs.get(m.id); if (!f) throw err('incomplete');
    const u = await openUp(S.key, blobName(m.id), await get(f)); if (await store.sha256(u) !== m.sha256) throw err('damaged'); out.push({ id: m.id, blob: new Blob([u], { type: /^(image|audio|video)\/[\w.+-]+$/.test(m.mime) ? m.mime : 'image/jpeg' }) }); S.step();
  } return out;
}
async function receive(S, d, replace) {
  const blobs = await fetchBlobs(S, d), check = await store.verify(d.case.id, { kase: d.case, items: d.items, log: d.log, blob: async id => blobs.find(b => b.id === id)?.blob || store.getBlob(id) });
  if (!check.ok) throw err('damaged'); await store.importCase({ kase: d.case, items: d.items, log: d.log, blobs }, { replace }); synced(d.case.id, d.log.length);
}
async function open(ask, step) {
  if (!signedIn()) throw err('signed-out'); const c = await connect(ask); if (!c) return null;
  const files = await list(`trashed=false and '${c.dir}' in parents`), cases = new Map(), blobs = new Map();
  for (const f of files) { const a = f.appProperties || {}; if (a.df === 'case' && /^[\w-]{1,64}$/.test(a.c || '') && !cases.has(a.c)) cases.set(a.c, f); if (a.df === 'blob' && a.b) blobs.set(a.b, f.id); }
  return { ...c, files, cases, blobs, step };
}
// Returns one line per case: { id, ref, title, how }. how: same, sent, received, conflict, skipped or an error code.
export async function syncAll({ ask, onstep = () => {} }) {
  let n = 0; const S = await open(ask, () => onstep(++n)); if (!S) return null; const out = [], skip = settings.driveSkip || {}, mine = (await store.listCases()).filter(k => !k.demo);
  const one = async (row, f) => { try { row.how = await f(); } catch (e) { if (['signed-out', 'offline', 'drive-full', 'api-off', 'lock-changed'].includes(e.code)) throw e; console.warn('sync', e); row.how = ['damaged', 'incomplete', 'busy'].includes(e.code) ? e.code : 'failed'; } out.push(row); onstep(++n); };
  for (const k of mine) await one({ id: k.id, ref: k.ref, title: k.title }, async () => {
    const f = S.cases.get(k.id); if (!f) { await send(S, k.id); return 'sent'; }
    const log = await store.getLog(k.id), seq = Number(f.appProperties.seq), head = f.appProperties.head;
    if (log.at(-1).hash === head) { synced(k.id, log.length); return 'same'; }
    if (seq < log.length && log[seq - 1]?.hash === head) { await send(S, k.id, f); return 'sent'; }
    const d = await fetchCase(S, f); if (d.log.length > log.length && d.log[log.length - 1].hash === log.at(-1).hash) { await receive(S, d); return 'received'; }
    // Both changed. If one side only made exports, nothing in the case differs and the two logs can follow each other.
    let p = 0; while (log[p] && log[p].hash === d.log[p]?.hash) p++; const only = l => l.slice(p).every(e => e.action === 'exported');
    if (p && only(log)) { const late = log.slice(p); await receive(S, d, log.at(-1).hash); await store.addExports(k.id, late); await send(S, k.id, f); return 'received'; }
    if (p && only(d.log)) { await store.addExports(k.id, d.log.slice(p)); await send(S, k.id, f); return 'sent'; }
    return 'conflict';
  });
  for (const [id, f] of S.cases) if (!mine.some(k => k.id === id)) {
    if (Object.hasOwn(skip, id)) out.push({ id, ref: skip[id], title: '', how: 'skipped' });
    else await one({ id, ref: '', title: '' }, async function () { const d = await fetchCase(S, f); await receive(S, d); out.names = { ...out.names, [id]: d.case }; return 'received'; });
  }
  for (const r of out) if (!r.ref && out.names?.[r.id]) { r.ref = out.names[r.id].ref; r.title = out.names[r.id].title; }
  settings.driveLast = new Date().toISOString(); return out;
}
// The user chooses which version goes on.
export async function solve(id, keep, ask) {
  const S = await open(ask, () => {}); if (!S) return false; const f = S.cases.get(id); if (!f) return false;
  if (keep === 'mine') await send(S, id, f); else await receive(S, await fetchCase(S, f), (await store.getLog(id)).at(-1).hash); return true;
}
export async function trash(id, ask) { const S = await open(ask, () => {}); if (!S) return false; for (const f of S.files) if (f.appProperties?.c === id) await json(`drive/v3/files/${encodeURIComponent(f.id)}?fields=id`, 'PATCH', { trashed: true }); forget(id); return true; }
export const forget = id => { const { [id]: _, ...rest } = settings.driveSkip || {}; settings.driveSkip = rest; };
export const skip = k => { if (clientId() && !k.demo) settings.driveSkip = { ...settings.driveSkip, [k.id]: k.ref }; };
export const problem = c => ({
  offline: L('Geen verbinding met Google Drive. Probeer het later opnieuw.', 'No connection to Google Drive. Try again later.'), 'signed-out': L('Meld u opnieuw aan bij Google.', 'Sign in to Google again.'), 'drive-full': L('Uw Google Drive is vol.', 'Your Google Drive is full.'),
  'api-off': L('De Google Drive API staat nog uit in uw Google-project. Zet die aan en wacht een paar minuten.', 'The Google Drive API is still off in your Google project. Turn it on and wait a few minutes.'),
  damaged: L('Bestand op Drive is beschadigd of gewijzigd', 'File on Drive is damaged or altered'), incomplete: L('Nog niet compleet op Drive: synchroniseer eerst de andere telefoon', 'Not complete on Drive yet: sync the other phone first'), busy: L('Een andere telefoon was net bezig: synchroniseer opnieuw', 'Another phone was just busy: sync again'), failed: L('Niet gelukt', 'Did not work'),
})[c] || L('Google Drive gaf een fout. Probeer het later opnieuw.', 'Google Drive returned an error. Try again later.');
