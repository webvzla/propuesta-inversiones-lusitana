// Cafetera industrial de dos grupos, modelada en Three.js con materiales PBR.
// Unidades: decímetros. Eje Y hacia arriba, frente de la máquina hacia +Z.
// El grupo derecho (x = +1.8) es el que se despieza.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V2 = (x, y) => new THREE.Vector2(x, y);

/* ---------- Texturas procedurales ---------- */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function brushedRoughness() {
  const t = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const y = Math.random() * h, a = Math.random() * 0.18;
      g.fillStyle = Math.random() > .5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
      g.fillRect(0, y, w, Math.random() * 1.4 + .3);
    }
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
  return t;
}
function perforatedTex(holeR = 0.86, pitch = 14, metal = '#d9dde1') {
  return canvasTex(512, 512, (g, w, h) => {
    const gr = g.createRadialGradient(w * .42, h * .38, 10, w / 2, h / 2, w * .55);
    gr.addColorStop(0, '#f3f5f7'); gr.addColorStop(1, metal);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(40,42,46,.7)';
    for (let y = 0; y < h; y += pitch) for (let x = (y / pitch) % 2 ? pitch / 2 : 0; x < w; x += pitch) {
      const dx = x - w / 2, dy = y - h / 2;
      if (Math.hypot(dx, dy) < w / 2 * holeR && Math.hypot(dx, dy) > w * .07) { g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); }
    }
    g.strokeStyle = 'rgba(120,124,130,.7)'; g.lineWidth = 6;
    g.beginPath(); g.arc(w / 2, h / 2, w / 2 * holeR + 8, 0, 7); g.stroke();
  });
}
function gaugeTex(label) {
  return canvasTex(512, 512, (g, w, h) => {
    const cx = w / 2, cy = h / 2;
    const gr = g.createRadialGradient(cx - 60, cy - 80, 20, cx, cy, 250);
    gr.addColorStop(0, '#fbf8f2'); gr.addColorStop(1, '#e2dbcf');
    g.fillStyle = '#2a2b2e'; g.fillRect(0, 0, w, h);
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 240, 0, 7); g.fill();
    g.strokeStyle = '#26282c'; g.lineCap = 'round';
    for (let i = 0; i <= 40; i++) {
      const a = Math.PI * .75 + (i / 40) * Math.PI * 1.5, big = i % 5 === 0;
      g.lineWidth = big ? 6 : 2.5;
      const r1 = big ? 170 : 188;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a) * 210, cy + Math.sin(a) * 210); g.stroke();
    }
    g.strokeStyle = '#b8653a'; g.lineWidth = 14;
    g.beginPath(); g.arc(cx, cy, 200, Math.PI * .75 + Math.PI * 1.5 * .55, Math.PI * .75 + Math.PI * 1.5 * .72); g.stroke();
    g.fillStyle = '#26282c'; g.font = '600 30px sans-serif'; g.textAlign = 'center';
    g.fillText(label, cx, cy + 105);
    const na = Math.PI * .75 + Math.PI * 1.5 * (label === 'BAR' ? .62 : .48);
    g.strokeStyle = '#a3502a'; g.lineWidth = 8;
    g.beginPath(); g.moveTo(cx - Math.cos(na) * 30, cy - Math.sin(na) * 30); g.lineTo(cx + Math.cos(na) * 175, cy + Math.sin(na) * 175); g.stroke();
    g.fillStyle = '#1b1c1f'; g.beginPath(); g.arc(cx, cy, 20, 0, 7); g.fill();
  });
}
export function shadowTex() {
  return canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(.55, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, false);
}

