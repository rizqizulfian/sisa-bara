// Badan, wajah, pedang, dan perisai si pengembara. Cuma bentuk dan warna; geraknya di hero.ts.
// Arah: +z = depan, -x = tangan kanan (pedang), +x = tangan kiri (perisai).
import * as THREE from 'three';
import { lerp } from './hero-math.ts';
import { translucent } from './light.ts';

type Triple = [x: number, y: number, z: number];
type Palette = ReturnType<typeof palette>;

export const paint = (color: number, roughness = 0.75, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

// Noda jelaga dan gores: noise di ruang sendi, jadi tetap nempel saat badannya bergerak.
const GRIME = `
  float grimeHash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float grime(vec3 p) {
    vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(grimeHash(i), grimeHash(i + vec3(1, 0, 0)), f.x), mix(grimeHash(i + vec3(0, 1, 0)), grimeHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(grimeHash(i + vec3(0, 0, 1)), grimeHash(i + vec3(1, 0, 1)), f.x), mix(grimeHash(i + vec3(0, 1, 1)), grimeHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;
export function worn(material: THREE.MeshStandardMaterial) {
  // Goresan cuma ada di logam; kain dan kulit cukup bernoda.
  const shine = material.metalness > 0.5 ? 0.6 : 0;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSpot;\n${GRIME}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float stain = grime(vSpot * 11.0) * 0.6 + grime(vSpot * 29.0 + 7.0) * 0.4;
        float scratch = smoothstep(0.7, 0.86, grime(vec3(vSpot.x + vSpot.y * 0.6, vSpot.y - vSpot.x * 0.4, vSpot.z) * vec3(260.0, 24.0, 150.0) + 3.0));
        diffuseColor.rgb *= mix(0.42, 1.18, smoothstep(0.25, 0.7, stain));
        diffuseColor.rgb += scratch * diffuseColor.rgb * ${shine.toFixed(1)};`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (0.5 - stain) * 0.5, 0.15, 1.0);');
  };
  material.customProgramCacheKey = () => `worn${shine}`;
  return material;
}

/** `ember` = si Pengembara yang biasa, `frost` = Pemain 2. */
export type Livery = 'ember' | 'frost';

const DYES = {
  ember: {
    mantle: [0x5a2627, 0x0e0404, 0x9a3424], scarf: [0x6b2219, 0x1a0503, 0xa03822], cape: [0x64282a, 0x1c0708, 0x9a3424],
    emblem: [0x8a4526, 0x1c0702], glow: [0xc2481a, 0xff5410], eye: [1.5, 0.5, 0.13], light: 0xff8a3c,
  },
  frost: {
    mantle: [0x1f4468, 0x040a12, 0x2a6aa8], scarf: [0x1c5480, 0x03101c, 0x2f7ab8], cape: [0x1f4a74, 0x061220, 0x2a6aa8],
    emblem: [0x2f6f9c, 0x021220], glow: [0x1a7cc2, 0x1090ff], eye: [0.2, 0.75, 1.6], light: 0x4aa8ff,
  },
} as const;

