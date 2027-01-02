import type { SkillId } from './sim/types.ts';

const DEAD_ZONE = 0.22;

export type Tap = 'lock' | 'retry' | 'confirm' | 'pause' | 'panel' | 'mute' | 'switch';
/** Tombol satu pemain. Arahnya masih relatif ke kamera: x = kanan, y = menjauh. */
export interface Controls {
  x: number;
  y: number;
  dodge: boolean;
  attack: boolean;
  heavy: boolean;
  sprint: boolean;
  guard: boolean;
  skill?: SkillId;
}
type Keys = Record<'left' | 'right' | 'up' | 'down' | 'dodge' | 'attack' | 'heavy' | 'sprint' | 'guard', string[]> & { skills?: [string[], string[], string[]] };

const WASD = { left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'] };
const ARROWS = { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'] };
const SOLO: Keys = {
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'],
  dodge: ['Space', 'Mouse2'], attack: ['KeyJ', 'Mouse0'], heavy: ['KeyL'], sprint: ['ShiftLeft', 'ShiftRight'], guard: ['KeyK'],
  skills: [['KeyC'], ['KeyV'], ['KeyB']],
};
// Berbagi satu keyboard. Numpad jadi pilihan kedua buat Pemain 2, kalau ada.
const DUEL: [Keys, Keys] = [
  { ...WASD, dodge: ['Space'], attack: ['KeyF'], heavy: ['KeyG'], sprint: ['ShiftLeft'], guard: ['KeyH'], skills: [['KeyC'], ['KeyV'], ['KeyB']] },
  { ...ARROWS, dodge: ['KeyI', 'Numpad0'], attack: ['KeyK', 'Numpad1'], heavy: ['KeyL', 'Numpad2'], sprint: ['ShiftRight'], guard: ['KeyJ', 'Numpad3'],
    skills: [['KeyU', 'Numpad4'], ['KeyO', 'Numpad5'], ['KeyP', 'Numpad6']] },
];
const MENU: Record<string, Tap | undefined> = {
  KeyQ: 'lock', Tab: 'lock', Mouse1: 'lock', KeyR: 'retry', Enter: 'confirm', Escape: 'pause', KeyT: 'panel', KeyM: 'mute',
};

const connected = () => (navigator.getGamepads?.() ?? []).filter((pad) => pad !== null);
/** Satu gamepad dipegang Pemain 2, sisanya keyboard. Dua gamepad: masing-masing satu. */
export const padOwners = (): { one: boolean; two: boolean } => {
  const count = connected().length;
  return { one: count > 1, two: count > 0 };
};

export function createInput(canvas: HTMLCanvasElement) {
  const held = new Set<string>();
  /** Yang baru dipencet sejak dibaca terakhir. */
  const struck = new Set<string>();
  let mouseX = 0;
  const padsWere = new Map<number, boolean[]>();

  addEventListener('keydown', (e) => {
    if (e.target instanceof Element && e.target.closest('input, button') && (e.code === 'Space' || e.code === 'Enter')) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;
    held.add(e.code);
    struck.add(e.code);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());

  canvas.addEventListener('mousedown', (e) => struck.add(`Mouse${e.button}`));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousemove', (e) => {
    if (e.buttons || document.pointerLockElement === canvas) mouseX += e.movementX;
  });

  function fromKeys(keys: Keys): Controls {
    const down = (name: Exclude<keyof Keys, 'skills'>) => keys[name].some((code) => held.has(code));
    const tapped = (name: Exclude<keyof Keys, 'skills'>) => keys[name].some((code) => struck.has(code));
    const skill = keys.skills?.findIndex((codes) => codes.some((code) => struck.has(code))) ?? -1;
    return {
      skill: skill < 0 ? undefined : (skill as SkillId),
      x: Number(down('right')) - Number(down('left')),
      y: Number(down('up')) - Number(down('down')),
      dodge: tapped('dodge'), attack: tapped('attack'), heavy: tapped('heavy'),
      sprint: down('sprint'), guard: down('guard'),
    };
  }

  function addPad(pad: Gamepad, player: Controls, taps: Set<Tap>) {
    const [lx, ly] = pad.axes;
    if (Math.hypot(lx, ly) > DEAD_ZONE) {
      player.x = lx;
      player.y = -ly;
    }
    const down = pad.buttons.map((button) => button.pressed);
    const was = padsWere.get(pad.index) ?? [];
    const tapped = (i: number) => down[i] && !was[i];
    player.dodge ||= tapped(1);
    player.attack ||= tapped(5) || tapped(2);
    player.heavy ||= tapped(7) || tapped(3);
    player.sprint ||= down[10];
    player.guard ||= down[4];
    if (tapped(6)) player.skill = 0;
    if (tapped(0)) player.skill = 1;
    if (tapped(8)) player.skill = 2;
    if (tapped(11)) taps.add('lock');
    if (tapped(0)) taps.add('confirm');
    if (tapped(9)) taps.add('pause');
    if ([12, 13, 14, 15].some(tapped)) taps.add('switch');
    padsWere.set(pad.index, down);
  }

  function read(dt: number, duel: boolean) {
    const taps = new Set<Tap>();
    for (const code of struck) {
      const tap = MENU[code];
      if (tap) taps.add(tap);
    }
    const players = (duel ? DUEL : [SOLO]).map(fromKeys);
    struck.clear();
    let turn = mouseX * 0.0045;
    mouseX = 0;

    const pads = connected();
    if (duel) {
      if (pads.length === 1) addPad(pads[0], players[1], taps);
      else pads.slice(0, 2).forEach((pad, i) => addPad(pad, players[i], taps));
    } else if (pads.length) {
      addPad(pads[0], players[0], taps);
      if (Math.abs(pads[0].axes[2]) > DEAD_ZONE) turn += pads[0].axes[2] * 2.7 * dt;
    }
    return { players, turn, taps };
  }

  return { read };
}
