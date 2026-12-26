// Fills Word templates on the device. The template's own XML is edited in place, so its layout, headings, tables,
// fonts, headers and footers stay as they are.
//   {case.title}               a value
//   {#evidence} … {/evidence}  repeats a table row, or everything between the two marks
//   {@map}  {@photos}          a picture or a ready-made block; must stand alone in its paragraph
import { makeZip, readZip } from './zip.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const enc = s => new TextEncoder().encode(s), dec = u => new TextDecoder().decode(u);
export const x = s => String(s ?? '').replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const parse = u8 => { const d = new DOMParser().parseFromString(dec(u8), 'application/xml'); if (d.getElementsByTagName('parsererror').length) throw new Error('Damaged Word file'); return d; };
const out = d => enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + new XMLSerializer().serializeToString(d).replace(/^<\?xml[^>]*\?>\s*/, ''));
const is = (n, t) => n.nodeType === 1 && n.namespaceURI === W && n.localName === t;
const all = (n, t) => [...n.getElementsByTagNameNS(W, t)], text = n => all(n, 't').map(t => t.textContent).join('');
const kids = n => [...n.childNodes].filter(c => c.nodeType === 1);
// The text of a paragraph itself, without that of a text box inside it.
const own = p => all(p, 't').filter(t => { let n = t.parentNode; while (n && !is(n, 'p')) n = n.parentNode; return n === p; });
const label = n => is(n, 'p') ? own(n).map(t => t.textContent).join('') : text(n);
// Pictures, breaks and section ends stay when the mark next to them goes.
const keeps = p => ['sectPr', 'drawing', 'pict', 'br', 'object', 'lastRenderedPageBreak'].some(t => t !== 'lastRenderedPageBreak' && all(p, t).length);
const TOKEN = /\{([#/@]?)([\w.]+)\}/g;

// Word often cuts a mark into several runs; put every mark whole into the run where it starts.
function joinMarks(p) {
  const ts = own(p), full = ts.map(t => t.textContent).join('');
  if (!full.includes('{')) return;
  const start = []; let n = 0; ts.forEach(t => { start.push(n); n += t.textContent.length; });
  const parts = ts.map(() => ''), at = i => { let k = start.length - 1; while (k > 0 && start[k] > i) k--; return k; };
  let i = 0; for (const m of full.matchAll(TOKEN)) { for (; i < m.index; i++) parts[at(i)] += full[i]; parts[at(m.index)] += m[0]; i = m.index + m[0].length; }
  for (; i < full.length; i++) parts[at(i)] += full[i];
  ts.forEach((t, k) => { if (t.textContent !== parts[k]) { t.textContent = parts[k]; t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve'); } });
}
const look = (scopes, name) => { for (const s of scopes) { const v = name.split('.').reduce((o, k) => o != null && Object.hasOwn(Object(o), k) ? o[k] : undefined, s); if (v !== undefined) return v; } };

function fillText(t, scopes, unknown) {
  let s = t.textContent; if (!s.includes('{')) return;
  // One pass, so text typed by a user that happens to hold {marks} is never filled in again.
  const val = (m, k, n, sc) => { if (k) { unknown.add(m); return ''; } const v = look(sc, n); if (v === undefined) { unknown.add(n); return ''; } return typeof v === 'object' ? '' : String(v); };
  s = s.replace(/\{#([\w.]+)\}(.*?)\{\/\1\}|\{([#/@]?)([\w.]+)\}/gs, (m, loop, inner, k, n) => {
    if (!loop) return val(m, k, n, scopes); const l = look(scopes, loop); if (!Array.isArray(l)) { unknown.add(loop); return ''; }
    return l.map(v => inner.replace(TOKEN, (q, k2, f) => val(q, k2, f, [v, ...scopes]))).join(', ');
  });
  s = s.replace(/[^\u0009\u000A\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
  const lines = s.split('\n'), doc = t.ownerDocument; t.textContent = lines[0]; t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
  let at = t; for (const l of lines.slice(1)) { const br = doc.createElementNS(W, 'w:br'), n = doc.createElementNS(W, 'w:t'); n.textContent = l; n.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve'); at.after(br, n); at = n; }
}
const only = (p, kind) => label(p).trim().match(new RegExp(`^\\{${kind}([\\w.]+)\\}$`))?.[1];
// Room for a picture here, in twentieths of a point: the table cell, or the page between its margins.
function room(p, page) {
  let c = p.parentNode; while (c && !is(c, 'tc')) c = c.parentNode; if (!c) return page;
  const w = all(c, 'tcW')[0], v = w?.getAttributeNS(W, 'type') === 'dxa' && +w.getAttributeNS(W, 'w'); return (v || page / kids(c.parentNode).filter(x => is(x, 'tc')).length) - 230;
}
function insertXml(p, xml, ctx) {
  const d = parse(enc(`<r xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">${xml}</r>`));
  const nodes = kids(d.documentElement).map(n => p.ownerDocument.importNode(n, true)), max = Math.max(300, room(p, ctx.page)) * 635;
  for (const n of nodes) for (const i of n.getElementsByTagNameNS('*', 'inline')) { const s = [...i.getElementsByTagNameNS('*', 'extent'), ...i.getElementsByTagNameNS('*', 'ext')], k = max / +s[0].getAttribute('cx'); if (k < 1) for (const e of s) for (const q of ['cx', 'cy']) e.setAttribute(q, Math.round(e.getAttribute(q) * k)); }
  p.before(...nodes); own(p).forEach(t => t.textContent = '');
  // A table cell must end with a paragraph, so the emptied one stays there.
  if (keeps(p)) return; if (is(p.parentNode, 'tc') || nodes.at(-1)?.localName === 'tbl') all(p, 'r').forEach(r => r.remove()); else p.remove();
}
// Cuts the run that holds t, so that the mark at position i gets a run of its own.
function cut(t, i, len) {
  const run = t.parentNode, s = t.textContent, k = kids(run).indexOf(t), part = (from, to, x) => { const c = run.cloneNode(true), l = kids(c); l.forEach((n, j) => { if (!is(n, 'rPr') && (j < from || j > to)) n.remove(); }); l[k].textContent = x; l[k].setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve'); return c; };
  const m = part(k, k, ''); run.before(part(0, k, s.slice(0, i)), m, part(k, 99, s.slice(i + len))); run.remove(); return m;
}
// A loop inside one paragraph that Word has spread over several runs (bold, italics, a spelling correction).
function inline(p, scopes, ctx) {
  for (let g = 0; g < 50; g++) {
    const ts = own(p); let hit = null;
    for (const t of ts) for (const m of t.textContent.matchAll(/\{#([\w.]+)\}/g)) if (!ctx.done.has(t) && !hit && !t.textContent.slice(m.index).includes(`{/${m[1]}}`)) hit = [t, m];
    if (!hit) return; const [t, m] = hit, name = m[1], close = `{/${name}}`, end = ts.slice(ts.indexOf(t) + 1).find(x => x.textContent.includes(close));
    if (!end || !is(t.parentNode, 'r') || !is(end.parentNode, 'r') || t.parentNode.parentNode !== end.parentNode.parentNode) { ctx.unknown.add(m[0]); t.textContent = t.textContent.replace(m[0], ''); if (end) end.textContent = end.textContent.replace(close, ''); continue; }
    const a = cut(t, m.index, m[0].length), b = cut(end, end.textContent.indexOf(close), close.length), rows = look(scopes, name), mid = []; for (let n = a.nextSibling; n && n !== b; n = n.nextSibling) mid.push(n);
    if (!Array.isArray(rows)) ctx.unknown.add(name);
    for (const row of Array.isArray(rows) ? rows : []) for (const n of mid) { const c = n.cloneNode(true); b.before(c); if (c.nodeType === 1) all(c, 't').forEach(x => { fillText(x, [row, ...scopes], ctx.unknown); all(c, 't').forEach(y => ctx.done.add(y)); }); }
    mid.forEach(n => n.remove()); a.remove(); b.remove();
  }
}
function walk(box, scopes, ctx) {
  let list = kids(box);
  for (let i = 0; i < list.length; i++) {
    const n = list[i]; if (is(n, 'p')) all(n, 'txbxContent').forEach(b => walk(b, scopes, ctx));
    const s = label(n), open = s.match(/\{#([\w.]+)\}/), close = open && `{/${open[1]}}`, inside = open && s.includes(close);
    // A loop that lives entirely in a table inside this row belongs to that table, not to this row.
    const deeper = open && !is(n, 'p') && all(n, 'tbl').some(t => { const x = text(t); return x.includes(open[0]) && x.includes(close); });
    if (open && !deeper && (is(n, 'p') || is(n, 'tr') || (is(n, 'tbl') && !inside)) && !(is(n, 'p') && inside)) {
      const name = open[1], j = inside ? i : list.findIndex((m, k) => k > i && label(m).includes(close));
      const strip = (el, m) => (is(el, 'p') ? own(el) : all(el, 't')).some(t => { if (!t.textContent.includes(m)) return false; t.textContent = t.textContent.replace(m, ''); return true; });
      if (j < 0) { ctx.unknown.add(open[0]); strip(n, open[0]); i--; continue; }
      const group = list.slice(i, j + 1), next = list[j + 1], rows = look(scopes, name), anchor = n.ownerDocument.createComment('');
      if (!Array.isArray(rows)) ctx.unknown.add(name);
      strip(group[0], open[0]); strip(group.at(-1), close);
      // Paragraphs that only held a mark go, unless there is a picture or a break in them: those stay, once.
      const edge = g => group.length > 1 && is(g, 'p') && (g === group[0] || g === group.at(-1)) && !label(g).trim(), stay = g => edge(g) && keeps(g);
      if (stay(group[0])) group[0].after(anchor); else group[0].before(anchor);
      const body = group.filter(g => !edge(g));
      for (const row of Array.isArray(rows) ? rows : []) { const hold = box.cloneNode(false); body.forEach(g => hold.append(g.cloneNode(true))); walk(hold, [row, ...scopes], ctx); anchor.before(...hold.childNodes); }
      group.forEach(g => stay(g) || g.remove()); anchor.remove(); if (++ctx.guard > 20000) throw new Error('Template too complex');
      if (!next) return; list = kids(box); i = list.indexOf(next) - 1; continue;
    }
    if (is(n, 'p')) { const b = only(n, '@'); if (b) { const v = look(scopes, b); if (v === undefined) ctx.unknown.add(b); insertXml(n, typeof v === 'function' ? v(ctx.pics) : '', ctx); continue; } inline(n, scopes, ctx); own(n).forEach(t => ctx.done.has(t) || fillText(t, scopes, ctx.unknown)); }
    else if (kids(n).length) walk(n, scopes, ctx);
  }
}

export async function fillDocx(template, data) {
  const m = template instanceof Map ? new Map(template) : await readZip(template); if (!m.has('word/document.xml')) throw new Error('Not a Word document (.docx)');
  let part = ''; const pics = []; pics.add = (bytes, w, h, ext = 'jpeg') => { pics.push({ bytes, ext, part }); const id = 'dfimg' + pics.length, n = 9000 + pics.length, cx = Math.round(w * 36000), cy = Math.round(h * 36000); return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`; };
  const ctx = { unknown: new Set(), pics, guard: 0, done: new WeakSet(), page: 9000 };
  { const b = parse(m.get('word/document.xml')), z = all(b, 'pgSz').at(-1), g = all(b, 'pgMar').at(-1), v = (n, k) => +(n?.getAttributeNS(W, k) || 0); if (v(z, 'w') && v(z, 'w') - v(g, 'left') - v(g, 'right') > 1000) ctx.page = v(z, 'w') - v(g, 'left') - v(g, 'right'); }
  for (const name of m.keys()) if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(name)) {
    part = name.slice(5); const d = parse(m.get(name)); all(d, 'p').forEach(joinMarks); const main = name === 'word/document.xml';
    walk(main ? all(d, 'body')[0] : d.documentElement, [data], { ...ctx, pics }); m.set(name, out(d));
  }
  if (pics.length) {
    const NS = 'http://schemas.openxmlformats.org/package/2006/relationships', ct = parse(m.get('[Content_Types].xml')), root = ct.documentElement;
    for (const file of new Set(pics.map(p => p.part))) {
      const rel = `word/_rels/${file}.rels`, d = parse(m.get(rel) || enc(`<Relationships xmlns="${NS}"/>`));
      pics.forEach((p, i) => {
        if (p.part !== file) return; m.set(`word/media/dfimg${i + 1}.${p.ext}`, p.bytes); const e = d.createElementNS(NS, 'Relationship'); e.setAttribute('Id', 'dfimg' + (i + 1)); e.setAttribute('Type', R + '/image'); e.setAttribute('Target', `media/dfimg${i + 1}.${p.ext}`); d.documentElement.append(e);
        if (![...root.children].some(c => c.localName === 'Default' && c.getAttribute('Extension')?.toLowerCase() === p.ext)) { const t = ct.createElementNS(root.namespaceURI, 'Default'); t.setAttribute('Extension', p.ext); t.setAttribute('ContentType', 'image/' + p.ext); root.prepend(t); }
      }); m.set(rel, out(d));
    }
    m.set('[Content_Types].xml', out(ct));
  }
  const first = ['[Content_Types].xml', '_rels/.rels'], files = [...first.filter(k => m.has(k)), ...[...m.keys()].filter(k => !first.includes(k))].map(name => ({ name, data: m.get(name) }));
  return { blob: new Blob([await makeZip(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), unknown: [...ctx.unknown] };
}

// ---------- templates without marks ----------
// Finds the places in an existing form where information can go: under a heading, in the empty cell next to a label,
// and in a table whose first row holds column titles above an empty row.
function places(d, styles) {
  const heads = new Set(['Title', 'Heading1', 'Heading2', 'Heading3']), found = [];
  if (styles) for (const s of all(styles, 'style')) { const nm = all(s, 'name')[0]?.getAttributeNS(W, 'val') || ''; if (/^(heading \d|title)$/i.test(nm)) heads.add(s.getAttributeNS(W, 'styleId')); }
  const body = all(d, 'body')[0], inTable = n => { while ((n = n.parentNode)) if (is(n, 'tc')) return true; return false; };
  const bare = s => !s.replace(/[.…_\s]/g, ''), LINE = /^([^{}]{2,60}?)[\s:]*(?:\.{4,}|…{2,}|_{4,})[.…_\s]*$/;
  for (const p of all(body, 'p')) {
    const s = label(p).trim(), dots = s.match(LINE); if (dots && !bare(s)) { found.push({ kind: 'line', label: dots[1].trim(), node: p }); continue; }
    if (inTable(p) || !s || s.length > 90 || s.includes('{') || bare(s)) continue;
    const st = all(p, 'pStyle')[0]?.getAttributeNS(W, 'val'), runs = all(p, 'r').filter(r => text(r).trim()), bold = runs.length && runs.every(r => { const b = all(r, 'b')[0]; return b && !/^(0|false)$/.test(b.getAttributeNS(W, 'val') || ''); });
    if (heads.has(st) || bold) found.push({ kind: 'head', label: s, node: p });
  }
  const SIGN = /handteken|signature|paraaf|unterschrift|signatur|firma|podpis|подпис|υπογραφ|allkir|paraks|aláír|semnăt|imza/i;
  for (const t of all(body, 'tbl')) {
    const rows = kids(t).filter(r => is(r, 'tr')), cells = rows.map(r => kids(r).filter(c => is(c, 'tc'))), val = c => text(c).trim();
    // The title of a column that is merged with the row above stands in that row.
    const title = (y, x) => { const c = cells[y]?.[x], v = c && val(c), g = c && all(c, 'vMerge')[0]; return v || (g && g.getAttributeNS(W, 'val') !== 'restart' && y ? title(y - 1, x) : ''); };
    const y = cells.findIndex((r, k) => k + 1 < cells.length && r.length > 1 && cells[k + 1].length === r.length && r.every((_, x) => title(k, x) && !bare(title(k, x))) && cells[k + 1].every(c => bare(val(c))));
    if (y >= 0) {
      if (cells[y].some((_, x) => SIGN.test(title(y, x)))) continue; // one row per signature, not per evidence item
      const empty = []; for (let k = y + 2; k < rows.length && cells[k].length === cells[y].length && cells[k].every(c => bare(val(c))); k++) empty.push(rows[k]);
      cells[y].forEach((c, n) => found.push({ kind: 'col', label: title(y, n), node: cells[y + 1][n], row: rows[y + 1], rows: empty })); continue;
    }
    for (const r of cells) for (let n = 0; n + 1 < r.length; n++) if (!bare(val(r[n])) && bare(val(r[n + 1])) && !val(r[n]).includes('{') && !SIGN.test(val(r[n]))) found.push({ kind: 'cell', label: val(r[n]), node: r[n + 1] });
  }
  return found;
}
export async function inspect(file) {
  const m = await readZip(file); if (!m.has('word/document.xml')) throw new Error('Not a Word document (.docx)');
  const d = parse(m.get('word/document.xml')); all(d, 'p').forEach(joinMarks);
  const marks = new Set(); for (const [n, u] of m) if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(n)) for (const k of all(n === 'word/document.xml' ? d : parse(u), 'p').map(text).join('\n').matchAll(TOKEN)) marks.add(k[0]);
  return { marks: [...marks], places: places(d, m.has('word/styles.xml') && parse(m.get('word/styles.xml'))).map(({ kind, label }) => ({ kind, label })) };
}
// Writes the chosen fields into the form as marks; map is a list as long as places().
export async function applyMap(file, map) {
  const m = await readZip(file), d = parse(m.get('word/document.xml')), found = places(d, m.has('word/styles.xml') && parse(m.get('word/styles.xml')));
  const para = mark => { const p = d.createElementNS(W, 'w:p'), r = d.createElementNS(W, 'w:r'), t = d.createElementNS(W, 'w:t'); t.textContent = mark; r.append(t); p.append(r); return p; };
  const into = (cell, mark) => { all(cell, 't').forEach(t => { t.textContent = t.textContent.replace(/[.…_]{2,}/g, ''); }); const p = kids(cell).find(n => is(n, 'p')); if (p) { const n = para(mark); p.append(...n.childNodes); } else cell.append(para(mark)); };
  const loops = new Map();
  found.forEach((f, i) => {
    const v = map[i]; if (!v) return;
    if (f.kind === 'line') { let first = true; own(f.node).forEach(t => { t.textContent = t.textContent.replace(/[.…_]{2,}/g, () => { const s = first ? (/\s$/.test(t.textContent.split(/[.…_]{2,}/)[0]) || !t.textContent.split(/[.…_]{2,}/)[0] ? '' : ' ') + v : ''; first = false; return s; }); }); return; }
    if (f.kind === 'head') f.node.after(para(v)); else if (f.kind === 'cell') into(f.node, v);
    else { into(f.node, v); if (!loops.has(f.row)) loops.set(f.row, f.rows); }
  });
  for (const [row, rows] of loops) {
    const cells = kids(row).filter(c => is(c, 'tc')), add = (c, s, front) => { const ts = all(c, 't'); if (ts.length) { const t = front ? ts[0] : ts.at(-1); t.textContent = front ? s + t.textContent : t.textContent + s; } else into(c, s); };
    add(cells[0], '{#evidence}', true); add(cells.at(-1), '{/evidence}', false);
    // Further empty rows were only there to write in by hand.
    rows.forEach(r => r.remove());
  }
  m.set('word/document.xml', out(d)); return m;
}
