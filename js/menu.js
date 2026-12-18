// ---------------------------------------------------------------
// The start menu: bot duel, local two-player, and online rooms.
// Opening the page with ?room=CODE joins that room straight away,
// so a host can just send their friend the link.
// ---------------------------------------------------------------

class Menu {
  constructor(game, net) {
    this.game = game;
    this.net = net;
    this.el = document.getElementById('menu');
    this.statusEl = document.getElementById('status');
    this.codeEl = document.getElementById('code');
    this.arena = CONFIG.startArena;
    this.open = true;
    this.waiting = false;   // created a room, waiting for someone to join
    const $ = (id) => document.getElementById(id);

    $('btnBot').onclick = () => this.startOffline('bot');
    $('btnLocal').onclick = () => this.startOffline('local2');
    $('btnCreate').onclick = () => this.create();
    $('btnJoin').onclick = () => this.join(this.codeEl.value);
    this.codeEl.onkeydown = (e) => { if (e.key === 'Enter') this.join(this.codeEl.value); };
    for (const i of [0, 1]) $('arena' + i).onclick = () => this.setArena(i);

    if (!net.available) {
      for (const id of ['btnCreate', 'btnJoin']) $(id).disabled = true;
      this.codeEl.disabled = true;
      this.status('Online play needs the game server running.<br>In Terminal: <i>npm start</i>, then open <i>http://localhost:8080</i>');
    }

    net.on.created = (code) => {
      const link = `${location.origin}${location.pathname}?room=${code}`;
      this.status(`Room code: <b>${code}</b><br>Send your friend the code or this link:<br><a href="${link}" target="_blank">${link}</a><br>Waiting for them to join…`);
    };
    net.on.status = (msg) => this.status(msg);
    net.on.error = (msg) => { this.waiting = false; this.status(`<span class="err">${msg}</span>`); };
    net.on.begin = () => { this.waiting = false; this.hide(); };
    net.on.end = (reason) => { this.show(); this.status(reason ? `<span class="err">${reason}</span>` : ''); };

    addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') return;
      if (this.net.active) { this.net.leave(); return; }     // leave the online match
      if (this.open && this.started && !this.waiting) this.hide();
      else this.show();
    });

    const room = new URLSearchParams(location.search).get('room');
    if (room && net.available) { this.codeEl.value = room.toUpperCase(); this.join(room); }
  }

  status(html) { this.statusEl.innerHTML = html; }
  show() { this.open = true; this.el.classList.remove('hidden'); }
  hide() { this.open = false; this.el.classList.add('hidden'); Keys.held.clear(); Keys.tapped.clear(); }

  setArena(i) {
    this.arena = i;
    document.getElementById('arena0').classList.toggle('on', i === 0);
    document.getElementById('arena1').classList.toggle('on', i === 1);
  }

  startOffline(mode) {
    if (this.waiting) { this.net.leave(); this.waiting = false; }
    this.game.setMode(mode, { arena: this.arena });
    this.started = true;
    this.status('');
    this.hide();
  }

  async create() {
    try {
      this.waiting = true;
      this.status('Creating room…');
      await this.net.create(this.arena);
    } catch (err) { this.waiting = false; this.status(`<span class="err">${err.message}</span>`); }
  }

  async join(code) {
    code = String(code || '').trim().toUpperCase();
    if (code.length !== 4) return this.status('<span class="err">Enter the 4-letter room code.</span>');
    try {
      this.status('Joining…');
      await this.net.join(code);
    } catch (err) { this.status(`<span class="err">${err.message}</span>`); }
  }
}