/* ---------- Materiales ---------- */
export function makeMaterials() {
  const rough = brushedRoughness();
  return {
    brushed: new THREE.MeshPhysicalMaterial({ color: 0xd0d5da, metalness: 1, roughness: .36, roughnessMap: rough, envMapIntensity: 1.25, anisotropy: .5 }),
    chrome: new THREE.MeshPhysicalMaterial({ color: 0xe6e9ec, metalness: 1, roughness: .07, envMapIntensity: 1.3 }),
    satin: new THREE.MeshPhysicalMaterial({ color: 0xb9bec4, metalness: 1, roughness: .2, envMapIntensity: 1.1 }),
    darkSteel: new THREE.MeshPhysicalMaterial({ color: 0x3a3d42, metalness: 1, roughness: .38 }),
    cavity: new THREE.MeshStandardMaterial({ color: 0x121315, metalness: .6, roughness: .6, side: THREE.DoubleSide }),
    graphite: new THREE.MeshPhysicalMaterial({ color: 0x1b1d21, metalness: .35, roughness: .42, clearcoat: .8, clearcoatRoughness: .25 }),
    bakelite: new THREE.MeshPhysicalMaterial({ color: 0x0d0d0e, metalness: 0, roughness: .32, clearcoat: 1, clearcoatRoughness: .12 }),
    rubber: new THREE.MeshPhysicalMaterial({ color: 0x141414, metalness: 0, roughness: .72, sheen: .3, sheenColor: 0x444444 }),
    silicone: new THREE.MeshPhysicalMaterial({ color: 0x5f86a3, metalness: 0, roughness: .38, clearcoat: .4 }),
    copper: new THREE.MeshPhysicalMaterial({ color: 0xc4774a, metalness: 1, roughness: .24, envMapIntensity: 1.2 }),
    brass: new THREE.MeshPhysicalMaterial({ color: 0xd8c08a, metalness: 1, roughness: .34, envMapIntensity: 1.3 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0e1012, metalness: 0, roughness: .08, clearcoat: 1 }),
    glassDome: new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0, transparent: true, opacity: .14, clearcoat: 1 }),
    led: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf3d3b2, emissiveIntensity: 1.4, roughness: .4 }),
    screen: new THREE.MeshPhysicalMaterial({ color: 0xe2e5e8, metalness: 1, roughness: .42, map: perforatedTex(), envMapIntensity: 1.5 }),
    diffuser: new THREE.MeshPhysicalMaterial({ color: 0xe6dccb, metalness: 1, roughness: .4, map: perforatedTex(.55, 46, '#cfc6b4'), envMapIntensity: 1.5 }),
  };
}

/* ---------- Estudio fotográfico (mapa de entorno) ---------- */
export function studioEnvironment(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0b0c);
  const room = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 16), new THREE.MeshBasicMaterial({ color: 0x2c2e31, side: THREE.BackSide }));
  scene.add(room);
  const soft = (w, h, color, intensity, pos, look) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(...look); scene.add(m);
  };
  soft(26, 12, 0xffffff, 3.4, [-6, 22, 10], [0, 0, 0]);   // softbox cenital
  soft(5, 30, 0xffffff, 2.8, [-22, 4, 8], [0, 0, 0]);     // tira izquierda
  soft(5, 30, 0xf6efe8, 2.4, [22, 4, 6], [0, 0, 0]);      // tira derecha
  soft(36, 9, 0xffffff, 1.5, [0, 6, 30], [0, 0, 0]);      // relleno frontal
  soft(36, 10, 0xe9ebee, 1.25, [0, -7, 26], [0, 0, 0]);   // rebote frontal bajo (lo refleja el panel)
  soft(10, 3, 0xd08550, 1.8, [10, -2, -20], [0, 0, 0]);   // contraluz cobre
  soft(60, 60, 0x6b6e73, 1, [0, -18, 0], [0, 0, 0]);      // suelo gris de estudio
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(scene, 0.02).texture;
  pm.dispose();
  return env;
}

