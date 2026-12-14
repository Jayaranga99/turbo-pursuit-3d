(() => {
'use strict';
const $ = id => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LANES = [-4.5, -1.5, 1.5, 4.5], ROAD_W = 12, MAXX = 5.2, SEG = 16, NSEG = 14, SPAWN_Z = -175;
const BASE = 24, RACE = 48;
const GOALS = [100, 500, 600], BOOST_AT = 50, CRASH_LOSS = 25;
const COLORS = [0xe53935, 0x1e6bff, 0x43a047, 0xfdd835];

/* ---------- Poki SDK helper ---------- */
let pokiReady = false, pokiGameplayActive = false, adPaused = false;
function safePoki(fnName, ...args) {
  try {
    const sdk = window.PokiSDK;
    if (!sdk || typeof sdk[fnName] !== 'function') return null;
    return sdk[fnName](...args);
  } catch (e) {
    return null;
  }
}
function setGameplayActive(active) {
  if (active && !pokiGameplayActive && state === 'play' && !adPaused) {
    pokiGameplayActive = true;
    safePoki('gameplayStart');
  } else if (!active && pokiGameplayActive) {
    pokiGameplayActive = false;
    safePoki('gameplayStop');
  }
}
function runAdBreak(onDone) {
  setGameplayActive(false);
  const res = safePoki('commercialBreak', () => {
    adPaused = true;
    engine(false);
  });
  if (res && typeof res.then === 'function') {
    res.then(() => {
      adPaused = false;
      last = performance.now();
      if (typeof onDone === 'function') onDone();
    }, () => {
      adPaused = false;
      last = performance.now();
      if (typeof onDone === 'function') onDone();
    });
  } else {
    adPaused = false;
    if (typeof onDone === 'function') onDone();
  }
}
(() => {
  const initRes = safePoki('init');
  if (initRes && typeof initRes.then === 'function') {
    initRes.then(() => {
      pokiReady = true;
      safePoki('gameLoadingFinished');
    }, () => {
      pokiReady = true;
      safePoki('gameLoadingFinished');
    });
  } else {
    pokiReady = true;
    safePoki('gameLoadingFinished');
  }
})();

/* ---------- Renderer / scene / sky / lighting ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x9fcbe8, 0.0062);
(() => {
  const c = document.createElement('canvas'); c.width = 2; c.height = 256;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#2374c9'); g.addColorStop(.52, '#7bc0f0'); g.addColorStop(1, '#d6eefc');
  x.fillStyle = g; x.fillRect(0, 0, 2, 256);
  scene.background = new THREE.CanvasTexture(c);
})();

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 340);
let baseFov = 62, fovK = 0;

scene.add(new THREE.HemisphereLight(0xdff2ff, 0x4d634d, 0.9));
const sun = new THREE.DirectionalLight(0xfff6e5, 0.95);
sun.position.set(14, 24, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 90;
const dCam = 26;
sun.shadow.camera.left = -dCam; sun.shadow.camera.right = dCam;
sun.shadow.camera.top = dCam; sun.shadow.camera.bottom = -dCam;
sun.shadow.bias = -0.0005;
scene.add(sun);

/* ---------- Shared geometry / materials ---------- */
const UNIT = new THREE.BoxGeometry(1, 1, 1);
const WHEEL = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12); WHEEL.rotateZ(Math.PI / 2);
const COIN = new THREE.CylinderGeometry(0.52, 0.52, 0.14, 18); COIN.rotateX(Math.PI / 2);
const SPH = new THREE.SphereGeometry(1, 10, 8);
const CONE = new THREE.ConeGeometry(0.18, 1.35, 10); CONE.rotateX(Math.PI / 2);

const mats = {}, M = c => mats[c] || (mats[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.1 }));
const COIN_MAT = new THREE.MeshStandardMaterial({ color: 0xffd700, emissive: 0x8a6400, roughness: 0.25, metalness: 0.7 });
const HEAD = new THREE.MeshBasicMaterial({ color: 0xfffbe0 });
const TAIL_ON = new THREE.MeshBasicMaterial({ color: 0xff2424 }), TAIL_OFF = new THREE.MeshBasicMaterial({ color: 0x730e0e });
const SKIN_MAT = new THREE.MeshStandardMaterial({ color: 0xe6b08a, roughness: 0.75, metalness: 0.02 });
const FIRE_OUTER_MAT = new THREE.MeshBasicMaterial({ color: 0xff1e00, transparent: true, opacity: 0.9 });
const FIRE_INNER_MAT = new THREE.MeshBasicMaterial({ color: 0xff6a00, transparent: true, opacity: 0.95 });

function box(p, w, h, d, c, x, y, z, cast = false, recv = false) {
  const m = new THREE.Mesh(UNIT, typeof c === 'number' ? M(c) : c);
  m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = recv;
  p.add(m); return m;
}
function sph(p, rx, ry, rz, c, x, y, z, cast = false) {
  const m = new THREE.Mesh(SPH, typeof c === 'number' ? M(c) : c);
  m.scale.set(rx, ry, rz); m.position.set(x, y, z);
  m.castShadow = cast;
  p.add(m); return m;
}
function wheels(g, w, zs, r) {
  zs.forEach(z => [-1, 1].forEach(s => {
    const m = new THREE.Mesh(WHEEL, M(0x141418));
    m.position.set(s * w / 2, 0.4 * r, z); m.scale.setScalar(r); m.castShadow = true;
    g.add(m);
  }));
}

