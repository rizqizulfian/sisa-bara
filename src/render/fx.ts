import * as THREE from 'three';
import type { HitShape } from '../sim/types.ts';
import { isMesh } from './batch.ts';
import { GHOSTS } from './post.ts';
import { createParticles } from './particles.ts';

type Animate = (k: number, dt: number) => void;

export function createEffects(scene: THREE.Scene) {
  const live: { object: THREE.Object3D; life: number; age: number; update: Animate }[] = [];
  const particles = createParticles(scene);
  const ringGeo = new THREE.RingGeometry(0.86, 1, 64);
  // Bilah cahaya memanjang di sumbu x, runcing di kedua ujung.
  const cutGeo = new THREE.OctahedronGeometry(1).scale(0.75, 0.045, 0.045);
  const AXIS_X = new THREE.Vector3(1, 0, 0);

  // Bahan contoh yang ga pernah dibuang: menahan shadernya tetap siap, jadi efek
  // pertama (dan tiap efek setelah jeda) ga bikin game tersendat.
  for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
    const sample = new THREE.Mesh(cutGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side }));
    sample.visible = false;
    scene.add(sample);
  }

  function add(object: THREE.Object3D, life: number, update: Animate) {
    scene.add(object);
    live.push({ object, life, age: 0, update });
  }

  const tone = new THREE.Color();
  const at = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const spread = (range: number) => (Math.random() - 0.5) * range;

  /** Hantaman di pelataran basah: kabut debu, tetes air yang muncrat, dan serpih bara. */
  function dust(x: number, z: number, amount: number, reach = 1.6) {
    for (let i = 0; i < amount; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = Math.random() * reach;
      at.set(x + spread(0.4), 0.15, z + spread(0.4));
      velocity.set(Math.sin(a) * speed * 1.6, 0.4 + Math.random() * 0.8, Math.cos(a) * speed * 1.6);
      particles.emit({ at, velocity, life: 0.6 + Math.random() * 0.6, size: 0.22, grow: 3.2, drag: 2.6, alpha: 0.2, color: tone.set(0x8fa3ad) });
      velocity.set(Math.sin(a) * (1 + speed), 2.5 + Math.random() * 4.5, Math.cos(a) * (1 + speed));
      particles.emit({ at, velocity, life: 0.5 + Math.random() * 0.5, size: 0.022, stretch: 0.5, gravity: 13, alpha: 0.75, glow: 0.5, color: tone.set(0xbfe2f0) });
      if (i % 3) continue;
      velocity.set(Math.sin(a) * speed, 1 + Math.random() * 3, Math.cos(a) * speed);
      particles.emit({ at, velocity, life: 0.8 + Math.random() * 1.2, size: 0.03, gravity: 1.2, drag: 1.4, sway: 0.15, glow: 1, color: tone.set(0xff7a2a).multiplyScalar(4) });
    }
  }

  function sparks(x: number, y: number, z: number, color: number, amount: number) {
    for (let i = 0; i < amount; i++) {
      velocity.set(spread(1), Math.random() - 0.2, spread(1)).normalize().multiplyScalar(4 + Math.random() * 6);
      particles.emit({ at: at.set(x, y, z), velocity, life: 0.22 + Math.random() * 0.2, size: 0.028, stretch: 0.9, gravity: 14, glow: 1, color: tone.set(color).multiplyScalar(2.5) });
    }
  }

  /** Bara kecil yang terus naik dari badan boss. */
  let emberClock = 0;
  function embers(x: number, y: number, z: number, dt: number, rate: number) {
    emberClock += dt * rate;
    for (; emberClock >= 1; emberClock--) {
      velocity.set(spread(0.5), 0.5 + Math.random() * 0.9, spread(0.5));
      particles.emit({ at: at.set(x + spread(1.6), y + spread(1.8), z + spread(1.6)), velocity, life: 1.4 + Math.random() * 1.8, size: 0.018 + Math.random() * 0.018, sway: 0.22, glow: 1, color: tone.set(0xff6a20).multiplyScalar(3.5) });
    }
  }

  // Bayangan sisa badan selama i-frame, supaya kebalnya kelihatan.
  function ghost(source: THREE.Object3D, color: number, life = 0.24) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false });
    // Cuma mesh yang disalin. Lampu jangan ikut: jumlah lampu berubah = semua shader dibuat ulang.
    const copy = new THREE.Group();
    source.updateMatrixWorld(true);
    source.traverseVisible((node) => {
      if (!isMesh(node) || node.userData.effect) return;
      const mesh = new THREE.Mesh(node.geometry, mat);
      mesh.layers.set(GHOSTS);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(node.matrixWorld);
      mesh.frustumCulled = node.frustumCulled;
      copy.add(mesh);
    });
    add(copy, life, (k) => (mat.opacity = 0.35 * (1 - k)));
  }

  function ring(x: number, z: number, radius: number, color: number, life = 0.45) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.06, z);
    add(mesh, life, (k) => {
      mesh.scale.setScalar(radius * (0.25 + 0.75 * (1 - (1 - k) ** 3)));
      mat.opacity = 0.9 * (1 - k);
    });
  }

  // Percikan yang menyembur ke satu arah, bukan ke segala penjuru.
  function spray(x: number, y: number, z: number, dir: THREE.Vector3Like, color: number, amount: number, power = 1) {
    for (let i = 0; i < amount; i++) {
      velocity.set(dir.x + spread(0.75), dir.y + spread(0.75) + 0.08, dir.z + spread(0.75)).normalize().multiplyScalar((5 + Math.random() * 9) * power);
      particles.emit({ at: at.set(x, y, z), velocity, life: 0.22 + Math.random() * 0.3, size: 0.022 + Math.random() * 0.014, stretch: 0.8, gravity: 12, drag: 2, glow: 1, color: tone.set(color).multiplyScalar(3) });
    }
  }

  // Goresan terang di titik kena, memanjang searah ayunan.
  function cut(x: number, y: number, z: number, dir: THREE.Vector3Like, color: number, size = 1) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    const mesh = new THREE.Mesh(cutGeo, mat);
    mesh.position.set(x, y, z);
    mesh.quaternion.setFromUnitVectors(AXIS_X, new THREE.Vector3(dir.x, dir.y, dir.z).normalize());
    add(mesh, 0.2, (k) => {
      mesh.scale.set(size * (0.5 + 1.3 * (1 - (1 - k) ** 3)), size * (1 - k), size * (1 - k));
      mat.opacity = 1 - k * k;
    });
  }

  // Garis angin di belakang badan: nunjukin dari mana ke mana dodge-nya.
  function streaks(x: number, z: number, dirX: number, dirZ: number, color: number, amount: number) {
    const along = new THREE.Vector3(dirX, 0, dirZ).normalize();
    for (let i = 0; i < amount; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(cutGeo, mat);
      const side = (Math.random() - 0.5) * 1.1;
      const back = Math.random() * 0.7;
      mesh.position.set(x - along.z * side - along.x * back, 0.25 + Math.random() * 1.5, z + along.x * side - along.z * back);
      mesh.quaternion.setFromUnitVectors(AXIS_X, along);
      const length = 0.7 + Math.random() * 0.9;
      add(mesh, 0.24 + Math.random() * 0.14, (k, dt) => {
        mesh.position.addScaledVector(along, dt * 3.5 * (1 - k));
        mesh.scale.set(length * (1 - k * 0.6), 0.28, 0.28);
        mat.opacity = 0.65 * (1 - k);
      });
    }
  }

  // Debu yang tertinggal ke belakang saat kaki menolak.
  function kick(x: number, z: number, dirX: number, dirZ: number, amount: number) {
    for (let i = 0; i < amount; i++) {
      const speed = 1 + Math.random() * 4;
      const aside = spread(1.8);
      at.set(x + spread(0.4), 0.12, z + spread(0.4));
      velocity.set(-dirX * speed - dirZ * aside, 0.7, -dirZ * speed + dirX * aside);
      particles.emit({ at, velocity, life: 0.4 + Math.random() * 0.4, size: 0.14, grow: 3, drag: 2.5, alpha: 0.18, color: tone.set(0x9fb2bb) });
      velocity.y = 1.5 + Math.random() * 2.5;
      particles.emit({ at, velocity, life: 0.35 + Math.random() * 0.3, size: 0.018, stretch: 0.5, gravity: 12, alpha: 0.7, glow: 0.5, color: tone.set(0xbfe2f0) });
    }
  }

  function update(dt: number) {
    particles.update(dt);
    for (let i = live.length - 1; i >= 0; i--) {
      const item = live[i];
      item.age += dt;
      const k = item.age / item.life;
      if (k >= 1) {
        scene.remove(item.object);
        item.object.traverse((node) => isMesh(node) && node.material.dispose());
        live.splice(i, 1);
      } else item.update(k, dt);
    }
  }

  return { emit: particles.emit, dust, sparks, embers, ghost, ring, spray, cut, streaks, kick, update };
}

