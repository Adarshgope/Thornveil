// ---------------------------------------------------------------
// Background: a misty charcoal-violet sky, ruined cathedral spires,
// broken gothic arches, floor fog, and drifting ivory dust/petals.
// Layers scroll slower than the world (parallax) for depth. Each is
// drawn once into an off-screen canvas, then just copied each frame.
// ---------------------------------------------------------------

class Background {
  constructor(level) {
    this.level = level;
    const rng = mulberry32(11);
    this.floorY = (level.spawns[0].ty + 1) * TILE;
    this.sky = this.buildSky(rng);
    this.layers = [
      this.buildLayer(0.12, (g, L) => this.drawCathedral(g, L, rng)),
      this.buildLayer(0.35, (g, L) => this.drawArches(g, L, rng, '#1f181d', 0.8)),
      this.buildLayer(0.6, (g, L) => this.drawArches(g, L, rng, '#140f13', 1.25)),
    ];
    this.vignette = this.buildVignette();

    // dust motes and a few pale petals (screen space)
    this.motes = [];
    for (let i = 0; i < 60; i++) {
      const petal = rng() < 0.22;
      this.motes.push({
        x: rng() * VIEW_W, y: rng() * VIEW_H,
        vx: petal ? 10 + rng() * 14 : (rng() - 0.5) * 6,
        vy: petal ? 12 + rng() * 14 : -(3 + rng() * 8),
        size: petal ? 2 + rng() * 1.5 : 0.7 + rng() * 1.4,
        phase: rng() * TAU, spin: (rng() - 0.5) * 3, petal, depth: 0.5 + rng() * 0.6,
      });
    }
    // dark foreground silhouettes (scroll faster than the world)
    this.fg = [];
    for (let i = 0; i < 6; i++)
      this.fg.push({ x: rng() * (level.width + 600) - 300, kind: rng() < 0.5 ? 'chain' : 'ivy', len: 60 + rng() * 120, phase: rng() * TAU });
  }

  // A parallax layer is drawn in "layer space": world * factor + offset.
  buildLayer(factor, drawFn) {
    const L = this.level;
    const w = Math.ceil(L.width * factor + VIEW_W * 1.6);
    const h = Math.ceil(L.height * factor + VIEW_H * 1.6);
    const c = makeCanvas(w, h);
    const layer = { canvas: c, factor, w, h, ox: w / 2 - (L.width / 2) * factor, oy: h / 2 - (L.height / 2) * factor };
    layer.groundY = this.floorY * factor + layer.oy + 20;   // where this layer's "ground" sits
    drawFn(c.getContext('2d'), layer);
    return layer;
  }

