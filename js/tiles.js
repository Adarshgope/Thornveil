// ---------------------------------------------------------------
// Draws the arena (carved stone, ledges, iron thorns) into one big
// image once at load time. It is drawn at 2x resolution so it stays
// crisp when the camera zooms in.
// ---------------------------------------------------------------

const ART_SCALE = 2;

function renderLevelArt(level) {
  const c = makeCanvas(level.width * ART_SCALE, level.height * ART_SCALE);
  const g = c.getContext('2d');
  g.scale(ART_SCALE, ART_SCALE);
  const rng = mulberry32(1337);
  const S = TILE;

  // How deep inside rock is this tile? 0 = touching air.
  const depth = (tx, ty) => {
    for (let r = 1; r <= 3; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const nx = tx + dx, ny = ty + dy;
          if (nx < 0 || ny < 0 || nx >= level.cols || ny >= level.rows) continue;
          if (!level.isSolid(nx, ny)) return r - 1;
        }
    return 3;
  };
  const stone = ['#2d2429', '#221b20', '#191418', '#120e11'];
  const air = (tx, ty) => tx >= 0 && ty >= 0 && tx < level.cols && ty < level.rows && !level.isSolid(tx, ty);

  for (let ty = 0; ty < level.rows; ty++) {
    for (let tx = 0; tx < level.cols; tx++) {
      const t = level.get(tx, ty);
      const x = tx * S, y = ty * S;

      if (t === '#') {
        const d = depth(tx, ty);
        g.fillStyle = stone[d];
        g.fillRect(x, y, S, S);
        if (d <= 1) {
          // masonry: two courses of offset blocks with bevelled edges
          for (let row = 0; row < 2; row++) {
            const by = y + row * 16, off = (ty * 2 + row) % 2 ? 0 : 16;
            for (let bx = x - off; bx < x + S; bx += 32) {
              const x0 = Math.max(x, bx), x1 = Math.min(x + S, bx + 32);
              g.fillStyle = 'rgba(255,238,228,0.045)';
              g.fillRect(x0, by, x1 - x0, 1);
              g.fillStyle = 'rgba(0,0,0,0.28)';
              g.fillRect(x0, by + 15, x1 - x0, 1);
              if (bx >= x) { g.fillStyle = 'rgba(0,0,0,0.32)'; g.fillRect(bx, by, 1, 16); }
              g.fillStyle = `rgba(${rng() < 0.5 ? '255,240,230' : '0,0,0'},${0.02 + rng() * 0.04})`;
              g.fillRect(x0 + 1, by + 1, x1 - x0 - 2, 14);
            }
          }
        }
        for (let i = 0; i < 3; i++) {    // speckle
          g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.12)';
          g.fillRect(x + rng() * 28, y + rng() * 28, 1 + rng() * 4, 1 + rng() * 2);
        }
        const up = air(tx, ty - 1), down = air(tx, ty + 1), left = air(tx - 1, ty), right = air(tx + 1, ty);
        if (left)  { g.fillStyle = '#3d3238'; g.fillRect(x, y, 2, S); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + 6, y, 1, S); }
        if (right) { g.fillStyle = '#0d0a0c'; g.fillRect(x + S - 2, y, 2, S); g.fillStyle = 'rgba(255,240,230,0.05)'; g.fillRect(x + S - 7, y, 1, S); }
        if (down)  { g.fillStyle = '#0c090b'; g.fillRect(x, y + S - 3, S, 3); }
        if (up) {
          // carved cap slab with a lit top edge
          g.fillStyle = '#3a2f35'; g.fillRect(x, y, S, 6);
          g.fillStyle = '#5c4b52'; g.fillRect(x, y, S, 1.5);
          g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x, y + 6, S, 1.5);
          if (tx % 2 === 0) { g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x, y, 1, 6); }
          if (rng() < 0.25) {       // pale dead grass
            g.strokeStyle = 'rgba(160,148,132,0.5)'; g.lineWidth = 0.8;
            for (let i = 0; i < 3; i++) {
              const bx = x + rng() * S;
              g.beginPath(); g.moveTo(bx, y); g.lineTo(bx + rng() * 3 - 1.5, y - 2 - rng() * 4); g.stroke();
            }
          }
          if (rng() < 0.12) {       // a bit of rubble
            g.fillStyle = '#2a2126';
            g.beginPath(); g.ellipse(x + 6 + rng() * 20, y - 1, 3 + rng() * 2, 2, 0, Math.PI, 0); g.fill();
          }
          // pillar capitals: a lip that sticks out over the edges
          if (left || right) {
            g.fillStyle = '#463a40';
            g.fillRect(left ? x - 4 : x, y - 3, S + (left ? 4 : 0) + (right ? 4 : 0), 5);
            g.fillStyle = '#665660';
            g.fillRect(left ? x - 4 : x, y - 3, S + (left ? 4 : 0) + (right ? 4 : 0), 1);
          }
        }
      } else if (t === '=') {
        // stone ledge with corbels under its ends
        g.fillStyle = '#342a30'; g.fillRect(x, y, S, 11);
        g.fillStyle = '#5c4b52'; g.fillRect(x, y, S, 1.5);
        g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x, y + 10, S, 1);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + S - 1, y + 2, 1, 8);
        const endL = !level.isOneWay(tx - 1, ty), endR = !level.isOneWay(tx + 1, ty);
        g.fillStyle = '#261e23';
        if (endL) { g.beginPath(); g.moveTo(x + 2, y + 11); g.lineTo(x + 14, y + 11); g.lineTo(x + 6, y + 22); g.fill(); }
        if (endR) { g.beginPath(); g.moveTo(x + S - 2, y + 11); g.lineTo(x + S - 14, y + 11); g.lineTo(x + S - 6, y + 22); g.fill(); }
      } else if (t === '^') {
        // iron thorns with pale bone tips
        for (let i = 0; i < 4; i++) {
          const bx = x + i * 8, h = 13 + rng() * 6;
          g.fillStyle = '#2e282c';
          g.beginPath(); g.moveTo(bx, y + S); g.lineTo(bx + 4, y + S - h); g.lineTo(bx + 8, y + S); g.fill();
          g.fillStyle = '#cfc6b8';
          g.beginPath(); g.moveTo(bx + 2.6, y + S - h * 0.62); g.lineTo(bx + 4, y + S - h); g.lineTo(bx + 5.4, y + S - h * 0.62); g.fill();
        }
      }
    }
  }
  return c;
}
