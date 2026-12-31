const DEAD_ZONE = 0.22;

export type Tap = 'dodge' | 'attack' | 'heavy' | 'lock' | 'retry' | 'confirm' | 'pause' | 'panel' | 'mute';

export function createInput(canvas: HTMLCanvasElement) {
  const held = new Set<string>();
  const pressed = new Set<Tap>();
  let mouseX = 0;
  let padWas: boolean[] = [];

  const actions: Record<string, Tap | undefined> = {
    Space: 'dodge',
    KeyJ: 'attack',
    KeyL: 'heavy',
    KeyQ: 'lock',
    KeyR: 'retry',
    Enter: 'confirm',
    Escape: 'pause',
    KeyT: 'panel',
    KeyM: 'mute',
  };

  addEventListener('keydown', (e) => {
    if (e.target instanceof Element && e.target.closest('input, button') && (e.code === 'Space' || e.code === 'Enter')) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault();
    if (e.repeat) return;
    held.add(e.code);
    const action = actions[e.code];
    if (action) pressed.add(action);
    if (e.code === 'Tab') pressed.add('lock');
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());

  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) pressed.add('attack');
    if (e.button === 1) pressed.add('lock');
    if (e.button === 2) pressed.add('dodge');
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousemove', (e) => {
    if (e.buttons || document.pointerLockElement === canvas) mouseX += e.movementX;
  });

  function read(dt: number) {
    let x = (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
    let y = (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) - (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0);
    let sprint = held.has('ShiftLeft') || held.has('ShiftRight');
    let turn = mouseX * 0.0045;
    let guard = held.has('KeyK');
    mouseX = 0;

    const pad = navigator.getGamepads?.().find(Boolean);
    if (pad) {
      const [lx, ly, rx] = pad.axes;
      if (Math.hypot(lx, ly) > DEAD_ZONE) {
        x = lx;
        y = -ly;
      }
      if (Math.abs(rx) > DEAD_ZONE) turn += rx * 2.7 * dt;
      const down = pad.buttons.map((button) => button.pressed);
      const tapped = (i: number) => down[i] && !padWas[i];
      if (tapped(1)) pressed.add('dodge');
      if (tapped(5) || tapped(2)) pressed.add('attack');
      if (tapped(7) || tapped(3)) pressed.add('heavy');
      if (tapped(11)) pressed.add('lock');
      if (tapped(0)) pressed.add('confirm');
      if (tapped(9)) pressed.add('pause');
      sprint ||= down[10];
      guard ||= down[4];
      padWas = down;
    }

    const taps = new Set(pressed);
    pressed.clear();
    return { x, y, sprint, guard, turn, taps };
  }

  return { read };
}
