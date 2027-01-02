// Bentuk Raja Berkuda. Cuma bentuk dan warna; geraknya di rider.ts.
// Arah: +z = depan, -x = tangan kanan (pedang), +x = tangan kiri (kekang).
import * as THREE from 'three';
import { paint, worn } from './hero-model.ts';
import { lerp } from './hero-math.ts';
import { translucent } from './light.ts';
import { fbm } from './surfaces.ts';
import { FRONT, dye, limb, loft } from './tube.ts';
import type { Slice } from './tube.ts';

export type Crest = 'sun' | 'moon';
const LOOKS = {
  sun: { cloth: '#d9ab16', shade: '#7d5206', mark: '#a61f16', trim: 0x8e1b14, seep: 0xffa51e, glow: 0xff5410, eye: [2.6, 0.8, 0.15] },
  moon: { cloth: '#3f86c9', shade: '#143a66', mark: '#e6c23a', trim: 0x1d4f86, seep: 0x4aa0ff, glow: 0x1090ff, eye: [0.3, 1.2, 2.8] },
} as const;

/** Kain jubah: lipatan, tepi gelap, lambang mata, dan ujung sobek. */
function capeMap({ cloth, shade, mark }: (typeof LOOKS)[Crest]) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const g = canvas.getContext('2d')!;
  g.beginPath();
  g.moveTo(0, 0);
  for (const [x, y] of [[470, 0], [505, 28], [452, 74], [488, 112], [430, 150], [500, 196], [448, 232], [478, 276], [420, 306], [496, 356], [440, 384]]) g.lineTo(x, y);
  g.lineTo(0, 384);
  g.clip();
  const base = g.createLinearGradient(0, 0, 512, 0);
  base.addColorStop(0, shade);
  base.addColorStop(0.3, cloth);
  base.addColorStop(1, cloth);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 384);
  // Lipatan kain mengipas dari bahu.
  for (let i = 0; i < 26; i++) {
    const y = (i / 25) * 384;
    g.strokeStyle = i % 2 ? '#00000026' : '#ffffff1c';
    g.lineWidth = 3 + ((i * 7) % 9);
    g.beginPath();
    g.moveTo(0, lerp(192, y, 0.5));
    g.quadraticCurveTo(220, lerp(192, y, 0.8) + ((i * 13) % 17) - 8, 512, y);
    g.stroke();
  }
  // Lambang: mata yang terbakar di ujungnya.
  g.fillStyle = mark;
  g.beginPath();
  g.moveTo(205, 196);
  g.bezierCurveTo(250, 112, 330, 116, 392, 176);
  g.lineTo(366, 190);
  g.lineTo(404, 214);
  g.bezierCurveTo(330, 272, 250, 274, 205, 196);
  g.fill();
  g.fillStyle = cloth;
  g.beginPath();
  g.ellipse(300, 194, 42, 36, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = mark;
  g.beginPath();
  g.ellipse(300, 194, 12, 32, 0.15, 0, Math.PI * 2);
  g.fill();
  // Jelaga di ujung.
  const soot = g.createLinearGradient(330, 0, 512, 0);
  soot.addColorStop(0, '#1a0a0000');
  soot.addColorStop(1, '#1a0a00c0');
  g.fillStyle = soot;
  g.fillRect(0, 0, 512, 384);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function riderPalette(crest: Crest) {
  const look = LOOKS[crest];
  return {
    eyeGlow: look.eye,
    coat: worn(paint(0xffffff, 0.72, { vertexColors: true, emissive: 0x0a0a0c })),
    hair: paint(0x0d0c10, 0.62, { side: THREE.DoubleSide, emissive: 0x040406 }),
    bone: worn(paint(0xd2c7ab, 0.6, { emissive: 0x120f08 })),
    plate: worn(paint(0x666c80, 0.34, { metalness: 0.62, side: THREE.DoubleSide, emissive: 0x10131c })),
    dark: paint(0x2b2c38, 0.85, { side: THREE.DoubleSide, emissive: 0x08090e }),
    gold: worn(paint(0xe2ae2c, 0.3, { metalness: 0.75, side: THREE.DoubleSide, emissive: 0x3a2500 })),
    trim: translucent(paint(look.trim, 0.85, { side: THREE.DoubleSide, emissive: 0x100303 }), look.seep, 0.05),
    face: paint(0xf2ece0, 0.34, { emissive: 0x1d1a15 }),
    ink: new THREE.MeshBasicMaterial({ color: 0x0b090b }),
    eye: new THREE.MeshBasicMaterial({ color: new THREE.Color(...look.eye), toneMapped: false }),
    blade: paint(0x23242e, 0.22, { flatShading: true, metalness: 0.85, emissive: 0x0a0a12 }),
    ember: paint(0x2a0d04, 0.5, { emissive: look.glow, emissiveIntensity: 0.9 }),
    cape: translucent(paint(0xffffff, 0.88, { map: capeMap(look), alphaTest: 0.5, side: THREE.DoubleSide, emissive: 0x140d02 }), look.seep, 0.1),
  };
}
export type RiderPalette = ReturnType<typeof riderPalette>;

export function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
export function joint(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}
const ball = (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
const torus = (r: number, tube: number, arc = Math.PI * 2) => new THREE.TorusGeometry(r, tube, 8, 24, arc);
/** Duri atau tanduk yang melengkung ke depan. */
const horn = (length: number, r: number, curl: number) =>
  loft([[0, 0, 0, r, r, r], [0, length * 0.4, curl * 0.15, r * 0.75, r * 0.75, r * 0.75], [0, length * 0.75, curl * 0.5, r * 0.4, r * 0.4, r * 0.4], [0, length, curl, 0.002, 0.002, 0.002]], 9, 8, FRONT);

const PALE = new THREE.Color(0xd6cfbf);
const BLACK = new THREE.Color(0x0e0d11);
const tone = new THREE.Color();
/** Belang hitam di atas putih. `bias` lebih besar = lebih hitam. */
export function patches(seed: number, bias: (x: number, y: number, z: number) => number) {
  return (x: number, y: number, z: number) => {
    const n = fbm(2 + seed + z * 0.32 + x * 0.12, 2 + seed + y * 0.34 + x * 0.2, 3, 2) + bias(x, y, z);
    const k = Math.min(1, Math.max(0, (n - 0.55) * 30));
    // Perut dan lipatan sedikit lebih gelap, jadi volumenya kebaca.
    return tone.copy(PALE).lerp(BLACK, k).multiplyScalar(0.86 + Math.min(0.2, Math.max(-0.2, y * 0.5)));
  };
}

export const TORSO: Slice[] = [
  [0, 0.1, -0.84, 0.03, 0.04, 0.05], [0, 0.1, -0.76, 0.15, 0.13, 0.17], [0, 0.07, -0.58, 0.255, 0.225, 0.26],
  [0, 0.05, -0.36, 0.265, 0.235, 0.25], [0, 0.02, -0.1, 0.25, 0.21, 0.28], [0, 0.0, 0.14, 0.262, 0.235, 0.31],
  [0, 0.03, 0.36, 0.25, 0.28, 0.3], [0, 0.06, 0.55, 0.2, 0.25, 0.25], [0, 0.07, 0.68, 0.12, 0.16, 0.17], [0, 0.07, 0.75, 0.03, 0.04, 0.05],
];

/** Panjang ruas kaki kuda: [atas, bawah], depan lalu belakang. */
export const FORE = [0.41, 0.4] as const;
export const HIND = [0.46, 0.44] as const;

export function buildHorseLeg(root: THREE.Object3D, m: RiderPalette, side: number, fore: boolean) {
  const sock = side > 0 === fore;
  const coat = patches(side * 0.3 + (fore ? 0.1 : 0.7), (_x, y) => (sock ? 0.22 : -0.02) + (sock ? 0 : Math.max(0, -y - 0.3) * 0.5));
  const upper = joint(root);
  const lower = joint(root);
  const foot = joint(root);
  const [a, b] = fore ? FORE : HIND;
  add(upper, dye(fore
    ? limb([[-0.12, 0.06, 0.1, 0.1], [0, 0.115, 0.15, 0.15], [0.14, 0.095, 0.115, 0.12], [0.28, 0.062, 0.07, 0.075], [a, 0.054, 0.06, 0.056], [a + 0.05, 0.03, 0.035, 0.035]])
    : limb([[-0.16, 0.08, 0.14, 0.12], [0, 0.145, 0.21, 0.2], [0.15, 0.12, 0.16, 0.17], [0.3, 0.075, 0.085, 0.1], [a, 0.05, 0.05, 0.072], [a + 0.05, 0.03, 0.03, 0.045]]), coat), m.coat);
  add(lower, dye(limb([[-0.05, 0.03, 0.035, 0.035], [0, 0.054, 0.056, fore ? 0.05 : 0.075], [0.1, 0.04, 0.042, 0.048], [0.27, 0.034, 0.036, 0.04], [b, 0.046, 0.046, 0.05], [b + 0.04, 0.025, 0.025, 0.03]]), coat), m.coat);
  add(foot, dye(limb([[-0.03, 0.03, 0.03, 0.03], [0.01, 0.045, 0.045, 0.05], [0.07, 0.04, 0.042, 0.042, 0.03]]), coat), m.coat);
  add(foot, limb([[0.045, 0.045, 0.045, 0.045, 0.03], [0.06, 0.055, 0.058, 0.052, 0.035], [0.125, 0.074, 0.085, 0.066, 0.05], [0.128, 0.01, 0.01, 0.01, 0.05]]), m.bone);
  // Bulu panjang di atas kuku.
  for (let i = 0; i < 7; i++) {
    const angle = Math.PI * (0.55 + (i / 6) * 0.9);
    const lock = add(foot, horn(0.13 + (i % 3) * 0.02, 0.022, 0.03), m.hair, Math.cos(angle - Math.PI / 2) * 0.035, 0.03, Math.sin(angle - Math.PI / 2) * -0.03 - 0.02);
    lock.rotation.set(Math.PI - 0.35, angle, 0, 'YXZ');
  }
  return { upper, lower, foot, side, fore };
}

export function buildHorseHead(neck: THREE.Object3D, m: RiderPalette) {
  const head = joint(neck);
  const coat = patches(0.45, (_x, y, z) => (z > 0.36 ? 0.3 : -0.12) + (y > 0.05 ? 0.05 : 0));
  add(head, dye(loft([
    [0, -0.02, -0.14, 0.05, 0.06, 0.07], [0, 0, -0.06, 0.088, 0.088, 0.12], [0, 0, 0.05, 0.1, 0.092, 0.145], [0, 0, 0.17, 0.082, 0.082, 0.105],
    [0, -0.005, 0.3, 0.058, 0.064, 0.062], [0, -0.012, 0.41, 0.056, 0.056, 0.052], [0, -0.02, 0.475, 0.048, 0.044, 0.042], [0, -0.022, 0.5, 0.01, 0.01, 0.01],
  ], 24, 16), coat), m.coat);
  const jaw = joint(head, 0, -0.07, 0.08);
  add(jaw, dye(loft([[0, 0, -0.02, 0.05, 0.03, 0.04], [0, -0.01, 0.12, 0.046, 0.025, 0.032], [0, 0.006, 0.28, 0.036, 0.02, 0.026], [0, 0.014, 0.37, 0.034, 0.018, 0.022], [0, 0.014, 0.385, 0.008, 0.005, 0.005]], 14, 12), coat), m.coat);
  // Topeng tulang dari dahi sampai hidung, seperti corak di gambarnya.
  add(head, loft([
    [0, 0.03, -0.09, 0.03, 0.07, 0.01], [0, 0.03, -0.03, 0.075, 0.082, 0.01], [0, 0.03, 0.07, 0.082, 0.08, 0.01], [0, 0.03, 0.18, 0.058, 0.066, 0.01],
    [0, 0.02, 0.3, 0.04, 0.054, 0.01], [0, 0.01, 0.39, 0.03, 0.05, 0.01], [0, 0.0, 0.43, 0.004, 0.04, 0.01],
  ], 20, 14), m.bone);
  const spike = add(head, horn(0.2, 0.026, 0.05), m.bone, 0, 0.1, 0.03);
  spike.rotation.x = 0.55;
  for (const s of [-1, 1]) {
    add(head, ball(0.036, 12, 8), m.ink, s * 0.078, 0.032, 0.075).scale.set(0.55, 0.8, 1.15);
    add(head, ball(0.019, 10, 8), m.eye, s * 0.093, 0.032, 0.08).castShadow = false;
    add(head, ball(0.014, 8, 6), m.ink, s * 0.04, -0.005, 0.462).scale.set(0.7, 1, 1.4);
    // Rahang dan pipi yang menonjol.
    add(head, dye(ball(0.075, 14, 10), coat), m.coat, s * 0.045, -0.055, 0.03).scale.set(0.7, 1.05, 1.1);
    const ring = add(head, torus(0.02, 0.005), m.gold, s * 0.062, -0.045, 0.4);
    ring.rotation.y = Math.PI / 2;
  }
  for (const [z, r, tip] of [[0.33, 0.069, 0], [0.0, 0.118, -0.15]]) {
    const strap = add(head, torus(r, 0.008), m.dark, 0, -0.01 - (z ? 0 : 0.022), z);
    strap.scale.set(0.92, 1.06, 1.6);
    strap.rotation.x = tip;
  }
  const ears = [-1, 1].map((s) => {
    const ear = joint(head, s * 0.052, 0.085, -0.05);
    add(ear, dye(limb([[0, 0.022, 0.018, 0.018], [-0.05, 0.03, 0.014, 0.022], [-0.11, 0.018, 0.008, 0.014], [-0.15, 0.002, 0.002, 0.002]], 10), () => tone.copy(BLACK)), m.coat);
    return ear;
  });
  // Jambul di antara telinga.
  for (let i = 0; i < 6; i++) {
    const lock = add(head, horn(0.17 + (i % 3) * 0.035, 0.02, 0.05), m.hair, (i - 2.5) * 0.014, 0.1, -0.05 + (i % 2) * 0.02);
    lock.rotation.set(1.5 + (i % 3) * 0.16, 0, (i - 2.5) * 0.16);
  }
  return { head, jaw, ears };
}

export function buildSaddle(body: THREE.Object3D, m: RiderPalette) {
  const saddle = joint(body, 0, 0.245, -0.08);
  add(saddle, loft([[0, 0.05, -0.27, 0.11, 0.1, 0.03], [0, 0.0, -0.22, 0.17, 0.07, 0.05], [0, -0.02, -0.08, 0.17, 0.04, 0.06], [0, -0.01, 0.1, 0.14, 0.05, 0.06], [0, 0.03, 0.2, 0.08, 0.1, 0.05], [0, 0.07, 0.23, 0.03, 0.05, 0.02]], 20, 16), m.dark);
  const rim = add(saddle, torus(0.115, 0.012, Math.PI), m.gold, 0, 0.055, -0.265);
  rim.rotation.x = -0.25;
  return saddle;
}

/** Wajah bulat porselen: satu mata menyipit, satu lurus, senyumnya miring. */
function buildFace(head: THREE.Object3D, m: RiderPalette) {
  const R = 0.172;
  const skull = add(head, ball(R, 28, 22), m.face);
  skull.scale.set(0.95, 1.06, 0.97);
  const nose = add(head, loft([[0, 0.055, 0.155, 0.006, 0.006, 0.01], [0, 0.01, 0.17, 0.014, 0.014, 0.014], [0, -0.018, 0.166, 0.012, 0.01, 0.01]], 9, 8, FRONT), m.face);
  nose.castShadow = false;
  const stroke = (points: [number, number][], r: number, material: THREE.Material) => {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => {
      const z = Math.sqrt(Math.max(0, 1 - (x / 0.95) ** 2 - (y / 1.06) ** 2));
      return new THREE.Vector3(x * R, y * R, z * R * 0.97).multiplyScalar(1.005);
    }));
    const mesh = add(head, new THREE.TubeGeometry(curve, 16, r, 6), material);
    mesh.castShadow = false;
  };
  stroke([[-0.58, 0.2], [-0.38, 0.27], [-0.16, 0.16]], 0.0105, m.ink);
  stroke([[-0.48, 0.19], [-0.36, 0.215], [-0.26, 0.17]], 0.006, m.eye);
  stroke([[0.17, 0.17], [0.38, 0.2], [0.6, 0.27]], 0.0095, m.ink);
  stroke([[-0.6, 0.44], [-0.38, 0.47], [-0.16, 0.34]], 0.006, m.ink);
  stroke([[0.16, 0.38], [0.4, 0.53], [0.62, 0.5]], 0.006, m.ink);
  stroke([[-0.34, -0.36], [-0.08, -0.5], [0.24, -0.43], [0.47, -0.22]], 0.0075, m.ink);
  stroke([[0.45, -0.28], [0.5, -0.2], [0.49, -0.12]], 0.0055, m.ink);
}

