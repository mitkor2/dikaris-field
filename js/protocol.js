// Forensic protocols: the library, reading and ticking one, and what a record keeps about its use.
import { $, $$, L, lang, esc, icon, sheet, toast, settings, uidShort } from './ui.js';
import { PROTOCOLS, FIGS } from './protocols.js';
import { CATS, catName } from './labels.js';
import { org, countryName, COUNTRIES } from './config.js';
import * as store from './store.js';

// Built-in protocols exist in English and Dutch. Own protocols are written in one language.
export const tx = v => typeof v === 'string' ? v : v ? (lang() === 'nl' ? v.nl : v.en) || v.en || v.nl || '' : '';
export const allProtocols = async () => [...await store.listLibrary('protocol'), ...PROTOCOLS];
export const taskName = t => ({ document: L('Vastleggen', 'Documenting'), collect: L('Veiligstellen', 'Collecting'), both: L('Vastleggen en veiligstellen', 'Documenting and collecting') })[t] || '';
// Own organisation first, then own country, then general.
const rank = p => { const o = org(), low = s => String(s || '').trim().toLowerCase(); if (p.org && low(p.org) !== low(o.name)) return -1; if (p.country && p.country !== o.country) return -1; return (p.org ? 4 : 0) + (p.country ? 2 : 0) + (p.own ? 1 : 0); };
export const matching = async cat => (await allProtocols()).filter(p => p.cats?.includes(cat) && rank(p) >= 0).sort((a, b) => rank(b) - rank(a));
export const generalProtocols = async () => (await allProtocols()).filter(p => !p.cats?.length && rank(p) >= 0).sort((a, b) => rank(b) - rank(a));
export const protoLabel = p => `${tx(p.name)} · ${p.id} · v${p.version}`;
export const statusName = p => p.status === 'draft' ? L('Concept, nog niet door een deskundige beoordeeld', 'Draft, not yet reviewed by an expert') : L('Vastgesteld', 'Approved');

// The record keeps its own copy of the steps, so it still shows what was used after the protocol changes.
export const useProtocol = p => ({ id: p.id, name: tx(p.name), version: p.version, status: p.status || '', task: p.task || '', steps: (p.steps || []).map(s => ({ t: tx(s), done: null })), followed: '', deviation: '', alternative: '' });
export const FOLLOWED = { yes: () => L('Ja', 'Yes'), partly: () => L('Gedeeltelijk', 'Partially'), no: () => L('Nee', 'No') };
export const followedName = f => FOLLOWED[f]?.() || L('Niet ingevuld', 'Not answered');

