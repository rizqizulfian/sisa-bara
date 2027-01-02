// Pose tubuh saat berpindah tempat dan saat kena pukul.
// Tiap fungsi mengisi `want`, pose tujuan yang dikejar hero.ts. Khusus kaki,
// `feet` menulis langsung ke `now`: telapak yang menapak dipaku di ruang dunia, jadi tak pernah meluncur.
import { HIP, clamp, clamp01, lerp, smooth } from './hero-math.ts';
import type { HeroPose } from './hero-math.ts';
import type { AttackName, CutName, Player } from '../sim/types.ts';

const TAU = Math.PI * 2;
const SOLE = 0.07; // tinggi pergelangan saat telapak rata
const BALL = 0.09; // tumpuan jinjit, di depan pergelangan
const HEEL = -0.07;
const REACH = 0.796; // kaki nyaris lurus
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

// Telapak yang miring tetap bertumpu di tumit atau bola kaki; ini geseran pergelangannya.
const pivot = (pitch: number) => (pitch > 0 ? BALL : HEEL);
const ankleY = (pitch: number) => SOLE * Math.cos(pitch) + pivot(pitch) * Math.sin(pitch);
const ankleZ = (pitch: number) => pivot(pitch) * (1 - Math.cos(pitch)) + SOLE * Math.sin(pitch);

const createFoot = (side: number) => ({
  side,
  planted: true,
  pinX: 0, pinZ: 0, pinYaw: 0, // ruang dunia
  x: 0, y: SOLE, z: 0, yaw: 0, pitch: 0, // ruang badan
  fromX: 0, fromY: 0, fromZ: 0, fromYaw: 0, fromPitch: 0,
  s: 0, since: 0,
});

type Foot = ReturnType<typeof createFoot>;