/* ---------- Piezas del grupo ---------- */
export function buildGasket(mat, silicone = false) {
  const g = new THREE.LatheGeometry([V2(.288, .0), V2(.362, .0), V2(.366, .012), V2(.358, .08), V2(.292, .08), V2(.286, .068), V2(.288, .0)], 96);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, silicone ? mat.silicone : mat.rubber);
  const o = new THREE.Group(); o.add(m); o.name = 'junta';
  return o;
}
export function buildShower(mat) {
  const o = new THREE.Group(); o.name = 'ducha';
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(.282, .282, .03, 96), [mat.satin, mat.screen, mat.screen]);
  disc.position.y = .015; o.add(disc);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(.268, .011, 12, 96), mat.chrome); rim.rotation.x = Math.PI / 2; rim.position.y = .03; o.add(rim);
  const screw = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, .025, 6), mat.chrome); screw.position.y = -.008; o.add(screw);
  const screwTop = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .012, 24), mat.chrome); screwTop.position.y = .036; o.add(screwTop);
  return o;
}
export function buildDiffuser(mat) {
  const o = new THREE.Group(); o.name = 'difusor';
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.295, .295, .095, 96), [mat.brass, mat.diffuser, mat.diffuser]);
  o.add(body);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(.29, .012, 12, 96), mat.brass); lip.rotation.x = Math.PI / 2; lip.position.y = .047; o.add(lip);
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .1, 24), mat.cavity); o.add(hole);
  return o;
}
export function buildPortafilter(mat, spouts = 2) {
  const o = new THREE.Group(); o.name = 'portafiltro';
  const outer = new THREE.LatheGeometry([V2(.001, -.29), V2(.17, -.29), V2(.27, -.262), V2(.325, -.2), V2(.338, -.1), V2(.34, -.03), V2(.372, -.022), V2(.375, .018), V2(.31, .022)], 96);
  outer.computeVertexNormals();
  o.add(new THREE.Mesh(outer, mat.chrome));
  const inner = new THREE.LatheGeometry([V2(.31, .022), V2(.296, .005), V2(.288, -.17), V2(.25, -.205), V2(.001, -.208)], 96);
  inner.computeVertexNormals();
  const innerM = mat.satin.clone(); innerM.side = THREE.DoubleSide;
  o.add(new THREE.Mesh(inner, innerM));
  // Orejas de bayoneta
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new RoundedBoxGeometry(.12, .05, .2, 2, .015), mat.chrome);
    ear.position.set(s * .41, -.005, 0); o.add(ear);
  }
  // Mango
  const handle = new THREE.Group();
  handle.position.set(0, -.11, .3); handle.rotation.x = .16;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(.06, .075, .34, 32), mat.chrome);
  neck.rotation.x = Math.PI / 2; neck.position.z = .14; handle.add(neck);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(.088, .088, .05, 32), mat.copper);
  collar.rotation.x = Math.PI / 2; collar.position.z = .32; handle.add(collar);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(.112, .09, 1.0, 40), mat.bakelite);
  grip.rotation.x = Math.PI / 2; grip.position.z = .845; handle.add(grip);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(.112, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat.bakelite);
  cap.rotation.x = Math.PI / 2; cap.position.z = 1.345; handle.add(cap);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.112, .012, 12, 48), mat.copper); ring.position.z = 1.3; handle.add(ring);
  o.add(handle);
  // Pico vertedor
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(.075, .06, .08, 32), mat.chrome); hub.position.y = -.325; o.add(hub);
  if (spouts === 2) {
    const bar = new THREE.Mesh(new RoundedBoxGeometry(.3, .07, .09, 2, .03), mat.chrome); bar.position.y = -.39; o.add(bar);
    for (const s of [-1, 1]) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(.032, .026, .16, 20), mat.chrome);
      sp.position.set(s * .13, -.47, 0); sp.rotation.z = s * .12; o.add(sp);
    }
  } else {
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(.04, .03, .18, 24), mat.chrome); sp.position.y = -.44; o.add(sp);
  }
  return o;
}

/* ---------- Grupo de extracción ---------- */
function buildGroupHead(mat) {
  const o = new THREE.Group();
  const bell = new THREE.LatheGeometry([V2(.39, 0), V2(.555, 0), V2(.585, .03), V2(.585, .17), V2(.53, .23), V2(.5, .44), V2(.47, .56), V2(.45, .78), V2(.42, .8)], 96);
  bell.computeVertexNormals();
  o.add(new THREE.Mesh(bell, mat.chrome));
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(.39, .39, .12, 64, 1, true), mat.cavity); wall.position.y = .06; o.add(wall);
  const roof = new THREE.Mesh(new THREE.CircleGeometry(.39, 64), mat.cavity); roof.rotation.x = Math.PI / 2; roof.position.y = .118; o.add(roof);
  // Anillo de bayoneta (lengüetas)
  for (const s of [-1, 1]) {
    const lug = new THREE.Mesh(new RoundedBoxGeometry(.16, .06, .3, 2, .02), mat.chrome);
    lug.position.set(s * .52, .03, 0); o.add(lug);
  }
  // Cuello hacia el panel
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(.3, .34, .6, 48), mat.chrome);
  neck.rotation.x = Math.PI / 2; neck.position.set(0, .5, -.4); o.add(neck);
  return o;
}

