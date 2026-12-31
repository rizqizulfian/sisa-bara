// Badan Penjaga Abu: dulu dia penjaga api, sekarang zirahnya hangus, sebelah
// tanduknya patah, dan pedang para pengembara sebelummu masih tertancap di
// punggungnya. Arah: +z = depan, -x = tangan kanan, +x = tangan kiri.
import * as THREE from 'three';
import { translucent } from './light.ts';
import type { GlowFactory } from './warden-fx.ts';

type Triple = [x: number, y: number, z: number];
type Palette = ReturnType<typeof createPalette>;

const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const paint = (color: number, roughness = 0.6, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

export function createPalette() {
  return {
    iron: paint(0x58545a, 0.5, { metalness: 0.45, emissive: 0x131012, flatShading: true }),
    // Abu yang mengendap di lempeng luar.
    plate: paint(0x928b84, 0.55, { metalness: 0.4, emissive: 0x1a1613, flatShading: true }),
    soot: paint(0x2a2529, 0.85, { emissive: 0x0b0809 }),
    bronze: paint(0xa47a48, 0.4, { metalness: 0.6, emissive: 0x1c1005 }),
    ash: translucent(paint(0xc9c3b6, 0.75, { emissive: 0x211f1c, flatShading: true }), 0xa8502c, 0.22),
    horn: translucent(paint(0x8d8272, 0.65, { emissive: 0x15100c }), 0xb0581e, 0.25),
    leather: paint(0x3d2b22, 0.8),
    wood: paint(0x3a2a20, 0.8),
    cape: translucent(paint(0x4a1c1e, 0.95, { side: THREE.DoubleSide, emissive: 0x170506 }), 0x9a3422, 0.08),
    tabard: translucent(paint(0x5c2320, 0.9, { side: THREE.DoubleSide, emissive: 0x1a0605 }), 0xa83a24, 0.09),
    hollow: new THREE.MeshBasicMaterial({ color: 0x0a0506 }),
    // Bara di retakan zirah dan jantung tungku; warnanya diatur tiap frame.
    ember: paint(0x5a1c08, 0.5, { emissive: 0xff5a14, emissiveIntensity: 1 }),
    core: new THREE.MeshBasicMaterial({ color: 0xff8a2a }),
    eye: new THREE.MeshBasicMaterial({ color: 0xffb347, side: THREE.DoubleSide, toneMapped: false }),
    // Bilah senjata menyala sebagai aba-aba serangan.
    steel: paint(0x8f95a3, 0.34, { metalness: 0.7, emissive: 0xff5a1f, emissiveIntensity: 0 }),
    edge: paint(0xdfe4ee, 0.22, { metalness: 0.75, emissive: 0xff7a2a, emissiveIntensity: 0.05 }),
  };
}

export function add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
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

const ball = (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const tube = (top: number, bottom: number, height: number, sides = 14, open = false) =>
  new THREE.CylinderGeometry(top, bottom, height, sides, 1, open);
const ring = (r: number, thickness: number, sweep = Math.PI * 2) => new THREE.TorusGeometry(r, thickness, 8, 28, sweep);
const cone = (r: number, height: number, sides = 7) => new THREE.ConeGeometry(r, height, sides);
const lathe = (points: number[][], sides = 22) =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides);
const dome = (r: number, sweep = 0.5) => new THREE.SphereGeometry(r, 11, 5, 0, Math.PI * 2, 0, Math.PI * sweep);

function slab(points: number[][], depth: number, bevel = 0.014) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/** Pipa meruncing sepanjang kurva: buat tanduk dan taring. */
function horn(points: Triple[], base: number, tip: number, sides = 9) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => vec(...p)));
  const steps = 16;
  const frames = curve.computeFrenetFrames(steps, false);
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const centre = curve.getPointAt(t);
    // Gelang-gelang kecil biar kelihatan tumbuh, bukan kerucut mulus.
    const r = THREE.MathUtils.lerp(base, tip, t) * (i % 3 === 0 ? 1.1 : 1);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const point = centre.clone()
        .addScaledVector(frames.normals[i], Math.cos(a) * r)
        .addScaledVector(frames.binormals[i], Math.sin(a) * r);
      positions.push(point.x, point.y, point.z);
      if (i < steps) {
        const here = i * sides + j;
        const next = i * sides + ((j + 1) % sides);
        index.push(here, next, here + sides, next, next + sides, here + sides);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Retakan menyala: potongan-potongan tipis zig-zag. */
function crack(parent: THREE.Object3D, points: Triple[], mat: THREE.Material, width = 0.014) {
  const up = vec(0, 1, 0);
  for (let i = 0; i + 1 < points.length; i++) {
    const a = vec(...points[i]);
    const b = vec(...points[i + 1]);
    const dir = b.clone().sub(a);
    const piece = add(parent, box(width * (1 - i * 0.15), dir.length() + width * 0.5, width), mat);
    piece.position.copy(a).addScaledVector(dir, 0.5);
    piece.quaternion.setFromUnitVectors(up, dir.normalize());
    piece.castShadow = false;
  }
}

export function buildHead(chest: THREE.Object3D, m: Palette, glowSprite: GlowFactory) {
  const head = group(chest, 0, 1.36, 0.34);
  head.scale.setScalar(1.12);
  add(chest, tube(0.19, 0.26, 0.4), m.soot, 0, 1.17, 0.23).rotation.x = 0.55;
  add(head, ball(0.27, 20, 16), m.soot, 0, 0, -0.04);

  // Topeng abu: wajah tua yang kaku, meruncing ke dagu.
  const face = new THREE.SphereGeometry(0.3, 28, 20, Math.PI / 2 - 1.15, 2.3, Math.PI * 0.22, Math.PI * 0.5);
  const points = face.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const low = Math.max(0, -points.getY(i) / 0.3);
    points.setXYZ(i, points.getX(i) * (1 - 0.3 * low), points.getY(i) * 1.06, points.getZ(i) * (1 + 0.04 * low));
  }
  face.computeVertexNormals();
  add(head, face, m.ash);
  add(head, slab([[-0.02, 0.09], [0.02, 0.09], [0.042, -0.09], [0, -0.112], [-0.042, -0.09]], 0.05), m.ash, 0, -0.01, 0.3).rotation.x = -0.12;

  const eyes = [-1, 1].map((s) => {
    const socket = group(head, s * 0.11, 0.022, 0.283);
    socket.rotation.y = s * 0.36;
    add(socket, new THREE.CircleGeometry(0.09, 20), m.hollow).scale.set(1.05, 0.68, 1);
    socket.children[0].rotation.z = s * 0.28;
    const eye = group(socket, -s * 0.004, -0.004, 0.012);
    eye.rotation.z = s * 0.3;
    const almond = new THREE.Shape();
    almond.moveTo(-0.066, 0);
    almond.quadraticCurveTo(0, 0.05, 0.066, 0.008);
    almond.quadraticCurveTo(0, -0.036, -0.066, 0);
    add(eye, new THREE.ShapeGeometry(almond, 10), m.eye).castShadow = false;
    const halo = glowSprite(0xff9a30, 0.3);
    halo.position.set(0, 0, 0.03);
    eye.add(halo);
    return { eye, halo };
  });

  const brows = [-1, 1].map((s) => {
    const brow = group(head, s * 0.125, 0.105, 0.29);
    brow.rotation.y = s * 0.42;
    add(brow, slab([[-0.13, -0.02], [0.13, -0.005], [0.14, 0.055], [-0.1, 0.075]], 0.07), m.iron);
    return brow;
  });

  // Retakan di pipi kanan sampai dahi: baranya mengintip dari dalam.
  crack(head, [[-0.06, 0.2, 0.245], [-0.11, 0.155, 0.27], [-0.085, 0.11, 0.29]], m.ember);
  crack(head, [[-0.12, -0.04, 0.295], [-0.165, -0.085, 0.262], [-0.14, -0.125, 0.25], [-0.17, -0.165, 0.215]], m.ember);

  // Rahang berjeruji, berengsel di dekat telinga.
  const jaw = group(head, 0, -0.07, 0.03);
  const inside = add(head, new THREE.CircleGeometry(0.12, 18), m.core, 0, -0.165, 0.235);
  inside.scale.set(1.05, 0.34, 1);
  inside.castShadow = false;
  add(jaw, slab([[-0.19, -0.075], [-0.1, -0.215], [0.1, -0.215], [0.19, -0.075], [0.13, -0.155], [-0.13, -0.155]], 0.09), m.iron, 0, 0, 0.245);
  for (const x of [-0.105, -0.052, 0, 0.052, 0.105]) {
    add(jaw, cone(0.019, 0.1, 5), m.bronze, x, -0.115, 0.285 - x * x * 2.4);
  }
  for (const x of [-0.08, -0.027, 0.027, 0.08]) {
    add(head, cone(0.016, 0.06, 5), m.bronze, x, -0.135, 0.285 - x * x * 2.4).rotation.x = Math.PI;
  }
  for (const s of [-1, 1]) {
    add(head, ball(0.045, 10, 8), m.bronze, s * 0.268, -0.07, 0.05);
    add(jaw, box(0.035, 0.07, 0.24), m.iron, s * 0.228, -0.05, 0.11).rotation.x = 0.45;
  }

  // Ketopong dengan mahkota paku yang sudah banyak gompal.
  add(head, dome(0.315, 0.42), m.iron, 0, 0.045, -0.02).rotation.x = -0.22;
  const band = add(head, ring(0.3, 0.033), m.bronze, 0, 0.145, -0.008);
  band.rotation.x = Math.PI / 2 - 0.22;
  add(head, slab([[-0.04, 0], [0.04, 0], [0.012, 0.17], [-0.012, 0.17]], 0.05), m.bronze, 0, 0.14, 0.27).rotation.x = -0.3;
  for (const [a, h] of [[-1.05, 0.2], [-0.52, 0.11], [0.52, 0.17], [1.05, 0.08], [1.9, 0.18], [-2.2, 0.13], [2.8, 0.2]]) {
    const spike = add(head, cone(0.035, h, 5), m.iron, Math.sin(a) * 0.29, 0.17 + h / 2 + Math.cos(a) * 0.06, Math.cos(a) * 0.29 - 0.01);
    spike.rotation.set(Math.cos(a) * 0.25, 0, -Math.sin(a) * 0.3, 'YXZ');
  }
  // Tanduk kiri utuh dan melengkung; yang kanan tinggal tunggul.
  add(head, horn([[0.24, 0.12, -0.02], [0.47, 0.2, -0.04], [0.6, 0.42, 0.02], [0.55, 0.66, 0.16]], 0.092, 0.006), m.horn);
  add(head, ring(0.1, 0.022), m.bronze, 0.3, 0.14, -0.022).rotation.y = Math.PI / 2;
  add(head, horn([[-0.24, 0.12, -0.02], [-0.42, 0.18, -0.04], [-0.5, 0.29, -0.01]], 0.094, 0.055), m.horn);
  add(head, cone(0.03, 0.09, 4), m.horn, -0.53, 0.35, 0.01).rotation.z = 0.3;
  add(head, ring(0.1, 0.022), m.bronze, -0.3, 0.14, -0.022).rotation.y = Math.PI / 2;

  return { head, jaw, eyes, brows, inside };
}

