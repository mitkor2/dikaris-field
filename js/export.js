import { esc, L, coord, when, dist, gpsDist, degs, cardinal, num, lang } from './ui.js';
import { toRD, pathLength } from './geo.js';
import { followedName } from './protocol.js';
import { mmss } from './media.js';
import { makeZip, readZip } from './zip.js';
import { sitePlan } from './plan.js';
import * as store from './store.js';
import { measureName, TYPES, CATS, typeName, catName, actionName, describeProblems } from './labels.js';

export const LOGO = async light => { const t = await (await fetch('assets/logo.svg')).text(); return light ? t.replaceAll('#EDEDE8', '#0D1D2C') : t; };
const pad = n => String(n).padStart(3, '0');
const ext = m => ({ 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' })[m] || 'jpg';
const mext = m => ({ 'audio/webm': 'weba', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/mp4': 'mp4', 'video/3gpp': '3gp' })[m] || (/^audio/.test(m) ? 'm4a' : 'mp4');
export const mediaName = (i, k, m) => `media/${pad(i.no)}-${k + 1}.${mext(m.mime)}`;
export const mediaLabel = (i, k, m) => `${m.kind === 'audio' ? L('Spraaknotitie', 'Voice note') : L('Video', 'Video')} ${i.no}-${k + 1}${m.dur ? ` (${mmss(m.dur)})` : ''}`;
export const photoName = (i, k, p) => `photos/${pad(i.no)}-${k + 1}.${ext(p.mime)}`;

export function geojson(kase, items) {
  const f = [];
  for (const i of items) {
    const base = { no: i.no, code: i.code || null, type: i.type, category: i.cat ?? null, title: i.title || null, note: i.note || null, seal: i.seal || null, recordedAt: i.createdAt, by: i.by || null, withdrawn: !!i.withdrawn };
    if (i.pos) f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [i.pos.lon, i.pos.lat] }, properties: { ...base, accuracy_m: i.pos.acc, source: i.pos.src, altitude_m: i.pos.alt ?? null, heading_true: i.heading?.true ?? null, heading_magnetic: i.heading?.mag ?? null } });
    if (i.dist?.a) f.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [i.dist.a, i.dist.b].map(p => [p.lon, p.lat]) }, properties: { ...base, distance_m: i.dist.m, uncertainty_m: i.dist.err, method: i.dist.method } });
    if (i.pts?.length > 1) f.push({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: segments(i.pts).filter(s => s.length > 1).map(s => s.map(p => [p.lon, p.lat])) }, properties: { ...base, length_m: pathLength(i.pts) } });
  }
  return { type: 'FeatureCollection', name: kase.ref, features: f };
}
export const segments = pts => pts.reduce((s, p) => { if (!s.length || p.g) s.push([]); s.at(-1).push(p); return s; }, []);

