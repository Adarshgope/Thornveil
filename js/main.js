// ---------------------------------------------------------------
// Entry point: sets up the canvas, the menu, and the game loop.
//
// Offline, the simulation advances in fixed 1/60 s steps no matter how
// fast the monitor refreshes. Online, the Net lockstep loop drives the
// same steps, but only once both players' inputs for a frame are in.
// ---------------------------------------------------------------

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const game = new Game();
const net = new Net(game);
const menu = new Menu(game, net);
let renderScale = 1;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  const s = Math.min(innerWidth / VIEW_W, innerHeight / VIEW_H);
  canvas.style.width = Math.floor(VIEW_W * s) + 'px';
  canvas.style.height = Math.floor(VIEW_H * s) + 'px';
  canvas.width = Math.floor(VIEW_W * s * dpr);
  canvas.height = Math.floor(VIEW_H * s * dpr);
  renderScale = s * dpr;
}
addEventListener('resize', resize);
resize();

let last = performance.now();
let acc = 0;

function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (net.active) {
    net.tick(dt);
  } else if (!menu.open) {
    acc += dt;
    while (acc >= DT) {
      if (game.step()) Keys.tapped.clear(); // inputs were consumed this step
      acc -= DT;
    }
  } else {
    acc = 0;
    Keys.tapped.clear();
  }
  ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
  game.render(ctx);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
