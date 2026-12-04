// Plays a short game against a running server, to check a deploy worked.
//
//   node scripts/smoke.mjs https://word-guesser.lefthanddrill.workers.dev
//
// Makes a room, joins it as two players, starts a one-round game, picks a
// word, sends a stroke, checks the guesser can't see the word, guesses it,
// and checks the answer screen. Exits with an error if anything is wrong.

const base = process.argv[2] || 'http://localhost:8787';
const TIMEOUT = 15000;

function fail(text) {
  console.error(`✗ ${text}`);
  process.exit(1);
}

function step(text) {
  console.log(`✓ ${text}`);
}

class Player {
  constructor(name, code) {
    this.name = name;
    this.inbox = [];
    this.waiters = [];
    const url = new URL(`/api/rooms/${code}/ws`, base);
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (e) => {
      if (e.data === 'pong') return;
      const msg = JSON.parse(e.data);
      this.inbox.push(msg);
      for (const w of [...this.waiters]) w();
    });
  }

  opened() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error(`${this.name} couldn't connect`)), { once: true });
    });
  }

  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }

  get state() {
    return [...this.inbox].reverse().find((m) => m.t === 'state')?.state;
  }

  // Waits until test(this) is true.
  until(test, what) {
    return new Promise((resolve, reject) => {
      const check = () => {
        let ok = false;
        try {
          ok = test(this);
        } catch {
          ok = false;
        }
        if (ok) {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== check);
          resolve();
        }
      };
      const timer = setTimeout(() => reject(new Error(`${this.name}: timed out waiting for ${what}`)), TIMEOUT);
      this.waiters.push(check);
      check();
    });
  }
}

async function main() {
  console.log(`Playing a test game on ${base}`);

  const page = await fetch(base);
  if (!page.ok || !(await page.text()).includes('InkyDinky')) fail('the web page did not load');
  step('web page loads');

  const res = await fetch(new URL('/api/rooms', base), { method: 'POST' });
  const { code } = await res.json();
  if (!/^[A-Z]{5}$/.test(code || '')) fail('did not get a room code');
  step(`made room ${code}`);

  const host = new Player('Test host', code);
  const guest = new Player('Test guest', code);
  await Promise.all([host.opened(), guest.opened()]);
  host.send({ t: 'hello', name: 'Test host' });
  await host.until((p) => p.inbox.some((m) => m.t === 'welcome'), 'welcome');
  guest.send({ t: 'hello', name: 'Test guest' });
  await host.until((p) => p.state?.players.length === 2, 'both players in the lobby');
  step('two players joined');

  host.send({ t: 'start', settings: { rounds: 1, drawTime: 30 } });
  await host.until((p) => p.state?.phase === 'choosing', 'the first turn');
  const hostId = host.inbox.find((m) => m.t === 'welcome').id;
  const [drawer, guesser] = host.state.drawerId === hostId ? [host, guest] : [guest, host];
  await drawer.until((p) => p.state?.choices?.length === 3, 'word choices');
  if (guesser.state.choices) fail('the guesser was sent the word choices');
  step('game started; only the drawer got the choices');

  drawer.send({ t: 'choose', index: 0 });
  await drawer.until((p) => p.state?.phase === 'drawing' && p.state.word, 'the chosen word');
  const word = drawer.state.word;
  await guesser.until((p) => p.state?.phase === 'drawing', 'drawing to start');
  if (JSON.stringify(guesser.inbox).includes(`"${word}"`)) fail('the guesser was sent the word');
  step('drawer has the word; guesser does not');

  const op = { type: 'stroke', color: '#222222', size: 7, points: [[0.2, 0.2], [0.8, 0.8]] };
  drawer.send({ t: 'op', op });
  await guesser.until((p) => p.inbox.some((m) => m.t === 'op'), 'the stroke');
  step('stroke reached the guesser');

  guesser.send({ t: 'guess', text: word });
  await guesser.until((p) => p.state?.phase === 'reveal' && p.state.word === word, 'the answer screen');
  const me = guesser.state.players.find((p) => p.name === guesser.name);
  if (!(me.score > 0)) fail('the right guess scored no points');
  step(`guessed "${word}" for ${me.score} points; answer screen shown`);

  host.ws.close();
  guest.ws.close();
  console.log('Test game passed.');
  process.exit(0);
}

main().catch((err) => fail(err.message));
