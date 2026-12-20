import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import Lenis from 'lenis';

const gsap = window.gsap, ScrollTrigger = window.ScrollTrigger;
gsap.registerPlugin(ScrollTrigger);

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover:hover) and (pointer:fine)').matches;
const params = new URLSearchParams(location.search);
const DEBUG_P = params.has('p') ? parseFloat(params.get('p')) : null;

const state = { p: 0, ps: 0, intro: 0, mx: 0, my: 0, mxs: 0, mys: 0, inView: true, ready: false };

/* ---------- smooth scroll (Lenis ↔ GSAP) ---------- */
const lenis = new Lenis({ lerp: reduce ? 1 : 0.085, smoothWheel: !reduce, wheelMultiplier: 0.95, touchMultiplier: 1.25, anchors: false });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add(t => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);
lenis.stop();                                  // locked until loaded
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.scrollTo(0, 0);

/* ---------- word splitting ---------- */
function splitWords(el) {
  const words = el.textContent.trim().split(/\s+/);
  el.setAttribute('aria-label', el.textContent.trim());
  el.innerHTML = '';
  return words.map(w => {
    const outer = document.createElement('span'); outer.className = 'w'; outer.setAttribute('aria-hidden', 'true');
    const inner = document.createElement('span'); inner.className = 'wi'; inner.textContent = w;
    outer.appendChild(inner); el.appendChild(outer); el.appendChild(document.createTextNode(' '));
    return inner;
  });
}
function splitBR(el) {          // keeps <br> line structure
  const parts = el.innerHTML.split(/<br\s*\/?>/i);
  el.setAttribute('aria-label', el.textContent);
  el.innerHTML = '';
  const out = [];
  parts.forEach((line, li) => {
    line.replace(/&amp;/g, '&').trim().split(/\s+/).forEach(w => {
      const o = document.createElement('span'); o.className = 'w'; o.setAttribute('aria-hidden', 'true');
      const i = document.createElement('span'); i.className = 'wi'; i.textContent = w;
      o.appendChild(i); el.appendChild(o); el.appendChild(document.createTextNode(' ')); out.push(i);
    });
    if (li < parts.length - 1) el.appendChild(document.createElement('br'));
  });
  return out;
}

/* ---------- wordmark fit ---------- */
const wordmark = $('#wordmark');
const wmSpan = $('span', wordmark);
{
  const txt = wmSpan.textContent;
  wmSpan.innerHTML = [...txt].map(c => `<span class="lw"><span class="lt">${c}</span></span>`).join('');
}
function fitWordmark() {
  const target = wordmark.clientWidth;
  wordmark.style.fontSize = '100px';
  wmSpan.style.display = 'inline-flex';
  const w = wmSpan.getBoundingClientRect().width || 1;
  wordmark.style.fontSize = (100 * target / w) + 'px';
}