export function palette(livery: Livery) {
  const { mantle, scarf, cape, emblem, glow, eye, light } = DYES[livery];
  return {
    eyeGlow: eye,
    light,
    // Dua sisi: lempengnya terbuka, bagian dalamnya kadang kelihatan.
    steel: worn(paint(0xa3a9b3, 0.4, { side: THREE.DoubleSide, metalness: 0.55, emissive: 0x141920, flatShading: true })),
    steelDark: worn(paint(0x5f646e, 0.48, { metalness: 0.55, emissive: 0x0d1015, flatShading: true })),
    bronze: worn(paint(0x7d6340, 0.5, { metalness: 0.6, emissive: 0x0f0904 })),
    mail: worn(paint(0x33363d, 0.7, { metalness: 0.35, emissive: 0x07080a })),
    cloth: worn(paint(0x2b2d33, 0.95, { side: THREE.DoubleSide, emissive: 0x07080a })),
    leather: worn(paint(0x46331f, 0.75)),
    leatherDark: worn(paint(0x261b14, 0.8)),
    mantle: translucent(worn(paint(mantle[0], 0.95, { side: THREE.DoubleSide, emissive: mantle[1], flatShading: true })), mantle[2], 0.07),
    scarf: translucent(paint(scarf[0], 0.9, { side: THREE.DoubleSide, emissive: scarf[1] }), scarf[2], 0.09),
    cape: translucent(paint(cape[0], 0.95, { side: THREE.DoubleSide, emissive: cape[1] }), cape[2], 0.08),
    field: worn(paint(0x23262d, 0.7, { metalness: 0.25 })),
    emblem: worn(paint(emblem[0], 0.75, { emissive: emblem[1] })),
    blade: paint(0xaeb5c2, 0.28, { metalness: 0.75, emissive: 0x10151e }),
    ember: paint(glow[0], 0.5, { emissive: glow[1], emissiveIntensity: 0.9 }),
    hollow: new THREE.MeshBasicMaterial({ color: 0x050406 }),
    eye: new THREE.MeshBasicMaterial({ color: 0xff8a3a, toneMapped: false }),
  };
}

function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

export function group(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  node.rotation.order = 'YXZ';
  parent.add(node);
  return node;
}

const ball = (r: number, w = 18, h = 14) => new THREE.SphereGeometry(r, w, h);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const tube = (top: number, bottom: number, height: number, sides = 14, open = false) =>
  new THREE.CylinderGeometry(top, bottom, height, sides, 1, open);
const lathe = (points: number[][], sides = 20) =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides);

/** Ruas tungkai: menggantung ke -y dari sendinya, ujungnya membulat. */
function segment(parent: THREE.Object3D, top: number, bottom: number, length: number, mat: THREE.Material) {
  const node = group(parent);
  add(node, tube(top, bottom, length), mat, 0, -length / 2, 0);
  add(node, ball(top, 12, 10), mat);
  add(node, ball(bottom, 12, 10), mat, 0, -length, 0);
  return node;
}

/** Lempeng melengkung di depan wajah atau dada, dengan rusuk menonjol di tengah. */
function prow(top: number, bottom: number, height: number, sweep: number, ridge: number, sides = 10) {
  const geo = new THREE.CylinderGeometry(top, bottom, height, sides, 2, true, -sweep / 2, sweep);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const middle = Math.max(0, 1 - Math.abs(pos.getX(i)) / (top * 0.95));
    pos.setZ(i, pos.getZ(i) + ridge * middle);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Kain dengan ujung sobek tak rata. Menggantung ke -y. */
function rag(width: number, flare: number, length: number, seed: number) {
  const shape = new THREE.Shape();
  const teeth = 7;
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  for (let i = 0; i <= teeth; i++) {
    const torn = Math.abs(Math.sin(i * 2.3 + seed) * 0.6 + Math.sin(i * 5.1 + seed * 2) * 0.4);
    shape.lineTo(lerp(width * flare, -width * flare, i / teeth) / 2, -length * (1 - 0.3 * torn));
  }
  return new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false });
}

/** Retakan menyala: potongan tipis zig-zag. */
function crack(parent: THREE.Object3D, points: Triple[], mat: THREE.Material, width: number) {
  for (let i = 0; i + 1 < points.length; i++) {
    const from = new THREE.Vector3(...points[i]);
    const dir = new THREE.Vector3(...points[i + 1]).sub(from);
    const piece = add(parent, box(width * (1 - i * 0.18), dir.length() + width * 0.4, 0.012), mat);
    piece.position.copy(from).addScaledVector(dir, 0.5);
    piece.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  }
}

