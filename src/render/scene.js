import * as THREE from 'three';

export function createStage(canvas, radius) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14171d);
  scene.fog = new THREE.Fog(0x14171d, 18, 48);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 120);

  scene.add(new THREE.HemisphereLight(0x8fa3c4, 0x2a2018, 1.3));
  const moon = new THREE.DirectionalLight(0xc8d6f0, 2.2);
  moon.position.set(-9, 16, 7);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1536, 1536);
  const span = radius + 3;
  Object.assign(moon.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: 45 });
  scene.add(moon);

  // Cahaya tepi dari arah seberang bulan, biar siluet boss kebaca.
  const rim = new THREE.DirectionalLight(0xff9a62, 1.4);
  rim.position.set(10, 6, -9);
  scene.add(rim);

  const stone = new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24252a, roughness: 1 });

  const floor = new THREE.Mesh(new THREE.CircleGeometry(radius + 9, 72), dark);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Lantai arena dari potongan cincin, biar gerak pemain gampang kebaca.
  const tones = [0x3d3e44, 0x36373d, 0x424249];
  for (let ring = 0; ring < 6; ring++) {
    const inner = (radius / 6) * ring;
    const outer = (radius / 6) * (ring + 1);
    const count = Math.max(6, ring * 9);
    for (let i = 0; i < count; i++) {
      const gap = 0.012 / Math.max(1, ring);
      const geo = new THREE.RingGeometry(inner + 0.03, outer - 0.03, 6, 1, (i / count) * Math.PI * 2 + gap, (Math.PI * 2) / count - gap * 2);
      const tile = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: tones[(i * 7 + ring * 3) % 3], roughness: 0.92 }));
      tile.rotation.x = -Math.PI / 2;
      tile.position.y = 0.01;
      tile.receiveShadow = true;
      scene.add(tile);
    }
  }

  const curb = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.25, 0.18, 8, 96), stone);
  curb.rotation.x = Math.PI / 2;
  curb.position.y = 0.08;
  scene.add(curb);

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const height = 2.5 + ((i * 37) % 11) * 0.45;
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.95, height, 7), stone);
    pillar.position.set(Math.sin(a) * (radius + 7), height / 2, Math.cos(a) * (radius + 7));
    pillar.rotation.z = (((i * 13) % 7) - 3) * 0.02;
    pillar.castShadow = true;
    scene.add(pillar);
  }

  const flames = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.sin(a) * (radius + 3.5);
    const z = Math.cos(a) * (radius + 3.5);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.25, 1.1, 8), dark);
    bowl.position.set(x, 0.55, z);
    scene.add(bowl);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.9, 7), flameMat);
    flame.position.set(x, 1.55, z);
    const light = new THREE.PointLight(0xff7a22, 60, 16, 2);
    light.position.set(x, 2.1, z);
    scene.add(flame, light);
    flames.push({ flame, light, seed: i * 1.7 });
  }

  const count = 220;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions.set([(Math.random() - 0.5) * 34, Math.random() * 7, (Math.random() - 0.5) * 34], i * 3);
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({ color: 0xff9a45, size: 0.06, transparent: true, opacity: 0.8 }));
  scene.add(embers);

  function update(time, dt) {
    for (const { flame, light, seed } of flames) {
      const flicker = Math.sin(time * 11 + seed) * 0.5 + Math.sin(time * 23 + seed * 3) * 0.5;
      flame.scale.set(1, 1 + flicker * 0.22, 1);
      light.intensity = 60 + flicker * 14;
    }
    const pos = emberGeo.attributes.position;
    for (let i = 0; i < count; i++) {
      let y = pos.getY(i) + dt * (0.25 + (i % 5) * 0.08);
      if (y > 7) y = 0;
      pos.setY(i, y);
      pos.setX(i, pos.getX(i) + Math.sin(time + i) * dt * 0.15);
    }
    pos.needsUpdate = true;
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  return { renderer, scene, camera, update };
}