/* ---------- camera film ---------- */
// t, az°, el°, dist, tx,ty,tz, fov, ox (screen offset, fraction of width)
const KEYS = ['az', 'el', 'd', 'tx', 'ty', 'tz', 'fov', 'ox'];
const KF = [
  [0.00,  24,  8, 7.5,  0.0, 1.00, 0.0, 30,  0.00],
  [0.10,  20,  9, 7.3,  0.0, 1.00, 0.0, 30,  0.00],
  [0.165,-34, 13, 7.6,  0.5, 1.00, 0.0, 30,  0.21],
  [0.285,-40, 14, 7.2,  0.5, 1.00, 0.0, 30,  0.21],
  [0.325,-30, 16, 7.0,  0.0, 0.95, 0.0, 30,  0.00],
  [0.36,   20, 8, 3.6,  0.9, 1.40, 0.8, 30, -0.13],
  [0.425,  26, 8, 3.5,  0.9, 1.40, 0.8, 30, -0.13],
  [0.49,   60,10, 3.9,  1.35,1.25, 0.15,30,  0.14],
  [0.54,   66,10, 3.8,  1.35,1.25, 0.15,30,  0.14],
  [0.60,  116,22, 5.4,  1.3, 0.85, 0.7, 30, -0.13],
  [0.645, 124,22, 5.3,  1.3, 0.85, 0.7, 30, -0.13],
  [0.70,  185,20, 8.4,  0.0, 1.00, 0.0, 30,  0.00],
  [0.765, 258,14, 4.3, -2.5, 0.90, 0.5, 30,  0.14],
  [0.83,  266,14, 4.2, -2.5, 0.90, 0.5, 30,  0.14],
  [0.89,  325,10, 4.9, -0.6, 1.20, 0.6, 30, -0.13],
  [0.935, 332,10, 4.9, -0.6, 1.20, 0.6, 30, -0.13],
  [0.975, 340,20, 9.2,  0.0, 0.95, 0.0, 30,  0.00],
  [1.00,  345,22, 9.6,  0.0, 0.95, 0.0, 30,  0.00],
].map(r => { const o = { t: r[0] }; KEYS.forEach((k, i) => o[k] = r[i + 1]); return o; });
const cam = {};
function evalCam(p) {
  p = clamp(p);
  let i = 0; while (i < KF.length - 2 && p >= KF[i + 1].t) i++;
  const k0 = KF[i], k1 = KF[i + 1], km = KF[i - 1], kp = KF[i + 2];
  const dt = k1.t - k0.t, u = clamp((p - k0.t) / dt), u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  for (const k of KEYS) {
    const m0 = km ? (k1[k] - km[k]) / (k1.t - km.t) : (k1[k] - k0[k]) / dt;
    const m1 = kp ? (kp[k] - k0[k]) / (kp.t - k0.t) : (k1[k] - k0[k]) / dt;
    cam[k] = h00 * k0[k] + h10 * dt * m0 + h01 * k1[k] + h11 * dt * m1;
  }
  return cam;
}

/* ---------- DOM refs ---------- */
const stage = $('#stage'), journey = $('#journey');
const chapters = $$('.ch');
const pins = $$('.pin').map(el => ({ el, a: +el.dataset.a, b: +el.dataset.b, pos: new THREE.Vector3(...el.dataset.pos.split(',').map(Number)), on: false }));
const viewTitle = $('.view-title');
const aboutWords = (() => { const el = $('#aboutText'); const ws = el.textContent.trim().split(/\s+/); el.innerHTML = ws.map(w => `<span class="aw">${w}</span>`).join(' '); return $$('.aw', el); })();
const miniIdx = $('#miniIdx'), miniLabel = $('#miniLabel'), miniBar = $('#miniBar'), azread = $('#azread');
let aboutOn = -1;

function updateChapters(p) {
  const intro = state.intro;
  for (const el of chapters) {
    const a = +el.dataset.a, b = +el.dataset.b, f = .028;
    let op = sstep(a, a + f, p) * (1 - sstep(b - f, b, p));
    const ty = (1 - sstep(a, a + f, p)) * 26 - sstep(b - f, b, p) * 26;
    if (a === 0) op *= sstep(.35, 1, intro);
    el.style.opacity = op.toFixed(3);
    el.style.visibility = op < .01 ? 'hidden' : 'visible';
    el.style.setProperty('--ty', ty.toFixed(1) + 'px');
  }
  // wordmark leaves with the hero
  const wo = 1 - sstep(.07, .16, p);
  wordmark.style.opacity = wo.toFixed(3);
  wordmark.style.visibility = wo < .01 ? 'hidden' : 'visible';
  wordmark.style.transform = `translate3d(0,${(-p * 70).toFixed(2)}vh,0)`;
  // about words
  const wp = clamp((p - .138) / (.265 - .138));
  const n = Math.floor(wp * (aboutWords.length + 1));
  if (n !== aboutOn) { aboutWords.forEach((w, i) => w.classList.toggle('on', i < n)); aboutOn = n; }
  viewTitle.style.opacity = (1 - sstep(.345, .385, p)).toFixed(3);
  // minimap
  let idx = '01', label = 'Intro';
  if (p >= .115) { idx = '02'; label = 'About'; }
  if (p >= .305) { idx = '03'; label = '360° view'; }
  let activePin = null;
  for (const pn of pins) if (p >= pn.a && p <= pn.b) activePin = pn;
  if (activePin) { idx = '04'; label = $('b', activePin.el).textContent; }
  if (p >= .955) { idx = '05'; label = 'Services'; }
  if (miniIdx.textContent !== idx) miniIdx.textContent = idx;
  if (miniLabel.textContent !== label) miniLabel.textContent = label;
  miniBar.style.transform = `scaleX(${p.toFixed(4)})`;
  // keep scrolling cue
  $('#keep').style.opacity = (1 - sstep(.02, .06, p)).toFixed(2);
  // nav state
  if (p < .12) setActive(null); else if (p < .305) setActive('about'); else setActive('view');
}

