import * as THREE from 'three';

export function createEffects(scene) {
  const live = [];
  // Geometri dipakai bareng; yang dibuang per efek cuma materialnya.
  const dustGeo = new THREE.SphereGeometry(0.09, 6, 4);
  const sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.28);
  const ringGeo = new THREE.RingGeometry(0.86, 1, 64);

  function add(object, life, update) {
    scene.add(object);
    live.push({ object, life, age: 0, update });
  }

  function dust(x, z, amount, spread = 1.6) {
    for (let i = 0; i < amount; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x9d9486, transparent: true, depthWrite: false });
      const puff = new THREE.Mesh(dustGeo, mat);
      puff.position.set(x + (Math.random() - 0.5) * 0.4, 0.1, z + (Math.random() - 0.5) * 0.4);
      const a = Math.random() * Math.PI * 2;
      const speed = Math.random() * spread;
      add(puff, 0.3 + Math.random() * 0.25, (k, dt) => {
        puff.position.x += Math.sin(a) * speed * dt;
        puff.position.z += Math.cos(a) * speed * dt;
        puff.position.y += dt * 0.6;
        puff.scale.setScalar(1 + k * 1.8);
        mat.opacity = 0.5 * (1 - k);
      });
    }
  }

  function sparks(x, y, z, color, amount) {
    for (let i = 0; i < amount; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
      const spark = new THREE.Mesh(sparkGeo, mat);
      spark.position.set(x, y, z);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.2, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 6);
      spark.lookAt(spark.position.clone().add(v));
      add(spark, 0.22 + Math.random() * 0.2, (k, dt) => {
        v.y -= 14 * dt;
        spark.position.addScaledVector(v, dt);
        mat.opacity = 1 - k;
      });
    }
  }

  // Bayangan sisa badan selama i-frame, supaya kebalnya kelihatan.
  function ghost(source, color, life = 0.24) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false });
    const copy = source.clone(true);
    copy.traverse((node) => {
      if (node.isMesh) {
        node.material = mat;
        node.castShadow = false;
      }
    });
    add(copy, life, (k) => (mat.opacity = 0.35 * (1 - k)));
  }

  function ring(x, z, radius, color, life = 0.45) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.06, z);
    add(mesh, life, (k) => {
      mesh.scale.setScalar(radius * (0.25 + 0.75 * (1 - (1 - k) ** 3)));
      mat.opacity = 0.9 * (1 - k);
    });
  }

  function update(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const item = live[i];
      item.age += dt;
      const k = item.age / item.life;
      if (k >= 1) {
        scene.remove(item.object);
        item.object.traverse((node) => node.material?.dispose());
        live.splice(i, 1);
      } else item.update(k, dt);
    }
  }

  return { dust, sparks, ghost, ring, update };
}

// Garis bantu area serangan boss (bisa dimatikan di panel tuning).
export function createTelegraph(scene) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xff4b33, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.045;
  mesh.visible = false;
  scene.add(mesh);
  let key = '';

  return function show(shape, strength) {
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
