// Pure geodesy helpers. No DOM, so they can be tested with `node --test`.
const R = 6371008.8, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
export const norm360 = d => ((d % 360) + 360) % 360;

export function haversine(a, b) {
  const dp = rad(b.lat - a.lat), dl = rad(b.lon - a.lon);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function bearing(a, b) {
  const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon);
  return norm360(deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))));
}
export function destination(a, brg, dist) {
  const d = dist / R, t = rad(brg), p = rad(a.lat);
  const p2 = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(t));
  return { lat: deg(p2), lon: a.lon + deg(Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(p2))) };
}
// Weighted mean of GPS samples (weight 1/acc²). The reported accuracy is the weighted mean
// of the samples' own accuracy: averaging does not remove systematic GPS error, so we do
// not claim that it does.
export function average(samples) {
  if (!samples.length) return null;
  const best = Math.min(...samples.map(s => s.acc));
  const use = samples.filter(s => s.acc <= Math.max(best * 3, 5));
  let w = 0, lat = 0, lon = 0, acc = 0, aw = 0, alt = 0;
  for (const s of use) {
    const k = 1 / Math.max(s.acc, 0.5) ** 2;
    w += k; lat += s.lat * k; lon += s.lon * k; acc += s.acc * k;
    if (s.alt != null) { alt += s.alt * k; aw += k; }
  }
  return { lat: lat / w, lon: lon / w, acc: acc / w, alt: aw ? alt / aw : null, n: use.length, ts: use[use.length - 1].ts };
}
// How many earlier records sit within 3 m: used to fan out markers that would hide each other.
export const stackIndex = (list, i) => list.slice(0, list.indexOf(i)).filter(o => o.pos && i.pos && haversine(o.pos, i.pos) < 3).length;

// Combined uncertainty of a distance between two positions; null when either is unknown.
export const combinedError = (a, b) => (a.acc == null || b.acc == null) ? null : Math.hypot(a.acc, b.acc);

// `g` on a point marks a gap in reception: the jump to that point is not counted.
export const pathLength = pts => pts.reduce((s, p, i) => s + (i && !p.g ? haversine(pts[i - 1], p) : 0), 0);

// WGS84 -> Dutch RD New (EPSG:28992), Schreutelkamp & Strang van Hees approximation (sub-metre inside NL).
export function toRD({ lat, lon }) {
  if (lat < 50.6 || lat > 53.7 || lon < 3.2 || lon > 7.3) return null;
  const p = 0.36 * (lat - 52.15517440), l = 0.36 * (lon - 5.38720621);
  const sum = c => c.reduce((s, [i, j, k]) => s + k * p ** i * l ** j, 0);
  return {
    x: 155000 + sum([[0,1,190094.945],[1,1,-11832.228],[2,1,-114.221],[0,3,-32.391],[1,0,-0.705],[3,1,-2.340],[1,3,-0.608],[0,2,-0.008],[2,3,0.148]]),
    y: 463000 + sum([[1,0,309056.544],[0,2,3638.893],[2,0,73.077],[1,2,-157.984],[3,0,59.788],[0,1,0.433],[2,2,-6.439],[1,1,-0.032],[0,4,0.092],[1,4,-0.054]]),
  };
}
// Compass heading from W3C device orientation angles (absolute). Works with the phone flat
// (direction of the top of the screen) and upright (direction the rear camera points).
export function headingFromEuler(alpha, beta, gamma, screenAngle = 0) {
  const a = rad(alpha), b = rad(beta), g = rad(gamma), s = rad(screenAngle);
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  const X = [cA * cG - sA * sB * sG, cG * sA + cA * sB * sG];
  const Y = [-cB * sA, cA * cB];
  const cam = [-(cG * sA * sB + cA * sG), -(sA * sG - cA * cG * sB)];
  const up = [X[0] * Math.sin(s) + Y[0] * Math.cos(s), X[1] * Math.sin(s) + Y[1] * Math.cos(s)];
  const v = Math.hypot(...cam) > Math.hypot(...up) ? cam : up;
  return norm360(deg(Math.atan2(v[0], v[1])));
}
// Length on a photo from a reference of known length in the same plane.
// `slop` is how far (in image pixels) a handle may be off the true edge.
export function photoLength(ref1, ref2, m1, m2, refLen, slop) {
  const r = Math.hypot(ref2.x - ref1.x, ref2.y - ref1.y), m = Math.hypot(m2.x - m1.x, m2.y - m1.y);
  if (!r || !m || !(refLen > 0)) return null;
  const len = refLen * m / r, e = Math.SQRT2 * slop;
  return { len, err: len * Math.hypot(e / r, e / m) };
}