function brokenSword(parent: THREE.Object3D, m: Palette, [x, y, z]: Triple, [rx, rz]: [number, number], length: number) {
  const sword = group(parent, x, y, z);
  sword.rotation.set(rx, 0, rz);
  add(sword, box(0.075, length, 0.022), m.plate, 0, length / 2, 0);
  add(sword, box(0.26, 0.05, 0.06), m.bronze, 0, length, 0);
  add(sword, tube(0.028, 0.028, 0.2, 8), m.leather, 0, length + 0.12, 0);
  add(sword, ball(0.045, 8, 6), m.bronze, 0, length + 0.25, 0);
}

export function buildTorso(chest: THREE.Object3D, m: Palette, glowSprite: GlowFactory) {
  // Lempeng perut bertumpuk.
  for (const [i, r] of [0.34, 0.38, 0.43].entries()) {
    const lame = add(chest, tube(r + 0.03, r, 0.17, 20), i % 2 ? m.plate : m.iron, 0, 0.04 + i * 0.13, 0);
    lame.scale.z = 0.76;
  }
  const barrel = add(chest, lathe([[0.001, 0.34], [0.42, 0.37], [0.55, 0.54], [0.66, 0.78], [0.67, 0.95], [0.54, 1.1], [0.26, 1.2], [0.001, 1.21]]), m.iron);
  barrel.scale.z = 0.7;
  const collar = add(chest, tube(0.3, 0.4, 0.2, 20, true), m.plate, 0, 1.17, 0.06);
  collar.material = m.plate;
  collar.rotation.x = 0.3;
  add(chest, ring(0.305, 0.028), m.bronze, 0, 1.265, 0.09).rotation.x = Math.PI / 2 + 0.3;

  // Dua pelat dada miring, di tengahnya jantung tungku di balik jeruji.
  for (const s of [-1, 1]) {
    const pec = add(chest, slab([[0.03, 0.2], [0.42, 0.17], [0.46, -0.04], [0.19, -0.17], [0.13, -0.02]], 0.08, 0.025), m.plate, 0, 0.9, 0.43);
    pec.scale.x = s;
    pec.rotation.y = s * 0.3;
    add(chest, ball(0.032, 8, 6), m.bronze, s * 0.37, 1.02, 0.45);
  }
  const heart = group(chest, 0, 0.7, 0.455);
  add(heart, new THREE.CircleGeometry(0.21, 24), m.hollow);
  const core = add(heart, new THREE.IcosahedronGeometry(0.105, 1), m.core, 0, 0, 0.005);
  core.scale.z = 0.45;
  core.castShadow = false;
  const halo = glowSprite(0xff6a1c, 0.85);
  halo.position.z = 0.14;
  heart.add(halo);
  add(heart, ring(0.215, 0.038), m.bronze, 0, 0, 0.03);
  for (const x of [-0.1, 0, 0.1]) {
    add(heart, tube(0.017, 0.017, 2 * Math.sqrt(0.21 ** 2 - x * x), 6), m.soot, x, 0, 0.085);
  }
  crack(chest, [[0.14, 0.64, 0.48], [0.24, 0.55, 0.43], [0.22, 0.47, 0.41], [0.31, 0.4, 0.34]], m.ember, 0.024);
  crack(chest, [[-0.16, 0.66, 0.475], [-0.27, 0.66, 0.44], [-0.33, 0.56, 0.4]], m.ember, 0.022);
  crack(chest, [[0.01, 0.53, 0.45], [-0.04, 0.42, 0.39], [0.03, 0.28, 0.37]], m.ember, 0.022);

  // Punggung: pelat tulang belakang dan pedang patah para pendahulu.
  for (let i = 0; i < 4; i++) {
    add(chest, cone(0.07, 0.24, 4), m.plate, 0, 0.45 + i * 0.22, -0.47).rotation.x = -1.9;
  }
  brokenSword(chest, m, [0.24, 0.85, -0.38], [-0.75, -0.35], 0.62);
  brokenSword(chest, m, [-0.14, 0.95, -0.38], [-0.45, 0.22], 0.72);
  brokenSword(chest, m, [-0.34, 0.6, -0.36], [-1.05, 0.75], 0.5);
  return { core, halo };
}

