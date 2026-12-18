// ---------------------------------------------------------------
// Shared constants, the TUNING table, and small helpers.
// ---------------------------------------------------------------

const VIEW_W = 960;      // the game is drawn at this "virtual" resolution
const VIEW_H = 540;      // and then scaled up to fit the browser window
const TILE = 32;         // size of one map tile in pixels
const DT = 1 / 60;       // the game simulates exactly 60 steps per second

// Switches that change who plays and how.
const CONFIG = {
  p1AllowMouse: true,    // left click = attack, right click = skill for player 1
  p2Enabled: false,      // when false, P1 may also use the arrow keys
  startArena: 0,         // 0 = Courtyard, 1 = High Sanctum
  startDummyMode: 'BOT',  // BOT | STATIC | POGO_GUARD | SPAR | OFF  (T cycles)
};

// =================================================================
// TUNING: every number that shapes game feel lives here.
// Speeds are pixels per second, accelerations pixels per second²,
// times are seconds unless the name ends in Ms (milliseconds).
// Change a value, refresh the browser, feel the difference.
// =================================================================
const TUNING = {
  // ---------- running ----------
  runSpeed: 330,
  groundAccel: 6200,        // speeding up on the ground (higher = snappier, no ice)
  groundDecel: 7600,        // stopping when you let go
  turnAccel: 9500,          // reversing direction on the ground
  airAccel: 3800,
  airDecel: 2600,
  airMomentumDrag: 1300,    // how fast extra speed (from dashes/sprints) bleeds off in the air
  skidSpeed: 250,           // reversing faster than this plays the skid pose + dust
  skidTime: 0.12,

  // ---------- jumping ----------
  jumpVelocity: 820,        // ~148px high with the values below
  jumpCutMult: 0.5,         // let go of jump early → upward speed × this
  gravity: 2300,
  fallGravityMult: 1.55,    // heavier on the way down (less floaty)
  apexThreshold: 110,       // near the top of a jump, when |vy| < this ...
  apexGravityMult: 0.55,    // ... gravity is lighter: a readable hang for aerial duels
  maxFallSpeed: 1000,
  coyoteTime: 0.09,         // can still jump this long after running off a ledge
  jumpBuffer: 0.11,         // a jump pressed this early before landing still happens
  attackBuffer: 0.10,
  dashBuffer: 0.10,
  ceilingNudge: 10,         // px: clipping a ceiling corner slides you round it
  allowDoubleJump: true,    // false = stricter footsies (one jump, wall jumps still work)
  doubleJumpVelocity: 720,

  // ---------- dash & sprint ----------
  dashSpeed: 900,
  dashTime: 0.16,
  dashStartup: 0.03,        // tiny tuck before the burst ...
  dashStartupSpeedMult: 0.35, // ... moving at this fraction of dash speed
  dashCooldown: 0.3,
  dashGravityMult: 0,       // 0 = perfectly flat dash
  dashIFrames: 0,           // invulnerable seconds at dash start (0 = fair duel)
  airDashes: 1,             // refilled by ground, wall, or a pogo hit
  sprintSpeed: 560,
  sprintAccel: 2600,        // how smoothly run turns into sprint
  sprintHoldDelay: 0.08,    // holding Sprint (Shift) this long on the ground → sprint
  lungeWindow: 0.1,         // attacking this soon after a dash ends → lunging dash-strike

  // ---------- walls ----------
  wallSlideSpeed: 170,
  wallJumpX: 520,           // with wallJumpY this is a ~50° kick away from the wall
  wallJumpY: 640,
  wallJumpLock: 0.11,       // ignore "towards the wall" input this long after a wall jump

  // ---------- landing ----------
  hardLandSpeed: 760,       // landing faster than this → low crouch pose
  landCrouchTime: 0.12,
  brakeSpeed: 380,          // letting go above this speed → low brake slide
  brakeDecel: 3400,

  // ---------- needle attacks (3 phases: windup → active → recovery) ----------
  slashWindup: 0.035,
  slashActive: 0.085,
  slashRecovery: 0.1,
  slashCooldown: 0.2,       // time from one slash starting to the next (chains from recovery)
  slashStep: 150,           // forward lunge-step on a grounded slash
  slashRecoilGround: 150,   // you're pushed back this much when a slash connects
  slashRecoilAir: 230,
  slashReach: 70,           // hitbox length in front
  slashHeight: 56,

  // ---------- down attack / pogo ----------
  downAttackMode: 'diagonal', // 'diagonal' = needle-first dive (crest style) | 'straight' = slash below you
  downDiagAngleDeg: 45,     // dive angle below horizontal
  downDiveSpeed: 900,
  downDiveMaxTime: 0.42,
  pogoVelocity: 800,        // bounce strength
  pogoBackDrift: 150,       // diagonal pogo at close range drifts you back this fast
  pogoForwardCarry: 220,    // diagonal pogo at longer range keeps this forward speed
  diveLandLock: 0.07,       // short recovery if a dive hits the floor instead

  // ---------- dash-strike lunge ----------
  lungeSpeed: 840,
  lungeTime: 0.2,
  lungeReach: 66,

  // ---------- clashes (needle meets needle) ----------
  clashPush: 430,
  clashPopUp: 260,
  clashRecoilTime: 0.14,

  // ---------- health (hidden: no numbers are ever shown) ----------
  maxHp: 20,                // hits it takes to fall

  // ---------- parry / counter stance (used by the bot; P1 has no key for it yet) ----------
  parryTime: 0.45,          // whole stance
  parryWindow: 0.32,        // the part that catches attacks
  parryCooldown: 0.9,
  parryStagger: 0.35,       // a parried attacker can't act this long ...
  roundResetTime: 2.4,      // seconds after a fall before the duel restarts

  // ---------- hit feedback ----------
  hitstopHitMs: 50,
  hitstopPogoMs: 45,
  hitstopClashMs: 80,
  hitstopKOMs: 100,
  shakeHit: 3.5,
  shakeClash: 6,
  shakeKO: 11,
  shakeDecay: 9,            // larger = shake dies quicker
  hurtKnockback: 430,
  hurtKnockUp: 340,
  hurtStun: 0.22,
  hurtInvuln: 0.5,          // short: this is a duel, not an adventure
  hazardInvuln: 1.0,
  flashFrames: 3,           // white silhouette flash on the target
  damage: { slash: 1, up: 1, down: 1, dive: 1, lunge: 1, whirl: 1, harpoon: 1, pin: 1 },

  // ---------- silk & skills (set enable flags false to switch a skill off) ----------
  silkMax: 9,
  silkPerHit: 1,
  enableBind: true,   bindCost: 9, bindHeal: 3, bindTime: 0.5,
  enableWhirl: true,  whirlCost: 3, whirlTime: 0.5,
  enablePins: true,   pinMax: 8, pinRecharge: 2.5, pinSpeed: 1100,
  enableHarpoon: true, harpoonSpeed: 2400, harpoonRange: 340, pullSpeed: 1250, harpoonCooldown: 0.5,

  // ---------- camera ----------
  camFollow: 6,             // how quickly the camera catches up
  camZoomFollow: 3,
  camZoomMin: 0.8,          // furthest out (fighters far apart)
  camZoomMax: 1.12,         // closest in
  camMarginX: 250,          // space kept around the fighters
  camMarginY: 190,
  camLookAhead: 50,         // with one fighter, look this far ahead
  camPunch: 0.045,          // brief zoom-in on clashes and KOs

  // ---------- visuals ----------
  needleLength: 36,
  afterimageEvery: 0.028,
  afterimageLife: 0.2,
};

const msToFrames = (ms) => Math.max(0, Math.round((ms * 60) / 1000));

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Move value v towards target t by at most d.
const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));

// Smoothly move a towards b; rate is "per second", frame-rate independent.
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));

// Do two rectangles {x, y, w, h} overlap?
const overlap = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

// A random number generator that gives the same sequence every time for the
// same seed. Used for scenery so the map looks identical on every load.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return c;
}

// Soft circular glow, drawn additively (makes things look lit).
function drawGlow(ctx, x, y, r, color, alpha = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}
