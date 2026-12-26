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
const TOKEN = /\{([#/@]?)([\w.]+)\}/g;

// Word often cuts a mark into several runs; put every mark whole into the run where it starts.
function joinMarks(p) {
  const ts = all(p, 't').filter(t => { let n = t.parentNode; while (n && !is(n, 'p')) n = n.parentNode; return n === p; }), full = ts.map(t => t.textContent).join('');
  if (!full.includes('{')) return;
  const start = []; let n = 0; ts.forEach(t => { start.push(n); n += t.textContent.length; });
  const parts = ts.map(() => ''), own = i => { let k = start.length - 1; while (k > 0 && start[k] > i) k--; return k; };
  let i = 0; for (const m of full.matchAll(TOKEN)) { for (; i < m.index; i++) parts[own(i)] += full[i]; parts[own(m.index)] += m[0]; i = m.index + m[0].length; }
  for (; i < full.length; i++) parts[own(i)] += full[i];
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
const only = (p, kind) => text(p).trim().match(new RegExp(`^\\{${kind}([\\w.]+)\\}$`))?.[1];
function insertXml(p, xml) {
  const d = parse(enc(`<r xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">${xml}</r>`));
  const nodes = kids(d.documentElement).map(n => p.ownerDocument.importNode(n, true)); p.before(...nodes);
  // A table cell must end with a paragraph, so the emptied one stays there.
  if (is(p.parentNode, 'tc') || nodes.at(-1)?.localName === 'tbl') all(p, 'r').forEach(r => r.remove()); else p.remove();
}
function walk(box, scopes, ctx) {
  let list = kids(box);
  for (let i = 0; i < list.length; i++) {
    const n = list[i], s = text(n), open = s.match(/\{#([\w.]+)\}/);
    if (open && (is(n, 'p') || is(n, 'tr') || (is(n, 'tbl') && !s.includes(`{/${open[1]}}`)))) {
      const name = open[1], close = `{/${name}}`, inside = s.includes(close);
      if (!(is(n, 'p') && inside)) {
        const j = inside ? i : list.findIndex((m, k) => k > i && text(m).includes(close));
        if (j < 0) { ctx.unknown.add(`{#${name}}`); all(n, 't').forEach(t => t.textContent = t.textContent.replace(open[0], '')); i--; continue; }
        const group = list.slice(i, j + 1), next = list[j + 1], rows = look(scopes, name), anchor = n.ownerDocument.createComment(''); n.before(anchor);
        if (!Array.isArray(rows)) ctx.unknown.add(name);
        const strip = (el, m) => all(el, 't').forEach(t => { if (t.textContent.includes(m)) t.textContent = t.textContent.replace(m, ''); });
        strip(group[0], open[0]); strip(group.at(-1), close);
        const body = group.filter(g => !(is(g, 'p') && (g === group[0] || g === group.at(-1)) && !text(g).trim() && group.length > 1));
        for (const row of Array.isArray(rows) ? rows : []) { const hold = box.cloneNode(false); body.forEach(g => hold.append(g.cloneNode(true))); walk(hold, [row, ...scopes], ctx); anchor.before(...hold.childNodes); }
        group.forEach(g => g.remove()); anchor.remove(); if (++ctx.guard > 20000) throw new Error('Template too complex');
        if (!next) return; list = kids(box); i = list.indexOf(next) - 1; continue;
      }
    }
    if (is(n, 'p')) { const b = only(n, '@'); if (b) { const v = look(scopes, b); if (v === undefined) ctx.unknown.add(b); insertXml(n, typeof v === 'function' ? v(ctx.pics) : ''); continue; } all(n, 't').forEach(t => fillText(t, scopes, ctx.unknown)); }
    else if (kids(n).length) walk(n, scopes, ctx);
  }
}

export async function fillDocx(template, data) {
  const m = template instanceof Map ? new Map(template) : await readZip(template); if (!m.has('word/document.xml')) throw new Error('Not a Word document (.docx)');
  const pics = []; pics.add = (bytes, w, h, ext = 'jpeg') => { pics.push({ bytes, ext }); const id = 'dfimg' + pics.length, n = 9000 + pics.length, cx = Math.round(w * 36000), cy = Math.round(h * 36000); return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`; };
  const ctx = { unknown: new Set(), pics, guard: 0 };
  for (const name of m.keys()) if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(name)) {
    const d = parse(m.get(name)); all(d, 'p').forEach(joinMarks); const main = name === 'word/document.xml';
    walk(main ? all(d, 'body')[0] : d.documentElement, [data], { ...ctx, pics }); m.set(name, out(d));
  }
  if (pics.length) {
    const rel = 'word/_rels/document.xml.rels', NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const d = parse(m.get(rel) || enc(`<Relationships xmlns="${NS}"/>`)), ct = parse(m.get('[Content_Types].xml')), root = ct.documentElement;
    pics.forEach((p, i) => {
      m.set(`word/media/dfimg${i + 1}.${p.ext}`, p.bytes); const e = d.createElementNS(NS, 'Relationship'); e.setAttribute('Id', 'dfimg' + (i + 1)); e.setAttribute('Type', R + '/image'); e.setAttribute('Target', `media/dfimg${i + 1}.${p.ext}`); d.documentElement.append(e);
      if (![...root.children].some(c => c.localName === 'Default' && c.getAttribute('Extension')?.toLowerCase() === p.ext)) { const t = ct.createElementNS(root.namespaceURI, 'Default'); t.setAttribute('Extension', p.ext); t.setAttribute('ContentType', 'image/' + p.ext); root.prepend(t); }
    }); m.set(rel, out(d)); m.set('[Content_Types].xml', out(ct));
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
  for (const p of all(body, 'p')) {
    if (inTable(p)) continue; const s = text(p).trim(); if (!s || s.length > 90 || s.includes('{')) continue;
    const st = all(p, 'pStyle')[0]?.getAttributeNS(W, 'val'), runs = all(p, 'r').filter(r => text(r).trim()), bold = runs.length && runs.every(r => { const b = all(r, 'b')[0]; return b && !/^(0|false)$/.test(b.getAttributeNS(W, 'val') || ''); });
    if (heads.has(st) || bold) found.push({ kind: 'head', label: s, node: p });
  }
  for (const t of all(body, 'tbl')) {
    const rows = kids(t).filter(r => is(r, 'tr')), cells = rows.map(r => kids(r).filter(c => is(c, 'tc'))), val = c => text(c).trim();
    if (rows.length > 1 && cells[0].length > 1 && cells[0].every(val) && cells[1].length === cells[0].length && cells[1].every(c => !val(c))) { cells[0].forEach((c, n) => found.push({ kind: 'col', label: val(c), node: cells[1][n], row: rows[1], rows, first: n === 0, last: n === cells[0].length - 1 })); continue; }
    for (const r of cells) for (let n = 0; n + 1 < r.length; n++) if (val(r[n]) && !val(r[n + 1]) && !val(r[n]).includes('{')) found.push({ kind: 'cell', label: val(r[n]), node: r[n + 1] });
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
  const into = (cell, mark) => { const p = kids(cell).find(n => is(n, 'p')); if (p) { const n = para(mark); p.append(...n.childNodes); } else cell.append(para(mark)); };
  const loops = new Map();
  found.forEach((f, i) => {
    const v = map[i]; if (!v) return;
    if (f.kind === 'head') f.node.after(para(v)); else if (f.kind === 'cell') into(f.node, v);
    else { into(f.node, v); if (!loops.has(f.row)) loops.set(f.row, f.rows); }
  });
  for (const [row, rows] of loops) {
    const cells = kids(row).filter(c => is(c, 'tc')), add = (c, s, front) => { const ts = all(c, 't'); if (ts.length) { const t = front ? ts[0] : ts.at(-1); t.textContent = front ? s + t.textContent : t.textContent + s; } else into(c, s); };
    add(cells[0], '{#evidence}', true); add(cells.at(-1), '{/evidence}', false);
    // Further empty rows were only there to write in by hand.
    rows.slice(2).filter(r => !text(r).trim()).forEach(r => r.remove());
  }
  m.set('word/document.xml', out(d)); return m;
}
