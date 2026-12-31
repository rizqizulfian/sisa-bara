// Badan, wajah, pedang, dan perisai si pengembara. Cuma bentuk dan warna; geraknya di hero.js.
// Arah: +z = depan, -x = tangan kanan (pedang), +x = tangan kiri (perisai).
import * as THREE from 'three';
import { clamp01, vec } from './hero-math.js';

const paint = (color, roughness = 0.75, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, ...extra });

export function palette() {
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

export function group(parent, x = 0, y = 0, z = 0) {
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

export function buildHead(neck, m) {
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

export function buildTorso(chest, m) {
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

export function buildHips(hips, m) {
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

export function buildArm(chest, m, side) {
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

export function buildLeg(body, m) {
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

export function buildSword(hand, m) {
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

export function buildShield(chest, m) {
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