export function buildHead(neck: THREE.Object3D, m: Palette) {
  const head = group(neck, 0, 0.165, 0.012);
  const skull = add(head, lathe([[0.112, -0.12], [0.127, -0.03], [0.131, 0.05], [0.117, 0.12], [0.075, 0.172], [0.001, 0.2]], 12), m.steelDark);
  skull.scale.z = 1.14;
  // Celah mata: gelap di balik dua lempeng, cuma ada sisa bara di dalamnya.
  add(head, prow(0.136, 0.136, 0.09, 2.5, 0.014), m.hollow, 0, 0.03, 0.012);
  const brow = add(head, prow(0.133, 0.147, 0.075, 2.9, 0.03), m.steel, 0, 0.076, 0.016);
  brow.rotation.x = -0.1;
  const visor = add(head, prow(0.147, 0.105, 0.155, 2.7, 0.052), m.steel, 0, -0.058, 0.014);
  visor.rotation.x = 0.06;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const vent = add(head, box(0.005, 0.03, 0.01), m.hollow, s * (0.036 + i * 0.019), -0.075 - i * 0.004, 0.181 - i * 0.017);
      vent.rotation.y = s * 0.7;
    }
    add(head, tube(0.024, 0.028, 0.02, 8), m.bronze, s * 0.142, 0.035, 0.008).rotation.z = Math.PI / 2;
  }
  const eyes = [-1, 1].map((s) => {
    const eye = add(head, box(0.028, 0.0055, 0.006), m.eye, s * 0.041, 0.028, 0.156);
    eye.rotation.set(0, s * 0.38, s * 0.16);
    eye.castShadow = false;
    return eye;
  });
  // Rusuk tengah dari dahi ke tengkuk.
  const crest = add(head, new THREE.TorusGeometry(0.146, 0.013, 5, 14, Math.PI * 0.8), m.steel, 0, 0.042, 0);
  crest.rotation.set(0, Math.PI / 2, 0);
  crest.geometry.rotateZ(Math.PI * 0.1);
  crest.scale.set(1.05, 1.06, 1);
  // Tirai rantai di tengkuk.
  const curtain = add(head, tube(0.128, 0.165, 0.13, 14, true), m.mail, 0, -0.13, -0.012);
  curtain.scale.z = 1.05;
  return { head, eyes };
}

export function buildTorso(chest: THREE.Object3D, m: Palette) {
  add(chest, lathe([[0.001, -0.02], [0.165, 0], [0.155, 0.12], [0.2, 0.34], [0.215, 0.46], [0.15, 0.55], [0.07, 0.59]], 16), m.mail).scale.z = 0.72;
  const cuirass = lathe([[0.168, 0.1], [0.186, 0.2], [0.228, 0.33], [0.238, 0.42], [0.205, 0.5], [0.13, 0.55]], 14);
  const pos = cuirass.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) > 0) pos.setZ(i, pos.getZ(i) + 0.05 * Math.max(0, 1 - Math.abs(pos.getX(i)) / 0.15));
  }
  cuirass.computeVertexNormals();
  add(chest, cuirass, m.steel).scale.z = 0.78;
  // Lempeng pinggang bersusun.
  for (const [i, y] of [0.075, 0.02].entries()) {
    add(chest, lathe([[0.19 + i * 0.012, y - 0.035], [0.172 + i * 0.012, y + 0.04]], 14), i ? m.steelDark : m.steel).scale.z = 0.8;
  }
  // Bara terakhir merembes lewat retakan di dada kiri.
  crack(chest, [[0.055, 0.45, 0.192], [0.075, 0.4, 0.196], [0.052, 0.35, 0.196], [0.082, 0.29, 0.172]], m.ember, 0.011);
  crack(chest, [[0.075, 0.4, 0.196], [0.115, 0.375, 0.176]], m.ember, 0.008);
  for (const z of [0.205, -0.19]) add(chest, box(0.04, 0.52, 0.018), m.leatherDark, 0, 0.27, z).rotation.z = 0.62;

  const neck = group(chest, 0, 0.57, 0);
  add(neck, tube(0.075, 0.09, 0.12, 12), m.mail, 0, 0.03, 0);
  // Mantel sobek di bahu, lalu syal yang dililit seadanya.
  const mantle = new THREE.CylinderGeometry(0.1, 0.262, 0.17, 26, 3, true);
  const drape = mantle.attributes.position;
  for (let i = 0; i < drape.count; i++) {
    const [x, y, z] = [drape.getX(i), drape.getY(i), drape.getZ(i)];
    const a = Math.atan2(x, z);
    const low = 0.5 - y / 0.17;
    const fold = 1 + low * 0.09 * Math.sin(a * 7 + 0.6);
    const torn = low > 0.9 ? 0.045 * Math.sin(a * 5 + 1) + 0.03 * Math.sin(a * 11) : 0;
    drape.setXYZ(i, x * fold, y + 0.03 * Math.sin(low * Math.PI) - torn, z * fold * 0.82);
  }
  mantle.computeVertexNormals();
  add(chest, mantle, m.mantle, 0, 0.545, -0.008);
  for (const [r, t, y, tilt] of [[0.112, 0.036, 0.0, 0.2], [0.104, 0.028, 0.045, -0.12]]) {
    const wrap = add(chest, new THREE.TorusGeometry(r, t, 6, 13), m.scarf, 0, 0.605 + y, 0.004);
    wrap.rotation.set(Math.PI / 2 + tilt, 0.08, 0);
  }
  return { neck };
}

