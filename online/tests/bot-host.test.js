import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';

const KEY = 'sk-ant-secret-key-123';
const WORDS = ['apple', 'banana', 'cherry', 'grape', 'lemon', 'mango'];

function fakeClaude({ fail = false } = {}) {
  const calls = [];
  return {
    calls,
    async draw(args) {
      calls.push(args);
      if (fail) throw new Error('bad key');
      args.onOp({ type: 'stroke', color: '#000000', size: 3, points: [[0.1, 0.1], [0.5, 0.5]] });
      return { notes: 'Added a stalk.', cost: 0.01 };
    },
    async guess() {
      return { guess: 'fish', cost: 0 };
    },
  };
}

async function setup(fake, { guests = 1, botHost = true } = {}) {
  const w = makeWorld({ claude: fake });
  await w.room.claim('ABCDE');
  const host = await w.connect('Host');
  const others = [];
  for (let i = 0; i < guests; i++) others.push(await w.connect(`Guest${i + 1}`));
  await host.send({ t: 'claude', on: true });
  await host.send({ t: 'start', settings: { rounds: 1, botHost } });
  return { w, host, others, everyone: [host, ...others] };
}

// Everything a player's browser was sent, as text.
const seen = (p) => JSON.stringify(p.ws.inbox);

test('InkyDinkyBot hosting: it draws, everyone guesses, nobody sees the word', async () => {
  const fake = fakeClaude();
  const { w, host, others, everyone } = await setup(fake);
  const s = host.state();
  assert.equal(s.phase, 'drawing');
  assert.equal(s.drawerId, 'bot');
  assert.equal(s.word, null);
  assert.equal(s.choices, null);
  assert.equal(s.aiDrawing, true);
  const word = w.room.game.word;
  const choices = w.room.game.choices;
  for (const p of everyone) {
    for (const c of choices) assert.ok(!seen(p).includes(`"${c}"`), `${p.ws.att.id} saw ${c}`);
  }

  // the host's browser lends its key; the word stays on the server
  const job = host.last('ai-draw');
  assert.equal(job.via, 'server');
  assert.equal(job.word, undefined);
  await host.send({ t: 'ai-run', turn: job.turn, key: KEY, model: 'claude-haiku-5-5', context: true });
  assert.equal(fake.calls[0].word, word);
  assert.ok(!seen(host).includes(`"${word}"`));

  // the host can guess like anyone else
  await host.send({ t: 'guess', text: word });
  assert.equal(host.state().players.find((p) => p.id === host.id).guessed, true);
  assert.ok(host.state().players.find((p) => p.id === host.id).score > 0);
  await others[0].send({ t: 'guess', text: word });
  // everyone got it, so the turn ends and InkyDinkyBot's note shows
  assert.equal(host.state().phase, 'reveal');
  assert.ok(others[0].all('ev').some((m) => m.ev.type === 'ainote'));
  assert.ok(!JSON.stringify(w.disk.saved).includes(KEY));
});

test('InkyDinkyBot hosting: a round is one drawing per player, and it gets no points', async () => {
  const fake = fakeClaude();
  const { w, host } = await setup(fake, { guests: 2 });
  let drawings = 0;
  while (w.room.game.phase !== 'gameover' && drawings < 10) {
    assert.equal(w.room.game.drawerId, 'bot');
    drawings++;
    await w.wait(61_000);
    await w.wait(11_000);
  }
  assert.equal(drawings, 3);
  const over = host.all('ev').find((m) => m.ev.type === 'gameover');
  assert.deepEqual(over.ev.ranking.map((p) => p.name).sort(), ['Guest1', 'Guest2', 'Host']);
});

test('InkyDinkyBot hosting works with just one person', async () => {
  const w = makeWorld({ claude: fakeClaude() });
  await w.room.claim('ABCDE');
  const host = await w.connect('Solo');
  await host.send({ t: 'claude', on: true });
  await host.send({ t: 'start', settings: { botHost: true } });
  assert.equal(host.state().phase, 'drawing');
  assert.equal(host.state().drawerId, 'bot');
});

test('without InkyDinkyBot turned on, the host can\'t make it host', async () => {
  const w = makeWorld({ claude: fakeClaude() });
  await w.room.claim('ABCDE');
  const host = await w.connect('Host');
  await w.connect('Guest');
  await host.send({ t: 'start', settings: { botHost: true } });
  assert.notEqual(host.state().drawerId, 'bot');
  assert.equal(host.state().settings.botHost, false);
});

test('if InkyDinkyBot can\'t draw, the word is skipped, and twice in a row ends the game', async () => {
  const fake = fakeClaude({ fail: true });
  const { w, host } = await setup(fake, { guests: 2 });
  let job = host.last('ai-draw');
  await host.send({ t: 'ai-run', turn: job.turn, key: KEY, model: 'claude-haiku-5-5' });
  assert.equal(host.state().phase, 'reveal');
  await w.wait(11_000);
  assert.equal(host.state().phase, 'drawing');
  job = host.last('ai-draw');
  await host.send({ t: 'ai-run', turn: job.turn, key: KEY, model: 'claude-haiku-5-5' });
  assert.equal(host.state().phase, 'gameover');
});

test('if the host leaves while InkyDinkyBot hosts, the game ends', async () => {
  const { host, others } = await setup(fakeClaude(), { guests: 2 });
  await host.leave();
  assert.equal(others[0].state().phase, 'gameover');
  assert.ok(others[0].all('note').some((m) => m.text.includes("can't carry on hosting")));
});

test('if the host turns InkyDinkyBot off mid-game, the game ends', async () => {
  const { host, others } = await setup(fakeClaude());
  await host.send({ t: 'claude', on: false });
  assert.equal(others[0].state().phase, 'gameover');
});

test('InkyDinkyBot hosting survives the room going to sleep', async () => {
  const fake = fakeClaude();
  const { w, host } = await setup(fake);
  const word = w.room.game.word;
  w.hibernate();
  assert.equal(w.room.game.settings.botHost, true);
  assert.equal(w.room.game.word, word);
  await w.wait(61_000);
  assert.equal(host.state().phase, 'reveal');
  assert.ok(WORDS.includes(host.state().word));
});