// Cells that a spreadsheet would run as a formula get a leading apostrophe.
const cell = v => { let s = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; };
export function csv(items) {
  const rows = [['no', 'code', 'type', 'category', 'title', 'note', 'seal', 'latitude', 'longitude', 'accuracy_m', 'position_source', 'rd_x', 'rd_y', 'heading_true', 'distance_m', 'uncertainty_m', 'method', 'photos', 'recorded_at', 'by', 'withdrawn', 'linked_to', 'handling', 'protocol', 'protocol_version', 'protocol_followed', 'protocol_deviation', 'protocol_alternative', 'media', 'measurements']];
  for (const i of items) {
    const p = i.pos, rd = p && toRD(p);
    rows.push([i.no, i.code, i.type, i.cat, i.title, i.note, i.seal, p?.lat, p?.lon, p?.acc, p?.src, rd?.x.toFixed(1), rd?.y.toFixed(1), i.heading?.true, i.dist?.m ?? (i.pts ? pathLength(i.pts) : null), i.dist?.err, i.dist?.method, (i.photos || []).map((x, k) => photoName(i, k, x)).join(' '), i.createdAt, i.by, i.withdrawn ? i.withdrawn.reason : '', items.find(o => o.id === i.link)?.no, i.method, i.protocol?.id, i.protocol?.version, i.protocol?.followed, i.protocol?.deviation, i.protocol?.alternative, (i.media || []).map((x, k) => mediaName(i, k, x)).join(' '), (i.dist?.ms || []).map(m => `${m.label}=${m.m}`).join(' ')]);
  }
  return '\uFEFF' + rows.map(r => r.map(cell).join(';')).join('\r\n');
}
export function gpx(kase, items) {
  const t = p => `lat="${p.lat}" lon="${p.lon}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Dikaris Field" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    items.filter(i => i.pos && !i.withdrawn).map(i => `<wpt ${t(i.pos)}><time>${i.createdAt}</time><name>${i.no} ${esc(i.title)}</name><desc>${esc(i.note)}</desc></wpt>`).join('\n') +
    items.filter(i => i.pts && !i.withdrawn).map(i => `<trk><name>${i.no} ${esc(i.title)}</name>${segments(i.pts).map(s => `<trkseg>${s.map(p => `<trkpt ${t(p)}><time>${p.ts}</time></trkpt>`).join('')}</trkseg>`).join('')}</trk>`).join('\n') + '\n</gpx>';
}

export const mediaPos = p => coord(p) + (p.acc != null ? ` ±${num(p.acc)} m` : '') + (p.src === 'file' ? ` (${posSrc('file')})` : '');
const posSrc = s => ({ gps: 'GPS', 'gps-avg': L('GPS, gemiddeld', 'GPS, averaged'), map: L('op kaart geplaatst', 'placed on map'), file: L('uit het videobestand', 'from the video file') })[s] || s;
export const method = m => ({ gps: L('GPS-posities', 'GPS positions'), photo: L('Foto met referentiemaat', 'Photo with reference scale'), manual: L('Gemeten met laser of meetlint', 'Measured with laser or tape'), ar: L('Camerameting (AR), indicatief', 'Camera measurement (AR), indicative'), arapp: L('Meet-app van de telefoon (AR), indicatief', 'Measure app on the phone (AR), indicative') })[m] || m;
export const sizeText = m => dist(m.m) + (m.err != null ? ` ± ${dist(m.err)}` : '');
export const custodyText = c => `${when(c.ts)} · ${c.from} → ${c.to}${c.place ? ' · ' + c.place : ''}${c.reason ? ' · ' + c.reason : ''}`;
// Everything known about a record, as label and text. Used on screen and in every report.
export function facts(i, items = []) {
  const p = i.pos, rd = p && toRD(p), h = i.heading, r = [];
  if (i.code) r.push([L('Spoornummer', 'Evidence ID'), i.code]);
  if (i.link) { const o = items.find(x => x.id === i.link); if (o) r.push([L('Hoort bij', 'Belongs to'), `${o.no}${o.code ? ` · ${o.code}` : ''}${o.title || o.cat ? ' · ' + (o.title || catName(o.cat)) : ''}`]); }
  if (i.cat) r.push([L('Categorie', 'Category'), catName(i.cat)]);
  if (i.seal) r.push([L('Zegelnummer', 'Seal number'), i.seal]);
  if (p) r.push([L('Positie (WGS84)', 'Position (WGS84)'), coord(p)], [L('Nauwkeurigheid', 'Accuracy'), `${p.acc == null ? L('onbekend', 'unknown') : '±' + num(p.acc, 1) + ' m'} · ${posSrc(p.src)}${p.n ? ` (${p.n}×)` : ''}`]);
  else if (!i.dist && !i.pts) r.push([L('Positie', 'Position'), L('niet vastgelegd', 'not recorded')]);
  if (rd) r.push(['RD New', `${num(rd.x)} / ${num(rd.y)}`]);
  if (h) r.push([L('Richting', 'Bearing'), `${degs(h.true)} ${cardinal(h.true)} · ${h.decl ? `${L('magnetisch', 'magnetic')} ${degs(h.mag)}, ${L('declinatie', 'declination')} ${num(h.decl, 1)}°` : L('magnetisch', 'magnetic')}${h.src === 'manual' ? ' · ' + L('ingevoerd', 'typed in') : ''}`]);
  if (i.dist) {
    const g = i.dist.method === 'gps', f = g ? gpsDist : dist;
    if (i.dist.ms) for (const m of i.dist.ms) r.push([measureName(m.label), sizeText(m)]);
    else r.push([L('Afstand', 'Distance'), f(i.dist.m) + (i.dist.err != null ? ` ± ${f(i.dist.err)}` : '')]);
    r.push([L('Methode', 'Method'), method(i.dist.method)]);
    if (i.dist.bearing != null) r.push([L('Richting A → B', 'Bearing A → B'), `${degs(i.dist.bearing)} ${cardinal(i.dist.bearing)} (${L('ware noorden', 'true north')})`]);
    if (i.dist.ref) r.push([L('Referentiemaat', 'Reference length'), dist(i.dist.ref)], ...(i.dist.from ? [[L('Foto', 'Photo'), L('uit vastlegging {n}', 'from record {n}', { n: i.dist.from })]] : []));
    if (i.dist.a) r.push(['A', `${i.dist.a.label || ''} ${coord(i.dist.a)}`], ['B', `${i.dist.b.label || ''} ${coord(i.dist.b)}`]);
  }
  if (i.pts) r.push([L('Lengte', 'Length'), gpsDist(pathLength(i.pts))], [L('Punten', 'Points'), i.pts.length], [L('Periode', 'Period'), `${when(i.pts[0].ts)} – ${when(i.pts.at(-1).ts)}`]);
  r.push([L('Vastgelegd', 'Recorded'), when(i.createdAt) + (i.by ? ' · ' + i.by : '')]);
  if (i.method) r.push([L('Wijze van veiligstellen en verpakken', 'Collection and packaging'), i.method]);
  if (i.protocol) r.push(...protocolFacts(i.protocol));
  for (const c of i.custody || []) r.push([L('Overdracht', 'Handover'), custodyText(c)]);
  (i.media || []).forEach((m, k) => r.push([mediaLabel(i, k, m), `${mediaName(i, k, m)} · ${when(m.ts)}${m.src === 'upload' ? ` · ${L('bestaand bestand', 'existing file')}${m.fileDate ? `, ${L('datum van het bestand', 'file date')} ${when(m.fileDate)}` : ''}` : ''}${m.pos ? ` · ${mediaPos(m.pos)}` : ''}`], ...(m.transcript?.reviewed ? [[L('Transcriptie', 'Transcript'), m.transcript.text]] : m.transcript ? [[L('Transcriptie', 'Transcript'), L('nog niet gecontroleerd', 'not reviewed yet')]] : [])));
  return r;
}
export function protocolFacts(u) {
  const r = [[L('Protocol', 'Protocol'), `${u.name} · ${u.id} · v${u.version}`], [L('Protocol gevolgd', 'Protocol followed'), followedName(u.followed) + (u.by ? ` · ${u.by}, ${when(u.ts)}` : '')], [L('Afgevinkte stappen', 'Steps completed'), stepsText(u)]];
  if (u.followed && u.followed !== 'yes') r.push([L('Reden van afwijking', 'Reason for deviation'), u.deviation || L('niet ingevuld', 'not given')], [L('Alternatieve werkwijze', 'Alternative procedure'), u.alternative || L('niet ingevuld', 'not given')]);
  return r;
}
export const stepsText = u => { const d = u.steps.map((s, n) => s.done ? n + 1 : 0).filter(Boolean); return `${d.length} / ${u.steps.length}${d.length ? ` (${d.join(', ')})` : ''}`; };
export const REPORT_PARTS = { summary: () => L('Samenvatting', 'Summary'), findings: () => L('Bevindingen', 'Findings'), interpretation: () => L('Interpretatie', 'Interpretation'), conclusions: () => L('Conclusies', 'Conclusions'), remarks: () => L('Overige opmerkingen', 'Other remarks') };
export const checkText = c => c.ok ? L('Controle geslaagd. Alles komt overeen met de vingerafdruk. Logregels: {e}, foto’s: {p}, opnamen: {m}.', 'Check passed. Everything matches its fingerprint. Log entries: {e}, photos: {p}, recordings: {m}.', { e: c.entries, p: c.photos, m: c.media }) : L('Controle NIET geslaagd: {p}', 'Check FAILED: {p}', { p: describeProblems(c.problems) });
export const fileName = (kase, ext) => `${(kase.ref || 'case').replace(/[^\p{L}\p{N}_.-]+/gu, '-')}_${new Date().toISOString().slice(0, 10)}.${ext}`;
export async function report(kase, items, log, check, src) {
  const plan = await sitePlan(items), dl = r => `<dl>${r.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  return `<!doctype html><html lang="${lang()}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(kase.ref)}</title><style>
  @font-face{font-family:"JUST Sans";src:url(assets/just-sans-400.woff2)}@font-face{font-family:"JUST Sans";font-weight:600;src:url(assets/just-sans-600.woff2)}
  body{font:15px/1.5 "JUST Sans","Helvetica Neue",Arial,sans-serif;color:#0D1D2C;background:#fff;margin:0 auto;max-width:820px;padding:32px 28px 60px;overflow-wrap:anywhere}
  .logo svg{height:26px}header{border-bottom:2px solid #E8B625;padding-bottom:20px;margin-bottom:24px}h1{font-weight:400;font-size:30px;line-height:1.2;margin:28px 0 4px}h2{font-size:20px;font-weight:600;margin:36px 0 10px}h3{font-size:17px;margin:0 0 6px}
  dl{display:grid;grid-template-columns:minmax(110px,170px) 1fr;gap:2px 16px;margin:8px 0}dt{color:#3E4A59}dd{margin:0}.item{border-top:1px solid #C9CCC4;padding:18px 0;break-inside:avoid}.no{display:inline-block;background:#E8B625;min-width:26px;text-align:center;margin-right:10px;padding:1px 3px}
  .off{color:#6B7480}.off h3{text-decoration:line-through}.plan{width:100%;border:1px solid #C9CCC4;background:#F6F6F2;font-size:12px}figure{margin:12px 0;break-inside:avoid}img{max-width:100%;max-height:130mm}figcaption,.small{font-size:12px;color:#3E4A59}table{border-collapse:collapse;width:100%;font-size:12px}td,th{text-align:left;padding:3px 8px 3px 0;border-bottom:1px solid #EDEDE8;vertical-align:top}.pre{white-space:pre-wrap;margin:8px 0}</style>
  <header><div class="logo">${await LOGO(true)}</div><h1>${esc(kase.title)}</h1><div>${L('Veldrapport', 'Field report')} · ${esc(kase.ref)}</div></header>
  ${kase.demo ? `<p><b>${L('VOORBEELDZAAK: verzonnen gegevens', 'EXAMPLE CASE: made-up data')}</b></p>` : ''}
  ${dl([[L('Onderzoeker', 'Investigator'), kase.by], [L('Gebied', 'Area'), kase.area || '–'], [L('Geopend', 'Opened'), when(kase.createdAt)], [L('Status', 'Status'), kase.closed ? `${L('Gesloten', 'Closed')} ${when(kase.closed)}` : L('Open', 'Open')], [L('Vastleggingen', 'Records'), items.length]])}
  ${kase.note ? `<p class="pre">${esc(kase.note)}</p>` : ''}${plan ? `<h2>${L('Situatieschets', 'Site plan')}</h2>${plan}` : ''}
  ${kase.protocol ? `<h2>${L('Protocol voor de hele zaak', 'Protocol for the whole case')}</h2>${dl(protocolFacts(kase.protocol))}` : ''}
  ${Object.keys(REPORT_PARTS).filter(p => kase.report?.[p]).map(p => `<h2>${REPORT_PARTS[p]()}</h2><p class="pre">${esc(kase.report[p])}</p>`).join('')}
  <h2>${L('Vastleggingen', 'Records')}</h2>
  ${items.map(i => `<section class="item ${i.withdrawn ? 'off' : ''}"><h3><span class="no">${i.no}</span>${esc(i.title || (i.cat ? catName(i.cat) : typeName(i.type)))}</h3>${i.withdrawn ? `<p>${L('Ingetrokken', 'Withdrawn')} ${when(i.withdrawn.ts)}: ${esc(i.withdrawn.reason)}</p>` : ''}
    ${i.note ? `<p class="pre">${esc(i.note)}</p>` : ''}${dl(facts(i, items))}
    ${(i.photos || []).map((p, k) => `<figure><img src="${esc(src(i, k, p))}" alt=""><figcaption>${L('Foto', 'Photo')} ${i.no}-${k + 1} · ${when(p.ts)}${p.pos ? ` · ${coord(p.pos)} ±${num(p.pos.acc)} m` : ''}${p.heading ? ` · ${degs(p.heading.true)} ${cardinal(p.heading.true)}` : ''}<br>SHA-256 ${p.sha256}</figcaption></figure>`).join('')}${(i.media || []).map((m, k) => `<p class="small">${mediaLabel(i, k, m)} · SHA-256 ${esc(m.sha256)}</p>`).join('')}</section>`).join('')}
  <h2>${L('Logboek', 'Activity log')}</h2><p class="small">${check.ok ? esc(checkText(check)) : `<b>${esc(checkText(check))}</b>`}<br>${L('Zegel', 'Seal')}: ${check.seal}</p>
  <table><tr><th>#</th><th>${L('Tijd', 'Time')}</th><th>${L('Handeling', 'Action')}</th><th>${L('Door', 'By')}</th></tr>${log.map(e => `<tr><td>${e.seq}</td><td>${when(e.ts)}</td><td>${esc(actionName(e.action))}${e.no ? ' #' + e.no : ''}</td><td>${esc(e.by)}</td></tr>`).join('')}</table></html>`;
}

export async function buildZip(kase, items, log) {
  const check = await store.verify(kase.id), files = [], add = (name, data) => files.push({ name, data });
  add('report.html', (await report(kase, items, log, check, photoName)).replace(/@font-face\{[^}]*\}/g, ''));
  add('case.json', JSON.stringify({ format: 'dikaris-field/1', exportedAt: new Date().toISOString(), case: kase, items, log }, null, 1));
  add('records.csv', csv(items)); add('map.geojson', JSON.stringify(geojson(kase, items), null, 1)); add('tracks.gpx', gpx(kase, items));
  for (const i of items) for (const [k, p] of (i.photos || []).entries()) { const b = await store.getBlob(p.id); if (b) add(photoName(i, k, p), b); }
  for (const i of items) for (const [k, p] of (i.media || []).entries()) { const b = await store.getBlob(p.id); if (b) add(mediaName(i, k, p), b); }
  const sums = []; for (const f of files) sums.push(`${await store.sha256(f.data)}  ${f.name}`);
  add('SHA256SUMS.txt', sums.join('\n') + '\n');
  return { blob: await makeZip(files), check, name: fileName(kase, 'zip') };
}
const str = (v, n = 20000) => v == null || (typeof v === 'string' && v.length <= n), arr = v => v == null || Array.isArray(v);
const goodMore = i => str(i.code, 200) && str(i.method) && (i.link == null || /^[\w-]{1,64}$/.test(i.link))
  && arr(i.media) && (i.media || []).every(m => ['audio', 'video'].includes(m.kind) && /^[\w-]{1,64}$/.test(m.id) && /^[0-9a-f]{64}$/.test(m.sha256) && /^(audio|video)\/[\w.+-]+$/.test(m.mime) && (m.dur == null || Number.isFinite(m.dur)) && (m.pos == null || (Number.isFinite(m.pos.lat) && Number.isFinite(m.pos.lon))) && (!m.transcript || str(m.transcript.text, 1e6)))
  && arr(i.custody) && (i.custody || []).every(c => str(c.from) && str(c.to) && str(c.place) && str(c.reason) && str(c.ts, 40))
  && (!i.protocol || (str(i.protocol.id, 100) && str(i.protocol.version, 40) && str(i.protocol.name, 400) && ['', 'yes', 'partly', 'no'].includes(i.protocol.followed) && str(i.protocol.deviation) && str(i.protocol.alternative) && Array.isArray(i.protocol.steps) && i.protocol.steps.every(s => str(s.t))))
  && arr(i.dist?.ms) && (i.dist?.ms || []).every(m => Number.isFinite(m.m) && str(m.label, 40) && (m.err == null || Number.isFinite(m.err)));
