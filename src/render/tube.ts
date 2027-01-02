// Bentuk organik: tabung yang tebalnya berubah sepanjang lintasan, dengan permukaan mulus.
// Lintasannya boleh digeser tiap frame, jadi punggung dan leher bisa melengkung.
import * as THREE from 'three';

/** Satu irisan: pusat, setengah lebar, lalu setengah tinggi ke atas dan ke bawah. */
export type Slice = [x: number, y: number, z: number, wide: number, top: number, bottom: number];
const Y = new THREE.Vector3(0, 1, 0);
export const FRONT = new THREE.Vector3(0, 0, 1);

/** Ambil irisan di `t` (0 sampai 1) dari daftar irisan kunci, dihaluskan Catmull-Rom. */
export function between(keys: Slice[], t: number, out: Slice): Slice {
  const at = Math.min(Math.max(t, 0), 1) * (keys.length - 1);
  const i = Math.min(Math.floor(at), keys.length - 2);
  const k = at - i;
  const [a, b, c, d] = [keys[Math.max(0, i - 1)], keys[i], keys[i + 1], keys[Math.min(keys.length - 1, i + 2)]];
  for (let n = 0; n < 6; n++) {
    const m0 = (c[n] - a[n]) / 2;
    const m1 = (d[n] - b[n]) / 2;
    const gap = b[n] - c[n];
    const v = b[n] + k * (m0 + k * (-3 * gap - 2 * m0 - m1 + k * (2 * gap + m0 + m1)));
    out[n] = n > 2 ? Math.max(0.002, v) : v;
  }
  return out;
}

/** `shape` memanggil `slice(i)` untuk tiap irisan, lalu menulis ulang permukaannya. */
export function createTube(count: number, sides: number, up = Y) {
  const geometry = new THREE.BufferGeometry();
  const points = new Float32Array((count * sides + 2) * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  const index: number[] = [];
  const first = count * sides;
  for (let k = 0; k < sides; k++) {
    const next = (k + 1) % sides;
    for (let i = 0; i + 1 < count; i++) {
      const [a, b] = [i * sides, (i + 1) * sides];
      index.push(a + k, a + next, b + k, a + next, b + next, b + k);
    }
    const last = (count - 1) * sides;
    index.push(first, next, k, first + 1, last + k, last + next);
  }
  geometry.setIndex(index);

  const slices = Array.from({ length: count }, (): Slice => [0, 0, 0, 0, 0, 0]);
  const along = new THREE.Vector3();
  const side = new THREE.Vector3();
  const over = new THREE.Vector3();
  function shape(slice: (i: number, out: Slice) => void) {
    slices.forEach((out, i) => slice(i, out));
    for (let i = 0; i < count; i++) {
      const [x, y, z, wide, top, bottom] = slices[i];
      const before = slices[Math.max(0, i - 1)];
      const after = slices[Math.min(count - 1, i + 1)];
      along.set(after[0] - before[0], after[1] - before[1], after[2] - before[2]).normalize();
      side.crossVectors(up, along).normalize();
      over.crossVectors(along, side);
      for (let k = 0; k < sides; k++) {
        const angle = (k / sides) * Math.PI * 2;
        const across = Math.cos(angle) * wide;
        const rise = Math.sin(angle) * (Math.sin(angle) > 0 ? top : bottom);
        const at = (i * sides + k) * 3;
        points[at] = x + side.x * across + over.x * rise;
        points[at + 1] = y + side.y * across + over.y * rise;
        points[at + 2] = z + side.z * across + over.z * rise;
      }
    }
    for (const [cap, [x, y, z]] of [slices[0], slices[count - 1]].entries()) points.set([x, y, z], (first + cap) * 3);
    geometry.attributes.position.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  return { geometry, shape };
}

/** Bentuk diam dari irisan kunci. `up` = FRONT untuk bentuk yang berdiri. */
export function loft(keys: Slice[], count = keys.length * 3, sides = 14, up = Y) {
  const tube = createTube(count, sides, up);
  tube.shape((i, out) => between(keys, i / (count - 1), out));
  return tube.geometry;
}

/** Tungkai yang menggantung ke -y: daftar [turun, lebar, depan, belakang, geser depan]. */
export const limb = (keys: [down: number, wide: number, front: number, back: number, ahead?: number][], sides = 12) =>
  loft(keys.map(([down, wide, front, back, ahead = 0]): Slice => [0, -down, ahead, wide, front, back]), keys.length * 3, sides, FRONT);

/** Warnai tiap titik, misalnya buat belang. */
export function dye(geometry: THREE.BufferGeometry, color: (x: number, y: number, z: number) => THREE.Color) {
  const { position } = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) color(position.getX(i), position.getY(i), position.getZ(i)).toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}
