import * as Lf from '../vendor/leaflet.js';
import { $, L, settings, esc, gpsDist, num, toast, ask, sheet, lang } from './ui.js';
import { gps, compass, tracker } from './sensors.js';
import { destination, stackIndex } from './geo.js';
import { segments } from './export.js';
import { markerColor, trackColor } from './config.js';

const PDOK = 'Kaart: <a href="https://www.pdok.nl" target="_blank" rel="noopener">PDOK / Kadaster</a>';
const OSM = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
export const LAYERS = {
  // OpenStreetMap forbids bulk downloads: viewed tiles are kept, areas cannot be saved ahead.
  osm: { name: () => L('Kaart (OpenStreetMap)', 'Map (OpenStreetMap)'), url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, attr: OSM },
  // Esri does not allow its images to be stored, so sw.js leaves this layer out of the tile cache.
  sat: { name: () => L('Satelliet', 'Satellite'), url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 18, attr: 'Esri, Maxar, Earthstar Geographics, GIS User Community' },
  topo: { name: () => L('Terrein en hoogtelijnen', 'Terrain and contours'), url: 'https://tile.opentopomap.org/{z}/{x}/{y}.png', max: 17, attr: OSM + ', SRTM | &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)' },
  nl: { name: () => L('Topografie Nederland', 'Netherlands topographic'), url: 'https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png', max: 19, attr: PDOK, save: true, nl: true },
  photo: { name: () => L('Luchtfoto Nederland', 'Netherlands aerial photo'), url: 'https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/{z}/{x}/{y}.jpeg', max: 21, attr: PDOK, save: true, nl: true },
  none: { name: () => L('Geen achtergrond', 'No background') },
};
export const inNL = p => p.lat > 50.7 && p.lat < 53.6 && p.lon > 3.3 && p.lon < 7.25;

export function createMap(el, { items, onpick, center }) {
  const m = Lf.map(el, { zoomControl: false, attributionControl: true, maxZoom: 21 }); m.attributionControl.setPrefix(false);
  Lf.control.scale({ imperial: false }).addTo(m);
  let layer, key; const offs = [];
  const setLayer = k => { layer?.remove(); layer = null; key = k; const c = LAYERS[k]; if (c.url) layer = Lf.tileLayer(c.url, { maxZoom: 21, maxNativeZoom: c.max, attribution: c.attr, crossOrigin: 'anonymous' }).addTo(m); };
  const live = items.filter(i => !i.withdrawn), pts = live.flatMap(i => [i.pos, i.dist?.a, i.dist?.b, ...(i.pts || [])]).filter(Boolean), ll = p => [p.lat, p.lon];
  const first = center || pts[0] || gps.last; // The Dutch layers are empty abroad: fall back to the world map there.
  const usable = p => settings.layer in LAYERS && !(LAYERS[settings.layer].nl && p && !inNL(p)) ? settings.layer : 'osm'; setLayer(usable(first));
  // Dark and white edges keep a line readable on a light map as well as on dark satellite images.
  const cased = (g, c, w = 4) => [[w + 5, '#fff'], [w + 3, '#0D1D2C'], [w, c]].map(([weight, color]) => Lf.polyline(g, { color, weight }).addTo(m));
  for (const i of live) {
    const pick = o => o.on('click', () => onpick?.(i));
    if (i.pts) segments(i.pts).forEach(s => cased(s.map(ll), trackColor()).forEach(pick));
    if (i.dist?.a) { const g = [ll(i.dist.a), ll(i.dist.b)]; Lf.polyline(g, { color: '#fff', weight: 6, opacity: .8, interactive: false }).addTo(m); pick(Lf.polyline(g, { color: '#0D1D2C', weight: 2.5 })).bindTooltip(gpsDist(i.dist.m), { permanent: true, direction: 'bottom', offset: [0, 16], className: 'tip' }).addTo(m); }
    if (!i.pos) continue;
    if (i.heading) { const e = destination(i.pos, i.heading.true, i.type === 'bearing' ? 150 : 25); cased([ll(i.pos), ll(e)], markerColor(), 3); Lf.circleMarker(ll(e), { radius: 5, color: '#0D1D2C', weight: 2, fillColor: markerColor(), fillOpacity: 1, interactive: false }).addTo(m); }
    if (i.type === 'evidence' && i.pos.acc) Lf.circle(ll(i.pos), { radius: i.pos.acc, color: markerColor(), weight: 2, opacity: .9, fillColor: markerColor(), fillOpacity: .15, interactive: false }).addTo(m);
    const mk = pick(Lf.marker(ll(i.pos), { icon: Lf.divIcon({ className: 'pin', html: `<span class="no ${esc(i.type)}">${esc(i.no)}</span>`, iconSize: [34, 34], iconAnchor: [17 - 30 * stackIndex(live, i), 17] }), title: `${i.no} ${i.title || ''}`, keyboard: true })).addTo(m);
    if (i.tag) mk.bindTooltip(esc(i.tag), { permanent: true, direction: 'bottom', offset: [0, 16], className: 'tip' });
  }
  const fit = () => { if (pts.length > 1) m.fitBounds(pts.map(ll), { padding: [50, 50], maxZoom: 18, animate: false }); else if (first) m.setView(ll(first), 17); else m.setView([51, 12], 4); };
  if (center) m.setView(ll(center), 18); else fit();
  // own position, heading and running track
  let dot, ring, auto = !first; const track = cased([], trackColor());
  const drawTrack = s => track.forEach(t => t.setLatLngs(s ? segments(s.pts).map(x => x.map(ll)) : [])); drawTrack(tracker.state); offs.push(tracker.on(drawTrack));
  const here = p => {
    if (!p) return;
    if (!dot) { ring = Lf.circle(ll(p), { radius: p.acc, color: '#122E4A', weight: 1, fillOpacity: .1, interactive: false }).addTo(m); dot = Lf.marker(ll(p), { icon: Lf.divIcon({ className: 'me', html: '<i></i>', iconSize: [22, 22] }), interactive: false, zIndexOffset: -100 }).addTo(m); }
    dot.setLatLng(ll(p)); ring.setLatLng(ll(p)).setRadius(p.acc);
    if (auto) { auto = false; if (usable(p) !== key) setLayer(usable(p)); m.setView(ll(p), 17); }
  };
  here(gps.fresh(60000)); offs.push(gps.on(here));
  offs.push(compass.on(h => { const i = dot?.getElement()?.firstChild; if (i) { i.className = 'h'; i.style.transform = `rotate(${compass.heading?.true ?? h}deg)`; } }));
  const ro = new ResizeObserver(() => m.invalidateSize()); ro.observe(el);
  return {
    map: m, fit, get key() { return key; }, center: () => { const c = m.getCenter().wrap(); return { lat: c.lat, lon: c.lng }; },
    locate() { compass.needsTap() || compass.start(); const p = gps.fresh(60000); if (p) m.setView(ll(p), Math.max(m.getZoom(), 17)); return !!p; },
    async chooseLayer() {
      const r = await sheet(`<h2>${L('Kaartlaag', 'Map layer')}</h2><div class="opts">${Object.entries(LAYERS).map(([k, c]) => `<button value="${k}" ${k === key ? 'class="sel"' : ''}><span>${c.name()}</span></button>`).join('')}</div>`);
      if (r) { settings.layer = r.value; setLayer(r.value); }
    },
    destroy() { offs.forEach(f => f()); ro.disconnect(); m.remove(); },
  };
}

