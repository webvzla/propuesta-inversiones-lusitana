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
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// Acero cepillado: fibras largas y finas de longitud irregular + bandas anchas muy suaves.
// Devuelve el mapa de rugosidad y el de relieve a partir del mismo trazo.
function brushedMaps() {
  const make = (base, hi, lo, seed) => {
    const r = rng(seed);
    const t = canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '0,0,0'},${.015 + r() * .03})`; g.fillRect(0, r() * h, w, 6 + r() * 40); }
      for (let i = 0; i < 9000; i++) {
        const x = r() * w, y = r() * h, len = 30 + r() * 420, a = .05 + r() * .22;
        g.fillStyle = r() > .5 ? `rgba(${hi},${a})` : `rgba(${lo},${a})`;
        g.fillRect(x, y, len, .5 + r() * 1.1);
        if (x + len > w) g.fillRect(x - w, y, len, .5 + r() * 1.1);
      }
    }, false);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 1.5);
    return t;
  };
  return { rough: make('#8a8a8a', '255,255,255', '0,0,0', 11), bump: make('#808080', '255,255,255', '0,0,0', 29) };
}
// Grano isotrópico fino (latón, acero satinado, pintura): rompe el aspecto de plástico liso.
function grainMap(seed, base = '#c4c4c4', amp = .16) {
  const r = rng(seed);
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '0,0,0'},${r() * amp})`; g.fillRect(r() * w, r() * h, 1 + r() * 2.5, 1 + r() * 2.5); }
    for (let i = 0; i < 16; i++) { g.fillStyle = `rgba(0,0,0,${.03 + r() * .05})`; g.beginPath(); g.arc(r() * w, r() * h, 8 + r() * 26, 0, 7); g.fill(); }
  }, false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  return t;
}
// Chapa perforada rectangular, repetible (bandejas y rejilla del calientatazas)
function gridTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#d3d7dc'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${Math.random() > .5 ? '255,255,255' : '0,0,0'},${Math.random() * .05})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    const pitch = 16;
    for (let y = 0; y < h; y += pitch / 2) for (let x = (y / (pitch / 2)) % 2 ? pitch / 2 : 0; x < w; x += pitch) {
      g.fillStyle = 'rgba(18,20,23,.92)'; g.beginPath(); g.arc(x, y, 4.2, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y + .6, 4.6, .3, 2.8); g.stroke();
    }
  });
}
function plateTex() {
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#c9ccd0'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b2d31'; g.fillRect(10, 12, w - 20, 20);
    g.fillStyle = '#4a4d53';
    for (let i = 0; i < 5; i++) g.fillRect(14, 46 + i * 15, 70 + (i * 37) % 120, 6);
    g.fillRect(w - 58, 46, 42, 60);
  });
}
function softTex() {
  // Softbox con borde difuso: los reflejos en el acero tienen un degradado realista, no un rectángulo duro.
  return canvasTex(128, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(.2, '#ffffff'); gr.addColorStop(.8, '#ffffff'); gr.addColorStop(1, '#8c8c8c');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const hz = g.createLinearGradient(0, 0, w, 0);
    hz.addColorStop(0, 'rgba(0,0,0,.55)'); hz.addColorStop(.12, 'rgba(0,0,0,0)'); hz.addColorStop(.88, 'rgba(0,0,0,0)'); hz.addColorStop(1, 'rgba(0,0,0,.55)');
    g.fillStyle = hz; g.fillRect(0, 0, w, h);
  }, true);
}
function roomTex() {
  return canvasTex(8, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#46494e'); gr.addColorStop(.45, '#383b3f'); gr.addColorStop(.55, '#2d2f33'); gr.addColorStop(1, '#17181a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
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
  const bm = brushedMaps();
  const g1 = grainMap(3), g2 = grainMap(8, '#b8b8b8', .22), g3 = grainMap(21, '#d0d0d0', .1);
  return {
    brushed: new THREE.MeshPhysicalMaterial({ color: 0xd3d8dd, metalness: 1, roughness: .38, roughnessMap: bm.rough, bumpMap: bm.bump, bumpScale: .5, envMapIntensity: 1.3, anisotropy: .8 }),
    chrome: new THREE.MeshPhysicalMaterial({ color: 0xe4e8ec, metalness: 1, roughness: .09, envMapIntensity: 1.2 }),
    satin: new THREE.MeshPhysicalMaterial({ color: 0xbfc4ca, metalness: 1, roughness: .26, roughnessMap: g1, envMapIntensity: 1.15 }),
    darkSteel: new THREE.MeshPhysicalMaterial({ color: 0x41454b, metalness: 1, roughness: .36, roughnessMap: g2, envMapIntensity: 1.1 }),
    cavity: new THREE.MeshStandardMaterial({ color: 0x121315, metalness: .6, roughness: .6, side: THREE.DoubleSide }),
    graphite: new THREE.MeshPhysicalMaterial({ color: 0x1d1f23, metalness: .4, roughness: .46, roughnessMap: g3, clearcoat: .7, clearcoatRoughness: .3 }),
    bakelite: new THREE.MeshPhysicalMaterial({ color: 0x0f0f10, metalness: 0, roughness: .34, clearcoat: 1, clearcoatRoughness: .14 }),
    rubber: new THREE.MeshPhysicalMaterial({ color: 0x151515, metalness: 0, roughness: .75, sheen: .35, sheenColor: 0x4a4a4a }),
    silicone: new THREE.MeshPhysicalMaterial({ color: 0x5f86a3, metalness: 0, roughness: .38, clearcoat: .4 }),
    ceramic: new THREE.MeshPhysicalMaterial({ color: 0xe9e5dc, metalness: 0, roughness: .42, clearcoat: .3, clearcoatRoughness: .4 }),
    copper: new THREE.MeshPhysicalMaterial({ color: 0x2a2c30, metalness: .9, roughness: .32, envMapIntensity: 1.1 }),
    brass: new THREE.MeshPhysicalMaterial({ color: 0xd0ad69, metalness: 1, roughness: .3, roughnessMap: g2, envMapIntensity: 1.35 }),
    polished: new THREE.MeshPhysicalMaterial({ color: 0xeef1f4, metalness: 1, roughness: .13, envMapIntensity: 1.25 }),
    paint: new THREE.MeshPhysicalMaterial({ color: 0x8fa5b6, metalness: .35, roughness: .42, clearcoat: .55, clearcoatRoughness: .3, roughnessMap: g3 }),
    ledRed: new THREE.MeshStandardMaterial({ color: 0x6a0a0a, emissive: 0xff2a1a, emissiveIntensity: 1.5, roughness: .3 }),
    ledGreen: new THREE.MeshStandardMaterial({ color: 0x0a4a1a, emissive: 0x22e05a, emissiveIntensity: 1.3, roughness: .3 }),
    rocker: new THREE.MeshPhysicalMaterial({ color: 0xc4121a, metalness: 0, roughness: .32, clearcoat: .8, emissive: 0x3a0305, emissiveIntensity: .8 }),
    glassPanel: new THREE.MeshPhysicalMaterial({ color: 0xd4e4ee, metalness: 0, roughness: .02, transparent: true, opacity: .16, envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false }),
    grid: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: gridTex(), metalness: .55, roughness: .5, envMapIntensity: 1.7 }),
    plate: new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: plateTex(), metalness: .85, roughness: .4, envMapIntensity: 1.1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0e1012, metalness: 0, roughness: .06, clearcoat: 1 }),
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
  const room = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), new THREE.MeshBasicMaterial({ map: roomTex(), side: THREE.BackSide }));
  scene.add(room);
  const tex = softTex();
  const soft = (w, h, color, intensity, pos, look) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(...look); scene.add(m);
  };
  soft(26, 12, 0xffffff, 3.6, [-6, 22, 10], [0, 0, 0]);   // softbox cenital grande
  soft(30, 3.2, 0xffffff, 4.4, [4, 18, -4], [0, 0, 0]);   // tira cenital: línea nítida a lo largo del acero
  soft(5, 30, 0xffffff, 3.0, [-22, 4, 8], [0, 0, 0]);     // tira izquierda
  soft(5, 30, 0xf6efe8, 2.5, [22, 4, 6], [0, 0, 0]);      // tira derecha, algo más cálida
  soft(3, 26, 0xeaf1ff, 2.6, [14, 3, 24], [0, 0, 0]);     // tira frontal derecha, fría
  soft(36, 9, 0xffffff, 1.5, [0, 6, 30], [0, 0, 0]);      // relleno frontal
  soft(36, 10, 0xe9ebee, 1.3, [0, -7, 26], [0, 0, 0]);    // rebote frontal bajo
  soft(10, 3, 0xffffff, 1.2, [10, -2, -20], [0, 0, 0]);   // contraluz neutro
  soft(60, 60, 0x6b6e73, 1, [0, -18, 0], [0, 0, 0]);      // suelo gris de estudio
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(scene, 0.015).texture;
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

