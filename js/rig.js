// ---------------------------------------------------------------
// The character rig: draws a fighter from a "view" (pose numbers)
// with plain Canvas2D shapes. No images, so every pose animates
// smoothly and Player 2 can swap colours with a new palette.
//
// Coordinates: origin at the feet, facing right, y goes DOWN.
// The torso leans around the hips; legs and the needle arm use
// two-bone IK so they bend at the knee / elbow.
// ---------------------------------------------------------------

const TAU = Math.PI * 2;

// All character colours. P2 later just picks another entry.
const PALETTES = {
  gilded: {
    cloak: '#D8A132', cloakLit: '#E6B84C', cloakShadow: '#9A6B1C', ink: '#141016',
    mask: '#EDE8DF', maskShade: '#C8C1B6', maskLine: '#120F14', eye: '#0E0C12',
    limb: '#100D13', limbBack: '#08070a',
    clasp: '#B8B4AC', claspRing: '#5E5A58',
    blade: '#ECE8E1', groove: '#8D8986', bladeLine: '#18151C', grip: '#2a2126',
    slash: '241,235,226', slashEdge: '255,214,150',
    antenna: '#EDE8DF', antennaBack: '#C8C1B6', glow: 'rgba(255,205,110,0.5)',
  },
  crimson: {
    cloak: '#A8323A', cloakLit: '#C8494F', cloakShadow: '#6B1C24', ink: '#140c10',
    mask: '#EDE8DF', maskShade: '#C8C1B6', maskLine: '#120F14', eye: '#0E0C12',
    limb: '#100D13', limbBack: '#08070a',
    clasp: '#C9A15A', claspRing: '#5E4A2A',
    blade: '#ECE8E1', groove: '#8D8986', bladeLine: '#18151C', grip: '#2a2126',
    slash: '255,226,222', slashEdge: '255,120,120',
    antenna: '#EDE8DF', antennaBack: '#C8C1B6', glow: 'rgba(255,110,110,0.5)',
  },
  teal: {
    cloak: '#2E8C86', cloakLit: '#45AFA6', cloakShadow: '#1B5651', ink: '#0c1214',
    mask: '#EDE8DF', maskShade: '#C8C1B6', maskLine: '#120F14', eye: '#0E0C12',
    limb: '#100D13', limbBack: '#08070a',
    clasp: '#B8B4AC', claspRing: '#5E5A58',
    blade: '#ECE8E1', groove: '#8D8986', bladeLine: '#18151C', grip: '#2a2126',
    slash: '226,250,245', slashEdge: '120,240,220',
    antenna: '#EDE8DF', antennaBack: '#C8C1B6', glow: 'rgba(110,240,220,0.5)',
  },
  // The training dummy: weathered slate cloth.
  slate: {
    cloak: '#5D6470', cloakLit: '#7A828F', cloakShadow: '#3A3F48', ink: '#101114',
    mask: '#D9D3C7', maskShade: '#ADA698', maskLine: '#120F14', eye: '#0E0C12',
    limb: '#141218', limbBack: '#0a090c',
    clasp: '#9a958c', claspRing: '#4a4744',
    blade: '#D8D4CC', groove: '#7d7976', bladeLine: '#18151C', grip: '#2a2126',
    slash: '230,232,240', slashEdge: '170,190,230',
    antenna: '#D9D3C7', antennaBack: '#ADA698', glow: 'rgba(180,200,240,0.5)',
  },
};

// Built once per palette: every colour white (hit flash) or one tint (afterimages).
function solidPalette(P, color, rgb) {
  const out = {};
  for (const k of Object.keys(P)) out[k] = color;
  out.slash = out.slashEdge = rgb;
  return out;
}

// The cloak is four panels hanging from the collar. Each one swings on
// a spring, so it drapes in an A-line when still and streams back into
// layered ribbons when you sprint, dash, or fall.
const CLOAK_PANELS = [
  { anchor: [-4, -21],  len: 27, width: 18, rest: 0.6,   k: 150, c: 13, layer: 'back',  shade: 'cloakShadow' },
  { anchor: [-1.5, -22], len: 25, width: 16, rest: 0.25, k: 190, c: 15, layer: 'back',  shade: 'cloak' },
  { anchor: [1.5, -22], len: 24, width: 15, rest: -0.12, k: 225, c: 16, layer: 'front', shade: 'cloak' },
  { anchor: [4.5, -21], len: 26, width: 17, rest: -0.5,  k: 170, c: 14, layer: 'front', shade: 'cloakLit' },
];

