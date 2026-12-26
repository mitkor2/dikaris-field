// Report as a real PDF file, made on the device: works offline and in every language of the app.
import { L, coord, when, num, degs, cardinal } from './ui.js';
import { sitePlan } from './plan.js';
import { facts, protocolFacts, REPORT_PARTS, mediaLabel, LOGO, checkText, fileName } from './export.js';
import { typeName, catName, actionName } from './labels.js';
import * as store from './store.js';

const lib = () => window.jspdf ? Promise.resolve(window.jspdf.jsPDF) : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/jspdf.js'; s.onload = () => ok(window.jspdf.jsPDF); s.onerror = () => no(new Error('PDF')); document.head.append(s); });
const b64 = async u => { const a = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };
// The font holds Latin, Greek and Cyrillic. Anything else gets a visible replacement mark, not a silent gap.
let lost = false;
const clean = s => { const r = cleaned(s); if (r.includes('\uFFFD')) lost = true; return r; };
const cleaned = s => String(s ?? '').normalize('NFC').replace(/[\u202F\u2009\u00A0\t]/g, ' ').replace(/\r/g, '').replace(/→/g, '–').replace(/[^\n\u0020-\u024F\u0300-\u045F\u0490\u0491\u1E00-\u1EFF\u2010-\u2027\u2030\u2032\u2033\u2039\u203A\u20AC\u2116\u2122\u2212]/gu, '\uFFFD');

