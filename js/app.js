import { $, $$, esc, L, lang, LANGS, loadLang, settings, num, when, clock, dist, gpsDist, coord, cardinal, degs, icon, toast, sheet, ask, form, parseNum, fillIn, sureToLeave } from './ui.js';
import * as geo from './geo.js';
import * as store from './store.js';
import { gps, compass, tracker, makeHeading } from './sensors.js';
import { takePhotos, photoMeta, photoRuler } from './camera.js';
import { TYPES, CATS, typeName, typeIcon, catName, actionName, describeProblems } from './labels.js';
import { report, buildZip, openZip, facts, protocolFacts, checkText } from './export.js';
import { createMap, saveArea } from './map.js';
import { mapWarning } from './plan.js';
import { newCode, codeProblem, tidyCode, scheme, applyColors, COLORS, colorName } from './config.js';
import { recordVoice, addVideo, mediaMeta, player, mmss, sttReady, transcribe } from './media.js';
import { protocolBlock, finishUse } from './protocol.js';
import { MEASURES, measureName, measureAR, arSupported } from './ar.js';
import * as pages from './pages.js';

const app = $('#app');
let cleanups = [], skipGuard = false, current = location.hash, seq = 0;
const onLeave = f => cleanups.push(f);
const go = h => { skipGuard = true; if (location.hash === h) route(); else location.hash = h; };
const me = () => settings.name || '';
const href = (k, ...p) => `#/c/${[k.id ?? k, ...p].join('/')}`;
const label = i => i.title || (i.cat ? catName(i.cat) : typeName(i.type));
const canvasUrl = async p => { const b = await store.getBlob(p.id); if (!b) return ''; const u = URL.createObjectURL(b); onLeave(() => URL.revokeObjectURL(u)); return u; };
const fillMedia = root => $$('[data-m-id]', root).forEach(async el => { const u = await canvasUrl({ id: el.dataset.mId }); if (u) el.innerHTML = player({ kind: el.dataset.kind }, u); });
const fillPhotos = root => $$('img[data-p]', root).forEach(async im => { im.src = await canvasUrl({ id: im.dataset.p }); });
const fail = e => { console.error(e); toast(e?.code === 'changed' ? L('Dit is intussen in een ander venster gewijzigd. Open de pagina opnieuw en probeer het nog eens.', 'This was changed in another window in the meantime. Reopen the page and try again.') : e?.code === 'lock-changed' ? L('De toegangscode is in een ander venster gewijzigd. Open de app opnieuw.', 'The passcode was changed in another window. Reopen the app.') : e?.name === 'QuotaExceededError' ? L('Opslag is vol. Exporteer en verwijder oude zaken.', 'Storage is full. Export and delete old cases.') : L('Niet gelukt: {e}', 'Failed: {e}', { e: e?.message || e }), true); };
// Records without a name are worth little as evidence.
async function haveName() { if (me()) return true; const r = await ask(L('Wie legt dit vast?', 'Who is recording this?'), L('Uw naam komt bij elke vastlegging en in het logboek.', 'Your name is added to every record and to the log.'), L('Bewaren', 'Save'), { input: L('Uw naam', 'Your name'), required: true }); if (r) settings.name = r.text.trim(); return !!r; }
const mayLeave = async () => { if (!form.dirty) return true; if (!await sureToLeave()) return false; form.dirty = false; return true; };
const named = f => guard(async (...a) => { if (await haveName()) await f(...a); });
const guard = f => async (...a) => { try { await f(...a); } catch (e) { fail(e); } };

// ---------- shell ----------
function gpsChip(el) {
  const draw = () => {
    const p = gps.fresh(20000);
    el.className = 'gps ' + (!p ? 'none' : p.acc <= 8 ? 'good' : p.acc <= 25 ? 'mid' : 'poor');
    el.textContent = p ? `±${num(p.acc)} m` : gps.error === 'denied' ? L('GPS uit', 'GPS off') : L('GPS zoekt', 'GPS search');
  };
  draw(); onLeave(gps.on(draw)); const t = setInterval(draw, 5000); onLeave(() => clearInterval(t));
}
function header({ back, over, title, chip, menu }) {
  return `<header class="bar"><a class="iconbtn" href="${back}" aria-label="${L('Terug', 'Back')}">${icon('back')}</a>
    <div class="ttl"><small>${esc(over)}</small><h1>${esc(title)}</h1></div>${chip ? '<span class="gps none" role="status"></span>' : ''}${menu ? `<button class="iconbtn" id="menu" aria-label="${L('Zaakmenu', 'Case menu')}">${icon('more')}</button>` : ''}<a class="mark" href="#/" aria-label="Dikaris – ${L('alle zaken', 'all cases')}"><img src="assets/mark.svg" alt=""></a></header>`;
}
const caseHead = (k, back = '#/') => header({ back, over: k.ref + (k.closed ? ` · ${L('gesloten', 'closed')}` : ''), title: k.title, chip: true, menu: back === '#/' });
function nav(k, tab) {
  const a = (t, ic, l) => `<a href="${href(k, t)}" ${tab === t ? 'aria-current="page"' : ''}>${icon(ic)}<span>${l}</span></a>`;
  return `<div id="rec"></div><nav class="tabs">${a('map', 'map', L('Kaart', 'Map'))}${a('items', 'list', L('Lijst', 'List'))}<button id="add" aria-label="${L('Vastleggen', 'Record')}" ${k.closed ? 'disabled' : ''}>${icon('plus')}</button>${a('compass', 'compass', L('Kompas', 'Compass'))}${a('file', 'file', L('Dossier', 'File'))}</nav>`;
}
// The same bottom bar on the pages outside a case
function homeNav(tab) {
  const a = (t, ic, l) => `<a href="#/${t}" ${tab === t ? 'aria-current="page"' : ''}>${icon(ic)}<span>${l}</span></a>`;
  return `<div id="rec"></div><nav class="tabs">${a('', 'list', L('Zaken', 'Cases'))}${a('map', 'map', L('Kaart', 'Map'))}<button id="add" aria-label="${L('Nieuwe zaak', 'New case')}">${icon('plus')}</button>${a('compass', 'compass', L('Kompas', 'Compass'))}${a('settings', 'gear', L('Instellingen', 'Settings'))}</nav>`;
}
// Without a case the plus starts a new one.
function wireCase(k, live = true) {
  if (live) gps.start(); const chip = $('.gps'); if (chip) gpsChip(chip);
  if ($('#menu')) $('#menu').onclick = guard(() => caseMenu(k));
  const add = $('#add'); if (add) add.onclick = async () => {
    if (!await mayLeave()) return; if (!k) return go('#/new'); if (!await haveName()) return;
    const r = await sheet(`<h2>${L('Wat wilt u vastleggen?', 'What do you want to record?')}</h2><div class="pick">${Object.keys(TYPES).map(t => `<button value="${t}">${icon(typeIcon(t))}<span>${typeName(t)}</span></button>`).join('')}</div>`);
    if (r) begin(k, r.value);
  };
  const rec = $('#rec'); if (rec) {
    const draw = () => {
      const s = tracker.state;
      rec.innerHTML = s ? `<div class="rec"><i></i><span>${L('Route loopt', 'Recording track')} · ${gpsDist(geo.pathLength(s.pts))} · ${L('sinds', 'since')} ${clock(s.start)}</span><button>${L('Stop', 'Stop')}</button></div>` : '';
      if (s) $('button', rec).onclick = guard(stopTrack);
    };
    draw(); onLeave(tracker.on(draw));
  }
}
let pendingShots = null, pendingMedia = null, pendingLink = null;
async function begin(k, type) {
  if (type === 'photo') { const s = await takePhotos().catch(e => (fail(e), [])); if (!s.length) return false; pendingShots = s; }
  if (type === 'voice') { const m = await recordVoice(); if (!m) return false; pendingMedia = [m]; }
  if (type === 'video') { const m = await addVideo(); if (!m) return false; pendingMedia = [m]; }
  if (type === 'track') {
    if (tracker.state) return toast(L('Er loopt al een route.', 'A track is already being recorded.'), true);
    tracker.start(k.id); toast(L('Route gestart. Houd het scherm aan: in de achtergrond stopt de GPS.', 'Track started. Keep the screen on: GPS pauses in the background.')); return;
  }
  if (type === 'bearing') compass.start();
  go(href(k, 'new', type)); return true;
}
async function stopTrack() {
  const s = tracker.state; if (!s) return;
  if (s.pts.length < 2) { if (await ask(L('Route stoppen?', 'Stop track?'), L('Er zijn nog geen punten om te bewaren.', 'There are no points to save yet.'), L('Stoppen', 'Stop'))) { tracker.stop(); tracker.clear(); } return; }
  const r = await ask(L('Route bewaren?', 'Save track?'), `${gpsDist(geo.pathLength(s.pts))}, ${s.pts.length} ${L('punten', 'points')}`, L('Bewaren', 'Save'), { input: L('Naam (optioneel)', 'Name (optional)') });
  if (!r) return;
  const kase = await store.getCase(s.caseId), t = tracker.state; if (!kase) { tracker.stop(); return tracker.clear(); }
  await store.save({ kase, item: { id: store.uid(), caseId: kase.id, type: 'track', title: r.text.trim(), note: '', pts: t.pts, by: me() }, action: 'created', by: me() });
  tracker.stop(); tracker.clear(); toast(L('Route bewaard', 'Track saved')); go(href(kase, 'map'));
}