// Garis bantu area serangan boss (bisa dimatikan di panel tuning).
export function createTelegraph(scene: THREE.Scene) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xff4b33, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.045;
  mesh.visible = false;
  scene.add(mesh);
  let key = '';

  return function show(shape: HitShape | null, strength: number) {
    mesh.visible = Boolean(shape);
    if (!shape) return;
    const arc = shape.shape === 'arc' ? shape.arc : Math.PI * 2;
    const next = `${shape.range}:${arc}`;
    if (next !== key) {
      key = next;
      mesh.geometry.dispose();
      // Setelah rebah, sudut -90° di lingkaran menghadap +z.
      mesh.geometry = new THREE.CircleGeometry(shape.range, 48, -Math.PI / 2 - arc / 2, arc);
    }
    mesh.position.x = shape.x;
    mesh.position.z = shape.z;
    mesh.rotation.z = shape.shape === 'arc' ? shape.facing : 0;
    mat.opacity = 0.08 + 0.3 * strength;
  };
}

// Jejak pedang: pita dari posisi bilah beberapa saat terakhir, memudar ke ekor.
export function createSwordTrail(scene: THREE.Scene) {
  const HISTORY = 24;
  // Tiap jarak antar frame dihaluskan jadi beberapa ruas, supaya busurnya ga patah-patah.
  const SMOOTH = 4;
  const SAMPLES = (HISTORY - 1) * SMOOTH + 1;
  const LIFE = 0.17;
  const positions = new Float32Array(SAMPLES * 6);
  const colors = new Float32Array(SAMPLES * 6);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const index: number[] = [];
  for (let i = 0; i + 1 < SAMPLES; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  mesh.frustumCulled = false;
  scene.add(mesh);
  type Sample = { base: THREE.Vector3; tip: THREE.Vector3; age: number };
  const history: Sample[] = [];
  const spare = Array.from({ length: HISTORY + 1 }, (): Sample => ({ base: new THREE.Vector3(), tip: new THREE.Vector3(), age: 0 }));
  const tint = new THREE.Color();
  let wasActive = false;
  const base0 = new THREE.Vector3();
  const tip0 = new THREE.Vector3();
  const spline = (out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number) => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const m0 = (c[axis] - a[axis]) / 2;
      const m1 = (d[axis] - b[axis]) / 2;
      const gap = b[axis] - c[axis];
      out[axis] = b[axis] + t * (m0 + t * (-3 * gap - 2 * m0 - m1 + t * (2 * gap + m0 + m1)));
    }
  };

  return function update(dt: number, active: boolean, base: THREE.Vector3, tip: THREE.Vector3, color: number) {
    for (const item of history) item.age += dt;
    // Tebasan baru mulai dari jejak kosong, ga tersambung ke tebasan sebelumnya.
    if (active && !wasActive) {
      while (history.length) spare.push(history.pop()!);
      tint.set(color);
    }
    wasActive = active;
    if (active && dt > 0) {
      const item = spare.pop()!;
      item.base.copy(base);
      item.tip.copy(tip);
      item.age = 0;
      history.unshift(item);
    }
    while (history.length > HISTORY || (history.length && history.at(-1)!.age > LIFE)) spare.push(history.pop()!);
    mesh.visible = history.length > 1;
    if (!mesh.visible) return;
    for (let i = 0; i < SAMPLES; i++) {
      const end = history.length - 1;
      const at = Math.min(Math.floor(i / SMOOTH), end);
      const t = at === end ? 0 : (i % SMOOTH) / SMOOTH;
      const a = history[Math.max(0, at - 1)];
      const b = history[at];
      const c = history[Math.min(end, at + 1)];
      const d = history[Math.min(end, at + 2)];
      spline(base0, a.base, b.base, c.base, d.base, t);
      spline(tip0, a.tip, b.tip, c.tip, d.tip, t);
      const left = Math.max(0, 1 - (b.age + (c.age - b.age) * t) / LIFE);
      // Ekornya meruncing ke lintasan ujung pedang, jadi arah tebasannya kebaca.
      base0.lerp(tip0, 0.9 * (1 - left));
      base0.toArray(positions, i * 6);
      tip0.toArray(positions, i * 6 + 3);
      const fade = 0.6 * left ** 1.3;
      for (let j = 0; j < 3; j++) {
        const channel = j === 0 ? tint.r : j === 1 ? tint.g : tint.b;
        colors[i * 6 + j] = channel * fade * 0.2;
        colors[i * 6 + 3 + j] = channel * fade;
      }
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  };
}