/* ---------- Modified Racer Car (sleek body + twin exhaust + red fire) ---------- */
function mkCar(color, isPlayer = false) {
  const g = new THREE.Group(), ch = new THREE.Group();
  const bm = new THREE.MeshStandardMaterial({ color, roughness: 0.24, metalness: 0.45 });
  const accent = new THREE.MeshStandardMaterial({ color: 0x161920, roughness: 0.45, metalness: 0.35 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x121e2b, roughness: 0.1, metalness: 0.85 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc8d0d8, roughness: 0.2, metalness: 0.85 });
  const tails = [], wh = [], steer = [], flames = [];
  g.add(ch);

  box(ch, 2.08, .44, 4.45, bm, 0, .62, 0, true, true);
  [-1, 1].forEach(s => {
    box(ch, .18, .22, 2.55, accent, s * 1.04, .46, .05, true);
    box(ch, .12, .12, 1.3, bm, s * .76, .95, -1.35, true);
  });

  box(ch, 1.88, .18, 1.45, bm, 0, .9, -1.42, true);
  box(ch, .68, .16, .85, accent, 0, 1.03, -1.38, true);
  box(ch, 1.94, .22, 1.15, bm, 0, .94, 1.58, true);
  box(ch, 1.66, .52, 1.82, bm, 0, 1.26, .22, true);
  box(ch, 1.7, .28, 1.42, glass, 0, 1.29, .22);
  const ws = box(ch, 1.58, .56, .1, glass, 0, 1.31, -.78); ws.rotation.x = .56;
  const rw = box(ch, 1.58, .5, .1, glass, 0, 1.31, 1.24); rw.rotation.x = -.56;
  box(ch, 1.46, .08, 1.5, bm, 0, 1.56, .22, true);

  box(ch, 2.12, .24, .24, accent, 0, .45, -2.25, true);
  box(ch, 2.12, .26, .28, accent, 0, .46, 2.25, true);
  box(ch, 2.06, .09, .52, accent, 0, 1.34, 2.08, true);
  [-.68, .68].forEach(x => box(ch, .1, .28, .22, accent, x, 1.18, 2.06, true));

  [-1, 1].forEach(s => {
    box(ch, .44, .18, .12, HEAD, s * .74, .78, -2.21);
    tails.push(box(ch, .48, .16, .12, TAIL_OFF, s * .74, .78, 2.21));
    box(ch, .16, .11, .3, bm, s * 1.1, 1.06, -.68, true);

    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(.11, .13, .45, 10), chrome);
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(s * .66, .44, 2.38);
    ch.add(pipe);

    if (isPlayer) {
      const fGrp = new THREE.Group();
      fGrp.position.set(s * .66, .44, 2.62);
      const outer = new THREE.Mesh(CONE, FIRE_OUTER_MAT);
      outer.position.z = .62;
      const inner = new THREE.Mesh(CONE, FIRE_INNER_MAT);
      inner.scale.set(.62, .62, .72);
      inner.position.z = .44;
      fGrp.add(outer, inner);
      fGrp.visible = false;
      ch.add(fGrp);
      flames.push({ grp: fGrp, outer, inner });
    }
  });

  [[-1.35, true], [1.35, false]].forEach(([z, front]) => [-1, 1].forEach(s => {
    const piv = new THREE.Group(); piv.position.set(s * 1.06, .42, z); g.add(piv);
    const w = new THREE.Mesh(WHEEL, M(0x141418)); w.scale.setScalar(1.06); w.castShadow = true; piv.add(w);
    const rim = new THREE.Mesh(WHEEL, M(0xd6dce4)); rim.scale.set(1.16, .64, .64); w.add(rim);
    box(w, .38, .52, .08, 0x48505c, 0, 0, 0);
    wh.push(w); if (front) steer.push(piv);
  }));

  g.userData = { w: 2.12, l: 4.45, bm, ch, wh, steer, tails, flames };
  return g;
}

function mkPolice() {
  const g = mkCar(0xf2f5f8, false), ch = g.userData.ch;
  box(ch, 2.08, .24, 2.75, 0x161a2b, 0, .64, .2);
  box(ch, 1.16, .14, .36, 0x1c1e24, 0, 1.66, .22);
  g.userData.l1 = box(ch, .52, .22, .42, 0xff1717, -.36, 1.8, .22);
  g.userData.l2 = box(ch, .52, .22, .42, 0x1a66ff, .36, 1.8, .22);
  return g;
}

function flashLights(p, t) {
  const f = ((t * 10) | 0) % 2 === 0;
  p.userData.l1.material = M(f ? 0xff2222 : 0x3a0000);
  p.userData.l2.material = M(f ? 0x001844 : 0x2288ff);
}

/* ---------- Traffic vehicles ---------- */
function mkLorry() {
  const g = new THREE.Group(), c = [0xd35400, 0x27ae60, 0xc0392b][(Math.random() * 3) | 0];
  box(g, 2.4, 2.2, 1.8, c, 0, 1.5, -3.6, true, true);
  box(g, 2.2, .8, .1, 0x88ccee, 0, 2.1, -4.52);
  box(g, 2.6, 2.8, 6.2, 0xe2e6ec, 0, 2.1, .4, true, true);
  box(g, 2.5, .4, 9.4, 0x2c2f36, 0, .5, -.2, true);
  wheels(g, 2.5, [-3.6, 0, 2.4], 1.2);
  g.userData = { w: 2.6, l: 9.4 }; return g;
}
function mkBus() {
  const g = new THREE.Group(), c = [0xf1c40f, 0xe67e22, 0x16a085][(Math.random() * 3) | 0];
  box(g, 2.6, 2.9, 10.5, c, 0, 1.9, 0, true, true);
  box(g, 2.64, .9, 9.4, 0x88ccee, 0, 2.5, 0);
  box(g, 2.2, 1, .1, 0x88ccee, 0, 2.4, -5.3);
  wheels(g, 2.6, [-3.4, 3.2], 1.2);
  g.userData = { w: 2.6, l: 10.5 }; return g;
}
function mkBike() {
  const g = new THREE.Group();
  box(g, .42, .5, 1.8, [0xff4081, 0x7c4dff, 0x00e5ff][(Math.random() * 3) | 0], 0, .7, 0, true);
  box(g, .55, .9, .5, 0xffaa33, 0, 1.4, .1, true);
  box(g, .38, .38, .38, SKIN_MAT, 0, 2.05, .1, true);
  wheels(g, .2, [-.8, .8], .85);
  g.userData = { w: .9, l: 1.9 }; return g;
}
const KINDS = [{ mk: mkLorry, v: 9, p: .35 }, { mk: mkBus, v: 11, p: .65 }, { mk: mkBike, v: 16, p: 1 }];

