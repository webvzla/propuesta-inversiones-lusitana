// Molino 3D: se abre al desplazarte para mostrar las muelas.
// Este archivo solo se descarga si el aparato tiene WebGL (lo decide el script de cabecera); si algo falla, queda la versión sin animación.
import * as THREE from 'three';
import { makeMaterials, studioEnvironment } from './cafetera.js';
const root_ = document.documentElement;
try {

const canvas = document.getElementById('scene'), hero = document.getElementById('inicio'), copy = document.getElementById('copy');
const hint = document.getElementById('hint'), endBar = document.getElementById('end'), labels = [...document.querySelectorAll('.hs')];
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
// Menos píxeles y sombras más ligeras en móviles y equipos modestos (igual que la portada): misma imagen, mucho menos trabajo para la tarjeta gráfica
const modesto = (navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4);
renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 900 ? 1.5 : modesto ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xeceef0);
scene.environment = studioEnvironment(renderer);
const mat = makeMaterials();
const bean = new THREE.MeshPhysicalMaterial({ color: 0x4a2a17, roughness: .5, clearcoat: .3 });
const glass = new THREE.MeshPhysicalMaterial({ color: 0xdfe9f0, metalness: 0, roughness: .03, transparent: true, opacity: .2, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });

/* ---- muela plana dentada ---- */
function burr(Ro, Ri, th, teeth, flip) {
  const g = new THREE.Group(), N = teeth * 6, M = 8, depth = .12;
  const pos = [], idx = [];
  for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
    const a = i / N * Math.PI * 2, r = Ri + (Ro - Ri) * j / M;
    const f = ((teeth * a / (Math.PI * 2) + 1.2 * j / M) % 1 + 1) % 1;
    const h = (f < .8 ? f / .8 : (1 - f) / .2) * depth * (j < 2 ? .35 : 1);
    pos.push(Math.cos(a) * r, th / 2 + h, Math.sin(a) * r);
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tg.setIndex(idx); tg.computeVertexNormals();
  const top = new THREE.Mesh(tg, mat.darkSteel); g.add(top);
  const prof = [[Ri, th / 2], [Ri, -th / 2], [Ro, -th / 2], [Ro, th / 2]].map(p => new THREE.Vector2(p[0], p[1]));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 72), mat.satin); g.add(body);
  if (flip) g.rotation.x = Math.PI;
  return g;
}
const part = (name, g, x = 0, y = 0, z = 0) => { const p = new THREE.Group(); p.name = name; p.position.set(x, y, z); p.userData.home = p.position.clone(); p.add(g); return p; };
const M = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };

