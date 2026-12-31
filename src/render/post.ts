// Jalur gambar: pantulan air -> adegan HDR -> kecepatan benda -> cahaya di kabut
// -> satu lintasan akhir (motion blur, tone mapping, color grade).
import * as THREE from 'three';
import { isMesh } from './batch.ts';

const FULLSCREEN = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const NOISE = 'float dither(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';
/** Lapisan kamera: bayangan sisa roll ga ikut terpantul, tiap badan punya lapisan geraknya sendiri. */
export const GHOSTS = 1;
const MOVING = 2;
const GLOWS = 7;

const FOG_LIGHT = `
  varying vec2 vUv;
  uniform sampler2D depthMap;
  uniform highp sampler2DShadow shadowMap;
  uniform mat4 shadowMatrix;
  uniform mat4 unproject;
  uniform vec3 eye;
  uniform vec3 moonDir;
  uniform vec3 moonColor;
  uniform float time;
  uniform vec4 glows[${GLOWS}];
  uniform vec3 glowColors[${GLOWS}];
  ${NOISE}
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float cloud(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec4 far = unproject * vec4(vUv * 2.0 - 1.0, texture2D(depthMap, vUv).r * 2.0 - 1.0, 1.0);
    vec3 ray = far.xyz / far.w - eye;
    float span = min(length(ray), 38.0);
    ray = normalize(ray);
    const int STEPS = 14;
    float gap = span / float(STEPS);
    float shafts = 0.0;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = eye + ray * gap * (float(i) + dither(gl_FragCoord.xy));
      if (p.y < 0.0) break;
      // Celah awan diproyeksikan searah bulan, jadi sinarnya miring seperti aslinya.
      vec2 slit = p.xz - moonDir.xz / moonDir.y * p.y;
      float open = smoothstep(0.45, 0.8, cloud(slit * vec2(0.34, 0.2) + time * 0.03));
      vec3 at = (shadowMatrix * vec4(p, 1.0)).xyz;
      float free = all(greaterThan(at, vec3(0.0))) && all(lessThan(at, vec3(1.0))) ? texture(shadowMap, at) : 1.0;
      shafts += open * free * exp(-p.y * 0.2);
    }
    float toward = dot(ray, moonDir);
    vec3 color = moonColor * shafts * gap * (0.75 + 0.6 * toward * toward);
    // Lampu titik di kabut punya rumus langsung, tanpa perlu melangkah.
    for (int i = 0; i < ${GLOWS}; i++) {
      vec3 to = glows[i].xyz - eye;
      float along = dot(to, ray);
      float miss = max(0.12, length(to - ray * along));
      color += glowColors[i] * glows[i].w * (atan((span - along) / miss) + atan(along / miss)) / miss;
    }
    gl_FragColor = vec4(color, 1.0);
  }`;