/** Mahkota tinggi yang pucuknya tak sama, duduknya miring. */
function buildCrown(head: THREE.Object3D, m: RiderPalette) {
  const crown = joint(head, 0.012, 0.115, -0.012);
  crown.rotation.set(-0.1, 0.25, -0.13);
  const sides = 60;
  const heights = [0.27, 0.15, 0.2, 0.14, 0.19, 0.15];
  const band = (r: number, scale: number) => {
    const geometry = new THREE.CylinderGeometry(r * 1.2, r, 1, sides, 4, true);
    const { position } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const at = ((Math.atan2(position.getX(i), position.getZ(i)) / (Math.PI * 2) + 1) % 1) * heights.length;
      const spike = 1 - Math.abs((at + 0.5) % 1 - 0.5) * 2;
      const tall = 0.075 + heights[Math.floor(at + 0.5) % heights.length] * spike ** 1.35;
      position.setY(i, (position.getY(i) + 0.5) * tall * scale);
    }
    geometry.computeVertexNormals();
    return geometry;
  };
  add(crown, band(0.158, 1), m.gold);
  add(crown, band(0.15, 0.97), m.gold);
  for (const [y, r] of [[0.01, 0.159], [0.055, 0.165]]) add(crown, torus(r, 0.008), m.gold, 0, y, 0).rotation.x = Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add(crown, new THREE.OctahedronGeometry(i ? 0.015 : 0.024), i % 2 ? m.ember : m.trim, Math.sin(a) * 0.166, 0.034 + (i ? 0 : 0.035), Math.cos(a) * 0.166).castShadow = false;
  }
}