  buildSky(rng) {
    const c = makeCanvas(VIEW_W, VIEW_H);
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, '#0b090c');
    grad.addColorStop(0.5, '#1b1519');
    grad.addColorStop(0.85, '#2e252b');
    grad.addColorStop(1, '#3a2f35');
    g.fillStyle = grad;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    // pale moon behind the haze
    drawGlow(g, VIEW_W * 0.7, VIEW_H * 0.22, 300, 'rgba(170,150,165,0.18)');
    drawGlow(g, VIEW_W * 0.7, VIEW_H * 0.22, 70, 'rgba(235,225,215,0.35)');
    g.fillStyle = 'rgba(230,222,212,0.55)';
    g.beginPath(); g.arc(VIEW_W * 0.7, VIEW_H * 0.22, 22, 0, TAU); g.fill();
    // drifting mist bands
    for (let i = 0; i < 9; i++) {
      const y = rng() * VIEW_H * 0.8, w = 200 + rng() * 400;
      g.fillStyle = `rgba(120,105,118,${0.03 + rng() * 0.04})`;
      g.beginPath(); g.ellipse(rng() * VIEW_W, y, w, 10 + rng() * 18, 0, 0, TAU); g.fill();
    }
    return c;
  }

  // Far layer: a ruined cathedral skyline with tall spires and a rose window.
  drawCathedral(g, Ly, rng) {
    const base = Ly.groundY + 40;
    g.fillStyle = '#2B2327';
    const spire = (x, w, h) => {
      g.fillRect(x, base - h, w, h);
      g.beginPath();
      g.moveTo(x - 2, base - h); g.lineTo(x + w / 2, base - h - w * 2.2); g.lineTo(x + w + 2, base - h);
      g.fill();
    };
    for (let x = -40; x < Ly.w; x += 40 + rng() * 90) spire(x, 12 + rng() * 22, 80 + rng() * 180);
    // the central nave with a rose window
    const cx = Ly.w / 2, nw = 220;
    g.fillRect(cx - nw / 2, base - 260, nw, 260);
    g.beginPath(); g.moveTo(cx - nw / 2 - 6, base - 260); g.lineTo(cx, base - 340); g.lineTo(cx + nw / 2 + 6, base - 260); g.fill();
    spire(cx - nw / 2 - 40, 34, 330);
    spire(cx + nw / 2 + 6, 34, 330);
    // broken gaps punched through
    g.save();
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 4; i++) {
      g.beginPath(); g.arc(cx - 80 + i * 54, base - 90 - rng() * 40, 12 + rng() * 10, Math.PI, 0); g.rect(cx - 92 + i * 54, base - 90, 24, 40); g.fill();
    }
    g.restore();
    drawGlow(g, cx, base - 200, 60, 'rgba(210,190,170,0.18)');
    g.strokeStyle = 'rgba(200,185,170,0.25)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, base - 200, 26, 0, TAU); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      g.beginPath(); g.moveTo(cx, base - 200); g.lineTo(cx + Math.cos(a) * 26, base - 200 + Math.sin(a) * 26); g.stroke();
    }
    g.fillStyle = '#2B2327';
    g.fillRect(0, base, Ly.w, Ly.h - base);
    // haze over the base
    const fog = g.createLinearGradient(0, base - 200, 0, base);
    fog.addColorStop(0, 'rgba(60,50,58,0)');
    fog.addColorStop(1, 'rgba(70,58,66,0.7)');
    g.fillStyle = fog;
    g.fillRect(0, base - 200, Ly.w, 200);
    g.fillStyle = 'rgba(70,58,66,0.7)';
    g.fillRect(0, base, Ly.w, Ly.h - base);
  }

  // Mid / near layers: broken pointed arches and columns.
  drawArches(g, Ly, rng, color, scale) {
    const base = Ly.groundY + 10;
    g.fillStyle = color;
    g.strokeStyle = color;
    for (let x = -60 + rng() * 80; x < Ly.w; x += (170 + rng() * 220) * scale) {
      const cw = (18 + rng() * 12) * scale, ch = (180 + rng() * 160) * scale;
      const top = base - ch;
      g.fillRect(x, top, cw, ch);
      g.fillRect(x - 5 * scale, top, cw + 10 * scale, 8 * scale);   // capital
      // broken top
      g.beginPath();
      g.moveTo(x - 5 * scale, top); g.lineTo(x + cw * 0.3, top - (6 + rng() * 16) * scale);
      g.lineTo(x + cw * 0.7, top - 2); g.lineTo(x + cw + 5 * scale, top - (4 + rng() * 10) * scale);
      g.lineTo(x + cw + 5 * scale, top);
      g.fill();
      if (rng() < 0.6) { // a pointed (gothic) arch springing to the right, maybe broken
        const span = (90 + rng() * 80) * scale, rise = span * 0.75;
        g.lineWidth = 12 * scale;
        g.beginPath();
        g.moveTo(x + cw / 2, top + 20 * scale);
        g.quadraticCurveTo(x + cw / 2, top - rise * 0.6, x + cw / 2 + span / 2, top - rise * 0.55);
        if (rng() < 0.6) g.quadraticCurveTo(x + cw / 2 + span, top - rise * 0.6, x + cw / 2 + span, top + 20 * scale);
        g.stroke();
      }
    }
    g.fillRect(0, base, Ly.w, Ly.h - base);
    const fog = g.createLinearGradient(0, base - 140 * scale, 0, base);
    fog.addColorStop(0, 'rgba(58,46,54,0)');
    fog.addColorStop(1, `rgba(58,46,54,${0.55 / scale})`);
    g.fillStyle = fog;
    g.fillRect(0, base - 140 * scale, Ly.w, 140 * scale);
  }

  buildVignette() {
    const c = makeCanvas(VIEW_W, VIEW_H);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.35, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.62)');
    g.fillStyle = grad;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    return c;
  }

  update(dt) {
    for (const m of this.motes) {
      m.x += m.vx * dt; m.y += m.vy * dt; m.phase += dt * (m.petal ? m.spin : 2);
      if (m.y < -6) { m.y = VIEW_H + 6; m.x = Math.random() * VIEW_W; }
      if (m.y > VIEW_H + 6) { m.y = -6; m.x = Math.random() * VIEW_W; }
      if (m.x > VIEW_W + 6) m.x = -6;
      if (m.x < -6) m.x = VIEW_W + 6;
    }
  }

  // Behind the world (screen space).
  drawBack(ctx, cam, zoom) {
    ctx.drawImage(this.sky, 0, 0);
    for (const L of this.layers) {
      const s = 1 + (zoom - 1) * L.factor;      // far layers barely react to zoom
      const x = VIEW_W / 2 - (cam.x * L.factor + L.ox) * s;
      const y = VIEW_H / 2 - (cam.y * L.factor + L.oy) * s;
      ctx.drawImage(L.canvas, x, y, L.w * s, L.h * s);
    }
  }

  // World space: soft fog hugging the floor, behind the fighters.
  drawWorldBack(ctx, floorY) {
    const g = ctx.createLinearGradient(0, floorY - 150, 0, floorY);
    g.addColorStop(0, 'rgba(110,92,104,0)');
    g.addColorStop(1, 'rgba(110,92,104,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, floorY - 150, this.level.width, 150);
  }

  // World space: a thin drifting rim fog in front of the fighters' feet.
  drawWorldFront(ctx, floorY, time) {
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const x = ((i * 397 + time * (10 + i * 3)) % (this.level.width + 400)) - 200;
      const grad = ctx.createRadialGradient(x, floorY - 4, 0, x, floorY - 4, 160);
      grad.addColorStop(0, 'rgba(150,132,142,0.09)');
      grad.addColorStop(1, 'rgba(150,132,142,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - 160, floorY - 40, 320, 50);
    }
    ctx.restore();
  }

  // In front of everything (screen space).
  drawFront(ctx, cam, zoom, time) {
    // foreground chains / ivy hanging from above, scrolling faster than the world
    ctx.save();
    ctx.strokeStyle = 'rgba(8,6,9,0.85)';
    ctx.lineCap = 'round';
    for (const f of this.fg) {
      const x = VIEW_W / 2 + (f.x - cam.x) * zoom * 1.3;
      if (x < -40 || x > VIEW_W + 40) continue;
      const sway = Math.sin(time * 0.7 + f.phase) * 5;
      const top = -10 + (0 - cam.y + VIEW_H / 2 / zoom) * 0.1;
      if (f.kind === 'chain') {
        ctx.lineWidth = 3;
        for (let y = top; y < top + f.len; y += 9) {
          ctx.beginPath(); ctx.ellipse(x + sway * ((y - top) / f.len), y, 2.4, 4.5, 0, 0, TAU); ctx.stroke();
        }
      } else {
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.quadraticCurveTo(x + sway, top + f.len * 0.6, x + sway * 1.5, top + f.len);
        ctx.stroke();
        ctx.fillStyle = 'rgba(8,6,9,0.85)';
        for (let k = 0.2; k < 1; k += 0.18) {
          const ly = top + f.len * k, lx = x + sway * k * 1.4;
          ctx.beginPath(); ctx.ellipse(lx + 4, ly, 4, 2, 0.5, 0, TAU); ctx.fill();
        }
      }
    }
    ctx.restore();

    // dust motes and petals
    ctx.save();
    for (const m of this.motes) {
      const x = (((m.x - cam.x * 0.25 * m.depth) % VIEW_W) + VIEW_W) % VIEW_W;
      const y = (((m.y - cam.y * 0.25 * m.depth) % VIEW_H) + VIEW_H) % VIEW_H;
      if (m.petal) {
        ctx.fillStyle = 'rgba(236,226,214,0.45)';
        ctx.beginPath(); ctx.ellipse(x, y, m.size, m.size * 0.45, m.phase, 0, TAU); ctx.fill();
      } else {
        const a = 0.18 + 0.25 * Math.sin(m.phase);
        if (a <= 0) continue;
        ctx.fillStyle = `rgba(240,232,220,${a})`;
        ctx.beginPath(); ctx.arc(x, y, m.size, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();

    ctx.drawImage(this.vignette, 0, 0);
  }
}