/** Bahu kanan: tiga lempeng bersusun dengan paku. Bahu kiri: anglo bara. */
export function buildShoulders(chest: THREE.Object3D, m: Palette, glowSprite: GlowFactory) {
  const right = group(chest, -0.69, 1.05, 0);
  right.rotation.z = 0.32;
  [[0.36, 0, 0], [0.32, -0.09, -0.15], [0.27, -0.08, -0.29]].forEach(([r, x, y], i) => {
    const lame = add(right, dome(r, 0.5), i === 1 ? m.iron : m.plate, x, y, 0);
    lame.scale.set(1, 0.8, 0.95);
    lame.rotation.z = i * 0.18;
    const trim = add(right, ring(r * 0.99, 0.022), m.bronze, x, y, 0);
    trim.rotation.set(Math.PI / 2, i * 0.18, 0, 'YXZ');
    trim.rotation.set(Math.PI / 2, 0, 0);
    trim.rotation.y = -i * 0.18;
    trim.scale.y = 0.95;
  });
  for (const [x, z, tilt, h] of [[-0.12, 0.1, 0.45, 0.34], [-0.02, -0.14, 0.15, 0.42], [-0.24, -0.06, 0.8, 0.25]]) {
    add(right, cone(0.06, h, 6), m.iron, x, 0.3 + h * 0.3 - Math.abs(x) * 0.3, z).rotation.z = tilt;
  }

  for (const a of [-0.9, -0.3, 0.3, 0.9]) add(right, ball(0.032, 6, 5), m.bronze, -Math.cos(a) * 0.37, 0.02, Math.sin(a) * 0.35);
  add(right, ring(0.3, 0.02, Math.PI), m.bronze).scale.set(1, 0.8, 1);

  const left = group(chest, 0.7, 1.06, 0);
  left.rotation.z = -0.22;
  add(left, dome(0.39, 0.52), m.iron).scale.set(1, 0.8, 0.95);
  add(left, ring(0.39, 0.022, Math.PI), m.bronze).scale.set(1, 0.8, 1);
  for (const a of [0.2, 0.8, 1.4, 2, 2.6]) add(left, ball(0.032, 6, 5), m.bronze, Math.cos(a) * 0.4, 0.02, Math.sin(a) * 0.38);
  add(left, ring(0.385, 0.028), m.bronze, 0, -0.01, 0).rotation.x = Math.PI / 2;
  add(left, dome(0.3, 0.5), m.plate, 0.12, -0.17, 0).rotation.z = -0.3;
  const brazier = group(left, 0.04, 0.36, -0.04);
  add(brazier, tube(0.2, 0.12, 0.14, 10, true), m.soot).material = m.soot;
  add(brazier, ring(0.2, 0.025), m.bronze, 0, 0.07, 0).rotation.x = Math.PI / 2;
  add(brazier, tube(0.13, 0.17, 0.08, 10), m.iron, 0, -0.08, 0);
  for (const [x, z, r] of [[0, 0, 0.09], [0.09, 0.05, 0.06], [-0.08, 0.04, 0.065], [0, -0.09, 0.055]]) {
    add(brazier, new THREE.IcosahedronGeometry(r, 0), m.ember, x, 0.05, z);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const tine = add(brazier, cone(0.022, 0.22, 4), m.iron, Math.sin(a) * 0.2, 0.18, Math.cos(a) * 0.2);
    tine.rotation.set(Math.cos(a) * 0.16, 0, -Math.sin(a) * 0.16);
  }
  const halo = glowSprite(0xff6a1c, 0.7);
  halo.position.y = 0.14;
  brazier.add(halo);
  return { right, left, brazier, halo };
}