const Rig = {
  // Two-bone IK: returns the knee/elbow for a limb from (hx,hy) to (fx,fy).
  // (bx, by) is the side the joint should bend towards.
  ik(hx, hy, fx, fy, l1, l2, bx, by) {
    let dx = fx - hx, dy = fy - hy, d = Math.hypot(dx, dy);
    const maxD = l1 + l2 - 0.01;
    if (d > maxD) { fx = hx + (dx / d) * maxD; fy = hy + (dy / d) * maxD; dx = fx - hx; dy = fy - hy; d = maxD; }
    d = Math.max(d, 0.01);
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    let px = -dy / d, py = dx / d;
    if (px * bx + py * by < 0) { px = -px; py = -py; }
    return { jx: hx + (dx * a) / d + px * h, jy: hy + (dy * a) / d + py * h, fx, fy };
  },

  // A tapered limb segment with a rounded end.
  seg(ctx, x1, y1, x2, y2, w1, w2) {
    const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l;
    ctx.beginPath();
    ctx.moveTo(x1 + (nx * w1) / 2, y1 + (ny * w1) / 2);
    ctx.lineTo(x2 + (nx * w2) / 2, y2 + (ny * w2) / 2);
    ctx.lineTo(x2 - (nx * w2) / 2, y2 - (ny * w2) / 2);
    ctx.lineTo(x1 - (nx * w1) / 2, y1 - (ny * w1) / 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath(); ctx.arc(x2, y2, w2 / 2, 0, TAU); ctx.fill();
  },

  // ---------------------------------------------------------------
  // v = view: { x, y, facing, sx, sy, lean, crouch, f0, f1, needleA, reach,
  //             head, tails, smear, telegraph, speedArc, lagX, lagY, time }
  // mode: 'normal' | 'ghost' (afterimage) | 'flash' (white hit flash)
  // ---------------------------------------------------------------
  draw(ctx, v, P, mode = 'normal') {
    const detail = mode === 'normal';
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.scale(v.facing * v.sx, v.sy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const hipY = -22 + v.crouch;
    const cL = Math.cos(v.lean), sL = Math.sin(v.lean);
    // torso frame (relative to the hips, upright) → local frame
    const T = (px, py) => [px * cL - py * sL, hipY + px * sL + py * cL];

    // 1) back cloak panels
    this.drawPanels(ctx, v, P, T, 'back', detail);

    // 2) legs (back leg first, a shade darker)
    this.drawLeg(ctx, T(-1.5, 0), v.f1, detail ? P.limbBack : P.limb, v.lean);
    this.drawLeg(ctx, T(1.5, 0), v.f0, P.limb, v.lean);
    if (detail && v.speedArc > 0.05) {
      ctx.strokeStyle = `rgba(${P.slash},${0.55 * v.speedArc})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(v.f1[0] - 3, v.f1[1] - 10, 11, Math.PI * 0.3, Math.PI * 1.0);
      ctx.stroke();
    }

    // 3) mantle body, then the front cloak panels
    this.drawMantle(ctx, v, P, T, detail);
    this.drawPanels(ctx, v, P, T, 'front', detail);

    // 4) head (behind the tall collar)
    this.drawHead(ctx, v, P, T, detail);

    // 5) collar + silver clasp
    this.drawCollar(ctx, P, T, detail);

    // 6) the needle arm and its slash
    this.drawArm(ctx, v, P, T, detail);

    ctx.restore();
  },

  drawLeg(ctx, hip, foot, color, lean) {
    const [hx, hy] = hip;
    // knees bend forward (and down when the leg trails behind in a dash)
    const k = this.ik(hx, hy, foot[0], foot[1], 12.5, 12.5, 1, 0.25);
    ctx.fillStyle = color;
    this.seg(ctx, hx, hy, k.jx, k.jy, 3.4, 2.4);
    this.seg(ctx, k.jx, k.jy, k.fx, k.fy, 2.4, 1.3);
    // pointed foot
    const ta = lean * 0.4;
    const tx = Math.cos(ta), ty = Math.sin(ta);
    ctx.beginPath();
    ctx.moveTo(k.fx - tx * 1.2 - ty * 1.3, k.fy - ty * 1.2 + tx * -1.3);
    ctx.lineTo(k.fx + tx * 5, k.fy + ty * 5);
    ctx.lineTo(k.fx - tx * 1.2 + ty * 0.8, k.fy - ty * 1.2 + tx * 0.8);
    ctx.closePath();
    ctx.fill();
  },

  // Corner points of one cloak panel (local frame).
  panelGeom(v, T, i) {
    const d = CLOAK_PANELS[i], t = v.tails[i];
    const [ax, ay] = T(d.anchor[0], d.anchor[1]);
    const s1 = Math.sin(t.phi), c1 = Math.cos(t.phi), s2 = Math.sin(t.phi2), c2 = Math.cos(t.phi2);
    const d1x = -s1, d1y = c1, d2x = -s2, d2y = c2;   // hang direction (phi = 0 is straight down)
    const nx = c1, ny = s1;                           // across the panel (towards the back)
    const w = d.width, L = d.len;
    const mx = ax + d1x * L * 0.55, my = ay + d1y * L * 0.55;
    const tip = [mx + d2x * L * 0.45, my + d2y * L * 0.45];
    return {
      ax, ay, mx, my, nx, ny, d1x, d1y, d2x, d2y, w, L, tip,
      pts: [
        [ax + nx * w * 0.15, ay + ny * w * 0.15],
        [mx + nx * w * 0.5, my + ny * w * 0.5],
        tip,
        [mx - nx * w * 0.1 + d2x * L * 0.2, my - ny * w * 0.1 + d2y * L * 0.2],   // notch in the hem
        [mx - nx * w * 0.45 + d2x * L * 0.3, my - ny * w * 0.45 + d2y * L * 0.3], // second point
        [ax - nx * w * 0.15, ay - ny * w * 0.15],
      ],
    };
  },

  // The solid body of the mantle: a hull from the collar out to just
  // inside each panel's hem, so the cloak reads as one A-line shape.
  drawMantle(ctx, v, P, T, detail) {
    const G = CLOAK_PANELS.map((_, i) => this.panelGeom(v, T, i));
    const inner = (g, k) => [g.ax + (g.tip[0] - g.ax) * k, g.ay + (g.tip[1] - g.ay) * k];
    const back = G[0], front = G[3];
    const pts = [
      T(-5.5, -21),
      [back.mx + back.nx * back.w * 0.42, back.my + back.ny * back.w * 0.42],
      inner(G[0], 0.86), inner(G[1], 0.8), inner(G[2], 0.8), inner(G[3], 0.86),
      [front.mx - front.nx * front.w * 0.4, front.my - front.ny * front.w * 0.4],
      T(6, -21),
    ];
    ctx.fillStyle = P.cloak;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
    if (detail) ctx.stroke();
  },

  drawPanels(ctx, v, P, T, layer, detail) {
    for (let i = 0; i < CLOAK_PANELS.length; i++) {
      const d = CLOAK_PANELS[i];
      if (d.layer !== layer) continue;
      const g = this.panelGeom(v, T, i), pts = g.pts;
      ctx.fillStyle = P[d.shade];
      ctx.strokeStyle = P.ink;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
      ctx.closePath();
      ctx.fill();
      if (detail) {
        ctx.stroke();
        // a crisp fold line down the panel
        ctx.strokeStyle = layer === 'front' ? P.cloakLit : P.cloakShadow;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(g.ax + g.d1x * 3, g.ay + g.d1y * 3);
        ctx.lineTo(g.mx - g.nx * g.w * 0.12 + g.d2x * g.L * 0.12, g.my - g.ny * g.w * 0.12 + g.d2y * g.L * 0.12);
        ctx.stroke();
      }
    }
  },

  drawCollar(ctx, P, T, detail) {
    const pts = [[-6, -20], [-7.5, -30], [-2, -28.2], [3, -31.5], [7.8, -29.2], [6.2, -20]].map((p) => T(p[0], p[1]));
    ctx.fillStyle = P.cloak;
    ctx.strokeStyle = P.ink;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
    if (!detail) return;
    ctx.stroke();
    // inner fold of the collar
    ctx.fillStyle = P.cloakShadow;
    const f = [[-6.6, -28.5], [-2, -27.6], [-4.2, -22]].map((p) => T(p[0], p[1]));
    ctx.beginPath(); f.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.fill();
    ctx.strokeStyle = P.cloakLit;
    ctx.lineWidth = 0.9;
    const l = [T(3, -30.5), T(5.5, -21)];
    ctx.beginPath(); ctx.moveTo(l[0][0], l[0][1]); ctx.lineTo(l[1][0], l[1][1]); ctx.stroke();
    // round silver clasp
    const [cx, cy] = T(5, -22.2);
    ctx.fillStyle = P.clasp;
    ctx.beginPath(); ctx.arc(cx, cy, 2.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = P.claspRing;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.arc(cx - 0.7, cy - 0.7, 0.6, 0, TAU); ctx.fill();
  },

  drawHead(ctx, v, P, T, detail) {
    const [hx, hy] = T(3, -34);
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(-v.lean * 0.55 + v.head);   // the head stays more upright than the body

    // feathered moth antennae, trailing with movement
    const lx = v.lagX, ly = v.lagY;
    this.drawAntenna(ctx, P.antennaBack, -1, -8.5, -6 + lx * 0.5, -18 + ly * 0.5, -13 + lx, -23 + ly, 1.1, detail);
    this.drawAntenna(ctx, P.antenna, 3, -9, 11 + lx * 0.4, -17 + ly * 0.5, 12 + lx * 0.8, -27 + ly, 1.3, detail);

    // mask: rounded top, pointed chin
    const maskPath = () => {
      ctx.beginPath();
      ctx.moveTo(0.5, 9.5);
      ctx.quadraticCurveTo(-7, 3.5, -6.8, -2.5);
      ctx.quadraticCurveTo(-6.4, -9.8, 0.6, -9.8);
      ctx.quadraticCurveTo(7.4, -9.6, 7.3, -2.5);
      ctx.quadraticCurveTo(7.2, 3.5, 0.5, 9.5);
      ctx.closePath();
    };
    maskPath();
    ctx.fillStyle = P.mask;
    ctx.fill();
    if (detail) {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = P.maskShade;            // soft shading on the far side
      ctx.beginPath(); ctx.ellipse(-8.5, 1, 5, 13, 0, 0, TAU); ctx.fill();
      ctx.restore();
      maskPath();
      ctx.strokeStyle = P.maskLine;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      // hollow black eyes, angled towards where it faces
      ctx.fillStyle = P.eye;
      ctx.beginPath(); ctx.ellipse(4.1, -0.3, 2.2, 4.1, 0.3, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-1.3, -0.7, 1.6, 3.5, 0.18, 0, TAU); ctx.fill();
    }
    ctx.restore();
  },

  drawAntenna(ctx, color, bx, by, cx, cy, ex, ey, width, detail) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(cx, cy, ex, ey);
    ctx.stroke();
    if (!detail) return;
    ctx.lineWidth = width * 0.45;
    ctx.beginPath();
    for (let t = 0.3; t <= 0.951; t += 0.08) {
      const u = 1 - t;
      const px = u * u * bx + 2 * u * t * cx + t * t * ex;
      const py = u * u * by + 2 * u * t * cy + t * t * ey;
      let tx = 2 * u * (cx - bx) + 2 * t * (ex - cx);
      let ty = 2 * u * (cy - by) + 2 * t * (ey - cy);
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const len = 2.8 * Math.sin(Math.PI * t) + 0.6;
      ctx.moveTo(px, py); ctx.lineTo(px + (-ty - tx * 0.7) * len, py + (tx - ty * 0.7) * len);
      ctx.moveTo(px, py); ctx.lineTo(px + (ty - tx * 0.7) * len, py + (-tx - ty * 0.7) * len);
    }
    ctx.stroke();
  },

  drawArm(ctx, v, P, T, detail) {
    const L = TUNING.needleLength;
    const [sx, sy] = T(2.5, -19);
    const a = v.needleA, dx = Math.cos(a), dy = Math.sin(a);
    const hx = sx + dx * v.reach, hy = sy + dy * v.reach;

    if (detail && v.smear) this.drawSmear(ctx, P, sx, sy, v.reach + 2.5 + L + 3, v.smear);

    // thin black arm (elbow bends downward)
    const e = this.ik(sx, sy, hx, hy, 7.5, 7.5, -dy * 0.3, 1);
    ctx.fillStyle = P.limb;
    this.seg(ctx, sx, sy, e.jx, e.jy, 2.6, 2);
    this.seg(ctx, e.jx, e.jy, e.fx, e.fy, 2, 1.8);

    // needle: grip, ring guard, long slender blade
    const gx = e.fx, gy = e.fy;
    const bx = gx + dx * 2.5, by = gy + dy * 2.5;
    const tx = gx + dx * (2.5 + L), ty = gy + dy * (2.5 + L);
    const nx = -dy, ny = dx;
    ctx.strokeStyle = P.grip;
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(gx - dx * 4, gy - dy * 4); ctx.lineTo(gx, gy); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx + nx * 1.4, by + ny * 1.4);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx - nx * 1.4, by - ny * 1.4);
    ctx.closePath();
    ctx.fillStyle = P.blade;
    if (detail) { ctx.strokeStyle = P.bladeLine; ctx.lineWidth = 1.2; ctx.stroke(); }
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = P.groove;
      ctx.lineWidth = 0.55;
      ctx.beginPath(); ctx.moveTo(bx + dx, by + dy); ctx.lineTo(bx + dx * L * 0.75, by + dy * L * 0.75); ctx.stroke();
      ctx.strokeStyle = P.bladeLine;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(bx, by, 2.8, 0, TAU); ctx.stroke();
      ctx.strokeStyle = P.clasp;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // telegraph glint on the tip (the dummy's warning before it swings)
    if (detail && v.telegraph > 0) {
      const s = 3 + v.telegraph * 7;
      drawGlow(ctx, tx, ty, s * 2.5, 'rgba(255,240,210,0.8)', v.telegraph);
      ctx.fillStyle = '#fffaf0';
      ctx.beginPath();
      ctx.moveTo(tx, ty - s); ctx.lineTo(tx + s * 0.22, ty); ctx.lineTo(tx, ty + s); ctx.lineTo(tx - s * 0.22, ty);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(tx - s, ty); ctx.lineTo(tx, ty + s * 0.22); ctx.lineTo(tx + s, ty); ctx.lineTo(tx, ty - s * 0.22);
      ctx.closePath(); ctx.fill();
    }
  },

  // A wide ivory crescent swept by the blade tip from `from` to `to`:
  // thick at the blade, tapering away behind it, warm outer edge.
  drawSmear(ctx, P, px, py, R, sm) {
    const span = sm.to - sm.from;
    if (Math.abs(span) < 0.05 || sm.alpha <= 0) return;
    const head = sm.to, tail = sm.to - Math.sign(span) * Math.min(Math.abs(span), 2.7);
    const rIn = R - 19, N = 20;
    ctx.save();
    ctx.globalAlpha *= clamp(sm.alpha, 0, 1);
    ctx.fillStyle = `rgba(${P.slash},0.92)`;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const ang = lerp(tail, head, i / N);
      ctx.lineTo(px + Math.cos(ang) * R, py + Math.sin(ang) * R);
    }
    for (let i = N; i >= 0; i--) {
      const t = i / N, ang = lerp(tail, head, t), r = R - (R - rIn) * t * t;
      ctx.lineTo(px + Math.cos(ang) * r, py + Math.sin(ang) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(${P.slashEdge},0.55)`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const ang = lerp(tail, head, i / N);
      ctx.lineTo(px + Math.cos(ang) * (R + 0.8), py + Math.sin(ang) * (R + 0.8));
    }
    ctx.stroke();
    ctx.restore();
  },
};
