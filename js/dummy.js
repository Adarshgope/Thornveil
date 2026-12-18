// ---------------------------------------------------------------
// The opponent slot. It is a normal Fighter (same hurtbox, hitbox,
// clash and pogo rules as a real opponent) whose "controls" are an
// AI instead of a keyboard. Press T to cycle its mode:
//
//   BOT         the Duelist (bot.js): a real opponent that fights back
//   STATIC      stands still, takes knockback, walks slowly home
//   POGO_GUARD  hangs from a silk thread: practise pogo chains
//   SPAR        telegraphs (needle glint) and swings every ~1.8s:
//               practise clashes, parries, and whiff punishes
//   OFF         gone, the arena is yours
// ---------------------------------------------------------------

const DUMMY_MODES = ['BOT', 'STATIC', 'POGO_GUARD', 'SPAR', 'OFF'];
const DUMMY_MODE_LABEL = { BOT: 'the duelist', STATIC: 'static bag', POGO_GUARD: 'pogo target', SPAR: 'sparring', OFF: 'off' };

const SPAR = {
  interval: 1.8,      // seconds between swings
  telegraph: 0.4,     // warning glint before each swing
  keepAway: [60, 120] // tries to stay this far (px) from you
};

class DummyController {
  constructor(game) {
    this.game = game;
    this.mode = CONFIG.startDummyMode;
    this.fighter = null;
    this.bot = new BotController(game);
    this.reset();
  }

  get active() { return this.mode !== 'OFF'; }

  reset() {
    this.timer = 1.2;
    this.phase = 'idle';
  }

  cycle() {
    this.setMode(DUMMY_MODES[(DUMMY_MODES.indexOf(this.mode) + 1) % DUMMY_MODES.length]);
  }

  setMode(mode) {
    this.mode = mode;
    const f = this.fighter;
    if (!f) return;
    f.isDummy = mode !== 'BOT';             // the bot can be defeated; dummies can't
    f.setPalette(mode === 'BOT' ? 'crimson' : 'slate');
    f.respawn(true);
    this.bot.reset();
    f.tether = mode === 'POGO_GUARD' ? { x: f.spawn.x, y: f.spawn.y - 110 } : null;
    if (f.tether) f.y = f.tether.y - f.h;
    this.reset();
  }

  // Called by the Fighter once per step: returns its virtual input.
  sample(f) {
    if (this.mode === 'BOT') return this.bot.sample(f);
    const inp = emptyInput();
    const foe = this.game.p1;
    if (!foe || !foe.alive) return inp;
    const dx = foe.cx - f.cx, dy = foe.cy - f.cy;
    inp.faceX = sign(dx) || f.facing;

    if (this.mode === 'STATIC') {
      const home = f.spawn.x - f.cx;
      if (f.onGround && f.hitstun <= 0 && Math.abs(home) > 6) inp.moveX = sign(home) * 0.3;
    } else if (this.mode === 'SPAR') {
      this.timer -= DT;
      if (this.phase === 'idle') {
        const dist = Math.abs(dx);
        if (f.hitstun <= 0 && !f.action) {
          if (dist > SPAR.keepAway[1]) inp.moveX = sign(dx) * 0.45;
          else if (dist < SPAR.keepAway[0]) inp.moveX = -sign(dx) * 0.35;
        }
        if (this.timer <= 0 && f.hitstun <= 0) {
          this.phase = 'telegraph';
          this.timer = SPAR.telegraph;
          f.telegraph(SPAR.telegraph);
        }
      } else if (this.phase === 'telegraph') {
        if (f.hitstun > 0) {                 // interrupted by your hit
          this.phase = 'idle';
          this.timer = 1.0;
          f.telegraphT = 0;
        } else if (this.timer <= 0) {
          inp.attackPressed = true;
          inp.up = dy < -50;                 // you're above: anti-air up slash
          inp.moveY = inp.up ? -1 : 0;
          this.phase = 'idle';
          this.timer = SPAR.interval;
        }
      }
    }
    return inp;
  }
}