/* ---------- Máquina completa ---------- */
export const GROUP_X = 1.8, GROUP_Y = 2.95, GROUP_Z = 2.5;
// Desplazamientos finales (despiece) a lo largo del eje del grupo
export const EXPLODE = { junta: -.44, ducha: -.86, portafiltro: -1.34 };

export function buildMachine(mat) {
  const root = new THREE.Group();
  const add = (geo, m, x, y, z, parent = root) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); parent.add(mesh); return mesh; };

  // Patas y zócalo
  for (const x of [-3.6, 3.6]) for (const z of [-1.9, 1.5]) add(new THREE.CylinderGeometry(.16, .2, .36, 24), mat.chrome, x, .18, z);
  add(new RoundedBoxGeometry(7.9, .38, 4.2, 3, .08), mat.darkSteel, 0, .53, -.2);
  // Chasis (laterales grafito)
  add(new RoundedBoxGeometry(8.2, 4.45, 4.5, 4, .16), mat.graphite, 0, 2.94, -.25);
  // Panel frontal inferior (acero cepillado)
  add(new RoundedBoxGeometry(7.7, 2.7, .12, 3, .05), mat.brushed, 0, 2.15, 2.02);
  // Fascia superior inclinada
  const fascia = add(new RoundedBoxGeometry(7.9, 1.55, .14, 3, .06), mat.brushed, 0, 4.3, 1.92);
  fascia.rotation.x = -.16;
  // Molduras cromadas verticales en las esquinas
  for (const x of [-4.06, 4.06]) add(new RoundedBoxGeometry(.12, 4.4, .16, 2, .05), mat.chrome, x, 2.95, 1.95);
  // Franja de cobre
  const strip = add(new RoundedBoxGeometry(7.4, .1, .06, 2, .025), mat.copper, 0, 4.98, 1.86);
  strip.rotation.x = -.16;
  // Bandeja calientatazas con barandilla tubular
  add(new RoundedBoxGeometry(7.6, .08, 3.9, 2, .03), mat.brushed, 0, 5.2, -.35);
  const railPts = [[-3.75, 1.5], [3.75, 1.5], [3.75, -2.25], [-3.75, -2.25], [-3.75, 1.5]].map(([x, z]) => new THREE.Vector3(x, 5.42, z));
  const rail = new THREE.CatmullRomCurve3(railPts, false, 'catmullrom', 0.02);
  add(new THREE.TubeGeometry(rail, 200, .045, 12, false), mat.chrome, 0, 0, 0);
  for (const [x, z] of [[-3.75, 1.5], [3.75, 1.5], [-3.75, -2.25], [3.75, -2.25], [0, 1.5]]) add(new THREE.CylinderGeometry(.035, .035, .24, 12), mat.chrome, x, 5.3, z);

  // Manómetros
  for (const [x, lbl] of [[-.5, 'BAR'], [.5, 'CALD.']]) {
    const bezel = add(new THREE.CylinderGeometry(.34, .34, .08, 64), mat.chrome, x, 4.28, 2.06);
    bezel.rotation.x = Math.PI / 2 - .16;
    const face = add(new THREE.CircleGeometry(.29, 64), new THREE.MeshPhysicalMaterial({ map: gaugeTex(lbl), roughness: .5, clearcoat: 1 }), x, 4.28, 2.1);
    face.rotation.x = -.16; face.translateZ(.012);
    const dome = add(new THREE.SphereGeometry(.3, 32, 12, 0, Math.PI * 2, 0, .5), mat.glassDome, x, 4.28, 2.08);
    dome.rotation.x = Math.PI / 2 - .16;
  }

  // Grupos
  const groups = [];
  for (const gx of [-GROUP_X, GROUP_X]) {
    // Tapa del grupo
    add(new RoundedBoxGeometry(1.15, .5, .85, 4, .16), mat.satin, gx, 3.62, 2.25);
    // Teclado
    const pad = add(new RoundedBoxGeometry(1.15, .36, .06, 2, .03), mat.glass, gx, 4.28, 2.06); pad.rotation.x = -.16;
    for (let i = 0; i < 5; i++) {
      const b = add(new THREE.CylinderGeometry(.055, .055, .03, 24), i === 2 ? mat.copper : mat.led, gx - .4 + i * .2, 4.28, 2.1);
      b.rotation.x = Math.PI / 2 - .16;
    }
    const head = buildGroupHead(mat); head.position.set(gx, GROUP_Y, GROUP_Z); root.add(head);
    groups.push(head);
  }

  // Piezas del grupo derecho (las que se despiezan) y piezas fijas del izquierdo
  const parts = {};
  const mk = (gx, live) => {
    const junta = buildGasket(mat); junta.position.set(gx, GROUP_Y + .035, GROUP_Z);
    const ducha = buildShower(mat); ducha.position.set(gx, GROUP_Y + .055, GROUP_Z);
    const pf = buildPortafilter(mat, 2); pf.position.set(gx, GROUP_Y - .015, GROUP_Z);
    pf.rotation.y = live ? 0 : .5;
    root.add(junta, ducha, pf);
    if (live) Object.assign(parts, { junta, ducha, portafiltro: pf });
  };
  mk(-GROUP_X, false); mk(GROUP_X, true);
  for (const k in parts) parts[k].userData.base = parts[k].position.clone();

  // Lanzas de vapor y agua
  for (const s of [-1, 1]) {
    const x = s * 3.35;
    add(new THREE.CylinderGeometry(.13, .13, .4, 32), mat.chrome, x, 3.55, 2.05).rotation.x = Math.PI / 2;
    const knob = add(new RoundedBoxGeometry(.18, .6, .16, 2, .06), mat.bakelite, x, 3.85, 2.3); knob.rotation.z = s * -.35;
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 3.55, 2.25), new THREE.Vector3(x + s * .05, 3.3, 2.55), new THREE.Vector3(x + s * .15, 2.4, 2.75), new THREE.Vector3(x + s * .2, 1.55, 2.85)]);
    add(new THREE.TubeGeometry(curve, 64, .055, 16, false), mat.chrome, 0, 0, 0);
    add(new THREE.SphereGeometry(.07, 16, 12), mat.chrome, x + s * .2, 1.55, 2.85);
  }
  const hw = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 3.4, 2.08), new THREE.Vector3(0, 3.3, 2.4), new THREE.Vector3(0, 2.6, 2.5)]);
  add(new THREE.TubeGeometry(hw, 48, .07, 16, false), mat.chrome, 0, 0, 0);

  // Bandeja de goteo y rejilla
  add(new RoundedBoxGeometry(7.6, .42, 1.6, 3, .08), mat.brushed, 0, .74, 2.55);
  const bar = new THREE.BoxGeometry(7.2, .05, .045);
  for (let i = 0; i < 22; i++) add(bar, mat.chrome, 0, .97, 1.9 + i * .062);
  add(new RoundedBoxGeometry(7.65, .06, .08, 2, .03), mat.copper, 0, .66, 3.36);

  return { root, parts, groups };
}

/* ---------- Animación del despiece ---------- */
const clamp01 = v => Math.min(1, Math.max(0, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const seg = (t, a, b) => ease(clamp01((t - a) / (b - a)));

// t ∈ [0,1]. Devuelve el progreso de cada pieza (para mostrar etiquetas).
export function applyExplode(parts, t) {
  const twist = seg(t, 0, .14) - seg(t, .2, .42);
  const pf = seg(t, .1, .5), du = seg(t, .4, .74), ju = seg(t, .58, .9);
  parts.portafiltro.position.y = parts.portafiltro.userData.base.y + EXPLODE.portafiltro * pf - .02 * twist;
  parts.portafiltro.rotation.y = -.55 * twist;
  parts.ducha.position.y = parts.ducha.userData.base.y + EXPLODE.ducha * du;
  parts.junta.position.y = parts.junta.userData.base.y + EXPLODE.junta * ju;
  return { portafiltro: pf, ducha: du, junta: ju };
}