/* ---------- active nav ---------- */
const navLinks = $$('.nl');
let activeSec = '__';
function setActive(name) {
  if (name === activeSec) return; activeSec = name;
  navLinks.forEach(l => l.classList.toggle('is-on', l.dataset.sec === name));
}

/* ---------- WebGL machine ---------- */
let gl = null;
async function loadModel(onProgress) {
  const canGz = 'DecompressionStream' in window;
  const url = 'assets/machine.wasm';
  const res = await fetch(url);
  if (!res.ok) throw new Error('model fetch failed');
  const total = +res.headers.get('content-length') || (canGz ? 4.1e6 : 12.4e6);
  const reader = res.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onProgress(Math.min(.96, got / total)); }
  let buf = await new Blob(chunks).arrayBuffer();
  const u8 = new Uint8Array(buf, 0, 4);
  if (u8[0] === 0x1f && u8[1] === 0x8b) {
    buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return new Promise((ok, no) => new GLTFLoader().parse(buf, '', ok, no));
}

async function initGL(onProgress) {
  const canvas = $('#gl');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) { return null; }
  if (!renderer.getContext()) return null;
  const small = Math.min(innerWidth, innerHeight) < 700;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.035).texture;
  scene.environmentIntensity = 1.05;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);

  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(-3.2, 7, 4.6);
  key.castShadow = true;
  key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
  key.shadow.radius = 9; key.shadow.blurSamples = 20; key.shadow.bias = -0.0005;
  scene.add(key, key.target);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xdde1ea, 0.55));

  // ground: soft cast shadow + baked contact blob
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 9.6), new THREE.ShadowMaterial({ opacity: 0.2 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const c2 = document.createElement('canvas'); c2.width = c2.height = 256;
  { const g = c2.getContext('2d'); const gr = g.createRadialGradient(128, 128, 8, 128, 128, 128); gr.addColorStop(0, 'rgba(0,0,0,.42)'); gr.addColorStop(.55, 'rgba(0,0,0,.14)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c2), transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.004; blob.scale.set(8.6, 4.0, 1); scene.add(blob);

  const gltf = await loadModel(onProgress);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.28, roughness: 0.46 });
  const parts = {};
  gltf.scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    const geo = mesh.geometry; // vertex colours are authored as sRGB — convert to the linear working space
    const c = geo.attributes.color, n = c.count, arr = new Float32Array(n * 3), col = new THREE.Color();
    for (let i = 0; i < n; i++) { col.setRGB(c.getX(i), c.getY(i), c.getZ(i), THREE.SRGBColorSpace); arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    mesh.material = mat; mesh.frustumCulled = false; mesh.receiveShadow = false;
    mesh.castShadow = mesh.name === 'static';       // shadow map is baked once; moving parts stay out of it
    parts[mesh.name] = mesh;
  });
  const machine = new THREE.Group(); machine.add(gltf.scene); scene.add(machine);
  /* the machine "works": pallets index along the two conveyor levels, parts advance on the belt,
     the pick head travels and dips. One smooth cycle, driven by time (not scroll). */
  const CYCLE = 9, sm = x => x * x * (3 - 2 * x), seg = (u, a, b) => sm(clamp((u - a) / (b - a)));
  function animateMachine(time) {
    if (reduce) return;
    const u = (time % CYCLE) / CYCLE;
    const s = seg(u, .04, .30) - seg(u, .54, .80);              // 0 → 1 → 0 : index out, hold, index back
    const h = seg(u, .30, .40) - seg(u, .46, .54);              // pick-head pulse while pallets dwell
    const tr = seg(u, .12, .30) - seg(u, .62, .80);
    for (let i = 0; i < 4; i++) if (parts['up' + i]) parts['up' + i].position.x = .5 * s;
    for (let i = 0; i < 3; i++) if (parts['lo' + i]) parts['lo' + i].position.x = -.5 * s;
    for (let i = 0; i < 3; i++) if (parts['bp' + i]) parts['bp' + i].position.z = .38 * s;
    if (parts.head) { parts.head.position.z = .3 * tr; parts.head.position.y = -.07 * h; }
  }
  renderer.shadowMap.needsUpdate = true;

  const el = stage;
  function size() {
    const w = el.clientWidth, h = el.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    return { w, h };
  }
  let dims = size();
  const pos = new THREE.Vector3(), tmp = new THREE.Vector3();

  function render(p, time) {
    animateMachine(time);
    const c = evalCam(p);
    const aspect = dims.w / dims.h;
    const mul = clamp(1.15 / aspect, 1, 2.6);            // keep the machine in frame on portrait screens
    const ease = 1 - Math.pow(1 - clamp(state.intro), 4);
    const idle = reduce ? 0 : Math.sin(time * .22) * 1.6 * (1 - sstep(.1, .2, p));
    const az = (c.az + idle + state.mxs * 3.2 + (1 - ease) * 38) * Math.PI / 180;
    const el = (c.el - state.mys * 1.6 - (1 - ease) * 5) * Math.PI / 180;
    const d = c.d * mul * (1 + (1 - ease) * 0.4);
    const ce = Math.cos(el);
    pos.set(c.tx + d * ce * Math.sin(az), c.ty + d * Math.sin(el), c.tz + d * ce * Math.cos(az));
    camera.position.copy(pos);
    camera.lookAt(c.tx, c.ty, c.tz);
    camera.fov = c.fov;
    const ox = aspect > 1.1 ? c.ox : 0;
    camera.setViewOffset(dims.w, dims.h, -ox * dims.w, 0, dims.w, dims.h);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    renderer.domElement.style.opacity = sstep(0, .5, state.intro);
    renderer.render(scene, camera);
    // project callout anchors
    for (const pn of pins) {
      const vis = sstep(pn.a, pn.a + .014, p) * (1 - sstep(pn.b - .014, pn.b, p));
      pn.el.style.opacity = vis.toFixed(3);
      pn.el.style.visibility = vis < .01 ? 'hidden' : 'visible';
      if (vis < .01) { if (pn.on) { pn.el.classList.remove('is-on'); pn.on = false; } continue; }
      tmp.copy(pn.pos).project(camera);
      const x = (tmp.x * .5 + .5) * dims.w, y = (-tmp.y * .5 + .5) * dims.h;
      pn.el.style.setProperty('--x', x.toFixed(1) + 'px');
      pn.el.style.setProperty('--y', y.toFixed(1) + 'px');
      pn.el.style.setProperty('--lx', clamp((vis - .3) / .7).toFixed(3));
      const on = vis > .55 && tmp.z < 1;
      if (on !== pn.on) { pn.el.classList.toggle('is-on', on); pn.on = on; }
    }
    return c;
  }
  window.addEventListener('resize', () => { dims = size(); });
  return { render, resize: () => { dims = size(); } };
}

