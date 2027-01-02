// Yang muncul gara-gara skill Raja Berkuda: pasukan tengkorak dan lingkaran duel kehormatan.
import * as THREE from 'three';
import { batchJoints } from './batch.ts';
import { clamp01, smooth } from './hero-math.ts';
import { RIDER } from '../sim/tuning.ts';
import type { Duel } from '../sim/types.ts';

function skeleton(bone: THREE.Material, dark: THREE.Material, eyes: THREE.Material) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const add = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, material = bone) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const limb = (x: number, y: number) => {
    const node = new THREE.Group();
    node.position.set(x, y, 0);
    body.add(node);
    return node;
  };
  add(body, 0.07, 0.6, 0.07, 0, 0.98, -0.02); // tulang belakang
  for (let i = 0; i < 3; i++) add(body, 0.34 - i * 0.05, 0.05, 0.18, 0, 1.22 - i * 0.12, 0.02);
  add(body, 0.26, 0.09, 0.14, 0, 0.72, 0);
  add(body, 0.26, 0.24, 0.24, 0, 1.52, 0);
  add(body, 0.16, 0.08, 0.16, 0, 1.37, 0.04);
  for (const s of [-1, 1]) add(body, 0.065, 0.065, 0.02, s * 0.065, 1.53, 0.125, eyes);
  const legs = [-1, 1].map((s) => {
    const leg = limb(s * 0.1, 0.72);
    add(leg, 0.07, 0.72, 0.07, 0, -0.35, 0);
    add(leg, 0.1, 0.05, 0.2, 0, -0.69, 0.05);
    return leg;
  });
  const off = limb(0.23, 1.22);
  add(off, 0.06, 0.55, 0.06, 0, -0.26, 0);
  const arm = limb(-0.23, 1.22);
  add(arm, 0.06, 0.55, 0.06, 0, -0.26, 0);
  add(arm, 0.04, 0.07, 0.75, 0, -0.52, 0.34, dark);
  batchJoints(root);
  return { root, body, legs, arm, off };
}

export function createSkills(scene: THREE.Scene) {
  const bone = new THREE.MeshStandardMaterial({ color: 0xd8d1bc, roughness: 0.8, emissive: 0x181408, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.4, metalness: 0.7 });
  const eyes = [0xff7a1c, 0x35b6ff].map((color) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), toneMapped: false }));
  const pool = Array.from({ length: RIDER.army.count * 2 }, (_, i) => {
    const model = skeleton(bone, dark, eyes[Math.floor(i / RIDER.army.count)]);
    model.root.visible = false;
    scene.add(model.root);
    return model;
  });

  // Dinding api setinggi lutut orang, memudar ke atas.
  const wall = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, power: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float time; uniform float power;
      void main() {
        float lick = 0.5 + 0.25 * sin(vUv.x * 160.0 + time * 7.0) + 0.25 * sin(vUv.x * 67.0 - time * 11.0);
        float a = pow(clamp(1.0 - vUv.y / (0.35 + lick * 0.65), 0.0, 1.0), 1.5) * power;
        gl_FragColor = vec4(mix(vec3(2.6, 0.5, 0.05), vec3(3.0, 1.8, 0.3), a) * a, a);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.3, 96, 1, true).translate(0, 0.65, 0), wall);
  const line = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa21c).multiplyScalar(2), transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  line.rotation.x = -Math.PI / 2;
  ring.visible = line.visible = false;
  scene.add(ring, line);
  let clock = 0;

  function update(duel: Duel | null, dt: number) {
    clock += dt;
    const arena = duel?.arena ?? null;
    const power = wall.uniforms.power;
    power.value += ((arena ? 1 : 0) - power.value) * Math.min(1, dt * 8);
    wall.uniforms.time.value = clock;
    ring.visible = line.visible = duel !== null && power.value > 0.02;
    if (arena) {
      ring.position.set(arena.x, 0, arena.z);
      ring.scale.set(arena.radius, 1, arena.radius);
      line.position.set(arena.x, 0.05, arena.z);
      line.scale.setScalar(arena.radius);
    }
    line.material.opacity = power.value;

    for (const { root } of pool) root.visible = false;
    for (const bones of duel?.army ?? []) {
      const { root, body, legs, arm, off } = pool[bones.id];
      root.visible = true;
      root.position.set(bones.x, 0, bones.z);
      root.rotation.y = bones.facing;
      // Bangkit dari bawah air, dan rontok lagi saat tumbang.
      const risen = bones.state === 'rise' ? smooth(clamp01(bones.time / RIDER.army.rise)) : 1;
      const fall = bones.state === 'dead' ? smooth(clamp01(bones.time / RIDER.army.fade)) : 0;
      body.position.y = -1.7 * (1 - risen) - fall * 0.5;
      body.rotation.x = -1.45 * fall;
      body.scale.setScalar(1 - fall * 0.5);
      const step = bones.state === 'walk' ? Math.sin(bones.age * 10 + bones.id) : 0;
      legs[0].rotation.x = step * 0.6;
      legs[1].rotation.x = -step * 0.6;
      off.rotation.x = -step * 0.5;
      const windup = bones.state === 'windup' ? smooth(clamp01(bones.time / RIDER.army.windup)) : 0;
      const swung = bones.state === 'recover' ? 1 - smooth(clamp01(bones.time / RIDER.army.recover)) : 0;
      arm.rotation.x = -2.5 * windup - 0.6 * swung + step * 0.4;
    }
  }

  return { update };
}
