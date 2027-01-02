// Gabungkan mesh yang bahannya sama, supaya GPU menerima jauh lebih sedikit perintah gambar.
import * as THREE from 'three';

type Solid = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
export const isMesh = (node: THREE.Object3D): node is Solid => 'isMesh' in node;
type ToLocal = (mesh: Solid) => THREE.Matrix4;

function merge(meshes: Solid[], toLocal: ToLocal) {
  const { material } = meshes[0];
  const withUv = 'map' in material && Boolean(material.map);
  const withColor = meshes.every(({ geometry }) => geometry.attributes.color);
  const color: number[] = [];
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const point = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  for (const mesh of meshes) {
    const matrix = toLocal(mesh);
    normalMatrix.getNormalMatrix(matrix);
    const { attributes, index: source } = mesh.geometry;
    const base = position.length / 3;
    const count = attributes.position.count;
    for (let i = 0; i < count; i++) {
      point.fromBufferAttribute(attributes.position, i).applyMatrix4(matrix);
      position.push(point.x, point.y, point.z);
      point.fromBufferAttribute(attributes.normal, i).applyMatrix3(normalMatrix).normalize();
      normal.push(point.x, point.y, point.z);
      if (withColor) color.push(attributes.color.getX(i), attributes.color.getY(i), attributes.color.getZ(i));
      if (withUv) uv.push(attributes.uv.getX(i), attributes.uv.getY(i));
    }
    // Skala negatif membalik muka segitiga, jadi urutannya dibalik lagi.
    const flip = matrix.determinant() < 0;
    const total = source ? source.count : count;
    for (let i = 0; i < total; i += 3) {
      const [a, b, c] = [i, i + 1, i + 2].map((k) => base + (source ? source.getX(k) : k));
      if (flip) index.push(a, c, b);
      else index.push(a, b, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  if (withColor) geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  if (withUv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

function batchInto(parent: THREE.Object3D, meshes: Solid[], toLocal: ToLocal) {
  const buckets = new Map<string, Solid[]>();
  for (const mesh of meshes) {
    const key = `${mesh.material.uuid}:${mesh.castShadow}`;
    buckets.set(key, [...(buckets.get(key) ?? []), mesh]);
  }
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    const mesh = new THREE.Mesh(merge(bucket, toLocal), bucket[0].material);
    mesh.castShadow = bucket[0].castShadow;
    for (const old of bucket) {
      old.removeFromParent();
      old.geometry.dispose();
    }
    parent.add(mesh);
  }
}

/** Per sendi: tiap grup digabung sendiri, jadi animasi grupnya tetap jalan. */
export function batchJoints(root: THREE.Object3D, keep: THREE.Object3D[] = []) {
  const groups: THREE.Object3D[] = [];
  root.traverse((node) => 'isGroup' in node && groups.push(node));
  for (const node of groups) {
    const meshes = node.children.filter((child): child is Solid => isMesh(child) && !child.children.length && !keep.includes(child));
    batchInto(node, meshes, (mesh) => {
      mesh.updateMatrix();
      return mesh.matrix;
    });
  }
}

/** Benda diam: seluruh isi `root` jadi satu mesh per bahan. */
export function batchStatic(root: THREE.Object3D, keep: THREE.Object3D[] = []) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const meshes: Solid[] = [];
  root.traverse((node) => isMesh(node) && !keep.includes(node) && meshes.push(node));
  batchInto(root, meshes, (mesh) => new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
}

/** Hiasan kecil ga perlu ikut digambar ulang ke peta bayangan. */
export function withoutShadow(root: THREE.Object3D, materials: THREE.Material[]) {
  root.traverse((node) => {
    if (isMesh(node) && materials.includes(node.material)) node.castShadow = false;
  });
}