/* ---------- preloader / boot ---------- */
const pre = $('#preloader'), preCount = $('#preCount'), preLine = $('#preLine');
const load = { model: 0, shown: 0, fonts: 0 };
function paintLoad() {
  const target = clamp(load.model * .9 + load.fonts * .1);
  load.shown += (target - load.shown) * .12;
  const v = Math.round(load.shown * 100);
  preCount.textContent = String(v).padStart(3, '0');
  preLine.style.transform = `scaleX(${load.shown})`;
}
const paintTick = () => paintLoad();
gsap.ticker.add(paintTick);

document.fonts.ready.then(() => { load.fonts = 1; });

async function boot() {
  const t0 = performance.now();
  try {
    gl = await initGL(v => { load.model = v; });
  } catch (err) { console.warn('3D unavailable', err); gl = null; }
  if (!gl) { document.body.classList.add('no-gl'); load.model = 1; }
  load.model = 1;
  fitWordmark();
  buildSections();
  // wait for counter to catch up and a minimum duration
  await new Promise(res => { const chk = () => { if (load.shown > .985 && performance.now() - t0 > (params.has('nopre') ? 0 : 1100)) res(); else setTimeout(chk, 40); }; chk(); });
  gsap.ticker.remove(paintTick);
  preCount.textContent = '100'; preLine.style.transform = 'scaleX(1)';
  state.ready = true;
  window.__ready = true;
  pre.classList.add('is-done');
  document.body.classList.remove('is-loading');
  if (DEBUG_P === null) lenis.start();
  introAnim();
  ScrollTrigger.refresh();
  setTimeout(() => { if (!localStorage.getItem('be-consent')) $('#cookie').hidden = false; }, 2400);
}

