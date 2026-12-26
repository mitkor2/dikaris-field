// Reads where a video was made from the file itself (MP4, MOV and 3GP). Phones write it when location is on for the camera.
//   moov/udta/©xyz                                    Android, older iPhones     "+52.1000+005.3000/"
//   moov/meta/keys+ilst, location.ISO6709             iPhone                     "+52.1000+005.3000+012.300/"
//   moov/udta/loci                                    3GPP                       fixed-point numbers
const tag = (v, p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
export function parseIso6709(s) {
  const m = String(s).match(/([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?/); if (!m) return null;
  // Degrees, or degrees and minutes, or also seconds: the number of digits before the point tells which.
  const deg = (t, w) => { const [i, f = ''] = t.slice(1).split('.'), sg = t[0] === '-' ? -1 : 1, n = Number('0.' + (f || 0)); if (i.length <= w) return sg * (+i + n); if (i.length <= w + 2) return sg * (+i.slice(0, -2) + (+i.slice(-2) + n) / 60); return sg * (+i.slice(0, -4) + +i.slice(-4, -2) / 60 + (+i.slice(-2) + n) / 3600); };
  return place(deg(m[1], 2), deg(m[2], 3), m[3] == null ? null : Number(m[3]));
}
const place = (lat, lon, alt) => Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon) ? { lat, lon, ...(Number.isFinite(alt) ? { alt } : {}), acc: null, src: 'file' } : null; // 0,0 means: unknown
function* boxes(v, at, end) {
  while (at + 8 <= end) {
    let n = v.getUint32(at), h = 8; if (n === 1 && at + 16 <= end) { n = Number(v.getBigUint64(at + 8)); h = 16; } if (n === 0) n = end - at;
    if (n < h || at + n > end) return; yield { type: tag(v, at + 4), at: at + h, end: at + n }; at += n;
  }
}
const text = (v, a, b) => new TextDecoder().decode(new Uint8Array(v.buffer, v.byteOffset + a, Math.max(0, b - a)));
function inMeta(v, b) {
  // In QuickTime files the box starts at once, in MP4 files after four bytes of version and flags.
  const at = b.at + 8 <= b.end && tag(v, b.at + 4) === 'hdlr' ? b.at : b.at + 4, l = [...boxes(v, at, b.end)], keys = l.find(x => x.type === 'keys'), list = l.find(x => x.type === 'ilst'); if (!keys || !list) return null;
  const names = []; for (const k of boxes(v, keys.at + 8, keys.end)) names.push(text(v, k.at, k.end));
  let n = list.at; while (n + 8 <= list.end) {
    const size = v.getUint32(n), key = names[v.getUint32(n + 4) - 1]; if (size < 8) break;
    if (/location\.ISO6709$/.test(key || '')) for (const d of boxes(v, n + 8, n + size)) if (d.type === 'data') return parseIso6709(text(v, d.at + 8, d.end));
    n += size;
  } return null;
}
function inUdta(v, b) {
  for (const x of boxes(v, b.at, b.end)) {
    if (x.type === '\u00A9xyz') { const p = parseIso6709(text(v, x.at + 4, x.end)); if (p) return p; }
    if (x.type === 'loci') { let q = x.at + 6; const wide = v.getUint16(q) === 0xFEFF; if (wide) { while (q + 1 < x.end && v.getUint16(q)) q += 2; q += 2; } else { while (q < x.end && v.getUint8(q)) q++; q++; } if (q + 13 <= x.end) { const p = place(v.getInt32(q + 5) / 65536, v.getInt32(q + 1) / 65536, v.getInt32(q + 9) / 65536); if (p) return p; } }
    if (x.type === 'meta') { const p = inMeta(v, x); if (p) return p; }
  } return null;
}
export async function videoPlace(file) {
  // Only the index of the file is read, never the pictures.
  for (let at = 0; at + 8 <= file.size;) {
    const v = new DataView(await file.slice(at, at + 16).arrayBuffer()); let n = v.getUint32(0); const type = tag(v, 4); if (n === 1 && v.byteLength >= 16) n = Number(v.getBigUint64(8)); if (n === 0) n = file.size - at;
    if (n < 8 || !/^[\x20-\x7e]{4}$/.test(type)) return null;
    if (type === 'moov') {
      if (n > 100e6) return null; const m = new DataView(await file.slice(at, at + n).arrayBuffer()), l = [...boxes(m, 8, m.byteLength)];
      for (const b of l) { const p = b.type === 'udta' ? inUdta(m, b) : b.type === 'meta' ? inMeta(m, b) : null; if (p) return p; } return null;
    }
    at += n;
  } return null;
}
