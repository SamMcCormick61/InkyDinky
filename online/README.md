# InkyDinky on Cloudflare

The online version of InkyDinky, run by a Cloudflare Worker so players can join from any network.

**Play:** https://word-guesser.sammccormick1.workers.dev

The original peer-to-peer version in the repository root (GitHub Pages) is untouched and still works.

## How it works

- **The Worker** (`src/worker.js`) serves the web page from `public/` and handles two routes:
  - `POST /api/rooms` makes a room and returns its 5-letter code
  - `GET /api/rooms/CODE/ws` opens a WebSocket into that room
- **One Durable Object per room** (`src/room-do.js`, SQLite storage) runs the game. The rules live in
  `src/game.js` and `src/room.js`, which have no Cloudflare code in them, so the tests run them in Node.
- **The server holds the secrets.** Word choices go only to the drawer. The word goes only to the drawer,
  to players who have guessed it, and to everyone on the answer screen. Guesses are checked on the server.
- **Hibernating WebSockets.** Each socket remembers which player it is, so the room can sleep between moves
  and wake up without losing anyone. Keep-alive pings are answered without waking the room.
- **Alarms, not timers.** The room stores when the current phase ends and sets one alarm for the next thing
  due: picking a word for a slow drawer, a hint letter, the end of a turn, or the end of the answer screen.
  Browsers count down on their own from the time left.
- **Saving.** The room saves only when something happens that it couldn't work out again after a nap:
  a player joining or leaving, a turn starting, the word being picked, a right guess, the game ending.
  Strokes, chat, hint letters and the answer screen are never saved. The current drawing is kept in memory only.
- **Clean-up.** A week after the last save, if nobody is connected, the room deletes all its storage.
- **Claude** still runs in the host's browser with the host's own API key, which never reaches the server.
  When a drawer asks Claude to draw, the server sends the word to the host's browser only, and accepts
  Claude's strokes back from it. A Claude player joins with its own connection, like anyone else.
- **Logs:** Workers observability is on in `wrangler.toml` (Cloudflare dashboard > Workers > word-guesser > Logs).

The page files in `public/` started as a copy of the root version. `public/js/net.js` and `public/js/online.js`
now talk to the server, and `public/js/bot.js` joins over its own connection. The server reuses
`public/js/words.js`, `public/js/version.js` and the guess-matching helpers from `public/js/game.js`.

## Working on it

```sh
cd online
npm install
npm test                     # rules and room tests (Node 22)
npm run dev                  # local server at http://localhost:8787
npm run smoke -- http://localhost:8787   # play a short test game against it
```

## Deploying

`.github/workflows/online.yml` runs on every push to `main` that changes `online/`. It runs the tests,
deploys with `wrangler deploy`, then plays a short test game against the live server. Pull requests run
the tests only. It needs two repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Bump `VERSION` in `public/js/version.js` with each release.

## Free plan limits

Each room is one Durable Object with SQLite storage, which the free plan allows. Rooms sleep between moves,
save a handful of small rows per turn, and delete themselves a week after they're last used.
