// Voice notes and video. Like photos: the stored file is exactly what was recorded, with its fingerprint taken at once.
import { $, L, lang, esc, icon, num, toast, settings, sheet, ask as confirm, form } from './ui.js';
import { gps, compass } from './sensors.js';
import { sha256, uid } from './store.js';
import { videoPlace } from './videogps.js';

export const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const mediaMeta = ({ blob, ...m }) => m;
const MAXVIDEO = 500e6;
async function record(blob, kind, src, extra = {}) {
  const pos = src === 'upload' ? null : gps.fresh(30000); // where the file says it was made can be passed in extra
  return { id: uid(), kind, blob, sha256: await sha256(blob), mime: blob.type || (kind === 'audio' ? 'audio/mp4' : 'video/mp4'), size: blob.size, ts: new Date().toISOString(), src, pos: pos ? { ...pos, src: 'gps' } : null, ...extra };
}

export async function recordVoice() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast(L('Dit toestel kan geen geluid opnemen in de browser.', 'This device cannot record sound in the browser.'), true), null;
  gps.start(); let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }); }
  catch { toast(L('Microfoontoegang is geweigerd. Sta die toe in de browserinstellingen.', 'Microphone access is blocked. Allow it in your browser settings.'), true); return null; }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : {}), parts = [], at = new Date().toISOString(), pos = gps.fresh(30000);
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  let ms = 0, t0 = Date.now(), wake = null; const took = () => ms + (rec.state === 'recording' ? Date.now() - t0 : 0);
  try { wake = await navigator.wakeLock?.request('screen'); } catch { /* battery saver */ }
  return new Promise(ok => {
    const d = document.createElement('dialog'); d.className = 'sheet voice'; d.setAttribute('aria-label', L('Spraaknotitie', 'Voice note')); const was = form.dirty; form.dirty = true;
    d.innerHTML = `<form method="dialog"><h2>${L('Spraaknotitie', 'Voice note')}</h2><p class="vt" role="timer"><i></i><b>0:00</b></p><div class="level"><span></span></div>
      <div class="row"><button type="button" class="btn ghost" data-v="x">${L('Annuleren', 'Cancel')}</button><button type="button" class="btn ghost" data-v="p">${L('Pauze', 'Pause')}</button><button type="button" class="btn" data-v="ok">${L('Klaar', 'Done')}</button></div></form>`;
    document.body.append(d); d.showModal();
    let ctx, an, buf; try { ctx = new AudioContext(); an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an); buf = new Float32Array(512); } catch { /* no level meter */ }
    const tick = setInterval(() => { $('.vt b', d).textContent = mmss(took() / 1000); if (an) { an.getFloatTimeDomainData(buf); $('.level span', d).style.width = Math.min(100, Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / 512) * 400) + '%'; } }, 120);
    let ended = false;
    const end = keep => {
      if (ended) return; ended = true; clearInterval(tick); removeEventListener('leave', cancel); form.dirty = was; const dur = took() / 1000;
      const finish = async () => {
        stream.getTracks().forEach(t => t.stop()); ctx?.close(); wake?.release?.(); d.close(); d.remove();
        if (keep && !parts.length) toast(L('Er is niets opgenomen. Probeer het opnieuw.', 'Nothing was recorded. Try again.'), true); if (!keep || !parts.length) return ok(null);
        try { ok(await record(new Blob(parts, { type: (rec.mimeType || type || 'audio/mp4').split(';')[0] }), 'audio', 'mic', { dur: Math.round(dur * 10) / 10, ts: at, pos: pos ? { ...pos, src: 'gps' } : null })); } catch (e) { toast(e.message, true); ok(null); }
      };
      if (rec.state === 'inactive') finish(); else { rec.onstop = finish; rec.stop(); }
    };
    const cancel = () => end(false); addEventListener('leave', cancel); d.oncancel = e => e.preventDefault(); d.onclose = () => end(true); // Back must not throw a recording away
    // A phone call or another app can take the microphone: keep what was recorded until then.
    stream.getAudioTracks()[0].onended = () => end(true);
    $('[data-v=x]', d).onclick = async () => { if (took() < 2000 || await confirm(L('Opname weglaten?', 'Leave this recording out?'), L('De opname is nog niet bewaard en gaat verloren.', 'The recording has not been saved yet and will be lost.'), L('Weglaten', 'Leave out'), { danger: true })) cancel(); }; $('[data-v=ok]', d).onclick = () => end(true);
    $('[data-v=p]', d).onclick = e => { if (rec.state === 'recording') { ms = took(); rec.pause(); e.target.textContent = L('Verder', 'Resume'); } else { rec.resume(); t0 = Date.now(); e.target.textContent = L('Pauze', 'Pause'); } d.classList.toggle('paused', rec.state === 'paused'); };
    t0 = Date.now(); rec.start(1000);
  });
}

