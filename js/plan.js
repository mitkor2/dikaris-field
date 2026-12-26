// Site plan for the reports: the records on a real map, with scale, north arrow and map credit.
// Without a connection (and no stored map tiles) it falls back to a drawing of the points only.
import { L, gpsDist, settings } from './ui.js';
import { stackIndex } from './geo.js';
import { segments } from './export.js';
import { LAYERS, inNL } from './map.js';
import { markerColor, trackColor, inkOn } from './config.js';

// Set when the last plan misses map tiles, so the screen that made the report can say so.
export let mapWarning = '';
const W = 720, H = 480, PAD = 60, VIEW = 150; // VIEW: show at least this many metres, so the surroundings are recognisable
const world = p => { const r = p.lat * Math.PI / 180; return [(p.lon + 180) / 360, (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2]; };

// Map tiles for the frame, as one picture. x0, y0: top left in world units; k: pixels per world unit.
async function background(x0, y0, k, layer) {
  const z = Math.max(0, Math.min(layer.max, Math.round(Math.log2(k / 256) + 0.4))), n = 2 ** z, s = k / n, S = 2, jobs = [];
  const c = document.createElement('canvas'); c.width = W * S; c.height = H * S; const g = c.getContext('2d'); g.fillStyle = '#EDEDE8'; g.fillRect(0, 0, c.width, c.height);
  let bad = 0;
  for (let x = Math.floor(x0 * n); x * s < x0 * k + W; x++) for (let y = Math.max(0, Math.floor(y0 * n)); y < n && y * s < y0 * k + H; y++) jobs.push((async () => {
    try {
      const r = await fetch(layer.url.replace('{z}', z).replace('{x}', ((x % n) + n) % n).replace('{y}', y), { mode: 'cors', signal: AbortSignal.timeout(10000) }); if (!r.ok) throw 0;
      const b = await createImageBitmap(await r.blob()), l = Math.round((x * s - x0 * k) * S), t = Math.round((y * s - y0 * k) * S);
      g.drawImage(b, l, t, Math.round(((x + 1) * s - x0 * k) * S) - l, Math.round(((y + 1) * s - y0 * k) * S) - t); b.close();
    } catch { bad++; }
  })());
  await Promise.all(jobs);
  if (bad) mapWarning = L('Niet opgehaalde kaartdelen: {bad} van {n}. Probeer het opnieuw met internet.', 'Map tiles not fetched: {bad} of {n}. Try again with a connection.', { bad, n: jobs.length });
  return bad < jobs.length ? c.toDataURL('image/jpeg', 0.88) : null;
}

export async function sitePlan(items) {
  mapWarning = '';
  const live = items.filter(i => !i.withdrawn), all = live.flatMap(i => [i.pos, i.dist?.a, i.dist?.b, ...(i.pts || [])]).filter(Boolean);
  if (!all.length) return '';
  const w = all.map(world), xs = w.map(p => p[0]), ys = w.map(p => p[1]), min = a => a.reduce((m, v) => Math.min(m, v)), max = a => a.reduce((m, v) => Math.max(m, v));
  const cx = (min(xs) + max(xs)) / 2, cy = (min(ys) + max(ys)) / 2, metres = 40075016.7 * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * cy)))); // metres per world unit here
  const k = Math.min((W - 2 * PAD) / (max(xs) - min(xs) || 1e-12), (H - 2 * PAD) / (max(ys) - min(ys) || 1e-12), W * metres / VIEW), x0 = cx - W / 2 / k, y0 = cy - H / 2 / k;
  // The layer in use in the app; the Dutch maps are empty abroad, and "no background" would leave the points without context.
  const pick = LAYERS[settings.layer], layer = pick?.url && !(pick.nl && !all.every(inNL)) ? pick : LAYERS.osm, img = await background(x0, y0, k, layer);
  if (!img && all.length < 2) return '';
  const P = p => { const [x, y] = world(p); return [((x - x0) * k).toFixed(1), ((y - y0) * k).toFixed(1)]; };
  const px = k / metres, nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000].filter(n => n * px <= 180).at(-1) || 1;
  const credit = img ? layer.attr.replace(/<[^>]*>/g, '').replace(/&copy;/g, '©') : '', halo = 'stroke="#fff" stroke-width="4" stroke-linejoin="round" paint-order="stroke"';
  return `<svg class="plan" viewBox="0 0 ${W} ${H}" role="img" aria-label="${L('Situatieschets', 'Site plan')}">
    ${img ? `<image href="${img}" width="${W}" height="${H}"/>` : ''}
    ${live.filter(i => i.pts).flatMap(i => segments(i.pts)).map(s => { const d = s.map(p => P(p).join()).join(' '); return `<polyline points="${d}" fill="none" stroke="#fff" stroke-width="7"/><polyline points="${d}" fill="none" stroke="#0D1D2C" stroke-width="5"/><polyline points="${d}" fill="none" stroke="${trackColor()}" stroke-width="3"/>`; }).join('')}
    ${live.filter(i => i.dist?.a).map(i => { const [a, b] = [P(i.dist.a), P(i.dist.b)], l = `x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"`; return `<line ${l} stroke="#fff" stroke-width="5" stroke-opacity=".85"/><line ${l} stroke="#0D1D2C" stroke-width="2"/><text x="${(+a[0] + +b[0]) / 2}" y="${(+a[1] + +b[1]) / 2 + 20}" text-anchor="middle" font-weight="600" ${halo}>${gpsDist(i.dist.m)}</text>`; }).join('')}
    ${live.filter(i => i.pos).map(i => { const [x1, y] = P(i.pos), x = +x1 + 24 * stackIndex(live, i); return `<rect x="${x - 13}" y="${y - 13}" width="26" height="26" fill="#fff"/><rect x="${x - 11}" y="${y - 11}" width="22" height="22" fill="${markerColor()}" stroke="#0D1D2C" stroke-width="1.5"/><text x="${x}" y="${+y + 4.5}" text-anchor="middle" font-weight="600" fill="${inkOn(markerColor())}">${i.no}</text>`; }).join('')}
    <rect x="10" y="${H - 42}" width="${nice * px + 20}" height="32" fill="#fff" fill-opacity=".85"/><path d="M20 ${H - 24}v6h${nice * px}v-6" fill="none" stroke="#0D1D2C" stroke-width="1.5"/><text x="20" y="${H - 28}">${gpsDist(nice)}</text>
    <rect x="${W - 42}" y="10" width="32" height="56" fill="#fff" fill-opacity=".85"/><path d="M${W - 26} 46V16m-6 8 6-8 6 8" fill="none" stroke="#0D1D2C" stroke-width="1.5"/><text x="${W - 26}" y="61" text-anchor="middle">N</text>
    ${credit ? `<text x="${W - 6}" y="${H - 6}" text-anchor="end" font-size="9" ${halo}>${credit}</text>` : ''}</svg>`;
}