export function protocolBody(p, use) {
  const list = l => l?.length ? `<ul>${l.map(x => `<li>${esc(tx(x))}</li>`).join('')}</ul>` : '';
  const fig = s => { const f = s.fig && FIGS[s.fig]; if (f) return `<figure class="fig">${f.svg}<figcaption>${esc(tx(f.cap))}</figcaption></figure>`; return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s.img || '') ? `<figure class="fig"><img src="${s.img}" alt=""></figure>` : ''; };
  return `<p class="meta">${esc(p.id)} · ${L('versie', 'version')} ${esc(p.version)}${p.date ? ' · ' + esc(p.date) : ''}${p.task ? ' · ' + esc(taskName(p.task)) : ''}${p.org ? ' · ' + esc(p.org) : ''}${p.country ? ' · ' + esc(countryName(p.country)) : ''}</p>
    ${p.status === 'draft' ? `<p class="warn">${statusName(p)}</p>` : ''}<p>${esc(tx(p.purpose))}</p>
    ${p.equipment?.length ? `<h3>${L('Benodigdheden', 'Equipment')}</h3>${list(p.equipment)}` : ''}${p.safety?.length ? `<h3>${L('Veiligheid', 'Safety')}</h3>${list(p.safety)}` : ''}
    <h3>${L('Stappen', 'Steps')}</h3><ol class="steps-l">${(p.steps || []).map((s, n) => `<li>${use ? `<label><input type="checkbox" data-s="${n}" ${use.steps[n]?.done ? 'checked' : ''}><span>${esc(tx(s))}</span></label>` : `<span>${esc(tx(s))}</span>`}${fig(s)}</li>`).join('')}</ol>
    ${tx(p.legal) ? `<p class="hint">${esc(tx(p.legal))}</p>` : ''}`;
}
// Full-screen reader. With `use`, steps can be ticked; the time of each tick is kept.
export function openProtocol(p, use) {
  return new Promise(ok => {
    const d = document.createElement('dialog'); d.className = 'full proto'; d.setAttribute('aria-label', tx(p.name));
    d.innerHTML = `<div class="repbar"><b>${esc(tx(p.name))}</b><button class="btn gold" data-c>${L('Klaar', 'Done')}</button></div><div class="wrap">${protocolBody(p, use)}</div>`;
    document.body.append(d); d.showModal(); $('.wrap', d).scrollTop = 0;
    const end = () => { removeEventListener('leave', end); d.close(); d.remove(); ok(use); }; addEventListener('leave', end); d.addEventListener('close', end);
    d.oncancel = e => { e.preventDefault(); end(); }; $('[data-c]', d).onclick = end;
    $$('[data-s]', d).forEach(b => b.onchange = () => { use.steps[b.dataset.s].done = b.checked ? new Date().toISOString() : null; });
  });
}
// Block in the evidence form: which protocol, open it, and was it followed. `state.use` holds the answer.
// Answers are remembered per category and per protocol, so switching back and forth loses nothing.
export async function protocolBlock(el, state, cat, onchange = () => {}) {
  const list = cat === '*' ? await generalProtocols() : cat ? await matching(cat) : [], key = u => u.id + '@' + u.version; state.memo ??= {}; state.last ??= {};
  if (state.use) { state.memo[key(state.use)] = state.use; if (state.cat) state.last[state.cat] = state.use; }
  if (cat && !state.use?.keep) state.use = state.last[cat] || (list[0] ? state.memo[key(list[0])] ||= useProtocol(list[0]) : null);
  state.cat = cat;
  // A record can hold a protocol that is no longer in the library in that version, or that belongs to another category: offer its own copy too.
  const held = state.use && !list.some(p => key(p) === key(state.use)); if (held) list.unshift({ ...state.use, steps: state.use.steps.map(x => x.t), held: true });
  const draw = () => {
    const u = state.use, p = u && list.find(x => key(x) === key(u));
    if (!cat) { el.innerHTML = `<p class="hint">${L('Kies een categorie om het protocol te zien.', 'Choose a category to see the protocol.')}</p>`; return; }
    if (!u) { el.innerHTML = `<p class="hint">${L('Voor deze categorie is er geen protocol.', 'There is no protocol for this category.')}</p>`; return; }
    const n = u.steps.filter(s => s.done).length;
    el.innerHTML = `<section class="pbox"><small>${L('Protocol', 'Protocol')}</small>${list.length > 1 ? `<select aria-label="${L('Protocol', 'Protocol')}">${list.map((x, i) => `<option value="${i}" ${x === p ? 'selected' : ''}>${esc(protoLabel(x))}</option>`).join('')}</select>` : `<b>${esc(u.name)}</b><small>${esc(u.id)} · v${esc(u.version)}</small>`}
      ${p?.held && cat !== '*' ? `<p class="warn">${L('Dit protocol is destijds bij deze vastlegging gekozen. Het hoort nu bij een andere categorie of er is een nieuwere versie.', 'This protocol was chosen for this record earlier. It now belongs to another category or there is a newer version.')}</p>` : ''}${p ? `<button type="button" class="btn ghost wide" data-o>${icon('list')}${cat === '*' ? L('Protocol openen', 'Open protocol') : L('Protocol bekijken', 'View collection protocol')}</button>` : ''}<small>${L('Afgevinkte stappen: {n} van {t}', 'Steps completed: {n} of {t}', { n, t: u.steps.length })}</small>
      <fieldset class="chips"><legend>${L('Is het protocol gevolgd?', 'Was the recommended protocol followed?')}</legend>${Object.keys(FOLLOWED).map(f => `<label><input type="radio" name="followed" value="${f}" ${u.followed === f ? 'checked' : ''}><span>${followedName(f)}</span></label>`).join('')}</fieldset>
      ${u.followed && u.followed !== 'yes' ? `<label class="fld"><span>${L('Waarom is ervan afgeweken?', 'Why was it not (fully) followed?')}</span><textarea data-f="deviation" rows="3">${esc(u.deviation)}</textarea></label><label class="fld"><span>${L('Wat is er in plaats daarvan gedaan?', 'What was done instead?')}</span><textarea data-f="alternative" rows="3">${esc(u.alternative)}</textarea></label>` : ''}</section>`;
    const sel = $('select', el); if (sel) sel.onchange = () => { const p2 = list[+sel.value], keep = state.use.keep; state.use = state.memo[key(p2)] ||= useProtocol(p2); if (keep) state.use.keep = true; onchange(); draw(); $('select', el)?.focus(); };
    if ($('[data-o]', el)) $('[data-o]', el).onclick = async () => { await openProtocol(p, u); onchange(); draw(); };
    $$('[name=followed]', el).forEach(r => r.onchange = () => { u.followed = r.value; onchange(); draw(); $('[name=followed]:checked', el)?.focus(); });
    $$('[data-f]', el).forEach(t => t.oninput = () => { u[t.dataset.f] = t.value; onchange(); });
  };
  draw();
}
export const finishUse = (u, by) => { if (!u) return undefined; const { keep, ...r } = u, dev = r.followed === 'yes' || !r.followed; return { ...r, deviation: dev ? '' : r.deviation.trim(), alternative: dev ? '' : r.alternative.trim(), by: r.followed ? by : '', ts: r.followed ? new Date().toISOString() : null }; };