export function checkCase(d) {
  if (d?.format !== 'dikaris-field/1' || !d.case?.id || !Array.isArray(d.items) || !Array.isArray(d.log)) throw new Error(L('Onbekende exportversie.', 'Unknown export version.'));
  // An export may come from anyone: check the fields that end up in links, names and markup.
  const id = v => typeof v === 'string' && /^[\w-]{1,64}$/.test(v), pt = p => p == null || (Number.isFinite(p.lat) && Number.isFinite(p.lon) && (p.acc == null || Number.isFinite(p.acc))), hd = h => h == null || (Number.isFinite(h.true) && Number.isFinite(h.mag));
  const day = v => typeof v === 'string' && !Number.isNaN(Date.parse(v));
  const good = id(d.case.id) && day(d.case.createdAt) && day(d.case.updatedAt) && (d.case.rev == null || Number.isInteger(d.case.rev)) && [d.case.title, d.case.ref, d.case.area, d.case.by, d.case.note].every(v => str(v)) && (!d.case.report || Object.values(d.case.report).every(v => str(v, 1e6))) && goodMore({ protocol: d.case.protocol }) && id(d.items[0]?.id ?? 'x') && d.items.every(i => id(i.id) && Number.isInteger(i.no) && Object.hasOwn(TYPES, i.type) && (!i.cat || Object.hasOwn(CATS, i.cat)) && day(i.createdAt) && [i.title, i.note, i.seal, i.by].every(v => str(v, 1e6)) && pt(i.pos) && hd(i.heading) && pt(i.dist?.a) && pt(i.dist?.b) && (!i.dist || Number.isFinite(i.dist.m)) && (!i.pts || i.pts.length > 0 && i.pts.every(pt)) && (i.photos || []).every(p => id(p.id) && /^[0-9a-f]{64}$/.test(p.sha256) && pt(p.pos) && hd(p.heading)) && goodMore(i))
    && d.log.every(e => Number.isInteger(e.seq) && /^[0-9a-f]{64}$/.test(e.hash) && (e.no == null || Number.isInteger(e.no)));
  if (!good) throw new Error(L('De export bevat ongeldige gegevens.', 'The export contains invalid data.'));
}
export async function openZip(file) {
  const m = await readZip(file), txt = n => new TextDecoder().decode(m.get(n));
  if (!m.has('case.json')) throw new Error(L('Dit is geen export van Dikaris Field.', 'This is not a Dikaris Field export.'));
  const d = JSON.parse(txt('case.json')), blobs = [];
  checkCase(d);
  for (const i of d.items) for (const [k, p] of (i.photos || []).entries()) { const u = m.get(photoName(i, k, p)); if (u) blobs.push({ id: p.id, blob: new Blob([u], { type: /^image\/(jpeg|png|webp|heic|heif)$/.test(p.mime) ? p.mime : 'image/jpeg' }) }); }
  for (const i of d.items) for (const [k, p] of (i.media || []).entries()) { const u = m.get(mediaName(i, k, p)); if (u) blobs.push({ id: p.id, blob: new Blob([u], { type: p.mime }) }); }
  const check = await store.verify(d.case.id, { kase: d.case, items: d.items, log: d.log, blob: x => blobs.find(b => b.id === x)?.blob });
  return { kase: d.case, items: d.items, log: d.log, blobs, check };
}
