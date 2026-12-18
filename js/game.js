// ---------------------------------------------------------------
// The Game ties everything together: arena, fighters, combat
// resolution (hits, clashes, pogos), projectiles, the duel camera,
// screen shake, hit-pause, and the HUD.
// ---------------------------------------------------------------

const CLASHABLE = new Set(['slash', 'up', 'down', 'dive', 'lunge']);

class Game {
  constructor() {
    this.fx = new Effects();
    this.time = 0;          // simulation time (stops during hit-pause)
    this.realTime = 0;      // always runs (for shake, UI pulses)
    this.hitstopFrames = 0;
    this.shakeAmp = 0;
    this.shakeDir = { x: 1, y: 0 };
    this.camPunch = 0;
    this.showHelp = true;
    this.debug = false;
    this.projectiles = [];
    this.legendPulse = 4;

    this.dummyCtl = new DummyController(this);
    this.p1 = new Fighter(this, {
      id: 'P1', controls: new LocalInput(bindingsForP1, 0),
      spawn: { x: 0, y: 0 }, palette: 'gilded', facing: 1,
    });
    this.dummy = new Fighter(this, {
      id: 'DUMMY', controls: this.dummyCtl,
      spawn: { x: 0, y: 0 }, palette: 'slate', facing: -1, isDummy: true,
    });
    this.dummyCtl.fighter = this.dummy;
    // Player 2: a human (same keyboard, or online). Its controls are set by setMode().
    this.p2 = new Fighter(this, {
      id: 'P2', controls: { sample: () => emptyInput() },
      spawn: { x: 0, y: 0 }, palette: 'crimson', facing: -1,
    });
    this.mode = 'bot';      // 'bot' | 'local2' | 'online'
    this.me = 0;            // which fighter this screen controls (online: 0 = host, 1 = guest)

    this.cam = { x: 0, y: 0, zoom: 1 };
    this.loadArena(CONFIG.startArena);

    addEventListener('keydown', (e) => {
      if (e.repeat || isUiTarget(e)) return;
      const offline = this.mode !== 'online';   // online: the arena is fixed for both players
      if (offline && SYSTEM_KEYS.arena1.includes(e.code)) this.loadArena(0);
      if (offline && SYSTEM_KEYS.arena2.includes(e.code)) this.loadArena(1);
      if (this.mode === 'bot' && SYSTEM_KEYS.dummyMode.includes(e.code)) { this.dummyCtl.cycle(); this.legendPulse = 2.5; }
      if (SYSTEM_KEYS.debug.includes(e.code)) this.debug = !this.debug;
      if (SYSTEM_KEYS.help.includes(e.code)) this.showHelp = !this.showHelp;
    });
  }

  // Everyone currently in the fight.
  get fighters() {
    if (this.mode !== 'bot') return [this.p1, this.p2];
    return this.dummyCtl.active ? [this.p1, this.dummy] : [this.p1];
  }

  // The fighter on the right: the bot/dummy, or Player 2.
  get rival() { return this.mode === 'bot' ? this.dummy : this.p2; }

  // mode: 'bot' (vs the Duelist / training), 'local2' (two on one keyboard),
  // 'online' (opts.slots = the two network input slots, opts.me = 0|1).
  setMode(mode, opts = {}) {
    this.mode = mode;
    this.me = opts.me || 0;
    CONFIG.p2Enabled = mode === 'local2';
    if (mode === 'online') {
      this.p1.controls = opts.slots[0];
      this.p2.controls = opts.slots[1];
    } else {
      this.p1.controls = new LocalInput(bindingsForP1, 0);
      this.p2.controls = new LocalInput(bindingsForP2, 1);
    }
    this.loadArena(opts.arena !== undefined ? opts.arena : this.arenaIndex);
  }

  // A fingerprint of the gameplay state, compared between the two
  // online players to catch any drift ("desync").
  stateHash() {
    let h = 2166136261 >>> 0;
    const mix = (v) => { h = Math.imul(h ^ (Math.round(v * 100) | 0), 16777619) >>> 0; };
    for (const f of [this.p1, this.p2]) {
      mix(f.x); mix(f.y); mix(f.vx); mix(f.vy); mix(f.hp); mix(f.silk); mix(f.facing);
      mix(f.action ? f.action.length : 0);
    }
    mix(this.projectiles.length);
    return h;
  }

