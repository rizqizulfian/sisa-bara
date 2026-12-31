// Pose tubuh saat berpindah tempat dan saat kena pukul.
// Tiap fungsi mengisi `want`, pose tujuan yang dikejar hero.js.
import { clamp01 } from './hero-math.js';

export function createGait() {
  let stride = 0;
  return function gait(want, p, dt, velocity) {
    const speed = p.speed;
    stride += dt * speed * 2.0;
    // Arah langkah mengikuti arah gerak, jadi strafe saat lock-on juga pas.
    const sin = Math.sin(p.facing);
    const cos = Math.cos(p.facing);
    let lx = velocity.x * cos - velocity.z * sin;
    let lz = velocity.x * sin + velocity.z * cos;
    const length = Math.hypot(lx, lz);
    if (length < 0.1) { lx = 0; lz = 1; } else { lx /= length; lz /= length; }
    const reach = speed > 5 ? 0.42 : 0.32;
    [[want.footR, -1, 0], [want.footL, 1, Math.PI]].forEach(([foot, side, phase]) => {
      const a = stride + phase;
      const s = Math.sin(a) * reach;
      foot.set(side * 0.13 + lx * s, 0.07 + Math.max(0, Math.cos(a)) * 0.24, lz * s);
    });
    const swing = Math.sin(stride);
    want.hand.set(-0.4, 0.08 + Math.abs(swing) * 0.03, 0.03 + swing * 0.14);
    want.aim.set(-0.3, -0.42, -0.85);
    want.flat.set(-1, 0.2, 0);
    want.off.set(0.33, 0.17, 0.14 - swing * 0.09);
    want.twist = swing * 0.16;
    want.lean = speed > 5 ? 0.34 : 0.16;
    want.drop = 0.05 - Math.abs(Math.cos(stride)) * 0.055;
    want.look = 0;
  };
}

/** `struck` = arah dorongan di ruang badan. */
export function hurtPose(want, tumble, p, tuning, struck) {
  const k = 1 - clamp01(p.time / tuning.hurt.duration);
  // Condong searah dorongan: dari depan ke belakang, dari samping ke samping.
  want.lean = 0.5 * k * struck.z;
  want.nod = 0.4 * k * struck.z;
  tumble.rotation.z = -0.5 * k * struck.x;
  want.hand.set(-0.55, 0.2, -0.05);
  want.off.set(0.5, 0.2, 0);
  want.footR.set(-0.18 + 0.2 * k * struck.x, 0.07, 0.3 * k * struck.z - 0.08);
  want.footL.set(0.16 + 0.26 * k * struck.x, 0.07, 0.13);
  want.angry = 1;
}
