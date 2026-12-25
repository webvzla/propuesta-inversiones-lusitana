// Portada 3D: cafetera que se abre y se despieza al desplazarte. Se empaqueta con tools/build.mjs.
// Usa openCatalog() y CATS, que define la página.
import * as THREE from 'three';
import { makeMaterials, studioEnvironment, buildMachine, applyExplode, applyMachine, shadowTex, GROUP_X, GROUP_Y, GROUP_Z, EXPLODE } from './cafetera.js';

const stage = document.getElementById('stage'), canvas = document.getElementById('scene'), hero = document.getElementById('inicio');
const copy = document.getElementById('copy'), hint = document.getElementById('hint'), tapHint = document.getElementById('taphint');
const lines = document.getElementById('lines'), labels = [...document.querySelectorAll('.hs')];

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); }
catch (e) { console.warn('WebGL no disponible; se muestra la imagen fija.', e); stage.classList.add('nogl'); labels.forEach(l => l.remove()); }

if (renderer) {
  const small = innerWidth < 700;   // móviles: menos píxeles y sombras más ligeras, mismo aspecto
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(renderer);
  const mat = makeMaterials();
  const variant = new URLSearchParams(location.search).get('maquina') === 'actual' ? 'actual' : 'foto';
  const { root, parts, mparts } = buildMachine(mat, variant);
  scene.add(root);

  const key = new THREE.DirectionalLight(0xffffff, 1.0); key.position.set(-4, 10, 8); key.target.position.set(0, 3, 0);
  key.castShadow = true; key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
  key.shadow.bias = -.0004; key.shadow.normalBias = .03; key.shadow.radius = 3;
  scene.add(key, key.target);
  // En móvil las piezas diminutas (tornillos, botones) no proyectan sombra: se ve igual y se dibuja la mitad.
  const box = new THREE.Box3(), size = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh) return;
    o.receiveShadow = true;
    o.castShadow = !small || box.setFromObject(o).getSize(size).length() > .9;
  });
  mparts.front.traverse(o => { if (o.isMesh) o.castShadow = false; });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), new THREE.ShadowMaterial({ opacity: .38 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = .004; ground.receiveShadow = true; scene.add(ground);
  // Sombras de contacto
  const sh = shadowTex();
  const floorShadow = new THREE.Mesh(new THREE.PlaneGeometry(11, 7.5), new THREE.MeshBasicMaterial({ map: sh, transparent: true, depthWrite: false, opacity: .9 }));
  floorShadow.rotation.x = -Math.PI / 2; floorShadow.position.set(0, .005, .2); scene.add(floorShadow);
  // Sombra bajo las piezas desmontadas (sobre la rejilla)
  const partShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: sh, transparent: true, depthWrite: false, opacity: 0 }));
  partShadow.rotation.x = -Math.PI / 2; partShadow.position.set(GROUP_X, .99, GROUP_Z); scene.add(partShadow);

  const camera = new THREE.PerspectiveCamera(28, 1, .1, 200);

  // Encuadres: A = máquina montada, M = máquina abierta, B = grupo despiezado
  const tmp = new THREE.Vector3(), V = (x, y, z) => new THREE.Vector3(x, y, z);
  function frames(w, h) {
    const portrait = w / h < .8;
    if (portrait) return {
      A: { target: V(.05, 2.6, .6), dir: V(.5, .28, 1), dist: 49, shiftX: 0, shiftY: .2 },
      M: { target: V(-.45, 5.2, .3), dir: V(.42, .22, 1), dist: 57, shiftX: 0, shiftY: .06 },
      B: { target: V(GROUP_X + .45, 2.1, GROUP_Z), dir: V(.42, .2, 1), dist: 11.6, shiftX: 0, shiftY: .03 },
    };
    return {
      A: { target: V(.1, 2.8, .6), dir: V(.5, .26, 1), dist: 25, shiftX: .2, shiftY: .03 },
      M: { target: V(-.3, 5.5, .4), dir: V(.45, .22, 1), dist: 36, shiftX: 0, shiftY: .02 },
      B: { target: V(GROUP_X + .1, 2.15, GROUP_Z), dir: V(.4, .2, 1), dist: 9.6, shiftX: .14, shiftY: 0 },
    };
  }
  let W = 1, H = 1, F, portrait = false;
  function resize() {
    W = stage.clientWidth; H = stage.clientHeight; portrait = W / H < .8;
    renderer.setSize(W, H, false); camera.aspect = W / H; F = frames(W, H); dirty = true;
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix = (a, b, k) => ({ target: a.target.clone().lerp(b.target, k), dir: a.dir.clone().normalize().lerp(b.dir.clone().normalize(), k), dist: lerp(a.dist, b.dist, k), shiftX: lerp(a.shiftX, b.shiftX, k), shiftY: lerp(a.shiftY, b.shiftY, k) });
  function placeCamera(km, kb) {
    const f = mix(mix(F.A, F.M, km), F.B, kb);
    camera.position.copy(f.target).addScaledVector(f.dir.normalize(), f.dist);
    camera.lookAt(f.target);
    camera.setViewOffset(W, H, -f.shiftX * W, -f.shiftY * H, W, H);
    camera.updateProjectionMatrix();
  }

  // Progreso de scroll → t
  const clamp = v => Math.min(1, Math.max(0, v));
  const ss = (a, b, v) => { const x = clamp((v - a) / (b - a)); return x * x * (3 - 2 * x); };
  let target = 0, t = 0, dirty = true;
  function readScroll() {
    const r = hero.getBoundingClientRect();
    const range = hero.offsetHeight - stage.offsetHeight;
    const p = clamp(-r.top / Math.max(1, range));
    target = clamp((p - .06) / .8);   // tramo corto fijo al inicio y al final
  }
  addEventListener('scroll', () => { readScroll(); kick(); }, { passive: true });
  addEventListener('resize', () => { resize(); readScroll(); kick(); });

  // Anclas de las etiquetas (en coordenadas locales de cada pieza)
  const anchors = {
    junta: [parts.junta, V(.37, .04, 0)], ducha: [parts.ducha, V(.29, .02, 0)], portafiltro: [parts.portafiltro, V(.44, -.05, 0)],
    presostato: [mparts.pstat, V(.31, .4, 0), 1], caldera: [mparts.boiler, V(1.5, .55, .6), 1], electrovalvula: [mparts.valves.children[1], V(.17, .3, 0), 1], vapor: [mparts.wands[1], V(.18, -1.3, .74), 1],
    ...(mparts.switches ? { interruptor: [mparts.switches.children[1], V(.2, .22, .1), 1] } : {}),
    manometro: [mparts.gauges.children[0], V(-.3, 0, 0), -1], resistencia: [mparts.element, V(0, .38, 0), -1], bomba: [mparts.pump, V(-.6, .3, .2), -1], bandeja: [mparts.drip, V(-3.0, .2, .6), -1],
  };
  const GROUP = ['junta', 'ducha', 'portafiltro'], MACHINE = Object.keys(anchors).filter(k => !GROUP.includes(k));
  const NS = 'http://www.w3.org/2000/svg';
  const svgEls = {};
  for (const k of Object.keys(anchors)) {
    const l = document.createElementNS(NS, 'line'), c = document.createElementNS(NS, 'circle');
    c.setAttribute('r', 4); lines.append(l, c); svgEls[k] = { l, c };
  }
  const labelOf = Object.fromEntries(labels.map(el => [el.dataset.part, el]));
  function place(k, o, lx, ly, ax, ay, lw, lh, side, ex, ey) {
    const el = labelOf[k];
    el.style.transform = `translate3d(${lx}px,${ly}px,0)`;
    el.style.opacity = o; el.classList.toggle('on', o > .5); el.tabIndex = o > .5 ? 0 : -1;
    const { l, c } = svgEls[k];
    l.setAttribute('x1', ax); l.setAttribute('y1', ay); l.setAttribute('x2', ex ?? (side < 0 ? lx + lw : lx)); l.setAttribute('y2', ey ?? (ly + lh / 2));
    c.setAttribute('cx', ax); c.setAttribute('cy', ay);
    l.style.opacity = c.style.opacity = o;
  }
  const project = k => { const [obj, v] = anchors[k]; tmp.copy(v); obj.localToWorld(tmp); tmp.project(camera); return [(tmp.x * .5 + .5) * W, (-tmp.y * .5 + .5) * H]; };
  function layoutLabels(gprog, mprog, mshow) {
    let placed = [];
    for (const k of GROUP) {
      const el = labelOf[k], o = clamp((gprog[k] - .7) / .3);
      const [ax, ay] = project(k), lw = el.offsetWidth, lh = el.offsetHeight;
      const lx = portrait ? Math.min(W - lw - 12, ax + 34) : ax + Math.min(110, W * .07);
      let ly = ay - lh / 2;
      for (const p of placed) if (ly < p + 8) ly = p + 8;
      placed.push(ly + lh);
      place(k, o, lx, ly, ax, ay, lw, lh, 1);
    }
    if (portrait) return layoutLanes(mprog, mshow);
    for (const side of [-1, 1]) {
      const ks = MACHINE.filter(k => anchors[k][2] === side).map(k => [k, ...project(k)]).sort((a, b) => a[2] - b[2]);
      let last = -1e9;
      for (const [k, ax, ay] of ks) {
        const el = labelOf[k], lw = el.offsetWidth, lh = el.offsetHeight, gap = portrait ? 18 : (k === 'manometro' || k === 'interruptor' ? 130 : 40);
        const o = clamp((mprog[k] - .75) / .25) * mshow;
        const lx = side < 0 ? Math.max(8, ax - lw - gap) : Math.min(W - lw - 8, ax + gap);
        let ly = Math.max(ay - lh / 2, last + 6); last = ly + lh;
        place(k, o, lx, ly, ax, ay, lw, lh, side);
      }
    }
  }


  // En vertical la máquina ocupa todo el ancho: las etiquetas van en dos carriles, encima y debajo, para no tapar piezas.
  function layoutLanes(mprog, mshow) {
    const pts = MACHINE.map(k => [k, ...project(k)]);
    const minY = Math.min(...pts.map(p => p[2])), maxY = Math.max(...pts.map(p => p[2])), span = Math.max(1, maxY - minY);
    const mid = (minY + maxY) / 2;
    const GAP = 6, EDGE = 8;
    for (const upper of [true, false]) {
      const items = pts.filter(p => (p[2] < mid) === upper).sort((a, b) => a[1] - b[1]).map(([k, ax, ay]) => ({ k, ax, ay, el: labelOf[k], lw: labelOf[k].offsetWidth, lh: labelOf[k].offsetHeight }));
      const edge = upper ? minY - span * .46 : maxY + span * .16;   // borde del carril más cercano a la máquina
      // 1) filas por ancho, de izquierda a derecha
      const rows = [[]]; let used = 0;
      for (const it of items) {
        if (used + it.lw > W - 2 * EDGE && rows.at(-1).length) { rows.push([]); used = 0; }
        rows.at(-1).push(it); used += it.lw + GAP;
      }
      // 2) dentro de cada fila, cada etiqueta lo más cerca posible de su pieza sin pisar a las demás
      rows.forEach((row, r) => {
        row.forEach(it => { it.lx = it.ax - it.lw / 2; });
        let end = EDGE - GAP;
        for (const it of row) { it.lx = Math.max(it.lx, end + GAP, EDGE); end = it.lx + it.lw; }
        let start = W - EDGE + GAP;
        for (const it of [...row].reverse()) { it.lx = Math.min(it.lx, start - GAP - it.lw); start = it.lx; }
        for (const it of row) {
          const ly = upper ? edge - (r + 1) * (it.lh + GAP) : edge + r * (it.lh + GAP);
          const o = clamp((mprog[it.k] - .75) / .25) * mshow;
          place(it.k, o, it.lx, ly, it.ax, it.ay, it.lw, it.lh, 0, Math.min(it.lx + it.lw - 8, Math.max(it.lx + 8, it.ax)), upper ? ly + it.lh : ly);
        }
      });
    }
  }

  // Línea de tiempo del scroll: abrir la máquina → acercarse al grupo → despiezar el grupo
  const timeline = t => {
    // La máquina se abre, se vuelve a cerrar y la cámara entra al grupo
    const mprog = applyMachine(mparts, clamp((t - .03) / .3) * (1 - clamp((t - .44) / .14)));
    const gprog = applyExplode(parts, clamp((t - .6) / .38));
    return { mprog, gprog, all: { ...mprog, ...gprog } };
  };

  let raf = 0, first = true;
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame() {
    raf = 0;
    const d = target - t;
    t = Math.abs(d) < .0005 ? target : t + d * .2;
    const { mprog, gprog } = timeline(t);
    placeCamera(ss(.02, .3, t), ss(.5, .72, t));
    partShadow.material.opacity = gprog.portafiltro * .7;
    renderer.render(scene, camera);
    const fade = portrait ? 1 - ss(.01, .09, t) : 1 - ss(.03, .16, t);
    copy.style.opacity = fade; copy.style.transform = `translateY(${(1 - fade) * -24}px)`;
    copy.classList.toggle('off', fade < .3);
    hint.style.opacity = 1 - ss(0, .05, t);
    const mshow = ss(.27, .33, t) * (1 - ss(.43, .47, t));
    tapHint.style.opacity = Math.max(mshow, ss(.9, 1, t));
    tapHint.classList.toggle('low', t > .6);   // en el primer plano baja para no tapar piezas
    layoutLabels(gprog, mprog, mshow);
    if (first) { first = false; canvas.classList.add('ready'); }
    if (t !== target) kick();
  }

  // Tocar una pieza abre el catálogo filtrado
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const pick = e => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const { all } = timeline(t);
    for (const hit of ray.intersectObject(root, true)) {
      let o = hit.object; while (o && !o.userData.cat) o = o.parent;
      const cat = o && o.userData.cat;
      if (cat && CATS[cat] && all[cat] > .7) return cat;
      if (cat === 'frente' && all.bandeja < .5) return null;
      if (!o) return null;
    }
    return null;
  };
  let down = null;
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, time: performance.now() }; });
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10 || performance.now() - down.time > 600) return;
    const cat = pick(e); if (cat) openCatalog({ cat, flash: true });
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    canvas.style.cursor = pick(e) ? 'pointer' : '';
  });
  labels.forEach(el => el.addEventListener('click', e => { e.preventDefault(); openCatalog({ cat: el.dataset.part, flash: true }); }));

  // Exponer para pruebas
  window.__cafetera = { setT: v => { target = t = v; kick(); }, snap: () => { readScroll(); t = target; kick(); }, get t() { return t; }, pickAt: (x, y) => pick({ clientX: x, clientY: y }), hitsAt: (x, y) => { const r = canvas.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.intersectObject(root, true).slice(0, 6).map(h => { let o = h.object; while (o && !o.userData.cat) o = o.parent; return o ? o.userData.cat : '-'; }); } };

  resize(); readScroll(); t = target;
  // Los shaders se compilan en paralelo: la página sigue respondiendo mientras aparece la máquina.
  const start = () => kick();
  placeCamera(0, 0);
  if (renderer.compileAsync) renderer.compileAsync(scene, camera).then(start, start); else start();
}
