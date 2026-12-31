// Dua tambahan untuk shader bawaan Three.js: bayangan yang makin jauh makin lembut,
// dan cahaya yang menembus kain, tulang, dan tanduk.
import * as THREE from 'three';

/** Harus dipanggil sebelum bahan pertama dibuat jadi shader. */
export function softenShadows() {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const start = chunk.indexOf('vec2 texelSize', chunk.indexOf('float getShadow( sampler2DShadow'));
  const end = chunk.indexOf(') * 0.2;', start);
  if (start < 0 || end < 0) {
    console.warn('Bayangan lembut dilewati: shader Three.js berubah.');
    return;
  }
  THREE.ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, start)}
    vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
    float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
    // Raba dulu: kena bayangan atau tidak, dan seberapa jauh penghalangnya.
    float lit = 0.0;
    float reach = 0.0;
    for ( int i = 0; i < 6; i ++ ) {
      vec2 at = shadowCoord.xy + vogelDiskSample( i, 6, phi ) * texelSize * 9.0;
      lit += texture( shadowMap, vec3( at, shadowCoord.z ) );
      reach += 2.0 - texture( shadowMap, vec3( at, shadowCoord.z - 0.014 ) ) - texture( shadowMap, vec3( at, shadowCoord.z - 0.04 ) );
    }
    if ( lit < 5.99 ) {
      // Dekat kaki tajam, makin tinggi penghalangnya makin pudar.
      float height = clamp( reach / ( 2.0 * max( 0.5, 6.0 - lit ) ), 0.0, 1.0 );
      vec2 radius = texelSize * mix( 1.3, 9.0, height );
      shadow = 0.0;
      for ( int i = 0; i < 12; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 12, phi ) * radius, shadowCoord.z ) );
      shadow /= 12.0;
    }
${chunk.slice(end + ') * 0.2;'.length)}`;
}

/** Cahaya merembes lewat bahan tipis (subsurface scattering). `tint` = warna di dalam bahan. */
export function translucent<T extends THREE.MeshStandardMaterial>(material: T, tint: number, strength = 1): T {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const color = new THREE.Color(tint).multiplyScalar(strength);
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.innerTint = { value: color };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 innerTint;
        vec3 seep(vec3 toLight, vec3 light, vec3 n, vec3 toEye) {
          float facing = dot(n, toLight);
          float through = pow(saturate(dot(toEye, -normalize(toLight + n * 0.3))), 3.0) * 1.6;
          float around = saturate((facing + 0.6) / 1.6) - saturate(facing);
          return light * innerTint * (through + around);
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        #pragma unroll_loop_start
        for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
          reflectedLight.directDiffuse += seep(directionalLights[i].direction, directionalLights[i].color, normal, geometryViewDir);
        }
        #pragma unroll_loop_end
        #endif
        #if NUM_POINT_LIGHTS > 0
        #pragma unroll_loop_start
        for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
          getPointLightInfo(pointLights[i], geometryPosition, directLight);
          reflectedLight.directDiffuse += seep(directLight.direction, directLight.color, normal, geometryViewDir);
        }
        #pragma unroll_loop_end
        #endif`);
  };
  material.customProgramCacheKey = () => `${key}:seep`;
  return material;
}
