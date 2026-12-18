// ---------------------------------------------------------------
// Online play: rooms + "delay-based lockstep" netcode.
//
// How it works, in plain words:
//  - Both browsers run the exact same simulation (fixed 1/60 s steps).
//  - Each frame, you send only your buttons to the other player
//    (through the room server), tagged with the frame number they
//    are for: a few frames in the future (the "input delay").
//  - A browser only advances frame N once it has BOTH players' buttons
//    for frame N. Same start + same inputs = same fight on both screens.
//  - Every second both sides compare a fingerprint of the game state,
//    so if they ever drift apart ("desync") it shows up immediately.
//
// The input delay is picked automatically from the measured lag
// between the two players (a few frames, ~50-100 ms).
// ---------------------------------------------------------------

const NET = {
  minDelay: 3,        // frames of input delay (more = smoother on bad connections)
  maxDelay: 24,       // cap (~400 ms): beyond this the game slows down instead
  probes: 6,          // lag measurements before the match starts
  hashEvery: 60,      // compare game fingerprints this often (frames)
  stallWarn: 0.4,     // show "waiting for opponent" after this many seconds without a step
};

const PRESS_KEYS = ['jumpPressed', 'attackPressed', 'dashPressed', 'skillPressed', 'bindPressed', 'harpoonPressed'];
const HELD_KEYS = ['jumpHeld', 'attackHeld', 'dashHeld', 'skillHeld'];
const EMPTY_PACK = [0, 0, 0];

// A whole input snapshot squeezed into [moveX, moveY, bits] for the wire.
function packInput(s) {
  let b = 0;
  HELD_KEYS.forEach((k, i) => { if (s[k]) b |= 1 << i; });
  PRESS_KEYS.forEach((k, i) => { if (s[k]) b |= 1 << (i + 4); });
  return [Math.round(clamp(s.moveX, -1, 1) * 100) / 100, sign(s.moveY), b];
}

function unpackInput(a) {
  const s = emptyInput();
  s.moveX = a[0]; s.moveY = a[1]; s.up = a[1] < 0; s.down = a[1] > 0;
  HELD_KEYS.forEach((k, i) => { s[k] = !!(a[2] & (1 << i)); });
  PRESS_KEYS.forEach((k, i) => { s[k] = !!(a[2] & (1 << (i + 4))); });
  return s;
}

// The "controls" of a fighter in an online match. The lockstep loop
// feeds it one snapshot per frame. Presses are kept until the fighter
// actually reads them (it doesn't during hit-pause), identically on
// both machines.
class NetSlot {
  constructor() { this.pending = emptyInput(); }
  feed(s) {
    for (const k of PRESS_KEYS) s[k] = s[k] || this.pending[k];
    this.pending = s;
  }
  sample() {
    const out = this.pending;
    this.pending = { ...out };
    for (const k of PRESS_KEYS) this.pending[k] = false;
    return out;
  }
}

class Net {
  constructor(game) {
    this.game = game;
    this.ws = null;
    this.active = false;     // a match is running
    this.on = {};            // event handlers set by the menu: created, status, error, begin, end
    this.ping = 0;
  }

  // Online needs the page to come from the server (http://), not a file.
  get available() { return location.protocol === 'http:' || location.protocol === 'https:'; }

  emit(name, ...args) { if (this.on[name]) this.on[name](...args); }