// Android's photo picker removes the position from what it hands over. Asking for other files too opens the file browser, which does not.
const ANY = 'video/*,.mp4,.mov,.m4v,.3gp,.webm,application/octet-stream', EXT = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp', webm: 'video/webm', mkv: 'video/x-matroska' };
const pickFile = capture => new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = capture ? 'video/*' : ANY; if (capture) i.capture = 'environment'; i.onchange = () => ok(i.files[0] || null); i.oncancel = () => ok(null); i.click(); });
const videoInfo = blob => new Promise(ok => { const v = document.createElement('video'), u = URL.createObjectURL(blob), end = r => { URL.revokeObjectURL(u); clearTimeout(t); ok(r); }, t = setTimeout(() => end({}), 8000); v.preload = 'metadata'; v.muted = true; v.onloadedmetadata = () => end({ dur: Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null, w: v.videoWidth, h: v.videoHeight }); v.onerror = () => end({}); v.src = u; });
// The phone's own camera makes the best video; a file from the gallery gets the position written in the file itself, or none, because it was not made here and now.
export async function addVideo() {
  const r = await sheet(`<h2>${L('Video', 'Video')}</h2><div class="opts"><button value="rec">${icon('video')}<span>${L('Video opnemen', 'Record video')}</span></button><button value="up">${icon('save')}<span>${L('Bestaande video kiezen', 'Choose an existing video')}<small>${L('De app leest de GPS-positie uit het bestand, als die erin staat.', 'The app reads the GPS position from the file, if it is in there.')}</small></span></button></div>`);
  if (!r) return null; if (r.value === 'rec') { gps.start(); compass.needsTap() || compass.start(); }
  const f = await pickFile(r.value === 'rec'); if (!f) return null;
  const mime = /^video\//.test(f.type) ? f.type : EXT[f.name.split('.').pop().toLowerCase()]; if (!mime) return toast(L('Dit bestand is geen video.', 'This file is not a video.'), true), null;
  if (f.size > MAXVIDEO) return toast(L('Deze video is groter dan 500 MB. Neem kortere delen op.', 'This video is larger than 500 MB. Record shorter parts.'), true), null;
  toast(L('Video verwerken…', 'Processing video…')); const info = await videoInfo(f);
  if (!info.dur && !info.w && !await confirm(L('Video toch bewaren?', 'Keep this video anyway?'), L('Dit toestel kan het bestand niet afspelen. Misschien is het beschadigd of geen video.', 'This device cannot play the file. It may be damaged or not a video.'), L('Toch bewaren', 'Save anyway'))) return null;
  const own = await videoPlace(f).catch(() => null), up = r.value !== 'rec';
  if (up) toast(own ? L('GPS-positie uit de video gelezen', 'GPS position read from the video') : L('In dit videobestand staat geen GPS-positie.', 'This video file has no GPS position in it.'), !own);
  return record(new Blob([f], { type: mime }), 'video', r.value === 'rec' ? 'camera' : 'upload', { ...info, ...(r.value === 'rec' ? { heading: compass.heading } : { fileDate: new Date(f.lastModified).toISOString() }), ...(own && (up || !gps.fresh(30000)) ? { pos: own } : {}) });
}
export const player = (m, url) => m.kind === 'audio' ? `<audio controls aria-label="${L('Spraaknotitie', 'Voice note')}" preload="metadata" src="${esc(url)}"></audio>` : `<video controls aria-label="${L('Video', 'Video')}" playsinline preload="metadata" src="${esc(url)}"></video>`;

// ---------- speech to text, on the device ----------
const WHISPER = { nb: 'no', ga: null };
export const sttReady = () => !!settings.stt;
let worker, queue = Promise.resolve();
const ask = (msg, onprogress, transfer = []) => queue = queue.catch(() => {}).then(() => new Promise((ok, no) => {
  worker ??= new Worker(new URL('./stt-worker.js', import.meta.url), { type: 'module' });
  worker.onerror = e => { worker = null; no(new Error(e.message || 'worker')); };
  worker.onmessage = ({ data }) => { if (data.progress != null) return onprogress?.(data.progress); data.error ? no(new Error(data.error)) : ok(data.text); };
  worker.postMessage(msg, transfer);
}));
export async function loadStt(onprogress) { await ask({}, onprogress); settings.stt = true; }
export async function removeStt() { worker?.terminate(); worker = null; settings.stt = null; await Promise.all([caches.delete('transformers-cache'), caches.delete('df-stt')]); }
export async function transcribe(blob, language = lang()) {
  const raw = await blob.arrayBuffer(), A = window.OfflineAudioContext, d = await new A(1, 16000, 16000).decodeAudioData(raw);
  const o = new A(1, Math.max(1, Math.ceil(d.duration * 16000)), 16000), s = o.createBufferSource(); s.buffer = d; s.connect(o.destination); s.start();
  const pcm = (await o.startRendering()).getChannelData(0);
  return ask({ audio: pcm, lang: language in WHISPER ? WHISPER[language] : language }, null, [pcm.buffer]);
}
