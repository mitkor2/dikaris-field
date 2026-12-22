// Lists every text in the app and checks the language files against it: node tools/strings.mjs [--list]
import { readFileSync, readdirSync } from 'node:fs';
const root = new URL('..', import.meta.url), q = String.raw`'((?:[^'\\]|\\.)*)'`, un = s => s.replace(/\\(.)/g, '$1'), all = new Map();
for (const f of readdirSync(new URL('js', root)).filter(f => f.endsWith('.js'))) {
  const s = readFileSync(new URL('js/' + f, root), 'utf8');
  for (const m of s.matchAll(new RegExp(String.raw`\bL\(\s*${q},\s*${q}`, 'g'))) all.set(un(m[2]), un(m[1]));
  if (f === 'labels.js') for (const m of s.matchAll(new RegExp(String.raw`\[${q}, ${q}`, 'g'))) all.set(un(m[2]), un(m[1]));
}
if (process.argv.includes('--list')) { let n = 0; for (const [en, nl] of all) console.log(`${++n}|${en}|${nl}`); process.exit(); }
let bad = 0; const say = (...a) => { bad++; console.log(...a); }, marks = s => (s.match(/\{\w+\}|<br>/g) || []).sort().join();
for (const f of readdirSync(new URL('js/lang', root))) {
  const d = JSON.parse(readFileSync(new URL('js/lang/' + f, root), 'utf8'));
  for (const en of all.keys()) { if (!d[en]) say(f, 'missing:', en); else if (marks(d[en]) !== marks(en)) say(f, 'placeholders differ:', en, '=>', d[en]); else if (/["<>]/.test(d[en].replaceAll('<br>', ''))) say(f, 'unsafe character:', d[en]); }
  for (const k of Object.keys(d)) if (!all.has(k)) say(f, 'unused:', k);
  if (d['N,NE,E,SE,S,SW,W,NW']?.split(',').length !== 8) say(f, 'compass letters');
}
console.log(all.size, 'texts,', bad, 'problems'); process.exit(bad ? 1 : 0);
