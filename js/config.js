// What an organisation sets up: country, name and evidence codes. Shared between phones as one settings file.
import { L, settings, lang } from './ui.js';
import * as store from './store.js';

// Google client ID for the sync with Google Drive. Not a secret. An organisation can fill in its own in the app.
export const DRIVE_CLIENT = '626203252652-908ltmfqpvsahipv8i7dpdalm9iur8nu.apps.googleusercontent.com';
export const org = () => ({ name: '', country: '', scheme: 'auto', pattern: '', drive: '', ...settings.org });
export const COUNTRIES = 'AL AD AT BE BA BG BY CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK'.split(' ');
export const countryName = c => { if (!c) return ''; try { return new Intl.DisplayNames([lang(), 'en'], { type: 'region' }).of(c); } catch { return c; } };

// ---------- evidence codes ----------
export const hasNo = p => /\{NO[234]?\}/.test(p);
export const DEFAULT_PATTERN = '{CASE}-{NO3}';
export const SCHEMES = {
  auto: { name: () => L('Automatisch: zaaknummer en volgnummer', 'Automatic: case number and sequence number') },
  custom: { name: () => L('Automatisch: eigen patroon', 'Automatic: own pattern') },
  // SIN labels are printed and issued in advance, so the app checks the shape but never makes one up.
  sin: { name: () => L('Nederland: SIN van het label (AAAA1234NL)', 'Netherlands: SIN from the label (AAAA1234NL)'), manual: true, test: c => /^[A-Z]{4}\d{4}NL$/.test(c) },
  manual: { name: () => L('Zelf invoeren', 'Enter by hand'), manual: true },
};
export const scheme = () => SCHEMES[org().scheme] || SCHEMES.auto;
export const tidyCode = c => { const t = String(c || '').normalize('NFC').trim(); return org().scheme === 'sin' ? t.toUpperCase().replace(/[\s.-]/g, '') : t; };
const initials = n => String(n || '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').toUpperCase();
export function fillPattern(pattern, { ref, cat, no, by, at = new Date() }) {
  const o = org(), p = (n, l) => String(n).padStart(l, '0');
  const v = { CASE: ref, NO: no, NO2: p(no, 2), NO3: p(no, 3), NO4: p(no, 4), YYYY: at.getFullYear(), YY: p(at.getFullYear() % 100, 2), MM: p(at.getMonth() + 1, 2), DD: p(at.getDate(), 2), CAT: (cat || 'other').slice(0, 3).toUpperCase(), ORG: o.name.replace(/\s+/g, ''), COUNTRY: o.country, INIT: initials(by) };
  return pattern.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);
}
export async function newCode(kase, cat, by) {
  if (scheme().manual) return '';
  const pattern = org().scheme === 'custom' && hasNo(org().pattern) ? org().pattern : DEFAULT_PATTERN;
  const used = new Set((await store.allCodes()).map(c => c.code.toLowerCase()));
  let no = (await store.getItems(kase.id)).filter(i => i.type === 'evidence').length + 1, code;
  do code = fillPattern(pattern, { ref: kase.ref, cat, no: no++, by }); while (used.has(code.toLowerCase()));
  return code;
}
// Returns a message when the code cannot be used.
export async function codeProblem(code, itemId) {
  if (!code) return '';
  if (scheme().test && !scheme().test(code)) return L('Deze code heeft niet de juiste vorm: vier letters, vier cijfers en NL.', 'This code does not have the right form: four letters, four digits and NL.');
  return (await store.allCodes()).some(c => c.id !== itemId && c.code.toLowerCase() === code.toLowerCase()) ? L('Deze code is al gebruikt voor een ander spoor.', 'This code is already used for other evidence.') : '';
}

// ---------- colours on the map ----------
export const COLORS = { gold: '#E8B625', magenta: '#FF2FA0', cyan: '#19D3F3', orange: '#FF7A00', red: '#E53935', lime: '#B6FF3B', white: '#FFFFFF' };
export const colorName = c => ({ gold: L('Goud', 'Gold'), magenta: L('Magenta', 'Magenta'), cyan: L('Cyaan', 'Cyan'), orange: L('Oranje', 'Orange'), red: L('Rood', 'Red'), lime: L('Limoen', 'Lime'), white: L('Wit', 'White') })[c];
export const markerColor = () => COLORS[settings.markerColor] || COLORS.gold;
export const trackColor = () => COLORS[settings.trackColor] || COLORS.magenta;
export const inkOn = c => ['#E53935', '#FF2FA0'].includes(c) ? '#FFFFFF' : '#0D1D2C';
export const applyColors = () => { const s = document.documentElement.style; s.setProperty('--mk', markerColor()); s.setProperty('--mki', inkOn(markerColor())); };
