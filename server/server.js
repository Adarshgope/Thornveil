// ---------------------------------------------------------------
// Thornveil room server.
//
// It does two small jobs:
//   1. serves the game files (index.html + js/) over HTTP
//   2. runs rooms over WebSockets: "create" gives a 4-letter code,
//      "join" puts a second player in, then it simply passes each
//      player's inputs to the other. It never runs the fight itself:
//      both browsers simulate the same duel from the same inputs.
//
// Run locally:   npm install   then   npm start   → http://localhost:8080
// ---------------------------------------------------------------

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT) || 8080;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

// Only the game itself is public (not the server code or anything else in the folder).
const isPublic = (p) => p === '/index.html' || /^\/js\/[a-z0-9_-]+\.js$/i.test(p);

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { p = ''; }
  if (p === '/') p = '/index.html';
  if (p === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (!isPublic(p)) { res.writeHead(404); return res.end('not found'); }
  fs.readFile(path.join(ROOT, p), (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------------- rooms ----------------
const rooms = new Map();                       // code -> { code, arena, players: [ws, ws] }
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I/O/0/1 mix-ups
const RELAY = new Set(['in', 'hash', 'rp', 'rq', 'go']);

function newCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  } while (rooms.has(code));
  return code;
}

const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };

function leave(ws) {
  const room = ws.room;
  if (!room) return;
  ws.room = null;
  for (const other of room.players) if (other !== ws) { other.room = null; send(other, { t: 'left' }); }
  rooms.delete(room.code);
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });

wss.on('connection', (ws) => {
  ws.room = null;
  ws.alive = true;
  ws.budget = 0;
  ws.on('pong', () => (ws.alive = true));

  ws.on('message', (raw) => {
    if (++ws.budget > 400) return;             // simple flood guard (resets every second)
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'create') {
      leave(ws);
      const room = { code: newCode(), arena: m.arena === 1 ? 1 : 0, players: [ws] };
      rooms.set(room.code, room);
      ws.room = room;
      send(ws, { t: 'created', code: room.code });
    } else if (m.t === 'join') {
      const room = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!room) return send(ws, { t: 'error', msg: 'No room with that code.' });
      if (room.players.length >= 2) return send(ws, { t: 'error', msg: 'That room is full.' });
      if (room.players[0] === ws) return;
      leave(ws);
      room.players.push(ws);
      ws.room = room;
      room.players.forEach((p, i) => send(p, { t: 'start', you: i, arena: room.arena }));
    } else if (m.t === 'ping') {
      send(ws, { t: 'pong', c: m.c });
    } else if (m.t === 'leave') {
      leave(ws);
    } else if (RELAY.has(m.t) && ws.room) {
      for (const other of ws.room.players) if (other !== ws) other.send(raw.toString());
    }
  });

  ws.on('close', () => leave(ws));
});

setInterval(() => { for (const ws of wss.clients) ws.budget = 0; }, 1000);
setInterval(() => {                            // drop connections that silently died
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, () => console.log(`Thornveil server on http://localhost:${PORT}`));