export function buildHips(hips: THREE.Object3D, m: Palette) {
  add(hips, tube(0.17, 0.176, 0.07, 16), m.leatherDark, 0, 0.01, 0).scale.z = 0.8;
  add(hips, box(0.07, 0.06, 0.02), m.bronze, 0, 0.01, 0.148);
  const flap = (angle: number, geometry: THREE.BufferGeometry, mat: THREE.Material) => {
    const pivot = group(hips, Math.sin(angle) * 0.16, 0, Math.cos(angle) * 0.125);
    pivot.rotation.y = angle;
    const hinge = group(pivot);
    add(hinge, geometry, mat);
    return { hinge, angle };
  };
  const flaps = [
    flap(0, rag(0.19, 1.15, 0.46, 1), m.cloth),
    flap(Math.PI, rag(0.24, 1.2, 0.44, 4), m.cloth),
    flap(Math.PI / 2, rag(0.17, 1.2, 0.3, 2), m.cloth),
    flap(-Math.PI / 2, rag(0.17, 1.2, 0.32, 6), m.cloth),
  ];
  // Lempeng paha menumpang di engsel samping.
  for (const { hinge } of flaps.slice(2)) {
    for (const [i, y] of [-0.045, -0.115].entries()) {
      add(hinge, prow(0.13, 0.14, 0.085, 1.35, 0.012, 6), i ? m.steelDark : m.steel, 0, y, -0.1 + i * 0.008);
    }
  }
  add(hips, box(0.08, 0.1, 0.06), m.leather, 0.15, -0.05, -0.11);
  // Lentera besi kecil, tempat bara cadangan.
  const lantern = group(hips, -0.18, -0.05, -0.1);
  add(lantern, tube(0.02, 0.024, 0.055, 6), m.ember, 0, -0.07, 0);
  for (const y of [-0.036, -0.106]) add(lantern, tube(0.026, 0.036, 0.016, 6), m.steelDark, 0, y, 0);
  for (let i = 0; i < 4; i++) add(lantern, box(0.006, 0.07, 0.006), m.steelDark, Math.sin(i * 1.571) * 0.029, -0.07, Math.cos(i * 1.571) * 0.029);
  return flaps;
}