function introAnim() {
  gsap.to(state, { intro: 1, duration: reduce ? .01 : 2.6, ease: 'expo.out' });
  gsap.fromTo($$('.lt', wordmark), { yPercent: 110 }, { yPercent: 0, duration: reduce ? .01 : 1.5, ease: 'expo.out', stagger: .07, delay: .25 });
  gsap.from($$('.hud-tl span,.hud-tr span'), { opacity: 0, y: 8, duration: 1, stagger: .1, delay: .9, ease: 'power3.out' });
  gsap.from('.nav > *', { opacity: 0, y: -14, duration: 1, stagger: .08, delay: .5, ease: 'power3.out' });
  gsap.from('.mini', { opacity: 0, y: 14, duration: 1, delay: 1.2, ease: 'power3.out' });
}

/* ---------- main loop ---------- */
const clock = new THREE.Clock();
let lastAz = 0;
function frame() {
  if (!state.ready && DEBUG_P === null) return;
  const dt = Math.min(clock.getDelta(), .05);
  const raw = DEBUG_P !== null ? DEBUG_P : state.p;
  state.ps += (raw - state.ps) * (DEBUG_P !== null ? 1 : 1 - Math.exp(-dt * 9));
  if (Math.abs(raw - state.ps) < 1e-5) state.ps = raw;
  state.mxs += (state.mx - state.mxs) * (1 - Math.exp(-dt * 3));
  state.mys += (state.my - state.mys) * (1 - Math.exp(-dt * 3));
  if (state.inView || DEBUG_P !== null) {
    updateChapters(state.ps);
    if (gl) { const c = gl.render(state.ps, clock.elapsedTime); const a = ((c.az % 360) + 360) % 360; if (Math.abs(a - lastAz) > .4) { azread.textContent = 'AZ ' + String(Math.round(a)).padStart(3, '0') + '°'; lastAz = a; } }
  }
}
gsap.ticker.add(frame);

ScrollTrigger.create({
  trigger: journey, start: 'top top', end: 'bottom bottom',
  onUpdate: s => { state.p = s.progress; }
});
ScrollTrigger.create({ trigger: journey, start: 'top bottom', end: 'bottom top', onToggle: s => { state.inView = s.isActive; } });

addEventListener('pointermove', e => { state.mx = (e.clientX / innerWidth - .5) * 2; state.my = (e.clientY / innerHeight - .5) * 2; }, { passive: true });