  loadArena(i) {
    this.arenaIndex = i;
    this.level = new Level(ARENAS[i]);
    this.levelArt = renderLevelArt(this.level);
    this.bg = new Background(this.level);
    this.floorY = (this.level.spawns[0].ty + 1) * TILE;
    this.p1.setSpawn(this.level.spawnPoint(this.level.spawns[0]));
    this.p1.respawn(true);
    this.dummy.setSpawn(this.level.spawnPoint(this.level.altSpawns[0]));
    this.dummyCtl.setMode(this.dummyCtl.mode);
    this.p2.setSpawn(this.level.spawnPoint(this.level.altSpawns[0]));
    this.p2.respawn(true);
    this.hitstopFrames = 0;
    this.projectiles = [];
    this.fx = new Effects();
    this.titleT = 0;
    this.roundT = 0;
    this.legendPulse = 3;
    this.updateCamera(1, true);
  }

  hitstop(frames) { this.hitstopFrames = Math.max(this.hitstopFrames, frames); }

  // Directional screen shake: dx/dy is the push direction.
  shake(amount, dx = 0, dy = 0) {
    if (amount < this.shakeAmp) return;
    this.shakeAmp = amount;
    const l = Math.hypot(dx, dy);
    this.shakeDir = l ? { x: dx / l, y: dy / l } : { x: rand(-1, 1), y: rand(-1, 1) };
  }

  // One fixed 1/60s simulation step. Returns false while frozen by hit-pause.
  step() {
    this.realTime += DT;
    this.bg.update(DT);
    this.shakeAmp *= Math.exp(-TUNING.shakeDecay * DT);
    if (this.shakeAmp < 0.05) this.shakeAmp = 0;
    this.camPunch *= Math.exp(-10 * DT);
    if (this.legendPulse > 0) this.legendPulse -= DT;
    for (const f of [this.p1, this.dummy, this.p2]) {   // health bar "recent damage" chunk
      if (f.hpLag === undefined || f.hp >= f.hpLag) { f.hpLag = f.hp; f.hpLagHold = 0.45; }
      else if ((f.hpLagHold -= DT) <= 0) f.hpLag = approach(f.hpLag, f.hp, f.maxHp * 0.9 * DT);
    }
    if (this.hitstopFrames > 0) { this.hitstopFrames--; return false; }

    this.time += DT;
    this.titleT += DT;
    if (this.roundT > 0 && (this.roundT -= DT) <= 0) this.resetRound();
    const fs = this.fighters;
    for (const f of fs) f.update(DT);
    this.resolveCombat(fs);
    this.updateProjectiles(DT, fs);
    this.fx.update(DT);
    this.updateCamera(DT);
    return true;
  }

