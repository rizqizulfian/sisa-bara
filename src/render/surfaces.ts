// Tekstur dan langit dari noise, ga ada file gambar.
import * as THREE from 'three';

type Shade = (u: number, v: number) => number[];
type Height = (u: number, v: number) => number;
/** Mengembalikan [roughness, metalness]. */
type Finish = (u: number, v: number, height: number) => number[];

// Value noise yang nyambung di tepi, jadi teksturnya bisa diulang.
const hash = (x: number, y: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function noise(u: number, v: number, period: number) {
  const x = u * period, y = v * period;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = (x - x0) ** 2 * (3 - 2 * (x - x0));
  const fy = (y - y0) ** 2 * (3 - 2 * (y - y0));
  const at = (i: number, j: number) => hash(i % period, j % period);
  return lerp(lerp(at(x0, y0), at(x0 + 1, y0), fx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx), fy);
}
export function fbm(u: number, v: number, period: number, octaves = 5) {
  let sum = 0, amp = 0.5, total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise(u, v, period << o) * amp;
    total += amp;
    amp *= 0.55;
  }
  return sum / total;
}
export function texture(shade: Shade, color = true, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) image.data.set([...shade(x / size, y / size), 255], (y * size + x) * 4);
  }
  ctx.putImageData(image, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  if (color) map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const mix = (a: number[], b: number[], t: number) => a.map((c, i) => lerp(c, b[i], t));

function dataTexture(data: Uint8Array, size: number) {
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
// Satu peta ketinggian jadi normal map + peta gabungan (R = AO, G = roughness, B = metalness).
export function surface(height: Height, strength: number, finish: Finish, size = 512) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x / size, y / size);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  const normal = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      normal.set([nx, ny, 1].map((c) => ((c / len) * 0.5 + 0.5) * 255).concat(255), i);
      // Lebih rendah dari sekitarnya = ceruk = gelap.
      let around = 0;
      for (const d of [4, 10]) around += at(x + d, y) + at(x - d, y) + at(x, y + d) + at(x, y - d);
      const ao = clamp01(1 - Math.max(0, around / 8 - at(x, y)) * 5);
      const [rough, metal] = finish(x / size, y / size, at(x, y));
      orm.set([ao, clamp01(rough), clamp01(metal), 1].map((c) => c * 255), i);
    }
  }
  const packed = dataTexture(orm, size);
  return { normalMap: dataTexture(normal, size), aoMap: packed, roughnessMap: packed, metalnessMap: packed, roughness: 1, metalness: 1 };
}

// Langit HDR buatan: nilai bulan jauh di atas 1, jadi pantulannya beneran silau.
const HORIZON = [0.05, 0.105, 0.155];
export function createSky(moonDir: THREE.Vector3Like, width = 1024) {
  const rows = width / 2;
  const data = new Uint16Array(width * rows * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < rows; j++) {
    const lat = ((j + 0.5) / rows - 0.5) * Math.PI;
    for (let i = 0; i < width; i++) {
      const lon = ((i + 0.5) / width - 0.5) * Math.PI * 2;
      const x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon);
      let c = HORIZON;
      if (y > 0) {
        c = mix(HORIZON, [0.008, 0.02, 0.045], Math.min(1, y * 1.5));
        const facing = Math.max(0, x * moonDir.x + y * moonDir.y + z * moonDir.z);
        const halo = facing ** 24 * 0.35 + facing ** 400 * 2;
        const u = (x / (y + 0.16)) * 0.045 + 0.5, v = (z / (y + 0.16)) * 0.045 + 0.5;
        const cloud = clamp01((fbm(u, v, 16) - 0.46) * 4) * clamp01(y * 9);
        const disc = clamp01((facing - 0.9985) / 0.0004) * 45;
        c = c.map((v0, k) => v0 + disc * (1 - cloud * 0.9) + halo * [0.6, 0.8, 1][k] * (1 - cloud * 0.4));
        c = mix(c, [0.10, 0.17, 0.235].map((v0) => v0 * (1 + halo * 5)), cloud * 0.75);
      } else c = mix(HORIZON, [0.012, 0.03, 0.045], clamp01((-y - 0.15) * 3));
      data.set([half(c[0]), half(c[1]), half(c[2]), half(1)], (j * width + i) * 4);
    }
  }
  const sky = new THREE.DataTexture(data, width, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.colorSpace = THREE.LinearSRGBColorSpace;
  sky.wrapS = THREE.RepeatWrapping;
  sky.minFilter = sky.magFilter = THREE.LinearFilter;
  sky.needsUpdate = true;
  return sky;
}
export const gray = (v: number) => [v, v, v].map((c) => clamp01(c) * 255);