const FINAL = `
  varying vec2 vUv;
  uniform sampler2D sceneMap;
  uniform sampler2D depthMap;
  uniform sampler2D fogMap;
  uniform sampler2D motionMap;
  uniform vec2 fogTexel;
  uniform vec2 pixels;
  uniform mat4 reproject;
  uniform float shutter;
  uniform float useMotion;
  uniform float useFog;
  uniform float exposure;
  uniform float heat;
  uniform float faint;
  uniform float focus;
  uniform float time;
  ${NOISE}
  vec3 aces(vec3 c) {
    const mat3 toAces = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 toScreen = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    c = toAces * (c * exposure / 0.6);
    c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
    return clamp(toScreen * c, 0.0, 1.0);
  }
  vec2 motionAt(vec2 at) {
    vec3 own = texture2D(motionMap, at).xyz;
    return own.z > 0.5 ? own.xy : vec2(0.0);
  }
  void main() {
    vec2 drift = vec2(0.0);
    if (shutter > 0.0) {
      vec4 was = reproject * vec4(vUv * 2.0 - 1.0, texture2D(depthMap, vUv).r * 2.0 - 1.0, 1.0);
      drift = (vUv - (was.xy / was.w * 0.5 + 0.5)) * 0.45;
      if (useMotion > 0.5) {
        // Lihat juga tetangga, supaya jejaknya keluar dari tepi benda.
        vec2 fastest = motionAt(vUv);
        for (int i = 0; i < 8; i++) {
          float a = (float(i) + dither(gl_FragCoord.xy)) * 0.7854;
          vec2 near = motionAt(vUv + vec2(cos(a), sin(a)) * (i % 2 == 0 ? 10.0 : 22.0) / pixels);
          if (dot(near, near) > dot(fastest, fastest)) fastest = near;
        }
        if (dot(fastest, fastest) > dot(drift, drift)) drift = fastest;
      }
      drift *= shutter;
      drift *= min(1.0, 0.035 / max(length(drift), 1e-5));
    }
    vec3 color = texture2D(sceneMap, vUv).rgb;
    if (length(drift * pixels) > 1.5) {
      float total = 1.0 / (1.0 + max(color.r, max(color.g, color.b)));
      color *= total;
      for (int i = 0; i < 8; i++) {
        float k = (float(i) + dither(gl_FragCoord.xy)) / 8.0 - 0.5;
        vec3 tap = texture2D(sceneMap, vUv + drift * k).rgb;
        // Titik sangat terang ditahan supaya ga jadi garis berkedip.
        float weight = 1.0 / (1.0 + max(tap.r, max(tap.g, tap.b)));
        color += tap * weight;
        total += weight;
      }
      color /= total;
    }
    if (useFog > 0.5) {
      vec3 fog = vec3(0.0);
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        fog += texture2D(fogMap, vUv + vec2(x, y) * fogTexel * 1.3).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
      }
      color += fog / 16.0;
    }
    color = aces(max(color, 0.0));
    // Bayangan ke biru kehijauan, sorotan ke hangat; makin merah saat boss mengamuk.
    float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float high = smoothstep(0.12, 0.7, light);
    color *= mix(mix(vec3(0.92, 1.0, 1.02), vec3(1.02, 0.94, 1.0), heat), mix(vec3(1.06, 1.0, 0.92), vec3(1.14, 0.98, 0.84), heat), high);
    color = mix(vec3(light), color, 0.94 - faint * 0.5 - focus * 0.8);
    color = mix(color, color * color * (3.0 - 2.0 * color), 0.42 + focus * 0.3);
    vec2 corner = vUv - 0.5;
    float edge = smoothstep(0.32, 0.86, length(corner));
    color *= 1.0 - edge * (0.5 + faint * 0.35);
    color += vec3(0.10, 0.012, 0.0) * edge * max(heat * 0.35, faint);
    gl_FragColor = sRGBTransferOETF(vec4(color, 1.0));
    gl_FragColor.rgb += (dither(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.018;
  }`;

export interface Mood {
  /** Boss mengamuk, darah menipis, dan waktu melambat: masing-masing 0 sampai 1. */
  heat: number;
  faint: number;
  focus: number;
}

interface Options {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  moon: THREE.DirectionalLight;
  /** Permukaan air: disembunyikan waktu pantulannya sendiri digambar. */
  surface: THREE.Object3D;
  reflection: { map: { value: THREE.Texture | null }; matrix: { value: THREE.Matrix4 } };
  lamps: THREE.Object3D[];
  /** Badan yang geraknya perlu diburamkan. */
  bodies: THREE.Object3D[];
  /** Titik bara boss, buat cahaya di kabut. */
  heart: THREE.Vector3;
  quality: { lite: boolean };
}

