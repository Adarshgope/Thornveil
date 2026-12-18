// ---------------------------------------------------------------
// The duel arenas. Edit these to change a stage! Each character is
// one 32x32 tile:
//   #  carved stone          =  ledge (jump up through it,
//   ^  iron thorns (hurt;                hold Down + Jump to drop)
//      down-attack them     P  player 1 spawn
//      to pogo off them)    D  dummy / player 2 spawn
// Keep them mirror-symmetric so neither side has an advantage.
// ---------------------------------------------------------------

const ARENAS = [
  {
    name: 'The Courtyard',
    subtitle: 'press 1 / 2 to change arena',
    rows: [
      '############################################',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##      P              D      ##     #',
      '############################################',
      '############################################',
      '############################################',
      '############################################',
    ],
  },
  {
    name: 'High Sanctum',
    subtitle: 'ledges for vertical mind games',
    rows: [
      '############################################',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#                                          #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '#     ##   =====            =====   ##     #',
      '#     ##                            ##     #',
      '#     ##                            ##     #',
      '# ^^^ ##      P              D      ## ^^^ #',
      '############################################',
      '############################################',
      '############################################',
      '############################################',
    ],
  },
];

class Level {
  constructor(def) {
    const rows = def.rows;
    this.name = def.name;
    this.subtitle = def.subtitle || '';
    this.rows = rows.length;
    this.cols = Math.max(...rows.map((r) => r.length));
    this.width = this.cols * TILE;
    this.height = this.rows * TILE;
    this.spawns = [];     // P
    this.altSpawns = [];  // D
    this.tiles = rows.map((r, ty) =>
      r.padEnd(this.cols, ' ').split('').map((c, tx) => {
        if (c === 'P') { this.spawns.push({ tx, ty }); return ' '; }
        if (c === 'D') { this.altSpawns.push({ tx, ty }); return ' '; }
        return c;
      })
    );
  }

  // Pixel position (center x, feet y) of a spawn tile.
  spawnPoint(s) { return { x: s.tx * TILE + TILE / 2, y: (s.ty + 1) * TILE }; }

  get(tx, ty) {
    if (tx < 0 || tx >= this.cols || ty < 0 || ty >= this.rows) return '#'; // outside = wall
    return this.tiles[ty][tx];
  }
  isSolid(tx, ty)  { return this.get(tx, ty) === '#'; }
  isOneWay(tx, ty) { return this.get(tx, ty) === '='; }
  isHazard(tx, ty) { return this.get(tx, ty) === '^'; }

  // Is any solid tile inside this rectangle?
  rectSolid(x, y, w, h) {
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 0.01) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 0.01) / TILE);
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++) if (this.isSolid(tx, ty)) return true;
    return false;
  }

  // Does this rectangle touch thorns? Thorns only fill the lower part of their tile.
  rectHazard(x, y, w, h) {
    const box = { x, y, w, h };
    const x0 = Math.floor(x / TILE), x1 = Math.floor((x + w - 0.01) / TILE);
    const y0 = Math.floor(y / TILE), y1 = Math.floor((y + h - 0.01) / TILE);
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++)
        if (this.isHazard(tx, ty) &&
            overlap(box, { x: tx * TILE + 2, y: ty * TILE + 14, w: TILE - 4, h: TILE - 14 }))
          return true;
    return false;
  }

  // The y of the first floor (solid or ledge) at or below (x, y), or null.
  groundBelow(x, y, maxDist) {
    const tx = Math.floor(x / TILE);
    for (let ty = Math.floor(y / TILE); ty * TILE <= y + maxDist; ty++)
      if ((this.isSolid(tx, ty) || this.isOneWay(tx, ty)) && ty * TILE >= y - 1) return ty * TILE;
    return null;
  }
}