export function buildArm(chest: THREE.Object3D, m: Palette, side: number) {
  const upper = segment(chest, 0.062, 0.05, 0.28, m.mail);
  const lower = segment(chest, 0.05, 0.036, 0.27, m.leatherDark);
  add(upper, tube(0.064, 0.058, 0.1, 9), m.steelDark, 0, -0.19, 0);
  // Pelindung siku lancip, lalu pelindung lengan bawah.
  add(lower, new THREE.OctahedronGeometry(0.068), m.steel).scale.set(0.95, 0.85, 1);
  add(lower, tube(0.062, 0.046, 0.18, 9), m.steel, 0, -0.145, 0);
  add(lower, tube(0.05, 0.066, 0.05, 9), m.steelDark, 0, -0.235, 0);
  const hand = group(chest);
  add(hand, new THREE.SphereGeometry(0.052, 8, 6), m.steelDark).scale.set(0.95, 0.95, 1.15);
  for (const x of [-0.026, 0, 0.026]) add(hand, box(0.02, 0.034, 0.05), m.steel, x, 0.034, 0.012);

  // Bahu berlapis tiga; sisi perisai lebih besar dan punya bibir tegak.
  const size = side > 0 ? 0.128 : 0.112;
  const pauldron = group(upper, side * 0.004, -0.005, 0);
  pauldron.rotation.z = side * 0.22;
  for (let i = 0; i < 3; i++) {
    const dome = new THREE.SphereGeometry(size * (1 - i * 0.075), 9, 4, 0, Math.PI * 2, 0, Math.PI * 0.46);
    add(pauldron, dome, i === 1 ? m.steelDark : m.steel, side * 0.012 * i, 0.012 - i * 0.052, 0).scale.set(1, 0.78, 1.08);
  }
  if (side > 0) {
    const lip = add(pauldron, prow(0.1, 0.088, 0.06, 2.1, 0.004, 6), m.steel, 0.01, 0.092, 0);
    lip.rotation.y = -0.9;
  }
  return { upper, lower, hand };
}

export function buildLeg(body: THREE.Object3D, m: Palette) {
  const thigh = segment(body, 0.084, 0.06, 0.4, m.mail);
  const shin = segment(body, 0.058, 0.042, 0.4, m.leatherDark);
  add(thigh, prow(0.091, 0.074, 0.2, 3.4, 0.012, 8), m.steelDark, 0, -0.24, 0);
  // Lutut lancip dan pelindung tulang kering.
  add(shin, new THREE.OctahedronGeometry(0.076), m.steel, 0, 0, 0.022).scale.set(0.85, 1, 0.85);
  add(shin, tube(0.074, 0.05, 0.27, 9), m.steel, 0, -0.2, 0.002);
  add(shin, prow(0.077, 0.052, 0.26, 1.9, 0.018, 6), m.steelDark, 0, -0.2, 0.002);
  const foot = group(body);
  const boot = new THREE.SphereGeometry(0.08, 10, 7);
  const pos = boot.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i) / 0.08;
    const taper = z > 0 ? 1 - 0.42 * z * z : 1;
    pos.setXYZ(i, pos.getX(i) * 0.82 * taper, Math.max(-0.068, pos.getY(i) * 0.95 * taper), z * (z > 0 ? 0.17 : 0.09) + 0.02);
  }
  boot.computeVertexNormals();
  add(foot, boot, m.steelDark);
  return { thigh, shin, foot };
}

export function buildSword(hand: THREE.Object3D, m: Palette) {
  const sword = group(hand);
  add(sword, tube(0.019, 0.023, 0.22, 8), m.leatherDark, 0, 0, -0.02).rotation.x = Math.PI / 2;
  add(sword, tube(0.034, 0.034, 0.026, 8), m.bronze, 0, 0, -0.142);
  // Pelindung tangan lurus, ujungnya sedikit turun ke arah bilah.
  add(sword, box(0.09, 0.036, 0.036), m.steelDark, 0, 0, 0.098);
  for (const s of [-1, 1]) add(sword, box(0.1, 0.026, 0.028), m.steelDark, s * 0.085, 0, 0.11).rotation.y = -s * 0.24;

  const shape = new THREE.Shape();
  shape.moveTo(-0.036, 0);
  shape.lineTo(-0.027, 0.74);
  shape.lineTo(0, 0.92);
  shape.lineTo(0.027, 0.74);
  shape.lineTo(0.036, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.014, bevelSegments: 1 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.003, 0.115);
  const blade = add(sword, geo, m.blade);
  // Alur bilah: hitam, dengan sisa bara tipis di dekat gagang.
  for (const y of [-0.0135, 0.0135]) {
    add(sword, box(0.016, 0.003, 0.52), m.steelDark, 0, y, 0.39);
    add(sword, box(0.006, 0.005, 0.34), m.ember, 0, y, 0.3);
  }
  return { sword, blade };
}

