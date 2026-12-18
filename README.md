# Thornveil

A Silksong-inspired 1v1 needle duel in plain JavaScript + HTML5 Canvas (no build step).

- **Duel the bot**: fight the Duelist, an AI fencer (or the training dummy modes, T to cycle)
- **Two players, one keyboard**
- **Online rooms**: create a room, send the 4-letter code or link, fight

## Run it

```
npm install
npm start
```

Open http://localhost:8080. (Opening `index.html` directly also works, but without online play.)

## Controls (player 1)

| Key | Action |
|---|---|
| A / D, W / S | move, aim up / down |
| Space | jump (again in the air, off walls) |
| Left click | attack (W = up slash, S in air = diving pogo strike) |
| Left Shift | tap = dash, hold = sprint (attack while sprinting = lunge) |
| Right click | skill / tool: throw pin (W + it = silk whirl) |
| R | bind (heal, needs full silk) |
| F | harpoon |
| Tab / Esc | controls list / menu |

## How online works

`server/server.js` serves the game and runs rooms over WebSockets. It only relays each
player's button presses; both browsers simulate the same fight (deterministic fixed-step
lockstep with a small automatic input delay). The game state is fingerprinted every second
to detect any desync.

## Deploy (Render)

New → Web Service → connect this repo → Build command `npm install`, Start command `npm start`.

## Tuning

All game-feel numbers live in `TUNING` in `js/util.js`; bot difficulty in `BOT_TUNING` in `js/bot.js`.