/** `scale` = ukuran `root`, buat mengubah meter dunia ke ruang badan. */
export function createGait(scale: number) {
  const right = createFoot(-1);
  const left = createFoot(1);
  const pair = [right, left];
  let phase = 0; // 0 = tumit kanan mendarat, 0.5 = tumit kiri
  let walking = false;
  let active = false;
  let settled = 0;
  let moved = 0;
  // Kecepatan di ruang dunia: `quick` mengikuti sim, `slow` tertinggal; selisihnya = percepatan.
  let quickX = 0, quickZ = 0, slowX = 0, slowZ = 0;
  let pace = 0;
  let speed = 0;
  let dirX = 0, dirZ = 1, lagX = 0, lagZ = 0;
  let hipYaw = 0;
  let backward = false;
  // Ukuran langkah, dihitung ulang tiap frame dari kecepatan.
  let run = 0, dash = 0, stroke = 0.7, stride = 1.2, duty = 0.6, lead = 0.35, lane = 0.1, lift = 0.07;

  function track(p: Player, dx: number, dz: number, dt: number, teleported: boolean) {
    if (teleported) {
      active = false;
      quickX = quickZ = slowX = slowZ = pace = moved = 0;
      return;
    }
    if (dt <= 0) { moved = 0; return; }
    moved = Math.hypot(dx, dz);
    const a = ease(dt, 30);
    const b = ease(dt, 8);
    quickX += (dx / dt - quickX) * a;
    quickZ += (dz / dt - quickZ) * a;
    slowX += (quickX - slowX) * b;
    slowZ += (quickZ - slowZ) * b;
    speed = Math.hypot(quickX, quickZ);
    pace += (speed - pace) * ease(dt, 11);

    const sin = Math.sin(p.facing);
    const cos = Math.cos(p.facing);
    if (speed > 0.3) {
      // Balik arah melewati nol: kaki yang melayang pulang ke bawah badan dulu, tidak meloncat.
      const turn = walking ? ease(dt, 18) : 1;
      dirX += ((quickX * cos - quickZ * sin) / speed - dirX) * turn;
      dirZ += ((quickX * sin + quickZ * cos) / speed - dirZ) * turn;
    }
    const lx = quickX - slowX;
    const lz = quickZ - slowZ;
    lagX = clamp(lx * cos - lz * sin, -4, 4);
    lagZ = clamp(lx * sin + lz * cos, -4, 4);

    // Pinggul ikut menoleh ke arah langkah; saat mundur, yang menoleh punggungnya.
    const heading = Math.atan2(dirX, dirZ);
    backward = Math.abs(heading) > (backward ? 1.65 : 1.95);
    const turn = (p.state === 'run' || p.state === 'guard') && speed > 0.35 ? 0.6 * (backward ? wrap(heading + Math.PI) : heading) : 0;
    hipYaw += (turn - hipYaw) * ease(dt, 12);

    run = smooth((pace - 2.3) / 2.1);
    dash = smooth((pace - 5) / 2);
    const across = Math.abs(Math.sin(heading - hipYaw));
    stroke = lerp(lerp(0.5, 0.8, smooth(pace / 2.2)), lerp(0.88, 0.98, dash), run) * (1 - 0.22 * across) * (backward ? 0.86 : 1);
    duty = lerp(lerp(0.64, 0.58, smooth(pace / 2.2)), lerp(0.33, 0.27, dash), run);
    stride = stroke / duty;
    lead = stroke * lerp(0.5, 0.4, run);
    lane = lerp(lerp(0.095, 0.06, run), 0.13, across);
    lift = lerp(0.055, lerp(0.17, 0.25, dash), run);
  }

  /** Pedang: ujungnya di depan saat jalan, terseret di belakang saat lari. Pindahnya lewat samping, bukan menembus lantai. */
  function trail(want: HeroPose, k: number) {
    want.aim.set(lerp(want.aim.x, -0.34, k) - 2.6 * k * (1 - k), lerp(want.aim.y, -0.4, k), lerp(want.aim.z, -0.86, k));
    want.flat.set(lerp(want.flat.x, -1, k), lerp(want.flat.y, 0.2, k), lerp(want.flat.z, 0, k));
  }

  /** Condong melawan percepatan: badan tertinggal saat mulai, terbawa saat berhenti dan berbelok. */
  function brace(want: HeroPose) {
    want.lean += lagZ * 0.055;
    want.roll -= lagX * 0.05;
    want.shiftZ -= lagZ * 0.012;
    want.drop += Math.min(0.07, Math.hypot(lagX, lagZ) * 0.018);
  }

  function settle(want: HeroPose) {
    settled = 0;
    trail(want, run);
    brace(want);
  }

  /** Ayunan pinggul, dada, dan naik turun badan; `k` = seberapa bebas dadanya. */
  function sway(want: HeroPose, k: number) {
    const step = Math.cos(TAU * phase); // 1 = kaki kanan di depan
    const support = Math.cos(TAU * (phase - duty / 2)); // 1 = bertumpu di kaki kanan
    const beat = Math.cos(2 * TAU * (phase - duty / 2));
    const going = clamp01(pace / 1.6);
    const forward = backward ? -1 : 1;
    want.swivel = hipYaw + step * forward * lerp(0.15, 0.21, run) * going;
    want.twist += -step * forward * lerp(0.13, 0.24, run) * going * k;
    want.tip = -support * 0.06 * going;
    want.roll += support * lerp(0.045, 0.03, run) * going * k;
    want.shiftX = -support * lerp(0.032, 0.014, run) * going;
    // Jalan: paling tinggi saat satu kaki tegak. Lari: paling rendah saat menahan beban.
    want.drop += beat * lerp(-0.016, 0.032, run) * going;
  }

  /** Badan atas saat berpindah tempat. Mengembalikan laju kejar pose. */
  function stroll(want: HeroPose, dt: number) {
    settled = Math.min(1, settled + dt / 0.2);
    const step = Math.cos(TAU * (phase - 0.05)) * (backward ? -1 : 1) * clamp01(pace / 1.6);
    const follow = Math.cos(TAU * (phase - 0.13)) * clamp01(pace / 1.6);
    // Bergeser atau mundur berarti ada yang diawasi: perisai naik, pedang siap.
    const ready = clamp01(1.15 - dirZ * 1.3);
    const free = 1 - ready * 0.6;
    const swing = lerp(0.075, lerp(0.17, 0.23, dash), run) * free;

    want.twist = -0.05;
    want.lean = lerp(0.07, lerp(0.23, 0.38, dash), run) * lerp(0.35, 1, clamp01(dirZ)) + 0.02;
    want.drop = lerp(0.038, lerp(0.085, 0.1, dash), run);
    want.nod = lerp(0.07, 0.02, run);
    want.roll = -dirX * 0.09 * run;
    want.angry = lerp(0.2, 0.7, Math.max(run, ready));

    want.hand.set(-0.385 - 0.02 * run, lerp(0, 0.075, run) + step * step * 0.03 * run, lerp(0.09, 0, run) - step * swing);
    trail(want, run * (1 - ready * 0.9));
    want.aim.x -= 0.3 * ready;
    want.aim.y += follow * 0.07 + 0.32 * ready;
    want.aim.z += follow * 0.06 * (1 - ready);
    want.off.set(
      lerp(0.34, 0.24, ready),
      lerp(lerp(0.08, 0.14, run), 0.27, ready) + step * step * 0.02 * run,
      lerp(0.13, 0.36, ready) + step * swing * 0.75,
    );
    want.face.set(lerp(0.8, 0.3, ready), 0.05 - step * 0.05, lerp(0.6, 0.95, ready));
    sway(want, free);
    want.look = -want.twist * 0.8;
    brace(want);
    return lerp(16, 75, settled * settled);
  }

  /** Jalan pelan di balik perisai: badan atas nyaris diam, pinggul dan kaki yang bekerja. */
  function prowl(want: HeroPose) {
    if (speed > 0.35) sway(want, 0.35);
    brace(want);
  }

  function raise(foot: Foot) {
    foot.planted = false;
    foot.fromX = foot.x;
    foot.fromY = foot.y;
    foot.fromZ = foot.z;
    foot.fromYaw = foot.yaw;
    foot.fromPitch = foot.pitch;
    foot.s = 0;
    foot.since = cycle(foot);
  }

  const cycle = (foot: Foot) => (foot === right ? phase : (phase + 0.5) % 1);

  function plant(foot: Foot, p: Player) {
    const back = ankleZ(foot.pitch);
    const x = (foot.x - Math.sin(foot.yaw) * back) * scale;
    const z = (foot.z - Math.cos(foot.yaw) * back) * scale;
    const sin = Math.sin(p.facing);
    const cos = Math.cos(p.facing);
    foot.planted = true;
    foot.pinX = p.x + x * cos + z * sin;
    foot.pinZ = p.z - x * sin + z * cos;
    foot.pinYaw = foot.yaw + p.facing;
  }

  /** Kaki yang menapak: diam di dunia, tumit turun lalu terangkat bertumpu di bola kaki. */
  function stand(foot: Foot, p: Player, pitch: number, dt: number) {
    const dx = foot.pinX - p.x;
    const dz = foot.pinZ - p.z;
    const sin = Math.sin(p.facing);
    const cos = Math.cos(p.facing);
    foot.pitch += (pitch - foot.pitch) * ease(dt, 45);
    foot.yaw = wrap(foot.pinYaw - p.facing);
    const back = ankleZ(foot.pitch);
    foot.x = (dx * cos - dz * sin) / scale + Math.sin(foot.yaw) * back;
    foot.z = (dx * sin + dz * cos) / scale + Math.cos(foot.yaw) * back;
    foot.y = ankleY(foot.pitch);
  }

  /** Kaki yang melayang dari titik angkat ke titik mendarat; `carry` = sisa laju tanah di kedua ujung. */
  function fly(foot: Foot, x: number, z: number, yaw: number, pitch: number, height: number, carry: number, tuck: number) {
    const s = foot.s;
    const e = s * s * (3 - 2 * s);
    const bend = (s * (1 - s) ** 2 * 0.85 - s * s * (1 - s) * 0.85) * carry;
    const arc = Math.sin(Math.PI * s ** 0.8);
    const back = ankleZ(pitch);
    foot.yaw = foot.fromYaw + wrap(yaw - foot.fromYaw) * e;
    foot.x = lerp(foot.fromX, x + Math.sin(yaw) * back, e) - dirX * bend + foot.side * 0.025 * arc;
    foot.z = lerp(foot.fromZ, z + Math.cos(yaw) * back, e) - dirZ * bend;
    foot.y = lerp(foot.fromY, ankleY(pitch), e) + height * arc;
    foot.pitch = lerp(foot.fromPitch, pitch, e) + tuck * Math.sin(Math.PI * s);
  }

  const tooFar = (foot: Foot, drop: number) =>
    Math.hypot(foot.x - foot.side * 0.105, foot.z, HIP - drop - foot.y) > REACH;

  function startWalking() {
    walking = true;
    // Yang tertinggal di belakang melangkah duluan.
    const behind = right.x * dirX + right.z * dirZ < left.x * dirX + left.z * dirZ ? right : left;
    const first = !right.planted ? right : !left.planted ? left : behind;
    phase = (duty + 0.01 + (first === right ? 0 : 0.5)) % 1;
    for (const foot of pair) if (!foot.planted) raise(foot);
  }

  function stepAlong(foot: Foot, p: Player, now: HeroPose, dt: number) {
    const at = cycle(foot);
    // Mendarat di tumit saat maju, di ujung kaki saat mundur.
    const ahead = Math.sin(foot.yaw) * dirX + Math.cos(foot.yaw) * dirZ;
    const strike = ahead > 0 ? -lerp(0.34, 0.16, run) * ahead : -0.45 * ahead;
    if (foot.planted) {
      const u = at / duty;
      const push = ahead > 0 ? lerp(0.25, lerp(0.85, 1, run), ahead) : 0.12;
      stand(foot, p, strike * (1 - smooth(u / 0.22)) + push * smooth((u - 0.5) / 0.55), dt);
      if ((at >= duty && at < 0.98) || tooFar(foot, now.drop)) raise(foot);
      return;
    }
    const before = foot.s;
    foot.s = at >= foot.since ? (at - foot.since) / Math.max(0.05, 1 - foot.since) : 1;
    if (foot.s < before) foot.s = 1;
    // Fasenya lewat sedikit di antara dua frame: titik mendaratnya dimundurkan sejauh itu.
    const front = (lead - (foot.s >= 1 ? Math.min(at, 0.2) * stride : 0)) / scale;
    const x = foot.side * lane * Math.cos(hipYaw) + dirX * front;
    const z = -foot.side * lane * Math.sin(hipYaw) + dirZ * front;
    const carry = (stride * (1 - foot.since)) / scale;
    fly(foot, x, z, hipYaw + foot.side * 0.1, strike, lift, carry, 0.35 * run * Math.max(0, ahead));
    if (foot.s >= 1) plant(foot, p);
  }

  function stepInto(foot: Foot, other: Foot, p: Player, now: HeroPose, want: HeroPose, hurry: boolean, dt: number) {
    const goal = foot === right ? want.footR : want.footL;
    const yaw = foot === right ? want.yawR : want.yawL;
    if (foot.planted) {
      stand(foot, p, 0, dt);
      const miss = Math.hypot(goal.x - foot.x, goal.z - foot.z);
      const rest = other === right ? want.footR : want.footL;
      const worst = miss >= Math.hypot(rest.x - other.x, rest.z - other.z);
      const off = miss > 0.09 || Math.abs(wrap(yaw - foot.yaw)) > 0.4;
      if ((off && other.planted && (worst || miss > 0.2)) || tooFar(foot, now.drop)) raise(foot);
      return;
    }
    foot.s = Math.min(1, foot.s + dt / (hurry ? 0.15 : 0.23));
    fly(foot, goal.x, goal.z, yaw, 0, hurry ? 0.09 : 0.06, 0, 0.15);
    if (foot.s >= 1) plant(foot, p);
  }

  /** Dipanggil setelah pose dikejar, menimpa kaki di `now`. */
  function feet(now: HeroPose, want: HeroPose, p: Player, dt: number) {
    if (!active) {
      active = true;
      walking = false;
      for (const foot of pair) {
        const at = foot === right ? now.footR : now.footL;
        foot.x = at.x;
        foot.y = at.y;
        foot.z = at.z;
        foot.yaw = foot === right ? now.yawR : now.yawL;
        foot.pitch = 0;
        if (foot.y > SOLE + 0.03) raise(foot);
        else plant(foot, p);
      }
    }
    if (dt > 0) {
      const go = (p.state === 'run' || p.state === 'guard') && speed > 0.35;
      if (go && !walking) startWalking();
      else if (!go && walking) {
        walking = false;
        for (const foot of pair) if (!foot.planted) raise(foot);
      }
      if (walking) {
        phase = (phase + moved / stride) % 1;
        stepAlong(right, p, now, dt);
        stepAlong(left, p, now, dt);
      } else {
        const hurry = p.state === 'hurt';
        stepInto(right, left, p, now, want, hurry, dt);
        stepInto(left, right, p, now, want, hurry, dt);
      }
    }
    now.footR.set(right.x, right.y, right.z);
    now.footL.set(left.x, left.y, left.z);
    now.yawR = right.yaw;
    now.yawL = left.yaw;
    now.pitchR = right.pitch;
    now.pitchL = left.pitch;
  }

  /** Gerakan lain memegang kakinya sendiri; nanti dipijakkan ulang. */
  function release() {
    active = false;
    settled = 0;
  }

  return { track, settle, stroll, prowl, feet, release };
}