/* ---------- Piezas internas (también se usan para las miniaturas) ---------- */
export function buildBoiler(mat) {
  // Caldera horizontal de acero inoxidable con tapas abombadas y bridas atornilladas
  const o = new THREE.Group(), L = 4.8, R = .92;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, L, 64, 1, true), mat.satin);
  body.rotation.z = Math.PI / 2; o.add(body);
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat.satin);
    cap.scale.y = .32; cap.rotation.z = -s * Math.PI / 2; cap.position.x = s * L / 2; o.add(cap);
    const fl = new THREE.Mesh(new THREE.CylinderGeometry(R + .09, R + .09, .1, 64), mat.chrome);
    fl.rotation.z = Math.PI / 2; fl.position.x = s * (L / 2 - .02); o.add(fl);
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .16, 6), mat.chrome);
      bolt.rotation.z = Math.PI / 2; bolt.position.set(s * (L / 2 - .02), Math.cos(a) * (R + .045), Math.sin(a) * (R + .045)); o.add(bolt);
    }
  }
  // Cordones de soldadura en las uniones de las tapas y placa de datos
  for (const x of [-L / 2 + .3, L / 2 - .3]) { const w = new THREE.Mesh(new THREE.TorusGeometry(R + .006, .016, 8, 96), mat.satin); w.rotation.y = Math.PI / 2; w.position.x = x; o.add(w); }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(.9, .45, .012), mat.plate); plate.position.set(-.1, .1, R + .004); plate.rotation.x = -.02; o.add(plate);
  // Bandas de sujeción y racores superiores
  for (const x of [-1.4, 1.4]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(R + .015, .035, 10, 64), mat.darkSteel); band.rotation.y = Math.PI / 2; band.position.x = x; o.add(band);
  }
  for (const x of [-.4, .4]) {
    const f = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, .22, 20), mat.brass); f.position.set(x, R + .08, 0); o.add(f);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(.115, .115, .07, 6), mat.brass); nut.position.set(x, R + .02, 0); o.add(nut);
  }
  return o;
}
export function buildElement(mat) {
  // Resistencia: brida con bornes y tres horquillas de inmersión (eje +X hacia dentro de la caldera)
  const o = new THREE.Group();
  const fl = new THREE.Mesh(new RoundedBoxGeometry(.1, .78, .78, 2, .04), mat.brass); o.add(fl);
  for (const [y, z] of [[.2, .2], [-.2, .2], [0, -.24]]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(.075, .085, .16, 20), mat.ceramic); t.rotation.z = Math.PI / 2; t.position.set(-.12, y, z); o.add(t);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .16, 12), mat.chrome); post.rotation.z = Math.PI / 2; post.position.set(-.26, y, z); o.add(post);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .03, 6), mat.chrome); nut.rotation.z = Math.PI / 2; nut.position.set(-.22, y, z); o.add(nut);
  }
  for (const [y, z] of [[.22, 0], [-.04, .22], [-.04, -.22]]) {
    const r = .085, len = 2.1;
    for (const side of [-1, 1]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, len, 12), mat.brass); tube.rotation.z = Math.PI / 2;
      tube.position.set(.05 + len / 2, y, z + side * r); o.add(tube);
    }
    const bend = new THREE.Mesh(new THREE.TorusGeometry(r, .03, 10, 24, Math.PI), mat.brass);
    bend.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0))); bend.position.set(.05 + len, y, z); o.add(bend);
  }
  return o;
}
export function buildPressurestat(mat) {
  const o = new THREE.Group();
  const dia = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .14, 40), mat.chrome); dia.position.y = .07; o.add(dia);
  const body = new THREE.Mesh(new RoundedBoxGeometry(.62, .42, .44, 3, .05), mat.graphite); body.position.y = .35; o.add(body);
  const cap = new THREE.Mesh(new RoundedBoxGeometry(.64, .06, .46, 2, .02), mat.darkSteel); cap.position.y = .58; o.add(cap);
  const screw = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .14, 16), mat.brass); screw.position.set(.18, .66, 0); o.add(screw);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .2, 16), mat.brass); stem.position.y = -.08; o.add(stem);
  return o;
}
export function buildSolenoid(mat) {
  const o = new THREE.Group();
  const block = new THREE.Mesh(new RoundedBoxGeometry(.34, .2, .3, 2, .03), mat.brass); o.add(block);
  const coil = new THREE.Mesh(new THREE.CylinderGeometry(.17, .17, .34, 32), mat.bakelite); coil.position.y = .27; o.add(coil);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .05, 24), mat.chrome); ring.position.y = .46; o.add(ring);
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .08, 6), mat.chrome); nut.position.y = .52; o.add(nut);
  const plug = new THREE.Mesh(new RoundedBoxGeometry(.16, .2, .12, 2, .03), mat.darkSteel); plug.position.set(0, .27, .2); o.add(plug);
  const wire = new THREE.CatmullRomCurve3([new THREE.Vector3(0, .27, .26), new THREE.Vector3(0, .15, .45), new THREE.Vector3(.1, -.05, .7)]);
  o.add(new THREE.Mesh(new THREE.TubeGeometry(wire, 20, .022, 8, false), mat.rubber));
  for (const s of [-1, 1]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, .14, 12), mat.chrome); f.rotation.z = Math.PI / 2; f.position.x = s * .22; o.add(f); }
  return o;
}
export function buildPump(mat) {
  // Motor + cabezal rotativo de paletas (latón), eje a lo largo de X
  const o = new THREE.Group();
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(.42, .42, 1.25, 48), mat.graphite); motor.rotation.z = Math.PI / 2; o.add(motor);
  for (let i = 0; i < 14; i++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(1.0, .04, .05), mat.darkSteel); const a = i / 14 * Math.PI * 2; fin.position.set(-.05, Math.cos(a) * .43, Math.sin(a) * .43); fin.rotation.x = a; o.add(fin); }
  for (const s of [-1, 1]) { const end = new THREE.Mesh(new THREE.CylinderGeometry(.4, .4, .08, 40), mat.darkSteel); end.rotation.z = Math.PI / 2; end.position.x = s * .66; o.add(end); }
  const clamp = new THREE.Mesh(new THREE.TorusGeometry(.27, .03, 10, 40), mat.chrome); clamp.rotation.y = Math.PI / 2; clamp.position.x = .74; o.add(clamp);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(.24, .24, .52, 40), mat.brass); head.rotation.z = Math.PI / 2; head.position.x = 1.0; o.add(head);
  for (const s of [-1, 1]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .2, 16), mat.brass); f.position.set(1.0, .3 * s, 0); o.add(f); }
  const bypass = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .12, 6), mat.chrome); bypass.rotation.z = Math.PI / 2; bypass.position.x = 1.31; o.add(bypass);
  const foot = new THREE.Mesh(new RoundedBoxGeometry(1.1, .1, .7, 2, .03), mat.darkSteel); foot.position.set(0, -.45, 0); o.add(foot);
  const tb = new THREE.Mesh(new RoundedBoxGeometry(.5, .16, .34, 3, .04), mat.bakelite); tb.position.set(-.2, .47, 0); o.add(tb);
  const cab = new THREE.CatmullRomCurve3([new THREE.Vector3(-.2, .5, .1), new THREE.Vector3(-.5, .75, .2), new THREE.Vector3(-.95, .55, .45), new THREE.Vector3(-1.4, .1, .5)]);
  o.add(new THREE.Mesh(new THREE.TubeGeometry(cab, 32, .035, 10, false), mat.rubber));
  const label = new THREE.Mesh(new THREE.PlaneGeometry(.5, .26), mat.plate); label.position.set(-.05, .1, .428); o.add(label);
  return o;
}
export function buildControlBox(mat) {
  // Centralina de nivel: caja negra con etiqueta plateada y luz espía
  const o = new THREE.Group();
  o.add(new THREE.Mesh(new RoundedBoxGeometry(1.0, .5, .72, 3, .05), mat.graphite));
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(.78, .34), mat.plate); lab.position.set(0, 0, .365); o.add(lab);
  const led = new THREE.Mesh(new THREE.CylinderGeometry(.045, .045, .03, 16), mat.ledGreen); led.rotation.x = Math.PI / 2; led.position.set(.3, .1, .37); o.add(led);
  for (const x of [-.3, -.1, .1, .3]) { const p = new THREE.Mesh(new THREE.BoxGeometry(.06, .16, .02), mat.brass); p.position.set(x, .33, -.2); o.add(p); }
  return o;
}
export function buildBrassValve(mat) {
  // Válvula de latón con salida lateral y tuerca cromada
  const o = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.17, .17, .9, 32), mat.brass); body.rotation.z = Math.PI / 2; o.add(body);
  const side = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .34, 24), mat.brass); side.position.set(.12, -.22, 0); o.add(side);
  const nut = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, .2, 6), mat.chrome); nut.rotation.z = Math.PI / 2; nut.position.x = -.5; o.add(nut);
  const thr = new THREE.Mesh(new THREE.CylinderGeometry(.1, .1, .26, 20), mat.brass); thr.rotation.z = Math.PI / 2; thr.position.x = .55; o.add(thr);
  return o;
}
export function buildTamperStand(mat) {
  const o = new THREE.Group();
  const plate = new THREE.Mesh(new RoundedBoxGeometry(1.7, .05, 1.2, 2, .02), mat.satin); plate.position.y = .03; o.add(plate);
  const back = new THREE.Mesh(new RoundedBoxGeometry(1.7, .75, .05, 2, .02), mat.satin); back.position.set(0, .4, -.58); o.add(back);
  const V2 = (x, y) => new THREE.Vector2(x, y);
  const prof = [V2(0, 0), V2(.4, 0), V2(.42, .05), V2(.42, .22), V2(.3, .3), V2(.2, .4), V2(.15, .7), V2(.18, 1.0), V2(.3, 1.18), V2(.4, 1.32), V2(.36, 1.55), V2(.2, 1.68), V2(0, 1.7)];
  const t = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), mat.brushed); t.position.set(0, .055, .1); o.add(t);
  return o;
}
export function buildGauge(mat, lbl = 'BAR') {
  const o = new THREE.Group();
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(.34, .34, .08, 64), mat.chrome); bezel.rotation.x = Math.PI / 2; o.add(bezel);
  const face = new THREE.Mesh(new THREE.CircleGeometry(.29, 64), new THREE.MeshPhysicalMaterial({ map: gaugeTex(lbl), roughness: .5, clearcoat: 1 })); face.position.z = .045; o.add(face);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(.3, 32, 12, 0, Math.PI * 2, 0, .5), mat.glassDome); dome.rotation.x = Math.PI / 2; dome.position.z = .02; o.add(dome);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .22, 12), mat.brass); stem.rotation.x = Math.PI / 2; stem.position.z = -.14; o.add(stem);
  return o;
}
export function buildWand(mat, s = 1) {
  // Grifo de vapor con mando y lanza articulada; origen en el cuerpo del grifo
  const o = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .4, 32), mat.chrome); body.rotation.x = Math.PI / 2; o.add(body);
  const knob = new THREE.Mesh(new RoundedBoxGeometry(.18, .6, .16, 2, .06), mat.bakelite); knob.position.set(0, .3, .25); knob.rotation.z = s * -.35; o.add(knob);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, .2), new THREE.Vector3(s * .05, -.25, .5), new THREE.Vector3(s * .15, -1.15, .7), new THREE.Vector3(s * .2, -2.0, .8)]);
  o.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, .055, 16, false), mat.chrome));
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(.075, .06, .16, 20), mat.chrome); tip.position.set(s * .2, -2.06, .8); o.add(tip);
  return o;
}
export function buildSteamTip(mat) {
  const o = new THREE.Group();
  const lathe = new THREE.LatheGeometry([V2(.0, 0), V2(.11, 0), V2(.13, .05), V2(.13, .5), V2(.1, .56), V2(0, .58)], 48);
  o.add(new THREE.Mesh(lathe, mat.chrome));
  const hex = new THREE.Mesh(new THREE.CylinderGeometry(.15, .15, .12, 6), mat.chrome); hex.position.y = .62; o.add(hex);
  for (let i = 0; i < 4; i++) { const h = new THREE.Mesh(new THREE.CircleGeometry(.02, 12), mat.cavity); const a = i / 4 * Math.PI * 2; h.position.set(Math.cos(a) * .055, -.001, Math.sin(a) * .055); h.rotation.x = Math.PI / 2; o.add(h); }
  return o;
}
export function buildDripTray(mat) {
  const o = new THREE.Group();
  o.add(new THREE.Mesh(new RoundedBoxGeometry(7.6, .42, 1.6, 3, .08), mat.brushed));
  const bar = new THREE.BoxGeometry(7.2, .05, .045);
  for (let i = 0; i < 22; i++) { const m = new THREE.Mesh(bar, mat.chrome); m.position.set(0, .23, -.65 + i * .062); o.add(m); }
  const lip = new THREE.Mesh(new RoundedBoxGeometry(7.65, .06, .08, 2, .03), mat.darkSteel); lip.position.set(0, -.08, .81); o.add(lip);
  return o;
}
export function buildCupTray(mat) {
  const o = new THREE.Group();
  o.add(new THREE.Mesh(new RoundedBoxGeometry(7.6, .08, 3.9, 2, .03), mat.brushed));
  const railPts = [[-3.75, 1.85], [3.75, 1.85], [3.75, -1.9], [-3.75, -1.9], [-3.75, 1.85]].map(([x, z]) => new THREE.Vector3(x, .22, z));
  o.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts, false, 'catmullrom', 0.02), 200, .045, 12, false), mat.chrome));
  for (const [x, z] of [[-3.75, 1.85], [3.75, 1.85], [-3.75, -1.9], [3.75, -1.9], [0, 1.85]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.035, .035, .24, 12), mat.chrome); p.position.set(x, .1, z); o.add(p); }
  return o;
}