// Save the visible area, from the current zoom down to walking detail.
export async function saveArea({ map, key }) {
  const c = LAYERS[key];
  if (!c.save) return toast(L('Alleen de Nederlandse kaarten kunt u vooraf bewaren. Van OpenStreetMap en de terreinkaart blijft bewaard wat u hebt bekeken. Satellietbeelden hebben internet nodig.', 'Only the Dutch maps can be saved ahead. For OpenStreetMap and the terrain map, what you have viewed is kept. Satellite images need a connection.'), true);
  const b = map.getBounds(), urls = [], z0 = Math.max(6, Math.round(map.getZoom())), MAX = 2000;
  const X = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z), Y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * 2 ** z); };
  let top = z0;
  for (let z = z0; z <= Math.min(18, c.max); z++) {
    const l = []; for (let x = X(b.getWest(), z); x <= X(b.getEast(), z); x++) for (let y = Y(b.getNorth(), z); y <= Y(b.getSouth(), z); y++) { l.push(c.url.replace('{z}', z).replace('{x}', x).replace('{y}', y)); if (urls.length + l.length > MAX) break; }
    if (urls.length + l.length > MAX) break; urls.push(...l); top = z;
  }
  if (top < Math.min(16, c.max)) return toast(L('Dit gebied is te groot. Zoom verder in.', 'This area is too large. Zoom in further.'), true);
  if (!await ask(L('Gebied offline bewaren?', 'Save this area for offline use?'), `${c.name()}. ` + L('Kaartdelen: {n}, ongeveer {mb} MB.', 'Map tiles: {n}, about {mb} MB.', { n: num(urls.length), mb: num(Math.max(1, urls.length * 0.025)) }), L('Bewaren', 'Save'))) return;
  const cache = await caches.open('df-tiles'); let n = 0, bad = 0; const q = [...urls];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let u; (u = q.pop());) { try { if (!await cache.match(u)) { const r = await fetch(u, { mode: 'cors' }); if (r.ok) await cache.put(u, r); else bad++; } } catch { bad++; } if (++n % 25 === 0) toast(`${L('Kaart bewaren', 'Saving map')} ${Math.round(n / urls.length * 100)}%`); }
  }));
  toast(bad ? L('Niet opgehaalde kaartdelen: {bad} van {n}. Probeer het opnieuw met internet.', 'Map tiles not fetched: {bad} of {n}. Try again with a connection.', { bad, n: urls.length }) : L('Gebied is offline beschikbaar', 'Area is available offline'), !!bad);
}
