export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const settings = new Proxy({}, {
  get: (_, k) => { try { return JSON.parse(localStorage.getItem('df.' + k)); } catch { return null; } },
  set: (_, k, v) => { localStorage.setItem('df.' + k, JSON.stringify(v)); return true; },
});
// English is the source text and the fallback. Dutch sits next to it in the code; the other languages
// are in js/lang/<code>.json, keyed by the English text.
export const LANGS = { en: 'English', sq: 'Shqip', be: 'Беларуская', bs: 'Bosanski', bg: 'Български', ca: 'Català', cs: 'Čeština', da: 'Dansk', de: 'Deutsch', et: 'Eesti', el: 'Ελληνικά', es: 'Español', fr: 'Français', ga: 'Gaeilge', hr: 'Hrvatski', is: 'Íslenska', it: 'Italiano', lv: 'Latviešu', lb: 'Lëtzebuergesch', lt: 'Lietuvių', hu: 'Magyar', mk: 'Македонски', mt: 'Malti', nl: 'Nederlands', nb: 'Norsk', pl: 'Polski', pt: 'Português', ro: 'Română', ru: 'Русский', sr: 'Српски', sk: 'Slovenčina', sl: 'Slovenščina', fi: 'Suomi', sv: 'Svenska', tr: 'Türkçe', uk: 'Українська' };
let dict = {};
// A Dutch official report is made in Dutch, whatever the language of the app.
let forced = null;
export const inLanguage = async (l, f) => { forced = l; try { return await f(); } finally { forced = null; } };
export const lang = () => forced || (settings.lang in LANGS ? settings.lang : 'en');
export async function loadLang() {
  const l = lang(); document.documentElement.lang = l; dict = {};
  if (l !== 'en' && l !== 'nl') try { dict = await (await fetch(`js/lang/${l}.json`)).json(); } catch (e) { console.warn('language not loaded', l, e); }
}
export const L = (nl, en, v) => { const s = lang() === 'nl' ? nl : dict[en] || en; return v ? s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '') : s; };
const loc = () => lang() === 'nl' ? 'nl-NL' : lang() === 'en' ? 'en-GB' : lang();
export const num = (v, d = 0) => Number(v).toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d });
export const when = ts => new Date(ts).toLocaleString(loc(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const clock = ts => new Date(ts).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
export const dist = m => m < 1 ? num(m * 100, 1) + ' cm' : m < 100 ? num(m, 2) + ' m' : m < 1000 ? num(m, 0) + ' m' : num(m / 1000, 2) + ' km';
export const gpsDist = m => m < 1000 ? num(m, m < 100 ? 1 : 0) + ' m' : num(m / 1000, 2) + ' km';
export const coord = p => `${Number(p.lat).toFixed(6)}, ${Number(p.lon).toFixed(6)}`;
export const cardinal = d => L('N,NO,O,ZO,Z,ZW,W,NW', 'N,NE,E,SE,S,SW,W,NW').split(',')[Math.round(d / 45) % 8];
export const degs = d => String(Math.round(d) % 360).padStart(3, '0') + '°';

export const uidShort = p => p + '-' + crypto.randomUUID().slice(0, 8).toUpperCase();

// Thin line icons with one gold accent (.a), after the icons on dikaris.nl
const I = {
  evidence: '<path d="M5 20 9.5 6h5L19 20z"/><path class="a" d="M10.5 11 12 10v6"/>',
  camera: '<path d="M3 8h4l1.6-2.5h6.8L17 8h4v11H3z"/><circle class="a" cx="12" cy="13" r="3.4"/>',
  note: '<path d="M5 3h14v13l-5 5H5z"/><path d="M14 21v-5h5"/><path class="a" d="M8.5 8h7M8.5 12h5"/>',
  ruler: '<path d="M2.5 15.5 15.5 2.5l6 6-13 13z"/><path class="a" d="m6 12 2.5 2.5M9 9l1.8 1.8M12 6l2.5 2.5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path class="a" d="m15.5 8.5-2 5-5 2 2-5z"/>',
  track: '<circle class="a" cx="5" cy="19" r="2"/><circle class="a" cx="19" cy="5" r="2"/><path d="M7 19h8.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H17"/>',
  map: '<path d="m3 6 6-2.5 6 2.5 6-2.5v14.5L15 20.5 9 18l-6 2.5zM9 3.5V18"/><path class="a" d="M15 6v14.5"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12"/><path class="a" d="M4 6h1M4 12h1M4 18h1"/>',
  file: '<path d="M5 3h10l4 4v14H5z"/><path class="a" d="m9 13 2.2 2.2L15.5 11"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle class="a" cx="15" cy="7" r="2"/><circle class="a" cx="9" cy="17" r="2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path class="a" d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', video: '<rect x="3" y="6" width="12" height="12"/><path class="a" d="m15 10.5 6-3.5v10l-6-3.5"/>',
  book: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/><path class="a" d="M14.5 8.5h3M14.5 12h3"/>', ar: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path class="a" d="M12 12v9M12 12 4 7.5M12 12l8-4.5"/>', org: '<path d="M4 21V7l8-4 8 4v14z"/><path class="a" d="M9 21v-5h6v5M9 10h1M14 10h1"/>',
  more: '<circle class="a" cx="12" cy="5" r="1.4"/><circle class="a" cx="12" cy="12" r="1.4"/><circle class="a" cx="12" cy="19" r="1.4"/>',
  edit: '<path d="M4 20l1-5L16 4l4 4L9 19z"/><path class="a" d="m13.5 6.5 4 4"/>', share: '<path d="M5 11v10h14V11"/><path class="a" d="M12 15V3m-4 4 4-4 4 4"/>',
  trash: '<path d="M5 7l1 14h12l1-14M9 7V3h6v4"/><path class="a" d="M3 7h18"/>', lock: '<path d="M5 11h14v10H5z"/><path class="a" d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>', plus: '<path d="M12 4v16M4 12h16"/>', close: '<path d="m5 5 14 14M19 5 5 19"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path class="a" d="m3 12.5 9 5 9-5"/>',
  locate: '<circle cx="12" cy="12" r="6.5"/><path d="M12 2v3.5M12 18.5V22M2 12h3.5M18.5 12H22"/><circle class="a" cx="12" cy="12" r="1.6"/>',
  save: '<path d="M4 16v5h16v-5"/><path class="a" d="M12 3v12m-4.5-4.5L12 15l4.5-4.5"/>', fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
};
export const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

let tt;
export function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  // re-open as popover so it sits above an open dialog
  try { t.hidePopover(); } catch {} t.showPopover?.();
  clearTimeout(tt); tt = setTimeout(() => { try { t.hidePopover(); } catch {} }, bad ? 6000 : 3200);
}
// Unsaved input anywhere, also in an open dialog. The router asks before leaving, and only then tells dialogs to close ("leave").
export const form = { dirty: false };
// Numbers typed by hand: a comma or a point for decimals and nothing else, so 3 cm never becomes 3 metres.
export const parseNum = s => { const t = String(s ?? '').trim(); return /^-?\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : NaN; };
// Modal sheet. Resolves with the clicked button's value, or null when dismissed.
// check(data, dialog) may keep the sheet open by returning false, so nothing typed is lost.
export function sheet(html, onopen, check) {
  return new Promise(ok => {
    const d = document.createElement('dialog'), was = form.dirty; let touched = false; d.className = 'sheet'; d.innerHTML = `<form method="dialog">${html}</form>`;
    document.body.append(d); const f = $('form', d), h = $('h2', d); if (h) d.setAttribute('aria-label', h.textContent);
    // Cancel must not be the button that Enter presses.
    $$('button[value=""]', d).forEach(b => { b.type = 'button'; b.onclick = () => d.close(''); });
    f.addEventListener('input', () => { touched = form.dirty = true; });
    if (check) f.onsubmit = async e => { e.preventDefault(); const v = e.submitter?.value; if (v && await check(Object.fromEntries(new FormData(f)), d)) d.close(v); };
    d.addEventListener('click', e => { if (e.target === d && !touched) d.close(''); });
    let asking = false; d.addEventListener('cancel', async e => { if (e.target !== d || !touched) return; e.preventDefault(); if (asking) return; asking = true; if (await sureToLeave()) d.close(''); asking = false; });
    const nav = () => d.close(''); addEventListener('leave', nav);
    d.addEventListener('close', () => { removeEventListener('leave', nav); form.dirty = was; const data = Object.fromEntries(new FormData(f)); d.remove(); ok(d.returnValue ? { value: d.returnValue, data } : null); });
    d.returnValue = ''; d.showModal(); onopen?.(d);
  });
}
export const ask = (title, body, yes, { danger, input, required } = {}) => sheet(`<h2>${esc(title)}</h2><p>${esc(body)}</p>
  ${input ? `<label class="fld"><span>${esc(input)}</span><input name="text" ${required ? 'required' : ''} autocomplete="off"></label>` : ''}
  <div class="row"><button class="btn ghost" value="">${L('Annuleren', 'Cancel')}</button><button class="btn ${danger ? 'danger' : ''}" value="ok">${esc(yes)}</button></div>`, null, required && (d => !!d.text.trim() || fillIn()))
  .then(r => r && r.value === 'ok' ? r.data : null);
export const fillIn = () => { toast(L('Vul alle verplichte velden in.', 'Fill in all required fields.'), true); return false; };
export const sureToLeave = () => ask(L('Niet bewaard', 'Not saved'), L('Als u nu weggaat, is deze invoer weg.', 'If you leave now, this entry is lost.'), L('Weggaan', 'Leave'), { danger: true });
