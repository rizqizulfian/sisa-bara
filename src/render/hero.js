// Si Pengembara: ksatria muda pembawa bara terakhir. Seluruh badan, pedang,
// perisai, dan kainnya dibuat dari kode, lalu dianimasikan dengan IK sederhana.
// Arah: +z = depan, -x = tangan kanan (pedang), +x = tangan kiri (perisai).
import * as THREE from 'three';
import { batchJoints, withoutShadow } from './batch.js';
import { createCloth } from './cloth.js';

const { lerp, clamp } = THREE.MathUtils;
const clamp01 = (v) => clamp(v, 0, 1);
const smooth = (v) => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const outQuad = (v) => 1 - (1 - clamp01(v)) ** 2;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const HIP = 0.84;
const SIZE = 1.12;
const DOWN = vec(0, -1, 0);

const paint = (color, roughness = 0.75, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

function palette() {
  return {
    tunic: paint(0x24687a),
    tunicDark: paint(0x1f3a45),
    pants: paint(0x2b2a33),
    leather: paint(0x6b4329, 0.6),
    leatherDark: paint(0x3b2619, 0.65),
    skin: paint(0xf5cdb0, 0.72, { emissive: 0x3b2620 }),
    hair: paint(0x4a2c22, 0.72, { emissive: 0x0e0605 }),
    ember: paint(0xff7a2e, 0.5, { emissive: 0xff5410, emissiveIntensity: 1.1 }),
    scarf: paint(0xd0432b, 0.8, { side: THREE.DoubleSide, emissive: 0x3a0b04 }),
    cape: paint(0x8e2a2c, 0.85, { side: THREE.DoubleSide, emissive: 0x220607 }),
    steel: paint(0xc4ccd9, 0.32, { metalness: 0.7, emissive: 0x10141c }),
    blade: paint(0xeef2f8, 0.2, { metalness: 0.75, emissive: 0x1a2230 }),
    gold: paint(0xe0a94b, 0.35, { metalness: 0.65, emissive: 0x2a1604 }),
    field: paint(0x27495a, 0.5, { metalness: 0.2 }),
    white: new THREE.MeshBasicMaterial({ color: 0xfff6ea }),
    iris: new THREE.MeshBasicMaterial({ color: 0x9a4a18 }),
    pupil: new THREE.MeshBasicMaterial({ color: 0x1c0a06 }),
    blush: new THREE.MeshBasicMaterial({ color: 0xe0604a, transparent: true, opacity: 0.28, depthWrite: false }),
    lip: paint(0xa9594a),
  };
}

function add(parent, geometry, mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function group(parent, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  node.rotation.order = 'YXZ';
  parent.add(node);
  return node;
}

const ball = (r, w = 18, h = 14) => new THREE.SphereGeometry(r, w, h);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const tube = (top, bottom, height, sides = 14, open = false) =>
  new THREE.CylinderGeometry(top, bottom, height, sides, 1, open);
const ring = (r, thickness) => new THREE.TorusGeometry(r, thickness, 8, 24);
const lathe = (points, sides = 20) =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides);

/** Ruas tungkai: menggantung ke -y dari sendinya, ujungnya membulat. */
function segment(parent, top, bottom, length, mat) {
  const node = group(parent);
  add(node, tube(top, bottom, length), mat, 0, -length / 2, 0);
  add(node, ball(top, 12, 10), mat);
  add(node, ball(bottom, 12, 10), mat, 0, -length, 0);
  return node;
}

// IK dua ruas: cari siku/lutut dari posisi pangkal dan target ujung.
const ik = { dir: vec(), bend: vec(), joint: vec(), end: vec() };
function solve(upper, lower, origin, target, pole, a, b) {
  const { dir, bend, joint, end } = ik;
  dir.subVectors(target, origin);
  const d = clamp(dir.length(), Math.abs(a - b) + 0.01, a + b - 0.001);
  dir.normalize();
  bend.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
  joint.copy(origin).addScaledVector(dir, a * cos).addScaledVector(bend, a * Math.sqrt(1 - cos * cos));
  end.copy(origin).addScaledVector(dir, d);
  upper.position.copy(origin);
  upper.quaternion.setFromUnitVectors(DOWN, bend.subVectors(joint, origin).normalize());
  lower.position.copy(joint);
  lower.quaternion.setFromUnitVectors(DOWN, bend.subVectors(end, joint).normalize());
  return end;
}

const basis = { x: vec(), y: vec(), z: vec(), m: new THREE.Matrix4() };
/** Arahkan +z lokal ke `forward`, dengan +y sedekat mungkin ke `up`. */
function orient(node, forward, up) {
  const { x, y, z, m } = basis;
  z.copy(forward).normalize();
  x.crossVectors(up, z);
  if (x.lengthSq() < 1e-5) x.set(1, 0, 0);
  x.normalize();
  y.crossVectors(z, x);
  node.quaternion.setFromRotationMatrix(m.makeBasis(x, y, z));
}

/** Satu helai rambut: pita meruncing dari `from` ke `to` di permukaan kepala. */
function strand(from, to, width, lift) {
  const direction = ([azimuth, elevation]) => {
    const a = THREE.MathUtils.degToRad(azimuth);
    const e = THREE.MathUtils.degToRad(elevation);
    return vec(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  };
  const start = direction(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(start, direction(to));
  const along = (t) => start.clone()
    .applyQuaternion(new THREE.Quaternion().slerp(turn, t))
    .multiplyScalar(0.222 + lift * t * t);

  const steps = 12;
  const sides = 8;
  const positions = [];
  const index = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const centre = along(t);
    const out = centre.clone().normalize();
    const tangent = along(Math.min(1, t + 0.02)).sub(along(Math.max(0, t - 0.02))).normalize();
    const across = vec().crossVectors(tangent, out).normalize();
    const w = width * Math.max(0.02, Math.sin(Math.PI * (0.18 + 0.82 * t)) ** 0.8);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const point = centre.clone().addScaledVector(across, Math.cos(a) * w).addScaledVector(out, Math.sin(a) * w * 0.38);
      positions.push(point.x, point.y, point.z);
      if (i < steps) {
        const here = i * sides + j;
        const next = i * sides + ((j + 1) % sides);
        index.push(here, here + sides, next, next, here + sides, next + sides);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function buildHead(neck, m) {
  const head = group(neck, 0, 0.2, 0.01);
  const skull = ball(0.2, 40, 32);
  const points = skull.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const low = clamp01(-points.getY(i) / 0.2);
    points.setXYZ(i, points.getX(i) * 0.98 * (1 - 0.24 * low * low), points.getY(i) * (1.02 + 0.06 * low), points.getZ(i) * 0.95 * (1 - 0.08 * low * low));
  }
  skull.computeVertexNormals();
  add(head, skull, m.skin);
  add(head, ball(0.019, 12, 10), m.skin, 0, -0.038, 0.188).scale.set(0.9, 1, 0.9);
  for (const s of [-1, 1]) add(head, ball(0.045, 10, 8), m.skin, s * 0.192, -0.02, 0).scale.set(0.5, 1, 0.8);

  // Busur tipis, dipakai buat kelopak, alis, dan mulut.
  const arc = (radius, thickness, sweep) => {
    const geo = new THREE.TorusGeometry(radius, thickness, 8, 20, sweep);
    geo.rotateZ((Math.PI - sweep) / 2);
    return geo;
  };
  const eyes = [-1, 1].map((s) => {
    const eye = group(head, s * 0.071, 0.004, 0.174);
    eye.rotation.y = s * 0.33;
    add(eye, ball(0.04, 18, 14), m.white).scale.set(1, 1.14, 0.4);
    add(eye, ball(0.028, 16, 12), m.iris, -s * 0.003, -0.005, 0.012).scale.set(1, 1.18, 0.45);
    add(eye, ball(0.015, 12, 10), m.pupil, -s * 0.003, -0.004, 0.022).scale.set(1, 1.2, 0.4);
    add(eye, ball(0.009, 8, 6), m.white, 0.01, 0.012, 0.029);
    add(eye, ball(0.0045, 8, 6), m.white, -0.009, -0.016, 0.028);
    add(eye, arc(0.043, 0.0065, Math.PI * 0.72), m.hair, 0, 0.004, 0.012);
    return eye;
  });
  const brows = [-1, 1].map((s) => {
    const brow = group(head, s * 0.078, 0.082, 0.181);
    brow.rotation.y = s * 0.36;
    add(brow, arc(0.085, 0.0075, Math.PI * 0.3), m.hair, 0, -0.085, 0);
    return brow;
  });
  for (const s of [-1, 1]) {
    const blush = add(head, new THREE.CircleGeometry(0.027, 16), m.blush, s * 0.109, -0.046, 0.166);
    blush.lookAt(s * 0.45, -0.19, 0.72);
    blush.scale.y = 0.62;
    blush.castShadow = false;
  }
  const mouth = add(head, arc(0.036, 0.0058, Math.PI * 0.45), m.lip, 0, -0.06, 0.181);
  mouth.geometry.rotateZ(Math.PI);

  // Rambut: tudung dasar, lalu helai-helai yang mengikuti lengkung kepala.
  const cap = add(head, new THREE.SphereGeometry(0.212, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.5), m.hair, 0, 0.012, -0.01);
  cap.rotation.x = -0.66;
  add(head, ball(0.197, 22, 18), m.hair, 0, -0.005, -0.042);
  // [azimut, elevasi] dalam derajat; azimut 0 = wajah. Terakhir: lebar, angkatan ujung.
  const strands = [
    // Poni menyapu ke satu sisi, ujungnya jatuh tak rata di dahi.
    [[48, 72], [-44, 25], 0.05, 0.022], [[50, 66], [-22, 34], 0.046, 0.03], [[44, 70], [-4, 27], 0.042, 0.026],
    [[36, 70], [14, 36], 0.036, 0.022], [[20, 72], [42, 27], 0.044, 0.024], [[-20, 74], [-58, 14], 0.05, 0.024],
    [[62, 62], [66, 4], 0.048, 0.02], [[-34, 66], [-70, 0], 0.05, 0.02],
    // Sisi, menutup di depan telinga.
    [[95, 55], [78, -24], 0.045, 0.024], [[-95, 55], [-78, -24], 0.045, 0.024],
    [[100, 68], [118, -14], 0.075, 0.04], [[-100, 68], [-118, -14], 0.075, 0.04],
    // Belakang: berlapis, ujungnya mencuat sedikit.
    [[150, 82], [128, -30], 0.08, 0.055], [[-150, 82], [-128, -30], 0.08, 0.055],
    [[180, 80], [158, -38], 0.085, 0.06], [[-175, 76], [-158, -36], 0.085, 0.052],
    [[170, 62], [186, -44], 0.075, 0.07], [[0, 88], [180, 10], 0.085, 0.03],
    [[60, 82], [125, 20], 0.075, 0.045], [[-60, 82], [-125, 20], 0.075, 0.045],
  ];
  for (const [from, to, width, lift] of strands) add(head, strand(from, to, width, lift), m.hair);
  // Sehelai bara: menyelip di poni, dan satu jambul di ubun-ubun.
  add(head, strand([42, 70], [-30, 32], 0.018, 0.045), m.ember);
  add(head, strand([150, 86], [178, 46], 0.028, 0.13), m.ember);

  return { head, eyes, brows, mouth };
}

function buildTorso(chest, m) {
  const body = add(chest, lathe([[0.001, -0.02], [0.17, 0], [0.165, 0.12], [0.215, 0.34], [0.23, 0.46], [0.16, 0.55], [0.07, 0.59]]), m.tunic);
  body.scale.z = 0.72;
  // Pelat dada dan punggung.
  const plate = add(chest, lathe([[0.19, 0.22], [0.232, 0.34], [0.243, 0.45], [0.18, 0.53]]), m.steel);
  plate.scale.z = 0.76;
  add(chest, ring(0.192, 0.014), m.gold, 0, 0.225, 0).scale.set(1, 0.76, 1);
  chest.children.at(-1).rotation.x = Math.PI / 2;
  const gem = add(chest, new THREE.OctahedronGeometry(0.038), m.ember, 0, 0.39, 0.186);
  gem.scale.z = 0.5;
  // Tali bahu menyilang di dada dan punggung.
  for (const z of [0.19, -0.19]) add(chest, box(0.055, 0.5, 0.022), m.leatherDark, 0, 0.27, z).rotation.z = 0.62;

  const neck = group(chest, 0, 0.57, 0);
  add(neck, tube(0.06, 0.07, 0.1), m.skin, 0, 0.03, 0);
  // Syal: dua gulungan tebal di leher, ekornya disimulasikan.
  for (const [r, t, y, tilt] of [[0.11, 0.052, 0.015, 0.14], [0.095, 0.042, 0.072, -0.1]]) {
    const wrap = add(chest, ring(r, t), m.scarf, 0, 0.57 + y, 0);
    wrap.rotation.set(Math.PI / 2 + tilt, 0, 0);
  }
  return { neck };
}

function buildHips(hips, m) {
  add(hips, tube(0.168, 0.175, 0.1, 18), m.leather, 0, 0.02, 0).scale.z = 0.76;
  add(hips, box(0.09, 0.08, 0.03), m.gold, 0, 0.02, 0.138);
  // Rok tunik terbelah: depan, belakang, samping.
  const flap = (angle, width, length, mat) => {
    const pivot = group(hips, Math.sin(angle) * 0.155, 0, Math.cos(angle) * 0.118);
    pivot.rotation.y = angle;
    const hinge = group(pivot);
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, 0);
    shape.lineTo(width / 2, 0);
    shape.lineTo(width * 0.62, -length);
    shape.lineTo(0, -length - 0.06);
    shape.lineTo(-width * 0.62, -length);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.014, bevelEnabled: false });
    add(hinge, geo, mat);
    add(hinge, box(width * 1.15, 0.022, 0.022), m.gold, 0, -length + 0.02, 0.006);
    return { hinge, angle };
  };
  const flaps = [
    flap(0, 0.17, 0.3, m.tunic),
    flap(Math.PI, 0.22, 0.28, m.tunicDark),
    flap(Math.PI / 2, 0.13, 0.25, m.tunicDark),
    flap(-Math.PI / 2, 0.13, 0.25, m.tunicDark),
  ];
  // Kantong dan lentera bara kecil di pinggang.
  add(hips, box(0.09, 0.11, 0.07), m.leatherDark, 0.17, -0.05, -0.08);
  const lantern = group(hips, -0.19, -0.04, -0.07);
  add(lantern, ball(0.042, 10, 8), m.ember, 0, -0.07, 0);
  for (const y of [-0.025, -0.115]) add(lantern, tube(0.04, 0.048, 0.022, 8), m.gold, 0, y, 0);
  return flaps;
}

function buildArm(chest, m, side) {
  const upper = segment(chest, 0.07, 0.058, 0.28, m.tunic);
  const lower = segment(chest, 0.056, 0.042, 0.27, m.skin);
  add(lower, tube(0.067, 0.05, 0.17, 12), m.leather, 0, -0.17, 0);
  add(lower, ring(0.062, 0.011), m.gold, 0, -0.1, 0).rotation.x = Math.PI / 2;
  const hand = group(chest);
  add(hand, ball(0.062, 14, 12), m.leatherDark).scale.set(0.95, 1.05, 1.1);

  // Pelindung bahu berlapis; yang kiri lebih besar, sisi perisai.
  const size = side > 0 ? 0.135 : 0.115;
  const pauldron = group(upper, 0, -0.015, 0);
  const dome = new THREE.SphereGeometry(size, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  add(pauldron, dome, m.steel).rotation.z = -side * 0.35;
  add(pauldron, ring(size * 0.98, 0.012), m.gold, side * 0.006, -0.02, 0).rotation.set(Math.PI / 2, -side * 0.35, 0, 'YXZ');
  add(pauldron, new THREE.SphereGeometry(size * 0.88, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), m.steel, side * 0.02, -0.07, 0).rotation.z = -side * 0.55;
  return { upper, lower, hand };
}

function buildLeg(body, m) {
  const thigh = segment(body, 0.092, 0.07, 0.4, m.pants);
  const shin = segment(body, 0.07, 0.05, 0.4, m.pants);
  add(shin, tube(0.086, 0.066, 0.3, 14), m.leather, 0, -0.26, 0);
  add(shin, tube(0.096, 0.09, 0.05, 14), m.leatherDark, 0, -0.11, 0);
  add(shin, ball(0.062, 12, 10), m.steel, 0, -0.01, 0.045).scale.set(1, 1.2, 0.7);
  const foot = group(body);
  add(foot, ball(0.085, 16, 12), m.leatherDark, 0, -0.005, 0.035).scale.set(0.95, 0.8, 1.6);
  add(foot, ball(0.085, 16, 8), m.pants, 0, -0.046, 0.035).scale.set(0.98, 0.28, 1.64);
  return { thigh, shin, foot };
}

function buildSword(hand, m) {
  const sword = group(hand);
  add(sword, tube(0.024, 0.027, 0.2, 10), m.leather, 0, 0, -0.01).rotation.x = Math.PI / 2;
  for (const z of [-0.06, -0.01, 0.04]) add(sword, ring(0.027, 0.006), m.leatherDark, 0, 0, z);
  add(sword, new THREE.OctahedronGeometry(0.045), m.gold, 0, 0, -0.135);
  // Pelindung tangan melengkung ke arah bilah.
  add(sword, box(0.11, 0.045, 0.045), m.gold, 0, 0, 0.095);
  for (const s of [-1, 1]) {
    const quillon = add(sword, tube(0.012, 0.022, 0.11, 8), m.gold, s * 0.095, 0, 0.115);
    quillon.rotation.set(Math.PI / 2, 0, -s * 1.15);
  }
  add(sword, new THREE.OctahedronGeometry(0.03), m.ember, 0, 0.022, 0.095);

  const shape = new THREE.Shape();
  shape.moveTo(-0.042, 0);
  shape.lineTo(-0.036, 0.62);
  shape.lineTo(-0.048, 0.74);
  shape.lineTo(0, 0.92);
  shape.lineTo(0.048, 0.74);
  shape.lineTo(0.036, 0.62);
  shape.lineTo(0.042, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.012, bevelSegments: 1 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.004, 0.115);
  geo.scale(1.35, 1, 1);
  const blade = add(sword, geo, m.blade);
  // Urat bara di tengah bilah, di kedua sisi.
  for (const y of [-0.017, 0.017]) add(sword, box(0.014, 0.004, 0.6), m.ember, 0, y, 0.43);
  return { sword, blade };
}

function heater(scale) {
  const s = new THREE.Shape();
  s.moveTo(-0.25 * scale, 0.27 * scale);
  s.quadraticCurveTo(0, 0.33 * scale, 0.25 * scale, 0.27 * scale);
  s.quadraticCurveTo(0.27 * scale, -0.12 * scale, 0, -0.39 * scale);
  s.quadraticCurveTo(-0.27 * scale, -0.12 * scale, -0.25 * scale, 0.27 * scale);
  return s;
}

/** Lengkungkan geometri datar mengikuti lengan. */
function curve(geometry) {
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) - pos.getX(i) ** 2 * 1.1);
  geometry.computeVertexNormals();
  return geometry;
}