export function createPost({ renderer, scene, camera, moon, surface, reflection, lamps, bodies, heart, quality }: Options) {
  const half = { type: THREE.HalfFloatType };
  const main = new THREE.WebGLRenderTarget(1, 1, { ...half, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
  const mirror = new THREE.WebGLRenderTarget(1, 1, half);
  const motion = new THREE.WebGLRenderTarget(1, 1, { ...half, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const fog = new THREE.WebGLRenderTarget(1, 1, { ...half, depthBuffer: false });
  reflection.map.value = mirror.texture;

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });

  const glows = Array.from({ length: GLOWS }, () => new THREE.Vector4());
  const glowColors = Array.from({ length: GLOWS }, (_, i) => (i ? new THREE.Color(0x7fdcf0) : new THREE.Color(0xff5a1c)));
  const fogPass = pass(FOG_LIGHT, {
    depthMap: { value: main.depthTexture }, shadowMap: { value: null }, shadowMatrix: { value: moon.shadow.matrix },
    unproject: { value: new THREE.Matrix4() }, eye: { value: camera.position }, moonDir: { value: moon.position.clone().normalize() },
    moonColor: { value: new THREE.Color(0x9fc6e8).multiplyScalar(0.011) }, time: { value: 0 },
    glows: { value: glows }, glowColors: { value: glowColors },
  });
  const finalPass = pass(FINAL, {
    sceneMap: { value: main.texture }, depthMap: { value: main.depthTexture }, fogMap: { value: fog.texture }, motionMap: { value: motion.texture },
    fogTexel: { value: new THREE.Vector2() }, pixels: { value: new THREE.Vector2() }, reproject: { value: new THREE.Matrix4() },
    shutter: { value: 0 }, useMotion: { value: 0 }, useFog: { value: 1 }, exposure: { value: 1.05 },
    heat: { value: 0 }, faint: { value: 0 }, focus: { value: 0 }, time: { value: 0 },
  });
  function draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad, flat);
  }

  // Tiap benda yang bergerak ingat posisi layarnya di frame sebelumnya.
  const motionMaterial = new THREE.ShaderMaterial({
    uniforms: { was: { value: new THREE.Matrix4() }, now: { value: new THREE.Matrix4() } },
    vertexShader: `uniform mat4 was; uniform mat4 now; varying vec4 vWas; varying vec4 vNow;
      void main() { vWas = was * vec4(position, 1.0); vNow = now * vec4(position, 1.0); gl_Position = vNow; }`,
    fragmentShader: `varying vec4 vWas; varying vec4 vNow;
      void main() { gl_FragColor = vec4((vNow.xy / vNow.w - vWas.xy / vWas.w) * 0.5, 1.0, 1.0); }`,
    side: THREE.DoubleSide,
  });
  const viewProjection = new THREE.Matrix4();
  const lastViewProjection = new THREE.Matrix4();
  const movers: { mesh: THREE.Mesh; was: THREE.Matrix4 }[] = [];
  camera.layers.enable(GHOSTS);
  bodies.forEach((body, index) => {
    body.traverse((node) => {
      if (!isMesh(node) || node.material.transparent) return;
      const mover = { mesh: node, was: node.matrixWorld.clone() };
      node.layers.enable(MOVING + index);
      const { was, now } = motionMaterial.uniforms;
      node.onBeforeRender = (_r, _s, _c, _g, material) => {
        if (material !== motionMaterial) return;
        was.value.multiplyMatrices(lastViewProjection, mover.was);
        now.value.multiplyMatrices(viewProjection, node.matrixWorld);
        motionMaterial.uniformsNeedUpdate = true;
      };
      movers.push(mover);
    });
  });

  const size = new THREE.Vector2();
  let sized = '';
  function resize() {
    renderer.getDrawingBufferSize(size);
    const key = `${size.x}x${size.y}:${quality.lite}`;
    if (key === sized) return;
    sized = key;
    const scaled = (target: THREE.WebGLRenderTarget, scale: number) => target.setSize(Math.max(1, Math.round(size.x * scale)), Math.max(1, Math.round(size.y * scale)));
    main.samples = quality.lite ? 2 : 4;
    main.dispose();
    scaled(main, 1);
    scaled(mirror, quality.lite ? 0.25 : 0.42);
    scaled(motion, 0.5);
    scaled(fog, 0.25);
    finalPass.uniforms.pixels.value.copy(size);
    finalPass.uniforms.fogTexel.value.set(1 / fog.width, 1 / fog.height);
  }

  // Kamera kembaran di bawah air. Bidang dekatnya dimiringkan tepat ke muka air,
  // jadi benda di bawah permukaan ga ikut terpantul.
  const twin = new THREE.PerspectiveCamera();
  const level = surface.position.y;
  const ahead = new THREE.Vector3();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  const toTexture = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  function reflect() {
    camera.updateMatrixWorld();
    twin.position.set(camera.position.x, 2 * level - camera.position.y, camera.position.z);
    camera.getWorldDirection(ahead);
    twin.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    twin.up.y *= -1;
    twin.lookAt(ahead.set(twin.position.x + ahead.x, twin.position.y - ahead.y, twin.position.z + ahead.z));
    twin.far = camera.far;
    twin.updateMatrixWorld();
    twin.projectionMatrix.copy(camera.projectionMatrix);
    reflection.matrix.value.multiplyMatrices(toTexture, twin.projectionMatrix).multiply(twin.matrixWorldInverse);
    plane.normal.set(0, 1, 0);
    plane.constant = -level;
    plane.applyMatrix4(twin.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const { elements } = twin.projectionMatrix;
    q.set((Math.sign(clip.x) + elements[8]) / elements[0], (Math.sign(clip.y) + elements[9]) / elements[5], -1, (1 + elements[10]) / elements[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    elements[2] = clip.x;
    elements[6] = clip.y;
    elements[10] = clip.z + 1;
    elements[14] = clip.w;
    surface.visible = false;
    renderer.setRenderTarget(mirror);
    renderer.render(scene, twin);
    surface.visible = true;
  }

  function trackMotion(fast: boolean[]) {
    const { background } = scene;
    scene.background = null;
    scene.overrideMaterial = motionMaterial;
    const { mask } = camera.layers;
    camera.layers.disableAll();
    fast.forEach((on, i) => on && camera.layers.enable(MOVING + i));
    renderer.setRenderTarget(motion);
    renderer.render(scene, camera);
    camera.layers.mask = mask;
    scene.overrideMaterial = null;
    scene.background = background;
  }

  let still = true;
  /** `fast` = badan mana saja yang bergerak cukup cepat buat diburamkan. */
  function render(time: number, dt: number, mood: Mood, fast: boolean[], blur: boolean) {
    resize();
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    reflect(); // sekalian memperbarui peta bayangan, dipakai ulang di bawah
    renderer.setRenderTarget(main);
    renderer.render(scene, camera);

    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const tracking = blur && fast.some(Boolean) && !still && !quality.lite;
    if (tracking) trackMotion(fast);
    for (const { mesh, was } of movers) was.copy(mesh.matrixWorld);

    const { uniforms: f } = finalPass;
    if (!quality.lite) {
      const { uniforms: u } = fogPass;
      u.shadowMap.value = moon.shadow.map?.depthTexture ?? null;
      u.unproject.value.copy(viewProjection).invert();
      u.time.value = time;
      glows[0].set(heart.x, heart.y, heart.z, 0.018 + mood.heat * 0.025);
      lamps.forEach(({ position }, i) => glows[i + 1]?.set(position.x, position.y, position.z, 0.022));
      draw(fogPass, fog);
    }
    f.useFog.value = quality.lite ? 0 : 1;
    f.useMotion.value = tracking ? 1 : 0;
    // Panjang jejak dihitung dari waktu, bukan dari fps.
    f.shutter.value = blur && !still && dt > 0 ? Math.min(1.6, 0.6 / 60 / dt) : 0;
    f.reproject.value.copy(viewProjection).invert().premultiply(lastViewProjection);
    f.heat.value = mood.heat;
    f.faint.value = mood.faint;
    f.focus.value = mood.focus;
    f.time.value = time;
    draw(finalPass, null);
    lastViewProjection.copy(viewProjection);
    still = false;
  }

  /** Siapkan semua shader di awal, bukan di tengah pertarungan. */
  function compile() {
    resize();
    renderer.setRenderTarget(main);
    renderer.compile(scene, camera);
    lastViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    viewProjection.copy(lastViewProjection);
    trackMotion(bodies.map(() => true));
    renderer.setRenderTarget(null);
  }

  return { render, compile };
}