function heater(scale: number) {
  const s = new THREE.Shape();
  s.moveTo(-0.25 * scale, 0.27 * scale);
  s.quadraticCurveTo(0, 0.33 * scale, 0.25 * scale, 0.27 * scale);
  s.quadraticCurveTo(0.27 * scale, -0.12 * scale, 0, -0.39 * scale);
  s.quadraticCurveTo(-0.27 * scale, -0.12 * scale, -0.25 * scale, 0.27 * scale);
  return s;
}

/** Lengkungkan geometri datar mengikuti lengan. */
function curve(geometry: THREE.BufferGeometry) {
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) - pos.getX(i) ** 2 * 1.1);
  geometry.computeVertexNormals();
  return geometry;
}

/** Bentuk datar dengan titik-titik cukup rapat supaya bisa dilengkungkan. */
function plateOf(scale: number, depth: number) {
  const geo = new THREE.ExtrudeGeometry(heater(scale), { depth, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1, curveSegments: 7 });
  return curve(dice(geo, 2));
}

// Pecah segitiga besar di tengah, kalau tidak lengkungannya jadi patah.
function dice(geometry: THREE.BufferGeometry, rounds: number) {
  let points = Array.from((geometry.index ? geometry.toNonIndexed() : geometry).attributes.position.array);
  for (let r = 0; r < rounds; r++) {
    const next: number[] = [];
    for (let i = 0; i < points.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((o) => points.slice(i + o, i + o + 3));
      const mid = (p: number[], q: number[]) => p.map((v, k) => (v + q[k]) / 2);
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      next.push(...a, ...ab, ...ca, ...ab, ...b, ...bc, ...ca, ...bc, ...c, ...ab, ...bc, ...ca);
    }
    points = next;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return out;
}

export function buildShield(chest: THREE.Object3D, m: Palette) {
  const shield = group(chest);
  shield.scale.setScalar(0.88);
  add(shield, plateOf(1, 0.022), m.steel);
  add(shield, plateOf(0.84, 0.014), m.field, 0, 0, 0.024);
  // Lambang: lidah api di tengah.
  const flame = new THREE.Shape();
  flame.moveTo(0, -0.17);
  flame.bezierCurveTo(-0.13, -0.14, -0.12, 0.01, -0.055, 0.06);
  flame.bezierCurveTo(-0.055, 0.01, -0.03, 0, -0.02, 0.02);
  flame.bezierCurveTo(-0.06, 0.1, 0.01, 0.13, 0.015, 0.2);
  flame.bezierCurveTo(0.05, 0.11, 0.14, 0.04, 0.105, -0.07);
  flame.bezierCurveTo(0.09, -0.13, 0.05, -0.165, 0, -0.17);
  // Goresan dalam bekas hantaman.
  for (const [x, y, tilt, long] of [[-0.09, 0.11, 0.7, 0.2], [0.1, -0.02, -0.5, 0.16], [-0.03, -0.17, 1.1, 0.12]]) {
    add(shield, box(0.007, long, 0.006), m.steel, x, y, 0.064 - x * x * 1.1).rotation.z = tilt;
  }
  const emblem = new THREE.ExtrudeGeometry(flame, { depth: 0.012, bevelEnabled: false, curveSegments: 8 });
  add(shield, curve(dice(emblem, 1)), m.emblem, 0, -0.005, 0.047);
  for (const [x, y] of [[-0.19, 0.225], [0, 0.262], [0.19, 0.225], [-0.18, -0.03], [0.18, -0.03], [0, -0.315]]) {
    add(shield, ball(0.015, 6, 5), m.bronze, x, y, 0.038 - x * x * 1.1);
  }
  // Pegangan di belakang.
  add(shield, box(0.05, 0.2, 0.03), m.leatherDark, 0, 0, -0.022);
  return shield;
}
