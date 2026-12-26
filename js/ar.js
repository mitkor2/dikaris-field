// Measuring through the camera with WebXR hit testing. Works in Chrome on Android phones with Google Play Services for AR.
// Safari on iPhone has no WebXR: there the form offers Apple's own Measure app instead.
import { $, L, dist } from './ui.js';

export const MEASURES = { length: () => L('Lengte', 'Length'), width: () => L('Breedte', 'Width'), height: () => L('Hoogte', 'Height'), depth: () => L('Diepte', 'Depth'), other: () => L('Anders', 'Other') };
export const measureName = l => (Object.hasOwn(MEASURES, l) ? MEASURES[l] : MEASURES.other)();
export const arSupported = async () => { try { return !!await navigator.xr?.isSessionSupported('immersive-ar'); } catch { return false; } };
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export async function measureAR() {
  const root = document.createElement('div'); root.className = 'ar';
  root.innerHTML = `<div class="hud"><span class="msg" role="status"></span><b class="live"></b></div><ul class="got"></ul>
    <div class="cam-bar"><button class="cam-x">${L('Ongedaan', 'Undo')}</button><button class="shutter" aria-label="${L('Punt zetten', 'Place point')}"></button><button class="cam-ok">${L('Klaar', 'Done')}</button></div>`;
  document.body.append(root);
  let session;
  try { session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test', 'dom-overlay'], domOverlay: { root } }); } catch (e) { root.remove(); throw e; }
  const done = [], order = Object.keys(MEASURES); let first = null, hit = null, ended = null;
  const result = new Promise(ok => { ended = ok; });
  session.addEventListener('end', () => { removeEventListener('leave', stop); root.remove(); ended(done); });
  const stop = () => session.end().catch(() => {}); addEventListener('leave', stop);
  try {
    const gl = document.createElement('canvas').getContext('webgl', { xrCompatible: true, alpha: true }); await gl.makeXRCompatible?.();
    session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
    const space = await session.requestReferenceSpace('local'), viewer = await session.requestReferenceSpace('viewer'), src = await session.requestHitTestSource({ space: viewer });
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }, pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec3 p;uniform mat4 v,j;uniform float s;void main(){gl_Position=j*v*vec4(p,1.);gl_PointSize=s;}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;uniform vec3 c;void main(){float r=distance(gl_PointCoord,vec2(.5));if(r>.5)discard;gl_FragColor=vec4(r>.34?vec3(.05,.11,.17):c,1.);}'));
    gl.linkProgram(pr); const U = n => gl.getUniformLocation(pr, n), at = gl.getAttribLocation(pr, 'p'), buf = gl.createBuffer(), u = { v: U('v'), j: U('j'), s: U('s'), c: U('c') };
    const dots = (pts, size, col) => { if (!pts.length) return; gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts.flat()), gl.DYNAMIC_DRAW); gl.uniform1f(u.s, size); gl.uniform3fv(u.c, col); gl.drawArrays(gl.POINTS, 0, pts.length); };
    const tape = (a, b) => { const n = Math.max(2, Math.min(240, Math.round(d3(a, b) / 0.01))); return Array.from({ length: n + 1 }, (_, i) => a.map((x, k) => x + (b[k] - x) * i / n)); };
    const GOLD = [.91, .71, .15], WHITE = [1, 1, 1];
    const draw = () => {
      $('.msg', root).textContent = !hit ? L('Beweeg de telefoon langzaam boven het oppervlak', 'Move the phone slowly over the surface') : first ? L('Richt op het eindpunt en tik', 'Aim at the end point and tap') : L('Richt op het beginpunt en tik', 'Aim at the start point and tap');
      $('.live', root).textContent = first && hit ? dist(d3(first, hit.p)) : ''; $('.shutter', root).disabled = !hit;
      $('.cam-x', root).disabled = !first && !done.length;
    };
    const list = () => { $('.got', root).innerHTML = done.map(m => `<li>${measureName(m.label)}: ${dist(m.m)}</li>`).join(''); };
    $('.shutter', root).onclick = () => {
      if (!hit) return; navigator.vibrate?.(20);
      if (!first) first = hit.p; else if (d3(first, hit.p) > 0.002) { done.push({ m: Math.round(d3(first, hit.p) * 1000) / 1000, label: order[Math.min(done.length, 4)], a: first, b: hit.p }); first = null; list(); }
      draw();
    };
    $('.cam-x', root).onclick = () => { if (first) first = null; else done.pop(); list(); draw(); }; $('.cam-ok', root).onclick = stop;
    root.addEventListener('beforexrselect', e => e.preventDefault());
    const frame = (_, f) => {
      session.requestAnimationFrame(frame);
      const pose = f.getViewerPose(space), h = f.getHitTestResults(src)[0]?.getPose(space);
      const m = h?.transform.matrix; hit = m ? { p: [m[12], m[13], m[14]], m } : null; draw();
      const layer = session.renderState.baseLayer; gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); if (!pose) return;
      gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
      for (const v of pose.views) {
        const vp = layer.getViewport(v); gl.viewport(vp.x, vp.y, vp.width, vp.height); gl.uniformMatrix4fv(u.v, false, v.transform.inverse.matrix); gl.uniformMatrix4fv(u.j, false, v.projectionMatrix);
        for (const x of done) { dots(tape(x.a, x.b), 10, WHITE); dots([x.a, x.b], 26, GOLD); }
        if (first) { if (hit) dots(tape(first, hit.p), 10, GOLD); dots([first], 26, GOLD); }
        if (hit) { const c = hit.m, ring = Array.from({ length: 36 }, (_, i) => { const a = i / 18 * Math.PI, x = Math.cos(a) * .04, z = Math.sin(a) * .04; return [c[12] + c[0] * x + c[8] * z, c[13] + c[1] * x + c[9] * z, c[14] + c[2] * x + c[10] * z]; }); dots(ring, 9, WHITE); dots([hit.p], 14, GOLD); }
      }
    };
    draw(); session.requestAnimationFrame(frame);
  } catch (e) { stop(); await result; throw e; }
  return (await result).map(({ m, label }) => ({ m, label }));
}