/* ---------- Road & markings ---------- */
const flat = (w, d, c, x, y, z) => box(scene, w, .02, d, c, x, y, z, false, true);
flat(ROAD_W, 440, 0x262930, 0, 0, -175);
flat(320, 440, 0x458e49, 0, -.05, -175);
[-1, 1].forEach(s => {
  box(scene, .55, .28, 440, 0xf2f4f8, s * (ROAD_W / 2 + .28), .14, -175, true, true);
  box(scene, 5.2, .18, 440, 0xaab0b8, s * 8.9, .09, -175, false, true);
  box(scene, .22, .03, 440, 0xffcf24, s * (ROAD_W / 2 - .28), .02, -175, false, true);
});
const DASH_N = 32, DASH_GAP = 8, dashes = [];
[-3, 0, 3].forEach(x => {
  for (let i = 0; i < DASH_N; i++) dashes.push(box(scene, .2, .03, 3.4, 0xf5f7fa, x, .03, 22 - i * DASH_GAP, false, true));
});

/* ---------- Animated sky: clouds + flying birds + speed streaks ---------- */
const clouds = [], CM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9, fog: false });
for (let i = 0; i < 16; i++) {
  const g = new THREE.Group();
  for (let j = 0; j < 4; j++) {
    const m = new THREE.Mesh(SPH, CM);
    m.scale.set(rnd(5, 9), rnd(2.5, 4), rnd(3, 5));
    m.position.set(rnd(-7, 7), rnd(-1, 1.5), rnd(-2, 2));
    g.add(m);
  }
  g.position.set(rnd(-180, 180), rnd(14, 26), rnd(-290, -70));
  g.userData.l = 0; scene.add(g); clouds.push(g);
}
for (let i = 0; i < 8; i++) {
  const m = new THREE.Mesh(UNIT, CM);
  m.scale.set(rnd(60, 110), .8, rnd(6, 10));
  m.position.set(rnd(-200, 200), rnd(32, 44), rnd(-300, -200));
  m.userData.l = 1; scene.add(m); clouds.push(m);
}

const birds = [], BIRD_MAT = new THREE.MeshBasicMaterial({ color: 0x1c2530, side: THREE.DoubleSide });
const WING_GEO = new THREE.BoxGeometry(0.95, 0.05, 0.36);
function mkBird() {
  const g = new THREE.Group();
  sph(g, .26, .16, .48, BIRD_MAT, 0, 0, 0);
  const lWing = new THREE.Group(), rWing = new THREE.Group();
  lWing.position.set(-.18, .04, 0);
  rWing.position.set(.18, .04, 0);
  const lwMesh = new THREE.Mesh(WING_GEO, BIRD_MAT); lwMesh.position.x = -.44; lWing.add(lwMesh);
  const rwMesh = new THREE.Mesh(WING_GEO, BIRD_MAT); rwMesh.position.x = .44; rWing.add(rwMesh);
  g.add(lWing, rWing);
  return { g, lWing, rWing, phase: rnd(0, Math.PI * 2), flapSpd: rnd(8, 12), vx: rnd(4, 9), driftZ: rnd(2, 5) };
}
for (let i = 0; i < 12; i++) {
  const b = mkBird();
  b.g.position.set(rnd(-45, 45), rnd(15, 28), rnd(-160, -35));
  scene.add(b.g); birds.push(b);
}

const streaks = [], SM = new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: .35 });
for (let i = 0; i < 24; i++) {
  const s = new THREE.Mesh(UNIT, SM);
  s.scale.set(.05, .05, rnd(4, 9));
  s.position.set(rnd(-11, 11), rnd(1.2, 6.5), rnd(-50, 4));
  scene.add(s); streaks.push(s);
}

function sky(dt) {
  clouds.forEach(c => {
    const l = c.userData.l;
    c.position.z += (l ? 1 : 3) * dt + speed * dt * (l ? .03 : .1);
    c.position.x += (l ? .5 : 1.2) * dt;
    if (c.position.z > -50) { c.position.z = -290; c.position.x = rnd(-180, 180); }
    if (c.position.x > 200) c.position.x = -200;
  });

  birds.forEach(b => {
    b.phase += dt * b.flapSpd;
    const flap = Math.sin(b.phase) * 0.65;
    b.lWing.rotation.z = flap;
    b.rWing.rotation.z = -flap;
    b.g.position.x += b.vx * dt;
    b.g.position.z += (b.driftZ + speed * .16) * dt;
    b.g.position.y += Math.sin(b.phase * .5) * .6 * dt;
    if (b.g.position.x > 55) b.g.position.x = -55;
    if (b.g.position.z > 8) {
      b.g.position.z = rnd(-175, -75);
      b.g.position.x = rnd(-45, 45);
      b.g.position.y = rnd(15, 28);
    }
  });

  const activeBoost = coins >= BOOST_AT && state === 'play';
  streaks.forEach(s => {
    s.visible = activeBoost || speed > 36;
    if (!s.visible) return;
    s.position.z += (speed * 2.2 + 25) * dt;
    if (s.position.z > 8) {
      s.position.z = rnd(-55, -20);
      s.position.x = rnd(-10, 10);
      s.position.y = rnd(1.2, 6.2);
    }
  });
}

/* ---------- Scenery: stationary people looking around slowly + buildings ---------- */
const COLS = [0xd9b38c, 0xc96f5a, 0x8fb8c9, 0xe0d27a, 0x9aa9d1, 0xb5c98f], col = () => COLS[(Math.random() * COLS.length) | 0];
const SHIRT_COLS = [0xe74c3c, 0x3498db, 0xf39c12, 0x2ecc71, 0x9b59b6, 0xecf0f1, 0x1abc9c];
const PANTS_COLS = [0x2c3e50, 0x34495e, 0x4a5568, 0x1f2937];

