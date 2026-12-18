// ---------------------------------------------------------------
// Fighter: one duelist. Movement, needle combat, skills, and the
// pose that the rig (rig.js) draws.
//
// A Fighter never reads the keyboard. Its `controls` object hands it
// a virtual input snapshot each step (see input.js), so the same class
// runs Player 1, the training dummy, and later Player 2 / online.
// Every feel number comes from TUNING in util.js.
// ---------------------------------------------------------------

// Actions that take over movement until they finish.
const LOCKING = new Set(['dive', 'lunge', 'bind', 'whirl', 'harpoon', 'pull', 'land', 'recoil', 'parry']);
const SLASHES = new Set(['slash', 'upslash', 'downslash']);
// Timers that count down to zero every step.
const TIMER_KEYS = ['coyote', 'dashT', 'dashCd', 'attackCd', 'wallJumpLock', 'invuln', 'hitstun',
  'dropTimer', 'pogoGrace', 'harpoonCd', 'parryCd', 'skidT', 'landT', 'brakeT', 'flashT', 'telegraphT', 'comboTimer'];
const DIVE_WINDUP = 0.03;
const LUNGE_WINDUP = 0.03;

class Fighter {
  // opts: { id, controls, spawn: {x, y} (feet), palette, facing, isDummy }
  constructor(game, opts) {
    this.game = game;
    this.id = opts.id;
    this.controls = opts.controls;
    this.isDummy = !!opts.isDummy;
    this.setPalette(opts.palette || 'gilded');
    this.w = 20;
    this.h = 48;
    this.spawnFacing = opts.facing || 1;
    this.buffer = new InputBuffer();
    this.tether = null;   // set by the dummy's POGO_GUARD mode
    this.spawn = { x: opts.spawn.x, y: opts.spawn.y };
    this.respawn(true);
  }

  setPalette(p) {
    this.pal = typeof p === 'string' ? PALETTES[p] : p;
    this.ghostPal = solidPalette(this.pal, this.pal.cloakLit, this.pal.slashEdge);
    this.flashPal = solidPalette(this.pal, '#ffffff', '255,255,255');
  }

  setSpawn(p) { this.spawn = { x: p.x, y: p.y }; }

