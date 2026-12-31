// Yang bergerak sendiri di sekitar Penjaga Abu: jubah compang-camping, rantai,
// bara beterbangan, pendar, dan jejak ayunan senjata.
import * as THREE from 'three';

const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const STEP = 1 / 60;

interface Knot {
  now: THREE.Vector3;
  was: THREE.Vector3;
  r: number;
  c: number;
}
/** Mengisi titik dalam dan luar pita di posisi `u` sepanjang ayunan. */
type Sample = (u: number, inner: THREE.Vector3, outer: THREE.Vector3) => void;
export type GlowFactory = ReturnType<typeof createGlowFactory>;

function softDot() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(0.3, 'rgba(255,255,255,0.45)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export function createGlowFactory() {
  const map = softDot();
  const make = (color: number, size: number) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sprite.scale.setScalar(size);
    return sprite;
  };
  make.map = map;
  return make;
}

/** Jubah: simulasi Verlet. Titik di ruang dunia, digambar di ruang `root`. */
export function createCape(root: THREE.Object3D, chest: THREE.Object3D, material: THREE.Material) {
  const columns = 11;
  const rows = 10;
  const width = 1.4;
  const top = vec(0, 1.04, -0.46);
  // Panjang tiap kolom beda-beda supaya ujungnya sobek.
  const lengths = [1.45, 1.9, 1.6, 2.05, 1.75, 1.5, 1.95, 2.1, 1.55, 1.85, 1.35];

  const points: Knot[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) points.push({ now: vec(), was: vec(), r, c });
  }
  const at = (r: number, c: number) => points[r * columns + c];
  const gap = (c: number) => lengths[c] / (rows - 1);
  const spread = (r: number) => (width * (1 + 0.55 * (r / (rows - 1)))) / (columns - 1);
  const links: [Knot, Knot, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (r + 1 < rows) links.push([at(r, c), at(r + 1, c), gap(c)]);
      if (c + 1 < columns) links.push([at(r, c), at(r, c + 1), spread(r)]);
      if (r + 2 < rows) links.push([at(r, c), at(r + 2, c), gap(c) * 2]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(points.length * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  // Lubang bekas terbakar.
  const holes = new Set(['5:2', '6:2', '7:7', '4:8', '8:4', '8:9']);
  const index: number[] = [];
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < columns; c++) {
      if (holes.has(`${r}:${c}`)) continue;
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
    const u = c / (columns - 1) - 0.5;
    pin.set(top.x + u * width, top.y - Math.abs(u) * 0.12, top.z + u * u * 0.5);
    return chest.localToWorld(pin);
  };

  function reset() {
    const back = vec(0, 0, -0.035).applyQuaternion(root.quaternion);
    for (const p of points) {
      p.now.copy(pinAt(p.c)).addScaledVector(back, p.r);
      p.now.y = Math.max(0.05, p.now.y - p.r * gap(p.c));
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
      delta.subVectors(p.now, p.was).multiplyScalar(0.92);
      p.was.copy(p.now);
      p.now.add(delta);
      p.now.y -= 9 * STEP * STEP;
      const gust = Math.sin(time * 1.4 + p.r * 0.55) + Math.sin(time * 2.7 + p.c * 0.8);
      p.now.x += gust * 0.4 * STEP * STEP;
      p.now.z += gust * 0.5 * STEP * STEP;
    }
    for (let pass = 0; pass < 5; pass++) {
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
    for (const p of points) {
      if (p.r === 0) continue;
      chest.worldToLocal(local.copy(p.now));
      // Tetap di belakang punggung dan kaki.
      const back = local.y > 0.35 ? -0.52 : -0.5;
      if (local.z > back && Math.abs(local.x) < 0.75 && local.y < 1.2) {
        local.z = back;
        p.now.copy(chest.localToWorld(local));
      }
      if (p.now.y < 0.05) p.now.y = 0.05;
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

/** Rantai menggantung dari titik `from` milik `node`. */
export function createChain(
  root: THREE.Object3D, node: THREE.Object3D, from: THREE.Vector3, count: number,
  material: THREE.Material, weight?: THREE.BufferGeometry,
) {
  const spacing = 0.1;
  const points = Array.from({ length: count + 1 }, () => ({ now: vec(), was: vec() }));
  const linkGeo = new THREE.TorusGeometry(0.058, 0.018, 6, 10);
  linkGeo.scale(1, 1.3, 1);
  const links = Array.from({ length: count }, () => {
    const mesh = new THREE.Mesh(linkGeo, material);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    return mesh;
  });
  const end = weight ? new THREE.Mesh(weight, material) : null;
  if (end) {
    end.castShadow = true;
    end.frustumCulled = false;
    root.add(end);
  }

  const pin = vec();
  const anchor = () => node.localToWorld(pin.copy(from));

  function reset() {
    points.forEach((p, i) => {
      p.now.copy(anchor());
      p.now.y = Math.max(0.05, p.now.y - i * spacing);
      p.was.copy(p.now);
    });
  }

  const delta = vec();
  function simulate() {
    points[0].now.copy(anchor());
    for (let i = 1; i <= count; i++) {
      const p = points[i];
      delta.subVectors(p.now, p.was).multiplyScalar(0.95);
      p.was.copy(p.now);
      p.now.add(delta);
      p.now.y -= 14 * STEP * STEP;
    }
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 0; i < count; i++) {
        const a = points[i].now;
        const b = points[i + 1].now;
        delta.subVectors(b, a);
        const d = delta.length() || 1e-4;
        delta.multiplyScalar((d - spacing) / d);
        if (i === 0) b.sub(delta);
        else {
          a.addScaledVector(delta, 0.5);
          b.addScaledVector(delta, -0.5);
        }
      }
    }
    for (const p of points) if (p.now.y < 0.05) p.now.y = 0.05;
  }

  const up = vec(0, 1, 0);
  const a = vec();
  const b = vec();
  function draw() {
    links.forEach((mesh, i) => {
      root.worldToLocal(a.copy(points[i].now));
      root.worldToLocal(b.copy(points[i + 1].now));
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(up, b.sub(a).normalize());
      if (i % 2) mesh.rotateY(Math.PI / 2);
    });
    if (end) root.worldToLocal(end.position.copy(points[count].now));
  }

  return { reset, simulate, draw };
}

/** Bara kecil di ruang `root`: asap anglo, retakan, dan pusaran sebelum nova. */
export function createMotes(root: THREE.Object3D, map: THREE.Texture, count = 110) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const motes = Array.from({ length: count }, () => ({ at: vec(0, -10, 0), v: vec(), age: 1, life: 1, pull: 0 }));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    map, size: 0.17, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;
  root.add(points);
  const tint = new THREE.Color();
  let cursor = 0;

  function spawn(at: THREE.Vector3, velocity: THREE.Vector3, life: number, pull = 0) {
    const mote = motes[cursor++ % count];
    mote.at.copy(at);
    mote.v.copy(velocity);
    mote.age = 0;
    mote.life = life;
    mote.pull = pull;
  }

  function update(dt: number, hot: boolean) {
    motes.forEach((mote, i) => {
      mote.age += dt;
      const k = mote.age / mote.life;
      if (k >= 1) {
        positions.set([0, -10, 0], i * 3);
        return;
      }
      if (mote.pull) {
        mote.v.x -= mote.at.x * mote.pull * dt;
        mote.v.z -= mote.at.z * mote.pull * dt;
        mote.v.y += (2.2 - mote.at.y) * mote.pull * 0.5 * dt;
        mote.v.multiplyScalar(1 - dt * 1.5);
      } else mote.v.y += dt * 0.5;
      mote.at.addScaledVector(mote.v, dt);
      positions.set([mote.at.x, mote.at.y, mote.at.z], i * 3);
      tint.setHex(hot ? 0xff4a22 : 0xff9a3c).multiplyScalar(Math.sin(Math.PI * Math.min(1, k * 0.85 + 0.15)));
      colors.set([tint.r, tint.g, tint.b], i * 3);
    });
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  }

  return { spawn, update };
}

/** Pita jejak ayunan. `sample(u, inner, outer)` mengisi dua titik di lintasan. */
export function createTrail(root: THREE.Object3D, steps = 28) {
  const positions = new Float32Array((steps + 1) * 6);
  const colors = new Float32Array((steps + 1) * 6);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const index: number[] = [];
  for (let i = 0; i < steps; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  root.add(mesh);
  const inner = vec();
  const outer = vec();
  const tint = new THREE.Color(0xff6a24);

  return function show(from: number, to: number, strength: number, sample: Sample) {
    mesh.visible = strength > 0.01 && to > from;
    if (!mesh.visible) return;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      sample(from + (to - from) * t, inner, outer);
      positions.set([inner.x, inner.y, inner.z, outer.x, outer.y, outer.z], i * 6);
      const fade = strength * t * t;
      colors.set([tint.r * fade * 0.15, tint.g * fade * 0.15, tint.b * fade * 0.15, tint.r * fade, tint.g * fade, tint.b * fade], i * 6);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  };
}