function mkPerson(shirtHex, pantsHex, cop = false) {
  const root = new THREE.Group();
  const pants = pantsHex || PANTS_COLS[(Math.random() * PANTS_COLS.length) | 0];
  const shirt = shirtHex || SHIRT_COLS[(Math.random() * SHIRT_COLS.length) | 0];

  box(root, .17, .68, .19, pants, -.13, .34, 0, true);
  box(root, .17, .68, .19, pants, .13, .34, 0, true);
  const torso = sph(root, .25, .36, .18, shirt, 0, .98, 0, true);

  const headGrp = new THREE.Group();
  headGrp.position.set(0, 1.38, 0);
  sph(headGrp, .18, .2, .18, SKIN_MAT, 0, .16, 0, true);
  if (cop) {
    box(headGrp, .4, .1, .4, 0x111927, 0, .34, 0, true);
    box(headGrp, .24, .05, .14, 0x111927, 0, .29, .18);
  } else {
    sph(headGrp, .19, .12, .2, 0x231b15, 0, .26, -.02);
  }

  box(root, .13, .5, .14, shirt, -.29, 1.02, 0, true);
  sph(root, .07, .07, .07, SKIN_MAT, -.29, .75, 0);
  box(root, .13, .5, .14, shirt, .29, 1.02, 0, true);
  sph(root, .07, .07, .07, SKIN_MAT, .29, .75, 0);

  root.add(torso, headGrp);
  return { root, torso, headGrp };
}

function addLooker(parent, x, z, yaw, phase, lookSpeed, shirtHex, pantsHex, cop = false) {
  const p = mkPerson(shirtHex, pantsHex, cop);
  p.root.position.set(x, 0, z);
  p.root.rotation.y = yaw;
  parent.add(p.root);
  return { ...p, phase, lookSpeed };
}

function mkSlot(s) {
  const g = new THREE.Group(), V = [], lookers = [];
  for (let i = 0; i < 4; i++) { const v = new THREE.Group(); g.add(v); V.push(v); }

  box(V[0], 8, 6, 12, col(), s * 16, 3, 0, true, true);
  box(V[0], .7, .7, 11, 0xcc3333, s * 11.6, 3.4, 0);
  box(V[0], .2, 2.2, 9, 0x335566, s * 11.95, 1.3, 0);

  box(V[1], 8, 14, 12, col(), s * 16, 7, 0, true, true);
  box(V[1], .2, 10, 10, 0x88aacc, s * 11.95, 8, 0);

  V[2].position.y = .2;
  box(V[2], 5, .4, 8, 0xdd2222, s * 9.4, 5, 0);
  [-3, 3].forEach(z => box(V[2], .4, 5, .4, 0xeeeeee, s * 8, 2.5, z, true));
  [-1.8, 1.8].forEach(z => {
    box(V[2], .8, 1.6, .8, 0xffc400, s * 9.4, .8, z, true);
    box(V[2], .5, .4, .1, 0x222222, s * 9.4, 1.3, z);
  });
  box(V[2], 8, 4, 10, 0xeeeeee, s * 17, 2, 0, true, true);
  box(V[2], .3, 1, 3, 0x00aa55, s * 12.6, 3.5, 0);

  V[3].position.y = .2;
  box(V[3], 8, 5, 12, col(), s * 16, 2.5, 0, true, true);
  box(V[3], .5, .7, .5, 0xff7700, s * 7, .35, 2);

  const faceRoad = -s * (Math.PI * 0.35);
  lookers.push(addLooker(g, s * 7.6, -3.2, faceRoad, rnd(0, 6.28), rnd(0.85, 1.35), 0xc0392b, 0x2c3e50, false));
  lookers.push(addLooker(g, s * 9.1, 1.4, faceRoad + 0.4, rnd(0, 6.28), rnd(0.75, 1.25), 0x2980b9, 0x34495e, false));
  lookers.push(addLooker(g, s * 8.2, 4.5, faceRoad - 0.3, rnd(0, 6.28), rnd(0.9, 1.3), 0x1a2a6c, 0x111827, true));

  g.userData = { V, lookers };
  return g;
}

const slots = [];
function pickVariant(g) {
  const r = Math.random(), v = r < .3 ? 0 : r < .5 ? 1 : r < .65 ? 2 : 3;
  g.userData.V.forEach((o, i) => o.visible = i === v);
}
[-1, 1].forEach(s => {
  for (let i = 0; i < NSEG; i++) {
    const g = mkSlot(s); g.position.z = 20 - i * SEG; pickVariant(g);
    scene.add(g); slots.push(g);
  }
});

function animateLookers(dt) {
  slots.forEach(g => {
    if (!g.visible) return;
    g.userData.lookers.forEach(p => {
      p.phase += dt * p.lookSpeed;
      p.headGrp.rotation.y = Math.sin(p.phase) * 0.78;
      p.headGrp.rotation.x = Math.sin(p.phase * 0.5) * 0.1;
      p.torso.scale.y = 1 + Math.sin(p.phase * 1.4) * 0.015;
    });
  });
}

/* ---------- Crash spark particles ---------- */
const sparks = [], SP_MAT = new THREE.MeshBasicMaterial({ color: 0xffb324 });
for (let i = 0; i < 18; i++) {
  const m = new THREE.Mesh(UNIT, SP_MAT);
  m.scale.setScalar(.22); m.visible = false;
  m.userData = { vx: 0, vy: 0, vz: 0, life: 0 };
  scene.add(m); sparks.push(m);
}
function burstSparks(x, y, z) {
  sparks.forEach(s => {
    s.visible = true; s.position.set(x, y, z);
    s.userData.vx = rnd(-8, 8); s.userData.vy = rnd(3, 10); s.userData.vz = rnd(-6, 6);
    s.userData.life = rnd(.35, .65);
  });
}
function updateSparks(dt) {
  sparks.forEach(s => {
    if (!s.visible) return;
    s.userData.life -= dt;
    if (s.userData.life <= 0) { s.visible = false; return; }
    s.userData.vy -= 22 * dt;
    s.position.x += s.userData.vx * dt;
    s.position.y = Math.max(.1, s.position.y + s.userData.vy * dt);
    s.position.z += (s.userData.vz + speed * .4) * dt;
  });
}