/** Bentuk datar dengan titik-titik cukup rapat supaya bisa dilengkungkan. */
function plateOf(scale, depth) {
  const geo = new THREE.ExtrudeGeometry(heater(scale), { depth, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1, curveSegments: 7 });
  return curve(dice(geo, 2));
}

// Pecah segitiga besar di tengah, kalau tidak lengkungannya jadi patah.
function dice(geometry, rounds) {
  let points = Array.from((geometry.index ? geometry.toNonIndexed() : geometry).attributes.position.array);
  for (let r = 0; r < rounds; r++) {
    const next = [];
    for (let i = 0; i < points.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((o) => points.slice(i + o, i + o + 3));
      const mid = (p, q) => p.map((v, k) => (v + q[k]) / 2);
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

function buildShield(chest, m) {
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
  const emblem = new THREE.ExtrudeGeometry(flame, { depth: 0.012, bevelEnabled: false, curveSegments: 8 });
  add(shield, curve(dice(emblem, 1)), m.ember, 0, -0.005, 0.047);
  for (const [x, y] of [[-0.19, 0.225], [0, 0.262], [0.19, 0.225], [-0.18, -0.03], [0.18, -0.03], [0, -0.315]]) {
    add(shield, ball(0.02, 8, 6), m.gold, x, y, 0.038 - x * x * 1.1);
  }
  // Pegangan di belakang.
  add(shield, box(0.05, 0.2, 0.03), m.leatherDark, 0, 0, -0.022);
  return shield;
}

export function createHero() {
  const m = palette();
  const root = new THREE.Group();
  root.scale.setScalar(SIZE);
  const tumble = group(root, 0, HIP, 0);
  const body = group(tumble, 0, -HIP, 0);
  const hips = group(body, 0, HIP, 0);
  const chest = group(body, 0, HIP + 0.04, 0);

  const { neck } = buildTorso(chest, m);
  const face = buildHead(neck, m);
  const flaps = buildHips(hips, m);
  const arms = [-1, 1].map((side) => ({ side, ...buildArm(chest, m, side) }));
  const legs = [-1, 1].map((side) => ({ side, ...buildLeg(body, m) }));
  const { sword, blade } = buildSword(arms[0].hand, m);
  const shield = buildShield(chest, m);

  const glow = new THREE.PointLight(0xff8a3c, 0.8, 2.6, 2);
  glow.position.set(0, 0.02, 0.62);
  chest.add(glow);
  const fill = new THREE.PointLight(0xbcd4ff, 2.2, 4, 2);
  fill.position.set(0.3, 1.9, -0.9);
  root.add(fill);

  withoutShadow(root, [m.gold, m.ember, m.lip, m.white, m.iris, m.pupil, m.field, m.leatherDark]);
  batchJoints(root, [blade, face.mouth]);
  const cloth = createCloth(root, chest, m);

  // Pose saat ini; dikejar ke pose tujuan supaya perpindahan antar gerak halus.
  const now = {
    hand: vec(-0.4, 0.04, 0.14), aim: vec(-0.15, -0.5, 0.85), flat: vec(0, 1, 0),
    off: vec(0.34, 0.14, 0.2), face: vec(0.5, 0, 0.87),
    footR: vec(-0.16, 0.07, -0.08), footL: vec(0.15, 0.07, 0.12),
    twist: 0, lean: 0, drop: 0, look: 0, nod: 0, angry: 0,
  };
  const want = structuredClone(now);
  for (const key in want) if (typeof now[key] === 'object') want[key] = now[key].clone();

  let clock = 0;
  let stride = 0;
  let blinkIn = 2;
  let recoil = 0;
  let parried = 0;
  // Arah dorongan saat kena, di ruang badan.
  const struck = vec(0, 0, -1);
  const last = vec();
  const velocity = vec();
  const scratch = { shoulder: vec(), target: vec(), pole: vec(), up: vec(0, 1, 0), hip: vec() };

  function rest() {
    want.hand.set(-0.39, 0.03, 0.13);
    want.aim.set(-0.2, -0.62, 0.76);
    want.flat.set(-0.5, 0.8, 0.3);
    want.off.set(0.35, 0.16, 0.19);
    want.face.set(0.62, 0.05, 0.78);
    want.footR.set(-0.17, 0.07, -0.09);
    want.footL.set(0.15, 0.07, 0.13);
    want.twist = -0.12;
    want.lean = 0.02;
    want.drop = 0.035;
    want.look = 0.12;
    want.nod = 0;
    want.angry = 0;
  }

  function gait(p, dt) {
    const speed = p.speed;
    stride += dt * speed * 2.0;
    // Arah langkah mengikuti arah gerak, jadi strafe saat lock-on juga pas.
    const sin = Math.sin(p.facing);
    const cos = Math.cos(p.facing);
    let lx = velocity.x * cos - velocity.z * sin;
    let lz = velocity.x * sin + velocity.z * cos;
    const length = Math.hypot(lx, lz);
    if (length < 0.1) { lx = 0; lz = 1; } else { lx /= length; lz /= length; }
    const reach = speed > 5 ? 0.42 : 0.32;
    [[want.footR, -1, 0], [want.footL, 1, Math.PI]].forEach(([foot, side, phase]) => {
      const a = stride + phase;
      const s = Math.sin(a) * reach;
      foot.set(side * 0.13 + lx * s, 0.07 + Math.max(0, Math.cos(a)) * 0.24, lz * s);
    });
    const swing = Math.sin(stride);
    want.hand.set(-0.4, 0.08 + Math.abs(swing) * 0.03, 0.03 + swing * 0.14);
    want.aim.set(-0.3, -0.42, -0.85);
    want.flat.set(-1, 0.2, 0);
    want.off.set(0.33, 0.17, 0.14 - swing * 0.09);
    want.twist = swing * 0.16;
    want.lean = speed > 5 ? 0.34 : 0.16;
    want.drop = 0.05 - Math.abs(Math.cos(stride)) * 0.055;
    want.look = 0;
  }

  // Tiap ayunan punya tiga pose: ancang-ancang, ujung ayunan, lalu kembali siaga.
  const STRIKES = {
    // Tusukan penutup kombo: ditarik ke pinggang, lalu seluruh badan maju.
    attack3: {
      wind: { hand: [-0.42, 0.2, -0.22], aim: [-0.05, 0.05, 1], twist: -0.6, lean: -0.05, drop: 0.12, footR: -0.3, footL: 0.18 },
      hit: { hand: [-0.12, 0.36, 0.52], aim: [0.05, 0, 1], twist: 0.45, lean: 0.42, drop: 0.17, footR: -0.34, footL: 0.46 },
    },
    // Berat: pedang diangkat ke belakang kepala, lalu dibelah ke bawah.
    heavy: {
      wind: { hand: [-0.24, 0.86, -0.08], aim: [-0.1, 0.45, -0.9], twist: -0.35, lean: -0.26, drop: 0.04, footR: -0.26, footL: 0.2 },
      hit: { hand: [-0.12, 0.08, 0.5], aim: [0.05, -0.6, 0.8], twist: 0.2, lean: 0.55, drop: 0.22, footR: -0.28, footL: 0.42 },
    },
    // Serangan roll: tebasan naik dari bawah.
    rollAttack: {
      wind: { hand: [-0.42, -0.02, -0.14], aim: [-0.3, -0.55, -0.78], twist: -0.55, lean: 0.4, drop: 0.24, footR: -0.3, footL: 0.3 },
      hit: { hand: [-0.04, 0.66, 0.34], aim: [0.4, 0.82, 0.4], twist: 0.45, lean: 0.05, drop: 0.05, footR: -0.2, footL: 0.36 },
    },
  };
  const from = vec();

  function strike(p, move, { wind, hit }) {
    const { activeStart, activeEnd, duration } = move;
    // k: 0 = ancang-ancang, 1 = ujung ayunan.
    const k = outQuad((p.time - activeStart) / (activeEnd - activeStart));
    const mix = (a, b) => lerp(a, b, k);
    want.hand.set(...wind.hand).lerp(from.set(...hit.hand), k);
    want.aim.set(...wind.aim).lerp(from.set(...hit.aim), k);
    want.flat.set(1, 0, 0);
    want.off.set(0.36, 0.18, 0.02);
    want.face.set(0.9, 0.1, 0.35);
    want.twist = mix(wind.twist, hit.twist);
    want.lean = mix(wind.lean, hit.lean);
    want.drop = mix(wind.drop, hit.drop);
    want.footR.set(-0.19, 0.07, mix(wind.footR, hit.footR));
    want.footL.set(0.15, 0.07, mix(wind.footL, hit.footL));
    want.look = 0;
    want.angry = 1;
    // Sisa waktu: tahan sebentar di ujung, baru turun ke siaga.
    const back = smooth((p.time - activeEnd - (duration - activeEnd) * 0.4) / ((duration - activeEnd) * 0.6));
    if (back > 0) {
      want.hand.lerp(from.set(-0.39, 0.03, 0.13), back);
      want.aim.lerp(from.set(-0.2, -0.62, 0.76), back);
      want.lean = lerp(want.lean, 0.05, back);
      want.drop = lerp(want.drop, 0.04, back);
      want.twist = lerp(want.twist, -0.1, back);
    }
  }

  function slash(p, move) {
    const { activeStart, activeEnd, duration } = move;
    const side = p.move === 'attack2' ? -1 : 1;
    let angle;
    let height = 0.3;
    if (p.time < activeStart) {
      const k = smooth(p.time / activeStart);
      angle = lerp(-0.6, -2.15, k) * side;
      height = lerp(0.2, 0.46, k);
    } else if (p.time < activeEnd) {
      const k = outQuad((p.time - activeStart) / (activeEnd - activeStart));
      angle = lerp(-2.15, 1.9, k) * side;
      height = lerp(0.46, 0.2, k);
    } else {
      const k = smooth((p.time - activeEnd) / (duration - activeEnd));
      angle = lerp(1.9 * side, -0.5, k);
      height = lerp(0.2, 0.08, k);
    }
    const reach = 0.44;
    want.hand.set(-0.17 + Math.sin(angle) * 0.36, height, 0.06 + Math.cos(angle) * reach);
    want.aim.set(Math.sin(angle), (height - 0.28) * 0.9, Math.cos(angle));
    want.flat.set(0, 1, 0);
    want.off.set(0.36, 0.14, 0.04);
    want.face.set(0.9, 0.1, 0.35);
    want.twist = clamp(angle * 0.36, -0.7, 0.6);
    want.lean = p.time < activeStart ? -0.06 : 0.24;
    want.drop = 0.1;
    want.footR.set(-0.19, 0.07, -0.2);
    want.footL.set(0.15, 0.07, 0.3);
    want.look = 0;
    want.angry = 1;
  }

  function tuck(k) {
    want.hand.set(-0.3, 0.2, 0.22);
    want.aim.set(-0.8, -0.1, -0.6);
    want.off.set(0.18, 0.22, 0.3);
    want.face.set(0.3, 0, 0.95);
    want.footR.set(-0.15, 0.07 + 0.45 * k, 0.1);
    want.footL.set(0.15, 0.07 + 0.4 * k, 0.16);
    want.lean = 0.5 * k;
    want.nod = 0.45 * k;
    want.drop = 0.08 * k;
    want.look = 0;
    want.angry = 0.5;
  }

  function pose(p, tuning, dt, boss) {
    clock += dt;
    const moved = Math.hypot(p.x - last.x, p.z - last.z);
    const teleported = moved > 2;
    if (dt > 0) velocity.set(p.x - last.x, 0, p.z - last.z).divideScalar(dt);
    last.set(p.x, 0, p.z);

    root.position.set(p.x, 0, p.z);
    root.rotation.y = p.facing;
    tumble.rotation.set(0, 0, 0);
    tumble.position.y = HIP;
    body.scale.set(1, 1, 1);
    body.position.y = -HIP;

    rest();
    let rate = 16;
    const toBoss = boss ? Math.atan2(boss.x - p.x, boss.z - p.z) - p.facing : 0;
    const bearing = Math.atan2(Math.sin(toBoss), Math.cos(toBoss));
    const watching = boss && boss.state !== 'dead' && Math.abs(bearing) < 2;

    if (p.state === 'run') gait(p, dt);
    else if (p.state === 'attack') {
      if (STRIKES[p.move]) strike(p, tuning[p.move], STRIKES[p.move]);
      else slash(p, tuning[p.move]);
      rate = 45;
    } else if (p.state === 'guard') {
      want.off.set(0.07 - recoil * 0.03, 0.34, 0.42 - recoil * 0.14);
      want.face.set(0.02, 0.04, 1);
      want.hand.set(-0.42, 0.12, -0.04);
      want.aim.set(-0.35, 0.25, 0.9);
      want.footR.set(-0.21, 0.07, -0.24);
      want.footL.set(0.17, 0.07, 0.22);
      want.twist = -0.18;
      want.lean = 0.16 - recoil * 0.3;
      want.drop = 0.14 + recoil * 0.04;
      want.nod = 0.14;
      want.look = 0;
      want.angry = 0.8;
      rate = 26;
      // Tangkisan: perisai disentak keluar, lawan terpental.
      if (parried > 0.05) {
        want.off.set(0.07 + 0.36 * parried, 0.34 + 0.16 * parried, 0.42);
        want.face.set(0.75 * parried, 0.25 * parried, 1);
        want.twist = -0.18 + 0.55 * parried;
        want.lean = 0.16 - 0.2 * parried;
        rate = 40;
      }
    } else if (p.state === 'roll') {
      const k = clamp01(p.time / (tuning.roll.duration * 0.78));
      const ball = Math.sin(Math.PI * k);
      tuck(ball);
      rate = 30;
      tumble.rotation.x = Math.PI * 2 * outQuad(k);
      tumble.position.y = HIP - 0.34 * ball;
      body.scale.set(1 + 0.08 * ball, 1 - 0.26 * ball, 1 + 0.08 * ball);
      body.position.y = -HIP * (1 - 0.26 * ball);
    } else if (p.state === 'backstep') {
      const k = clamp01(p.time / tuning.backstep.duration);
      const hop = Math.sin(Math.PI * k);
      tumble.position.y = HIP + 0.2 * hop;
      tumble.rotation.x = -0.25 * hop;
      want.footR.set(-0.16, 0.07 + 0.22 * hop, -0.26);
      want.footL.set(0.16, 0.07 + 0.3 * hop, 0.24);
      want.hand.set(-0.5, 0.18, 0.1);
      want.lean = 0.3 * hop;
      want.look = 0;
    } else if (p.state === 'hurt') {
      const k = 1 - clamp01(p.time / tuning.hurt.duration);
      // Condong searah dorongan: dari depan ke belakang, dari samping ke samping.
      want.lean = 0.5 * k * struck.z;
      want.nod = 0.4 * k * struck.z;
      tumble.rotation.z = -0.5 * k * struck.x;
      want.hand.set(-0.55, 0.2, -0.05);
      want.off.set(0.5, 0.2, 0);
      want.footR.set(-0.18 + 0.2 * k * struck.x, 0.07, 0.3 * k * struck.z - 0.08);
      want.footL.set(0.16 + 0.26 * k * struck.x, 0.07, 0.13);
      want.angry = 1;
      rate = 28;
    } else if (p.state === 'dead') {
      // Jatuh berlutut dulu, baru rebah.
      const kneel = smooth(p.time / 0.45);
      const fall = smooth((p.time - 0.5) / 0.7);
      want.drop = 0.42 * kneel;
      want.footR.set(-0.17, 0.07, -0.42 * kneel);
      want.footL.set(0.17, 0.07, -0.34 * kneel);
      want.hand.set(-0.4, -0.12, 0.25);
      want.aim.set(-0.2, -0.5, 0.84);
      want.off.set(0.4, -0.05, 0.2);
      want.lean = 0.15 * kneel;
      want.nod = 0.6 * kneel;
      want.look = 0;
      tumble.rotation.x = 1.4 * fall;
      tumble.position.y = HIP - 0.34 * fall;
    } else if (watching) {
      // Siaga: waspada ke arah boss.
      want.look = clamp(bearing, -0.8, 0.8);
      want.angry = 0.35;
    }
    if ((p.state === 'run' || p.state === 'guard') && watching) want.look = clamp(bearing - want.twist, -0.8, 0.8);

    const blend = teleported ? 1 : 1 - Math.exp(-dt * rate);
    for (const key in now) {
      if (typeof now[key] === 'number') now[key] = lerp(now[key], want[key], blend);
      else now[key].lerp(want[key], blend);
    }
    recoil *= Math.exp(-dt * 9);
    parried *= Math.exp(-dt * 7);
    apply(p, dt);
    root.updateMatrixWorld(true);
    cloth.update(dt, clock, teleported);
  }

  function apply(p, dt) {
    const calm = p.state === 'idle' ? 1 : p.state === 'guard' ? 0.4 : 0;
    const breath = Math.sin(clock * 2.3) * calm;
    const { drop, twist, lean } = now;
    hips.position.y = HIP - drop;
    hips.rotation.y = twist * 0.35;
    chest.position.set(0, HIP + 0.04 - drop + breath * 0.007, lean * 0.05);
    chest.rotation.set(lean, twist, 0);
    chest.scale.z = 1 + breath * 0.02;

    neck.rotation.set(now.nod - lean * 0.6, now.look, 0);
    face.head.rotation.z = Math.sin(clock * 0.7) * 0.03 * calm;
    face.head.rotation.x = breath * 0.015;

    blinkIn -= dt;
    if (blinkIn < -0.14) blinkIn = 1.6 + Math.random() * 3;
    const shut = p.state === 'dead' ? 1 : p.state === 'hurt' ? 0.8 : blinkIn < 0 ? 1 : 0;
    face.eyes.forEach((eye) => (eye.scale.y = 1 - 0.9 * shut));
    face.brows.forEach((brow, i) => {
      const side = i ? 1 : -1;
      brow.rotation.z = side * now.angry * 0.32;
      brow.position.y = 0.083 - now.angry * 0.011;
    });
    face.mouth.scale.set(1 - now.angry * 0.1, p.state === 'hurt' ? 3.5 : 1, 1);

    const { shoulder, target, pole, up, hip } = scratch;
    for (const arm of arms) {
      const { side } = arm;
      shoulder.set(side * 0.245, 0.44, 0);
      pole.set(side * 0.8, -0.5, -0.45);
      target.copy(side < 0 ? now.hand : now.off);
      target.y += breath * 0.006;
      arm.hand.position.copy(solve(arm.upper, arm.lower, shoulder, target, pole, 0.28, 0.27));
      if (side < 0) orient(sword, now.aim, now.flat);
      else {
        arm.hand.quaternion.copy(arm.lower.quaternion);
        shield.position.copy(arm.hand.position).addScaledVector(now.face, 0.085);
        orient(shield, now.face, up);
      }
    }

    for (const leg of legs) {
      const { side } = leg;
      hip.set(side * 0.105, HIP - drop, 0);
      pole.set(side * 0.18, 0, 1);
      target.copy(side < 0 ? now.footR : now.footL);
      const end = solve(leg.thigh, leg.shin, hip, target, pole, 0.4, 0.4);
      leg.foot.position.copy(end);
      leg.foot.rotation.set(Math.max(0, end.y - 0.07) * 1.2, side * 0.18, 0);
    }

    // Ujung tunik terdorong oleh paha.
    const front = Math.max(0, now.footR.z, now.footL.z);
    const back = Math.max(0, -now.footR.z, -now.footL.z);
    for (const { hinge, angle } of flaps) {
      const push = Math.cos(angle) > 0.5 ? front : Math.cos(angle) < -0.5 ? back : 0;
      hinge.rotation.x = -0.08 - push * 1.5 - drop * 1.2;
    }
  }

  // Arah datangnya pukulan di ruang dunia; badan terdorong menjauhinya.
  function hit(dirX, dirZ, facing) {
    struck.set(dirX * Math.cos(facing) - dirZ * Math.sin(facing), 0, dirX * Math.sin(facing) + dirZ * Math.cos(facing)).normalize();
  }

  /** Pangkal dan ujung bilah di ruang dunia, buat jejak tebasan. */
  function edge(base, tip) {
    blade.localToWorld(base.set(0, 0, 0.3));
    blade.localToWorld(tip.set(0, 0, 1.05));
  }

  return { root, pose, blade, hit, edge, guardHit: () => (recoil = 1), parry: () => (parried = 1) };
}
