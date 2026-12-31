// Jubah dan ekor syal: simulasi Verlet kecil, supaya kainnya ikut bernapas
// bersama gerak badan. Titik dihitung di ruang dunia, digambar di ruang `root`.
import * as THREE from 'three';
import { fbm, texture } from './surfaces.ts';

const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const STEP = 1 / 60;

interface Knot {
  now: THREE.Vector3;
  was: THREE.Vector3;
  r: number;
  c: number;
}
interface SheetShape {
  columns: number;
  rows: number;
  width: number;
  flare: number;
  length: number;
  anchor: THREE.Vector3;
  wind: number;
}

/** Ujung bawah sobek dan bolong-bolong kecil; hitam = hilang. */
function torn(material: THREE.MeshStandardMaterial, seed: number, depth: number) {
  material.alphaMap = texture((u, down) => {
    const edge = 1 - depth * fbm(u * 0.5 + seed, 0.3, 16, 3) ** 1.4 * 1.9;
    const hole = down > 0.45 && fbm(u + seed, down, 7, 3) > 0.71;
    const kept = down < edge && !hole ? 255 : 0;
    return [kept, kept, kept];
  }, false, 128);
  material.alphaTest = 0.5;
  return material;
}

function sheet(
  root: THREE.Object3D, chest: THREE.Object3D, material: THREE.Material,
  { columns, rows, width, flare, length, anchor, wind }: SheetShape,
) {
  const points: Knot[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) points.push({ now: vec(), was: vec(), r, c });
  }
  const at = (r: number, c: number) => points[r * columns + c];
  const rowGap = length / (rows - 1);
  const widthAt = (r: number) => (width * (1 + flare * (r / (rows - 1)))) / (columns - 1);
  const links: [Knot, Knot, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (r + 1 < rows) links.push([at(r, c), at(r + 1, c), rowGap]);
      if (c + 1 < columns) links.push([at(r, c), at(r, c + 1), widthAt(r)]);
      if (r + 2 < rows) links.push([at(r, c), at(r + 2, c), rowGap * 2]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(points.length * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap(({ r, c }) => [c / (columns - 1), 1 - r / (rows - 1)]), 2));
  const index: number[] = [];
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < columns; c++) {
      const a = r * columns + c;
      index.push(a, a + columns, a + 1, a + 1, a + columns, a + columns + 1);
    }
  }
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  root.add(mesh);

  const pin = vec();
  const pinAt = (c: number) => {
    const u = columns === 1 ? 0 : c / (columns - 1) - 0.5;
    pin.set(anchor.x + u * width, anchor.y - Math.abs(u) * 0.05, anchor.z + u * u * 0.22);
    return chest.localToWorld(pin);
  };

  function reset() {
    for (const p of points) {
      p.now.copy(pinAt(p.c));
      p.now.y -= p.r * rowGap;
      p.was.copy(p.now);
    }
  }

  const delta = vec();
  const local = vec();
  function simulate(time: number) {
    for (const p of points) {
      if (p.r === 0) {
        p.now.copy(pinAt(p.c));
        continue;
      }
      delta.subVectors(p.now, p.was).multiplyScalar(0.93);
      p.was.copy(p.now);
      p.now.add(delta);
      p.now.y -= 7 * STEP * STEP;
      // Angin malam: cukup buat kainnya ga pernah benar-benar diam.
      const gust = Math.sin(time * 1.7 + p.r * 0.6) + Math.sin(time * 3.1 + p.c);
      p.now.x += (wind + gust * 0.35) * STEP * STEP;
      p.now.z += gust * 0.45 * STEP * STEP;
    }
    for (let pass = 0; pass < 4; pass++) {
      for (const [a, b, rest] of links) {
        delta.subVectors(b.now, a.now);
        const d = delta.length() || 1e-4;
        delta.multiplyScalar((d - rest) / d);
        if (a.r === 0) b.now.sub(delta);
        else {
          a.now.addScaledVector(delta, 0.5);
          b.now.addScaledVector(delta, -0.5);
        }
      }
    }
    // Jangan tembus punggung, kaki, atau lantai.
    for (const p of points) {
      if (p.r === 0) continue;
      chest.worldToLocal(local.copy(p.now));
      const back = local.y > 0 ? -0.23 : -0.21 + local.y * 0.12;
      if (local.z > back && Math.abs(local.x) < 0.36 && local.y > -0.75 && local.y < 0.62) {
        local.z = back;
        p.now.copy(chest.localToWorld(local));
      }
      if (p.now.y < 0.04) p.now.y = 0.04;
    }
  }

  function draw() {
    points.forEach((p, i) => {
      root.worldToLocal(local.copy(p.now));
      positions.set([local.x, local.y, local.z], i * 3);
    });
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  return { reset, simulate, draw };
}

export function createCloth(root: THREE.Object3D, chest: THREE.Object3D, m: { cape: THREE.MeshStandardMaterial; scarf: THREE.Material }) {
  const sheets = [
    sheet(root, chest, torn(m.cape, 0.2, 0.42), { columns: 7, rows: 9, width: 0.42, flare: 0.62, length: 1.0, anchor: vec(0, 0.5, -0.2), wind: 0 }),
    sheet(root, chest, m.scarf, { columns: 2, rows: 7, width: 0.075, flare: 0.2, length: 0.42, anchor: vec(0.07, 0.58, -0.2), wind: 0.4 }),
  ];
  let pending = 0;
  let started = false;

  function update(dt: number, time: number, teleported: boolean) {
    if (!started || teleported) {
      sheets.forEach((s) => s.reset());
      started = true;
    }
    pending = Math.min(pending + dt, STEP * 4);
    while (pending >= STEP) {
      sheets.forEach((s) => s.simulate(time));
      pending -= STEP;
    }
    sheets.forEach((s) => s.draw());
  }

  return { update };
}