/* ---------- Player, police, arrest cars, gold cup ---------- */
const player = mkCar(COLORS[0], true); scene.add(player);
const police = mkPolice(); police.visible = false; scene.add(police);
const arrCars = [0, 1, 2].map(() => { const p = mkPolice(); p.visible = false; scene.add(p); return p; });
const cup = (() => {
  const g = new THREE.Group(), gm = new THREE.MeshStandardMaterial({ color: 0xffc400, emissive: 0x7a5200, roughness: 0.25, metalness: 0.75, side: THREE.DoubleSide });
  const pts = [[0, 0], [.9, 0], [.9, .15], [.35, .3], [.25, .5], [.25, 1.1], [.8, 1.5], [1.1, 2.2], [.95, 2.25], [0, 1.9]].map(p => new THREE.Vector2(p[0], p[1]));
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 18), gm); m.castShadow = true; g.add(m);
  [-1, 1].forEach(s => { const h = new THREE.Mesh(new THREE.TorusGeometry(.5, .09, 8, 14), gm); h.position.set(s * 1.2, 1.75, 0); g.add(h); });
  g.scale.setScalar(1.3); g.visible = false; scene.add(g); return g;
})();

/* ---------- Audio (synth) ---------- */
let AC = null, muted = false, eng = null;
function tone(f1, f2, dur, type, vol, delay) {
  if (muted || adPaused || !AC) return;
  const t0 = AC.currentTime + (delay || 0), o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f1, t0); o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + dur);
  o.connect(g); g.connect(AC.destination); o.start(t0); o.stop(t0 + dur);
}
const sfx = {
  coin() { tone(880, 1320, .12, 'triangle', .1); },
  loss() { tone(330, 70, .35, 'sawtooth', .18); },
  crash() { tone(160, 30, .5, 'sawtooth', .22); tone(90, 20, .4, 'square', .16); },
  boost() { tone(300, 900, .25, 'sawtooth', .11); tone(600, 1400, .3, 'square', .09, .15); },
  escape() { tone(500, 1300, .35, 'triangle', .16); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f * 1.01, .3, 'triangle', .16, i * .13)); },
  arrest() { for (let i = 0; i < 7; i++) tone(i % 2 ? 1000 : 700, i % 2 ? 700 : 1000, .35, 'sawtooth', .09, i * .35); },
  gameover() { [400, 300, 220, 130].forEach((f, i) => tone(f, f * .8, .4, 'sawtooth', .16, i * .3)); }
};
function initAudio() {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
    if (!eng) {
      const o1 = AC.createOscillator(), o2 = AC.createOscillator(), f = AC.createBiquadFilter(), g = AC.createGain();
      o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0;
      o1.connect(f); o2.connect(f); f.connect(g); g.connect(AC.destination);
      o1.start(); o2.start(); eng = { o1, o2, f, g };
    }
  } catch (e) { AC = null; }
}
function engine(go) {
  if (!eng || !AC) return;
  const n = AC.currentTime, on = !muted && !adPaused && (state === 'play' || state === 'win'), fr = 46 + speed * 2.3 + (go ? 18 : 0);
  eng.o1.frequency.setTargetAtTime(fr, n, .08);
  eng.o2.frequency.setTargetAtTime(fr * .5, n, .08);
  eng.f.frequency.setTargetAtTime(360 + speed * 18 + (go ? 280 : 0), n, .1);
  eng.g.gain.setTargetAtTime(on ? .028 + (go ? .032 : 0) + Math.min(.03, speed * .0004) : 0, n, .1);
}

/* ---------- Input ---------- */
const K = { l: 0, r: 0, go: 0, br: 0 }, T = { l: 0, r: 0, go: 0, br: 0 };
const KM = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'go', KeyW: 'go', Space: 'go', ArrowDown: 'br', KeyS: 'br', KeyB: 'br' };
addEventListener('keydown', e => {
  if (adPaused) return;
  const k = KM[e.code]; if (k) { K[k] = 1; e.preventDefault(); initAudio(); }
  if (e.repeat) return;
  const m = /^(Digit|Numpad)([1-4])$/.exec(e.code); if (m) setColor(+m[2] - 1);
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'Enter' && (state === 'menu' || state === 'over' || state === 'pause')) start();
});
addEventListener('keyup', e => { const k = KM[e.code]; if (k) K[k] = 0; });
addEventListener('blur', () => { for (const k in K) K[k] = T[k] = 0; if (state === 'play' && !adPaused) togglePause(); });

[['btnL', 'l'], ['btnR', 'r'], ['btnRace', 'go'], ['btnBrake', 'br']].forEach(([id, k]) => {
  const b = $(id), on = e => { if (adPaused) return; e.preventDefault(); T[k] = 1; initAudio(); }, off = () => { T[k] = 0; };
  b.addEventListener('pointerdown', on);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => b.addEventListener(n, off));
  b.addEventListener('contextmenu', e => e.preventDefault());
});
document.querySelectorAll('.cbtn').forEach(b => b.addEventListener('pointerdown', e => { if (adPaused) return; e.preventDefault(); setColor(+b.dataset.i); }));

/* ---------- Game state ---------- */
let state = 'menu', level = 1, coins = 0, speed = 0, prevSpeed = 0, dist = 0, levelDist = 0, nextFork = 200, px = 0, steerV = 0, pitch = 0;
let gap = 30, shake = 0, inv = 0, t = 0, last = 0, best = 0, prevBoost = false, chase = false, chaseColor = 0, carIdx = 0, stateT = 0, bannerT = 0, spawnT = 18;
let traffic = [], coinList = [], fork = null;

function banner(txt, sec) {
  const b = $('banner'); b.style.display = 'none'; void b.offsetWidth;
  b.textContent = txt; b.style.display = 'block'; bannerT = sec;
}
let flashTO = 0;
function flash(c) {
  const b = $('coinBox'); b.classList.remove('green', 'red'); void b.offsetWidth;
  b.classList.add(c); clearTimeout(flashTO); flashTO = setTimeout(() => b.classList.remove('green', 'red'), 600);
}