/* ---------- Exterior según las fotos del cliente ---------- */
const gridMat = (mat, rx, ry) => { const m = mat.grid.clone(); m.map = mat.grid.map.clone(); m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping; m.map.repeat.set(rx, ry); m.map.needsUpdate = true; return m; };
// Mando negro estriado; eje hacia +Z
export function buildKnob(mat) {
  const o = new THREE.Group();
  const prof = [V2(0, 0), V2(.36, 0), V2(.375, .03), V2(.375, .17), V2(.33, .23), V2(.28, .27), V2(.2, .3), V2(0, .3)];
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), mat.bakelite); body.rotation.x = Math.PI / 2; o.add(body);
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2, r = new THREE.Mesh(new THREE.BoxGeometry(.04, .045, .15), mat.bakelite);
    r.position.set(Math.cos(a) * .375, Math.sin(a) * .375, .1); r.rotation.z = a; o.add(r);
  }
  const mark = new THREE.Mesh(new THREE.BoxGeometry(.045, .17, .012), mat.satin); mark.position.set(0, .12, .302); o.add(mark);
  return o;
}
// Interruptor basculante rojo con marco negro
export function buildRocker(mat) {
  const o = new THREE.Group();
  o.add(new THREE.Mesh(new RoundedBoxGeometry(.54, .56, .07, 2, .03), mat.graphite));
  const r = new THREE.Mesh(new RoundedBoxGeometry(.4, .42, .1, 3, .05), mat.rocker); r.position.z = .05; r.rotation.x = -.14; o.add(r);
  const ic = new THREE.Mesh(new THREE.PlaneGeometry(.2, .2), new THREE.MeshBasicMaterial({ map: rockerIcon(), transparent: true })); ic.position.set(0, -.02, .108); ic.rotation.x = -.14; o.add(ic);
  return o;
}
function rockerIcon() {
  return canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(255,240,235,.96)'; g.fillStyle = 'rgba(255,240,235,.96)'; g.lineWidth = 7; g.lineCap = 'round';
    for (const x of [48, 64, 80]) { g.beginPath(); g.moveTo(x, 36); g.quadraticCurveTo(x - 7, 26, x, 16); g.stroke(); }
    g.strokeRect(34, 48, 48, 34); g.beginPath(); g.arc(88, 62, 12, -1.3, 1.3); g.stroke();
    g.fillRect(24, 92, 84, 8);
  });
}
export function buildCupTrayFoto(mat) {
  const o = new THREE.Group(), W = 7.9, D = 5.0, H = .95;
  o.add(new THREE.Mesh(new RoundedBoxGeometry(W, .08, D, 2, .03), mat.polished));
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(W - .5, D - .5), gridMat(mat, (W - .5) * 2.6, (D - .5) * 2.6)); grid.rotation.x = -Math.PI / 2; grid.position.y = .042; o.add(grid);
  const glass = (w, h, x, y, z, ry, rx = 0) => { const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat.glassPanel); g.position.set(x, y, z); g.rotation.set(rx, ry, 0); o.add(g); };
  glass(W, H, 0, H / 2 + .04, D / 2, 0, -.12);
  glass(W, H, 0, H / 2 + .04, -D / 2, 0);
  glass(D, H, W / 2, H / 2 + .04, 0, Math.PI / 2); glass(D, H, -W / 2, H / 2 + .04, 0, Math.PI / 2);
  const bar = (w, d, x, y, z) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, .06, d, 2, .02), mat.polished); m.position.set(x, y, z); o.add(m); };
  bar(W + .06, .08, 0, H + .05, D / 2 - .06); bar(W + .06, .08, 0, H + .05, -D / 2); bar(.08, D, W / 2, H + .05, 0); bar(.08, D, -W / 2, H + .05, 0);
  for (const [x, z] of [[-W / 2, D / 2 - .06], [W / 2, D / 2 - .06], [-W / 2, -D / 2], [W / 2, -D / 2]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(.07, H, .07), mat.polished); p.position.set(x, H / 2 + .04, z); o.add(p); }
  return o;
}
export function buildDripTrayFoto(mat) {
  const o = new THREE.Group(), W = 7.8, D = 1.8;
  o.add(new THREE.Mesh(new RoundedBoxGeometry(W, .42, D, 3, .06), mat.polished));
  for (const s of [-1, 1]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(W / 2 - .3, D - .4), gridMat(mat, (W / 2 - .3) * 2.6, (D - .4) * 2.6));
    g.rotation.x = -Math.PI / 2; g.position.set(s * W / 4, .214, 0); o.add(g);
  }
  const bar = (w, d, x, z) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, .05, d, 2, .02), mat.polished); m.position.set(x, .225, z); o.add(m); };
  bar(W, .13, 0, D / 2 - .065); bar(W, .13, 0, -D / 2 + .065); bar(.14, D, -W / 2 + .07, 0); bar(.14, D, W / 2 - .07, 0); bar(.1, D - .2, 0, 0);
  return o;
}
function sidePanelGeo() {
  const s = new THREE.Shape();
  s.moveTo(-3.1, .76); s.lineTo(2.9, .76); s.lineTo(2.9, 2.3); s.quadraticCurveTo(2.9, 3.8, 1.95, 4.05); s.lineTo(1.95, 5.14); s.lineTo(-3.1, 5.14); s.closePath();
  // Ventana curva (como el lateral de la foto en diagonal)
  const h = new THREE.Path(), x0 = .2, x1 = 2.4, y0 = 1.2, y1 = 3.3, r = .55;
  h.moveTo(x0 + r, y0); h.lineTo(x1 - r, y0); h.quadraticCurveTo(x1, y0, x1, y0 + r); h.lineTo(x1, y1 - r * 1.6); h.quadraticCurveTo(x1 - .1, y1, x1 - r * 1.3, y1); h.lineTo(x0 + r, y1); h.quadraticCurveTo(x0, y1, x0, y1 - r); h.lineTo(x0, y0 + r); h.quadraticCurveTo(x0, y0, x0 + r, y0);
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth: .12, bevelEnabled: true, bevelThickness: .03, bevelSize: .03, bevelSegments: 2, curveSegments: 20 });
  g.rotateY(-Math.PI / 2);
  return g;
}