  respawn(full) {
    Object.assign(this, {
      x: this.spawn.x - this.w / 2, y: this.spawn.y - this.h,
      vx: 0, vy: 0, kx: 0, facing: this.spawnFacing,
      onGround: false, onOneWay: false, wallDir: 0, wallSliding: false,
      coyote: 0, jumpHeld: false, dropTimer: 0, canDoubleJump: true,
      dashT: 0, dashCd: 0, dashing: false, dashDir: 1, airDashesLeft: TUNING.airDashes,
      dashHeldT: 0, sinceDash: 99, sprinting: false, sprintCarry: false,
      action: null, actionT: 0, slashFlip: false, swingStart: 0, swingFrom: 0, swingTo: 0,
      attackCd: 0, whirlTick: -1, wallJumpLock: 0, hitstun: 0, pogoGrace: 0,
      harpoonCd: 0, parryCd: 0, hook: null, pullStuck: false, pinTimer: 0,
      skidT: 0, landT: 0, brakeT: 0, flashT: 0, telegraphT: 0, telegraphMax: 1,
      combo: 0, comboTimer: 0,
      sx: 1, sy: 1, runPhase: 0, ghostTimer: 0, needleA: 1.1, smear: null,
      lagX: 0, lagY: 0, state: 'alive', stateTimer: 0,
    });
    this.safeX = this.x;
    this.safeY = this.y;
    this.hitSet = new Set();
    this.ghosts = [];
    this.pose = { lean: 0, crouch: 0, f0: [5, 0], f1: [-5, 0], reach: 9, head: 0, speedArc: 0 };
    this.tails = CLOAK_PANELS.map((d) => ({ phi: d.rest, w: 0, phi2: d.rest, w2: 0 }));
    this.buffer.clear();
    this.invuln = this.isDummy ? 0 : 0.6;
    if (full) {
      this.maxHp = TUNING.maxHp; this.hp = this.maxHp;
      this.silk = 3;
      this.pins = TUNING.pinMax;
    }
    this.inp = emptyInput();
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get bottom() { return this.y + this.h; }
  get alive() { return this.state === 'alive'; }
  get locked() { return LOCKING.has(this.action); }
  get slashing() { return SLASHES.has(this.action); }

  slashPhase() {
    const T = TUNING, t = this.actionT;
    return t < T.slashWindup ? 'windup' : t < T.slashWindup + T.slashActive ? 'active' : 'recovery';
  }

  startAction(name) {
    this.action = name;
    this.actionT = 0;
    this.hitSet.clear();
  }
  endAction() { this.action = null; this.actionT = 0; }

  cancelDash() { this.dashT = 0; this.dashing = false; }

  telegraph(seconds) { this.telegraphT = this.telegraphMax = seconds; }

  // ================================================================
  // UPDATE (60 times per second)
  // ================================================================
  update(dt) {
    const g = this.game, L = g.level, T = TUNING;
    const inp = (this.inp = this.controls.sample(this));

    this.buffer.tick(dt);
    for (const k of TIMER_KEYS) if (this[k] > 0) this[k] -= dt;
    this.sinceDash += dt;
    for (const gh of this.ghosts) gh.life -= dt;
    this.ghosts = this.ghosts.filter((gh) => gh.life > 0);
    if (this.pins < T.pinMax && (this.pinTimer += dt) >= T.pinRecharge) { this.pins++; this.pinTimer = 0; }

    if (this.state !== 'alive') {
      if ((this.stateTimer -= dt) <= 0) {
        if (this.state === 'dead') { this.stateTimer = 0; return; }   // the Game restarts the round
        else { // back from thorns, onto the last safe ground
          this.state = 'alive';
          this.x = this.safeX; this.y = this.safeY;
          this.vx = this.vy = this.kx = 0;
        }
        g.fx.burst(this.cx, this.cy, this.pal.cloakLit, 14, 160);
      }
      return;
    }

    if (inp.jumpPressed) this.buffer.press('jump', T.jumpBuffer);
    if (inp.attackPressed) this.buffer.press('attack', T.attackBuffer);
    if (inp.dashPressed) this.buffer.press('dash', T.dashBuffer);
    this.dashHeldT = inp.dashHeld ? this.dashHeldT + dt : 0;
    const move = clamp(inp.moveX || 0, -1, 1);
    const moveDir = Math.abs(move) > 0.2 ? sign(move) : 0;
    if (this.action) this.actionT += dt;
    if (this.dashing && this.dashT <= 0) this.onDashEnd(inp, moveDir);

    const canAct = this.hitstun <= 0;
    if (canAct && !this.tether) this.startActions(inp, moveDir);

    if (this.tether) this.updateTethered(dt);
    else if (!this.locked) this.updateFree(dt, inp, move, moveDir, canAct);
    else this.updateAction(dt, inp);
    this.dashing = this.dashT > 0;

    // ---- move + collide ----
    const x0 = this.x, y0 = this.y, wasGround = this.onGround, fallSpeed = this.vy;
    this.kx = approach(this.kx, 0, 2200 * dt);
    this.moveBy((this.vx + this.kx) * dt, this.vy * dt);
    if (this.action === 'pull' && this.actionT > 0.03 &&
        Math.hypot(this.x - x0, this.y - y0) < T.pullSpeed * dt * 0.25) this.pullStuck = true;
    this.afterMove(wasGround, fallSpeed);

    // a finished slash leaves a fading smear behind
    if (this.slashing && this.actionT >= T.slashWindup + T.slashActive + T.slashRecovery) this.endAction();

    // thorns
    if (this.pogoGrace <= 0 && L.rectHazard(this.x + 3, this.y + 8, this.w - 6, this.h - 8))
      this.hurt(1, this.cx, { hazard: true });

    this.animate(dt);
  }

  // ---------------- choosing what to do ----------------
  startActions(inp, moveDir) {
    const T = TUNING;
    const inRecovery = this.slashing && this.slashPhase() === 'recovery';
    const freeish = !this.locked && (!this.slashing || inRecovery);

    // dash (also cancels the tail end of a slash)
    if (freeish && this.buffer.has('dash') && this.dashCd <= 0 &&
        (this.onGround || this.wallSliding || this.airDashesLeft > 0)) {
      this.buffer.consume('dash');
      this.startDash(moveDir);
    }

    // counter stance
    if (inp.parryPressed && !this.locked && !this.slashing && this.parryCd <= 0) return this.startParry();

    // skills
    if (!this.locked && !this.slashing) {
      if (inp.bindPressed && T.enableBind && this.silk >= T.bindCost && this.hp < this.maxHp) return this.startBind();
      if (inp.harpoonPressed && T.enableHarpoon && this.harpoonCd <= 0) return this.startHarpoon(inp.up);
      if (inp.skillPressed) {
        if (inp.up && T.enableWhirl && this.silk >= T.whirlCost) return this.startWhirl();
        if (T.enablePins && this.pins > 0) this.throwPin();
      }
    }

    // needle attacks (buffered, chain out of the previous slash's recovery)
    if (freeish && this.buffer.has('attack') && this.attackCd <= 0) {
      this.buffer.consume('attack');
      if (this.sprinting || this.dashT > 0 || this.sinceDash < T.lungeWindow) this.startLunge();
      else if (inp.down && !this.onGround)
        T.downAttackMode === 'straight' ? this.startSlash('downslash') : this.startDive();
      else this.startSlash(inp.up ? 'upslash' : 'slash');
    }
  }

  // ---------------- normal movement ----------------
  updateFree(dt, inp, move, moveDir, canAct) {
    const g = this.game, T = TUNING;

    if (this.dashT > 0) {
      const elapsed = T.dashTime - this.dashT;
      this.vx = this.dashDir * T.dashSpeed * (elapsed < T.dashStartup ? T.dashStartupSpeedMult : 1);
      this.vy += T.gravity * T.dashGravityMult * dt;
      this.addGhost(dt);
      if (elapsed >= T.dashStartup && Math.random() < 0.6)
        g.fx.streak(this.cx - this.dashDir * rand(10, 34), this.cy + rand(-16, 12), 0, rand(18, 40), 1.3, 0.15);
    } else if (!canAct) {
      this.vx = approach(this.vx, 0, 1400 * dt);
    } else if (this.wallJumpLock <= 0) {
      // holding Sprint on the ground = sprint (in the direction you hold, or the way you face)
      if (this.onGround) this.sprinting = inp.dashHeld && (this.sprinting || this.dashHeldT >= T.sprintHoldDelay);
      const fast = this.sprinting || (this.sprintCarry && moveDir === this.facing);
      const top = fast ? T.sprintSpeed : T.runSpeed;
      const target = (this.sprinting && moveDir === 0 ? this.facing : move) * top;
      let accel;
      if (this.onGround) {
        if (moveDir === 0 && !this.sprinting) {
          if (Math.abs(this.vx) > T.brakeSpeed && this.brakeT <= 0 && !this.slashing) {
            this.brakeT = 0.16;
            g.fx.dust(this.cx + sign(this.vx) * 6, this.bottom, 5, sign(this.vx));
          }
          accel = this.brakeT > 0 ? T.brakeDecel : T.groundDecel;
        } else if (moveDir !== 0 && this.vx * moveDir < 0) {
          if (Math.abs(this.vx) > T.skidSpeed && this.skidT <= 0) {
            this.skidT = T.skidTime;
            g.fx.dust(this.cx, this.bottom, 7, sign(this.vx));
          }
          accel = T.turnAccel;
        } else {
          accel = fast && Math.abs(this.vx) >= T.runSpeed - 1 ? T.sprintAccel : T.groundAccel;
        }
      } else if (moveDir !== 0 && this.vx * moveDir > top) {
        accel = T.airMomentumDrag;          // extra speed from a dash/sprint fades gently
      } else {
        accel = moveDir === 0 ? T.airDecel : T.airAccel;
      }
      this.vx = approach(this.vx, target, accel * dt);
      if (this.sprinting && Math.random() < 0.35) g.fx.dust(this.cx - this.facing * 8, this.bottom, 1, -this.facing);
    }

    // facing
    if (canAct && this.dashT <= 0 && !this.slashing && !this.wallSliding && this.wallJumpLock <= 0) {
      if (inp.faceX) this.facing = sign(inp.faceX);
      else if (moveDir) this.facing = moveDir;
    }

    // jumping
    if (canAct && this.buffer.has('jump')) {
      if (inp.down && this.onGround && this.onOneWay) {         // drop through a ledge
        this.buffer.consume('jump');
        this.dropTimer = 0.25;
        this.y += 1;
        this.onGround = false;
      } else if (this.onGround || this.coyote > 0) {
        this.buffer.consume('jump');
        if (this.sprinting || this.dashT > 0) this.sprintCarry = true;  // jump-cancel keeps momentum
        this.jump(T.jumpVelocity);
        g.fx.dust(this.cx, this.bottom, 5);
      } else if (this.wallDir !== 0) {
        this.buffer.consume('jump');
        this.vx = -this.wallDir * T.wallJumpX;
        this.facing = -this.wallDir;
        this.wallJumpLock = T.wallJumpLock;
        this.airDashesLeft = T.airDashes;
        this.canDoubleJump = true;
        this.jump(T.wallJumpY);
        g.fx.dust(this.wallDir > 0 ? this.x + this.w : this.x, this.cy, 6, -this.wallDir);
      } else if (T.allowDoubleJump && this.canDoubleJump) {
        this.buffer.consume('jump');
        this.canDoubleJump = false;
        this.jump(T.doubleJumpVelocity);
        g.fx.ring(this.cx, this.bottom - 4, 4, 34, 0.28, `rgba(${this.pal.slash},0.9)`, 2.2);
        g.fx.sparks(this.cx, this.bottom, 6, this.pal.cloakLit, 200, Math.PI / 2, 2);
        for (const t of this.tails) t.w -= 9;   // cape flares open
      }
    }
    if (this.jumpHeld && !inp.jumpHeld && this.vy < 0) { this.vy *= T.jumpCutMult; this.jumpHeld = false; }
    if (this.vy >= 0) this.jumpHeld = false;

    // gravity, wall slide
    if (this.dashT <= 0) {
      let gm = this.vy > 0 ? T.fallGravityMult : 1;
      if (!this.onGround && Math.abs(this.vy) < T.apexThreshold) gm = T.apexGravityMult;
      this.vy += T.gravity * gm * dt;
      this.wallSliding = canAct && !this.onGround && this.wallDir !== 0 && moveDir === this.wallDir && this.vy > 0;
      if (this.wallSliding) {
        this.facing = -this.wallDir;          // back to the wall, ready to kick off
        this.sprintCarry = false;
        this.vy = Math.min(this.vy, Math.max(T.wallSlideSpeed, this.vy - 4000 * dt));
        if (Math.random() < 0.3) {
          const wx = this.wallDir > 0 ? this.x + this.w : this.x;
          g.fx.dust(wx, this.y + 10, 1);
          if (Math.random() < 0.4) g.fx.sparks(wx, this.bottom - 6, 1, '#ffe7c0', 120, -Math.PI / 2, 1.2);
        }
      } else this.vy = Math.min(this.vy, T.maxFallSpeed);
    } else this.wallSliding = false;
  }

  jump(v) {
    this.vy = -v;
    this.onGround = false;
    this.coyote = 0;
    this.jumpHeld = true;
    this.cancelDash();
    this.sx = 0.78; this.sy = 1.25;
  }

  // The POGO_GUARD dummy hangs from a silk thread on a spring.
  updateTethered(dt) {
    const t = this.tether;
    this.wallSliding = false;
    this.vx += ((t.x - this.cx) * 45 - this.vx * 8) * dt;
    this.vy += ((t.y - this.bottom) * 45 - this.vy * 8) * dt;
  }

  // ---------------- movement owned by an action ----------------
  updateAction(dt) {
    const g = this.game, L = g.level, T = TUNING;
    this.wallSliding = false;
    switch (this.action) {
      case 'dive': { // needle-first diagonal dive
        if (this.actionT < DIVE_WINDUP) { this.vx *= 0.6; this.vy = 0; break; }
        const a = (T.downDiagAngleDeg * Math.PI) / 180;
        this.vx = this.facing * Math.cos(a) * T.downDiveSpeed;
        this.vy = Math.sin(a) * T.downDiveSpeed;
        this.addGhost(dt);
        if (Math.random() < 0.7)
          g.fx.streak(this.cx - this.facing * rand(4, 22), this.cy - rand(8, 26), Math.atan2(this.vy, this.vx), rand(18, 36), 1.5, 0.15);
        if (this.actionT > T.downDiveMaxTime) this.endAction();
        break;
      }

      case 'lunge': { // dash-strike
        if (this.actionT < LUNGE_WINDUP) { this.vx = approach(this.vx, 0, 6000 * dt); this.vy = 0; break; }
        this.vx = this.facing * T.lungeSpeed;
        this.vy = 0;
        this.addGhost(dt);
        if (Math.random() < 0.8)
          g.fx.streak(this.cx - this.facing * rand(10, 40), this.cy + rand(-14, 10), 0, rand(20, 50), 1.5, 0.15);
        if (this.actionT > LUNGE_WINDUP + T.lungeTime) {
          this.endAction();
          this.vx = this.facing * T.runSpeed;
          if (!this.onGround) this.sprintCarry = true;
        }
        break;
      }

      case 'parry': // counter stance: plant and hold the needle up
        this.vx = approach(this.vx, 0, 3000 * dt);
        this.vy = Math.min(this.vy + T.gravity * dt, T.maxFallSpeed);
        if (this.actionT > T.parryTime) this.endAction();
        break;

      case 'land': // short recovery after diving into the floor
      case 'recoil': // pushed apart by a clash
        this.vx = approach(this.vx, 0, 3000 * dt);
        this.vy = Math.min(this.vy + T.gravity * dt, T.maxFallSpeed);
        if (this.actionT > (this.action === 'land' ? T.diveLandLock : T.clashRecoilTime)) this.endAction();
        break;

      case 'bind': // heal: hover while silk wraps around you
        this.vx = approach(this.vx, 0, 3000 * dt);
        this.vy = 0;
        if (Math.random() < 0.7) {
          const a = rand(0, TAU), r = rand(34, 50);
          g.fx.spawn({ x: this.cx + Math.cos(a) * r, y: this.cy + Math.sin(a) * r,
            vx: -Math.cos(a) * r * 3, vy: -Math.sin(a) * r * 3, life: 0.3, size: 1.8,
            color: '#fff4dc', glow: true });
        }
        if (this.actionT >= T.bindTime) {
          const healed = Math.min(T.bindHeal, this.maxHp - this.hp);
          this.hp += healed;
          g.fx.burst(this.cx, this.cy, '#fff1cf', 26, 240);
          g.shake(3);
          this.endAction();
        }
        break;

      case 'whirl': // spinning silk skill
        this.vx = approach(this.vx, 0, 1200 * dt);
        this.vy = Math.min(this.vy + 600 * dt, 80);
        if (Math.floor(this.actionT / 0.1) !== this.whirlTick) {
          this.whirlTick = Math.floor(this.actionT / 0.1);
          this.hitSet.clear(); // can hit the same target again every 0.1s
        }
        if (this.actionT >= T.whirlTime) this.endAction();
        break;

      case 'harpoon': { // the hook flying out
        this.vx = approach(this.vx, 0, 4000 * dt);
        this.vy = 0;
        const h = this.hook;
        if (h.state === 'fly') {
          const step = T.harpoonSpeed * dt;
          for (let s = 0; s < step && h.state === 'fly'; s += 8) {
            h.dist += 8;
            const px = h.ox + h.dx * h.dist, py = h.oy + h.dy * h.dist;
            if (L.isSolid(Math.floor(px / TILE), Math.floor(py / TILE))) {
              h.state = 'stuck';
              h.x = px - h.dx * 6; h.y = py - h.dy * 6;
              g.fx.sparks(px, py, 6, '#ffe7b0', 220);
            } else {
              const probe = { x: px - 4, y: py - 4, w: 8, h: 8 };
              const foe = g.fighters.find((f) => f !== this && f.alive && overlap(probe, f));
              if (foe) {
                h.state = 'stuck'; h.target = foe; h.x = px; h.y = py;
                g.landHit(this, foe, { kind: 'harpoon', box: probe });
              } else if (h.dist >= T.harpoonRange) h.state = 'retract';
              h.x = px; h.y = py;
            }
          }
          if (h.state === 'stuck') { this.pullStuck = false; this.startAction('pull'); }
        } else { // missed: reel the line back in
          h.dist -= T.harpoonSpeed * 1.5 * dt;
          h.x = h.ox + h.dx * h.dist; h.y = h.oy + h.dy * h.dist;
          if (h.dist <= 0) { this.hook = null; this.endAction(); }
        }
        break;
      }

      case 'pull': { // reel yourself towards the hook
        const h = this.hook;
        const tx = h.target ? h.target.cx : h.x - h.dx * (this.w / 2 + 2);
        const ty = h.target ? h.target.cy : h.y - h.dy * 10;
        const dx = tx - this.cx, dy = ty - this.cy, dist = Math.hypot(dx, dy);
        if (dist < (h.target ? 34 : 14) || this.actionT > 0.5 || this.pullStuck) {
          if (h.target) { this.vy = -520; this.vx = 0; this.kx = -this.facing * 260; }
          else { this.vx = 0; this.vy = -140; }
          this.airDashesLeft = T.airDashes;
          this.hook = null;
          this.endAction();
        } else {
          this.vx = (dx / dist) * T.pullSpeed;
          this.vy = (dy / dist) * T.pullSpeed;
          this.addGhost(dt);
        }
        break;
      }
    }
  }

  // ---------------- action starters ----------------
  startDash(moveDir) {
    const T = TUNING, g = this.game;
    const dir = this.wallSliding ? -this.wallDir : moveDir || this.facing;
    if (this.slashing) this.endAction();
    this.dashDir = dir;
    this.facing = dir;
    this.dashT = T.dashTime;
    this.dashing = true;
    this.dashCd = T.dashCooldown;
    this.sinceDash = 99;
    if (!this.onGround && !this.wallSliding) this.airDashesLeft--;
    this.vy = 0;
    this.sprinting = false;
    this.wallSliding = false;
    if (T.dashIFrames > 0) this.invuln = Math.max(this.invuln, T.dashIFrames);
    this.sx = 1.3; this.sy = 0.75;
    g.fx.dust(this.cx, this.bottom, 6, -dir);
    for (const t of this.tails) t.w += 4;   // cloak snaps back
  }

  onDashEnd(inp, moveDir) {
    const T = TUNING;
    this.dashing = false;
    this.sinceDash = 0;
    if (this.onGround && inp.dashHeld && moveDir !== -this.dashDir) {
      this.sprinting = true;            // still holding Sprint: flow straight into a sprint
      this.vx = this.dashDir * T.sprintSpeed;
    } else {
      this.vx = this.dashDir * (moveDir === this.dashDir ? T.runSpeed : T.runSpeed * 0.35);
    }
  }

  startSlash(kind) {
    const T = TUNING;
    const arcs = {
      slash: this.slashFlip ? [1.4, -1.8] : [-2.0, 1.3],
      upslash: this.slashFlip ? [-3.4, 0.2] : [0.25, -3.35],
      downslash: this.slashFlip ? [2.9, 0.25] : [0.25, 2.9],
    };
    this.startAction(kind);
    this.slashFlip = !this.slashFlip;
    [this.swingFrom, this.swingTo] = arcs[kind];
    this.swingStart = this.needleA;
    this.attackCd = T.slashCooldown;
    this.smear = null;
    if (kind === 'slash' && this.onGround) this.kx += this.facing * T.slashStep;  // lunge-step
  }

  startDive() {
    this.startAction('dive');
    this.attackCd = 0.12;
    this.cancelDash();
    this.sprinting = false;
  }

  startLunge() {
    this.startAction('lunge');
    this.attackCd = 0.3;
    this.cancelDash();
    this.sprinting = false;
    this.sx = 1.25; this.sy = 0.82;
    this.game.fx.dust(this.cx, this.bottom, 8, -this.facing);
  }

  startParry() {
    this.startAction('parry');
    this.parryCd = TUNING.parryCooldown;
    this.cancelDash();
    this.sprinting = false;
  }

  get parrying() { return this.action === 'parry' && this.actionT < TUNING.parryWindow; }

  startBind() {
    this.startAction('bind');
    this.silk -= TUNING.bindCost;   // spent up front: get hit during the bind and it's wasted
    this.cancelDash();
    this.sprinting = false;
  }

  startWhirl() {
    this.startAction('whirl');
    this.silk -= TUNING.whirlCost;
    this.whirlTick = -1;
    this.cancelDash();
    this.sprinting = false;
    if (this.vy > 0) this.vy = 0;
  }

  startHarpoon(aimUp) {
    this.startAction('harpoon');
    this.harpoonCd = TUNING.harpoonCooldown;
    this.cancelDash();
    this.sprinting = false;
    const dx = aimUp ? this.facing * Math.SQRT1_2 : this.facing;
    const dy = aimUp ? -Math.SQRT1_2 : 0;
    const ox = this.cx + this.facing * 8, oy = this.y + 16;
    this.hook = { ox, oy, dx, dy, dist: 0, x: ox, y: oy, state: 'fly', target: null, up: aimUp };
  }

  throwPin() {
    this.pins--;
    this.pinTimer = 0;
    this.game.spawnPin(this);
    this.kx -= this.facing * 140;
    this.sx = 1.2; this.sy = 0.85;
  }

  // ---------------- combat results (called by Game) ----------------
  // Bounce up after a down attack connects.
  pogo(target) {
    const T = TUNING;
    const diagonal = this.action === 'dive';
    this.endAction();
    this.vy = -T.pogoVelocity;
    if (diagonal) {
      const close = target && target.cx !== undefined && Math.abs(target.cx - this.cx) < 30;
      this.vx = close ? -this.facing * T.pogoBackDrift : this.facing * T.pogoForwardCarry;
    } else this.vx = clamp(this.vx, -T.runSpeed, T.runSpeed);
    this.kx = 0;
    this.jumpHeld = false;
    this.airDashesLeft = T.airDashes;   // chain pogos: dash and double jump come back
    this.canDoubleJump = true;
    this.attackCd = 0;
    this.cancelDash();
    this.pogoGrace = 0.08;
    this.sx = 0.8; this.sy = 1.25;
    for (let i = 0; i < 3; i++)
      this.game.fx.streak(this.cx + rand(-6, 6), this.bottom + rand(0, 30), -Math.PI / 2, rand(40, 80), 1.6, 0.25);
  }

  lungeRecoil() {
    this.endAction();
    this.vx = 0;
    this.kx = -this.facing * 320;
    this.vy = Math.min(this.vy, -260);
  }

  clashRecoil(dir) {
    const T = TUNING;
    const wasDive = this.action === 'dive';
    this.cancelDash();
    this.sprinting = false;
    this.smear = null;
    this.startAction('recoil');
    this.vx = 0;
    this.kx = dir * T.clashPush;
    if (wasDive) this.vy = -T.pogoVelocity * 0.75;
    else if (!this.onGround) this.vy = Math.min(this.vy, -T.clashPopUp);
    this.attackCd = 0.12;
    this.needleA = -0.9;
  }

  // Returns true if the hit actually did something.
  hurt(dmg, srcX, opts = {}) {
    if (this.invuln > 0 || this.state !== 'alive') return false;
    const g = this.game, T = TUNING;
    this.flashT = T.flashFrames / 60;
    this.cancelDash();
    this.sprinting = false;
    this.sprintCarry = false;
    this.hook = null;
    this.smear = null;
    this.telegraphT = 0;
    this.endAction();
    this.buffer.clear();
    const dir = sign(this.cx - srcX) || -this.facing;

    if (this.isDummy) { // training dummies never fall: count the combo instead
      this.combo = this.comboTimer > 0 ? this.combo + dmg : dmg;
      this.comboTimer = 1.2;
      this.invuln = 0;
    } else {
      this.hp -= dmg;
      this.invuln = opts.hazard ? T.hazardInvuln : T.hurtInvuln;
    }
    g.fx.burst(this.cx, this.cy, '#ffffff', 12, 220);

    if (this.hp <= 0) {
      this.state = 'dead';
      this.stateTimer = 1.6;
      g.onKO(this);
      return true;
    }
    if (opts.hazard) {
      this.state = 'respawning';
      this.stateTimer = 0.55;
      g.hitstop(msToFrames(T.hitstopHitMs) + 2);
      g.shake(T.shakeHit * 2);
      return true;
    }
    this.hitstun = T.hurtStun;
    this.vx = 0;
    this.kx = dir * T.hurtKnockback;
    this.vy = -T.hurtKnockUp;
    return true;
  }

  // The part of an attack that can hit right now, or null.
  activeHitbox() {
    const T = TUNING, f = this.facing, cx = this.cx, t = this.actionT;
    if (this.slashing) {
      if (this.slashPhase() !== 'active') return null;
      if (this.action === 'slash')
        return { kind: 'slash', box: { x: f > 0 ? cx : cx - T.slashReach, y: this.cy - 34, w: T.slashReach, h: T.slashHeight } };
      if (this.action === 'upslash')
        return { kind: 'up', box: { x: cx - 36, y: this.y - 58, w: 72, h: 66 } };
      return { kind: 'down', box: { x: cx - 34, y: this.bottom - 8, w: 68, h: 56 } };
    }
    switch (this.action) {
      case 'dive':
        if (t < DIVE_WINDUP) return null;
        return { kind: 'dive', box: { x: f > 0 ? cx : cx - 46, y: this.bottom - 24, w: 46, h: 48 } };
      case 'lunge':
        if (t < LUNGE_WINDUP) return null;
        return { kind: 'lunge', box: { x: f > 0 ? cx : cx - T.lungeReach - 10, y: this.cy - 18, w: T.lungeReach + 10, h: 30 } };
      case 'whirl':
        return { kind: 'whirl', box: { x: cx - 58, y: this.cy - 62, w: 116, h: 116 } };
    }
    return null;
  }

  // ---------------- collision with tiles ----------------
  afterMove(wasGround, fallSpeed) {
    const g = this.game, L = g.level, T = TUNING;
    this.wallDir = 0;
    if (!this.onGround && !this.tether) {
      if (L.rectSolid(this.x - 2, this.y + 10, 2, this.h - 20)) this.wallDir = -1;
      else if (L.rectSolid(this.x + this.w, this.y + 10, 2, this.h - 20)) this.wallDir = 1;
    }
    if (this.onGround) {
      this.coyote = T.coyoteTime;
      this.airDashesLeft = T.airDashes;
      this.canDoubleJump = true;
      this.sprintCarry = false;
      if (this.action === 'dive') {                 // dove into the floor
        this.startAction('land');
        g.fx.dust(this.cx, this.bottom, 10, this.facing);
        this.sx = 1.35; this.sy = 0.7;
      } else if (!wasGround) {
        if (fallSpeed > T.hardLandSpeed) {
          this.landT = T.landCrouchTime;
          this.sx = 1.3; this.sy = 0.74;
          g.fx.dust(this.cx, this.bottom, 9);
        } else {
          this.sx = 1.1; this.sy = 0.9;
          if (fallSpeed > 300) g.fx.dust(this.cx, this.bottom, 3);
        }
      }
      this.rememberSafeSpot();
    }
    if (this.wallSliding) { this.airDashesLeft = T.airDashes; this.canDoubleJump = true; }
    if (this.sprinting && !this.onGround) { this.sprinting = false; this.sprintCarry = true; }
  }

  // Move in small sub-steps so nothing fast can tunnel through a tile.
  moveBy(dx, dy) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 8));
    let sx = dx / n, sy = dy / n;
    for (let i = 0; i < n; i++) {
      if (sx && this.moveX(sx)) sx = 0;
      if (this.moveY(sy)) sy = 0;
    }
  }

  moveX(dx) {
    const L = this.game.level;
    this.x += dx;
    const top = Math.floor(this.y / TILE), bot = Math.floor((this.y + this.h - 0.01) / TILE);
    const tx = dx > 0 ? Math.floor((this.x + this.w - 0.01) / TILE) : Math.floor(this.x / TILE);
    for (let ty = top; ty <= bot; ty++) {
      if (L.isSolid(tx, ty)) {
        this.x = dx > 0 ? tx * TILE - this.w : (tx + 1) * TILE;
        this.vx = 0;
        this.kx = 0;
        return true;
      }
    }
    return false;
  }

  moveY(dy) {
    const L = this.game.level;
    const prevBottom = this.bottom;
    this.y += dy;
    this.onGround = false;
    this.onOneWay = false;
    const left = Math.floor(this.x / TILE), right = Math.floor((this.x + this.w - 0.01) / TILE);
    if (dy >= 0) {
      const ty = Math.floor(this.bottom / TILE);
      let hit = false;
      for (let tx = left; tx <= right; tx++) {
        const solid = L.isSolid(tx, ty);
        const oneWay = L.isOneWay(tx, ty) && this.dropTimer <= 0 && prevBottom <= ty * TILE + 0.5;
        if (solid || oneWay) {
          this.y = ty * TILE - this.h;
          if (this.vy > 0) this.vy = 0;
          this.onGround = true;
          this.onOneWay = this.onOneWay || !solid;
          if (solid) this.onOneWay = false;
          hit = true;
          if (solid) break;
        }
      }
      return hit && dy > 0;
    }
    const ty = Math.floor(this.y / TILE);
    let blocked = false;
    for (let tx = left; tx <= right; tx++) if (L.isSolid(tx, ty)) blocked = true;
    if (!blocked) return false;
    // clipped a ceiling corner? slide around it instead of losing the jump
    for (let n = 1; n <= TUNING.ceilingNudge; n++)
      for (const s of [-1, 1])
        if (!L.rectSolid(this.x + s * n, this.y, this.w, this.h)) { this.x += s * n; return false; }
    this.y = (ty + 1) * TILE;
    this.vy = 0;
    return true;
  }

  rememberSafeSpot() {
    const L = this.game.level, by = Math.floor(this.bottom / TILE);
    const floorAt = (px) => L.isSolid(Math.floor(px / TILE), by) || L.isOneWay(Math.floor(px / TILE), by);
    if (floorAt(this.x) && floorAt(this.x + this.w) &&
        !L.rectHazard(this.x - TILE, this.y, this.w + TILE * 2, this.h + 4)) {
      this.safeX = this.x;
      this.safeY = this.y;
    }
  }

  addGhost(dt) {
    if ((this.ghostTimer -= dt) > 0) return;
    this.ghostTimer = TUNING.afterimageEvery;
    const v = this.view();
    this.ghosts.push({
      ...v, f0: [...v.f0], f1: [...v.f1],
      tails: this.tails.map((t) => ({ phi: t.phi, phi2: t.phi2 })),
      smear: null, telegraph: 0, speedArc: 0, life: TUNING.afterimageLife,
    });
  }

  // ================================================================
  // ANIMATION: turn the physics state into a pose for the rig
  // ================================================================
  // Needle angle in the facing frame: 0 = ahead, +PI/2 = down, -PI/2 = up.
  needleTarget() {
    const T = TUNING, t = this.actionT;
    if (this.slashing) {
      const w = T.slashWindup, a = T.slashActive;
      if (t < w) return this.swingStart + wrapAngle(this.swingFrom - this.swingStart) * (t / w);
      return lerp(this.swingFrom, this.swingTo, easeOut(clamp((t - w) / a, 0, 1)));
    }
    switch (this.action) {
      case 'dive': return t < DIVE_WINDUP ? -0.5 : (T.downDiagAngleDeg * Math.PI) / 180;
      case 'lunge': return t < LUNGE_WINDUP ? 2.6 : 0;
      case 'whirl': return t * 30;
      case 'bind': return Math.PI / 2;
      case 'harpoon': case 'pull': return this.hook && this.hook.up ? -0.78 : 0;
      case 'land': return 2.75;
      case 'recoil': return -0.9;
      case 'parry': return -1.35;
    }
    if (this.telegraphT > 0) return -2.3;           // the dummy raising its needle
    if (this.hitstun > 0) return -0.6;
    if (this.wallSliding) return 1.9;
    if (this.dashT > 0) return 2.95;
    if (this.sprinting) return 2.85;
    if (this.landT > 0 || this.brakeT > 0 || this.skidT > 0) return 2.75;
    if (!this.onGround) return this.vy < 0 ? 2.3 : 2.0;
    if (Math.abs(this.vx) > 40) return 2.45;
    return 1.1;
  }

  poseTarget() {
    const T = TUNING, a = this.action, time = this.game.time;
    const sp = Math.min(1.8, Math.abs(this.vx) / T.runSpeed);
    let lean = 0.03, crouch = 0, f0 = [5, 0], f1 = [-5, 0], reach = 9, head = 0, speedArc = 0;

    if (this.hitstun > 0) { lean = -0.35; f0 = [6, -6]; f1 = [-4, -2]; head = -0.25; }
    else if (a === 'dive') {
      if (this.actionT < DIVE_WINDUP) { lean = 0.1; f0 = [4, -8]; f1 = [-3, -6]; reach = 8; }
      else { lean = 0.95; f0 = [-12, -12]; f1 = [-17, -6]; reach = 14; head = 0.25; }
    } else if (a === 'lunge') {
      const wind = this.actionT < LUNGE_WINDUP;
      lean = wind ? 0.25 : 0.62; crouch = wind ? 8 : 7;
      f0 = wind ? [6, 0] : [13, 0]; f1 = wind ? [-8, 0] : [-18, -1]; reach = wind ? 6 : 17;
    } else if (a === 'parry') { lean = -0.12; crouch = 6; f0 = [9, 0]; f1 = [-10, 0]; reach = 7; head = -0.05;
    } else if (a === 'recoil') { lean = -0.3; crouch = 4; f0 = [3, 0]; f1 = [-9, 0]; }
    else if (a === 'land' || this.landT > 0 || this.brakeT > 0) { lean = 0.34; crouch = 10; f0 = [11, 0]; f1 = [-13, 0]; reach = 8; }
    else if (a === 'bind') { crouch = 2; f0 = [2, -2]; f1 = [-2, -1]; reach = 5; head = 0.15; }
    else if (a === 'whirl') { f0 = [4, -4]; f1 = [-4, -3]; reach = 12; }
    else if (a === 'harpoon' || a === 'pull') { lean = 0.3; f0 = [-8, -3]; f1 = [-12, -1]; reach = 13; }
    else if (this.dashT > 0) {
      if (T.dashTime - this.dashT < T.dashStartup) { lean = 0.3; crouch = 7; f0 = [4, -6]; f1 = [-4, -3]; }
      else { lean = 0.85; crouch = 3; f0 = [-14, -7]; f1 = [-9, -3]; reach = 10; }
    } else if (this.wallSliding) { lean = 0.06; crouch = 3; f0 = [-7, -4]; f1 = [-9, -15]; head = 0.05; }
    else if (!this.onGround) {
      if (this.vy < -120) { lean = 0.06; f0 = [5, -11]; f1 = [-3, -2]; }
      else { lean = -0.04; f0 = [4, 3]; f1 = [-3, 4]; head = -0.05; }
      if (this.slashing) lean = a === 'upslash' ? -0.15 : a === 'downslash' ? 0.1 : 0.18;
    } else if (this.skidT > 0) { lean = 0.3; crouch = 9; f0 = [10, 0]; f1 = [-12, 0]; }
    else if (this.slashing) {
      lean = a === 'upslash' ? -0.12 : 0.22; crouch = 3; f0 = [10, 0]; f1 = [-9, 0];
    } else if (sp > 0.08) {
      const s = Math.sin(this.runPhase), c = Math.cos(this.runPhase);
      const spr = this.sprinting;
      const stride = spr ? 15 : 9 + 2 * Math.min(1, sp), lift = spr ? 8 : 5;
      lean = spr ? 0.48 : 0.16 * Math.min(1, sp);
      crouch = spr ? 5 : 1.5;
      f0 = [s * stride + 2, -Math.max(0, c) * lift];
      f1 = [-s * stride + 2, -Math.max(0, -c) * lift];
      speedArc = spr ? 1 : 0;
    } else crouch = 0.6 + Math.sin(time * 2.2) * 0.6;   // breathing

    if (this.telegraphT > 0) { lean = -0.12; crouch = 4; }
    if (this.tether) { f0 = [3, 4]; f1 = [-3, 5]; lean = 0; }
    return { lean, crouch, f0, f1, reach, head, speedArc };
  }

  animate(dt) {
    const T = TUNING;
    this.sx = damp(this.sx, 1, 14, dt);
    this.sy = damp(this.sy, 1, 14, dt);
    if (this.onGround && Math.abs(this.vx) > 20) this.runPhase += dt * Math.abs(this.vx) * 0.042;

    // needle: actions drive it exactly; otherwise it eases to a resting angle
    const target = this.needleTarget();
    if (this.slashing || ['dive', 'lunge', 'whirl', 'harpoon', 'pull'].includes(this.action)) this.needleA = target;
    else this.needleA += wrapAngle(target - this.needleA) * (1 - Math.exp(-16 * dt));

    // body pose
    const P = this.poseTarget(), p = this.pose;
    const r = 1 - Math.exp(-24 * dt), rf = 1 - Math.exp(-30 * dt);
    p.lean += (P.lean - p.lean) * r;
    p.crouch += (P.crouch - p.crouch) * r;
    p.head += (P.head - p.head) * r;
    p.reach += (P.reach - p.reach) * r;
    p.speedArc += (P.speedArc - p.speedArc) * r;
    for (let i = 0; i < 2; i++) {
      p.f0[i] += (P.f0[i] - p.f0[i]) * rf;
      p.f1[i] += (P.f1[i] - p.f1[i]) * rf;
    }

    // slash smear: grows during the active phase, fades in recovery
    if (this.slashing) {
      const t = this.actionT, w = T.slashWindup, a = T.slashActive;
      if (t < w) this.smear = null;
      else if (t < w + a) this.smear = { from: this.swingFrom, to: this.needleA, alpha: 1 };
      else this.smear = { from: this.swingFrom, to: this.swingTo, alpha: 1 - (t - w - a) / 0.09 };
    } else if (this.smear && (this.smear.alpha -= dt / 0.06) <= 0) this.smear = null;

    this.updateCloak(dt);

    // antennae trail behind movement
    const spd = Math.min(1, Math.abs(this.vx) / T.runSpeed);
    this.lagX = damp(this.lagX, -spd * 6 + Math.sin(this.game.time * 2.2) * 1, 12, dt);
    this.lagY = damp(this.lagY, clamp(-this.vy / 160, -4, 6), 12, dt);
  }

  // Each cloak panel is a damped spring chasing the "wind" angle made
  // by the fighter's own motion (plus a little flicker).
  updateCloak(dt) {
    const time = this.game.time;
    const vf = (this.vx + this.kx) * this.facing;     // speed in the facing direction
    let back = (vf * Math.abs(vf)) / 600 + Math.sin(time * 3.1 + (this.isDummy ? 2 : 0)) * 14;
    let down = 170 - this.vy * 0.4;
    if (this.wallSliding) { back = 150; down = 260; }   // pressed against the wall behind
    const flow = Math.atan2(back, down);
    const s = clamp(Math.hypot(back, down - 170) / 450, 0, 1);
    for (let i = 0; i < CLOAK_PANELS.length; i++) {
      const d = CLOAK_PANELS[i], t = this.tails[i];
      const target = clamp(flow + d.rest * (1 - 0.7 * s) + Math.sin(time * (4 + i) + i * 1.7) * 0.03 * (0.3 + s), -1.0, 2.5);
      t.w += (d.k * (target - t.phi) - d.c * t.w) * dt;
      t.phi += t.w * dt;
      t.w2 += (d.k * 0.6 * (t.phi - t.phi2) - d.c * 0.8 * t.w2) * dt;
      t.phi2 += t.w2 * dt;
    }
  }

  view() {
    const p = this.pose;
    return {
      x: this.cx, y: this.bottom, facing: this.facing, sx: this.sx, sy: this.sy,
      lean: p.lean, crouch: p.crouch, f0: p.f0, f1: p.f1, reach: p.reach, head: p.head,
      needleA: this.needleA, tails: this.tails, smear: this.smear, speedArc: p.speedArc,
      telegraph: this.parrying ? 0.7 + 0.3 * Math.sin(this.actionT * 40) : this.telegraphT > 0 ? 1 - this.telegraphT / this.telegraphMax : 0,
      lagX: this.lagX, lagY: this.lagY,
    };
  }

  // ================================================================
  // DRAWING
  // ================================================================
  draw(ctx) {
    if (this.state !== 'alive') return;
    const T = TUNING;

    if (this.tether) { // silk thread the pogo target hangs from
      ctx.save();
      ctx.strokeStyle = 'rgba(240,232,220,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(this.tether.x, 0); ctx.lineTo(this.cx, this.y - 6); ctx.stroke();
      ctx.restore();
    }
    if (this.hook) this.drawHook(ctx);

    for (const gh of this.ghosts) {
      ctx.save();
      ctx.globalAlpha = (gh.life / T.afterimageLife) * 0.3;
      Rig.draw(ctx, gh, this.ghostPal, 'ghost');
      ctx.restore();
    }

    if (this.action === 'bind') this.drawBindEffect(ctx);
    ctx.save();
    if (!this.isDummy && this.invuln > 0 && this.flashT <= 0 && Math.floor(this.invuln * 20) % 2 === 0)
      ctx.globalAlpha = 0.4;
    if (this.flashT > 0) Rig.draw(ctx, this.view(), this.flashPal, 'flash');
    else Rig.draw(ctx, this.view(), this.pal, 'normal');
    ctx.restore();

    if (this.action === 'whirl') this.drawWhirl(ctx);

  }

  drawHook(ctx) {
    const h = this.hook;
    const hx = this.cx + this.facing * 10, hy = this.y + 16;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,246,225,0.9)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(h.x, h.y); ctx.stroke();
    ctx.translate(h.x, h.y);
    ctx.rotate(Math.atan2(h.dy, h.dx));
    ctx.fillStyle = this.pal.blade;
    ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-3, -4); ctx.lineTo(-1, 0); ctx.lineTo(-3, 4); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawBindEffect(ctx) {
    const p = this.actionT / TUNING.bindTime, time = this.game.time;
    drawGlow(ctx, this.cx, this.cy, 40 + p * 30, this.pal.glow, 0.5 + p * 0.5);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,246,225,0.75)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const r = 28 - p * 10 + i * 3, a0 = time * (6 + i) + i * 1.6;
      ctx.beginPath();
      ctx.ellipse(this.cx, this.cy - 6, r, r * 0.45, 0.3 * (i - 1.5), a0, a0 + 2.2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawWhirl(ctx) {
    const t = this.actionT, k = 1 - t / TUNING.whirlTime;
    ctx.save();
    ctx.lineCap = 'round';
    for (const [r, spd, off] of [[38, 16, 0], [50, -13, 2.1], [44, 19, 4.2]]) {
      const a0 = t * spd + off;
      ctx.strokeStyle = `rgba(${this.pal.slash},${0.85 * Math.min(1, k * 2)})`;
      for (let s = 0; s < 3; s++) {
        ctx.lineWidth = 3 - s;
        ctx.beginPath();
        ctx.ellipse(this.cx, this.cy - 8, r, r * 0.75, 0, a0 + s * 0.35, a0 + 1.6);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