function setColor(i) {
  if (level !== 3 || state !== 'play' || i === carIdx) return;
  applyColor(i);
  if (chase && i !== chaseColor) { chase = false; banner('POLICE LOST YOU - NEW COLOR!', 2.2); sfx.escape(); }
}
function applyColor(i) {
  carIdx = i; player.userData.bm.color.setHex(COLORS[i]);
  document.querySelectorAll('.cbtn').forEach(b => b.classList.toggle('sel', +b.dataset.i === i));
}

function resetLevel() {
  traffic.forEach(o => scene.remove(o)); coinList.forEach(o => scene.remove(o)); traffic = []; coinList = [];
  if (fork) { scene.remove(fork.g); fork = null; }
  coins = 0; levelDist = 0; nextFork = 200; chase = false; gap = 30; inv = 0; spawnT = 18; prevBoost = false;
  police.visible = false; arrCars.forEach(c => c.visible = false); cup.visible = false;
  $('winner').classList.remove('show'); player.visible = true;
}
function fullReset() {
  level = 1; resetLevel(); speed = prevSpeed = 0; dist = 0; px = 0; steerV = 0; shake = 0; applyColor(0);
  player.position.set(0, 0, 0); levelIntro();
}
function restartCurrentLevel() {
  resetLevel(); speed = prevSpeed = 0; px = 0; steerV = 0; pitch = 0; shake = 0;
  player.position.set(0, 0, 0); if (level !== 3) applyColor(0); levelIntro();
}
function levelIntro() {
  banner('LEVEL ' + level + ' - COLLECT ' + GOALS[level - 1] + ' COINS', 2.6);
}

/* ---------- Spawning ---------- */
function spawnRow() {
  const lanes = [0, 1, 2, 3].sort(() => Math.random() - .5), n = Math.random() < .5 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const r = Math.random(), k = KINDS.find(k => r < k.p), g = k.mk();
    g.position.set(LANES[lanes[i]], 0, SPAWN_Z - rnd(0, 10)); g.userData.v = k.v;
    scene.add(g); traffic.push(g);
  }
  for (let i = 0; i < 5; i++) {
    const c = new THREE.Mesh(COIN, COIN_MAT);
    c.position.set(LANES[lanes[3]], 1.15, SPAWN_Z - i * 3.5);
    scene.add(c); coinList.push(c);
  }
}

/* ---------- Level 2: forks + police search checkpoint ---------- */
function spriteMat(txt, bg) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 256, 64); x.strokeStyle = '#fff'; x.lineWidth = 4; x.strokeRect(2, 2, 252, 60);
  x.fillStyle = '#fff'; x.font = 'bold 28px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 128, 34);
  return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) });
}
const SPR = { left: spriteMat('\u25C0 LEFT ROAD', '#1b7f3b'), right: spriteMat('RIGHT ROAD \u25B6', '#1b7f3b'), stop: spriteMat('POLICE SEARCH', '#b71c1c') };
function spawnFork() {
  const g = new THREE.Group(); g.position.z = SPAWN_Z; g.userData.cars = [];
  [-1, 1].forEach(s => {
    box(g, 9, .04, 30, 0x262930, s * 12.5, .25, -10, false, true).rotation.y = -s * .4;
    box(g, 9, .04, 24, 0x262930, s * 27.8, .25, -31.2, false, true).rotation.y = -s * .9;
    const sp = new THREE.Sprite(s < 0 ? SPR.left : SPR.right); sp.position.set(s * 8, 3.5, 14); sp.scale.set(6, 1.5, 1); g.add(sp);
  });
  box(g, 12, .9, .5, 0xd32f2f, 0, .6, -1);
  for (let i = -2; i <= 2; i++) box(g, 1.2, .92, .52, 0xffffff, i * 2.4, .6, -1);
  [-3.2, 3.2].forEach((x, i) => { const p = mkPolice(); p.position.set(x, 0, -3.5); p.rotation.y = i ? .5 : -.5; g.add(p); g.userData.cars.push(p); });
  [-1.5, 0, 1.5].forEach(x => {
    const cop = mkPerson(0x1a2a6c, 0x111827, true).root;
    cop.position.set(x, 0, -5.5);
    g.add(cop);
  });
  [-5, -3, 3, 5].forEach(x => box(g, .5, .7, .5, 0xff7700, x, .35, 1));
  const st = new THREE.Sprite(SPR.stop); st.position.set(0, 5, -1); st.scale.set(8, 2, 1); g.add(st);
  scene.add(g); fork = { g, done: false };
}

/* ---------- Flow: win / arrest / game over ---------- */
function win() {
  state = 'win'; stateT = 0; chase = false; police.visible = false; saveBest();
  setGameplayActive(false);
  cup.visible = true; $('wsub').textContent = 'LEVEL ' + level + ' COMPLETE'; $('winner').classList.add('show'); sfx.win();
}
function nextLevel() {
  $('winner').classList.remove('show'); cup.visible = false;
  runAdBreak(() => {
    if (level >= 3) {
      gameOver('YOU WON THE GAME!', 'All 3 levels complete. Great driving!', true, false);
      return;
    }
    level++; resetLevel(); state = 'play'; levelIntro(); setGameplayActive(true);
  });
}
function arrest() {
  state = 'arrest'; stateT = 0; chase = false; police.visible = true; banner('DRIVER ARRESTED', 3); sfx.arrest();
  setGameplayActive(false);
  [[-14, 8], [14, 8], [0, -45]].forEach(([x, z], i) => {
    const c = arrCars[i]; c.visible = true; c.position.set(px + x, 0, z); c.rotation.y = 0;
  });
}
function gameOver(title, msg, good, withAd = true) {
  state = 'over'; saveBest(); good ? sfx.win() : sfx.gameover();
  setGameplayActive(false);
  const openEndScreen = () => {
    showOverlay(title, msg + '  Distance: ' + Math.floor(dist) + ' m', 'PLAY AGAIN', false);
  };
  if (withAd) runAdBreak(openEndScreen);
  else openEndScreen();
}
function crash(o, i) {
  coins = Math.max(0, coins - CRASH_LOSS); flash('red'); sfx.crash(); sfx.loss();
  burstSparks(px, .9, -1.5);
  speed *= .35; shake = 1.1; inv = 1.6;
  scene.remove(o); traffic.splice(i, 1);
  if (chase) gap = Math.max(7, gap - 8);
  else { chase = true; chaseColor = carIdx; gap = 30; police.visible = true; banner('POLICE CHASE! GO OVER 150 KM/H TO ESCAPE', 2.6); }
}