export function buildHips(body: THREE.Object3D, m: Palette) {
  const hips = group(body);
  add(hips, tube(0.36, 0.33, 0.26, 16), m.soot, 0, 0, 0).scale.z = 0.8;
  add(hips, tube(0.39, 0.39, 0.12, 20), m.leather, 0, 0.08, 0).scale.z = 0.8;
  add(hips, slab([[0, 0.11], [0.11, 0], [0, -0.11], [-0.11, 0]], 0.06), m.bronze, 0, 0.07, 0.33);
  add(hips, ball(0.042, 8, 6), m.ember, 0, 0.07, 0.38);

  const flap = (angle: number, outline: number[][], mat: THREE.Material, trim?: (hinge: THREE.Object3D) => void) => {
    const pivot = group(hips, Math.sin(angle) * 0.34, 0.02, Math.cos(angle) * 0.29);
    pivot.rotation.y = angle;
    const hinge = group(pivot);
    add(hinge, slab(outline, 0.035), mat);
    trim?.(hinge);
    return { hinge, angle };
  };
  const tabard = [[-0.19, 0], [0.19, 0], [0.22, -0.82], [0.11, -0.72], [0.04, -0.93], [-0.08, -0.76], [-0.22, -0.86]];
  const tasset = [[-0.17, 0], [0.17, 0], [0.2, -0.34], [0, -0.45], [-0.2, -0.34]];
  const rim = (hinge: THREE.Object3D) => {
    add(hinge, box(0.3, 0.035, 0.06), m.bronze, 0, -0.3, 0);
    add(hinge, ball(0.03, 8, 6), m.bronze, 0, -0.14, 0.035);
  };
  return [
    flap(0, tabard, m.tabard, (hinge) => {
      // Lambang api yang sudah pudar: dulu dia menjaga bara yang sama.
      add(hinge, slab([[0, -0.46], [0.08, -0.38], [0.05, -0.3], [0.025, -0.33], [0.01, -0.21], [-0.055, -0.3], [-0.08, -0.4]], 0.012, 0.005), m.bronze, 0, 0, 0.033);
    }),
    flap(Math.PI, tabard, m.cape),
    ...[1.05, -1.05, 2.1, -2.1].map((a) => flap(a, tasset, Math.abs(a) < 2 ? m.plate : m.iron, rim)),
  ];
}

