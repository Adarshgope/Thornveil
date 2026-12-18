// ---------------------------------------------------------------
// Particles and floating text. Purely visual; nothing here affects
// gameplay.
// ---------------------------------------------------------------

class Effects {
  constructor() {
    this.particles = [];
    this.texts = [];
  }

  spawn(o) {
    const p = Object.assign(
      { vx: 0, vy: 0, life: 0.5, size: 3, color: '#fff', grav: 0, drag: 0,
        shape: 'circle', glow: false, shrink: true },
      o
    );
    p.max = p.life;
    this.particles.push(p);
  }

  dust(x, y, n = 6, push = 0) {
    for (let i = 0; i < n; i++)
      this.spawn({
        x: x + rand(-8, 8), y: y - rand(0, 4),
        vx: rand(-60, 60) + push * 90, vy: rand(-80, -15),
        life: rand(0.3, 0.55), size: rand(2, 4.5),
        color: 'rgba(190,180,215,0.55)', drag: 3, grav: -30,
      });
  }

  sparks(x, y, n, color = '#fff6d8', speed = 320, dirAngle = null, spread = Math.PI) {
    for (let i = 0; i < n; i++) {
      const a = dirAngle === null ? rand(0, Math.PI * 2) : dirAngle + rand(-spread, spread) / 2;
      const s = rand(speed * 0.4, speed);
      this.spawn({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: rand(0.15, 0.35), size: rand(1.5, 2.5), color,
        shape: 'spark', glow: true, drag: 5, grav: 300,
      });
    }
  }

  burst(x, y, color, n = 16, speed = 220) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, Math.PI * 2), s = rand(speed * 0.3, speed);
      this.spawn({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: rand(0.3, 0.7), size: rand(2, 4), color, glow: true, drag: 3,
      });
    }
  }

  // A straight speed line that fades in place (dash / dive / pogo trails).
  streak(x, y, angle, len, width = 2, life = 0.2, color = 'rgba(255,250,235,0.9)') {
    this.spawn({ x, y, angle, len, size: width, life, color, shape: 'streak', glow: true });
  }

  // An expanding circle outline (clash shockwave, double-jump flare).
  ring(x, y, r0, r1, life = 0.3, color = 'rgba(255,250,240,0.95)', width = 3) {
    this.spawn({ x, y, r0, r1, life, color, size: width, shape: 'ring', glow: true });
  }

  text(x, y, str, color = '#fff') {
    this.texts.push({ x, y, str, color, life: 0.8, max: 0.8 });
  }

  update(dt) {
    for (const p of this.particles) {
      p.vx -= p.vx * p.drag * dt;
      p.vy -= p.vy * p.drag * dt;
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) { t.y -= 40 * dt; t.life -= dt; }
    this.texts = this.texts.filter((t) => t.life > 0);
  }

  draw(ctx) {
    for (const p of this.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      ctx.save();
      if (p.glow) ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      ctx.fillStyle = ctx.strokeStyle = p.color;
      if (p.shape === 'ring') {
        const k = 1 - a;                              // 0 → 1 over its life
        ctx.lineWidth = Math.max(0.3, p.size * a);
        ctx.beginPath();
        ctx.arc(p.x, p.y, lerp(p.r0, p.r1, easeOut(k)), 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'streak') {
        const dx = Math.cos(p.angle) * p.len / 2, dy = Math.sin(p.angle) * p.len / 2;
        ctx.lineWidth = Math.max(0.3, p.size * a);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x - dx, p.y - dy);
        ctx.lineTo(p.x + dx, p.y + dy);
        ctx.stroke();
      } else if (p.shape === 'spark') {
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.1, p.size * (p.shrink ? a : 1)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.save();
    ctx.font = 'bold 14px Georgia, serif';
    ctx.textAlign = 'center';
    for (const t of this.texts) {
      ctx.globalAlpha = clamp(t.life / t.max, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(t.str, t.x + 1, t.y + 1);
      ctx.fillStyle = t.color;
      ctx.fillText(t.str, t.x, t.y);
    }
    ctx.restore();
  }
}