export function buildKing(body: THREE.Object3D, m: RiderPalette) {
  const pelvis = joint(body, 0, 0.36, -0.08);
  add(pelvis, loft([[0, -0.07, 0, 0.1, 0.09, 0.1], [0, -0.01, 0, 0.155, 0.125, 0.135], [0, 0.08, 0, 0.13, 0.1, 0.105], [0, 0.13, 0, 0.1, 0.08, 0.08]], 12, 18, FRONT), m.dark);
  add(pelvis, torus(0.128, 0.018), m.gold, 0, 0.085, 0).rotation.x = Math.PI / 2;
  // Ekor mantel: terbelah, jatuh di kedua sisi pelana.
  const skirts = [-1, 1].map((s) => {
    const skirt = joint(pelvis, s * 0.11, 0.05, -0.02);
    for (const [i, [spread, length, turn]] of [[0.17, 0.5, -0.5], [0.15, 0.58, 0.05], [0.13, 0.46, 0.55]].entries()) {
      const flap = add(skirt, loft([[0, 0, 0, 0.012, 0.07, 0.07], [s * 0.1, -length * 0.35, 0, 0.012, spread * 0.7, spread * 0.7], [s * 0.15, -length * 0.8, 0, 0.01, spread, spread * 0.9], [s * 0.16, -length, 0.04, 0.003, 0.02, 0.03]], 12, 10, FRONT), i === 1 ? m.plate : m.dark);
      flap.rotation.y = turn * s * -0.6;
      flap.position.z = turn * -0.14;
    }
    return skirt;
  });

  const waist = joint(pelvis, 0, 0.1, 0);
  add(waist, loft([[0, -0.04, 0, 0.1, 0.085, 0.085], [0, 0.04, 0.006, 0.112, 0.092, 0.09], [0, 0.13, 0.01, 0.135, 0.11, 0.1], [0, 0.18, 0.005, 0.11, 0.09, 0.09]], 12, 18, FRONT), m.dark);
  const sash = add(waist, torus(0.125, 0.03), m.trim, 0, 0.0, 0);
  sash.rotation.set(Math.PI / 2, 0.22, 0);
  sash.scale.z = 1.5;
  const chest = joint(waist, 0, 0.14, 0);
  add(chest, loft([
    [0, -0.06, 0.0, 0.11, 0.09, 0.09], [0, 0.0, 0.01, 0.145, 0.12, 0.11], [0, 0.11, 0.02, 0.18, 0.15, 0.13], [0, 0.22, 0.01, 0.195, 0.14, 0.135],
    [0, 0.31, -0.005, 0.165, 0.1, 0.115], [0, 0.37, -0.01, 0.085, 0.07, 0.08], [0, 0.42, 0, 0.062, 0.06, 0.06],
  ], 24, 20, FRONT), m.plate);
  for (const s of [-1, 1]) {
    // Lempeng dada, tepinya emas.
    const pec = add(chest, ball(0.098, 16, 12), m.plate, s * 0.078, 0.18, 0.085);
    pec.scale.set(1, 0.9, 0.75);
    const edge = add(chest, torus(0.1, 0.007, Math.PI * 0.9), m.gold, s * 0.076, 0.175, 0.1);
    edge.rotation.set(0.25, s * 0.3, Math.PI * (s > 0 ? 1.15 : 0.95));
  }
  add(chest, new THREE.OctahedronGeometry(0.036), m.ember, 0, 0.17, 0.172).scale.set(0.8, 1.3, 0.5);
  const belt = add(chest, torus(0.2, 0.014), m.trim, 0, 0.13, 0.01);
  belt.rotation.set(Math.PI / 2, 0.75, 0);
  belt.scale.set(1.02, 0.82, 1.6);
  // Kerah bulu: gumpalan acak, lebih tebal di bahu kiri.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const tuft = add(chest, horn(0.1 + ((i * 5) % 7) * 0.007 + (Math.sin(a) > 0.3 ? 0.03 : 0), 0.036, 0.03), m.hair, Math.sin(a) * 0.12, 0.34, Math.cos(a) * 0.085 - 0.01);
    tuft.rotation.set(1.75 + ((i * 3) % 5) * 0.09, a, 0, 'YXZ');
  }

  const arms = [-1, 1].map((side) => {
    const upper = joint(chest);
    const lower = joint(chest);
    const hand = joint(chest);
    add(upper, limb([[-0.03, 0.03, 0.04, 0.04], [0, 0.068, 0.07, 0.07], [0.1, 0.06, 0.066, 0.06], [0.2, 0.046, 0.048, 0.05], [0.28, 0.046, 0.046, 0.05], [0.31, 0.02, 0.02, 0.025]]), m.dark);
    add(lower, limb([[-0.03, 0.02, 0.025, 0.025], [0, 0.046, 0.046, 0.05], [0.08, 0.056, 0.056, 0.056], [0.2, 0.04, 0.042, 0.04], [0.255, 0.048, 0.05, 0.048], [0.27, 0.02, 0.02, 0.02]]), m.plate);
    add(lower, torus(0.05, 0.008), m.gold, 0, -0.25, 0).rotation.x = Math.PI / 2;
    add(lower, horn(0.13, 0.026, -0.06), m.gold, 0, 0.0, -0.045).rotation.x = -2.2;
    const palm = add(hand, ball(0.045, 12, 10), m.dark);
    palm.scale.set(0.8, 1.05, 1.1);
    for (let i = 0; i < 4; i++) {
      const finger = add(hand, torus(0.026, 0.0115, Math.PI * 1.25), m.dark, side * -0.006, 0, -0.033 + i * 0.022);
      finger.rotation.z = side < 0 ? -0.6 : Math.PI * 0.95;
    }
    // Pelindung bahu: kanan besar berduri, kiri kecil dan tertutup bulu.
    const guard = joint(chest, side * 0.205, 0.3, 0);
    const layers = side < 0 ? 3 : 2;
    for (let i = 0; i < layers; i++) {
      const size = (side < 0 ? 0.125 : 0.1) - i * 0.012;
      const shell = add(guard, new THREE.SphereGeometry(size, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.46), m.plate, side * i * 0.028, -i * 0.048 + 0.01, 0);
      shell.rotation.z = -side * (0.42 + i * 0.22);
      const lip = add(guard, torus(size * 0.985, 0.006), m.gold, shell.position.x + side * 0.006, shell.position.y + size * 0.115, 0);
      lip.rotation.set(Math.PI / 2, side * (0.42 + i * 0.22), 0);
    }
    if (side < 0) for (const [x, z, length] of [[-0.03, 0.03, 0.17], [-0.06, -0.035, 0.13]]) {
      const thorn = add(guard, horn(length, 0.024, 0.02), m.gold, x, 0.085, z);
      thorn.rotation.z = 0.55;
    }
    return { side, upper, lower, hand, guard };
  });

  const legs = [-1, 1].map((side) => {
    const thigh = joint(body);
    const shin = joint(body);
    const boot = joint(body);
    add(thigh, limb([[-0.03, 0.05, 0.06, 0.06], [0.02, 0.088, 0.098, 0.1], [0.18, 0.078, 0.088, 0.086], [0.34, 0.054, 0.06, 0.056], [0.4, 0.05, 0.056, 0.05], [0.43, 0.02, 0.02, 0.02]]), m.dark);
    add(shin, limb([[-0.03, 0.03, 0.03, 0.03], [0.01, 0.056, 0.064, 0.05], [0.12, 0.056, 0.056, 0.07], [0.3, 0.042, 0.044, 0.046], [0.4, 0.044, 0.046, 0.05], [0.42, 0.02, 0.02, 0.02]]), m.plate);
    const knee = add(shin, ball(0.056, 14, 10), m.gold, 0, 0.0, 0.03);
    knee.scale.set(0.95, 1.1, 0.7);
    add(boot, loft([[0, 0.01, -0.07, 0.03, 0.04, 0.03], [0, 0, -0.02, 0.046, 0.05, 0.035], [0, -0.01, 0.08, 0.044, 0.03, 0.026], [0, -0.014, 0.16, 0.024, 0.016, 0.014], [0, -0.008, 0.2, 0.003, 0.003, 0.003]], 14, 12), m.plate);
    const iron = add(boot, torus(0.07, 0.009, Math.PI), m.gold, 0, -0.03, 0.03);
    iron.scale.y = 1.5;
    add(boot, loft([[-0.075, -0.035, 0.03, 0.03, 0.006, 0.006], [0.075, -0.035, 0.03, 0.03, 0.006, 0.006]], 4, 8), m.gold);
    return { side, thigh, shin, boot };
  });

  const neck = joint(chest, 0, 0.37, 0);
  add(neck, limb([[-0.1, 0.05, 0.05, 0.055], [0.04, 0.062, 0.06, 0.066]]), m.dark);
  const head = joint(neck, 0, 0.2, 0.02);
  buildFace(head, m);
  buildCrown(head, m);
  // Tudung hitam di belakang wajah, dan rambut yang lolos dari bawah mahkota.
  const hood = add(head, new THREE.SphereGeometry(0.188, 26, 16, Math.PI / 2 + 1.35, Math.PI * 2 - 2.7, 0.25, 2.3), m.dark, 0, -0.002, -0.008);
  hood.scale.set(0.97, 1.08, 1.02);
  const locks = [[-0.16, 0.02, -0.03, 0.2], [0.165, 0.03, -0.02, 0.25], [0.13, -0.02, -0.11, 0.2], [-0.05, -0.02, -0.17, 0.24], [0.07, -0.02, -0.165, 0.21]].map(([x, y, z, length]) => {
    const lock = joint(head, x, y, z);
    add(lock, horn(length, 0.02, 0.05), m.hair).rotation.x = Math.PI;
    return lock;
  });
  return { pelvis, skirts, waist, chest, arms, legs, neck, head, locks };
}

