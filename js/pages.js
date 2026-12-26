// Pages around the cases: protocol library, organisation settings, writing the report, and the passcode lock.
import { $, $$, L, lang, LANGS, esc, icon, num, when, settings, sheet, ask, toast, uidShort } from './ui.js';
import * as store from './store.js';
import { org, SCHEMES, DEFAULT_PATTERN, hasNo, fillPattern, COUNTRIES, countryName } from './config.js';
import { CATS, catName } from './labels.js';
import { FIGS } from './protocols.js';
import { allProtocols, protocolBody, openProtocol, saveProtocol, checkProtocol, checkFree, tx, taskName, statusName } from './protocol.js';
import { REPORT_PARTS, fileName } from './export.js';
import { BUILTIN, builtinDocx, listTemplates, makeReport, choices, guess } from './templates.js';
import { inspect } from './docx.js';
import * as sync from './sync.js';
import { loadStt, removeStt, sttReady } from './media.js';

const pick = accept => new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => ok(i.files[0] || null); i.oncancel = () => ok(null); i.click(); });
const fld = (n, l, v, o = '') => `<label class="fld"><span>${l}</span><input name="${n}" value="${esc(v)}" autocomplete="off" ${o}></label>`;
const area = (n, l, v, rows = 4) => `<label class="fld"><span>${l}</span><textarea name="${n}" rows="${rows}">${esc(v)}</textarea></label>`;
const countrySelect = v => `<label class="fld"><span>${L('Land', 'Country')}</span><select name="country"><option value="">${L('Niet ingesteld', 'Not set')}</option>${COUNTRIES.map(c => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => `<option value="${c}" ${c === v ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', DOCX = '.docx,' + docxType;

// ---------- protocol library ----------
export async function libraryPage(ctx, id) {
  const my = ctx.seq(), list = await allProtocols(); if (my !== ctx.seq()) return;
  if (id === 'new' || id?.startsWith('edit:')) return protocolForm(ctx, list.find(p => p.own && p.id === decodeURIComponent(id.slice(5))));
  const p = id && list.find(x => x.id === decodeURIComponent(id));
  if (p) {
    ctx.app.innerHTML = ctx.header({ back: '#/library', over: L('Protocollen', 'Protocols'), title: tx(p.name) }) + `<main class="wrap proto"><h2>${esc(tx(p.name))}</h2>${protocolBody(p)}${p.own ? `<div class="row wrapr"><a class="btn" href="#/library/edit:${encodeURIComponent(p.id)}">${L('Aanpassen', 'Edit')}</a><button class="btn ghost danger-t" id="rm">${L('Verwijderen', 'Delete')}</button></div>` : `<div class="row"><button class="btn ghost" id="cp">${L('Kopiëren en aanpassen', 'Copy and adapt')}</button></div>`}</main>` + ctx.homeNav('');
    ctx.wireCase(null, false);
    if ($('#rm')) $('#rm').onclick = ctx.guard(async () => { if (!await ask(L('Protocol verwijderen?', 'Delete this protocol?'), L('Zaken waarin het is gebruikt, houden hun eigen kopie.', 'Cases that used it keep their own copy.'), L('Verwijderen', 'Delete'), { danger: true })) return; await store.removeLibrary(p.id); ctx.go('#/library'); });
    if ($('#cp')) $('#cp').onclick = ctx.guard(async () => { const T = v => tx(v), n = { ...p, id: uidShort(p.id), version: '1', status: 'draft', org: org().name, country: org().country, name: T(p.name), purpose: T(p.purpose), legal: T(p.legal), equipment: p.equipment.map(T), safety: p.safety.map(T), steps: p.steps.map(s => ({ en: T(s), nl: T(s), fig: s.fig, img: s.img })) }; await saveProtocol(n); ctx.go('#/library/edit:' + encodeURIComponent(n.id)); });
    return;
  }
  const line = x => `<li><a href="#/library/${encodeURIComponent(x.id)}"><span class="tx"><b>${esc(tx(x.name))}</b><small>${[esc(x.id), 'v' + esc(x.version), x.cats?.length ? x.cats.map(catName).join(', ') : L('Hele zaak', 'Whole case'), taskName(x.task), esc(x.org || ''), esc(countryName(x.country)), x.status === 'draft' ? L('concept', 'draft') : ''].filter(Boolean).join(' · ')}</small></span>${icon('book')}</a></li>`;
  const own = list.filter(x => x.own), built = list.filter(x => !x.own);
  ctx.app.innerHTML = ctx.header({ back: '#/', over: 'Dikaris Field', title: L('Protocollen', 'Protocols') }) + `<main class="wrap"><p class="warn">${L('De meegeleverde protocollen zijn een concept. Laat ze door een forensisch deskundige beoordelen voordat u ze in echte zaken gebruikt.', 'The protocols that come with the app are drafts. Have a forensic expert review them before using them in real cases.')}</p>
    <label class="fld"><span>${L('Zoeken', 'Search')}</span><input id="q" type="search" autocomplete="off"></label>
    ${own.length ? `<p class="kicker">${L('Eigen protocollen', 'Own protocols')}</p><ul class="items">${own.map(line).join('')}</ul><br>` : ''}<p class="kicker">${L('Meegeleverd', 'Included')}</p><ul class="items">${built.map(line).join('')}</ul>
    <div class="row wrapr"><a class="btn" href="#/library/new">${L('Nieuw protocol', 'New protocol')}</a><button class="btn ghost" id="im">${L('Protocol importeren', 'Import protocol')}</button></div><p class="hint">${L('Alle protocollen werken zonder internet.', 'All protocols work without a connection.')}</p></main>` + ctx.homeNav('');
  ctx.wireCase(null, false);
  $('#q').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.items li').forEach(l => l.hidden = !l.textContent.toLowerCase().includes(q)); };
  $('#im').onclick = ctx.guard(async () => { const f = await pick('.json,application/json'); if (!f) return; let d; try { d = JSON.parse(await f.text()); } catch { throw new Error(L('Dit is geen geldig protocol.', 'This is not a valid protocol.')); } const l = (Array.isArray(d) ? d : d.protocols || [d]).map(checkProtocol); const old = l.filter(x => own.some(o => o.id === x.id)); if (old.length && !await ask(L('Bestaande protocollen vervangen?', 'Replace existing protocols?'), old.map(x => x.id).join(', '), L('Vervangen', 'Replace'), { danger: true })) return; l.forEach(checkFree); for (const x of l) await saveProtocol(x); toast(L('Protocollen toegevoegd: {n}', 'Protocols added: {n}', { n: l.length })); ctx.route(); });
}
function protocolForm(ctx, p) {
  const o = org(), v = p || { id: uidShort('P'), version: '1', status: 'draft', cats: [], task: 'both', country: o.country, org: o.name, equipment: [], safety: [], steps: [] };
  let steps = v.steps.map(s => ({ t: tx(s), fig: s.fig, img: s.img })); if (!steps.length) steps = [{ t: '' }];
  ctx.app.innerHTML = ctx.header({ back: p ? '#/library/' + encodeURIComponent(p.id) : '#/library', over: L('Protocollen', 'Protocols'), title: p ? L('Protocol aanpassen', 'Edit protocol') : L('Nieuw protocol', 'New protocol') }) + `<main class="wrap"><form id="f">
    ${fld('name', L('Naam', 'Name'), tx(v.name), 'required maxlength="200"')}${fld('id', L('Protocolnummer', 'Protocol number'), v.id, `required maxlength="60" ${p ? 'readonly' : ''}`)}${fld('version', L('Versie', 'Version'), v.version, 'required maxlength="20"')}
    <label class="fld"><span>${L('Status', 'Status')}</span><select name="status"><option value="draft">${statusName({ status: 'draft' })}</option><option value="approved" ${v.status !== 'draft' ? 'selected' : ''}>${statusName({})}</option></select></label>
    <label class="fld"><span>${L('Taak', 'Task')}</span><select name="task">${['both', 'document', 'collect'].map(t => `<option value="${t}" ${t === v.task ? 'selected' : ''}>${taskName(t)}</option>`).join('')}</select></label>
    <fieldset class="chips"><legend>${L('Voor welke categorie? Kies niets voor de hele zaak.', 'For which category? Choose none for the whole case.')}</legend>${Object.keys(CATS).map(c => `<label><input type="checkbox" name="cats" value="${c}" ${v.cats.includes(c) ? 'checked' : ''}><span>${catName(c)}</span></label>`).join('')}</fieldset>
    ${countrySelect(v.country)}${fld('org', L('Organisatie', 'Organisation'), v.org, 'maxlength="120"')}${area('purpose', L('Doel', 'Purpose'), tx(v.purpose))}
    ${area('equipment', L('Benodigdheden, één per regel', 'Equipment, one per line'), v.equipment.map(tx).join('\n'))}${area('safety', L('Veiligheid, één per regel', 'Safety, one per line'), v.safety.map(tx).join('\n'))}
    <p class="kicker">${L('Stappen', 'Steps')}</p><div id="st"></div><button type="button" class="btn ghost" id="as">${L('Stap toevoegen', 'Add step')}</button>${area('legal', L('Juridische opmerking', 'Legal note'), tx(v.legal), 3)}<button class="btn wide">${L('Bewaren', 'Save')}</button></form></main>` + ctx.homeNav('');
  ctx.wireCase(null, false); ctx.watchDirty($('#f'));
  const draw = () => {
    $('#st').innerHTML = steps.map((s, n) => `<div class="stepe"><b>${n + 1}</b><div class="tx"><textarea rows="2" data-s="${n}" aria-label="${L('Stap', 'Step')} ${n + 1}">${esc(s.t)}</textarea>${s.img ? `<img src="${s.img}" alt="">` : s.fig ? `<div class="fig">${FIGS[s.fig]?.svg || ''}</div>` : ''}<div class="mini"><button type="button" data-i="${n}">${s.img || s.fig ? L('Afbeelding weghalen', 'Remove picture') : L('Referentiefoto', 'Reference photo')}</button><button type="button" data-u="${n}" ${n ? '' : 'disabled'}>${L('Omhoog', 'Up')}</button><button type="button" data-x="${n}">${L('Verwijderen', 'Delete')}</button></div></div></div>`).join('');
    $$('[data-s]').forEach(t => t.oninput = () => { steps[t.dataset.s].t = t.value; ctx.touch(); });
    $$('[data-u]').forEach(b => b.onclick = () => { const n = +b.dataset.u; [steps[n - 1], steps[n]] = [steps[n], steps[n - 1]]; ctx.touch(); draw(); });
    $$('[data-x]').forEach(b => b.onclick = () => { steps.splice(+b.dataset.x, 1); if (!steps.length) steps.push({ t: '' }); ctx.touch(); draw(); });
    $$('[data-i]').forEach(b => b.onclick = ctx.guard(async () => {
      const s = steps[b.dataset.i]; if (s.img || s.fig) { delete s.img; delete s.fig; } else {
        const f = await pick('image/*'); if (!f) return; const im = await createImageBitmap(f), k = Math.min(1, 1000 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); s.img = c.toDataURL('image/jpeg', .8);
      } ctx.touch(); draw();
    }));
  };
  draw(); $('#as').onclick = () => { steps.push({ t: '' }); ctx.touch(); draw(); $$('[data-s]').at(-1).focus(); };
  $('#f').onsubmit = ctx.submitter(async e => {
    const fd = new FormData(e.target), d = Object.fromEntries(fd), lines = s => s.split('\n').map(x => x.trim()).filter(Boolean), st = steps.filter(s => s.t.trim()).map(s => ({ en: s.t.trim(), nl: s.t.trim(), fig: s.fig, img: s.img }));
    if (!d.name.trim() || !d.id.trim() || !st.length) return toast(L('Vul een naam, een nummer en minstens één stap in.', 'Fill in a name, a number and at least one step.'), true);
    if (!p && (await allProtocols()).some(x => x.id === d.id.trim())) return toast(L('Dit protocolnummer bestaat al.', 'This protocol number already exists.'), true);
    const n = { id: d.id.trim(), version: d.version.trim(), status: d.status, task: d.task, cats: fd.getAll('cats'), country: d.country, org: d.org.trim(), name: d.name.trim(), purpose: d.purpose.trim(), legal: d.legal.trim(), equipment: lines(d.equipment), safety: lines(d.safety), steps: st, date: new Date().toISOString().slice(0, 10) };
    // Records point to a version, so changed content needs a new one.
    if (p && n.version === p.version && !await ask(L('Zelfde versienummer?', 'Same version number?'), L('U hebt het protocol aangepast maar de versie is gelijk gebleven. Geef liever een nieuw versienummer.', 'You changed the protocol but kept the version. It is better to give it a new version number.'), L('Toch bewaren', 'Save anyway'))) return;
    await saveProtocol(n); ctx.clean(); toast(L('Bewaard', 'Saved')); ctx.go('#/library/' + encodeURIComponent(n.id));
  });
}

// ---------- organisation ----------
export async function orgPage(ctx, id) {
  if (id?.startsWith('t:')) return mapPage(ctx, decodeURIComponent(id.slice(2)));
  const my = ctx.seq(), o = org(), tpl = await listTemplates(); if (my !== ctx.seq()) return;
  ctx.app.innerHTML = ctx.header({ back: '#/settings', over: L('Instellingen', 'Settings'), title: L('Organisatie', 'Organisation') }) + `<main class="wrap"><form id="f">${fld('name', L('Organisatie', 'Organisation'), o.name, 'maxlength="120"')}${countrySelect(o.country)}
    <label class="fld"><span>${L('Spoornummers', 'Evidence IDs')}</span><select name="scheme">${Object.entries(SCHEMES).map(([k, s]) => `<option value="${k}" ${k === o.scheme ? 'selected' : ''}>${s.name()}</option>`).join('')}</select></label>
    <div id="pat">${fld('pattern', L('Patroon', 'Pattern'), o.pattern || DEFAULT_PATTERN, 'maxlength="80"')}<p class="hint">${L('Bruikbaar:', 'You can use:')} {CASE} {NO} {NO2} {NO3} {NO4} {YYYY} {YY} {MM} {DD} {CAT} {ORG} {COUNTRY} {INIT}</p><p class="mono" id="ex"></p></div><p class="hint" id="sinh">${L('SIN-nummers staan op vooraf uitgegeven labels. De app controleert de vorm en of het nummer al is gebruikt, maar maakt ze niet zelf.', 'SIN numbers are printed on labels issued in advance. The app checks their form and whether they were used before, but does not make them up.')}</p>
    <button class="btn wide">${L('Bewaren', 'Save')}</button></form>
    <p class="kicker">${L('Verslagmodellen', 'Report templates')}</p><ul class="items">${tpl.map((t, n) => `<li class="tpl"><div class="tx"><b>${esc(t.name)}</b><small>${esc(t.about)}</small></div><button class="iconbtn" data-n="${n}" aria-label="${L('Opties', 'Options')}: ${esc(t.name)}">${icon('more')}</button></li>`).join('')}</ul>
    <button class="btn wide" id="up">${L('Eigen Word-model toevoegen', 'Add your own Word template')}</button><p class="hint">${L('Kies een .docx-bestand van uw organisatie. Daarna koppelt u de koppen, cellen en tabellen aan gegevens uit de app. De opmaak blijft zoals die is.', 'Choose a .docx file from your organisation. Then link its headings, cells and tables to data in the app. The layout stays as it is.')}</p>
    <p class="kicker">${L('Delen met collega’s', 'Share with colleagues')}</p><p class="hint">${L('Eén bestand met land, nummering, eigen protocollen en verslagmodellen. Er zitten geen zaken in.', 'One file with country, numbering, own protocols and report templates. It holds no cases.')}</p><div class="row wrapr"><button class="btn ghost" id="ox">${L('Instellingen exporteren', 'Export settings')}</button><button class="btn ghost" id="oi">${L('Instellingen importeren', 'Import settings')}</button></div></main>` + ctx.homeNav('settings');
  ctx.wireCase(null, false); ctx.watchDirty($('#f'));
  const f = $('#f'), upd = () => { const s = f.scheme.value; $('#pat').hidden = s !== 'custom'; $('#sinh').hidden = s !== 'sin'; const p = f.pattern.value; $('#ex').textContent = hasNo(p) ? L('Voorbeeld:', 'Example:') + ' ' + fillPattern(p, { ref: 'DF-20260115-0930', cat: 'tyre', no: 7, by: ctx.me() || 'A B' }) : L('Het patroon moet {NO}, {NO2}, {NO3} of {NO4} bevatten.', 'The pattern must contain {NO}, {NO2}, {NO3} or {NO4}.', { NO: '{NO}', NO2: '{NO2}', NO3: '{NO3}', NO4: '{NO4}' }); };
  f.oninput = upd; upd();
  // Choosing the Netherlands suggests its own numbering; it can be changed back.
  f.country.onchange = () => { if (f.country.value === 'NL' && f.scheme.value === 'auto') { f.scheme.value = 'sin'; upd(); } };
  f.onsubmit = ctx.submitter(async () => { const d = Object.fromEntries(new FormData(f)); if (d.scheme === 'custom' && !hasNo(d.pattern)) return toast($('#ex').textContent, true); settings.org = { ...settings.org, name: d.name.trim(), country: d.country, scheme: d.scheme, pattern: d.pattern.trim() }; ctx.clean(); toast(L('Bewaard', 'Saved')); ctx.route(); });
  $$('[data-n]').forEach(b => b.onclick = ctx.guard(async () => {
    const t = tpl[b.dataset.n], r = await sheet(`<h2>${esc(t.name)}</h2><div class="opts">${t.own ? `<button value="map">${icon('edit')}<span>${L('Gegevens koppelen', 'Link data')}</span></button>` : ''}<button value="dl">${icon('save')}<span>${L('Word-bestand downloaden', 'Download Word file')}<small>${L('Met de velden, om in Word aan te passen en weer toe te voegen.', 'With its fields, to adapt in Word and add again.')}</small></span></button>${t.own ? `<button value="rm" class="danger-t">${icon('trash')}<span>${L('Verwijderen', 'Delete')}</span></button>` : ''}</div>`);
    if (r?.value === 'map') ctx.go('#/org/t:' + encodeURIComponent(t.id));
    if (r?.value === 'rm' && await ask(L('Model verwijderen?', 'Delete this template?'), t.name, L('Verwijderen', 'Delete'), { danger: true })) { await store.removeLibrary(t.id); ctx.route(); }
    if (r?.value === 'dl') { let blob; if (t.own) blob = new Blob([t.own.data], { type: docxType }); else { const { makeZip } = await import('./zip.js'); blob = new Blob([await makeZip([...await builtinDocx(t.id)].map(([name, data]) => ({ name, data })))], { type: docxType }); } await ctx.deliver({ ref: t.name }, new File([blob], fileName({ ref: t.name }, 'docx'), { type: docxType })); }
  }));
  $('#up').onclick = ctx.guard(async () => {
    const file = await pick(DOCX); if (!file) return; if (file.size > 20e6) throw new Error(L('Dit bestand is te groot.', 'This file is too large.'));
    let info; try { info = await inspect(file); } catch (e) { console.warn(e); throw new Error(L('Dit is geen leesbaar Word-bestand (.docx).', 'This is not a readable Word file (.docx).')); }
    const t = { kind: 'template', id: uidShort('T'), name: file.name.replace(/\.docx$/i, '').slice(0, 120), org: org().name, country: org().country, data: await file.arrayBuffer(), map: info.marks.length ? [] : info.places.map(p => guess(p.kind, p.label)) };
    await store.putLibrary(t); ctx.go('#/org/t:' + encodeURIComponent(t.id));
  });
  $('#ox').onclick = ctx.guard(async () => {
    const b64 = b => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(new Blob([b])); });
    const t = []; for (const x of await store.listLibrary('template')) t.push({ ...x, data: await b64(x.data) });
    const d = { format: 'dikaris-org/1', org: org(), protocols: await store.listLibrary('protocol'), templates: t };
    await ctx.deliver({ ref: org().name || 'org' }, new File([JSON.stringify(d)], fileName({ ref: 'dikaris-' + (org().name || 'org') }, 'json'), { type: 'application/json' }));
  });
  $('#oi').onclick = ctx.guard(async () => {
    const file = await pick('.json,application/json'); if (!file) return; const bad = () => new Error(L('Dit is geen instellingenbestand van Dikaris Field.', 'This is not a Dikaris Field settings file.'));
    let d; try { d = JSON.parse(await file.text()); } catch { throw bad(); } if (d?.format !== 'dikaris-org/1') throw bad();
    const n = { name: String(d.org?.name || '').slice(0, 120), country: COUNTRIES.includes(d.org?.country) ? d.org.country : '', scheme: Object.hasOwn(SCHEMES, String(d.org?.scheme)) ? d.org.scheme : 'auto', pattern: String(d.org?.pattern || '').slice(0, 80), drive: sync.goodClient(d.org?.drive) ? d.org.drive : settings.org?.drive || '' }, ps = (d.protocols || []).map(checkProtocol), ts = [];
    for (const t of d.templates || []) { const data = Uint8Array.from(atob(t.data), c => c.charCodeAt(0)).buffer, info = await inspect(new Blob([data])).catch(() => { throw bad(); }); ts.push({ kind: 'template', id: /^[\w-]{1,64}$/.test(t.id) ? t.id : uidShort('T'), name: String(t.name || '').slice(0, 120), org: String(t.org || '').slice(0, 120), country: COUNTRIES.includes(t.country) ? t.country : '', data, map: info.places.map((_, i) => /^\{@?[\w.]+\}$/.test(t.map?.[i] || '') ? t.map[i] : '') }); }
    ps.forEach(checkFree);
    if (!await ask(L('Instellingen overnemen?', 'Use these settings?'), L('Organisatie: {o}. Protocollen: {p}. Modellen: {t}. Eigen protocollen en modellen met hetzelfde nummer worden vervangen.', 'Organisation: {o}. Protocols: {p}. Templates: {t}. Own protocols and templates with the same number are replaced.', { o: n.name || '–', p: ps.length, t: ts.length }), L('Overnemen', 'Use'))) return;
    for (const p of ps) await saveProtocol(p); for (const t of ts) await store.putLibrary(t); settings.org = n; ctx.clean(); toast(L('Bewaard', 'Saved')); ctx.route();
  });
}
async function mapPage(ctx, id) {
  const my = ctx.seq(), t = (await store.listLibrary('template')).find(x => x.id === id); if (!t) return ctx.go('#/org');
  const info = await inspect(new Blob([t.data])); if (my !== ctx.seq()) return;
  const kinds = { head: L('Onder deze kop', 'Below this heading'), line: L('Op deze regel, in plaats van de puntjes', 'On this line, instead of the dots'), cell: L('In de cel naast dit label', 'In the cell next to this label'), col: L('In deze kolom, een rij per spoor', 'In this column, one row per evidence item') };
  ctx.app.innerHTML = ctx.header({ back: '#/org', over: L('Verslagmodellen', 'Report templates'), title: L('Gegevens koppelen', 'Link data') }) + `<main class="wrap"><form id="f">${fld('name', L('Naam', 'Name'), t.name, 'required maxlength="120"')}${countrySelect(t.country)}
    ${info.marks.length ? `<p class="hint">${L('Dit model bevat al velden van Dikaris Field: {n}', 'This template already contains Dikaris Field fields: {n}', { n: info.marks.length })}</p>` : ''}
    ${info.places.length ? `<p class="hint">${L('De app heeft deze plaatsen gevonden en een voorstel gedaan. Controleer wat waar komt; laat leeg wat u zelf invult.', 'The app found these places and made a suggestion. Check what goes where; leave empty what you fill in yourself.')} ${L('Mist u een plek? Typ daar in Word een veld uit de lijst onderaan en voeg het bestand opnieuw toe.', 'Is a place missing? Type a field from the list below there in Word and add the file again.')}</p>` : info.marks.length ? '' : `<p class="warn">${L('Geen koppen of lege cellen gevonden. Zet in Word velden zoals {a} of {b} op de juiste plek en voeg het bestand opnieuw toe.', 'No headings or empty cells found. In Word, put fields such as {a} or {b} in the right place and add the file again.', { a: '{case.ref}', b: '{@evidence_sheets}' })}</p>`}
    ${info.places.map((p, n) => `<label class="fld"><span>${esc(p.label)}</span><small class="hint">${kinds[p.kind]}</small><select name="m${n}"><option value="">${L('Leeg laten', 'Leave empty')}</option>${Object.entries(choices(p.kind)).map(([k, l]) => `<option value="${k}" ${k === t.map?.[n] ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`).join('')}
    <button class="btn wide">${L('Bewaren', 'Save')}</button></form><details><summary>${L('Alle velden voor in Word', 'All fields to use in Word')}</summary><dl class="codes">${Object.entries({ ...choices('head') }).map(([k, l]) => `<dt>${esc(l)}</dt><dd class="mono">${esc(k)}</dd>`).join('')}</dl><p class="hint">${L('Per spoor, tussen {a} en {b}:', 'Per evidence item, between {a} and {b}:', { a: '{#evidence}', b: '{/evidence}' })}</p><dl class="codes">${Object.entries(choices('col')).map(([k, l]) => `<dt>${esc(l)}</dt><dd class="mono">${esc(k)}</dd>`).join('')}</dl></details></main>` + ctx.homeNav('settings');
  ctx.wireCase(null, false); ctx.watchDirty($('#f'));
  $('#f').onsubmit = ctx.submitter(async e => { const d = Object.fromEntries(new FormData(e.target)); await store.putLibrary({ ...t, name: d.name.trim() || t.name, country: d.country, map: info.places.map((_, n) => d['m' + n]) }); ctx.clean(); toast(L('Bewaard', 'Saved')); ctx.go('#/org'); });
}

// ---------- report ----------
const script = src => new Promise((ok, no) => { if ($(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(src)); }; document.head.append(s); });
async function preview(ctx, blob, title) {
  await script('vendor/jszip.js'); await script('vendor/docx-preview.js');
  const d = document.createElement('dialog'); d.className = 'full rep'; d.innerHTML = `<div class="repbar"><button class="btn ghost light" data-c>${L('Sluiten', 'Close')}</button><button class="btn gold" data-p>${L('Afdrukken of PDF', 'Print or PDF')}</button></div><iframe sandbox="allow-same-origin allow-modals" title="${L('Voorbeeld', 'Preview')}"></iframe>`;
  const f = $('iframe', d); f.srcdoc = `<!doctype html><html lang="${lang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=850"><title>${esc(title)}</title><style>body{margin:0;background:#C9CCC4}.docx-wrapper{background:none!important;padding:12px!important}.docx-wrapper>section.docx{margin-bottom:12px!important;box-shadow:none!important}@media print{body{background:#fff}.docx-wrapper{padding:0!important;display:block!important}.docx-wrapper>section.docx{margin:0!important}@page{size:A4;margin:0}}</style></head><body></body></html>`;
  const ready = new Promise(ok => f.onload = ok); document.body.append(d); d.showModal(); await ready;
  await window.docx.renderAsync(blob, f.contentDocument.body, f.contentDocument.head, { useBase64URL: true, ignoreLastRenderedPageBreak: true, breakPages: true });
  // Whole page width on a phone; printing keeps the real size.
  const page = f.contentDocument.querySelector('section.docx'), k = page ? Math.min(1, f.clientWidth / (page.offsetWidth + 24)) : 1; if (k < 1) { const st = f.contentDocument.createElement('style'); st.textContent = `@media screen{.docx-wrapper{zoom:${k}}}`; f.contentDocument.head.append(st); }
  const end = () => { removeEventListener('leave', end); d.close(); d.remove(); }; addEventListener('leave', end); d.addEventListener('close', end); d.oncancel = e => { e.preventDefault(); end(); }; $('[data-c]', d).onclick = end; $('[data-p]', d).onclick = () => f.contentWindow.print();
}
export async function reportPage(k, ctx) {
  const my = ctx.seq(), tpl = await listTemplates(), items = await store.getItems(k.id); if (my !== ctx.seq()) return;
  const cur = tpl.some(t => t.id === settings.template) ? settings.template : tpl[0].id, R = k.report || {}, T = items.flatMap(i => (i.media || []).filter(m => m.transcript)), open = T.filter(m => !m.transcript.reviewed).length, dev = [k, ...items].filter(i => !i.withdrawn && i.protocol && (!i.protocol.followed || (i.protocol.followed !== 'yes' && !(i.protocol.deviation && i.protocol.alternative)))).length;
  ctx.app.innerHTML = ctx.caseHead(k, ctx.href(k, 'file')) + `<main class="wrap"><p class="kicker">${L('Verslag', 'Report')}</p><form id="f"><p class="hint">${L('De app vult zaakgegevens, sporen, kaart, foto’s, metingen, protocollen en overdrachten zelf in. Schrijf hier wat alleen u weet.', 'The app fills in case details, evidence, map, photos, measurements, protocols and handovers. Write here what only you know.')}</p>
    ${Object.entries(REPORT_PARTS).map(([n, l]) => `<label class="fld"><span>${l()}</span><textarea name="${n}" rows="5" ${k.closed ? 'readonly' : ''}>${esc(R[n])}</textarea></label>`).join('')}
    ${open ? `<p class="warn">${L('Niet gecontroleerde transcripties: {n}. Die komen niet in het verslag.', 'Transcripts not reviewed: {n}. They are left out of the report.', { n: open })}</p>` : ''}${dev ? `<p class="warn">${L('Protocollen zonder volledig antwoord: {n}. Dat staat zo in het verslag.', 'Protocols without a complete answer: {n}. The report will say so.', { n: dev })}</p>` : ''}
    <label class="fld"><span>${L('Model', 'Template')}</span><select name="tpl">${tpl.map(t => `<option value="${esc(t.id)}" ${t.id === cur ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label><p class="hint" id="ab"></p>
    ${k.closed ? '' : `<button class="btn ghost wide" value="save">${L('Tekst bewaren', 'Save text')}</button>`}<button class="btn wide" value="view">${L('Voorbeeld bekijken', 'Preview')}</button><button class="btn wide" value="word">${L('Word-bestand maken', 'Create Word file')}</button></form>
    <p class="kicker">${L('Definitief maken', 'Finalise')}</p><p class="hint">${L('Hebt u het Word-bestand verder uitgewerkt? Open het hier om het te bekijken en als PDF te bewaren. De vingerafdruk komt in het logboek.', 'Have you completed the Word file? Open it here to check it and save it as PDF. Its fingerprint goes into the log.')}</p><button class="btn ghost wide" id="fin">${L('Uitgewerkt Word-bestand openen', 'Open completed Word file')}</button><p class="hint"><a href="#/org">${L('Modellen beheren', 'Manage templates')}</a></p></main>` + ctx.nav(k, 'file');
  ctx.wireCase(k, false); const f = $('#f'); ctx.watchDirty(f); const ab = () => { $('#ab').textContent = tpl.find(t => t.id === f.tpl.value).about; settings.template = f.tpl.value; }; ab(); f.tpl.onchange = ab;
  const keep = async () => {
    const before = {}, rep = {}; for (const n in REPORT_PARTS) { rep[n] = f[n].value.trim(); if (rep[n] !== (k.report?.[n] || '')) before[n] = k.report?.[n] || ''; }
    if (!k.closed && Object.keys(before).length) await store.save({ kase: Object.assign(k, { report: rep }), action: 'report edited', by: ctx.me(), detail: { before } }); ctx.clean();
  };
  f.onsubmit = ctx.submitter(async e => {
    const v = e.submitter?.value; if (!await ctx.haveName()) return; await keep(); if (v === 'save') return toast(L('Bewaard', 'Saved')); const b = [...f.querySelectorAll('button')]; b.forEach(x => x.disabled = true); toast(L('Verslag maken…', 'Creating report…'));
    try {
      const r = await makeReport(k, await store.getItems(k.id), f.tpl.value); if (my !== ctx.seq()) return; if (r.unknown.length) toast(L('Onbekende velden in het model: {f}', 'Unknown fields in the template: {f}', { f: r.unknown.join(', ') }), true);
      if (v === 'view') return await preview(ctx, r.blob, k.ref);
      await store.save({ kase: k, action: 'exported', by: ctx.me(), detail: { format: 'docx', template: f.tpl.value, sha256: await store.sha256(r.blob) } });
      await ctx.deliver(k, new File([r.blob], r.name, { type: docxType }));
    } finally { b.forEach(x => x.disabled = false); }
  });
  $('#fin').onclick = ctx.guard(async () => { if (!await ctx.haveName()) return; await keep(); const file = await pick(DOCX); if (!file) return; await inspect(file).catch(() => { throw new Error(L('Dit is geen leesbaar Word-bestand (.docx).', 'This is not a readable Word file (.docx).')); }); await preview(ctx, file, file.name.replace(/\.docx$/i, '')); await store.save({ kase: k, action: 'exported', by: ctx.me(), detail: { format: 'docx-final', file: file.name, sha256: await store.sha256(file) } }); });
}

// ---------- Google Drive ----------
let back = null; export const cameBack = v => { back = v; };
export async function syncPage(ctx) {
  const id = sync.clientId(), my = ctx.seq(), F = (n, l, t = 'password') => `<label class="fld"><span>${l}</span><input type="${t}" name="${n}" required autocomplete="off"></label>`;
  ctx.app.innerHTML = ctx.header({ back: '#/', over: 'Dikaris Field', title: 'Google Drive' }) + `<main class="wrap"><p>${L('Bewaart uw zaken in uw eigen Google Drive en haalt ze op andere telefoons weer op. Alles wordt op de telefoon versleuteld met een wachtwoord: Google kan het niet lezen.', 'Keeps your cases in your own Google Drive and fetches them on other phones. Everything is encrypted on the phone with a password: Google cannot read it.')}</p>
    ${id ? `<button class="btn gold wide" id="go">${L('Nu synchroniseren', 'Sync now')}</button><p class="hint" id="last" role="status">${settings.driveLast ? `${L('Laatst gesynchroniseerd', 'Last synced')}: ${when(settings.driveLast)}` : ''}</p><ul class="items" id="out"></ul>
      <p class="hint">${L('Meld u aan met uw eigen Google-account. Gebruik op een tweede telefoon hetzelfde account en hetzelfde wachtwoord. Synchroniseer voor en na het veldwerk, en laat één telefoon tegelijk in dezelfde zaak werken.', 'Sign in with your own Google account. On a second phone, use the same account and the same password. Sync before and after field work, and let one phone at a time work in the same case.')}</p>` : ''}
    ${sync.builtIn() ? '' : `<details ${id ? '' : 'open'}><summary>${L('Koppeling met Google instellen', 'Set up the link with Google')}</summary><p class="hint">${L('Eén keer nodig voor de hele organisatie. Het is gratis.', 'Needed once for the whole organisation. It is free.')}</p>
      <ol class="setup"><li>${L('Open {u} en maak een project.', 'Open {u} and create a project.', { u: 'console.cloud.google.com' })}</li><li>${L('Zet daar de Google Drive API aan.', 'Turn on the Google Drive API there.')}</li><li>${L('Vul het toestemmingsscherm in (extern) en publiceer de app.', 'Fill in the consent screen (external) and publish the app.')}</li><li>${L('Maak een OAuth-client-ID van het type webapplicatie, met dit adres als omleidings-URI:', 'Create an OAuth client ID of the type web application, with this address as redirect URI:')} <b class="mono">${esc(sync.home())}</b></li><li>${L('Plak de client-ID hieronder. Collega’s krijgen die mee met het instellingenbestand van de organisatie.', 'Paste the client ID below. Colleagues get it with the settings file of the organisation.')}</li></ol>
      <form id="f">${fld('cid', L('Client-ID', 'Client ID'), id, 'maxlength="160" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="….apps.googleusercontent.com"')}<button class="btn">${L('Bewaren', 'Save')}</button></form></details>`}</main>` + ctx.homeNav('settings');
  ctx.wireCase(null, false); if ($('#f')) ctx.watchDirty($('#f'));
  if ($('#f')) $('#f').onsubmit = ctx.submitter(async () => { const v = $('[name=cid]').value.trim(); if (v && !sync.goodClient(v)) return toast(L('Dit is geen client-ID van Google.', 'This is not a Google client ID.'), true); settings.org = { ...settings.org, drive: v }; ctx.clean(); toast(L('Bewaard', 'Saved')); ctx.route(); });
  if (!id) return;
  // The first phone sets the password, the person's other phones have to know it.
  const pass = async (isNew, again) => {
    const r = await sheet(`<h2>${L('Wachtwoord voor Drive', 'Password for Drive')}</h2><p>${isNew ? L('Kies een wachtwoord van minstens 10 tekens en bewaar het goed. Zonder dit wachtwoord zijn de bestanden op Drive niet te openen, ook niet door ons.', 'Choose a password of at least 10 characters and keep it safe. Without it the files on Drive cannot be opened, not even by us.') : L('Vul het wachtwoord in dat op de eerste telefoon is gekozen.', 'Enter the password that was chosen on the first phone.')}</p>${again ? `<p class="warn">${L('Wachtwoord klopt niet.', 'Wrong password.')}</p>` : ''}${F('a', L('Wachtwoord voor Drive', 'Password for Drive'))}${isNew ? F('b', L('Nogmaals', 'Again')) : ''}<div class="row"><button class="btn ghost" value="">${L('Annuleren', 'Cancel')}</button><button class="btn" value="ok">${L('Verder', 'Continue')}</button></div>`, null, d => { const bad = !isNew ? '' : d.a.trim().length < 10 ? L('Minstens 10 tekens.', 'At least 10 characters.') : d.a !== d.b ? L('De wachtwoorden zijn niet gelijk.', 'The passwords are not the same.') : ''; if (bad) toast(bad, true); return !bad; });
    return r?.data.a ?? null;
  };
  const how = { same: L('Gelijk', 'Up to date'), sent: L('Verzonden', 'Sent'), received: L('Opgehaald', 'Received'), conflict: L('Op twee telefoons apart gewijzigd. Er is niets overschreven.', 'Changed separately on two phones. Nothing was overwritten.'), skipped: L('Staat op Drive, verwijderd van deze telefoon', 'On Drive, deleted from this phone') };
  // While something runs the button is off; a lost sign-in leads back to Google.
  const run = async f => { const b = $('#go'); if (b.disabled) return; if (!sync.signedIn()) { if (ctx.tracking()) return toast(L('Stop eerst de lopende route.', 'Stop the running track first.'), true); return sync.signIn(); } b.disabled = true; try { await f(); } catch (e) { console.warn('sync', e); if (ctx.seq() === my) $('#last').textContent = ''; toast(sync.problem(e.code), true); } finally { b.disabled = false; } };
  const all = () => run(async () => {
    $('#last').textContent = L('Bezig met synchroniseren…', 'Syncing…'); const l = await sync.syncAll({ ask: pass, onstep: n => { if (ctx.seq() === my) $('#last').textContent = `${L('Bezig met synchroniseren…', 'Syncing…')} ${num(n)}`; } }); if (ctx.seq() !== my) return; if (!l) { $('#last').textContent = ''; return; }
    $('#last').textContent = `${L('Laatst gesynchroniseerd', 'Last synced')}: ${when(settings.driveLast)}`;
    $('#out').innerHTML = l.map((r, n) => `<li class="syn"><div class="tx"><b>${esc([r.ref, r.title].filter(Boolean).join(' · ') || '–')}</b><small class="${how[r.how] && r.how !== 'conflict' ? '' : 'nobak'}">${how[r.how] || sync.problem(r.how)}</small></div>${['conflict', 'skipped'].includes(r.how) ? `<button class="btn ghost" data-n="${n}">${L('Kies', 'Choose')}</button>` : ''}</li>`).join('') || `<li>${L('Er zijn nog geen zaken.', 'There are no cases yet.')}</li>`;
    $$('[data-n]').forEach(b => b.onclick = ctx.guard(() => choose(l[b.dataset.n])));
  });
  const choose = async r => {
    const opt = (v, t, s = '') => `<button value="${v}"><span>${t}${s ? `<small>${s}</small>` : ''}</span></button>`;
    if (r.how === 'skipped') {
      const a = await sheet(`<h2>${esc(r.ref)}</h2><div class="opts">${opt('get', L('Weer ophalen', 'Fetch again'))}${opt('del', L('Ook van Drive verwijderen', 'Delete from Drive as well'), L('Gaat naar de prullenbak van Drive. Een telefoon die de zaak nog heeft, zet hem er weer op.', 'Goes to the Drive bin. A phone that still has the case puts it back.'))}</div>`); if (!a) return;
      if (a.value === 'get') { sync.forget(r.id); return all(); } return run(async () => { await sync.trash(r.id, pass); toast(L('Van Drive verwijderd', 'Deleted from Drive')); ctx.route(); });
    }
    const a = await sheet(`<h2>${esc(r.ref)}</h2><p>${L('Deze zaak is op twee telefoons apart gewijzigd. Kies welke versie verdergaat.', 'This case was changed separately on two phones. Choose which version goes on.')}</p><div class="opts">${opt('drive', L('Versie van Drive nemen', 'Take the version from Drive'), L('De versie van deze telefoon wordt eerst als ZIP bewaard.', 'The version on this phone is saved as a ZIP first.'))}${opt('mine', L('Versie van deze telefoon houden', 'Keep the version on this phone'), L('Die komt op Drive. De andere telefoon mag daarna kiezen.', 'It goes to Drive. The other phone can choose after that.'))}</div>`); if (!a) return;
    if (a.value === 'drive') { const k = await store.getCase(r.id); await ctx.exportCase(k, 'zip'); if (!await ask(L('Is de ZIP bewaard?', 'Is the ZIP saved?'), L('Daarna vervangt de versie van Drive die op deze telefoon.', 'After that the version from Drive replaces the one on this phone.'), L('Vervangen', 'Replace'), { danger: true })) return; }
    await run(async () => { await sync.solve(r.id, a.value, pass); }); await all();
  };
  $('#go').onclick = all; const b = back; back = null; if (b === 'ok') all(); else if (b) toast(L('Google gaf geen toegang tot Drive.', 'Google did not give access to Drive.'), true);
}

// ---------- speech recognition and passcode, on the settings page ----------
export async function deviceSettings(el, ctx) {
  const s = await store.lockState(); if (!el.isConnected) return;
  el.innerHTML = `<p class="kicker">${L('Spraak naar tekst', 'Speech to text')}</p><p class="hint">${L('Werkt op het toestel zelf: opnamen verlaten de telefoon niet. Vraagt eenmalig ongeveer 95 MB download, het liefst via wifi. Nauwkeurigheid verschilt per taal, dus controleer de tekst altijd.', 'Runs on the device itself: recordings never leave the phone. Needs a one-time download of about 95 MB, preferably over Wi-Fi. Accuracy differs per language, so always check the text.')}</p>${sttReady() ? `<p>${L('Klaar voor gebruik', 'Ready to use')}</p><button class="btn ghost" id="sx">${L('Spraakherkenning verwijderen', 'Remove speech recognition')}</button>` : `<button class="btn ghost" id="sd">${L('Spraakherkenning downloaden', 'Download speech recognition')}</button><progress id="sp" max="100" value="0" hidden></progress>`}
    <p class="kicker" style="margin-top:40px">${L('Toegangscode', 'Passcode')}</p><p class="hint">${L('Versleutelt alle zaken op dit toestel. Zonder de code zijn ze niet te openen, ook niet door ons. Bewaar daarom eerst een reservekopie. Exportbestanden zijn niet versleuteld.', 'Encrypts all cases on this device. Without the code they cannot be opened, not even by us. So make a backup first. Exported files are not encrypted.')}</p><button class="btn ghost" id="pc">${s.on ? L('Toegangscode uitzetten', 'Turn off passcode') : L('Toegangscode instellen', 'Set a passcode')}</button>${s.on ? ` <button class="btn ghost" id="ln">${L('Nu vergrendelen', 'Lock now')}</button>` : ''}<br><br>`;
  if ($('#sd')) $('#sd').onclick = ctx.guard(async () => { const b = $('#sd'), p = $('#sp'); b.disabled = true; p.hidden = false; try { await loadStt(v => p.value = v); toast(L('Spraakherkenning is klaar', 'Speech recognition is ready')); if (el.isConnected) await deviceSettings(el, ctx); } catch (e) { console.warn(e); toast(L('Downloaden is niet gelukt. Controleer de verbinding.', 'Download failed. Check your connection.'), true); } finally { b.disabled = false; p.hidden = true; } });
  if ($('#sx')) $('#sx').onclick = ctx.guard(async () => { await removeStt(); await deviceSettings(el, ctx); });
  if ($('#ln')) $('#ln').onclick = () => location.reload();
  const F = (n, l) => `<label class="fld"><span>${l}</span><input type="password" name="${n}" required minlength="6" autocomplete="${n === 'old' ? 'current' : 'new'}-password"></label>`, btns = y => `<div class="row"><button class="btn ghost" value="">${L('Annuleren', 'Cancel')}</button><button class="btn" value="ok">${y}</button></div>`;
  $('#pc').onclick = ctx.guard(async () => {
    const step = n => n % 5 || toast(L('Bezig… {n}', 'Working… {n}', { n: num(n) }));
    if (ctx.tracking()) return toast(L('Stop eerst de lopende route.', 'Stop the running track first.'), true);
    if (s.on) { const r = await sheet(`<h2>${L('Toegangscode uitzetten', 'Turn off passcode')}</h2>${F('old', L('Toegangscode', 'Passcode'))}${btns(L('Uitzetten', 'Turn off'))}`); if (!r) return; if (!await store.unlock(r.data.old)) return toast(L('Code klopt niet.', 'Wrong code.'), true); await store.disableLock(step); }
    else { const r = await sheet(`<h2>${L('Toegangscode instellen', 'Set a passcode')}</h2><p>${L('Minstens 6 tekens. Een vergeten code kan niet worden hersteld.', 'At least 6 characters. A forgotten code cannot be recovered.')}</p>${F('a', L('Toegangscode', 'Passcode'))}${F('b', L('Nogmaals', 'Again'))}${btns(L('Instellen', 'Set'))}`, null, d => { const bad = d.a.length < 6 ? L('Minstens 6 tekens.', 'At least 6 characters.') : d.a !== d.b ? L('De codes zijn niet gelijk.', 'The codes are not the same.') : ''; if (bad) toast(bad, true); return !bad; }); if (!r) return; await store.enableLock(r.data.a, step); }
    toast(L('Bewaard', 'Saved')); await deviceSettings(el, ctx);
  });
}
let shut = false; export const locked = () => shut;
export async function lockScreen(ctx) {
  store.onLockChange(() => location.reload());
  // Left alone for five minutes: ask for the code again, unless something is being recorded or typed.
  let away = 0; document.addEventListener('visibilitychange', async () => { if (document.hidden) { away = Date.now(); return; } if (away && Date.now() - away > 3e5 && !ctx.busy() && (await store.lockState()).open) location.reload(); });
  const s = await store.lockState(); if (!s.on || s.open) return; shut = true;
  await new Promise(ok => {
    let wait = 0;
    ctx.app.innerHTML = `<div class="lockp"><img src="assets/logo.svg" alt="Dikaris"><form id="f"><label class="fld"><span>${L('Toegangscode', 'Passcode')}</span><input type="password" name="c" required autofocus autocomplete="current-password"></label><button class="btn gold wide">${L('Openen', 'Open')}</button><button type="button" class="forgot">${L('Code vergeten?', 'Forgot the code?')}</button></form></div>`;
    $('#f').onsubmit = ctx.submitter(async e => { const b = $('#f .gold'); b.disabled = true; try { if (await store.unlock(e.target.c.value)) { shut = false; return ok(); } wait = Math.min(wait + 1, 10); e.target.c.value = ''; toast(L('Code klopt niet.', 'Wrong code.'), true); await new Promise(r => setTimeout(r, wait * 500)); } finally { b.disabled = false; } });
    $('.forgot').onclick = ctx.guard(async () => { const w = L('WISSEN', 'ERASE'), r = await ask(L('Alle zaken wissen?', 'Erase all cases?'), L('Zonder de code zijn de zaken niet te herstellen. U kunt alles op dit toestel wissen en opnieuw beginnen, en daarna een reservekopie openen. Typ {w} om te bevestigen.', 'Without the code the cases cannot be recovered. You can erase everything on this device and start again, then open a backup. Type {w} to confirm.', { w }), L('Alles wissen', 'Erase everything'), { danger: true, input: w, required: true }); const flat = x => x.trim().normalize('NFD').replace(/\p{M}/gu, '').toUpperCase(); if (!r || flat(r.text) !== flat(w)) return; await store.eraseAll(); shut = false; ok(); });
  });
}