/* ---------- sections ---------- */
function buildSections() {
  /* rails */
  const L = [['part-gearbox-housing', 'BE-P01', 'Gearbox housing'], ['part-cradle-inserts', 'BE-P02', 'Brass-insert cradle'], ['part-timing-screw', 'BE-P03', 'Timing screw'], ['assembly-render', 'BE-A01', 'Assembly Rev 2.4'], ['part-vacuum-pick-head', 'BE-P04', 'Vacuum pick head']];
  const R = [['part-bayonet-slot', 'BE-P05', 'Bayonet coupling'], ['part-clamp-assembly', 'BE-P06', 'Clamp assembly'], ['hero-render', 'BE-A02', 'Conveyor cell'], ['part-gearbox-housing', 'BE-P01', 'Gearbox housing'], ['part-timing-screw', 'BE-P03', 'Timing screw']];
  const fill = (host, list) => { host.innerHTML = list.map(([f, c, n]) => `<figure class="plate"><img src="assets/${f}.webp" alt="" loading="lazy" decoding="async"><figcaption><b>${c}</b><span>${n}</span></figcaption></figure>`).join(''); };
  fill($('#railL'), L); fill($('#railR'), R);

  /* services scroll film */
  const svcSec = $('#services'), railL = $('#railL'), railR = $('#railR');
  const panels = $$('.svc'), tabs = $$('#svcTabs button'), cur = $('#svcCur');
  let svcIdx = -1;
  const setSvc = i => {
    if (i === svcIdx) return; svcIdx = i;
    panels.forEach((p, k) => p.classList.toggle('is-on', k === i));
    tabs.forEach((t, k) => t.classList.toggle('is-on', k === i));
    cur.textContent = String(i + 1).padStart(2, '0');
  };
  setSvc(0);
  ScrollTrigger.create({
    trigger: svcSec, start: 'top top', end: 'bottom bottom',
    onUpdate: s => {
      const p = s.progress, vh = innerHeight, vw = innerWidth;
      setSvc(clamp(Math.floor((p - .05) / .9 * 4), 0, 3));
      if (vw > 900) {
        const e = 1 - Math.pow(1 - sstep(.0, .16, p), 3);
        const ex = Math.min(vw * .3, 420);
        const hL = railL.offsetHeight, hR = railR.offsetHeight;
        railL.style.transform = `translate3d(${-(1 - e) * ex}px,${lerp(vh * .2, -(hL - vh * .78), p).toFixed(1)}px,0)`;
        railR.style.transform = `translate3d(${(1 - e) * ex}px,${lerp(-(hR - vh * .82), vh * .16, p).toFixed(1)}px,0)`;
      }
    }
  });
  tabs.forEach(t => t.addEventListener('click', () => {
    const i = +t.dataset.i, H = svcSec.offsetHeight - innerHeight;
    lenis.scrollTo(svcSec.offsetTop + (.05 + (i + .5) / 4 * .9) * H, { duration: 1.6, easing: easeOut });
  }));

  /* split headings */
  const splitTargets = ['.w-intro h2', '.w-outro h2', '.proc-head h2', '.contact-l h2', '.foot-slogan', '.view-title'].map(s => $(s)).filter(Boolean);
  splitTargets.forEach(el => {
    const words = splitBR(el);
    if (el.classList.contains('view-title')) { gsap.set(words, { yPercent: 0 }); return; }
    gsap.set(words, { yPercent: 108 });
    ScrollTrigger.create({ trigger: el, start: 'top 86%', once: true, onEnter: () => gsap.to(words, { yPercent: 0, duration: 1.3, ease: 'expo.out', stagger: .06 }) });
  });
  $$('.w-sub,.proc-sub,.contact-sub,.mail,.contact-loc,.form,.w-hint').forEach(el => {
    gsap.set(el, { opacity: 0, y: 30 });
    ScrollTrigger.create({ trigger: el, start: 'top 90%', once: true, onEnter: () => gsap.to(el, { opacity: 1, y: 0, duration: 1.1, ease: 'expo.out' }) });
  });

  /* horizontal work */
  const track = $('#workTrack'), bar = $('#workBar');
  const dist = () => Math.max(0, track.scrollWidth - innerWidth);
  const tween = gsap.to(track, {
    x: () => -dist(), ease: 'none',
    scrollTrigger: { trigger: '#work', start: 'top top', end: () => '+=' + dist(), pin: '#workPin', scrub: true, invalidateOnRefresh: true, anticipatePin: 1, onUpdate: s => { bar.style.transform = `scaleX(${s.progress.toFixed(4)})`; setActive('work'); }, onLeaveBack: () => setActive('services') }
  });
  $$('.w-card').forEach(card => {
    const img = $('img', card);
    gsap.fromTo(img, { x: '-4%' }, { x: '4%', ease: 'none', scrollTrigger: { trigger: card, containerAnimation: tween, start: 'left right', end: 'right left', scrub: true } });
    gsap.from(card, { opacity: 0, scale: .94, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: card, containerAnimation: tween, start: 'left 92%', toggleActions: 'play none none reverse' } });
  });

  /* process */
  const steps = $('#steps'); const sf = document.createElement('i'); sf.className = 'steps-fill'; steps.appendChild(sf);
  gsap.to(sf, { scaleY: 1, ease: 'none', scrollTrigger: { trigger: steps, start: 'top 60%', end: 'bottom 55%', scrub: true } });
  $$('.step').forEach(st => ScrollTrigger.create({ trigger: st, start: 'top 62%', onEnter: () => st.classList.add('is-on'), onLeaveBack: () => st.classList.remove('is-on') }));

  /* nav state by section */
  ScrollTrigger.create({ trigger: '#services', start: 'top 50%', end: 'bottom 50%', onToggle: s => { if (s.isActive) setActive('services'); } });
  ScrollTrigger.create({ trigger: '#process', start: 'top 55%', end: 'bottom 55%', onToggle: s => { if (s.isActive) setActive('process'); } });
  ScrollTrigger.create({ trigger: '#contact', start: 'top 55%', end: 'bottom bottom', onToggle: s => { if (s.isActive) setActive(null); } });

  /* marquee reacts to scroll velocity */
  const mq = $('#marquee');
  lenis.on('scroll', ({ velocity }) => { const v = clamp(velocity / 40, -1, 1); mq.style.transform = `skewX(${(-v * 7).toFixed(2)}deg)`; });
}