const root = new THREE.Group(); scene.add(root);
// base y cuerpo del motor
const base = new THREE.Group();
base.add(M(new THREE.CylinderGeometry(3.3, 3.5, .35, 64), mat.graphite, 0, .18, 0));
const motorBody = M(new THREE.CylinderGeometry(2.7, 2.9, 3.0, 64), mat.paint, 0, 1.85, 0); base.add(motorBody);
base.add(M(new THREE.CylinderGeometry(2.95, 2.95, .22, 64), mat.satin, 0, 3.3, 0));
base.add(M(new THREE.CylinderGeometry(2.92, 2.92, .1, 64), mat.chrome, 0, .55, 0));
const motor = part('motor', base);
// cámara de molienda (carcasa abierta por arriba)
const chamberProf = [[2.35, 3.35], [2.35, 4.7], [2.12, 4.7], [2.12, 3.95], [0, 3.95]].map(p => new THREE.Vector2(p[0], p[1]));
const chamber = new THREE.Group();
mat.paint.side = THREE.DoubleSide; chamber.add(M(new THREE.LatheGeometry(chamberProf, 72), mat.paint));
const spout = new THREE.Group();
spout.add(M(new THREE.CylinderGeometry(.6, .45, 1.6, 32), mat.graphite, 0, 0, 0)); spout.children[0].rotation.x = Math.PI / 2.2; spout.children[0].position.set(0, 3.75, 2.65);
chamber.add(spout);
const chamberP = part('camara', chamber);
// muela inferior (fija)
const lowerP = part('muela', burr(1.85, .75, .4, 54, false), 0, 4.25, 0);
// grupo superior: muela + portamuela
const up = new THREE.Group();
up.add(burr(1.85, .75, .4, 54, true));
up.children[0].position.y = 0;
up.add(M(new THREE.CylinderGeometry(2.0, 2.0, .45, 64, 1, false), mat.satin, 0, .42, 0));
const upperP = part('muelaSup', up, 0, 4.78, 0);
// anillo regulador con moleteado
const ring = new THREE.Group();
ring.add(M(new THREE.CylinderGeometry(2.55, 2.55, .55, 96), mat.chrome, 0, 0, 0));
for (let k = 0; k < 48; k++) { const a = k / 48 * Math.PI * 2; const r = M(new THREE.BoxGeometry(.1, .5, .14), mat.satin, Math.cos(a) * 2.56, 0, Math.sin(a) * 2.56); r.rotation.y = -a; ring.add(r); }
const ringP = part('regulador', ring, 0, 5.15, 0);
// tolva de vidrio con granos
const hop = new THREE.Group();
const hp = []; for (let k = 0; k <= 20; k++) { const t = k / 20; hp.push(new THREE.Vector2(2.35 + 1.4 * Math.pow(t, .8), t * 5.2)); }
hop.add(M(new THREE.LatheGeometry(hp, 64), glass));
hop.add(M(new THREE.CylinderGeometry(3.85, 3.85, .12, 64), mat.graphite, 0, 5.22, 0));
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
const beans = new THREE.InstancedMesh(new THREE.SphereGeometry(.22, 14, 10), bean, 260); const dummy = new THREE.Object3D();
for (let k = 0; k < 260; k++) { const y = .4 + rnd() * 3.6, rr = (2.3 + y * .24) * .85 * Math.sqrt(rnd()), a = rnd() * 6.283; dummy.position.set(Math.cos(a) * rr, y, Math.sin(a) * rr); dummy.scale.set(1, .72, 1.5); dummy.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); dummy.updateMatrix(); beans.setMatrixAt(k, dummy.matrix); }
hop.add(beans);
const hopP = part('tolva', hop, 0, 5.4, 0);
[motor, chamberP, lowerP, upperP, ringP, hopP].forEach(p => root.add(p));
// palanca / pulsador frontal
const btn = M(new THREE.CylinderGeometry(.3, .3, .2, 32), mat.rocker, 0, 1.6, 2.95); btn.rotation.x = Math.PI / 2; motor.add(btn);
// En móviles y equipos modestos las piezas diminutas (tornillos, botones) no proyectan sombra: con un mapa de 1024 px no se nota
// la diferencia y la pasada de sombras dibuja menos de la mitad de las mallas.
const liviano = innerWidth < 700 || modesto;
const caja = new THREE.Box3(), tam = new THREE.Vector3();
root.updateMatrixWorld(true);
const minimo = liviano ? .04 * caja.setFromObject(root).getSize(tam).length() : 0;
root.traverse(o => { if (!o.isMesh) return; o.receiveShadow = true; o.castShadow = !liviano || caja.setFromObject(o).getSize(tam).length() > minimo; });
glass.side = THREE.DoubleSide; hop.children[0].castShadow = false;

const key = new THREE.DirectionalLight(0xffffff, 1); key.position.set(-5, 12, 8); key.castShadow = true;
key.shadow.mapSize.set(innerWidth < 700 || modesto ? 1024 : 2048, innerWidth < 700 || modesto ? 1024 : 2048); Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 50 }); key.shadow.bias = -.0004; key.shadow.normalBias = .03; key.shadow.radius = 3;
scene.add(key);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ opacity: .14 })); ground.rotation.x = -Math.PI / 2; ground.position.y = .005; ground.receiveShadow = true; scene.add(ground);