/* ---------- Máquina completa ---------- */
export let GROUP_X = 1.8;
export const GROUP_Y = 2.95, GROUP_Z = 2.5;
// Desplazamientos finales (despiece del grupo) a lo largo de su eje
export const EXPLODE = { junta: -.44, ducha: -.86, portafiltro: -1.34 };
const BOILER = { y: 3.45, z: -.75, half: 2.4 };

// variant: 'foto' (según las fotos del cliente) o 'actual' (versión anterior, estilizada)
export function buildMachine(mat, variant = 'foto') {
  const foto = variant === 'foto';
  GROUP_X = foto ? 1.3 : 1.8;
  const root = new THREE.Group();
  const add = (geo, m, x, y, z, parent = root) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); parent.add(mesh); return mesh; };
  const part = (cat, obj, x, y, z, parent = root) => { obj.position.set(x, y, z); obj.userData.cat = cat; obj.userData.base = obj.position.clone(); parent.add(obj); return obj; };

  let cover, gauges, switches, knobs, front, frontMat, cup, drip;
  if (foto) {
    // Zócalo gris azulado con patas de goma, bastidor interior
    for (const x of [-3.7, 3.7]) for (const z of [-2.3, 3.0]) add(new THREE.CylinderGeometry(.14, .17, .12, 20), mat.rubber, x, .06, z);
    add(new RoundedBoxGeometry(8.3, .74, 6.5, 4, .1), mat.paint, 0, .39, .05);
    for (const [x, y, r] of [[-3.1, .4, .17], [-1.6, .43, .07]]) { const d = new THREE.Mesh(new THREE.CircleGeometry(r, 28), mat.cavity); d.position.set(x, y, 3.305); root.add(d); }
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(.55, .28), mat.plate); tag.position.set(-2.2, .43, 3.306); root.add(tag);
    for (const x of [-3.9, 3.9]) for (const z of [-2.2, 1.7]) add(new THREE.BoxGeometry(.12, 4.3, .12), mat.darkSteel, x, 2.85, z);
    add(new THREE.BoxGeometry(7.7, .5, .12), mat.darkSteel, 0, 3.22, 1.72);
    add(new THREE.BoxGeometry(7.7, .12, .12), mat.darkSteel, 0, 4.95, 1.7);
    add(new THREE.BoxGeometry(7.7, .12, .12), mat.darkSteel, 0, 4.95, -2.2);

    // Carcasa (sube en bloque): laterales pintados con ventana, trasera, tapa y frontal de acero pulido
    cover = part('carcasa', new THREE.Group(), 0, 0, 0);
    const sg = sidePanelGeo();
    const sr = add(sg, mat.paint, 4.15, 0, 0, cover);
    const sl = add(sg, mat.paint, -4.15, 0, 0, cover); sl.scale.x = -1;
    add(new RoundedBoxGeometry(8.3, 4.38, .12, 2, .04), mat.paint, 0, 2.95, -3.16, cover);
    add(new RoundedBoxGeometry(8.3, .1, 5.1, 2, .03), mat.polished, 0, 5.1, -.58, cover);
    add(new RoundedBoxGeometry(7.98, 1.6, .16, 3, .05), mat.polished, 0, 4.34, 1.95, cover);
    add(new RoundedBoxGeometry(7.98, .07, .22, 2, .03), mat.chrome, 0, 5.15, 1.98, cover);
    // Mandos negros, pilotos, interruptores rojos y manómetro (posiciones tomadas de la foto frontal)
    knobs = part('manopla', new THREE.Group(), 0, 0, 0, cover);
    for (const [x, y] of [[-3.37, 4.04], [-2.26, 4.04], [3.53, 3.97]]) { const k = buildKnob(mat); k.position.set(x, y, 2.03); knobs.add(k); }
    for (const [x, y, m] of [[-2.82, 4.42, mat.ledRed], [-2.82, 4.06, mat.ledGreen]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, .05, 20), m); l.rotation.x = Math.PI / 2; l.position.set(x, y, 2.04); cover.add(l); }
    switches = part('interruptor', new THREE.Group(), 0, 0, 0, cover);
    for (const x of [-.64, 2.17]) { const r = buildRocker(mat); r.position.set(x, 4.03, 2.06); switches.add(r); }
    gauges = part('manometro', new THREE.Group(), 0, 0, 0, cover);
    { const g = buildGauge(mat, 'BAR'); g.position.set(.8, 4.03, 2.06); gauges.add(g); }

    // Panel posterior del hueco de los grupos: acero pulido (se retira hacia delante y se desvanece)
    frontMat = mat.polished.clone(); frontMat.transparent = true;
    front = part('frente', new THREE.Group(), 0, 0, 0);
    add(new RoundedBoxGeometry(7.9, 2.74, .12, 3, .05), frontMat, 0, 2.15, 2.02, front);
    front.userData.mat = frontMat;

    cup = part('bandeja', buildCupTrayFoto(mat), 0, 5.2, -.58);
    drip = part('bandeja', buildDripTrayFoto(mat), 0, .74, 2.5);
  } else {
    // Patas, zócalo y bastidor (fijos)
    for (const x of [-3.6, 3.6]) for (const z of [-1.9, 1.5]) add(new THREE.CylinderGeometry(.16, .2, .36, 24), mat.chrome, x, .18, z);
    add(new RoundedBoxGeometry(7.9, .38, 4.2, 3, .08), mat.darkSteel, 0, .53, -.2);
    for (const x of [-3.9, 3.9]) for (const z of [-2.2, 1.7]) add(new THREE.BoxGeometry(.12, 4.3, .12), mat.darkSteel, x, 2.85, z);
    add(new THREE.BoxGeometry(7.7, .5, .12), mat.darkSteel, 0, 3.22, 1.72);           // travesaño de los grupos
    add(new THREE.BoxGeometry(7.7, .12, .12), mat.darkSteel, 0, 4.95, 1.7);
    add(new THREE.BoxGeometry(7.7, .12, .12), mat.darkSteel, 0, 4.95, -2.2);

    // Carcasa (sube en bloque): cuerpo grafito, fascia con manómetros y teclados, molduras
    cover = part('carcasa', new THREE.Group(), 0, 0, 0);
    add(new RoundedBoxGeometry(8.2, 4.45, 4.5, 4, .16), mat.graphite, 0, 2.94, -.25, cover);
    const fascia = add(new RoundedBoxGeometry(7.9, 1.55, .14, 3, .06), mat.brushed, 0, 4.3, 1.92, cover); fascia.rotation.x = -.16;
    for (const x of [-4.06, 4.06]) add(new RoundedBoxGeometry(.12, 4.4, .16, 2, .05), mat.chrome, x, 2.95, 1.95, cover);
    add(new RoundedBoxGeometry(7.4, .1, .06, 2, .025), mat.copper, 0, 4.98, 1.86, cover).rotation.x = -.16;
    for (const gx of [-GROUP_X, GROUP_X]) {
      const pad = add(new RoundedBoxGeometry(1.15, .36, .06, 2, .03), mat.glass, gx, 4.28, 2.06, cover); pad.rotation.x = -.16;
      for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(.055, .055, .03, 24), mat.led, gx - .4 + i * .2, 4.28, 2.1, cover).rotation.x = Math.PI / 2 - .16;
    }
    gauges = part('manometro', new THREE.Group(), 0, 0, 0, cover);
    for (const [x, lbl] of [[-.5, 'BAR'], [.5, 'CALD.']]) { const g = buildGauge(mat, lbl); g.position.set(x, 4.28, 2.06); g.rotation.x = -.16; gauges.add(g); }

    // Panel frontal inferior (se retira hacia delante y se desvanece)
    frontMat = mat.brushed.clone(); frontMat.transparent = true;
    front = part('frente', new THREE.Group(), 0, 0, 0);
    add(new RoundedBoxGeometry(7.7, 2.7, .12, 3, .05), frontMat, 0, 2.15, 2.02, front);
    front.userData.mat = frontMat;

    cup = part('bandeja', buildCupTray(mat), 0, 5.2, -.35);
    drip = part('bandeja', buildDripTray(mat), 0, .74, 2.55);
  }

  // Interior
  const boiler = part('caldera', buildBoiler(mat), 0, BOILER.y, BOILER.z);
  const element = part('resistencia', buildElement(mat), -BOILER.half - .32, BOILER.y - .05, BOILER.z);
  const pstat = part('presostato', buildPressurestat(mat), 1.5, BOILER.y + .98, BOILER.z);
  const pump = part('bomba', buildPump(mat), -.7, 1.25, -1.35);
  pump.traverse(c => { if (c.isMesh && c.position.x < .7) c.userData.cat = 'motor'; });   // el motor se enlaza aparte del cabezal
  const cent = part('centralina', buildControlBox(mat), 2.7, 1.25, -1.35);
  const valvul = part('valvula', buildBrassValve(mat), 2.8, 2.15, -1.2);
  const tamper = part('tamper', buildTamperStand(mat), -5.6, 0, 1.9);
  const valves = part('electrovalvula', new THREE.Group(), 0, 0, 0);
  for (const gx of [-GROUP_X, GROUP_X]) { const v = buildSolenoid(mat); v.position.set(gx, 2.4, 1.05); valves.add(v); }
  // Tuberías caldera → grupos (fijas)
  for (const gx of [-GROUP_X, GROUP_X]) {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(gx, BOILER.y + .2, BOILER.z + .85), new THREE.Vector3(gx, BOILER.y + .1, .6), new THREE.Vector3(gx, 3.25, 1.5), new THREE.Vector3(gx, 3.05, 1.95)]);
    add(new THREE.TubeGeometry(c, 40, .06, 12, false), mat.satin, 0, 0, 0);
    for (const [y, z] of [[3.25, 1.5], [3.1, 1.9]]) add(new THREE.CylinderGeometry(.1, .1, .08, 6), mat.brass, gx, y, z);
  }

  // Grupos con su tapa (fijos al bastidor)
  for (const gx of [-GROUP_X, GROUP_X]) {
    add(new RoundedBoxGeometry(1.15, foto ? .38 : .5, .72, 4, .16), mat.satin, gx, foto ? 3.42 : 3.62, 2.42);
    const head = buildGroupHead(mat); head.position.set(gx, GROUP_Y, GROUP_Z); root.add(head);
  }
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
  for (const k in parts) { parts[k].userData.base = parts[k].position.clone(); parts[k].userData.cat = k; }

  // Lanzas de vapor (cada una se separa hacia su lado)
  const wands = [-1, 1].map(s => {
    const w = part('vapor', buildWand(mat, s), foto ? (s < 0 ? -3.3 : 2.95) : s * 3.35, foto ? 3.3 : 3.55, 2.2);
    if (foto && s > 0) w.rotation.z = .38;   // la lanza derecha sale en diagonal, como en la foto
    return w;
  });
  const hw = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 3.4, 2.08), new THREE.Vector3(0, 3.3, 2.4), new THREE.Vector3(0, 2.6, 2.5)]);
  add(new THREE.TubeGeometry(hw, 48, .07, 16, false), mat.chrome, 0, 0, 0);

  const mparts = { cover, gauges, switches, knobs, front, cup, drip, boiler, element, pstat, pump, cent, valvul, tamper, valves, wands };
  return { root, parts, mparts };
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

