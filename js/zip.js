// Minimal ZIP writer/reader (writes uncompressed: photos already are; reads compressed files too, for Word templates).
const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(u8) { let c = ~0; for (let i = 0; i < u8.length; i++) c = T[(c ^ u8[i]) & 255] ^ (c >>> 8); return ~c >>> 0; }
const enc = new TextEncoder(), dec = new TextDecoder();
const bytes = async d => typeof d === 'string' ? enc.encode(d) : d instanceof Uint8Array ? d : new Uint8Array(await d.arrayBuffer());

export async function makeZip(files, date = new Date()) {
  const parts = [], central = []; let off = 0;
  const time = date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1;
  const day = (date.getFullYear() - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate();
  for (const f of files) {
    const u8 = await bytes(f.data), name = enc.encode(f.name), crc = crc32(u8);
    const head = (sig, extra) => {
      const v = new DataView(new ArrayBuffer(extra ? 46 : 30)); let p = 0;
      const w2 = x => { v.setUint16(p, x, true); p += 2; }, w4 = x => { v.setUint32(p, x, true); p += 4; };
      w4(sig); if (extra) w2(20); w2(20); w2(0x0800); w2(0); w2(time); w2(day); w4(crc); w4(u8.length); w4(u8.length); w2(name.length); w2(0);
      if (extra) { w2(0); w2(0); w2(0); w4(0); w4(off); }
      return new Uint8Array(v.buffer);
    };
    central.push(head(0x02014b50, true), name);
    parts.push(head(0x04034b50), name, f.data instanceof Blob ? f.data : u8);
    off += 30 + name.length + u8.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0), e = new DataView(new ArrayBuffer(22));
  if (off + size > 0xFFFFFFFE) throw new Error('ZIP > 4 GB');
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
// Stops at the size the file announces, so a tiny file cannot unpack into something huge.
async function inflate(u8, full) {
  if (full > 200e6) throw new Error('ZIP entry too large');
  const r = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), out = new Uint8Array(full); let n = 0;
  for (let c; !(c = await r.read()).done;) { if (n + c.value.length > full) throw new Error('Damaged ZIP'); out.set(c.value, n); n += c.value.length; }
  if (n !== full) throw new Error('Damaged ZIP'); return out;
}
export async function readZip(blob) {
  const u8 = new Uint8Array(await blob.arrayBuffer()), v = new DataView(u8.buffer), out = new Map();
  let e = u8.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a ZIP file');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged ZIP');
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), n = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + n));
    if (method !== 0 && method !== 8) throw new Error('Unsupported ZIP compression');
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true); let data = u8.slice(start, start + size);
    if (method === 8) data = await inflate(data, full);
    if (data.length !== full || crc32(data) !== v.getUint32(p + 16, true)) throw new Error('Damaged file: ' + name);
    out.set(name, data);
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