/* ---------- Update ---------- */
function update(dt) {
  t += dt; stateT += dt;
  const live = state === 'play' && !adPaused;
  const go = live && (K.go || T.go), brk = live && (K.br || T.br);
  const steer = live ? ((K.r || T.r) ? 1 : 0) - ((K.l || T.l) ? 1 : 0) : 0;
  const boost = live && coins >= BOOST_AT;
  if (boost && !prevBoost) sfx.boost(); prevBoost = boost;

  const target = live ? (go ? RACE : BASE) * (boost ? 2 : 1) : state === 'win' ? 16 : 0;
  if (brk) speed = Math.max(0, speed - 48 * dt);
  else speed += (target - speed) * Math.min(1, dt * (live ? (go ? 1.45 : .95) : 2.5));
  const acc = (speed - prevSpeed) / Math.max(dt, 1e-3); prevSpeed = speed;
  pitch += (clamp(acc * .0025, -.06, .06) - pitch) * Math.min(1, dt * 6);
  const kmh = speed * 3.6, d = speed * dt; dist += d * .5; levelDist += d * .5;

  steerV += (steer * 11 - steerV) * Math.min(1, dt * 11);
  const fz = fork ? fork.g.position.z : 1e9, allow = fork && fz > -70 && fz < 45, maxx = allow ? 15 : MAXX;
  px = clamp(px + steerV * dt, -maxx, maxx);
  if (!allow && Math.abs(px) > MAXX) px += (Math.sign(px) * MAXX - px) * Math.min(1, dt * 3.5);
  inv = Math.max(0, inv - dt); player.visible = inv <= 0 || ((t * 14) | 0) % 2 === 0;

  const U = player.userData, sp = d / .42;
  player.position.x = px;
  U.ch.rotation.z = steerV * .015;
  U.ch.rotation.x = pitch;
  U.ch.position.y = Math.sin(t * speed * .35) * .016 * Math.min(1, speed / 20);
  U.steer.forEach(p => p.rotation.y = -steerV * .036);
  U.wh.forEach(w => w.rotation.x -= sp);
  U.tails.forEach(m => m.material = brk ? TAIL_ON : TAIL_OFF);
  police.userData.wh.forEach(w => w.rotation.x -= sp);

  const showFlame = live && (go || boost);
  U.flames.forEach((fl, idx) => {
    fl.grp.visible = showFlame;
    if (!showFlame) return;
    const flick = 0.78 + Math.sin(t * 48 + idx * 2.1) * 0.22 + rnd(-0.12, 0.14);
    const lenScale = (boost ? 1.45 : 1.0) * flick;
    fl.outer.scale.set(1, 1, lenScale);
    fl.inner.scale.set(.62, .62, lenScale * .75);
  });

  dashes.forEach(m => { m.position.z += d; if (m.position.z > 22) m.position.z -= DASH_N * DASH_GAP; });
  slots.forEach(g => {
    g.position.z += d;
    if (g.position.z > 3 * SEG) { g.position.z -= SEG * NSEG; pickVariant(g); }
    g.visible = Math.abs(g.position.z - fz) > 52;
  });

  if (live) {
    spawnT -= d; if (spawnT <= 0) { if (!fork) spawnRow(); spawnT = rnd(24, 38); }
    if (level === 2 && !fork && levelDist >= nextFork) { spawnFork(); nextFork += 450; }
  }
  for (let i = traffic.length - 1; i >= 0; i--) {
    const o = traffic[i], u = o.userData; o.position.z += (speed - u.v) * dt;
    if (o.position.z > 25 || o.position.z < -260) { scene.remove(o); traffic.splice(i, 1); continue; }
    if (live && inv <= 0 && Math.abs(o.position.x - px) < (u.w + 2) / 2 - .15 && Math.abs(o.position.z) < (u.l + 4.2) / 2 - .2) crash(o, i);
  }
  for (let i = coinList.length - 1; i >= 0; i--) {
    const c = coinList[i]; c.position.z += d; c.rotation.y += dt * 5;
    if (c.position.z > 12) { scene.remove(c); coinList.splice(i, 1); continue; }
    if (live && Math.abs(c.position.x - px) < 1.35 && Math.abs(c.position.z) < 2) {
      coins++; scene.remove(c); coinList.splice(i, 1); sfx.coin(); flash('green');
      if (coins >= GOALS[level - 1]) { win(); return; }
    }
  }

  if (fork) {
    fork.g.position.z += d; fork.g.userData.cars.forEach(p => flashLights(p, t));
    if (live && !fork.done && fork.g.position.z > -3) {
      fork.done = true;
      if (Math.abs(px) <= 7.2) { sfx.crash(); burstSparks(px, 1, -2); gameOver('GAME OVER', 'You ran the police search. Take the left or right road!'); return; }
      banner('SIDE ROAD TAKEN - SEARCH AVOIDED', 2); sfx.escape();
    }
    if (fork.g.position.z > 60) { scene.remove(fork.g); fork = null; }
  }

  if (live && chase) {
    if (kmh > 150) { chase = false; banner('YOU LOST THE POLICE!', 2); sfx.escape(); }
    else if (kmh < 50) { gap -= 9 * dt; if (gap <= 6.6) { arrest(); return; } }
    else gap = clamp(gap + (speed - 27) * .12 * dt, 6.5, 45);
  } else if (state === 'play' && !chase && police.visible) {
    gap += 30 * dt; if (gap > 80) police.visible = false;
  }

  if (state === 'arrest') {
    police.position.z += (6.5 - police.position.z) * Math.min(1, dt * 3);
    const T3 = [[-3.6, -1, -Math.PI / 2], [3.6, -1, Math.PI / 2], [0, -8.5, Math.PI]];
    arrCars.forEach((c, i) => {
      const k = Math.min(1, dt * 3);
      c.position.x += (px + T3[i][0] - c.position.x) * k;
      c.position.z += (T3[i][1] - c.position.z) * k;
      c.rotation.y += (T3[i][2] - c.rotation.y) * k;
      flashLights(c, t);
    });
    if (stateT > 2.8) gameOver('DRIVER ARRESTED', 'The police caught you.');
  } else {
    police.position.z += (gap - police.position.z) * Math.min(1, dt * 3);
  }
  police.position.x += (px - police.position.x) * Math.min(1, dt * 2.5);
  if (police.visible) flashLights(police, t);

  if (state === 'win') {
    cup.rotation.y += dt * 2.2;
    cup.position.set(px * .6, 1.3 + Math.sin(t * 3) * .15, -7);
    if (stateT > 3.6) nextLevel();
  }
  engine(go);
}