/* ---- línea de tiempo ---- */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ease = x => x * x * (3 - 2 * x), seg = (t, a, b) => ease(clamp((t - a) / (b - a)));
const camera = new THREE.PerspectiveCamera(30, 1, .1, 200);
const anchors = { muelas: new THREE.Vector3(1.9, 4.25, 0), motor: new THREE.Vector3(2.9, 1.8, 0), tolva: new THREE.Vector3(3.2, 8, 0), regulador: new THREE.Vector3(2.7, 5.3, 0) };
let W = 1, H = 1, portrait = false, dirty = true, t = 0, tt = 0;
function resize() { W = canvas.clientWidth; H = canvas.clientHeight; portrait = W < H; renderer.setSize(W, H, false); camera.aspect = W / H; dirty = true; }
function frame(t) {
  const open = seg(t, .12, .62);
  hopP.position.y = hopP.userData.home.y + open * 6.0;
  ringP.position.y = ringP.userData.home.y + open * 4.3;
  upperP.position.set(-open * (portrait ? 3.6 : 4.3), upperP.userData.home.y + open * 1.6, open * 1.2); upperP.rotation.x = open * Math.PI;
  lowerP.position.y = lowerP.userData.home.y + open * .8;
  chamberP.position.y = open * -.2;
  const ang = -.55 + t * 1.5 - open * .2;
  const dist = (portrait ? 56 : 34) + open * (portrait ? 14 : 5), elev = .3 + open * .3;
  const ty = 3.6 + open * 4.4;
  const sx = portrait ? 0 : -.2;
  camera.position.set(Math.sin(ang) * dist, ty + Math.sin(elev) * dist, Math.cos(ang) * dist); camera.lookAt(0, ty, 0);
  if (!portrait) camera.setViewOffset(W, H, -W * .12, 0, W, H); else camera.clearViewOffset();
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  return open;
}
function place(open, t) {
  const show = t > .66;
  const offs = { muelas: [portrait ? 30 : 70, -10], motor: [portrait ? 30 : 70, 0], tolva: [portrait ? 30 : 80, 0], regulador: [portrait ? 30 : 76, -6] };
  const live = { muelas: upperP, motor: motor, tolva: hopP, regulador: ringP };
  for (const el of labels) {
    const k = el.dataset.part, v = anchors[k].clone(); v.y = anchors[k].y + (live[k].position.y - live[k].userData.home.y);
    if (k === 'muelas') v.y = lowerP.position.y;
    v.project(camera); const x = (v.x * .5 + .5) * W + offs[k][0], y = (-v.y * .5 + .5) * H + offs[k][1];
    const xx = Math.min(x, W - el.offsetWidth - 8); el.style.transform = `translate(${xx}px,${y}px) translateY(-50%)`; el.classList.toggle('on', show);
  }
}
function render() {
  const open = frame(t); place(open, t); renderer.render(scene, camera);
  const f = clamp(1 - (t - .02) / .08); hint.style.opacity = f; copy.classList.toggle('off', t > .16); endBar.classList.toggle('on', t > .86);
}
function scrollT() { const r = hero.getBoundingClientRect(), s = hero.offsetHeight - innerHeight; return clamp(-r.top / s); }
addEventListener('resize', () => { resize(); }); addEventListener('scroll', () => { dirty = true; }, { passive: true });
resize();
const arrancar = () => {
  try {
    (function loop() { tt = scrollT(); if (!window.__lock) t += (tt - t) * .16; if (Math.abs(tt - t) > .0004 || dirty) { render(); dirty = Math.abs(tt - t) > .0004; } requestAnimationFrame(loop); })();
    canvas.classList.add('ready');
    window.__molino = { info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }), setT: v => { window.__lock = true; t = v; render(); }, ready: true };
  } catch (e) { console.warn('El 3D del molino falló; se muestra la versión sin animación.', e); root_.classList.add('sin-webgl'); }
};
// Los shaders se compilan en paralelo (donde el navegador lo permite): la página sigue respondiendo mientras aparece el molino.
if (renderer.extensions.has('KHR_parallel_shader_compile')) renderer.compileAsync(scene, camera).then(arrancar, arrancar); else arrancar();
} catch (e) { console.warn('El 3D del molino falló; se muestra la versión sin animación.', e); root_.classList.add('sin-webgl'); }
