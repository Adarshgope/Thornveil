// ---------------------------------------------------------------
// The Duelist: a bot opponent in the style of a fast fencing boss.
// It plays by the same rules as you: it only ever produces a
// virtual input snapshot (like a keyboard would), so the Fighter
// physics, hitboxes, clashes and pogos are identical for both sides.
//
// Its kit: glint-telegraphed dash lunges, 2-3 hit slash strings,
// diving down-strikes from the air, anti-air up slashes, backsteps,
// leaping over you when cornered, and a counter stance that parries
// your attack and answers with a riposte lunge. Below half health
// it thinks and reacts faster.
//
// Difficulty: tweak BOT_TUNING (lower reaction / think = harder).
// ---------------------------------------------------------------

const BOT_TUNING = {
  reaction: 0.12,          // seconds before it "sees" what you just did
  phase2Reaction: 0.09,    // ... once it's below half health
  thinkMin: 0.12,          // pause between decisions (seconds)
  thinkMax: 0.26,
  phase2Think: 0.7,        // think time multiplier below half health
  lungeTelegraph: 0.22,    // needle glint before a lunge (fairness!)
  phase2Telegraph: 0.16,
  parryChance: 0.26,       // up close, how often it takes a counter stance
  reactParry: 0.35,        // when you lunge/dive at it: chance to parry ...
  reactDodge: 0.35,        // ... or to dodge
  afterHitAnswer: 0.6,     // after being hit: chance to backstep / parry
};

const ATTACK_ACTIONS = ['slash', 'upslash', 'downslash', 'dive', 'lunge'];

class BotController {
  constructor(game) {
    this.game = game;
    this.reset();
  }

  reset() {
    this.plan = [];
    this.think = 0.7;
    this.reactCd = 0;
    this.hist = [];
    this.lastSeenAction = null;
    this.wasStunned = false;
    this.strafe = 1;
    this.strafeT = 0;
  }

  // Remember what the opponent did, and return what it looked like
  // `delay` seconds ago (that's the bot's reaction time).
  perceive(foe, delay) {
    this.hist.push({
      cx: foe.cx, cy: foe.cy, bottom: foe.bottom, vx: foe.vx, vy: foe.vy,
      action: foe.action, onGround: foe.onGround, hitstun: foe.hitstun,
    });
    if (this.hist.length > 40) this.hist.shift();
    return this.hist[Math.max(0, this.hist.length - 1 - Math.round(delay / DT))];
  }

  setPlan(steps) { this.plan = steps; }