// Despiece de la máquina completa. m ∈ [0,1]; back ∈ [0,1] devuelve la bandeja de goteo a su sitio.
export function applyMachine(mp, m, back = 0) {
  const P = (o, dx, dy, dz, k) => { const b = o.userData.base; o.position.set(b.x + dx * k, b.y + dy * k, b.z + dz * k); };
  const f = seg(m, 0, .3), cv = seg(m, .08, .55), cu = seg(m, .14, .62), ga = seg(m, .5, .82);
  const dr = seg(m, .18, .55) * (1 - back), va = seg(m, .4, .75), bo = seg(m, .42, .8);
  const ps = seg(m, .55, .88), el = seg(m, .6, 1), pu = seg(m, .48, .85);
  P(mp.front, 0, 0, .9, f); mp.front.userData.mat.opacity = 1 - f; mp.front.visible = f < .999;
  P(mp.cover, 0, 4.95, 0, cv);
  P(mp.cup, 0, 5.95, 0, cu);
  P(mp.gauges, 0, 0, .9, ga);
  if (mp.switches) P(mp.switches, 0, 0, .9, ga);
  if (mp.knobs) P(mp.knobs, 0, 0, .9, ga);
  P(mp.drip, 0, -.28, 1.55, dr);
  mp.wands.forEach((w, i) => P(w, (i ? 1 : -1) * .55, 0, .55, va));
  P(mp.valves, 0, -.75, 0, va);
  P(mp.boiler, 0, 0, -.35, bo);
  P(mp.pstat, 0, .5, 0, ps); mp.pstat.position.z -= .35 * bo;
  P(mp.element, -2.55, 0, 0, el); mp.element.position.z -= .35 * bo;
  P(mp.pump, 0, .05, 1.65, pu);
  P(mp.cent, 0, .05, 1.65, pu);
  P(mp.valvul, 0, 0, 1.65, pu);
  return { bandeja: dr > .01 ? Math.min(cu, dr) : cu, caldera: bo, resistencia: el, presostato: ps, bomba: pu, electrovalvula: va, manometro: ga, interruptor: ga, manopla: ga, motor: pu, centralina: pu, valvula: pu, tamper: 1, vapor: va, _drip: dr };
}
