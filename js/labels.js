import { L } from './ui.js';
export const TYPES = { evidence: ['Spoor of bewijs', 'Evidence', 'evidence'], photo: ['Foto', 'Photo', 'camera'], note: ['Notitie', 'Note', 'note'], distance: ['Afstand', 'Distance', 'ruler'], bearing: ['Richting', 'Bearing', 'compass'], track: ['Route', 'Track', 'track'] };
export const typeName = t => TYPES[t] ? L(TYPES[t][0], TYPES[t][1]) : t;
export const typeIcon = t => TYPES[t]?.[2] || 'note';
export const CATS = { carcass: ['Kadaver', 'Carcass'], snare: ['Strik of val', 'Snare or trap'], projectile: ['Kogel of huls', 'Bullet or casing'], poison: ['Aas of gif', 'Bait or poison'], print: ['Voet- of pootafdruk', 'Foot or paw print'], tyre: ['Bandenspoor', 'Tyre track'], tissue: ['Bloed of weefsel', 'Blood or tissue'], hair: ['Haar of veren', 'Hair or feathers'], object: ['Voorwerp', 'Object'], other: ['Anders', 'Other'] };
export const catName = c => CATS[c] ? L(...CATS[c]) : c;
export const actionName = a => ({ 'case created': L('Zaak aangemaakt', 'Case created'), created: L('Vastgelegd', 'Recorded'), edited: L('Aangepast', 'Edited'), withdrawn: L('Ingetrokken', 'Withdrawn'), closed: L('Zaak gesloten', 'Case closed'), reopened: L('Zaak heropend', 'Case reopened'), exported: L('Geëxporteerd', 'Exported') })[a] || a;
export const describeProblems = ps => ps.map(p => ({ log: L('logregel ', 'log entry ') + p.seq, item: L('vastlegging ', 'record ') + p.no, photo: L('foto bij ', 'photo at ') + p.no, case: L('zaakgegevens', 'case details'), missing: L('ontbrekende vastlegging', 'missing record') })[p.kind]).join(', ');