  // ================================================================
  // COMBAT
  // ================================================================
  resolveCombat(all) {
    const T = TUNING, L = this.level;
    const fs = all.filter((f) => f.alive);
    const hits = new Map();
    for (const f of fs) { const h = f.activeHitbox(); if (h) hits.set(f, h); }

    // 1) clashes: two needles meet, nobody takes damage
    for (let i = 0; i < fs.length; i++)
      for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i], b = fs[j], ha = hits.get(a), hb = hits.get(b);
        if (ha && hb && CLASHABLE.has(ha.kind) && CLASHABLE.has(hb.kind) && overlap(ha.box, hb.box)) {
          this.clash(a, b, ha.box, hb.box);
          hits.delete(a);
          hits.delete(b);
        }
      }

    // 2) attacks against fighters and the arena
    for (const [a, h] of hits) {
      const downward = h.kind === 'dive' || h.kind === 'down';
      let pogoFrom = null, landed = false;
      let parried = false;
      for (const b of fs) {
        if (b === a || a.hitSet.has(b) || !overlap(h.box, b)) continue;
        a.hitSet.add(b);
        if (b.parrying && h.kind !== 'whirl') { this.parry(b, a, h.box); parried = true; break; }
        if (this.landHit(a, b, h)) landed = true;
        if (downward) pogoFrom = b;             // you can pogo even off a blinking target
      }
      if (parried) continue;
      if (downward && !a.hitSet.has('thorns') && L.rectHazard(h.box.x, h.box.y, h.box.w, h.box.h)) {
        a.hitSet.add('thorns');
        pogoFrom = pogoFrom || { cx: a.cx + a.facing * 40 };
      }
      if (h.kind === 'slash' && !a.hitSet.has('wall') && L.rectSolid(h.box.x, h.box.y + 12, h.box.w, h.box.h - 24)) {
        a.hitSet.add('wall');                    // needle clinks off stone
        const ex = a.facing > 0 ? h.box.x + h.box.w - 12 : h.box.x + 12;
        this.fx.sparks(ex, a.cy - 6, 7, '#ffe7b0', 260, a.facing > 0 ? Math.PI : 0, 2.0);
        a.kx = -a.facing * 200;
      }

      if (pogoFrom) {
        this.fx.sparks(a.cx + (h.kind === 'dive' ? a.facing * 14 : 0), a.bottom + 10, 10, '#fffaf0', 340, -Math.PI / 2, 2.6);
        this.fx.ring(a.cx + (h.kind === 'dive' ? a.facing * 14 : 0), a.bottom + 10, 3, 26, 0.2, 'rgba(255,250,240,0.9)', 2);
        a.pogo(pogoFrom);
        this.hitstop(msToFrames(T.hitstopPogoMs));
      } else if (landed && h.kind === 'slash') {
        a.kx = -a.facing * (a.onGround ? T.slashRecoilGround : T.slashRecoilAir);
      } else if (landed && h.kind === 'lunge') {
        a.lungeRecoil();
      }
    }
  }

  // a hits b. Returns true if damage was dealt.
  landHit(a, b, h) {
    const T = TUNING;
    const dmg = T.damage[h.kind] || 1;
    const dir = ['up', 'down', 'whirl'].includes(h.kind) ? sign(b.cx - a.cx) || a.facing : a.facing;
    if (!b.hurt(dmg, b.cx - dir * 10)) return false;
    if (h.kind !== 'whirl') a.silk = Math.min(T.silkMax, a.silk + T.silkPerHit);

    // sparks where the boxes meet
    const ix = (Math.max(h.box.x, b.x) + Math.min(h.box.x + h.box.w, b.x + b.w)) / 2;
    const iy = (Math.max(h.box.y, b.y) + Math.min(h.box.y + h.box.h, b.y + b.h)) / 2;
    const ang = h.kind === 'up' ? -Math.PI / 2 : h.kind === 'down' || h.kind === 'dive' ? Math.PI / 2 : dir > 0 ? 0 : Math.PI;
    this.fx.sparks(ix, iy, 10, '#fff4dc', 380, ang, 2.0);
    this.fx.streak(ix, iy, ang + rand(-0.3, 0.3), 44, 2.5, 0.12, 'rgba(255,250,240,0.95)');

    const ko = !b.isDummy && b.hp <= 0;
    if (!ko) {
      this.hitstop(msToFrames(T.hitstopHitMs));
      this.shake(T.shakeHit, Math.cos(ang), Math.sin(ang));
    }
    return true;
  }

  clash(a, b, boxA, boxB) {
    const T = TUNING;
    const ix = (Math.max(boxA.x, boxB.x) + Math.min(boxA.x + boxA.w, boxB.x + boxB.w)) / 2;
    const iy = (Math.max(boxA.y, boxB.y) + Math.min(boxA.y + boxA.h, boxB.y + boxB.h)) / 2;
    const dir = sign(a.cx - b.cx) || -a.facing;
    a.clashRecoil(dir);
    b.clashRecoil(-dir);
    this.fx.ring(ix, iy, 4, 70, 0.32, 'rgba(255,255,255,0.95)', 3);
    this.fx.ring(ix, iy, 2, 36, 0.22, 'rgba(255,214,150,0.8)', 2);
    this.fx.sparks(ix, iy, 18, '#e9edf5', 420);
    this.fx.sparks(ix, iy, 8, '#fff2c8', 260);
    this.fx.spawn({ x: ix, y: iy, size: 16, life: 0.12, color: 'rgba(255,255,255,0.9)', glow: true });
    this.hitstop(msToFrames(T.hitstopClashMs));
    this.shake(T.shakeClash, 1, 0);
    this.camPunch = T.camPunch;
  }

  // def's counter stance caught att's attack: att staggers, def ripostes.
  parry(def, att, box) {
    const T = TUNING;
    const ix = (Math.max(box.x, def.x) + Math.min(box.x + box.w, def.x + def.w)) / 2;
    const iy = (Math.max(box.y, def.y) + Math.min(box.y + box.h, def.y + def.h)) / 2;
    att.clashRecoil(sign(att.cx - def.cx) || -def.facing);
    att.hitstun = T.parryStagger;
    def.endAction();
    def.facing = sign(att.cx - def.cx) || def.facing;
    def.attackCd = 0;
    def.startLunge();                       // riposte
    this.fx.ring(ix, iy, 4, 80, 0.36, `rgba(${def.pal.slashEdge},0.95)`, 3);
    this.fx.ring(ix, iy, 2, 40, 0.24, 'rgba(255,255,255,0.9)', 2);
    this.fx.sparks(ix, iy, 20, '#fff2c8', 440);
    this.fx.spawn({ x: ix, y: iy, size: 18, life: 0.14, color: 'rgba(255,255,255,0.95)', glow: true });
    this.hitstop(msToFrames(T.hitstopClashMs) + 1);
    this.shake(T.shakeClash, 1, 0);
    this.camPunch = T.camPunch * 1.2;
  }

  onKO(f) {
    const T = TUNING;
    this.hitstop(msToFrames(T.hitstopKOMs));
    this.shake(T.shakeKO);
    this.camPunch = T.camPunch * 1.6;
    this.fx.burst(f.cx, f.cy, f.pal.cloak, 40, 320);
    this.fx.ring(f.cx, f.cy, 6, 110, 0.5, 'rgba(255,240,220,0.9)', 3);
    this.roundT = TUNING.roundResetTime;
    const loser = f === this.p1 ? 0 : 1;
    if (this.mode === 'local2') this.roundText = loser === 0 ? 'Player 2 wins' : 'Player 1 wins';
    else this.roundText = loser === this.me ? 'Defeated' : 'Victory';
  }

  // Both fighters back to their marks at full health.
  resetRound() {
    this.roundT = 0;
    this.p1.respawn(true);
    if (this.mode === 'bot') this.dummyCtl.setMode(this.dummyCtl.mode);
    else this.p2.respawn(true);
    this.projectiles = [];
    this.updateCamera(1, true);
  }

  // ================================================================
  // PROJECTILES (thrown pins)
  // ================================================================
  spawnPin(f) {
    this.projectiles.push({
      x: f.cx + f.facing * 12, y: f.y + 18, vx: f.facing * TUNING.pinSpeed,
      w: 20, h: 6, owner: f, life: 0.8,
    });
    this.fx.sparks(f.cx + f.facing * 14, f.y + 18, 4, '#fff6dd', 200, f.facing > 0 ? 0 : Math.PI, 1);
  }

  updateProjectiles(dt, fs) {
    for (const s of this.projectiles) {
      s.x += s.vx * dt;
      s.life -= dt;
      if (Math.random() < 0.5) this.fx.streak(s.x - sign(s.vx) * 18, s.y, 0, 22, 1, 0.1);
      const box = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
      if (this.level.rectSolid(box.x, box.y, box.w, box.h)) {
        s.life = 0;
        this.fx.sparks(s.x, s.y, 6, '#ffe7b0', 220);
        continue;
      }
      for (const f of fs) {
        if (f === s.owner || !f.alive) continue;
        const h = f.activeHitbox();
        if (h && h.kind !== 'whirl' && overlap(box, h.box)) {   // swatted back by a needle
          s.vx = -s.vx;
          s.owner = f;
          s.life = 0.8;
          this.fx.sparks(s.x, s.y, 8, '#e9edf5', 300);
          this.hitstop(2);
          break;
        }
        if (overlap(box, f) && f.parrying) {        // parried pins fly back
          s.vx = -s.vx; s.owner = f; s.life = 0.8;
          this.fx.sparks(s.x, s.y, 8, '#fff2c8', 300);
          break;
        }
        if (overlap(box, f)) {
          if (f.hurt(TUNING.damage.pin, s.x - sign(s.vx) * 10)) this.hitstop(2);
          s.life = 0;
          break;
        }
      }
    }
    this.projectiles = this.projectiles.filter((s) => s.life > 0);
  }

  // ================================================================
  // CAMERA: frames every fighter, zooming out as they spread apart
  // ================================================================
  updateCamera(dt, snap = false) {
    const T = TUNING, L = this.level;
    const fs = this.fighters.filter((f) => f.alive);
    const list = fs.length ? fs : [this.p1];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const f of list) {
      x0 = Math.min(x0, f.cx); x1 = Math.max(x1, f.cx);
      y0 = Math.min(y0, f.y - 20); y1 = Math.max(y1, f.bottom);
    }
    let tx = (x0 + x1) / 2, ty = (y0 + y1) / 2 - 30;
    if (list.length === 1) tx += list[0].facing * T.camLookAhead;

    const zMinArena = Math.max(VIEW_W / L.width, VIEW_H / L.height);
    const zMin = Math.max(T.camZoomMin, zMinArena);
    const needW = x1 - x0 + T.camMarginX * 2, needH = y1 - y0 + T.camMarginY * 2;
    const tz = clamp(Math.min(VIEW_W / needW, VIEW_H / needH), zMin, Math.max(zMin, T.camZoomMax));

    const c = this.cam;
    if (snap) { c.zoom = tz; c.x = tx; c.y = ty; }
    else {
      c.zoom = damp(c.zoom, tz, T.camZoomFollow, dt);
      c.x = damp(c.x, tx, T.camFollow, dt);
      c.y = damp(c.y, ty, T.camFollow, dt);
    }
    // never show outside the arena
    const hw = VIEW_W / 2 / c.zoom, hh = VIEW_H / 2 / c.zoom;
    c.x = L.width <= hw * 2 ? L.width / 2 : clamp(c.x, hw, L.width - hw);
    c.y = L.height <= hh * 2 ? L.height / 2 : clamp(c.y, hh, L.height - hh);
  }

  // ================================================================
  // RENDER
  // ================================================================
  render(ctx) {
    const c = this.cam, z = c.zoom * (1 + this.camPunch);
    const a = this.shakeAmp, wob = Math.sin(this.realTime * 95);
    const shx = this.shakeDir.x * a * wob + rand(-0.3, 0.3) * a;
    const shy = this.shakeDir.y * a * wob + rand(-0.3, 0.3) * a;

    this.bg.drawBack(ctx, c, z);

    ctx.save();
    ctx.translate(VIEW_W / 2 + shx, VIEW_H / 2 + shy);
    ctx.scale(z, z);
    ctx.translate(-c.x, -c.y);
    this.bg.drawWorldBack(ctx, this.floorY);
    ctx.drawImage(this.levelArt, 0, 0, this.level.width, this.level.height);
    const fs = this.fighters;
    for (const f of fs) this.drawShadow(ctx, f);
    for (const f of fs.slice().reverse()) f.draw(ctx);   // P1 drawn last, on top
    for (const s of this.projectiles) this.drawPin(ctx, s);
    this.fx.draw(ctx);
    this.bg.drawWorldFront(ctx, this.floorY, this.time);
    if (this.debug) this.drawDebug(ctx);
    ctx.restore();

    this.bg.drawFront(ctx, c, z, this.time);
    this.drawHUD(ctx);
  }

  // Soft contact shadow under a fighter, fading with height.
  drawShadow(ctx, f) {
    if (!f.alive) return;
    const gy = this.level.groundBelow(f.cx, f.bottom, 260);
    if (gy === null) return;
    const k = 1 - clamp((gy - f.bottom) / 260, 0, 1);
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${0.45 * k})`;
    ctx.beginPath();
    ctx.ellipse(f.cx, gy + 1, 15 * (0.5 + 0.5 * k), 3.5 * (0.5 + 0.5 * k), 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  drawPin(ctx, s) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(sign(s.vx), 1);
    ctx.strokeStyle = '#ECE8E1';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(10, 0); ctx.stroke();
    ctx.strokeStyle = '#B8B4AC';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(-11, 0, 2, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  drawDebug(ctx) {
    ctx.save();
    ctx.lineWidth = 1;
    ctx.font = '10px monospace';
    for (const f of this.fighters) {
      if (!f.alive) continue;
      ctx.strokeStyle = '#3f6';
      ctx.strokeRect(f.x, f.y, f.w, f.h);
      const h = f.activeHitbox();
      if (h) {
        ctx.strokeStyle = '#f44';
        ctx.fillStyle = 'rgba(255,60,60,0.15)';
        ctx.fillRect(h.box.x, h.box.y, h.box.w, h.box.h);
        ctx.strokeRect(h.box.x, h.box.y, h.box.w, h.box.h);
      }
      const phase = f.slashing ? ':' + f.slashPhase() : '';
      const lines = [
        `${f.id} ${f.action || (f.dashT > 0 ? 'dash' : f.sprinting ? 'sprint' : f.wallSliding ? 'wall' : f.onGround ? 'ground' : 'air')}${phase}`,
        `v ${f.vx.toFixed(0)},${f.vy.toFixed(0)} kx ${f.kx.toFixed(0)}`,
        `dash ${f.airDashesLeft} dj ${f.canDoubleJump ? 1 : 0} inv ${Math.max(0, f.invuln).toFixed(2)}`,
      ];
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(f.cx - 62, f.y - 84, 124, 40);
      ctx.fillStyle = '#cfe';
      lines.forEach((l, i) => ctx.fillText(l, f.cx - 58, f.y - 72 + i * 12));
    }
    ctx.restore();
  }

  // ================================================================
  // HUD
  // ================================================================
  drawMask(ctx, x, y, s, full, P) {
    ctx.beginPath();
    ctx.moveTo(x, y + 11 * s);
    ctx.quadraticCurveTo(x - 6 * s, y + 5 * s, x - 5.5 * s, y);
    ctx.quadraticCurveTo(x - 5 * s, y - 6 * s, x, y - 6 * s);
    ctx.quadraticCurveTo(x + 5 * s, y - 6 * s, x + 5.5 * s, y);
    ctx.quadraticCurveTo(x + 6 * s, y + 5 * s, x, y + 11 * s);
    ctx.closePath();
    if (full) {
      ctx.fillStyle = P.mask; ctx.fill();
      ctx.fillStyle = P.eye;
      ctx.beginPath(); ctx.ellipse(x + 2 * s, y + 1 * s, 1.3 * s, 2.4 * s, 0.25, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x - 2 * s, y + 1 * s, 1.1 * s, 2.2 * s, -0.25, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(20,16,22,0.6)'; ctx.fill();
      ctx.strokeStyle = 'rgba(220,210,195,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }

  // Health bar (no numbers). The right-hand bar is mirrored, fighting-game
  // style. A pale "recent damage" chunk drains away just after each hit.
  drawHealthBar(ctx, f, x, y, align) {
    const W = 260, H = 9, k = clamp(f.hp / f.maxHp, 0, 1), lag = clamp(f.hpLag / f.maxHp, 0, 1);
    const x0 = align === 'left' ? x : x - W;
    const seg = (from, to, color) => {          // from/to are 0..1 along the bar, from the outer edge
      const a = align === 'left' ? x0 + from * W : x0 + W - to * W;
      ctx.fillStyle = color;
      ctx.fillRect(a, y, (to - from) * W, H);
    };
    ctx.fillStyle = 'rgba(10,8,12,0.7)';
    ctx.fillRect(x0 - 2, y - 2, W + 4, H + 4);
    if (lag > k) seg(k, lag, 'rgba(255,240,220,0.85)');
    seg(0, k, f.pal.cloak);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';     // top sheen
    ctx.fillRect(align === 'left' ? x0 : x0 + W - k * W, y, k * W, 2);
    if (k < 0.2 && f.alive) {                      // low: pulse
      ctx.fillStyle = `rgba(255,90,90,${0.25 + 0.2 * Math.sin(this.realTime * 8)})`;
      ctx.fillRect(align === 'left' ? x0 : x0 + W - k * W, y, k * W, H);
    }
    ctx.strokeStyle = 'rgba(230,215,190,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 2.5, y - 2.5, W + 5, H + 5);
  }

  // Silk pips under the health bar.
  drawFighterHUD(ctx, f, x, y, align) {
    const T = TUNING, dir = align === 'left' ? 1 : -1;
    const full = f.silk >= T.bindCost;
    for (let i = 0; i < T.silkMax; i++) {
      const px = x + dir * i * 10, py = y;
      ctx.beginPath();
      ctx.moveTo(px, py - 3.6); ctx.lineTo(px + 2.9, py); ctx.lineTo(px, py + 3.6); ctx.lineTo(px - 2.9, py);
      ctx.closePath();
      if (i < f.silk) {
        ctx.fillStyle = full ? '#fff6e0' : `rgba(${f.pal.slash},0.95)`;
        ctx.fill();
      } else { ctx.strokeStyle = 'rgba(220,210,195,0.3)'; ctx.lineWidth = 1; ctx.stroke(); }
    }
    if (full) drawGlow(ctx, x + dir * 40, y, 50 + Math.sin(this.realTime * 5) * 4, 'rgba(255,225,170,0.18)');
    if (f.action === 'bind') {
      ctx.strokeStyle = '#fff1cf';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - dir * 3, y + 9);
      ctx.lineTo(x - dir * 3 + dir * 86 * (f.actionT / T.bindTime), y + 9);
      ctx.stroke();
    }
  }

  drawHUD(ctx) {
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // low health: the edges of the screen pulse red (no numbers)
    const p = this.p1, mine = this.mode === 'online' && this.me === 1 ? this.p2 : this.p1;
    if (mine.alive && mine.hp <= mine.maxHp * 0.2) {
      const k = 0.18 + 0.1 * Math.sin(this.realTime * 6);
      const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.45, VIEW_W / 2, VIEW_H / 2, VIEW_H);
      g.addColorStop(0, 'rgba(120,10,20,0)');
      g.addColorStop(1, `rgba(120,10,20,${k})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    // P1 (top left): health bar + silk
    ctx.font = '11px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(230,184,76,0.85)';
    ctx.fillText(this.mode === 'online' ? (this.me === 0 ? 'P1 · you' : 'P1') : 'P1', 20, 18);
    this.drawHealthBar(ctx, p, 20, 25, 'left');
    this.drawFighterHUD(ctx, p, 24, 48, 'left');

    // right slot: the opponent
    ctx.textAlign = 'right';
    ctx.font = '11px Georgia, serif';
    if (this.mode !== 'bot') {
      ctx.fillStyle = 'rgba(220,120,120,0.85)';
      ctx.fillText(this.mode === 'online' && this.me === 1 ? 'P2 · you' : 'P2', VIEW_W - 20, 18);
      this.drawHealthBar(ctx, this.p2, VIEW_W - 20, 25, 'right');
      this.drawFighterHUD(ctx, this.p2, VIEW_W - 24, 48, 'right');
    } else if (this.dummyCtl.active) {
      ctx.fillStyle = this.dummyCtl.mode === 'BOT' ? 'rgba(220,120,120,0.85)' : 'rgba(190,198,214,0.75)';
      ctx.fillText(DUMMY_MODE_LABEL[this.dummyCtl.mode], VIEW_W - 20, 18);
      if (this.dummyCtl.mode === 'BOT') {
        this.drawHealthBar(ctx, this.dummy, VIEW_W - 20, 25, 'right');
        this.drawFighterHUD(ctx, this.dummy, VIEW_W - 24, 48, 'right');
      }
    } else {
      ctx.fillStyle = 'rgba(190,180,200,0.35)';
      ctx.fillText('P2 · not joined', VIEW_W - 20, 18);
    }

    // round result
    if (this.roundT > 0) {
      const t = TUNING.roundResetTime - this.roundT;
      ctx.globalAlpha = Math.min(1, t / 0.4) * Math.min(1, this.roundT / 0.4);
      ctx.textAlign = 'center';
      ctx.font = '40px Georgia, serif';
      ctx.fillStyle = this.roundText === 'Victory' ? '#E6B84C' : '#d88a8a';
      ctx.fillText(this.roundText, VIEW_W / 2, VIEW_H / 2 - 60);
      ctx.globalAlpha = 1;
    }

    // arena title
    if (this.titleT < 3.5) {
      const t = this.titleT, a = t < 0.5 ? t / 0.5 : Math.min(1, (3.5 - t) / 1.0);
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#EDE8DF';
      ctx.font = '34px Georgia, serif';
      ctx.fillText(this.level.name, VIEW_W / 2, 140);
      ctx.font = 'italic 14px Georgia, serif';
      ctx.fillStyle = 'rgba(200,190,210,0.8)';
      ctx.fillText(this.level.subtitle, VIEW_W / 2, 164);
      ctx.globalAlpha = 1;
    }

    // whisper-quiet legend (brightens briefly when something changes)
    const la = 0.3 + 0.45 * clamp(this.legendPulse, 0, 1);
    ctx.textAlign = 'left';
    ctx.font = '11px Georgia, serif';
    ctx.fillStyle = `rgba(215,205,220,${la})`;
    ctx.fillText(
      this.mode === 'bot'
        ? `${this.level.name} [1/2]   ·   opponent: ${DUMMY_MODE_LABEL[this.dummyCtl.mode]} [T]   ·   controls [Tab]   ·   menu [Esc]`
        : this.mode === 'local2'
          ? `${this.level.name} [1/2]   ·   two players   ·   controls [Tab]   ·   menu [Esc]`
          : `${this.level.name}   ·   online${this.netStatus ? '   ·   ' + this.netStatus : ''}   ·   controls [Tab]   ·   leave [Esc]`,
      18, VIEW_H - 16);

    if (this.showHelp) this.drawControls(ctx);
    ctx.restore();
  }

  drawControls(ctx) {
    const lines = this.mode === 'local2' ? [
      ['P1: A D · W S', 'move · aim'],
      ['P1: Space · L Shift', 'jump · sprint (tap = dash)'],
      ['P1: C (or click) · X', 'attack · skill / tool'],
      ['P1: R · F', 'bind · harpoon'],
      ['P2: arrow keys', 'move · aim'],
      ['P2: /  · R Shift', 'jump · sprint (tap = dash)'],
      ['P2: .  ·  ,', 'attack · skill / tool'],
      ['P2: ;  ·  \'', 'bind · harpoon'],
      ['(numpad 0-5 also work for P2)', ''],
    ] : [
      ['A D  ·  W S', 'move  ·  aim up / down'],
      ['Space', 'jump · again in the air · off walls'],
      ['Left click', 'attack  (W = up, S in air = dive)'],
      ['L Shift', 'tap = dash  ·  hold = sprint'],
      ['click while sprinting', 'lunging dash-strike'],
      ['Right click', 'skill / tool: pin  ·  W + it = whirl'],
      ['R', 'bind: heal 3 masks (full silk)'],
      ['F', 'harpoon  ·  W + F aims up'],
      ['S + Space', 'drop through a ledge'],
    ];
    const w = 372, h = 14 + lines.length * 17;
    const x = VIEW_W - w - 16, y = 54;
    ctx.fillStyle = 'rgba(10,8,12,0.62)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(220,200,170,0.18)';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    ctx.font = '12px Georgia, serif';
    ctx.textAlign = 'left';
    lines.forEach(([k, v], i) => {
      ctx.fillStyle = '#E6B84C';
      ctx.fillText(k, x + 10, y + 20 + i * 17);
      ctx.fillStyle = 'rgba(225,218,232,0.9)';
      ctx.fillText(v, x + 150, y + 20 + i * 17);
    });
  }
}
