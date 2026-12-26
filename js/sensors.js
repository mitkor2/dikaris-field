import * as store from './store.js';
import { headingFromEuler, norm360, haversine } from './geo.js';
import { settings } from './ui.js';

const emitter = () => { const s = new Set(); return { on: f => (s.add(f), () => s.delete(f)), emit: v => [...s].forEach(f => f(v)) }; };

export const gps = (() => {
  const ev = emitter(); let id = null;
  const o = {
    last: null, error: null, on: ev.on,
    start() {
      if (id != null) return;
      if (!navigator.geolocation) { o.error = 'unsupported'; return ev.emit(null); }
      id = navigator.geolocation.watchPosition(p => {
        const c = p.coords;
        o.last = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude ?? null, ts: new Date(p.timestamp).toISOString() };
        o.error = null; ev.emit(o.last);
      }, e => { o.error = e.code === 1 ? 'denied' : 'unavailable'; if (e.code === 1) o.stop(); ev.emit(null); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    },
    stop() { if (id != null) navigator.geolocation.clearWatch(id); id = null; },
    // Only a recent position may stand for "here, now".
    fresh: (ms = 15000) => o.last && Date.now() - Date.parse(o.last.ts) < ms ? o.last : null,
  };
  return o;
})();

export const compass = (() => {
  const ev = emitter(); let on = false, t = 0;
  const angle = () => screen.orientation?.angle ?? window.orientation ?? 0;
  const take = e => {
    let h = null;
    if (e.webkitCompassHeading != null && e.webkitCompassHeading >= 0) h = norm360(e.webkitCompassHeading + angle());
    else if (e.absolute && e.alpha != null) h = headingFromEuler(e.alpha, e.beta, e.gamma, angle());
    if (h == null) return;
    // smooth on the circle
    const d = o.raw == null ? 0 : ((h - o.raw + 540) % 360) - 180;
    o.raw = o.raw == null ? h : norm360(o.raw + d * 0.25); t = Date.now(); ev.emit(o.raw);
  };
  const o = {
    raw: null, on: ev.on,
    // Must be called from a tap: iPhone asks for permission.
    async start() {
      if (on) return true;
      const D = window.DeviceOrientationEvent; if (!D) return false;
      if (D.requestPermission) { try { if (await D.requestPermission() !== 'granted') return false; } catch { return false; } }
      on = true; addEventListener('ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation', take);
      return true;
    },
    needsTap: () => !on && !!window.DeviceOrientationEvent?.requestPermission,
    get heading() { return o.raw != null && Date.now() - t < 3000 ? makeHeading(o.raw, 'sensor') : null; },
  };
  return o;
})();
export const makeHeading = (mag, src) => { const decl = Number(settings.decl) || 0; return { mag: Math.round(norm360(mag) * 10) / 10, decl, true: Math.round(norm360(mag + decl) * 10) / 10, src }; };

// Walked track. Survives a reload: points are kept in localStorage until the track is saved.
export const tracker = (() => {
  const ev = emitter(); let off = null, seen = 0, wake = null, cur = null;
  // With a passcode the points are stored encrypted, else in localStorage.
  const put = s => { if (store.keyed()) { cur = s; store.putTrack(s).catch(e => console.warn('track not stored', e)); } else settings.track = s; };
  const awake = async () => { try { wake = await navigator.wakeLock?.request('screen'); } catch { /* battery saver */ } };
  const o = {
    on: ev.on, get state() { return store.keyed() ? cur : settings.track; }, async load() { if (store.keyed()) cur = await store.getTrack().catch(() => null); },
    start(caseId) { put({ caseId, start: new Date().toISOString(), pts: [] }); o.resume(); },
    resume() {
      if (off || !o.state) return; seen = 0; gps.start(); awake();
      off = gps.on(p => {
        const s = o.state; if (!p || !s || p.acc > 30) return;
        const now = Date.parse(p.ts), gap = s.pts.length && now - seen > 30000, lp = s.pts.at(-1); seen = now;
        if (lp && !gap && haversine(lp, p) < Math.max(4, p.acc / 2)) return;
        s.pts.push({ lat: p.lat, lon: p.lon, acc: p.acc, ts: p.ts, ...(gap ? { g: 1 } : {}) });
        put(s); ev.emit(s);
      });
      ev.emit(o.state);
    },
    stop() { const s = o.state; off?.(); off = null; wake?.release?.(); wake = null; return s; },
    clear() { put(null); ev.emit(null); },
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && off) awake(); });
  return o;
})();
