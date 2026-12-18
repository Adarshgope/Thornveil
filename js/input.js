// ---------------------------------------------------------------
// Input. Every fighter owns a "controls" object with a sample()
// method that returns one VIRTUAL INPUT snapshot per game step:
//
//   { moveX, moveY,            -1..1 (analog-friendly)
//     up, down,                aim booleans
//     jumpHeld,  jumpPressed,
//     attackHeld, attackPressed,
//     dashHeld,  dashPressed,
//     skillHeld, skillPressed,
//     bindPressed, harpoonPressed,
//     faceX }                  optional: turn to face this way (AI only)
//
// Keyboard, gamepad, the training dummy's AI, and (later) the online
// opponent all produce this same shape, so Fighter code never needs
// to know who is controlling it.
// ---------------------------------------------------------------

const Keys = {
  held: new Set(),     // keys / mouse buttons currently down
  tapped: new Set(),   // pressed since the last real game step (catches very quick taps)
};

const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'attack', 'dash', 'skill', 'bind', 'harpoon'];

const BINDINGS = {
  // Player 1: the Silksong keyboard layout.
  p1: {
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
    jump: ['Space'],
    dash: ['ShiftLeft'],           // Sprint: tap = quick dash, hold = sprint
    bind: ['KeyR'],                // heal
    harpoon: ['KeyF'],
  },
  p1Mouse: {
    attack: ['Mouse0'],            // left click
    skill: ['Mouse2'],             // right click: Skill / Tool (pin · W + it = silk whirl)
  },
  p1ArrowAlias: { left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'] },
  // Two players on one keyboard: P1 gets keyboard attack/skill keys too ...
  p1Local2: { attack: ['KeyC'], skill: ['KeyX'] },
  // ... and P2 uses the arrows + the keys next to them (or the numpad).
  p2: {
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    jump: ['Slash', 'Numpad0'], attack: ['Period', 'Numpad1'], dash: ['ShiftRight', 'Numpad2'],
    skill: ['Comma', 'Numpad3'], bind: ['Semicolon', 'Numpad4'], harpoon: ['Quote', 'Numpad5'],
  },
};

// Game-wide keys (not tied to a player).
const SYSTEM_KEYS = {
  arena1: ['Digit1'], arena2: ['Digit2'],
  dummyMode: ['KeyT'],
  debug: ['Backquote', 'F1'],
  help: ['Tab'],
};

function mergeBindings(...sets) {
  const out = {};
  for (const s of sets) for (const [a, codes] of Object.entries(s)) out[a] = [...(out[a] || []), ...codes];
  return out;
}

function bindingsForP1() {
  const sets = [BINDINGS.p1];
  if (CONFIG.p1AllowMouse) sets.push(BINDINGS.p1Mouse);
  if (!CONFIG.p2Enabled) sets.push(BINDINGS.p1ArrowAlias);
  else sets.push(BINDINGS.p1Local2);
  return mergeBindings(...sets);
}

function bindingsForP2() { return BINDINGS.p2; }

const GAME_KEYS = new Set([
  ...Object.values(BINDINGS.p1).flat(), ...Object.values(BINDINGS.p2).flat(), ...Object.values(BINDINGS.p1Local2).flat(),
  ...Object.values(SYSTEM_KEYS).flat(),
]);

function pressCode(code, repeat) {
  if (!repeat) Keys.tapped.add(code);
  Keys.held.add(code);
}

// Typing in a text box (the room code) or clicking menu buttons is not game input.
const isUiTarget = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON' || (e.target.closest && e.target.closest('#menu')));

addEventListener('keydown', (e) => {
  if (isUiTarget(e)) return;
  if (GAME_KEYS.has(e.code)) e.preventDefault(); // stop Space scrolling, Tab moving focus, F1 help
  pressCode(e.code, e.repeat);
});
addEventListener('keyup', (e) => Keys.held.delete(e.code));
addEventListener('mousedown', (e) => { if (isUiTarget(e)) return; e.preventDefault(); pressCode('Mouse' + e.button, false); });
addEventListener('mouseup', (e) => Keys.held.delete('Mouse' + e.button));
addEventListener('contextmenu', (e) => e.preventDefault()); // right click = skill, not a menu
addEventListener('blur', () => Keys.held.clear());          // avoid "stuck" keys when tabbing away

function emptyInput() {
  return {
    moveX: 0, moveY: 0, up: false, down: false,
    jumpHeld: false, jumpPressed: false, attackHeld: false, attackPressed: false,
    dashHeld: false, dashPressed: false, skillHeld: false, skillPressed: false,
    bindPressed: false, harpoonPressed: false, parryPressed: false, faceX: 0,
  };
}

// Remembers recent presses for a short time so slightly-early inputs
// still count ("buffering"). Each fighter owns one.
class InputBuffer {
  constructor() { this.t = Object.create(null); }
  press(name, seconds) { this.t[name] = seconds; }
  has(name) { return this.t[name] > 0; }
  consume(name) { const had = this.t[name] > 0; this.t[name] = 0; return had; }
  tick(dt) { for (const k in this.t) this.t[k] -= dt; }
  clear() { this.t = Object.create(null); }
}

// Keyboard / mouse / gamepad for one local player.
class LocalInput {
  constructor(bindingsFn, gamepadIndex = 0) {
    this.bindingsFn = bindingsFn;   // a function, so CONFIG changes apply live
    this.gamepadIndex = gamepadIndex;
    this.prev = {};
  }

  sample() {
    const bind = this.bindingsFn();
    const held = {}, tap = {};
    for (const a of ACTIONS) {
      const codes = bind[a] || [];
      held[a] = codes.some((k) => Keys.held.has(k));
      tap[a] = codes.some((k) => Keys.tapped.has(k));
    }
    let mx = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    let my = (held.down ? 1 : 0) - (held.up ? 1 : 0);

    // Optional gamepad (Xbox / PlayStation layout).
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && pads[this.gamepadIndex];
    if (gp) {
      const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.25) mx = clamp(ax * 1.25, -1, 1);
      if (Math.abs(ay) > 0.5) my = sign(ay);
      if (b(14)) mx = -1;
      if (b(15)) mx = 1;
      if (b(12)) my = -1;
      if (b(13)) my = 1;
      held.jump = held.jump || b(0);
      held.attack = held.attack || b(2);
      held.bind = held.bind || b(1);
      held.skill = held.skill || b(3);
      held.dash = held.dash || b(7) || b(6);
      held.harpoon = held.harpoon || b(5);
    }

    const pressed = (a) => tap[a] || (held[a] && !this.prev[a]);
    const out = {
      moveX: mx, moveY: my, up: my < 0, down: my > 0,
      jumpHeld: held.jump, jumpPressed: pressed('jump'),
      attackHeld: held.attack, attackPressed: pressed('attack'),
      dashHeld: held.dash, dashPressed: pressed('dash'),
      skillHeld: held.skill, skillPressed: pressed('skill'),
      bindPressed: pressed('bind'), harpoonPressed: pressed('harpoon'),
      faceX: 0,
    };
    this.prev = held;
    return out;
  }
}