/* ---------- HUD / camera ---------- */
let hc = -1, hs = -1, hd = -1, hw = null, hl = '';
function hud() {
  if (coins !== hc) { hc = coins; $('coinV').textContent = coins; }
  const kmh = Math.round(speed * 3.6); if (kmh !== hs) { hs = kmh; $('speedV').textContent = kmh; }
  const dm = Math.floor(dist); if (dm !== hd) { hd = dm; $('dist').textContent = dm + ' m'; }
  const l = 'LEVEL ' + level + '  \u2022  ' + coins + ' / ' + GOALS[level - 1]; if (l !== hl) { hl = l; $('lvl').textContent = l; }
  $('boost').style.display = coins >= BOOST_AT && state === 'play' ? 'block' : 'none';
  let w = '';
  if (state === 'play') {
    if (fork && !fork.done && fork.g.position.z > -130) w = 'POLICE SEARCH AHEAD - TURN LEFT OR RIGHT!';
    else if (chase) w = kmh < 50 ? 'SPEED UP! POLICE CATCHING YOU!' : (level === 3 ? 'POLICE CHASE! 150+ KM/H or CHANGE COLOR' : 'POLICE CHASE! 150+ KM/H TO ESCAPE');
  }
  if (w !== hw) { hw = w; $('warn').textContent = w; $('warn').style.display = w ? 'block' : 'none'; }
  $('colors').classList.toggle('show', level === 3 && state !== 'menu');
  [['btnL', K.l || T.l], ['btnR', K.r || T.r], ['btnRace', K.go || T.go], ['btnBrake', K.br || T.br]].forEach(([id, v]) => $(id).classList.toggle('on', !!v));
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  baseFov = w / h < 1 ? 78 : 62;
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 150));
resize();

function placeCamera() {
  const portrait = camera.aspect < 1;
  const sx = shake > 0 ? rnd(-1, 1) * shake * .42 : 0;
  const sy = shake > 0 ? rnd(-1, 1) * shake * .32 : 0;
  camera.position.set(px * .62 + sx, (portrait ? 6.6 : 4.7) + sy, portrait ? 12 : 9.2);
  camera.lookAt(px * .62, 1.05, -12);
}

/* ---------- Menus / overlay ---------- */
function showOverlay(title, msg, playTxt, showRestart) {
  $('ovTitle').textContent = title; $('ovMsg').textContent = msg; $('playBtn').textContent = playTxt;
  $('restartBtn').style.display = showRestart ? 'block' : 'none'; $('overlay').classList.remove('hide');
}
function start() {
  if (adPaused) return;
  initAudio();
  if (state === 'menu') fullReset();
  else if (state === 'over') restartCurrentLevel();
  state = 'play'; $('overlay').classList.add('hide'); last = performance.now();
  setGameplayActive(true);
}
function togglePause() {
  if (adPaused) return;
  if (state === 'play') {
    state = 'pause'; saveBest(); setGameplayActive(false);
    showOverlay('PAUSED', 'Level ' + level + ' - ' + coins + ' / ' + GOALS[level - 1] + ' coins.', 'RESUME', true);
  } else if (state === 'pause') {
    start();
  }
}
function restart() {
  if (adPaused) return;
  saveBest(); restartCurrentLevel(); state = 'play'; initAudio(); $('overlay').classList.add('hide'); last = performance.now();
  setGameplayActive(true);
}
function toggleMute() { muted = !muted; $('muteBtn').textContent = muted ? '\u{1F507}' : '\u{1F50A}'; }
$('playBtn').onclick = start; $('restartBtn').onclick = restart; $('pauseBtn').onclick = togglePause; $('muteBtn').onclick = toggleMute;
addEventListener('pagehide', () => { saveBest(); setGameplayActive(false); });

/* ---------- High score (localStorage) ---------- */
const showBest = () => $('bestV').textContent = best;
function loadBest() {
  try { best = Math.max(best, +localStorage.getItem('tp3d_best') || +localStorage.getItem('pcr3d_best') || +localStorage.getItem('best') || 0); } catch (e) {}
  showBest();
}
function saveBest() {
  const d = Math.floor(dist); if (d <= best) return; best = d; showBest();
  try { localStorage.setItem('tp3d_best', best); } catch (e) {}
}

/* ---------- Main loop ---------- */
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
  if (state !== 'pause' && !adPaused) {
    if (state !== 'menu') update(dt);
    animateLookers(dt);
    updateSparks(dt);
    sky(dt);
  }
  if (bannerT > 0 && (bannerT -= dt) <= 0) $('banner').style.display = 'none';
  shake = Math.max(0, shake - dt * 2.2);
  fovK += ((coins >= BOOST_AT && state === 'play' && !adPaused ? 10 : 0) - fovK) * Math.min(1, dt * 3.5);
  camera.fov = baseFov + fovK;
  camera.updateProjectionMatrix();
  if (state === 'pause' || state === 'menu' || adPaused) engine(false);
  placeCamera(); hud(); renderer.render(scene, camera);
}
fullReset(); loadBest();
showOverlay('TURBO PURSUIT 3D', 'L1: 100 coins. L2: 500 coins, take a side road at the police search. L3: 600 coins, change car colour (1-4) to shake the police. Crash = -25 coins + police chase. 50+ coins = 2X speed!', 'PLAY', false);
requestAnimationFrame(t0 => { last = t0; loop(t0); });
})();