// Seberapa keras tiap serangan, ke mana senjatanya melintas (1 = ke kiri penyerang), dan seberapa menindih.
export type BlowName = AttackName | CutName;
const BLOWS: Record<BlowName, { power: number; side: number; crush: number }> = {
  sweep: { power: 1, side: -1, crush: 0 },
  combo1: { power: 0.85, side: -1, crush: 0 },
  combo2: { power: 1, side: 1, crush: 0 },
  slam: { power: 1.35, side: 0, crush: 1 },
  leap: { power: 1.35, side: 0, crush: 0.7 },
  nova: { power: 1.2, side: 0, crush: 0 },
  // Pedang Pengembara lain, di duel.
  left: { power: 0.8, side: 1, crush: 0 },
  right: { power: 0.8, side: -1, crush: 0 },
  downLeft: { power: 0.85, side: 1, crush: 0.25 },
  downRight: { power: 0.85, side: -1, crush: 0.25 },
  upLeft: { power: 0.9, side: 1, crush: 0 },
  upRight: { power: 0.85, side: -1, crush: 0 },
  down: { power: 0.9, side: 0, crush: 0.7 },
  up: { power: 0.9, side: 0, crush: 0 },
  thrust: { power: 1.15, side: 0, crush: 0 },
  turnLeft: { power: 1.15, side: 1, crush: 0 },
  turnRight: { power: 1.15, side: -1, crush: 0 },
  cleave: { power: 1.35, side: 0, crush: 1 },
};