  connect() {
    if (this.ws && this.ws.readyState === 1) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
      this.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('Could not reach the server.'));
      ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.onMessage(m); };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (this.active) this.end('Connection lost.');
      };
    });
  }

  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }

  async create(arena) {
    await this.connect();
    this.send({ t: 'create', arena });
  }

  async join(code) {
    await this.connect();
    this.send({ t: 'join', code });
  }

  leave() {
    this.send({ t: 'leave' });
    if (this.active) this.end(null);
  }

  onMessage(m) {
    switch (m.t) {
      case 'created': this.emit('created', m.code); break;
      case 'error': this.emit('error', m.msg); break;
      case 'start':
        this.you = m.you;
        this.arena = m.arena;
        this.emit('status', 'Opponent found. Syncing…');
        if (this.you === 0) this.probe();
        break;
      case 'rp': this.send({ t: 'rq', c: m.c }); break;     // lag probe: echo it straight back
      case 'rq':
        this.rtts.push(performance.now() - m.c);
        if (this.rtts.length === NET.probes) {
          const sorted = this.rtts.slice().sort((a, b) => a - b);
          const rtt = sorted[sorted.length >> 1];
          const d = clamp(Math.ceil(rtt / 2 / (DT * 1000)) + 2, NET.minDelay, NET.maxDelay);
          this.send({ t: 'go', d });
          this.begin(d);
        }
        break;
      case 'go': this.begin(m.d); break;
      case 'in':
        if (this.active && Array.isArray(m.i)) this.inputs[1 - this.you].set(m.f, m.i);
        break;
      case 'hash':
        if (!this.active) break;
        if (this.hashes.has(m.f)) this.checkHash(m.f, m.h);
        else this.remoteHashes.set(m.f, m.h);
        break;
      case 'pong': this.ping = Math.round(performance.now() - m.c); break;
      case 'left': if (this.active) this.end('Your opponent left.'); else this.emit('error', 'Your opponent left.'); break;
    }
  }

  // Host measures the round trip to the other player a few times.
  probe() {
    this.rtts = [];
    for (let i = 0; i < NET.probes; i++)
      setTimeout(() => this.send({ t: 'rp', c: performance.now() }), i * 70);
  }

  begin(delay) {
    this.D = delay;
    this.slots = [new NetSlot(), new NetSlot()];
    this.inputs = [new Map(), new Map()];
    for (let f = 0; f < delay; f++) { this.inputs[0].set(f, EMPTY_PACK); this.inputs[1].set(f, EMPTY_PACK); }
    this.frame = 0;
    this.localNext = delay;
    this.acc = 0;
    this.stall = 0;
    this.localInput = new LocalInput(bindingsForP1, 0);
    this.hashes = new Map();
    this.remoteHashes = new Map();
    this.desync = false;
    Keys.tapped.clear();
    this.game.setMode('online', { slots: this.slots, me: this.you, arena: this.arena });
    this.active = true;
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
    this.send({ t: 'ping', c: performance.now() });
    this.emit('begin');
  }

  end(reason) {
    this.active = false;
    clearInterval(this.pingTimer);
    this.game.netStatus = '';
    this.emit('end', reason);
  }

  checkHash(f, remote) {
    if (this.hashes.get(f) !== remote) this.desync = true;
    this.hashes.delete(f);
    this.remoteHashes.delete(f);
  }

  // Called every animation frame with the real time that passed.
  tick(dt) {
    this.acc = Math.min(this.acc + dt, DT * 8);
    let stepped = false;
    while (this.acc >= DT) {
      // record + send my buttons for a frame a little in the future
      if (this.localNext <= this.frame + this.D) {
        const packed = packInput(this.localInput.sample());
        Keys.tapped.clear();
        this.inputs[this.you].set(this.localNext, packed);
        this.send({ t: 'in', f: this.localNext, i: packed });
        this.localNext++;
      }
      // advance only when both players' buttons for this frame are here
      const a = this.inputs[0].get(this.frame), b = this.inputs[1].get(this.frame);
      if (!a || !b) break;
      this.slots[0].feed(unpackInput(a));
      this.slots[1].feed(unpackInput(b));
      this.inputs[0].delete(this.frame);
      this.inputs[1].delete(this.frame);
      this.game.step();
      this.frame++;
      this.acc -= DT;
      stepped = true;
      if (this.frame % NET.hashEvery === 0) {
        const h = this.game.stateHash();
        this.hashes.set(this.frame, h);
        this.send({ t: 'hash', f: this.frame, h });
        if (this.remoteHashes.has(this.frame)) this.checkHash(this.frame, this.remoteHashes.get(this.frame));
      }
    }
    this.stall = stepped ? 0 : this.stall + dt;
    this.game.netStatus = `ping ${this.ping} ms · delay ${this.D}` +
      (this.stall > NET.stallWarn ? ' · waiting for opponent…' : '') +
      (this.desync ? ' · DESYNC' : '');
  }
}