/** Ruas tungkai: menggantung ke -y dari sendinya. */
function segment(parent: THREE.Object3D, top: number, bottom: number, length: number, mat: THREE.Material) {
  const node = group(parent);
  add(node, tube(top, bottom, length), mat, 0, -length / 2, 0);
  add(node, ball(top, 12, 10), mat);
  add(node, ball(bottom, 12, 10), mat, 0, -length, 0);
  return node;
}

export function buildArm(body: THREE.Object3D, m: Palette, side: number) {
  const upper = segment(body, 0.165, 0.125, 0.68, m.soot);
  add(upper, tube(0.175, 0.15, 0.32, 12), m.iron, 0, -0.33, 0);
  add(upper, ring(0.16, 0.022), m.bronze, 0, -0.47, 0).rotation.x = Math.PI / 2;
  const lower = segment(body, 0.13, 0.1, 0.7, m.soot);
  add(lower, cone(0.1, 0.26, 5), m.plate, 0, 0.04, -0.14).rotation.x = -1.9;
  add(lower, ball(0.155, 12, 10), m.plate);
  add(lower, tube(0.14, 0.19, 0.42, 10), m.iron, 0, -0.42, 0);
  for (const y of [-0.24, -0.61]) add(lower, ring(y < -0.4 ? 0.182 : 0.146, 0.024), m.bronze, 0, y, 0).rotation.x = Math.PI / 2;
  crack(lower, [[0.02, -0.3, 0.165], [-0.04, -0.4, 0.175], [0.02, -0.5, 0.182]], m.ember);

  const hand = group(body);
  add(hand, box(0.24, 0.22, 0.24), m.iron);
  for (let i = 0; i < 4; i++) {
    const y = 0.078 - i * 0.052;
    add(hand, box(0.27, 0.045, 0.07), m.plate, 0, y, 0.13);
    add(hand, cone(0.022, 0.07, 4), m.iron, -side * 0.09, y, 0.185).rotation.x = Math.PI / 2;
  }
  add(hand, box(0.09, 0.09, 0.18), m.plate, -side * 0.13, 0.08, 0.05);
  return { upper, lower, hand };
}