/* ---------- nav, anchors, menu ---------- */
const easeOut = t => 1 - Math.pow(1 - t, 4);
const nav = $('#nav');
lenis.on('scroll', ({ scroll }) => nav.classList.toggle('is-scrolled', scroll > 12));
const burger = $('#burger'), menu = $('#menu');
function setMenu(open) {
  burger.setAttribute('aria-expanded', open); menu.classList.toggle('is-open', open); menu.setAttribute('aria-hidden', !open);
  burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  open ? lenis.stop() : (state.ready && lenis.start());
}
burger.addEventListener('click', () => setMenu(burger.getAttribute('aria-expanded') !== 'true'));

const tabsEl = $('.tabs'), formTabs = $$('.tabs button'), submitLabel = $('#submitLabel');
function setTab(name) {
  formTabs.forEach(b => { const on = b.dataset.tab === name; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on); });
  tabsEl.classList.toggle('is-quote', name === 'quote');
  submitLabel.textContent = name === 'quote' ? 'Get quote' : 'Request a demo';
  form.dataset.mode = name;
}
formTabs.forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

document.addEventListener('click', e => {
  const open = e.target.closest('[data-open]');
  if (open) { e.preventDefault(); openModal(open.dataset.open); return; }
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const h = a.getAttribute('href');
  e.preventDefault();
  if (a.dataset.tab) setTab(a.dataset.tab);
  if (menu.classList.contains('is-open')) { setMenu(false); setTimeout(() => go(h), 350); } else go(h);
});
function go(h) {
  if (h === '#top') return lenis.scrollTo(0, { duration: 2, easing: easeOut });
  const t = $(h); if (!t) return;
  lenis.scrollTo(t, { duration: 2, easing: easeOut, offset: h === '#contact' ? -nav.offsetHeight : 0 });
}

