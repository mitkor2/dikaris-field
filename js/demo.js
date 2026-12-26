// Clearly labelled example case with made-up data.
import { save, uid } from './store.js';
import { destination } from './geo.js';
import { L } from './ui.js';
export async function makeDemo() {
  const by = L('Voorbeeld', 'Example'), o = { lat: 52.18420, lon: 6.94150 }, at = (b, d, acc = 3.5) => ({ ...destination(o, b, d), acc, alt: null, src: 'gps-avg', n: 20, ts: new Date().toISOString() });
  const kase = await save({ kase: { id: uid(), demo: true, by, ref: L('VOORBEELD-001', 'EXAMPLE-001'), title: L('Dode buizerd bij het ven', 'Dead buzzard near the pond'), area: 'Aamsveen, Enschede', note: L('Verzonnen zaak om de app te bekijken. Alle gegevens zijn fictief.', 'Made-up case to explore the app. All data is fictional.') }, action: 'case created', by });
  const add = i => save({ kase, item: { id: uid(), caseId: kase.id, note: '', photos: [], by, ...i }, action: 'created', by });
  const a = at(0, 0), b = at(74, 63, 4.1), t = Date.now() - 24e5;
  await add({ type: 'track', title: L('Aanlooproute', 'Approach route'), pts: [[248, 210], [252, 170], [246, 128], [255, 92], [262, 55], [270, 20], [0, 0]].map(([g, d], n) => ({ ...destination(o, g, d), acc: 4, ts: new Date(t + n * 5e4).toISOString() })) });
  await add({ type: 'evidence', cat: 'carcass', code: 'EXAMPLE-001-001', title: L('Buizerd, volwassen', 'Buzzard, adult'), pos: a, seal: 'DK-004417', note: L('Ligt op de buik, vleugels gespreid. Geen zichtbare schotwond.', 'Lying face down, wings spread. No visible gunshot wound.') });
  await add({ type: 'evidence', cat: 'poison', code: 'EXAMPLE-001-002', title: L('Stuk vlees met korrels', 'Piece of meat with granules'), pos: b, seal: 'DK-004418', note: L('Blauwe korrels. Alleen met handschoenen aangeraakt.', 'Blue granules. Touched with gloves only.') });
  await add({ type: 'evidence', cat: 'tyre', code: 'EXAMPLE-001-003', title: L('Bandenspoor op zandpad', 'Tyre track on sand path'), pos: at(118, 96, 4.8) });
  await add({ type: 'distance', title: L('Buizerd tot aas', 'Buzzard to bait'), pos: null, dist: { method: 'gps', m: 63, err: Math.hypot(3.5, 4.1), bearing: 74, a: { lat: a.lat, lon: a.lon, acc: 3.5, item: 2, label: '2' }, b: { lat: b.lat, lon: b.lon, acc: 4.1, item: 3, label: '3' } } });
  await add({ type: 'bearing', title: L('Rijrichting voertuig', 'Vehicle direction of travel'), pos: at(118, 99, 4.8), heading: { mag: 152, decl: 0, true: 152, src: 'manual' } });
  return kase;
}