export function buildLeg(body: THREE.Object3D, m: Palette) {
  const thigh = segment(body, 0.2, 0.15, 0.62, m.soot);
  add(thigh, tube(0.215, 0.165, 0.42, 12), m.iron, 0, -0.28, 0);
  const shin = segment(body, 0.15, 0.11, 0.62, m.soot);
  add(shin, tube(0.15, 0.22, 0.5, 10), m.iron, 0, -0.37, 0);
  add(shin, ring(0.215, 0.028), m.bronze, 0, -0.6, 0).rotation.x = Math.PI / 2;
  add(shin, ball(0.14, 12, 10), m.plate, 0, -0.01, 0.09).scale.set(1.1, 1.2, 0.7);
  add(shin, cone(0.07, 0.2, 5), m.plate, 0, 0.09, 0.14).rotation.x = 0.55;
  crack(shin, [[-0.03, -0.24, 0.17], [0.035, -0.34, 0.182], [-0.01, -0.45, 0.2]], m.ember);
  const foot = group(body);
  add(foot, ball(0.19, 14, 10), m.iron, 0, -0.02, 0.07).scale.set(1.05, 0.75, 1.5);
  add(foot, dome(0.17, 0.5), m.plate, 0, -0.01, 0.2).scale.set(1, 0.8, 1.3);
  add(foot, box(0.37, 0.07, 0.6), m.soot, 0, -0.125, 0.09);
  return { thigh, shin, foot };
}