/* ---------- contact form (mailto) ---------- */
const form = $('#form'), fMsg = $('#fMsg');
form.addEventListener('submit', e => {
  e.preventDefault();
  const fd = new FormData(form); const mode = form.dataset.mode || 'demo';
  let ok = true;
  ['name', 'email', 'message'].forEach(n => { const f = form.elements[n]; const bad = !f.value.trim() || (n === 'email' && !/^\S+@\S+\.\S+$/.test(f.value)); f.closest('.field').classList.toggle('err', bad); if (bad) ok = false; });
  if (!ok) { fMsg.textContent = 'Please complete your name, a valid email and a short message.'; fMsg.style.color = 'var(--red)'; return; }
  const subject = (mode === 'quote' ? 'Quote request' : 'Demo request') + ' — ' + fd.get('name') + (fd.get('company') ? ' (' + fd.get('company') + ')' : '');
  const body = `${mode === 'quote' ? 'Quote request' : 'Demo request'}\n\nName: ${fd.get('name')}\nCompany: ${fd.get('company') || '-'}\nEmail: ${fd.get('email')}\nService: ${fd.get('service')}\n\nProject details:\n${fd.get('message')}\n`;
  fMsg.style.color = 'var(--ink)';
  fMsg.innerHTML = 'Opening your email app… if nothing happens, write to <a href="mailto:Enquiries@BoparaiEngineering.co.uk" style="text-decoration:underline">Enquiries@BoparaiEngineering.co.uk</a>.';
  location.href = 'mailto:Enquiries@BoparaiEngineering.co.uk?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
});
setTab('demo');

/* ---------- cookies & privacy ---------- */
const cookie = $('#cookie');
cookie.addEventListener('click', e => {
  const b = e.target.closest('[data-consent]'); if (!b) return;
  localStorage.setItem('be-consent', b.dataset.consent); cookie.hidden = true;
});
const modal = $('#privacy');
function openModal(which) {
  if (which === 'cookies') { cookie.hidden = false; return; }
  modal.hidden = false; lenis.stop(); $('.modal-x', modal).focus();
}
function closeModal() { modal.hidden = true; if (state.ready) lenis.start(); }
modal.addEventListener('click', e => { if (e.target.closest('[data-close]') || e.target === modal) closeModal(); });
addEventListener('keydown', e => { if (e.key === 'Escape') { if (!modal.hidden) closeModal(); else if (menu.classList.contains('is-open')) setMenu(false); } });

/* ---------- misc ---------- */
$('#yr').textContent = new Date().getFullYear();
function tickClock() {
  const f = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London', timeZoneName: 'short' }).formatToParts(new Date());
  const g = t => (f.find(x => x.type === t) || {}).value || '';
  $('#clock').textContent = `${g('hour')}:${g('minute')} ${g('timeZoneName') || 'GMT'}`;
}
tickClock(); setInterval(tickClock, 15000);

/* cursor */
if (fine) {
  const cur = $('.cursor'), dot = $('i', cur), ring = $('b', cur);
  const dx = gsap.quickTo(dot, 'x', { duration: .08 }), dy = gsap.quickTo(dot, 'y', { duration: .08 });
  const rx = gsap.quickTo(ring, 'x', { duration: .45, ease: 'power3' }), ry = gsap.quickTo(ring, 'y', { duration: .45, ease: 'power3' });
  addEventListener('pointermove', e => { dx(e.clientX); dy(e.clientY); rx(e.clientX); ry(e.clientY); }, { passive: true });
  document.addEventListener('pointerover', e => {
    const v = e.target.closest('[data-cursor]');
    const l = e.target.closest('a,button,input,select,textarea,label');
    cur.classList.toggle('is-view', !!v); cur.classList.toggle('is-link', !!l && !v);
    ring.textContent = v ? v.dataset.cursor : '';
  });
}

addEventListener('resize', () => { fitWordmark(); ScrollTrigger.refresh(); });
fitWordmark();
window.__be = { state, lenis, KF, evalCam };
boot();