export function buildKingSword(hand: THREE.Object3D, m: RiderPalette) {
  const sword = joint(hand);
  add(sword, loft([[0, 0, -0.14, 0.017, 0.017, 0.017], [0, 0, -0.03, 0.014, 0.014, 0.014], [0, 0, 0.09, 0.017, 0.017, 0.017]], 8, 10), m.trim);
  add(sword, new THREE.OctahedronGeometry(0.036), m.ember, 0, 0, -0.17);
  // Gagang bersayap berduri, seperti siluet di gambarnya.
  for (const s of [-1, 1]) {
    for (const [length, turn, z] of [[0.24, 1.25, 0.1], [0.15, 0.75, 0.14]]) {
      const wing = add(sword, horn(length, 0.026, 0.07), m.gold, 0, s * 0.01, z);
      wing.rotation.set(s > 0 ? Math.PI / 2 - turn : Math.PI / 2 + turn, 0, 0);
    }
  }
  const blade = add(sword, loft([
    [0, 0, 0.1, 0.018, 0.05, 0.05], [0, 0, 0.2, 0.017, 0.044, 0.05], [0, 0.005, 0.5, 0.016, 0.05, 0.05], [0, 0.0, 0.85, 0.015, 0.056, 0.064],
    [0, 0.004, 1.12, 0.012, 0.05, 0.072], [0, 0.03, 1.32, 0.007, 0.02, 0.05], [0, 0.05, 1.42, 0.002, 0.002, 0.002],
  ], 26, 4), m.blade);
  // Urat bara di tengah bilah; menyala saat skill.
  for (const s of [-1, 1]) {
    const vein = new THREE.CatmullRomCurve3([[0.16, 0], [0.34, 0.012], [0.52, -0.01], [0.74, 0.012], [0.95, -0.006], [1.18, 0.01]].map(([z, y]) => new THREE.Vector3(s * 0.0145, y, z)));
    add(sword, new THREE.TubeGeometry(vein, 20, 0.0055, 5), m.ember).castShadow = false;
  }
  return { sword, blade };
}