/** Kapak-tombak raksasa. Genggaman di titik nol, +z = arah gagang, +y = mata. */
export function buildWeapon(parent: THREE.Object3D, m: Palette) {
  const weapon = group(parent);
  const along = (mesh: THREE.Mesh) => {
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  along(add(weapon, tube(0.062, 0.07, 3.15, 10), m.wood, 0, 0, 0.67));
  along(add(weapon, tube(0.08, 0.08, 0.62, 10), m.leather, 0, 0, 0.1));
  for (const z of [-0.24, 0.43, 0.95, 1.72]) add(weapon, ring(0.08, 0.022), m.bronze, 0, 0, z);
  along(add(weapon, cone(0.1, 0.3, 6), m.iron, 0, 0, -1.03)).rotation.x = -Math.PI / 2;
  add(weapon, ring(0.09, 0.025), m.iron, 0, -0.1, -0.86).rotation.y = Math.PI / 2;

  // Bentuk digambar di bidang (panjang, tinggi), lalu diputar ke (z, y).
  const flat = (points: number[][], depth: number, mat: THREE.Material, bevel?: number) => {
    const mesh = add(weapon, slab(points, depth, bevel), mat);
    mesh.rotation.y = -Math.PI / 2;
    return mesh;
  };
  // Mata bulan sabit yang lebar, gompal di satu titik.
  flat([[1.86, 0.03], [1.62, 0.34], [1.5, 0.66], [1.78, 0.7], [2.14, 0.79], [2.22, 0.69], [2.3, 0.78], [2.58, 0.68], [2.84, 0.5], [2.62, 0.4], [2.45, 0.22], [2.4, 0.03]], 0.075, m.steel, 0.012);
  flat([[1.5, 0.66], [1.78, 0.7], [2.14, 0.79], [2.22, 0.69], [2.3, 0.78], [2.58, 0.68], [2.84, 0.5], [2.62, 0.57], [2.27, 0.67], [2.19, 0.6], [2.1, 0.68], [1.74, 0.6]], 0.098, m.edge, 0.008);
  flat([[1.95, -0.02], [2.3, -0.02], [2.2, -0.16], [2.32, -0.5], [2.03, -0.22]], 0.06, m.steel);
  flat([[2.28, -0.09], [2.55, -0.11], [2.98, 0], [2.55, 0.11], [2.28, 0.09]], 0.05, m.steel);
  add(weapon, box(0.19, 0.19, 0.56), m.iron, 0, 0, 2.11);
  for (const x of [-0.11, 0.11]) add(weapon, ball(0.075, 10, 8), m.ember, x, 0, 2.11).scale.x = 0.45;
  for (const x of [-0.055, 0.055]) {
    crack(weapon, [[x, 0.1, 2.02], [x, 0.28, 2.12], [x, 0.36, 2.02], [x, 0.56, 2.16]], m.ember, 0.022);
    crack(weapon, [[x, 0.26, 2.11], [x, 0.34, 2.32], [x, 0.48, 2.4]], m.ember, 0.016);
  }
  return weapon;
}