// ---------- own protocols ----------
// From a file made by the organisation: checked field by field, because it ends up on screen and in reports.
export function checkProtocol(x) {
  const s = (v, n = 50000) => typeof v === 'string' ? v.slice(0, n) : v && typeof v === 'object' ? { en: s(v.en || '', n), nl: s(v.nl || '', n) } : '', arr = v => Array.isArray(v) ? v.slice(0, 100) : [];
  if (!x || !tx(x.name) || !arr(x.steps).length) throw new Error(L('Dit is geen geldig protocol.', 'This is not a valid protocol.'));
  return { kind: 'protocol', own: true, id: s(String(x.id || ''), 60) || uidShort('P'), version: s(String(x.version || '1'), 20), date: s(x.date, 20), status: x.status === 'draft' ? 'draft' : 'approved', cats: arr(x.cats).filter(c => Object.hasOwn(CATS, c)), task: ['document', 'collect', 'both'].includes(x.task) ? x.task : 'both', country: COUNTRIES.includes(x.country) ? x.country : '', org: s(x.org, 120), name: s(x.name, 200), purpose: s(x.purpose), equipment: arr(x.equipment).map(v => s(v)), safety: arr(x.safety).map(v => s(v)), steps: arr(x.steps).map(v => ({ ...(typeof v === 'string' ? { en: s(v), nl: s(v) } : { en: s(v.en || ''), nl: s(v.nl || '') }), ...(typeof v.fig === 'string' && Object.hasOwn(FIGS, v.fig) ? { fig: v.fig } : {}), ...(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v.img || '') ? { img: v.img } : {}) })), legal: s(x.legal) };
}
export const checkFree = p => {
  if (PROTOCOLS.some(b => b.id === p.id)) throw new Error(L('Dit protocolnummer is van een ingebouwd protocol. Kies een ander nummer.', 'This protocol number belongs to a built-in protocol. Choose another number.'));
};
export async function saveProtocol(p) {
  checkFree(p); await store.putLibrary({ ...checkProtocol(p), pid: p.id });
}
