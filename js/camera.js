import { $, L, esc, icon, coord, degs, cardinal, num, toast, form, sureToLeave } from './ui.js';
import { gps, compass } from './sensors.js';
import { sha256, uid } from './store.js';

// The stored file is exactly what the camera delivered; the hash is taken straight away.
async function record(blob, src) {
  const heading = src === 'camera' ? compass.heading : null, pos = gps.fresh(), ts = new Date().toISOString();
  let w = null, h = null;
  try { const b = await createImageBitmap(blob); w = b.width; h = b.height; b.close(); } catch { throw new Error(L('Dit bestand is geen leesbare foto.', 'This file is not a readable photo.')); }
  return { id: uid(), blob, sha256: await sha256(blob), mime: blob.type || 'image/jpeg', size: blob.size, w, h, ts, src, pos: pos ? { ...pos, src: 'gps' } : null, heading };
}
export const photoMeta = ({ blob, ...m }) => m;

// Phone's own camera app, or a file picker on a computer
export const systemCamera = () => new Promise(ok => {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.capture = 'environment';
  i.onchange = async () => { try { ok(i.files[0] ? await record(i.files[0], 'system') : null); } catch (e) { toast(e.message, true); ok(null); } };
  i.oncancel = () => ok(null); i.click();
});

// In-app camera: heading and position are taken at the moment of the shutter.
export async function takePhotos({ single } = {}) {
  gps.start(); await compass.start();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } } }); }
  catch { const p = await systemCamera(); return p ? [p] : []; }
  return new Promise(resolve => {
    const shots = [], d = document.createElement('dialog'); d.className = 'cam';
    d.innerHTML = `<video autoplay playsinline muted></video><div class="hud"><span class="fix"></span><b class="hdg"></b></div>
      <div class="cam-bar"><button class="cam-x">${L('Annuleren', 'Cancel')}</button><button class="shutter" aria-label="${L('Foto maken', 'Take photo')}"></button><button class="cam-ok"></button></div>`;
    document.body.append(d); d.showModal();
    const v = $('video', d); v.srcObject = stream; const track = stream.getVideoTracks()[0];
    const hud = () => {
      const p = gps.fresh(), h = compass.heading;
      $('.fix', d).textContent = p ? `${coord(p)}  ±${num(p.acc)} m` : L('Nog geen GPS-positie', 'No GPS position yet');
      $('.hdg', d).textContent = h ? `${degs(h.true)} ${cardinal(h.true)}` : '';
      $('.cam-ok', d).textContent = shots.length ? `${L('Klaar', 'Done')} (${shots.length})` : L('Camera-app', 'Camera app');
    };
    hud(); const t = setInterval(hud, 250);
    let ended = false; const was = form.dirty; d.setAttribute('aria-label', L('Foto maken', 'Take photo'));
    const end = r => { if (ended) return; ended = true; clearInterval(t); stream.getTracks().forEach(x => x.stop()); removeEventListener('leave', cancel); form.dirty = was; d.close(); d.remove(); resolve(r); };
    const cancel = () => end([]); addEventListener('leave', cancel); d.addEventListener('close', () => end(shots));
    d.addEventListener('cancel', e => { e.preventDefault(); end(shots); });
    $('.cam-x', d).onclick = async () => { if (!shots.length || await sureToLeave()) cancel(); };
    $('.cam-ok', d).onclick = async () => { if (shots.length) return end(shots); const p = await systemCamera(); if (p) end([p]); };
    $('.shutter', d).onclick = async e => {
      const b = e.currentTarget; if (b.disabled || !v.videoWidth) return; b.disabled = true; d.classList.add('flash');
      try {
        let blob;
        if (window.ImageCapture) blob = await Promise.race([new ImageCapture(track).takePhoto(), new Promise((_, no) => setTimeout(no, 4000))]).catch(() => null);
        if (!blob) {
          const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
          blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.93));
        }
        shots.push(await record(blob, 'camera')); form.dirty = true; navigator.vibrate?.(30); if (single) return end(shots); hud();
      } catch (err) { toast(err.message, true); }
      finally { b.disabled = false; d.classList.remove('flash'); }
    };
  });
}

