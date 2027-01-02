import * as THREE from 'three';
import { batchStatic } from './batch.ts';
import { softenShadows } from './light.ts';
import { clamp01, createSky, fbm, gray, lerp, mix, noise, surface, texture } from './surfaces.ts';

// Balai Lonceng Tenggelam: pelataran karam dengan lonceng raksasa yang jatuh.
export function createStage(canvas: HTMLCanvasElement, radius: number) {
  softenShadows();
  // Tepi sudah dihaluskan di jalur HDR (post.ts), kanvasnya sendiri ga perlu.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, 1.15);
  renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const sky = 0x3c657f;
  scene.background = scene.environment = createSky(new THREE.Vector3(-9, 16, 7).normalize());
  scene.environmentIntensity = 1.5;
  scene.fog = new THREE.Fog(sky, 24, 85);
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 140);

  scene.add(new THREE.HemisphereLight(0xa9cbe4, 0x14222c, 0.45));
  const moon = new THREE.DirectionalLight(0xcfe4ff, 2.0);
  moon.position.set(-9, 16, 7);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1728, 1728);
  const span = radius + 3;
  Object.assign(moon.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: 45 });
  scene.add(moon);
  const rim = new THREE.DirectionalLight(0x7fd0e0, 0.4);
  rim.position.set(10, 6, -9);
  scene.add(rim);

  let s = 7;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // Belang batu dan lumut, plus kekasaran permukaan.
  const grain = texture((u, v) => {
    const blotch = clamp01((fbm(u, v, 4) - 0.5) * 2.6 + 0.5);
    const speck = fbm(u + 0.37, v + 0.11, 32, 3);
    const moss = clamp01((fbm(u + 0.61, v + 0.83, 5) - 0.54) * 7);
    const base = mix([150, 156, 160], [255, 255, 255], blotch).map((c) => c * (0.8 + speck * 0.4));
    return mix(base, [105, 160, 125], moss * 0.8).map((c) => Math.min(255, c));
  });
  // Retakan: garis tipis di mana noise melewati nilai tengah.
  const crack = (u: number, v: number) => clamp01(1 - Math.abs(fbm(u + 0.21, v + 0.47, 3, 4) - 0.5) * 60) * clamp01((fbm(u + 0.7, v + 0.3, 4, 2) - 0.45) * 6);
  const rock = surface(
    (u, v) => fbm(u, v, 8, 6) - crack(u, v) * 0.09 - clamp01((noise(u, v, 40) - 0.8) * 5) * 0.08,
    9,
    (u, v, h) => [0.98 - clamp01((0.52 - h) * 4) * 0.5, 0],
  );
  const mat = (color: number, extra?: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ color, flatShading: true, map: grain, ...rock, ...extra });
  const stone = mat(0x7d909c);
  const moss = mat(0x55756c);
  const fibre = (u: number, v: number) => noise(u, v * 0.08, 50) * 0.6 + fbm(u, v, 5) * 0.4;
  const plank = texture((u, v) => gray(0.35 + fibre(u, v) * 0.7));
  const wood = mat(0x4a423a, { map: plank, ...surface(fibre, 4, (u, v, h) => [0.95 - h * 0.25, 0], 256) });
  const rust = (u: number, v: number) => clamp01((fbm(u, v, 4) - 0.48) * 5);
  const patina = texture((u, v) => {
    const drip = fbm(u, v * 0.25, 24, 3);
    return mix([176, 140, 84], [86, 176, 152], rust(u, v)).map((c) => Math.min(255, c * (0.65 + drip * 0.7)));
  }, true, 512);
  // Karat menonjol, kasar, bukan logam. Perunggu yang tersisa licin.
  const metal = surface(
    (u, v) => rust(u, v) * (0.12 + fbm(u, v, 24, 4) * 0.35) + fbm(u, v, 6, 3) * 0.2,
    5,
    (u, v) => [lerp(0.32, 0.92, rust(u, v)), lerp(1, 0.1, rust(u, v))],
  );
  for (const map of new Set([patina, metal.normalMap, metal.aoMap])) map.repeat.set(3, 1);
  const bronze = mat(0xffffff, { map: patina, ...metal, side: THREE.DoubleSide, flatShading: false });
  const decor = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = decor) => {
    if (geo instanceof THREE.BoxGeometry) {
      // Skala UV ikut ukuran balok, biar teksturnya ga melar.
      const { width: w, height: h, depth: d } = geo.parameters;
      const { uv } = geo.attributes;
      const shift = rand();
      for (let k = 0; k < uv.count; k++) {
        const face = k >> 3;
        uv.setXY(k, uv.getX(k) * (face === 0 ? d : w) / 3.6 + shift, uv.getY(k) * (face === 1 ? d : h) / 3.6 + shift);
      }
    }
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    parent.add(o);
    return o;
  };

  // Ubin batu di bawah air, masih bundar dan rata.
  const tones = [0x7a8e96, 0x657880, 0x8a9a9c];
  const slabs = tones.map((): { position: number[]; uv: number[] } => ({ position: [], uv: [] }));
  const rings = Math.round(radius / 2.8);
  for (let ring = 0; ring < rings; ring++) {
    const inner = (radius / rings) * ring;
    const outer = (radius / rings) * (ring + 1);
    const count = Math.max(6, ring * 9);
    for (let i = 0; i < count; i++) {
      const gap = 0.02 / Math.max(1, ring);
      const geo = new THREE.RingGeometry(inner + 0.05, outer - 0.05, 6, 1, (i / count) * Math.PI * 2 + gap + ring * 0.13, (Math.PI * 2) / count - gap * 2).toNonIndexed();
      const slab = slabs[(i * 7 + ring * 3) % 3];
      const { position } = geo.attributes;
      for (let k = 0; k < position.count; k++) {
        slab.position.push(position.getX(k), position.getY(k), 0);
        // UV pakai koordinat dunia, biar skala noise sama di semua cincin.
        slab.uv.push(position.getX(k) / 7, position.getY(k) / 7);
      }
    }
  }
  // Satu mesh per warna, jadi seluruh lantai cuma tiga draw call.
  slabs.forEach(({ position, uv }, i) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, k) => (k % 3 === 2 ? 1 : 0)), 3));
    const mesh = new THREE.Mesh(geo, mat(tones[i], { roughness: 0.75 }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.01;
    mesh.receiveShadow = true;
    scene.add(mesh);
  });

  // Gelombang air dari kemiringan noise.
  const slope = (u: number, v: number) => {
    const e = 1 / 256;
    const dx = fbm((u + e) % 1, v, 6, 4) - fbm((u - e + 1) % 1, v, 6, 4);
    const dy = fbm(u, (v + e) % 1, 6, 4) - fbm(u, (v - e + 1) % 1, 6, 4);
    const n = new THREE.Vector3(-dx * 14, -dy * 14, 1).normalize();
    return [n.x, n.y, n.z].map((c) => (c * 0.5 + 0.5) * 255);
  };
  const waves = texture(slope, false);
  waves.repeat.set(11, 11);

  // Lapisan air di atas segalanya yang di bawah nol. Pantulannya digambar post.ts.
  const reflection = { map: { value: null as THREE.Texture | null }, matrix: { value: new THREE.Matrix4() } };
  const waterMaterial = new THREE.MeshStandardMaterial({
    color: 0x173346, roughness: 0.24, metalness: 0, transparent: true, opacity: 0.58, depthWrite: false,
    normalMap: waves, normalScale: new THREE.Vector2(0.13, 0.13), envMapIntensity: 0.25,
  });
  waterMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.mirrorMap = reflection.map;
    shader.uniforms.mirrorMatrix = reflection.matrix;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 mirrorMatrix;\nvarying vec4 vMirror;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvMirror = mirrorMatrix * modelMatrix * vec4(transformed, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D mirrorMap;\nvarying vec4 vMirror;')
      .replace('#include <opaque_fragment>', `
        vec3 ripple = normal - nonPerturbedNormal;
        vec2 mirrorAt = vMirror.xy / vMirror.w + ripple.xy * vec2(0.14, 0.26);
        vec3 mirrored = min(texture2D(mirrorMap, mirrorAt).rgb, vec3(6.0));
        // Makin mendatar arah pandang, makin seperti cermin.
        float grazing = 1.0 - saturate(dot(geometryViewDir, normal));
        float shine = 0.1 + 0.8 * pow(grazing, 3.0);
        float cover = shine + diffuseColor.a * (1.0 - shine);
        outgoingLight = (outgoingLight * diffuseColor.a * (1.0 - shine) + mirrored * shine) / cover;
        diffuseColor.a = cover;
        #include <opaque_fragment>`);
  };
  const water = new THREE.Mesh(new THREE.CircleGeometry(90, 96), waterMaterial);
  water.rotation.x = -Math.PI / 2;
  // Semua yang menempel di permukaan air; ga ikut terpantul.
  const surfaceLayer = new THREE.Group();
  surfaceLayer.position.y = 0.025;
  surfaceLayer.add(water);
  scene.add(surfaceLayer);

  // Bibir arena: batu-batu rendah yang patah.
  const curb = Math.round(radius * 4.57);
  for (let i = 0; i < curb; i++) {
    const a = (i / curb) * Math.PI * 2;
    if (rand() < 0.18) continue;
    const b = add(new THREE.BoxGeometry(1.15, 0.2 + rand() * 0.2, 0.45), rand() < 0.4 ? moss : stone,
      Math.sin(a) * (radius + 0.35), 0.08, Math.cos(a) * (radius + 0.35));
    b.rotation.y = a + (rand() - 0.5) * 0.15;
  }

  // Lonceng raksasa jatuh, di seberang posisi mulai.
  const profile = [[0.01, 7.4], [1.3, 7.25], [2.3, 6.6], [2.75, 5.4], [2.95, 3.6], [3.3, 2], [3.9, 0.8], [4.5, 0.2], [4.35, 0]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const bell = new THREE.Group();
  add(new THREE.LatheGeometry(profile, 40), bronze, 0, 0, 0, bell);
  for (const [r, y] of [[4.3, 0.45], [3.35, 1.95], [2.85, 4.9]]) {
    add(new THREE.TorusGeometry(r, 0.13, 8, 48), bronze, 0, y, 0, bell).rotation.x = Math.PI / 2;
  }
  add(new THREE.TorusGeometry(0.85, 0.28, 8, 20), bronze, 0, 7.8, 0, bell);
  bell.position.set(-2.5, -0.5, -radius - 11);
  bell.rotation.set(0.18, 0.4, 0.36);
  decor.add(bell);

  // Rangka kayu tempat lonceng dulu tergantung.
  for (const [x, h, tilt] of [[-10, 11, 0.04], [6, 7, -0.16]]) {
    add(new THREE.BoxGeometry(0.9, h, 0.9), wood, x, h / 2 - 0.3, -radius - 13).rotation.z = tilt;
  }
  add(new THREE.BoxGeometry(11, 0.7, 0.7), wood, -5, 9.6, -radius - 13).rotation.z = -0.13;

  // Tiang karam dan gapura patah mengelilingi arena.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rand() * 0.1;
    const r = radius + 8 + rand() * 9;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    if (z < -radius - 3 && Math.abs(x + 2) < 10) continue;
    const h = 1.2 + rand() * rand() * 8;
    const lean = (rand() - 0.5) * 0.22;
    const shaft = new THREE.CylinderGeometry(0.5, 0.65, h, 8);
    for (let k = 0; k < shaft.attributes.uv.count; k++) shaft.attributes.uv.setY(k, shaft.attributes.uv.getY(k) * (h / 3.6));
    add(shaft, rand() < 0.3 ? moss : stone, x, h / 2 - 0.2, z).rotation.z = lean;
    add(new THREE.BoxGeometry(1.5, 0.35, 1.5), stone, x - Math.sin(lean) * h / 2, h - 0.2, z).rotation.z = lean;
  }
  for (const a of [Math.PI * 0.68, Math.PI * 1.34, Math.PI * 0.36]) {
    const gate = new THREE.Group();
    for (const side of [-2.2, 2.2]) add(new THREE.BoxGeometry(0.9, 5, 0.9), stone, side, 2.3, 0, gate);
    add(new THREE.BoxGeometry(6, 0.7, 1.1), stone, 0, 5, 0, gate).rotation.z = 0.05;
    add(new THREE.BoxGeometry(4.4, 0.45, 0.9), moss, -0.4, 5.6, 0, gate).rotation.z = 0.08;
    gate.position.set(Math.sin(a) * (radius + 9), -0.2, Math.cos(a) * (radius + 9));
    gate.rotation.y = a;
    decor.add(gate);
  }

  // Lentera arwah pucat, mengapung.
  type Glowing = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  const lanterns: { lamp: THREE.Mesh; streak: Glowing; x: number; z: number; seed: number }[] = [];
  const soft = texture((u, v) => gray(clamp01(1 - Math.hypot(u - 0.5, v - 0.5) * 2) ** 2), true, 64);
  const glow = new THREE.MeshBasicMaterial({ color: 0xbdf3ff });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.5;
    const x = Math.sin(a) * (radius + 3.5);
    const z = Math.cos(a) * (radius + 3.5);
    const lamp = add(new THREE.OctahedronGeometry(0.24), glow, x, 0.9, z);
    lamp.castShadow = false;
    // Cahayanya digambar, bukan dihitung: delapan lampu asli membebani tiap piksel layar.
    const [, streak] = [[5.5, 5.5, 0.3], [0.9, 6.5, 0.85]].map(([width, length, opacity]) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), new THREE.MeshBasicMaterial({
        color: 0x7fdcf0, map: soft, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      mesh.rotation.order = 'YXZ';
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.015, z);
      mesh.renderOrder = 1; // di atas air
      surfaceLayer.add(mesh);
      return mesh;
    });
    lanterns.push({ lamp, streak, x, z, seed: i * 1.7 });
  }
  // Bayangan bangunan ga pernah sampai ke arena, jadi ga usah dihitung.
  decor.traverse((o) => (o.castShadow = false));
  batchStatic(decor, lanterns.map(({ lamp }) => lamp));
  scene.add(decor);

  // Riak air.
  const ripples: { o: THREE.Mesh; m: THREE.MeshBasicMaterial; offset: number }[] = [];
  const rippleGeo = new THREE.RingGeometry(0.95, 1, 48);
  for (let i = 0; i < 26; i++) {
    const m = new THREE.MeshBasicMaterial({ color: 0xbfe2f0, transparent: true, depthWrite: false });
    const o = new THREE.Mesh(rippleGeo, m);
    o.rotation.x = -Math.PI / 2;
    const r = Math.sqrt(rand()) * (radius + 8);
    const a = rand() * Math.PI * 2;
    o.position.set(Math.sin(a) * r, 0.01, Math.cos(a) * r);
    surfaceLayer.add(o);
    ripples.push({ o, m, offset: rand() });
  }

  // Butiran kabut.
  const positions = new Float32Array(800 * 3);
  const drift = (radius + 9) * 2;
  for (let i = 0; i < 800; i++) positions.set([(rand() - 0.5) * drift, rand() * 6, (rand() - 0.5) * drift], i * 3);
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  scene.add(new THREE.Points(mistGeo, new THREE.PointsMaterial({ color: 0xcfe8f5, size: 0.09, map: soft, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })));

  // Gumpalan kabut rendah di luar arena.
  const cloud = texture((u, v) => gray(clamp01((fbm(u, v, 4) - 0.42) * 3)), false);
  cloud.repeat.set(3, 3);
  const haze = [0.5, 1.3].map((y, i) => {
    const alpha = cloud.clone();
    const veil = new THREE.Mesh(new THREE.RingGeometry(radius + 2, 60, 96), new THREE.MeshBasicMaterial({
      color: 0x9cc0d4, alphaMap: alpha, transparent: true, opacity: 0.1 - i * 0.03, depthWrite: false,
    }));
    veil.rotation.x = -Math.PI / 2;
    veil.position.y = y;
    surfaceLayer.add(veil);
    return alpha;
  });

  // Bintang jadi titik kecil terpisah, soalnya di tekstur langit bakal kegedean.
  const stars = new Float32Array(500 * 3);
  for (let i = 0; i < 500; i++) {
    const y = 0.12 + rand() * 0.85;
    const a = rand() * Math.PI * 2;
    const flat = Math.sqrt(1 - y * y);
    stars.set([Math.cos(a) * flat * 110, y * 110, Math.sin(a) * flat * 110], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(stars, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xcfe4ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.4 })));

  function update(time: number) {
    waves.offset.set(time * 0.012, time * 0.018);
    haze.forEach((alpha, i) => alpha.offset.set(time * (0.01 + i * 0.006), time * 0.004));
    for (const { lamp, streak, x, z, seed } of lanterns) {
      lamp.position.y = 0.9 + Math.sin(time * 1.3 + seed) * 0.15;
      // Pantulan di air selalu memanjang dari lentera ke arah mata.
      const angle = Math.atan2(camera.position.x - x, camera.position.z - z);
      streak.rotation.y = angle;
      streak.position.x = x + Math.sin(angle) * 3;
      streak.position.z = z + Math.cos(angle) * 3;
      streak.scale.x = 1 + Math.sin(time * 5 + seed) * 0.15;
      streak.material.opacity = 0.85 + Math.sin(time * 3.1 + seed * 2) * 0.12;
    }
    for (const { o, m, offset } of ripples) {
      const k = (time * 0.35 + offset) % 1;
      o.scale.setScalar(0.15 + k * 1.3);
      m.opacity = 0.22 * (1 - k);
    }
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  // Kalau fps kurang: resolusi dikurangi sedikit, lalu efek berat dimatikan, lalu resolusi lagi.
  // Langkah yang ternyata ga menolong (misalnya layar dibatasi 30 fps) dibatalkan.
  const quality = { lite: false };
  let frames = 0;
  let spent = 0;
  let slow = 0;
  let trial: { average: number; undo: () => void } | null = null;
  let settled = false;
  function setRatio(next: number) {
    ratio = next;
    renderer.setPixelRatio(ratio);
  }
  function adapt(seconds: number) {
    if (settled || seconds > 0.1) return;
    spent += seconds;
    if (++frames < 60) return;
    const average = spent / frames;
    frames = spent = 0;
    if (trial && average > trial.average * 0.95) {
      trial.undo();
      settled = true;
      return;
    }
    trial = null;
    slow = average > 1 / 55 ? slow + 1 : 0;
    if (slow < 2) return;
    if (ratio > 1) {
      const before = ratio;
      trial = { average, undo: () => setRatio(before) };
      setRatio(1);
    } else if (!quality.lite) {
      trial = { average, undo: () => (quality.lite = false) };
      quality.lite = true;
    } else if (ratio > 0.8) {
      const before = ratio;
      trial = { average, undo: () => setRatio(before) };
      setRatio(Math.max(0.8, ratio - 0.1));
    }
    slow = 1;
  }

  return { renderer, scene, camera, moon, surface: surfaceLayer, reflection, lamps: lanterns.map(({ lamp }) => lamp), quality, update, adapt };
}