  sample(f) {
    const B = BOT_TUNING, g = this.game, foe = g.p1, inp = emptyInput();
    if (!foe || !foe.alive || !f.alive) { this.plan = []; return inp; }
    const phase2 = f.hp <= f.maxHp / 2;
    const seen = this.perceive(foe, phase2 ? B.phase2Reaction : B.reaction);
    const dx = seen.cx - f.cx, dy = seen.cy - f.cy, adx = Math.abs(dx);
    const dir = sign(dx) || f.facing;
    inp.faceX = dir;
    if (this.reactCd > 0) this.reactCd -= DT;

    // got hit: drop everything; maybe answer once it recovers
    if (f.hitstun > 0) { this.plan = []; this.wasStunned = true; return inp; }
    if (this.wasStunned) {
      this.wasStunned = false;
      if (Math.random() < B.afterHitAnswer)
        this.setPlan(adx < 110 && Math.random() < 0.5 ? this.pParry() : this.pBackstep(-dir));
    }

    // react to an attack it has just noticed
    const newAttack = seen.action !== this.lastSeenAction && ATTACK_ACTIONS.includes(seen.action);
    this.lastSeenAction = seen.action;
    if (newAttack && this.reactCd <= 0 && !f.locked && (!this.plan.length || this.plan[0].soft)) {
      const threat = seen.action === 'lunge' || seen.action === 'dive' ? (adx < 300 ? 1 : 0) : adx < 110 ? 0.6 : 0;
      const r = Math.random();
      if (threat > 0) {
        if (r < B.reactParry * threat) this.setPlan(this.pParry());
        else if (r < (B.reactParry + B.reactDodge) * threat)
          this.setPlan(seen.action === 'dive' || dy < -40 || Math.random() < 0.5 ? this.pBackstep(-dir) : this.pJumpOver(dir));
        this.reactCd = 0.6;
      }
    }

    // never get stuck behind the pillars
    const esc = this.escape(f, inp);
    if (esc) return esc;

    if (this.plan.length) return this.runPlan(f, inp, dir, seen);

    // neutral: keep a fencing distance and shuffle while thinking
    if ((this.strafeT -= DT) <= 0) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = rand(0.3, 0.8); }
    if (f.onGround) {
      if (adx > 170) inp.moveX = dir * 0.8;
      else if (adx < 70) inp.moveX = -dir * 0.5;
      else inp.moveX = this.strafe * 0.35;
    }
    if ((this.think -= DT) <= 0) {
      this.decide(f, seen, dx, dy, adx, dir, phase2);
      this.think = rand(B.thinkMin, B.thinkMax) * (phase2 ? B.phase2Think : 1);
    }
    return inp;
  }

  decide(f, seen, dx, dy, adx, dir, phase2) {
    const L = this.game.level;
    const pick = (opts) => {
      let r = Math.random() * opts.reduce((s, o) => s + o[0], 0);
      for (const [w, fn] of opts) if ((r -= w) <= 0) return this.setPlan(fn());
    };
    const punishable = seen.hitstun > 0 || ['land', 'recoil', 'bind'].includes(seen.action);
    const close = adx < 85 && Math.abs(dy) < 60;
    const above = dy < -70 && adx < 120;
    const wallGap = Math.min(f.cx - 8 * TILE, L.width - 8 * TILE - f.cx);
    const cornered = wallGap < 60 && sign(L.width / 2 - f.cx) === dir && adx < 130;

    if (punishable && adx < 260) return this.setPlan(adx < 90 ? this.pCombo(3) : this.pLunge(phase2));
    if (cornered && Math.random() < 0.45) return this.setPlan(this.pJumpOver(dir));
    if (above) return pick([[0.6, () => this.pAntiAir(dy)], [0.25, () => this.pBackstep(-dir)], [0.15, () => this.pWait()]]);
    if (close) return pick([
      [0.45, () => this.pCombo(2 + (Math.random() < 0.5 ? 1 : 0))],
      [BOT_TUNING.parryChance, () => this.pParry()],
      [0.15, () => this.pBackstep(-dir)],
      [0.08, () => this.pJumpOver(dir)],
      [0.1, () => this.pWait()],
    ]);
    if (adx < 150) return pick([
      [0.4, () => this.pCombo(2)], [0.25, () => this.pAerial()],
      [0.2, () => this.pLunge(phase2)], [0.15, () => this.pWait()],
    ]);
    if (adx < 300) return pick([
      [0.4, () => this.pLunge(phase2)], [0.25, () => this.pAerial()],
      [0.2, () => this.pSprintIn()], [0.15, () => this.pWait()],
    ]);
    return pick([[0.65, () => this.pSprintIn()], [0.35, () => this.pWait()]]);
  }

  // Run one step of the current plan. A step: { n: frames, inp(dir, f, seen),
  // until(f, seen) to end early, start(f) once, soft: can be interrupted }.
  runPlan(f, inp, dir, seen) {
    const s = this.plan[0];
    if (!s.started) { s.started = true; if (s.start) s.start(f); }
    if (s.inp) Object.assign(inp, s.inp(dir, f, seen));
    s.n--;
    if (s.n <= 0 || (s.until && s.until(f, seen))) this.plan.shift();
    return inp;
  }

  // ---------------- plans ----------------
  pWait() {
    return [{ n: Math.round(rand(6, 18)), soft: true, inp: (d) => ({ moveX: this.strafe * 0.4 }) }];
  }

  // close in, then a string of 2-3 slashes (up slash if you're above)
  pCombo(hits) {
    const steps = [];
    for (let i = 0; i < hits; i++) {
      steps.push({
        n: 16,
        inp: (d, f, s) => ({ moveX: Math.abs(s.cx - f.cx) > 68 ? d * 0.9 : 0 }),
        until: (f, s) => Math.abs(s.cx - f.cx) < 76 && f.attackCd <= 0,
      });
      steps.push({
        n: 1,
        inp: (d, f, s) => {
          const up = s.cy - f.cy < -50;
          return { attackPressed: true, up, moveY: up ? -1 : 0 };
        },
      });
    }
    steps.push({ n: 8, soft: true });
    return steps;
  }

  // needle glint, then a dash straight into a lunge
  pLunge(phase2) {
    const B = BOT_TUNING, t = phase2 ? B.phase2Telegraph : B.lungeTelegraph;
    return [
      { n: Math.round(t / DT), start: (f) => f.telegraph(t) },
      { n: 1, inp: (d) => ({ dashPressed: true, dashHeld: true, moveX: d }) },
      { n: 1, inp: (d) => ({ attackPressed: true, moveX: d }) },
      { n: 16 },
    ];
  }

  // run in fast, then strike out of the sprint (a lunge)
  pSprintIn() {
    return [
      { n: 50, inp: (d) => ({ dashHeld: true, moveX: d }), until: (f, s) => Math.abs(s.cx - f.cx) < 200 },
      { n: 1, inp: (d) => ({ dashHeld: true, moveX: d, attackPressed: true }) },
      { n: 14 },
    ];
  }

  // jump towards you, then dive needle-first when you're on the dive line
  pAerial() {
    return [
      { n: 1, inp: (d) => ({ jumpPressed: true, jumpHeld: true, moveX: d }) },
      {
        n: 34,
        inp: (d) => ({ jumpHeld: true, moveX: d * 0.75 }),
        until: (f, s) => {
          if (f.vy < -150) return false;
          const h = s.bottom - f.bottom, ahead = (s.cx - f.cx) * f.facing;
          return h > 30 && ahead > h * 0.5 && ahead < h * 1.5;
        },
      },
      { n: 1, inp: () => ({ down: true, moveY: 1, attackPressed: true }) },
      { n: 18 },
    ];
  }

  pAntiAir(dy) {
    const steps = [];
    if (dy < -110) steps.push({ n: 1, inp: () => ({ jumpPressed: true, jumpHeld: true }) }, { n: 8, inp: () => ({ jumpHeld: true }) });
    steps.push({ n: 1, inp: () => ({ up: true, moveY: -1, attackPressed: true }) }, { n: 12, soft: true });
    return steps;
  }

  pBackstep(away) {
    return [{ n: 1, inp: () => ({ dashPressed: true, moveX: away }) }, { n: 12, soft: true }];
  }

  pJumpOver(over) {
    return [
      { n: 1, inp: () => ({ jumpPressed: true, jumpHeld: true, moveX: over }) },
      { n: 16, inp: () => ({ jumpHeld: true, moveX: over }) },
      { n: 1, inp: () => ({ jumpPressed: true, jumpHeld: true, moveX: over }) },
      { n: 14, inp: () => ({ jumpHeld: true, moveX: over }) },
    ];
  }

  pParry() {
    return [{ n: 1, inp: () => ({ parryPressed: true }) }, { n: 26 }];
  }

  // If it ends up behind a pillar (or on top of one), climb/walk back out.
  escape(f, inp) {
    const L = this.game.level;
    const innerL = 8 * TILE, innerR = L.width - 8 * TILE, pillarTop = 8 * TILE;
    if (f.cx >= innerL - 4 && f.cx <= innerR + 4) return null;
    this.plan = [];
    const c = f.cx < innerL ? 1 : -1;     // towards the middle
    if (f.bottom <= pillarTop + 2) { inp.moveX = c; return inp; }   // on/above the pillar: go
    if (f.onGround) { inp.jumpPressed = true; inp.jumpHeld = true; inp.moveX = c; return inp; }
    inp.jumpHeld = true;
    if (f.bottom < pillarTop + 110) {           // near the top: double jump over the pillar
      inp.moveX = c;
      if (f.wallDir === 0 && f.canDoubleJump && f.vy > -150) inp.jumpPressed = true;
    } else if (f.wallDir !== 0) { inp.jumpPressed = true; inp.moveX = -f.wallDir; }   // wall-jump climb
    else inp.moveX = sign(f.vx) || c;
    return inp;
  }
}