export async function drawn(svg, w, h, type = 'image/png') { // SVG -> picture
  const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await im.decode();
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h); return c.toDataURL(type, 0.9);
}
export async function shrunk(blob, max = 1500) {
  const b = await createImageBitmap(blob), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
  return { data: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
}

export async function buildPdf(kase, items, log) {
  const [JsPDF, reg, bold, check] = await Promise.all([lib(), b64('assets/noto-pdf-400.ttf'), b64('assets/noto-pdf-600.ttf'), store.verify(kase.id)]);
  lost = false; const d = new JsPDF({ unit: 'mm', format: 'a4', compress: true }), X = 18, W = 174, BOTTOM = 277; let y = 18;
  d.addFileToVFS('r.ttf', reg); d.addFont('r.ttf', 'Noto', 'normal'); d.addFileToVFS('b.ttf', bold); d.addFont('b.ttf', 'Noto', 'bold');
  d.setProperties({ title: clean(`${kase.ref} ${kase.title}`), creator: 'Dikaris Field' });
  const NAVY = [13, 29, 44], SLATE = [62, 74, 89], RED = [155, 44, 31];
  const need = h => { if (y + h > BOTTOM) { d.addPage(); y = 18; } };
  const font = (size, b, col = NAVY) => { d.setFont('Noto', b ? 'bold' : 'normal'); d.setFontSize(size); d.setTextColor(...col); };
  const wrap = (s, w) => d.splitTextToSize(clean(s), w);
  // Writes line by line, so long text can run on to the next page.
  const text = (s, { size = 10, b, col, x = X, w = W, gap = 1 } = {}) => { font(size, b, col); const lh = size * 0.48; for (const l of wrap(s, w)) { need(lh); font(size, b, col); d.text(l, x, y + size * 0.36); y += lh; } y += gap; };
  // Line by line, because a transcript or an explanation can be longer than a page.
  const pairs = rows => { for (const [a, v] of rows) { font(9); const l = wrap(a, 44), r = wrap(v, W - 48), n = Math.max(l.length, r.length); need(Math.min(n, 3) * 4.3); for (let q = 0; q < n; q++) { need(4.3); if (l[q]) { font(9, false, SLATE); d.text(l[q], X, y + 3.2); } if (r[q]) { font(9); d.text(r[q], X + 48, y + 3.2); } y += 4.3; } y += 0.8; } y += 2; };
  const head = s => { need(20); y += 5; text(s, { size: 13, b: true, gap: 2 }); };

  const logo = await LOGO(true), vb = (logo.match(/viewBox="([^"]+)"/)?.[1] || '0 0 200 30').split(/[\s,]+/).map(Number), lw = 8 * vb[2] / vb[3];
  const sized = logo.replace(/<svg([^>]*)>/, (_, a) => `<svg${a.replace(/\s(width|height)="[^"]*"/g, '')} width="${vb[2]}" height="${vb[3]}">`);
  d.addImage(await drawn(sized, Math.round(160 * vb[2] / vb[3]), 160), 'PNG', X, y, lw, 8); y += 16;
  text(kase.title, { size: 20, gap: 1 }); text(`${L('Veldrapport', 'Field report')} · ${kase.ref}`, { col: SLATE, gap: 3 });
  d.setDrawColor(232, 182, 37); d.setLineWidth(0.6); d.line(X, y, X + W, y); y += 5;
  if (kase.demo) text(L('VOORBEELDZAAK: verzonnen gegevens', 'EXAMPLE CASE: made-up data'), { b: true, gap: 3 });
  pairs([[L('Onderzoeker', 'Investigator'), kase.by], [L('Gebied', 'Area'), kase.area || '–'], [L('Geopend', 'Opened'), when(kase.createdAt)], [L('Status', 'Status'), kase.closed ? `${L('Gesloten', 'Closed')} ${when(kase.closed)}` : L('Open', 'Open')], [L('Vastleggingen', 'Records'), items.length]]);
  if (kase.note) text(kase.note, { gap: 2 });

  const plan = await sitePlan(items);
  if (plan) {
    const [, , pw, ph] = plan.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number), h = W * ph / pw;
    head(L('Situatieschets', 'Site plan')); need(h);
    d.addImage(await drawn(plan.replace('<svg class="plan"', `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" font-family="Arial,Helvetica,sans-serif" font-size="12"`), pw * 2, ph * 2, 'image/jpeg'), 'JPEG', X, y, W, h);
    d.setDrawColor(201, 204, 196); d.setLineWidth(0.2); d.rect(X, y, W, h); y += h + 3;
  }
  if (kase.protocol) { head(L('Protocol voor de hele zaak', 'Protocol for the whole case')); pairs(protocolFacts(kase.protocol)); }
  for (const p in REPORT_PARTS) if (kase.report?.[p]) { head(REPORT_PARTS[p]()); text(kase.report[p], { gap: 2 }); }
  head(L('Vastleggingen', 'Records'));
  for (const i of items) {
    need(26); d.setDrawColor(201, 204, 196); d.setLineWidth(0.2); d.line(X, y, X + W, y); y += 4;
    d.setFillColor(232, 182, 37); d.rect(X, y - 0.6, 9, 6.4, 'F'); font(10, true); d.text(String(i.no), X + 4.5, y + 4, { align: 'center' });
    text(i.title || (i.cat ? catName(i.cat) : typeName(i.type)), { size: 12, b: true, x: X + 13, w: W - 13, gap: 1.5, col: i.withdrawn ? SLATE : NAVY });
    if (i.withdrawn) text(`${L('Ingetrokken', 'Withdrawn')} ${when(i.withdrawn.ts)}: ${i.withdrawn.reason}`, { col: RED });
    if (i.note) text(i.note, { gap: 2 });
    pairs(facts(i, items));
    // photos two by two
    const cells = []; for (const [n, p] of (i.photos || []).entries()) {
      const b = await store.getBlob(p.id); let im = null; try { im = b && await shrunk(b); } catch { /* unreadable: the caption still shows it exists */ }
      const k = im && Math.min(84 / im.w, 90 / im.h);
      cells.push({ im, w: im ? im.w * k : 84, h: im ? im.h * k : 10, cap: `${L('Foto', 'Photo')} ${i.no}-${n + 1} · ${when(p.ts)}${p.pos ? ` · ${coord(p.pos)} ±${num(p.pos.acc)} m` : ''}${p.heading ? ` · ${degs(p.heading.true)} ${cardinal(p.heading.true)}` : ''}`, sha: p.sha256 });
    }
    for (let n = 0; n < cells.length; n += 2) {
      const row = cells.slice(n, n + 2); font(7.5); row.forEach(c => c.lines = [...wrap(c.cap, 84), ...wrap('SHA-256 ' + c.sha.slice(0, 32), 84), c.sha.slice(32)]);
      const h = Math.max(...row.map(c => c.h)), ch = Math.max(...row.map(c => c.lines.length)) * 3.4; need(h + ch + 6);
      row.forEach((c, m) => { const x = X + m * 90; if (c.im) d.addImage(c.im.data, 'JPEG', x, y, c.w, c.h); font(7.5, false, SLATE); d.text(c.lines, x, y + h + 3.6); }); y += h + ch + 6;
    }
  }
  // fingerprints of sound and video, which cannot be printed
  const rec = items.flatMap(i => (i.media || []).map((m, k) => [mediaLabel(i, k, m), 'SHA-256 ' + m.sha256])); if (rec.length) { head(L('Geluid en video', 'Sound and video')); pairs(rec); }
  if (lost) text(L('Sommige tekens kunnen in deze PDF niet worden getoond ({c}). In het Word-verslag en in de ZIP staan ze wel.', 'Some characters cannot be shown in this PDF ({c}). The Word report and the ZIP do have them.', { c: '\uFFFD' }), { size: 9, b: true });
  head(L('Logboek', 'Activity log')); text(checkText(check), { size: 8.5, b: !check.ok, col: check.ok ? SLATE : RED }); text(`${L('Zegel', 'Seal')}: ${check.seal}`, { size: 7.5, col: SLATE, gap: 2 });
  for (const e of log) { font(8); const a = wrap(`${actionName(e.action)}${e.no ? ' #' + e.no : ''}`, 66), by = wrap(e.by, 50), h = Math.max(a.length, by.length) * 3.8 + 0.6; need(h); font(8, false, SLATE); d.text(String(e.seq), X, y + 3); d.text(clean(when(e.ts)), X + 10, y + 3); font(8); d.text(a, X + 56, y + 3); d.text(by, X + 124, y + 3); y += h; }
  const N = d.getNumberOfPages(); for (let n = 1; n <= N; n++) { d.setPage(n); font(8, false, SLATE); d.text(clean(kase.ref).slice(0, 70), X, 288); d.text(`${n} / ${N}`, X + W, 288, { align: 'right' }); }
  return { blob: d.output('blob'), check, name: fileName(kase, 'pdf') };
}
