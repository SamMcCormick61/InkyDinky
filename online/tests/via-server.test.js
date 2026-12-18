import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';
import * as claude from '../src/claude.js';

const KEY = 'sk-ant-secret-key-123';

// A pretend claude.js that records what it was asked.
function fakeClaude() {
  const calls = [];
  return {
    calls,
    async draw(args) {
      calls.push({ kind: 'draw', ...args });
      args.onOp({ type: 'stroke', color: '#000000', size: 3, points: [[0.1, 0.1], [0.5, 0.5]] });
      return { notes: 'Added water.', cost: 0.01 };
    },
    async guess(args) {
      calls.push({ kind: 'guess', ...args });
      return { guess: 'fish', cost: 0.002 };
    },
  };
}

async function setup(fake) {
  const w = makeWorld({ claude: fake });
  await w.room.claim('ABCDE');
  const host = await w.connect('Host');
  const guest = await w.connect('Guest');
  await host.send({ t: 'claude', on: true, via: 'server' });
  await host.send({ t: 'start', settings: { rounds: 1 } });
  const drawer = host.state().drawerId === host.id ? host : guest;
  return { w, host, guest, drawer, other: drawer === host ? guest : host };
}

test('via the server, the host browser is never sent the word', async () => {
  const fake = fakeClaude();
  const { w, host, guest } = await setup(fake);
  // make sure the guest is drawing
  if (host.state().drawerId === host.id) {
    await host.send({ t: 'choose', index: 0 });
    await guest.send({ t: 'guess', text: host.state().word });
    await w.wait(10000);
  }
  assert.equal(host.state().drawerId, guest.id);
  const before = host.ws.inbox.length;
  await guest.send({ t: 'choose', index: 0, ai: true });
  const word = guest.state().word;
  const job = host.last('ai-draw');
  assert.equal(job.via, 'server');
  assert.equal(job.word, undefined);
  assert.ok(!JSON.stringify(host.ws.inbox.slice(before)).includes(`"${word}"`));

  // the host browser sends its key; the server calls Claude with the word
  await host.send({ t: 'ai-run', turn: job.turn, ...{ key: KEY, model: 'claude-haiku-5-5', context: true } });
  assert.equal(fake.calls[0].word, word);
  assert.equal(fake.calls[0].key, KEY);
  assert.equal(host.last('ai-pen').op.type, 'stroke');
  assert.equal(host.last('ai-done').cost, 0.01);
  // the key is never stored or sent to anyone
  assert.ok(!JSON.stringify(w.disk.saved).includes(KEY));
  assert.ok(!JSON.stringify(guest.ws.inbox).includes(KEY));
  // the note shows at the end of the turn
  await w.wait(60000);
  assert.ok(guest.all('ev').some((m) => m.ev.type === 'ainote' && m.ev.text === 'Added water.'));
});

test('only the host can run Claude, once per turn', async () => {
  const fake = fakeClaude();
  const { drawer, host, other } = await setup(fake);
  await drawer.send({ t: 'choose', index: 0, ai: true });
  const job = host.last('ai-draw');
  if (other !== host) await other.send({ t: 'ai-run', turn: job.turn, key: KEY, model: 'claude-haiku-5-5' });
  assert.equal(fake.calls.length, 0);
  await host.send({ t: 'ai-run', turn: job.turn, key: KEY, model: 'claude-haiku-5-5' });
  assert.equal(fake.calls.length, 1);
});

test('if Claude fails on the server, the drawer gets the pen back', async () => {
  const fake = fakeClaude();
  fake.draw = async () => { throw new Error("That API key didn't work. Check it and try again."); };
  const { drawer, host } = await setup(fake);
  await drawer.send({ t: 'choose', index: 0, ai: true });
  await host.send({ t: 'ai-run', turn: host.last('ai-draw').turn, key: KEY, model: 'claude-haiku-5-5' });
  assert.equal(drawer.state().aiDrawing, false);
  assert.match(drawer.last('note').text, /API key/);
});

test('a Claude player can guess via the server', async () => {
  const fake = fakeClaude();
  const w = makeWorld({ claude: fake });
  await w.room.claim('ABCDE');
  const host = await w.connect('Host');
  const bot = await w.connect('Claude', { isAI: true });
  const human = await w.connect('Guest');
  await human.send({ t: 'ai-guess', id: 1, key: KEY, model: 'claude-haiku-5-5', image: 'AAAA' });
  assert.equal(human.all('ai-guess-result').length, 0, 'only Claude players can ask');
  await host.send({ t: 'start', settings: { rounds: 1 } });
  await w.wait(15000); // word picked automatically
  await bot.send({ t: 'ai-guess', id: 7, key: KEY, model: 'claude-haiku-5-5', image: 'AAAA', avoid: ['cat'] });
  assert.deepEqual(bot.last('ai-guess-result'), { t: 'ai-guess-result', id: 7, guess: 'fish', cost: 0.002 });
  assert.deepEqual(fake.calls[0].avoid, ['cat']);
});

// ----- claude.js against a pretend Anthropic API -----

function sse(text) {
  const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  return ev('message_start', { message: { model: 'claude-haiku-5-5', usage: { input_tokens: 100, output_tokens: 1 } } })
    + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(0, 10) } })
    + ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(10) } })
    + ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 200 } })
    + ev('message_stop', {});
}

function streamOf(text) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
      c.close();
    },
  });
}

test('claude.draw streams strokes and the note, using the game prompt', async () => {
  let sent;
  const fetchFn = async (url, init) => {
    sent = { url, init };
    return new Response(streamOf(sse('stroke black 2 10,10 50,50\nfill red 20,20\nnote Bubbles mean water.\n')), { status: 200 });
  };
  const ops = [];
  const r = await claude.draw({ key: KEY, model: 'claude-haiku-5-5', word: 'fish', context: true, onOp: (o) => ops.push(o), fetchFn });
  assert.equal(ops.length, 2);
  assert.equal(r.notes, 'Bubbles mean water.');
  assert.ok(r.cost > 0);
  assert.equal(sent.init.headers['x-api-key'], KEY);
  const body = JSON.parse(sent.init.body);
  assert.equal(body.stream, true);
  assert.match(body.messages[0].content, /Draw: fish/);
});

test('claude.js refuses unknown models and gives friendly errors without the key', async () => {
  await assert.rejects(claude.draw({ key: KEY, model: 'gpt-4', word: 'x', fetchFn: async () => { throw new Error('no'); } }), /Unknown AI level/);
  const fetchFn = async () => new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 });
  await assert.rejects(claude.guess({ key: KEY, model: 'claude-haiku-5-5', image: 'AAAA', fetchFn }), (err) => {
    assert.match(err.message, /API key didn't work/);
    assert.ok(!err.message.includes(KEY));
    return true;
  });
  await assert.rejects(claude.guess({ key: KEY, model: 'claude-haiku-5-5', image: 'AAAA', fetchFn: async () => { throw new TypeError('fetch failed'); } }), /game server couldn't reach InkyDinkyBot/);
});