export const createBlow = () => ({ x: 0, z: -1, power: 1, crush: 0, broken: false });
type Blow = ReturnType<typeof createBlow>;

/** Isi `blow` di ruang badan. (pushX, pushZ) = dari penyerang ke pemain, di dunia. */
export function takeBlow(blow: Blow, pushX: number, pushZ: number, facing: number, attack: BlowName | null, broken: boolean) {
  const { power, side, crush } = BLOWS[attack ?? 'slam'];
  // Sapuan melempar searah lintasan senjata, bukan cuma menjauh dari boss.
  const x = side ? pushX * 0.5 + pushZ * side : pushX;
  const z = side ? pushZ * 0.5 - pushX * side : pushZ;
  const length = Math.hypot(x, z) || 1;
  const sin = Math.sin(facing);
  const cos = Math.cos(facing);
  blow.x = (x * cos - z * sin) / length;
  blow.z = (x * sin + z * cos) / length;
  blow.power = power;
  blow.crush = crush;
  blow.broken = broken;
}

/** Terhuyung searah pukulan: badan terlempar, kepala menyusul, kaki mengejar, lalu tegak lagi. */
export function hurtPose(want: HeroPose, p: Player, blow: Blow) {
  const t = clamp01(p.time / p.stun);
  const { x, z, crush } = blow;
  const k = blow.power * (1 - smooth((t - 0.22) / 0.78));
  const whip = blow.power * Math.sin(Math.PI * clamp01(0.3 + t * 1.15)); // kepala telat dan lebih cepat pulih
  const front = Math.max(0, -z);
  const behind = Math.max(0, z);
  const across = Math.abs(x);

  want.lean = (0.55 * behind - 0.52 * front * (1 - crush)) * k + crush * 0.55 * k * (1 - behind);
  want.roll = -0.6 * x * k;
  want.twist = (0.7 * x - 0.4 * front * (1 - across)) * k;
  want.swivel = 0.25 * x * k;
  want.shiftX = 0.13 * x * k;
  want.shiftZ = 0.12 * z * k;
  want.drop = 0.05 + (0.07 + crush * 0.17) * k;
  want.nod = (0.45 * behind - 0.5 * front * (1 - crush) + 0.35 * crush) * whip;
  want.look = 0.55 * x * whip;
  want.cock = -0.45 * x * whip;

  // Lengan tertinggal: dari depan terlempar ke depan, dari belakang tertarik ke belakang.
  want.hand.set(-0.42 - 0.1 * k + 0.12 * Math.max(0, x) * k, 0.08 + (0.26 * front + 0.14 * across - 0.34 * crush) * k, 0.1 + (0.2 * front - 0.36 * behind) * k);
  want.aim.set(-0.6 - 0.5 * k, -0.35 + (0.75 * front - 0.7 * crush + 0.4 * across) * k, 0.6 - 0.8 * behind * k);
  want.off.set(0.38 + 0.12 * k + 0.08 * x * k, 0.12 + (0.24 * front - 0.3 * crush + 0.26 * Math.max(0, x)) * k, 0.14 + (0.16 * front - 0.34 * behind) * k);
  want.face.set(0.75, 0.3 * k, 0.65 - 0.5 * across * k);
  if (blow.broken) {
    // Perisai jebol: terhempas ke samping, dada terbuka.
    want.off.set(0.46 + 0.06 * k, 0.16 + 0.36 * k, 0.12 - 0.26 * k);
    want.face.set(0.95, 0.5 * k, 0.4 - 0.5 * k);
    want.twist += 0.45 * k;
  }

  // Kaki di sisi jatuhnya menahan duluan, yang satunya menyusul.
  const brace = 0.3 * k;
  const firstR = x < -0.25 || (across <= 0.25 && z < 0) ? 1 : 0.35;
  want.footR.set(-0.17 + x * brace * firstR, SOLE, -0.08 + z * brace * firstR);
  want.footL.set(0.16 + x * brace * (1.35 - firstR), SOLE, 0.12 + z * brace * (1.35 - firstR));
  want.angry = 1;
}

/** Pukulan yang tertahan perisai: `recoil` 1 -> 0. */
export function guardJolt(want: HeroPose, blow: Blow, recoil: number) {
  const k = recoil * blow.power * 1.35;
  const { x, z, crush } = blow;
  want.off.x += 0.13 * x * k;
  want.off.y += (0.05 * Math.abs(x) - 0.1 * crush) * k;
  want.off.z -= 0.16 * k;
  want.face.x += 0.7 * x * k;
  want.face.y += (0.15 + 0.55 * crush) * k;
  want.lean += (0.34 * z + 0.45 * crush) * k;
  want.roll -= 0.42 * x * k;
  want.twist += 0.42 * x * k;
  want.swivel += 0.12 * x * k;
  want.shiftX += 0.12 * x * k;
  want.shiftZ += 0.11 * z * k;
  want.drop += (0.05 + 0.15 * crush) * k;
  want.nod += 0.2 * k;
  want.cock -= 0.18 * x * k;
}