// Four draggable handles over a photo: two on a reference of known length, two on the unknown.
// ref: two points on the thing of known size. lines: [{ p: [a, b] }] what is measured. Both are filled in and kept up to date here.
// onchange gets the possible error in image pixels and returns a label for each line.
export function photoRuler(el, url, ref, lines, onchange) {
  el.innerHTML = `<div class="ruler"><img alt=""><svg></svg><canvas class="loupe" width="120" height="120" hidden></canvas></div>`;
  const box = $('.ruler', el), img = $('img', el), svg = $('svg', el), lp = $('.loupe', el); let pts = [];
  const draw = () => {
    if (!img.naturalWidth || !img.clientWidth) return; const { naturalWidth: w, naturalHeight: h } = img, k = img.clientWidth / w, f = n => (n * k).toFixed(1);
    if (!ref.length) ref.push({ x: w * .25, y: h * .8 }, { x: w * .5, y: h * .8 });
    lines.forEach((l, n) => { const y = h * Math.max(.1, .6 - n * .14); l.p ||= n % 2 ? [{ x: w * .5, y: h * .15 }, { x: w * .5, y: h * .65 }] : [{ x: w * .2, y }, { x: w * .8, y }]; });
    const names = onchange(2 / k) || []; pts = [...ref, ...lines.flatMap(l => l.p)]; svg.setAttribute('viewBox', `0 0 ${img.clientWidth} ${img.clientHeight}`);
    const line = ([a, b], c, t, q = .5) => `<line class="${c}" x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}"/>${t ? `<text x="${f(a.x + (b.x - a.x) * q)}" y="${f(a.y + (b.y - a.y) * q)}" dy="-9">${esc(t)}</text>` : ''}`;
    svg.innerHTML = line(ref, 'r') + lines.map((l, n) => line(l.p, 'm', names[n], n % 2 ? .8 : .3)).join('') + pts.map((p, i) => `<g class="${i < 2 ? 'r' : 'm'}" transform="translate(${f(p.x)} ${f(p.y)})"><circle r="22" class="hit"/><circle r="11"/><path d="M-5 0H5M0-5V5"/></g>`).join('');
  };
  img.onload = draw; img.src = url;
  let drag = -1, dx = 0, dy = 0;
  const at = e => { const r = img.getBoundingClientRect(), k = img.naturalWidth / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k }; };
  svg.onpointerdown = e => {
    const p = at(e); let best = 34 * p.k; drag = -1;
    pts.forEach((q, i) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < best) { best = d; drag = i; dx = q.x - p.x; dy = q.y - p.y; } });
    if (drag >= 0) { svg.setPointerCapture(e.pointerId); e.preventDefault(); }
  };
  svg.onpointermove = e => {
    if (drag < 0) return; const p = at(e), q = pts[drag];
    q.x = Math.min(img.naturalWidth, Math.max(0, p.x + dx)); q.y = Math.min(img.naturalHeight, Math.max(0, p.y + dy)); draw();
    const c = lp.getContext('2d'), s = 30 * p.k; lp.hidden = false; lp.classList.toggle('right', q.x < img.naturalWidth / 2);
    c.fillStyle = '#141920'; c.fillRect(0, 0, 120, 120); c.drawImage(img, q.x - s / 2, q.y - s / 2, s, s, 0, 0, 120, 120);
    c.strokeStyle = '#E8B625'; c.beginPath(); c.moveTo(60, 40); c.lineTo(60, 80); c.moveTo(40, 60); c.lineTo(80, 60); c.stroke();
  };
  svg.onpointerup = svg.onpointercancel = () => { drag = -1; lp.hidden = true; };
  const ro = new ResizeObserver(draw); ro.observe(box);
  return { draw, stop: () => ro.disconnect() };
}