// ---------- home ----------
async function home() {
  gps.stop(); if (tracker.state) gps.start();
  const cases = await store.listCases(), counts = await Promise.all(cases.map(async k => (await store.getItems(k.id)).length)), unsaved = await Promise.all(cases.map(async k => k.demo ? 0 : Math.max(0, await store.logLength(k.id) - (settings.backup?.[k.id] || 0))));
  app.innerHTML = `<div class="home"><section class="hero"><div class="heroin"><div class="logo"><img src="assets/logo.svg" alt="Dikaris"></div>
      <p class="eyebrow">Dikaris Field</p><h1>${L('Leg het spoor vast<br>waar u het vindt.', 'Record the evidence<br>where you find it.')}</h1>
      <a class="line" href="#/new">${L('Nieuwe zaak', 'New case')}<i></i></a></div></section>
    <main class="wrap"><p class="kicker">${L('Zaken', 'Cases')}</p>
      ${cases.length ? `<ul class="cases">${cases.map((k, n) => `<li><a href="${href(k, 'map')}"><small>${esc(k.ref)}${k.demo ? ` · ${L('voorbeeld', 'example')}` : ''}${k.closed ? ` · ${L('gesloten', 'closed')}` : ''}</small><b>${esc(k.title)}</b><span>${[k.area, L('Vastleggingen: {n}', 'Records: {n}', { n: counts[n] }), when(k.updatedAt)].filter(Boolean).map(esc).join(' · ')}</span>${unsaved[n] ? `<span class="nobak">${settings.backup?.[k.id] ? L('Gewijzigd sinds de laatste reservekopie', 'Changed since the last backup') : L('Nog geen reservekopie', 'No backup yet')}</span>` : ''}</a><button class="iconbtn" data-k="${n}" aria-label="${L('Zaakmenu', 'Case menu')}: ${esc(k.ref)}">${icon('more')}</button></li>`).join('')}</ul>`
      : `<p class="lead">${L('Nog geen zaken op dit toestel. Maak een zaak aan, of bekijk eerst een voorbeeld.', 'No cases on this device yet. Create one, or look at an example first.')}</p>`}
      <div class="row wrapr"><a class="btn ghost" href="#/library">${L('Protocollen', 'Protocols')}</a><button class="btn ghost" id="imp">${L('Export openen', 'Open an export')}</button>${cases.some(k => k.demo) ? '' : `<button class="btn ghost" id="demo">${L('Voorbeeldzaak', 'Example case')}</button>`}</div>
    </main></div>` + homeNav('');
  wireCase(null, false); $$('[data-k]').forEach(b => b.onclick = guard(() => caseMenu(cases[+b.dataset.k])));
  $('#imp').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.zip,application/zip'; i.onchange = guard(() => i.files[0] && importFile(i.files[0])); i.click(); };
  if ($('#demo')) $('#demo').onclick = guard(async () => go(href(await (await import('./demo.js')).makeDemo(), 'map')));
}
async function importFile(f) {
  const d = await openZip(f);
  if (!d.check.ok && !await ask(L('Export is gewijzigd', 'Export was altered'), L('Deze onderdelen komen niet overeen met het logboek: {p}', 'These parts do not match the log: {p}', { p: describeProblems(d.check.problems) }), L('Toch openen', 'Open anyway'), { danger: true })) return;
  let how; try { how = await store.importCase(d); } catch (e) { if (e.code === 'diverged') return toast(L('Deze zaak is op beide toestellen apart gewijzigd en kan niet worden samengevoegd. Er is niets veranderd.', 'This case was changed separately on both devices and cannot be merged. Nothing was changed.'), true); if (e.code === 'exists') return toast(L('Deze zaak staat al op dit toestel.', 'This case is already on this device.'), true); throw e; }
  toast(d.check.ok && how === 'updated' ? L('Zaak bijgewerkt met de nieuwere export', 'Case updated from the newer export') : d.check.ok ? L('Zaak geopend, controle geslaagd', 'Case opened, check passed') : L('Zaak geopend met afwijkingen', 'Case opened with mismatches'), !d.check.ok); go(href(d.kase, 'map'));
}
let from = '#/'; // where editing the case details started
function caseForm(k) {
  const y = new Date(), ref = `DF-${y.getFullYear()}${String(y.getMonth() + 1).padStart(2, '0')}${String(y.getDate()).padStart(2, '0')}-${String(y.getHours()).padStart(2, '0')}${String(y.getMinutes()).padStart(2, '0')}`;
  app.innerHTML = header({ back: k ? from : '#/', over: k ? k.ref : 'Dikaris Field', title: k ? L('Zaakgegevens aanpassen', 'Edit case details') : L('Nieuwe zaak', 'New case') }) + `<main class="wrap"><form id="f">
    <label class="fld"><span>${L('Titel', 'Title')}</span><input name="title" required maxlength="120" value="${esc(k?.title)}" placeholder="${L('Bijv. dode buizerd bij vennetje', 'E.g. dead buzzard near pond')}"></label>
    <label class="fld"><span>${L('Zaaknummer', 'Case number')}</span><input name="ref" required maxlength="60" value="${esc(k ? k.ref : ref)}"></label>
    <label class="fld"><span>${L('Gebied', 'Area')}</span><input name="area" maxlength="160" value="${esc(k?.area)}"></label>
    <button type="button" class="btn ghost" id="loc">${L('Gebied voorstellen via GPS', 'Suggest area from GPS')}</button><p class="hint">${L('Zoekt de plaatsnaam op bij OpenStreetMap. Alleen een afgeronde positie (ongeveer 100 m) wordt verstuurd.', 'Looks up the place name at OpenStreetMap. Only a rounded position (about 100 m) is sent.')}</p>
    <label class="fld"><span>${L('Onderzoeker', 'Investigator')}</span><input name="by" required maxlength="80" value="${esc(k ? k.by : me())}" autocomplete="name"></label>
    <label class="fld"><span>${L('Aanleiding', 'Background')}</span><textarea name="note" rows="4">${esc(k?.note)}</textarea></label>
    <button class="btn wide">${k ? L('Bewaren', 'Save') : L('Zaak aanmaken', 'Create case')}</button></form></main>`;
  watchDirty($('#f')); $('#loc').onclick = guard(() => suggestArea($('[name=area]'), $('#loc')));
  $('#f').onsubmit = submitter(async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); for (const k in d) d[k] = d[k].trim();
    if (!d.title || !d.ref || !d.by) return toast(L('Vul titel, zaaknummer en onderzoeker in.', 'Fill in title, case number and investigator.'), true);
    if (k) {
      const before = {}; for (const f in d) if (d[f] !== (k[f] ?? '')) before[f] = k[f] ?? '';
      if (Object.keys(before).length) { await store.save({ kase: { ...k, ...d }, action: 'case edited', by: me() || d.by, detail: { before } }); toast(L('Bewaard', 'Saved')); }
      form.dirty = false; return go(from);
    }
    settings.name = d.by; navigator.storage?.persist?.();
    const c = await store.save({ kase: { id: store.uid(), ...d }, action: 'case created', by: d.by }); form.dirty = false; go(href(c, 'map'));
  });
}
// Place names come from OpenStreetMap's Nominatim, one request per tap. The position is rounded first.
async function suggestArea(input, btn) {
  const t = btn.textContent; btn.disabled = true; btn.textContent = L('GPS zoekt…', 'Searching for GPS…'); gps.start();
  try {
    const p = gps.fresh(60000) || await new Promise(ok => {
      const end = v => { off(); clearTimeout(tm); ok(v); }, tm = setTimeout(() => end(null), 20000), off = gps.on(v => (v || gps.error === 'denied') && end(v));
    });
    if (!input.isConnected) return; if (!p) return noGps();
    const lat = p.lat.toFixed(3), lon = p.lon.toFixed(3), opts = new Set(); let found = false;
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=${lat}&lon=${lon}&accept-language=${lang()}`, { signal: AbortSignal.timeout(8000) }), j = await r.json(), a = j.address || {};
      const spot = j.name || a.road, place = a.hamlet || a.village || a.town || a.city || a.municipality || a.suburb, region = a.county || a.state;
      for (const l of [[spot, place], [place, region], [place, a.country], [spot, place, region, a.country]]) { const s = [...new Set(l.filter(Boolean))].join(', '); if (s) opts.add(s.slice(0, 160)); }
      found = opts.size > 0;
    } catch { /* offline: the coordinates are still useful */ }
    if (!input.isConnected) return; opts.add(coord(p)); const list = [...opts];
    const r = await sheet(`<h2>${L('Kies het gebied', 'Choose the area')}</h2>${found ? '' : `<p class="hint">${L('Geen plaatsnaam gevonden. Daarvoor is internet nodig.', 'No place name found. That needs a connection.')}</p>`}<div class="opts">${list.map((s, n) => `<button value="${n + 1}"><span>${esc(s)}</span></button>`).join('')}</div>${found ? '<p class="hint">© OpenStreetMap</p>' : ''}`);
    if (r) { input.value = list[r.value - 1]; form.dirty = true; }
  } finally { btn.disabled = false; btn.textContent = t; }
}
const noGps = () => toast(gps.error === 'denied' ? L('Locatietoegang is geweigerd. Sta die toe in de instellingen van uw browser.', 'Location access is blocked. Allow it in your browser settings.') : L('Nog geen GPS-positie. Ga in het open veld staan.', 'No GPS position yet. Move to open sky.'), true);

// ---------- case menu ----------
async function caseMenu(k) {
  const o = (v, ic, l, c = '') => `<button value="${v}" class="${c}">${icon(ic)}<span>${l}</span></button>`;
  const r = await sheet(`<h2>${esc(k.title)}</h2><div class="opts">${k.closed ? '' : o('edit', 'edit', L('Zaakgegevens aanpassen', 'Edit case details'))}${o('share', 'share', L('Delen of exporteren', 'Share or export'))}${o('close', 'lock', k.closed ? L('Zaak heropenen', 'Reopen case') : L('Zaak sluiten', 'Close case'))}${o('del', 'trash', L('Zaak verwijderen', 'Delete case'), 'danger-t')}</div>`);
  if (r?.value === 'edit') editCase(k); if (r?.value === 'share') await shareCase(k); if (r?.value === 'close') await toggleClosed(k); if (r?.value === 'del') await deleteCase(k);
}
function editCase(k) { from = current || '#/'; go(href(k, 'edit')); }
async function shareCase(k) {
  const o = (v, ic, l, s) => `<button value="${v}">${icon(ic)}<span>${l}<small>${s}</small></span></button>`;
  const r = await sheet(`<h2>${L('Delen of exporteren', 'Share or export')}</h2><div class="opts">${o('pdf', 'note', L('Rapport als PDF', 'Report as PDF'), L('Iedereen kan dit openen en lezen.', 'Anyone can open and read this.'))}${o('word', 'edit', L('Verslag in Word', 'Report in Word'), L('Kies een model en werk het verslag verder uit.', 'Choose a template and complete the report yourself.'))}${o('zip', 'file', L('Hele zaak als ZIP', 'Whole case as ZIP'), L('Met originele foto’s. Een collega opent dit in Dikaris Field met “Export openen”.', 'With the original photos. A colleague opens it in Dikaris Field with “Open an export”.'))}</div>`);
  if (r?.value === 'word') return go(href(k, 'report')); if (r) await exportCase(k, r.value);
}
async function exportCase(k, kind) {
  toast(L('Bezig met inpakken…', 'Packing…'));
  await store.save({ kase: k, action: 'exported', by: me(), detail: { format: kind } });
  const items = await store.getItems(k.id), log = await store.getLog(k.id);
  const z = kind === 'pdf' ? await (await import('./pdf.js')).buildPdf(k, items, log) : await buildZip(k, items, log), file = new File([z.blob], z.name, { type: z.blob.type });
  if (kind === 'zip') settings.backup = { ...settings.backup, [k.id]: await store.logLength(k.id) };
  await deliver(k, file);
}
async function deliver(k, file) {
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    // Sharing needs a fresh tap: packing may have taken too long.
    const r = await sheet(`<h2>${L('Bestand staat klaar', 'File is ready')}</h2><p>${esc(file.name)} · ${num(file.size / 1e6, 1)} MB</p>${mapWarning ? `<p class="warn">${mapWarning}</p>` : ''}<div class="row"><button class="btn ghost" value="dl">${L('Downloaden', 'Download')}</button><button type="button" class="btn" id="sh">${L('Delen', 'Share')}</button></div>`, d => $('#sh', d).onclick = () => navigator.share({ files: [file], title: k.ref }).then(() => d.close(''), x => x.name !== 'AbortError' && fail(x)));
    if (r?.value === 'dl') download(file);
  } else { download(file); toast(mapWarning || L('Bestand gedownload', 'File downloaded'), !!mapWarning); }
}
async function toggleClosed(k) {
  if (!k.closed) { if (tracker.state?.caseId === k.id) return toast(L('Stop eerst de lopende route.', 'Stop the running track first.'), true); if (!await ask(L('Zaak sluiten?', 'Close this case?'), L('Er kan dan niets meer worden toegevoegd of aangepast. Heropenen kan, en komt in het logboek.', 'Nothing can be added or changed after that. You can reopen it, which is logged.'), L('Zaak sluiten', 'Close case'))) return; }
  const n = { ...k, closed: k.closed ? null : new Date().toISOString() }; await store.save({ kase: n, action: n.closed ? 'closed' : 'reopened', by: me() }); route();
}
// Typing the case number is only asked when real records would be lost.
async function deleteCase(k) {
  const items = await store.getItems(k.id), photos = items.reduce((s, i) => s + (i.photos?.length || 0), 0), strict = items.length > 0 && !k.demo;
  const r = await ask(L('Zaak definitief verwijderen?', 'Delete this case for good?'), L('De zaak verdwijnt van dit toestel, met alle vastleggingen ({n}) en foto’s ({p}). Dit kan niet ongedaan worden gemaakt.', 'The case is removed from this device, with all records ({n}) and photos ({p}). This cannot be undone.', { n: items.length, p: photos }) + (strict ? ' ' + L('Typ het zaaknummer om te bevestigen: {ref}', 'Type the case number to confirm: {ref}', { ref: k.ref }) : ''), L('Verwijderen', 'Delete'), { danger: true, ...(strict ? { input: L('Zaaknummer', 'Case number'), required: true } : {}) });
  if (!r) return; if (strict && r.text.trim() !== k.ref) return toast(L('Zaaknummer komt niet overeen.', 'Case number does not match.'), true);
  if (tracker.state?.caseId === k.id) { tracker.stop(); tracker.clear(); } await store.removeCase(k.id); toast(L('Zaak verwijderd', 'Case deleted')); go('#/');
}
const watchDirty = f => f.addEventListener('input', () => form.dirty = true);

// ---------- case tabs ----------
const row = (k, i) => `<li class="${i.withdrawn ? 'off' : ''}"><a href="${href(k, 'i', i.id)}"><span class="no ${i.type}">${i.no}</span><span class="tx"><b>${esc(label(i))}</b><small>${[esc(i.code || ''), typeName(i.type) !== label(i) ? typeName(i.type) : '', i.dist ? (i.dist.method === 'gps' ? gpsDist : dist)(i.dist.m) : '', i.pts ? gpsDist(geo.pathLength(i.pts)) : '', i.heading && i.type === 'bearing' ? degs(i.heading.true) + ' ' + cardinal(i.heading.true) : '', i.withdrawn ? L('ingetrokken', 'withdrawn') : when(i.createdAt)].filter(Boolean).join(' · ')}</small></span>${i.photos?.length ? `<img data-p="${esc(i.photos[0].id)}" alt="">` : icon(i.media?.length ? (i.media[0].kind === 'audio' ? 'mic' : 'video') : typeIcon(i.type))}</a></li>`;
const mapBox = () => `<div class="mapbox"><div id="map"></div><div class="mapctl"><button data-a="layers" aria-label="${L('Kaartlaag', 'Map layer')}">${icon('layers')}</button><button data-a="fit" aria-label="${L('Alles tonen', 'Show all')}">${icon('fit')}</button><button data-a="locate" aria-label="${L('Mijn positie', 'My position')}">${icon('locate')}</button><button data-a="save" aria-label="${L('Gebied offline bewaren', 'Save area for offline use')}">${icon('save')}</button></div></div>`;
const wireMap = m => $$('.mapctl button').forEach(b => b.onclick = guard(async () => {
  const a = b.dataset.a;
  if (a === 'fit') m.fit(); if (a === 'layers') m.chooseLayer(); if (a === 'save') await saveArea(m);
  if (a === 'locate' && !m.locate()) noGps();
}));
// Map of all cases, each at its first position
async function worldMap() {
  const my = seq, pins = (await Promise.all((await store.listCases()).map(async (k, n) => { const f = (await store.getItems(k.id)).find(i => i.pos && !i.withdrawn); return f && { id: k.id, no: n + 1, type: 'evidence', title: k.title, tag: k.title, pos: { lat: f.pos.lat, lon: f.pos.lon } }; }))).filter(Boolean);
  if (my !== seq) return;
  app.innerHTML = header({ back: '#/', over: 'Dikaris Field', title: L('Kaart', 'Map'), chip: true }) + `<div class="split map">${mapBox()}</div>` + homeNav('map');
  wireCase(null); const m = createMap($('#map'), { items: pins, onpick: i => go(href(i.id, 'map')) }); onLeave(m.destroy); wireMap(m);
}
async function caseTabs(k, tab) {
  const items = await store.getItems(k.id);
  app.innerHTML = caseHead(k) + `<div class="split ${tab}">${mapBox()}
    <main class="listbox"><p class="kicker">${L('Vastleggingen', 'Records')}</p>${items.length ? `<ul class="items">${[...items].reverse().map(i => row(k, i)).join('')}</ul>` : `<p class="lead">${k.closed ? L('Deze zaak heeft geen vastleggingen.', 'This case has no records.') : L('Nog niets vastgelegd. Tik op de gele plus om te beginnen.', 'Nothing recorded yet. Tap the yellow plus to start.')}</p>`}</main></div>` + nav(k, tab);
  wireCase(k); fillPhotos(app);
  if (tab !== 'map' && innerWidth < 900) return;
  const m = createMap($('#map'), { items, onpick: i => go(href(k, 'i', i.id)) }); onLeave(m.destroy);
  wireMap(m);
}
function compassDial() {
  const t = []; for (let d = 0; d < 360; d += 5) t.push(`<path d="M200 ${d % 90 ? 62 : 56}V${d % 30 ? 70 : 78}" transform="rotate(${d} 200 200)" class="${d % 30 ? '' : 'maj'}"/>`);
  const lab = [0, 90, 180, 270].map(d => `<g transform="rotate(${d} 200 200)"><text x="200" y="102" class="${d ? '' : 'n'}">${cardinal(d)}</text></g>`).join('');
  // construction circles and gold nodes, after the owl drawing on dikaris.nl
  return `<svg class="dial" viewBox="0 0 400 400" aria-hidden="true"><g class="geo"><circle cx="200" cy="200" r="178"/><circle cx="200" cy="200" r="62"/><circle cx="246" cy="154" r="112" stroke-dasharray="3 5"/><path d="M200 0V400M0 200H400M74 74 326 326"/></g><g id="rose"><circle cx="200" cy="200" r="144" class="ring"/>${t.join('')}${lab}<circle cx="200" cy="56" r="7" class="node"/></g><path d="M200 8v34" class="lub"/><circle cx="326" cy="326" r="4" class="node"/><circle cx="22" cy="200" r="4" class="node"/></svg>`;
}
function compassTab(k) {
  app.innerHTML = (k ? caseHead(k) : header({ back: '#/', over: 'Dikaris Field', title: L('Kompas', 'Compass'), chip: true })) + `<main class="compass"><div class="dialwrap">${compassDial()}<div class="read"><b id="deg">–</b><span id="car"></span></div></div><p id="cmsg" role="status"></p><p id="cpos" class="mono"></p>
    <div class="row"><button class="btn gold" id="recb" ${!k || k.closed ? 'hidden' : ''}>${L('Richting vastleggen', 'Record bearing')}</button></div></main>` + (k ? nav(k, 'compass') : homeNav('compass'));
  wireCase(k);
  const decl = Number(settings.decl) || 0, upd = () => {
    const h = compass.heading, p = gps.fresh(), msg = $('#cmsg');
    $('#deg').textContent = h ? degs(h.true) : '–'; $('#car').textContent = h ? cardinal(h.true) : '';
    if (h) $('#rose').setAttribute('transform', `rotate(${-h.true} 200 200)`);
    msg.innerHTML = h ? (decl ? L('Ware noorden (declinatie {d}°)', 'True north (declination {d}°)', { d: num(decl, 1) }) : L('Magnetisch noorden. Houd afstand van metaal en voertuigen.', 'Magnetic north. Keep away from metal and vehicles.'))
      : compass.needsTap() ? `<button class="btn ghost light" id="con">${L('Kompas aanzetten', 'Turn on compass')}</button>` : L('Dit toestel geeft geen kompasrichting door. U kunt een richting zelf invoeren.', 'This device does not provide a compass heading. You can type a bearing in.');
    if ($('#con')) $('#con').onclick = () => compass.start().then(ok => { if (!ok) toast(L('Kompastoegang is geweigerd. Sta bewegingssensoren toe in de browserinstellingen.', 'Compass access is blocked. Allow motion sensors in your browser settings.'), true); upd(); });
    $('#cpos').textContent = p ? `${coord(p)}  ±${num(p.acc)} m` : '';
  };
  if (!compass.needsTap()) compass.start(); upd(); let raf = 0;
  onLeave(compass.on(() => { raf ||= requestAnimationFrame(() => { raf = 0; if ($('#deg')) upd(); }); })); const t = setInterval(() => compass.heading || upd(), 2000); onLeave(() => clearInterval(t));
  $('#recb').onclick = () => { frozen = compass.heading; go(href(k, 'new', 'bearing')); };
}
let frozen = null;

// ---------- recording ----------
// Live position block: averages while the ranger stands still. Few readings by default, because waiting
// costs more in the field than averaging gains; Settings offers more.
const READINGS = [1, 3, 5, 10, 20], MAXWAIT = 15000;
function positionBlock(el, onchange = () => {}, idle = false) {
  const goal = READINGS.includes(settings.readings) ? settings.readings : 5;
  let samples = [], fixed = null, off, t, ended = false; // idle: the item was not made here and now, so no position by itself
  const draw = () => {
    const a = fixed || geo.average(samples), err = gps.error;
    el.innerHTML = `<div class="pos ${ended && a ? 'ok' : ''}"><div class="tx"><small>${fixed ? L('Op kaart geplaatst', 'Placed on map') : ended && a ? L('Positie vastgelegd', 'Position recorded') : a ? L('Sta stil bij het spoor', 'Stand still at the evidence') : L('Positie', 'Position')}</small>
      <b class="mono">${a ? coord(a) : idle ? L('Niet automatisch ingevuld', 'Not filled in automatically') : err === 'denied' ? L('Locatietoegang geweigerd', 'Location access blocked') : L('GPS zoekt…', 'Searching for GPS…')}</b><span>${a ? (fixed ? L('Nauwkeurigheid onbekend', 'Accuracy unknown') : `±${num(a.acc, 1)} m · ${L('metingen: {n}', 'readings: {n}', { n: a.n })}${a.acc > 25 ? ` · <em>${L('zwak signaal', 'weak signal')}</em>` : ''}`) : ''}</span></div>
      ${ended || fixed || err || idle ? '' : `<progress max="${goal}" value="${samples.length}"></progress>`}<div class="row">${idle && !a ? `<button type="button" data-a="again">${L('Waar ik nu sta', 'Where I am standing')}</button>` : ended || fixed ? `<button type="button" data-a="again">${L('Opnieuw meten', 'Measure again')}</button>` : a ? `<button type="button" data-a="stop">${L('Nu vastleggen', 'Use this now')}</button>` : ''}<button type="button" data-a="map">${L('Op kaart kiezen', 'Choose on map')}</button></div></div>`;
    $$('button', el).forEach(b => b.onclick = async () => {
      if (b.dataset.a === 'again') run(); if (b.dataset.a === 'stop') stop();
      if (b.dataset.a === 'map') { const p = await pickOnMap(a); if (p) { stop(); fixed = { ...p, acc: null, src: 'map', ts: new Date().toISOString() }; form.dirty = true; draw(); onchange(); } }
    });
    onchange();
  };
  const stop = () => { off?.(); off = null; clearTimeout(t); if (!ended) { ended = !!samples.length; draw(); } };
  // Time is up: stop with what there is, but keep waiting while there is nothing at all.
  const expire = () => samples.length ? stop() : t = setTimeout(expire, 2000);
  const run = () => {
    idle = false; off?.(); samples = []; fixed = null; ended = false; gps.start(); clearTimeout(t); t = setTimeout(expire, MAXWAIT);
    off = gps.on(p => { if (p && Date.now() - Date.parse(p.ts) < 10000) { samples.push(p); if (samples.length >= goal) return stop(); } draw(); }); draw();
  };
  if (idle) draw(); else run(); onLeave(() => { off?.(); clearTimeout(t); });
  return { get value() { const a = fixed || geo.average(samples); return a ? { ...a, src: fixed ? 'map' : a.n > 1 ? 'gps-avg' : 'gps' } : null; } };
}
function pickOnMap(at) {
  return new Promise(ok => {
    const d = document.createElement('dialog'); d.className = 'full'; d.innerHTML = `<div id="pm"></div><div class="cross" aria-hidden="true"></div><div class="pickbar"><p>${L('Schuif de kaart tot het kruis op de plek staat.', 'Move the map until the cross is on the spot.')}</p><div class="row"><button class="btn ghost" data-v="">${L('Annuleren', 'Cancel')}</button><button class="btn" data-v="1">${L('Deze plek', 'This spot')}</button></div></div>`;
    document.body.append(d); d.showModal(); const m = createMap($('#pm', d), { items: [], center: at || gps.last });
    const end = v => { removeEventListener('leave', no); d.isConnected && m.destroy(); d.close(); d.remove(); ok(v); }, no = () => end(null); addEventListener('leave', no); d.addEventListener('close', no);
    d.oncancel = e => { e.preventDefault(); no(); }; $$('button[data-v]', d).forEach(b => b.onclick = () => end(b.dataset.v ? m.center() : null));
  });
}
function photoStrip(el, shots) {
  const urls = new Map(); onLeave(() => urls.forEach(u => URL.revokeObjectURL(u)));
  const draw = () => {
    shots.forEach(s => urls.has(s.id) || urls.set(s.id, URL.createObjectURL(s.blob)));
    el.innerHTML = `<div class="strip">${shots.map((s, n) => `<figure><img src="${urls.get(s.id)}" alt="${L('Foto', 'Photo')} ${n + 1}"><button type="button" data-n="${n}" aria-label="${L('Foto weglaten', 'Leave photo out')}">${icon('close')}</button></figure>`).join('')}<button type="button" class="addp">${icon('camera')}<span>${L('Foto', 'Photo')}</span></button></div>`;
    $('.addp', el).onclick = guard(async () => { const s = await takePhotos(); if (s.length) { shots.push(...s); form.dirty = true; draw(); } });
    $$('[data-n]', el).forEach(b => b.onclick = async () => { if (!await ask(L('Foto weglaten?', 'Leave this photo out?'), L('De foto is nog niet bewaard en gaat verloren.', 'The photo has not been saved yet and will be lost.'), L('Weglaten', 'Leave out'), { danger: true })) return; shots.splice(+b.dataset.n, 1); draw(); });
  };
  draw();
}
const codeField = v => `<label class="fld"><span>${L('Spoornummer', 'Evidence ID')}</span><input name="code" maxlength="80" value="${esc(v)}" autocomplete="off" autocapitalize="characters" ${scheme().manual ? `placeholder="${L('Van het label', 'From the label')}"` : ''}></label>`;
const methodField = v => `<label class="fld"><span>${L('Wijze van veiligstellen en verpakken', 'Collection and packaging')}</span><textarea name="method" rows="2">${esc(v)}</textarea></label>`;
const linkField = (items, v) => { const ev = items.filter(i => i.type === 'evidence' && (!i.withdrawn || i.id === v)); return ev.length ? `<label class="fld"><span>${L('Hoort bij', 'Belongs to')}</span><select name="link"><option value="">${L('De hele zaak', 'The whole case')}</option>${ev.map(i => `<option value="${esc(i.id)}" ${v === i.id ? 'selected' : ''}>${esc([i.no, i.code, label(i), i.withdrawn && L('ingetrokken', 'withdrawn')].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>` : ''; };
function mediaStrip(el, media) {
  const urls = new Map(); onLeave(() => urls.forEach(u => URL.revokeObjectURL(u)));
  const draw = () => {
    media.forEach(m => urls.has(m.id) || urls.set(m.id, URL.createObjectURL(m.blob)));
    el.innerHTML = `${media.map((m, n) => `<div class="med">${player(m, urls.get(m.id))}<button type="button" data-d="${n}" aria-label="${L('Opname weglaten', 'Leave recording out')}">${icon('close')}</button></div>`).join('')}<div class="row wrapr"><button type="button" class="btn ghost" data-r="v">${icon('mic')}${L('Spraaknotitie', 'Voice note')}</button><button type="button" class="btn ghost" data-r="f">${icon('video')}${L('Video', 'Video')}</button></div>`;
    $$('[data-r]', el).forEach(b => b.onclick = guard(async () => { const m = await (b.dataset.r === 'v' ? recordVoice() : addVideo()); if (m) { media.push(m); form.dirty = true; draw(); } }));
    $$('[data-d]', el).forEach(b => b.onclick = async () => { if (!await ask(L('Opname weglaten?', 'Leave this recording out?'), L('De opname is nog niet bewaard en gaat verloren.', 'The recording has not been saved yet and will be lost.'), L('Weglaten', 'Leave out'), { danger: true })) return; media.splice(+b.dataset.d, 1); draw(); });
  };
  draw();
}
const protocolOk = async u => !u || !u.followed || u.followed === 'yes' || (u.deviation.trim() && u.alternative.trim()) || !!await ask(L('Afwijking niet volledig beschreven', 'Deviation not fully described'), L('In het verslag komt te staan dat de reden of de alternatieve werkwijze niet is ingevuld.', 'The report will say that the reason or the alternative procedure was not given.'), L('Toch bewaren', 'Save anyway'));
const chips = v => `<fieldset class="chips"><legend>${L('Categorie', 'Category')}</legend>${Object.keys(CATS).map(c => `<label><input type="radio" name="cat" value="${c}" ${v === c ? 'checked' : ''}><span>${catName(c)}</span></label>`).join('')}</fieldset>`;
const noteField = v => `<label class="fld"><span>${L('Waarneming', 'Observation')}</span><textarea name="note" rows="4">${esc(v)}</textarea></label>`;
const titleField = v => `<label class="fld"><span>${L('Korte titel', 'Short title')}</span><input name="title" maxlength="120" value="${esc(v)}"></label>`;
const sealField = v => `<label class="fld"><span>${L('Zegel- of zaknummer', 'Seal or bag number')}</span><input name="seal" maxlength="60" value="${esc(v)}" autocapitalize="characters"></label>`;

async function newItem(k, type) {
  if (type === 'distance') return newDistance(k);
  if (!TYPES[type] || type === 'track') return go(href(k, 'map'));
  const shots = pendingShots || []; pendingShots = null; const media = pendingMedia || [], link = pendingLink; pendingMedia = pendingLink = null; let heading = frozen; frozen = null; const my = seq, all = await store.getItems(k.id), ev = type === 'evidence', auto = ev ? await newCode(k, '', me()) : ''; if (my !== seq) return; form.dirty = !!(shots.length || media.length);
  app.innerHTML = caseHead(k, href(k, 'map')) + `<main class="wrap"><p class="kicker">${typeName(type)}</p><form id="f">
    ${type === 'bearing' ? `<div class="hd"></div>` : ''}<div id="pos"></div>${ev ? chips() + codeField(auto) + '<div id="proto"></div>' : linkField(all, link)}
    <div id="ph"></div><div id="md"></div>${titleField('')}${noteField('')}${ev ? methodField('') + sealField('') : ''}<button class="btn wide">${L('Bewaren', 'Save')}</button></form></main>`;
  wireCase(k); watchDirty($('#f')); photoStrip($('#ph'), shots); mediaStrip($('#md'), media);
  const proto = { use: null }; let suggested = auto;
  if (ev) {
    protocolBlock($('#proto'), proto, '');
    $$('[name=cat]').forEach(r => r.onchange = guard(async () => { await protocolBlock($('#proto'), proto, r.value, () => form.dirty = true); const f = $('[name=code]'); if (f && f.value === suggested && !scheme().manual) f.value = suggested = await newCode(k, r.value, me()); }));
  }
  const pos = positionBlock($('#pos'), undefined, media[0]?.src === 'upload');
  if (type === 'bearing') {
    const box = $('.hd'), draw = () => {
      box.innerHTML = `<div class="pos ${heading ? 'ok' : ''}"><div class="tx"><small>${L('Richting', 'Bearing')}</small><b class="big">${heading ? `${degs(heading.true)} ${cardinal(heading.true)}` : L('Nog niet vastgelegd', 'Not recorded yet')}</b></div><div class="row"><button type="button" data-a="s">${L('Van kompas', 'From compass')}</button><button type="button" data-a="m">${L('Zelf invoeren', 'Type in')}</button></div></div>`;
      $('[data-a=s]', box).onclick = async () => { await compass.start(); setTimeout(() => { if (compass.heading) { heading = compass.heading; form.dirty = true; draw(); } else toast(L('Geen kompassignaal op dit toestel.', 'No compass signal on this device.'), true); }, 400); };
      $('[data-a=m]', box).onclick = async () => {
        const r = await ask(L('Richting invoeren', 'Type in a bearing'), L('Graden ten opzichte van magnetisch noorden, 0 tot 360.', 'Degrees from magnetic north, 0 to 360.'), L('Overnemen', 'Use'), { input: L('Graden', 'Degrees'), required: true }); if (!r) return;
        const v = parseNum(r.text); if (!(v >= 0 && v <= 360)) return toast(L('Voer een getal van 0 tot 360 in.', 'Enter a number from 0 to 360.'), true); heading = makeHeading(v, 'manual'); form.dirty = true; draw();
      };
    }; draw();
  }
  $('#f').onsubmit = submitter(async e => {
    const d = Object.fromEntries(new FormData(e.target)), p = pos.value;
    if (type === 'evidence' && !d.cat) return toast(L('Kies een categorie.', 'Choose a category.'), true);
    let code; if (ev) { code = tidyCode(d.code) || await newCode(k, d.cat, me()); const bad = await codeProblem(code); if (bad) return toast(bad, true); if (!await protocolOk(proto.use)) return; }
    if (ev && !code && !await ask(L('Zonder spoornummer bewaren?', 'Save without an evidence ID?'), L('U kunt het nummer later aanvullen.', 'You can add the ID later.'), L('Bewaren', 'Save'))) return;
    if (['voice', 'video'].includes(type) && !media.length) return toast(L('Er is nog geen opname.', 'There is no recording yet.'), true);
    if (type === 'bearing' && !heading) return toast(L('Leg eerst een richting vast.', 'Record a bearing first.'), true);
    if (type === 'note' && !d.note.trim() && !d.title.trim()) return toast(L('Schrijf eerst een waarneming.', 'Write an observation first.'), true);
    if (!p && !await ask(L('Zonder positie bewaren?', 'Save without a position?'), L('Er is nog geen GPS-positie. U kunt de plek ook op de kaart kiezen.', 'There is no GPS position yet. You can also choose the spot on the map.'), L('Zonder positie', 'Without position'))) return;
    const it = { id: store.uid(), caseId: k.id, type, cat: d.cat, title: d.title.trim(), note: d.note.trim(), seal: d.seal?.trim(), code: code || undefined, method: d.method?.trim() || undefined, protocol: ev ? finishUse(proto.use, me()) : undefined, link: d.link || undefined, media: media.length ? media.map(mediaMeta) : undefined, pos: p, heading: heading || (type === 'photo' ? shots[0]?.heading : null) || undefined, photos: shots.map(photoMeta), by: me() };
    await commit(k, it, [...shots, ...media]);
  });
}
const submitter = f => { let busy = false; return async e => { e.preventDefault(); if (busy) return; busy = true; try { await f(e); } catch (x) { fail(x); } finally { busy = false; } }; };
async function commit(k, item, photos) {
  await store.save({ kase: k, item, photos, action: 'created', by: me() }); form.dirty = false; navigator.vibrate?.(20);
  const r = await sheet(`<h2>${L('Vastgelegd als nummer {n}', 'Recorded as number {n}', { n: item.no })}</h2><p>${esc([item.code, label(item)].filter(Boolean).join(' · '))}</p><div class="row"><button class="btn ghost" value="done">${L('Klaar', 'Done')}</button><button class="btn" value="next">${icon(typeIcon(item.type))}${L('Volgende', 'Next')}</button></div>`);
  if (r?.value === 'next' && await begin(k, item.type)) return;
  go(href(k, 'items'));
}

async function newDistance(k) {
  const link = pendingLink; pendingLink = null; const items = (await store.getItems(k.id)).filter(i => !i.withdrawn), placed = items.filter(i => i.pos), photos = items.flatMap(i => (i.photos || []).map((p, n) => ({ p, i, n })));
  const hasAr = await arSupported(); let ms = [], typed = '', mode = link ? (hasAr ? 'ar' : 'photo') : 'gps', ends = { a: null, b: null }, shot = null, res = null, ref = 10, undo = null; const local = [];
  onLeave(() => { undo?.(); local.forEach(l => l()); });
  app.innerHTML = caseHead(k, href(k, 'map')) + `<main class="wrap"><p class="kicker">${typeName('distance')}</p>
    <div class="seg" role="tablist">${[['gps', L('Tussen punten', 'Between points')], ['photo', L('Op foto', 'On a photo')], ['ar', L('Camera (AR)', 'Camera (AR)')], ['manual', L('Zelf gemeten', 'Measured')]].map(([v, l]) => `<button role="tab" data-m="${v}">${l}</button>`).join('')}</div>
    <form id="f"><div id="body"></div><div id="res" class="result" role="status"></div>${linkField(items, link)}${titleField('')}${noteField('')}<button class="btn wide">${L('Bewaren', 'Save')}</button></form></main>`;
  wireCase(k); watchDirty($('#f'));
  const show = wrong => {
    const r = $('#res'); if (wrong) res = null; if (!res) { r.innerHTML = wrong ? `<p class="warn">${L('Vul alleen een getal in, zonder eenheid of punten voor duizendtallen.', 'Enter only a number, without a unit or thousands separators.')}</p>` : ''; return; } const f = mode === 'gps' ? gpsDist : dist;
    if (mode === 'ar') { r.innerHTML = `<p class="warn">${L('Indicatieve maat. Maak ook een foto met een schaalverdeling ernaast als bewijs.', 'Indicative measurement. Also take a photo with a scale next to it as evidence.')}</p>`; return; }
    r.innerHTML = `<b>${f(res.m)}</b><span>${res.err != null ? '± ' + f(res.err) : mode === 'gps' ? L('onzekerheid onbekend: een punt is op de kaart gekozen', 'uncertainty unknown: a point was chosen on the map') : ''}${res.bearing != null ? ` · ${degs(res.bearing)} ${cardinal(res.bearing)}` : ''}</span>${mode === 'gps' && res.err > res.m * 0.2 ? `<p class="warn">${L('Te kort voor GPS: de onzekerheid is meer dan 20% van de afstand. Meet dit op een foto of met de laser.', 'Too short for GPS: the uncertainty is more than 20% of the distance. Measure this on a photo or with the laser.')}</p>` : mode === 'photo' ? `<p>${L('De marge geldt voor het plaatsen van de punten, niet voor schuin fotograferen.', 'The margin covers placing the points, not photographing at an angle.')}</p>` : ''}`;
  };
  const draw = () => {
    undo?.(); undo = null; res = null; $$('[data-m]').forEach(b => b.setAttribute('aria-selected', b.dataset.m === mode)); const body = $('#body');
    if (mode === 'gps') {
      const sel = e => `<div class="end"><span class="no evidence">${e.toUpperCase()}</span><div class="tx"><b>${ends[e] ? esc(ends[e].label) : L('Kies een punt', 'Choose a point')}</b><small class="mono">${ends[e] ? coord(ends[e]) + (ends[e].acc != null ? ` ±${num(ends[e].acc, 1)} m` : '') : ''}</small></div><button type="button" class="btn ghost" data-e="${e}">${ends[e] ? L('Wijzig', 'Change') : L('Kies', 'Choose')}</button></div>`;
      body.innerHTML = sel('a') + sel('b'); $$('[data-e]', body).forEach(b => b.onclick = guard(async () => { const p = await choosePoint(placed); if (p) { ends[b.dataset.e] = p; form.dirty = true; draw(); } }));
      if (ends.a && ends.b) res = { method: 'gps', m: geo.haversine(ends.a, ends.b), err: geo.combinedError(ends.a, ends.b), bearing: geo.bearing(ends.a, ends.b), a: ends.a, b: ends.b };
    } else if (mode === 'ar') {
      const method = hasAr ? 'ar' : 'arapp', calc = () => { const l = ms.filter(m => m.m > 0); res = l.length ? { method, m: l[0].m, err: null, ms: l.map(m => ({ m: m.m, label: m.label })) } : null; show(ms.some(m => m.raw?.trim() && !(m.m > 0))); };
      if (!hasAr && !ms.length) ms = [{ label: 'length', m: 0 }, { label: 'width', m: 0 }];
      body.innerHTML = `<p class="hint">${hasAr ? L('Richt de camera op het spoor, zet een beginpunt en een eindpunt. U kunt meerdere maten achter elkaar nemen.', 'Point the camera at the evidence, place a start point and an end point. You can take several measurements in a row.') : L('Deze browser kan niet zelf met de camera meten. Meet met de app Meten van uw telefoon (op iPhone: Meet-app van Apple), en vul de maten hier in. Meten op een foto kan altijd.', 'This browser cannot measure with the camera itself. Use the measuring app on your phone (on iPhone: Apple’s Measure app) and enter the sizes here. Measuring on a photo always works.')}</p>
        ${hasAr ? `<button type="button" class="btn gold wide" id="ar">${icon('ar')}${ms.length ? L('Verder meten', 'Measure more') : L('Meten met de camera', 'Measure with the camera')}</button>` : ''}
        ${ms.map((m, n) => `<div class="end"><select data-l="${n}" aria-label="${L('Soort maat', 'Kind of measurement')}">${Object.keys(MEASURES).map(x => `<option value="${x}" ${x === m.label ? 'selected' : ''}>${measureName(x)}</option>`).join('')}</select>${hasAr ? `<b class="tx">${dist(m.m)}</b>` : `<label class="fld tx cmf"><input data-v="${n}" inputmode="decimal" value="${esc(m.raw ?? (m.m ? +(m.m * 100).toFixed(1) : ''))}" aria-label="${measureName(m.label)}, cm"><span>cm</span></label>`}<button type="button" class="btn ghost" data-r="${n}" aria-label="${L('Verwijderen', 'Delete')}">${icon('close')}</button></div>`).join('')}
        ${hasAr ? '' : `<button type="button" class="btn ghost" id="more">${L('Maat toevoegen', 'Add measurement')}</button>`}`;
      if ($('#ar')) $('#ar').onclick = guard(async () => { let r; try { r = await measureAR(); } catch (e) { console.warn(e); return toast(L('Meten met de camera is niet gestart. Sta cameratoegang toe, of meet op een foto.', 'Camera measuring did not start. Allow camera access, or measure on a photo.'), true); } if (r.length) { ms.push(...r); form.dirty = true; draw(); } });
      if ($('#more')) $('#more').onclick = () => { ms.push({ label: 'other', m: 0 }); draw(); };
      $$('[data-l]', body).forEach(s => s.onchange = () => { ms[s.dataset.l].label = s.value; calc(); }); $$('[data-r]', body).forEach(b => b.onclick = () => { ms.splice(+b.dataset.r, 1); draw(); });
      $$('[data-v]', body).forEach(f => f.oninput = () => { const v = parseNum(f.value), x = ms[f.dataset.v]; x.raw = f.value; x.m = v > 0 ? Math.round(v * 100) / 10000 : 0; calc(); });
      calc(); return;
    } else if (mode === 'manual') {
      body.innerHTML = `<label class="fld"><span>${L('Afstand in meters', 'Distance in metres')}</span><input id="mm" inputmode="decimal" autocomplete="off" value="${esc(typed)}"></label>`;
      const calc = () => { const v = parseNum(typed); res = v > 0 ? { method: 'manual', m: v, err: null } : null; show(typed && !res); }; $('#mm').oninput = e => { typed = e.target.value; calc(); }; calc(); return;
    } else {
      body.innerHTML = `<p class="hint">${L('Leg een voorwerp met bekende maat naast het spoor en fotografeer er recht boven. Zet de gele punten op die maat en de witte punten op wat u wilt meten.', 'Put an object of known size next to the evidence and photograph it from straight above. Place the yellow points on that object and the white points on what you want to measure.')}</p>
        ${shot ? `<div id="rul"></div><label class="fld"><span>${L('Lengte tussen de gele punten (cm)', 'Length between the yellow points (cm)')}</span><input id="ref" inputmode="decimal" value="${ref}"></label>` : ''}
        <div class="row wrapr"><button type="button" class="btn ghost" id="np">${shot ? L('Andere foto maken', 'Take another photo') : L('Foto maken', 'Take photo')}</button>${photos.length ? `<button type="button" class="btn ghost" id="op">${L('Foto uit zaak', 'Photo from case')}</button>` : ''}</div>`;
      const use = (blob, meta, isNew) => { const url = URL.createObjectURL(blob); local.push(() => URL.revokeObjectURL(url)); shot = { url, meta, isNew }; form.dirty = true; draw(); };
      $('#np').onclick = guard(async () => { const [s] = await takePhotos({ single: true }); if (s) use(s.blob, s, true); });
      if ($('#op')) $('#op').onclick = guard(async () => {
        const r = await sheet(`<h2>${L('Kies een foto', 'Choose a photo')}</h2><div class="strip grid">${photos.map(({ p, i, n }, x) => `<button value="${x + 1}"><img data-p="${esc(p.id)}" alt="${L('Foto', 'Photo')} ${i.no}-${n + 1}"></button>`).join('')}</div>`, fillPhotos);
        if (r) { const x = photos[r.value - 1]; use(await store.getBlob(x.p.id), { ...x.p, from: x.i.no }, false); }
      });
      if (shot) {
        let pts, slop; const calc = () => { const r = pts && geo.photoLength(...pts, ref / 100, slop); res = r ? { method: 'photo', m: r.len, err: r.err, ref: ref / 100, pts, photo: shot.meta.id, from: shot.meta.from } : null; show(); };
        undo = photoRuler($('#rul'), shot.url, (p, s) => { pts = p; slop = s; calc(); });
        $('#ref').oninput = e => { ref = parseNum(e.target.value) || 0; if (ref > 0) calc(); else { res = null; show(!!e.target.value); } };
      }
    }
    show();
  };
  $$('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); }); draw();
  $('#f').onsubmit = submitter(async e => {
    if (!res) return toast(L('Er is nog geen afstand om te bewaren.', 'There is no distance to save yet.'), true);
    const d = Object.fromEntries(new FormData(e.target)), ph = shot?.isNew ? [shot.meta] : [], here = gps.fresh();
    await commit(k, { id: store.uid(), caseId: k.id, type: 'distance', link: d.link || undefined, title: d.title.trim(), note: d.note.trim(), dist: res, pos: mode === 'gps' ? null : ph[0]?.pos || (['manual', 'ar'].includes(mode) && here ? { ...here, src: 'gps' } : null), photos: ph.map(photoMeta), by: me() }, ph);
  });
}
async function choosePoint(placed) {
  const r = await sheet(`<h2>${L('Kies een punt', 'Choose a point')}</h2><div class="opts"><button value="here">${icon('locate')}<span>${L('Waar ik nu sta', 'Where I am standing')}</span></button><button value="map">${icon('map')}<span>${L('Op de kaart', 'On the map')}</span></button>${placed.map((i, n) => `<button value="${n}"><span class="no ${i.type}">${i.no}</span><span>${esc(label(i))}</span></button>`).join('')}</div>`);
  if (!r) return null;
  if (r.value === 'map') { const p = await pickOnMap(gps.last || placed[0]?.pos); return p && { ...p, acc: null, label: L('Kaartpunt', 'Map point') }; }
  if (r.value === 'here') {
    let block; const s = await sheet(`<h2>${L('Uw positie', 'Your position')}</h2><div id="here"></div><div class="row"><button class="btn ghost" value="">${L('Annuleren', 'Cancel')}</button><button class="btn" value="ok">${L('Overnemen', 'Use')}</button></div>`, d => block = positionBlock($('#here', d)));
    const p = s && block.value; if (s && !p) toast(L('Nog geen positie.', 'No position yet.'), true); return p ? { lat: p.lat, lon: p.lon, acc: p.acc, ts: p.ts, label: L('Eigen positie', 'Own position') } : null;
  }
  const i = placed[+r.value]; return { lat: i.pos.lat, lon: i.pos.lon, acc: i.pos.acc, item: i.no, label: `${i.no} ${label(i)}` };
}

// ---------- detail ----------
async function detail(k, id) {
  const i = await store.getItem(id); if (!i) return go(href(k, 'items'));
  const all = await store.getItems(k.id), at = all.findIndex(x => x.id === id), step = (x, l) => x ? `<a class="btn ghost" href="${href(k, 'i', x.id)}">${l}</a>` : `<span></span>`;
  const lockd = k.closed || i.withdrawn;
  app.innerHTML = caseHead(k, href(k, 'items')) + `<main class="wrap detail ${i.withdrawn ? 'off' : ''}"><div class="dh"><span class="no ${i.type}">${i.no}</span><h2>${esc(label(i))}</h2></div>
    ${i.withdrawn ? `<p class="warn">${L('Ingetrokken', 'Withdrawn')}: ${esc(i.withdrawn.reason)}</p>` : ''}${(i.photos || []).map((p, n) => `<figure><img data-p="${esc(p.id)}" alt="${L('Foto', 'Photo')} ${n + 1}"><figcaption>${when(p.ts)}${p.pos ? ` · ${coord(p.pos)} ±${num(p.pos.acc)} m` : ` · ${L('geen GPS-positie', 'no GPS position')}`}${p.heading ? ` · ${degs(p.heading.true)} ${cardinal(p.heading.true)}` : ''}</figcaption></figure>`).join('')}
    ${(i.media || []).map((m, n) => `<section class="medbox"><div data-m-id="${esc(m.id)}" data-kind="${esc(m.kind)}"></div><p class="hint">${m.kind === 'audio' ? L('Spraaknotitie', 'Voice note') : L('Video', 'Video')}${m.dur ? ` · ${mmss(m.dur)}` : ''} · ${when(m.ts)}${m.src === 'upload' && m.fileDate ? ` · ${L('datum van het bestand', 'file date')} ${when(m.fileDate)}` : ''}${m.pos ? ` · ${coord(m.pos)}` : ` · ${L('geen GPS-positie', 'no GPS position')}`}</p>${m.transcript ? `<p class="pre">${esc(m.transcript.text)}</p>${m.transcript.reviewed ? '' : `<p class="warn">${L('Transcriptie nog niet gecontroleerd: komt niet in het verslag.', 'Transcript not reviewed yet: it is left out of the report.')}</p>`}` : ''}${lockd ? '' : `<button class="btn ghost" data-t="${n}">${m.transcript ? L('Transcriptie controleren', 'Review transcript') : L('Transcriptie maken', 'Make transcript')}</button>`}</section>`).join('')}
    ${i.note ? `<p class="pre">${esc(i.note)}</p>` : ''}<dl>${facts(i, all).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
    ${lockd ? '' : `<div class="row wrapr"><button class="btn" id="ed">${L('Aanvullen', 'Edit')}</button>${i.photos?.length || i.type !== 'track' ? `<button class="btn ghost" id="ap">${L('Foto toevoegen', 'Add photo')}</button>` : ''}${i.type !== 'track' ? `<button class="btn ghost" id="av">${L('Spraak of video toevoegen', 'Add voice or video')}</button>` : ''}${i.type === 'evidence' ? `<button class="btn ghost" id="mz">${L('Meten', 'Measure')}</button><button class="btn ghost" id="pr">${L('Protocol', 'Protocol')}</button><button class="btn ghost" id="cu">${L('Overdracht', 'Handover')}</button>` : ''}<button class="btn ghost" id="wd">${L('Intrekken', 'Withdraw')}</button></div><p class="hint">${L('Positie, metingen en foto’s liggen vast. Klopt er iets niet, trek de vastlegging dan in en maak een nieuwe.', 'Position, measurements and photos are fixed. If something is wrong, withdraw the record and make a new one.')}</p>`}
    <div class="row steps">${step(all[at - 1], L('Vorige', 'Previous'))}<a class="btn" href="${href(k, 'items')}">${L('Klaar', 'Done')}</a>${step(all[at + 1], L('Volgende', 'Next'))}</div></main>` + nav(k, '');
  wireCase(k); fillPhotos(app); fillMedia(app); if (lockd) return;
  $$('[data-t]').forEach(b => b.onclick = named(() => transcriptSheet(k, i, +b.dataset.t)));
  if ($('#av')) $('#av').onclick = named(async () => {
    const r = await sheet(`<h2>${L('Spraak of video toevoegen', 'Add voice or video')}</h2><div class="opts"><button value="v">${icon('mic')}<span>${L('Spraaknotitie', 'Voice note')}</span></button><button value="f">${icon('video')}<span>${L('Video', 'Video')}</span></button></div>`); if (!r) return;
    const m = await (r.value === 'v' ? recordVoice() : addVideo()); if (!m) return; i.media = [...(i.media || []), mediaMeta(m)]; await store.save({ kase: k, item: i, photos: [m], action: 'edited', by: me(), detail: { mediaAdded: [m.sha256] } }); route();
  });
  if ($('#mz')) $('#mz').onclick = () => { pendingLink = i.id; go(href(k, 'new', 'distance')); };
  if ($('#pr')) $('#pr').onclick = named(async () => { const before = { protocol: i.protocol ?? null }; if (await editProtocol(i, i.cat)) { await store.save({ kase: k, item: i, action: 'edited', by: me(), detail: { before } }); route(); } });
  if ($('#cu')) $('#cu').onclick = named(async () => {
    const f = (n, l, v = '') => `<label class="fld"><span>${l}</span><input name="${n}" maxlength="160" ${n === 'reason' || n === 'place' ? '' : 'required'} value="${esc(v)}" autocomplete="off"></label>`;
    const r = await sheet(`<h2>${L('Overdracht vastleggen', 'Record handover')}</h2>${f('from', L('Overgedragen door', 'Handed over by'), i.custody?.at(-1)?.to || me())}${f('to', L('Ontvangen door', 'Received by'))}${f('place', L('Plaats', 'Place'))}${f('reason', L('Reden', 'Reason'))}<div class="row"><button class="btn ghost" value="">${L('Annuleren', 'Cancel')}</button><button class="btn" value="ok">${L('Bewaren', 'Save')}</button></div>`, null, d => !!(d.from.trim() && d.to.trim()) || fillIn());
    if (!r) return; const c = { ts: new Date().toISOString(), by: me() }; for (const n of ['from', 'to', 'place', 'reason']) c[n] = r.data[n].trim();
    i.custody = [...(i.custody || []), c]; await store.save({ kase: k, item: i, action: 'custody', by: me(), detail: { to: c.to } }); route();
  });
  $('#ed').onclick = named(async () => {
    const r = await sheet(`<h2>${L('Vastlegging aanvullen', 'Edit record')}</h2>${i.type === 'evidence' ? chips(i.cat) + codeField(i.code) : linkField(all.filter(x => x.id !== i.id), i.link)}${titleField(i.title)}${noteField(i.note)}${i.type === 'evidence' ? methodField(i.method) + sealField(i.seal) : ''}<div class="row"><button class="btn ghost" value="">${L('Annuleren', 'Cancel')}</button><button class="btn" value="ok">${L('Bewaren', 'Save')}</button></div>`, null, async d => { if (d.code == null || d.code.trim() === (i.code ?? '')) return true; const bad = await codeProblem(tidyCode(d.code), i.id); if (bad) toast(bad, true); return !bad; });
    if (!r) return; const before = {};
    if (r.data.code != null && r.data.code.trim() !== (i.code ?? '')) r.data.code = tidyCode(r.data.code);
    for (const f of ['cat', 'title', 'note', 'seal', 'code', 'method', 'link']) if (r.data[f] != null && r.data[f].trim() !== (i[f] ?? '')) { before[f] = i[f] ?? ''; i[f] = r.data[f].trim(); }
    if (Object.keys(before).length) await store.save({ kase: k, item: i, action: 'edited', by: me(), detail: { before } }); route();
  });
  if ($('#ap')) $('#ap').onclick = named(async () => { const s = await takePhotos(); if (!s.length) return; i.photos = [...(i.photos || []), ...s.map(photoMeta)]; await store.save({ kase: k, item: i, photos: s, action: 'edited', by: me(), detail: { photosAdded: s.map(p => p.sha256) } }); route(); });
  $('#wd').onclick = named(async () => {
    const r = await ask(L('Vastlegging intrekken?', 'Withdraw this record?'), L('De vastlegging blijft zichtbaar in het dossier, doorgestreept en met uw reden.', 'The record stays visible in the file, struck through and with your reason.'), L('Intrekken', 'Withdraw'), { danger: true, input: L('Reden', 'Reason'), required: true });
    if (!r?.text.trim()) return; i.withdrawn = { ts: new Date().toISOString(), reason: r.text.trim(), by: me() }; await store.save({ kase: k, item: i, action: 'withdrawn', by: me() }); route();
  });
}

// Ticking steps later works on a copy; nothing changes until it is saved.
function editProtocol(o, cat) {
  const st = { use: o.protocol ? { ...structuredClone(o.protocol), keep: true } : null };
  return new Promise(ok => {
    const d = document.createElement('dialog'); d.className = 'sheet'; d.innerHTML = `<form method="dialog"><h2>${L('Protocol', 'Protocol')}</h2><div id="pb"></div><div class="row"><button type="button" class="btn ghost" data-v="">${L('Annuleren', 'Cancel')}</button><button type="button" class="btn" data-v="1">${L('Bewaren', 'Save')}</button></div></form>`;
    document.body.append(d); d.showModal(); protocolBlock($('#pb', d), st, cat, () => form.dirty = true).catch(fail); d.setAttribute('aria-label', L('Protocol', 'Protocol'));
    const end = v => { removeEventListener('leave', no); form.dirty = false; d.close(); d.remove(); ok(v); }, no = () => end(false), leave = async () => { if (!form.dirty || await sureToLeave()) no(); }; addEventListener('leave', no); d.addEventListener('close', no); d.oncancel = e => { e.preventDefault(); leave(); };
    $$('[data-v]', d).forEach(b => b.onclick = guard(async () => { if (!b.dataset.v) return leave(); if (!st.use || !await protocolOk(st.use)) return st.use ? 0 : no(); o.protocol = finishUse(st.use, me()); end(true); }));
  });
}
// The recording is never changed; the text is stored next to it, and reports use it only after the review.
async function transcriptSheet(k, i, n) {
  const m = i.media[n], old = m.transcript, url = await canvasUrl(m); let auto = !!old?.auto;
  const r = await sheet(`<h2>${L('Transcriptie', 'Transcript')}</h2>${player(m, url)}<label class="fld"><span>${L('Gesproken taal', 'Spoken language')}</span><select name="lg">${Object.entries(LANGS).map(([c, x]) => `<option value="${c}" ${(old?.lang || lang()) === c ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <button type="button" class="btn ghost wide" id="stt">${icon('mic')}${L('Automatisch uitschrijven', 'Transcribe automatically')}</button>${sttReady() ? '' : `<p class="hint">${L('Eerst eenmalig te downloaden bij Instellingen. Zelf typen kan altijd.', 'Needs a one-time download in Settings. You can always type it yourself.')}</p>`}
    <label class="fld"><span>${L('Tekst', 'Text')}</span><textarea name="text" rows="8">${esc(old?.text)}</textarea></label><label class="tick"><input type="checkbox" name="ok" ${old?.reviewed ? 'checked' : ''}><span>${L('Ik heb de opname beluisterd en de tekst klopt.', 'I have listened to the recording and the text is correct.')}</span></label>
    <div class="row"><button class="btn ghost" value="">${L('Annuleren', 'Cancel')}</button><button class="btn" value="ok">${L('Bewaren', 'Save')}</button></div>`, d => {
    // Changed text has to be confirmed again.
    $('[name=text]', d).oninput = () => { $('[name=ok]', d).checked = false; };
    $('#stt', d).onclick = guard(async () => {
      if (!sttReady()) return toast(L('Download eerst de spraakherkenning bij Instellingen.', 'Download speech recognition in Settings first.'), true);
      const b = $('#stt', d), t = b.innerHTML; b.disabled = true; b.textContent = L('Bezig met uitschrijven…', 'Transcribing…');
      try { const s = await transcribe(await store.getBlob(m.id), $('[name=lg]', d).value); if (!d.isConnected) return; if (!s) return toast(L('Geen spraak herkend.', 'No speech recognised.'), true); const f = $('[name=text]', d); f.value = f.value.trim() ? f.value.trim() + '\n' + s : s; auto = true; $('[name=ok]', d).checked = false; } finally { b.disabled = false; b.innerHTML = t; }
    });
  });
  if (!r) return; const text = r.data.text.trim(); if (!text && !old) return;
  if (text) m.transcript = { text, reviewed: !!r.data.ok, by: me(), ts: new Date().toISOString(), lang: r.data.lg, auto }; else delete m.transcript;
  await store.save({ kase: k, item: i, action: 'transcript', by: me(), detail: { before: old?.text ?? '', reviewed: !!m.transcript?.reviewed } }); route();
}

// ---------- file ----------
async function fileTab(k) {
  const items = await store.getItems(k.id), log = await store.getLog(k.id), check = await store.verify(k.id);
  app.innerHTML = caseHead(k) + `<main class="wrap"><p class="kicker">${L('Dossier', 'File')}</p>
    <dl>${[[L('Onderzoeker', 'Investigator'), k.by], [L('Gebied', 'Area'), k.area || '–'], [L('Geopend', 'Opened'), when(k.createdAt)], [L('Vastleggingen', 'Records'), items.length], [L('Foto’s', 'Photos'), check.photos], [L('Geluid en video', 'Sound and video'), check.media], ...(k.protocol ? protocolFacts(k.protocol) : [])].map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>${k.note ? `<p class="pre">${esc(k.note)}</p>` : ''}
    ${k.closed ? '' : `<button class="btn ghost wide" id="ec">${L('Zaakgegevens aanpassen', 'Edit case details')}</button>`}${k.closed ? '' : `<button class="btn ghost wide" id="cp">${L('Protocol voor de hele zaak', 'Protocol for the whole case')}</button>`}<a class="btn wide" href="${href(k, 'report')}">${L('Verslag schrijven (Word)', 'Write report (Word)')}</a><button class="btn wide" data-x="pdf">${L('Rapport als PDF', 'Report as PDF')}</button><button class="btn wide" data-x="zip">${L('Hele zaak als ZIP', 'Whole case as ZIP')}</button><button class="btn ghost wide" id="rp">${L('Rapport bekijken', 'View report')}</button>
    <p class="hint">${L('De ZIP bevat rapport, originele foto’s, tabel (CSV), kaart (GeoJSON) en routes (GPX). Bewaar hem ook als reservekopie: de zaak staat alleen op dit toestel. In de PDF zijn foto’s verkleind.', 'The ZIP holds the report, original photos, table (CSV), map (GeoJSON) and tracks (GPX). Keep it as a backup too: the case exists only on this device. Photos in the PDF are reduced in size.')}</p>
    <section class="check ${check.ok ? 'ok' : 'bad'}"><b>${check.ok ? L('Logboek klopt', 'Log is intact') : L('Logboek klopt niet', 'Log does not match')}</b><p>${esc(checkText(check))}</p><small class="mono">${L('Zegel', 'Seal')} ${esc(check.seal)}</small></section>
    <details><summary>${L('Logboek', 'Activity log')} (${log.length})</summary><ol class="log">${[...log].reverse().map(e => `<li><span>${when(e.ts)}</span> ${esc(actionName(e.action))}${e.no ? ' #' + esc(e.no) : ''} · ${esc(e.by)}</li>`).join('')}</ol></details>
    <div class="row wrapr end2"><button class="btn ghost" id="cl">${k.closed ? L('Zaak heropenen', 'Reopen case') : L('Zaak sluiten', 'Close case')}</button><button class="btn ghost danger-t" id="rm">${L('Verwijderen', 'Delete')}</button></div></main>` + nav(k, 'file');
  wireCase(k);
  $$('[data-x]').forEach(b => b.onclick = guard(async () => { b.disabled = true; try { await exportCase(k, b.dataset.x); } finally { b.disabled = false; } }));
  if ($('#cp')) $('#cp').onclick = named(async () => { const before = { protocol: k.protocol ?? null }; if (await editProtocol(k, '*')) { await store.save({ kase: k, action: 'case edited', by: me(), detail: { before } }); route(); } });
  if ($('#ec')) $('#ec').onclick = () => editCase(k);
  $('#rp').onclick = guard(async () => {
    const urls = new Map(); for (const i of items) for (const p of i.photos || []) { const b = await store.getBlob(p.id); urls.set(p.id, b ? URL.createObjectURL(b) : ''); }
    const d = document.createElement('dialog'); d.className = 'full rep'; d.innerHTML = `<div class="repbar"><button class="btn ghost light" data-c>${L('Sluiten', 'Close')}</button><button class="btn gold" data-p>${L('Afdrukken', 'Print')}</button></div><iframe sandbox="allow-same-origin allow-modals" title="${L('Rapport', 'Report')}"></iframe>`;
    const f = $('iframe', d); f.srcdoc = await report(k, items, log, check, (i, n, p) => urls.get(p.id)); document.body.append(d); d.showModal(); if (mapWarning) toast(mapWarning, true);
    const end = () => { removeEventListener('leave', end); urls.forEach(u => URL.revokeObjectURL(u)); d.close(); d.remove(); }; addEventListener('leave', end); d.addEventListener('close', end);
    d.oncancel = e => { e.preventDefault(); end(); }; $('[data-c]', d).onclick = end; $('[data-p]', d).onclick = () => f.contentWindow.print();
  });
  $('#cl').onclick = guard(() => toggleClosed(k)); $('#rm').onclick = guard(() => deleteCase(k));
}
function download(file) { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }

// ---------- install ----------
// Android and desktop browsers hand over their install prompt; iPhones only allow it by hand.
let installPrompt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('appinstalled', () => { installPrompt = null; toast(L('App is geïnstalleerd', 'App is installed')); });
async function installApp() {
  if (installPrompt) { const p = installPrompt; installPrompt = null; await p.prompt(); return; } // a prompt works only once
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  await sheet(`<h2>${L('App installeren', 'Install app')}</h2><p>${ios ? L('Tik op de deelknop van de browser en kies “Zet op beginscherm”. Zaken uit de browser gaan niet mee naar de app: exporteer ze eerst.', 'Tap the browser’s share button and choose “Add to Home Screen”. Cases made in the browser do not move to the app: export them first.') : L('Open het menu van de browser en kies “App installeren” of “Toevoegen aan startscherm”.', 'Open the browser menu and choose “Install app” or “Add to Home screen”.')}</p><div class="row"><button class="btn" value="ok">${L('Sluiten', 'Close')}</button></div>`);
}

// ---------- settings ----------
async function settingsPage() {
  const est = await navigator.storage?.estimate?.() || {}, kept = await navigator.storage?.persisted?.(), ready = !!(await navigator.serviceWorker?.getRegistration())?.active, tiles = await caches.open('df-tiles').then(c => c.keys()).then(x => x.length, () => 0);
  app.innerHTML = header({ back: '#/', over: 'Dikaris Field', title: L('Instellingen', 'Settings') }) + `<main class="wrap"><form id="f">
    <label class="fld"><span>${L('Uw naam (komt bij elke vastlegging)', 'Your name (added to every record)')}</span><input name="name" value="${esc(me())}" autocomplete="name"></label>
    <label class="fld"><span>${L('Taal', 'Language')}</span><select name="lang">${Object.entries(LANGS).map(([c, n]) => `<option value="${c}" ${lang() === c ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="fld"><span>${L('GPS-metingen per positie (meer is trager)', 'GPS readings per position (more is slower)')}</span><select name="readings">${READINGS.map(n => `<option ${n === (settings.readings || 5) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="fld"><span>${L('Magnetische declinatie (graden, oost is plus)', 'Magnetic declination (degrees, east is plus)')}</span><input name="decl" inputmode="decimal" value="${esc(settings.decl || 0)}"></label>
    <p class="hint">${L('Telefoons wijzen naar het magnetische noorden. Vul de declinatie van uw gebied in om richtingen naar het ware noorden om te rekenen. Laat 0 staan als u die niet kent.', 'Phones point to magnetic north. Enter the declination for your area to convert bearings to true north. Leave it at 0 if you do not know it.')}</p>
    ${['markerColor', 'trackColor'].map((f, n) => `<fieldset class="chips sw"><legend>${n ? L('Kleur van routes op de kaart', 'Colour of tracks on the map') : L('Kleur van sporen op de kaart', 'Colour of evidence markers on the map')}</legend>${Object.keys(COLORS).map(c => `<label><input type="radio" name="${f}" value="${c}" ${(settings[f] || (n ? 'magenta' : 'gold')) === c ? 'checked' : ''}><span><i style="background:${COLORS[c]}"></i>${colorName(c)}</span></label>`).join('')}</fieldset>`).join('')}
    <button class="btn wide">${L('Bewaren', 'Save')}</button></form>
    <p class="kicker">${L('Organisatie', 'Organisation')}</p><a class="btn ghost wide" href="#/org">${L('Land, spoornummers en verslagmodellen', 'Country, evidence IDs and report templates')}</a><a class="btn ghost wide" href="#/library">${L('Protocollen', 'Protocols')}</a>
    <div id="extra"></div><p class="kicker">${L('Dit toestel', 'This device')}</p>
    <dl><dt>${L('Offline gebruik', 'Offline use')}</dt><dd>${ready ? L('Klaar', 'Ready') : L('Nog niet klaar: open de app één keer met internet', 'Not ready: open the app once with a connection')}</dd><dt>${L('Opslag', 'Storage')}</dt><dd>${num((est.usage || 0) / 1e6, 1)} MB ${L('gebruikt', 'used')}</dd><dt>${L('Bewaarzekerheid', 'Protection')}</dt><dd>${kept ? L('Browser ruimt niets zelf op', 'Browser will not clear data by itself') : L('Browser kan data opruimen. Installeer de app op het beginscherm en exporteer vaak.', 'Browser may clear data. Install the app on the home screen and export often.')}</dd><dt>${L('Kaartdelen', 'Map tiles')}</dt><dd>${num(tiles)}</dd></dl>
    ${tiles ? `<button class="btn ghost" id="ct">${L('Kaartdelen wissen', 'Clear map tiles')}</button>` : ''}
    ${installed() ? `<p class="hint">${L('App is geïnstalleerd', 'App is installed')}</p>` : `<button class="btn gold wide" id="inst">${L('App installeren', 'Install app')}</button>`}</main>` + homeNav('settings');
  pages.deviceSettings($('#extra'), ctx).catch(fail);
  if ($('#inst')) $('#inst').onclick = guard(installApp);
  wireCase(null, false); watchDirty($('#f'));
  $('#f').onsubmit = async e => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)), v = parseNum(d.decl || 0); if (!(Math.abs(v) <= 180)) return toast(L('Declinatie moet een getal zijn.', 'Declination must be a number.'), true); settings.name = d.name.trim(); settings.lang = d.lang; settings.decl = v; settings.readings = +d.readings; settings.markerColor = d.markerColor; settings.trackColor = d.trackColor; applyColors(); await loadLang(); form.dirty = false; toast(L('Bewaard', 'Saved')); go('#/'); };
  if ($('#ct')) $('#ct').onclick = async () => { await caches.delete('df-tiles'); route(); };
}

// ---------- router ----------
let asking = false;
async function route() {
  const h = location.hash || '#/';
  if (form.dirty && !skipGuard && h !== current) {
    history.replaceState(null, '', current); if (asking) return; asking = true;
    const yes = await sureToLeave(); asking = false; if (yes) { form.dirty = false; go(h); } return;
  }
  skipGuard = false; form.dirty = false; current = h; const my = ++seq; dispatchEvent(new Event('leave'));
  cleanups.forEach(f => f()); cleanups = [];
  const [, a, id, tab, x] = h.split('/');
  try {
    if (a === 'c') {
      const k = await store.getCase(id); if (my !== seq) return; if (!k) return go('#/');
      if (tab === 'items' || tab === 'map') await caseTabs(k, tab); else if (tab === 'compass') compassTab(k); else if (tab === 'file') await fileTab(k); else if (tab === 'edit' && !k.closed) caseForm(k);
      else if (tab === 'new' && !k.closed) await newItem(k, x); else if (tab === 'i') await detail(k, x); else if (tab === 'report') await pages.reportPage(k, ctx); else return go(href(k, 'map'));
    } else if (a === 'new') caseForm(); else if (a === 'map') await worldMap(); else if (a === 'compass') compassTab(null); else if (a === 'settings') await settingsPage(); else if (a === 'library') await pages.libraryPage(ctx, id); else if (a === 'org') await pages.orgPage(ctx, id); else await home();
  } catch (e) { fail(e); }
  scrollTo(0, 0);
}
const ctx = { app, header, homeNav, caseHead, nav, wireCase, go, route, href, guard, fail, submitter, watchDirty, deliver, me, onLeave, busy: () => form.dirty || !!$('dialog') || !!tracker.state, clean: () => { form.dirty = false; }, haveName, tracking: () => !!tracker.state, touch: () => { form.dirty = true; }, seq: () => seq };
addEventListener('hashchange', () => pages.locked() || route());
addEventListener('beforeunload', e => { if (form.dirty) e.preventDefault(); });
applyColors(); await loadLang(); await pages.lockScreen(ctx); await tracker.load(); tracker.resume(); route();
if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller; let fresh = false;
  // A new version is ready: load it, but never while someone is in the middle of something.
  const swap = () => { if (fresh && !form.dirty && !$('dialog') && (location.hash || '#/') === '#/') location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { fresh = true; swap(); } }); addEventListener('hashchange', swap);
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline mode unavailable', e));
}
