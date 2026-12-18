import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './helpers.js';
import { WEEK } from '../src/room.js';

async function twoPlayers() {
  const w = makeWorld();
  assert.equal(await w.room.claim('ABCDE'), true);
  const sam = await w.connect('Sam');
  const alex = await w.connect('Alex');
  return { w, sam, alex };
}

test('a room must be made before anyone can join', async () => {
  const w = makeWorld();
  const p = await w.connect('Sam');
  assert.match(p.last('reject').reason, /Couldn't find that room/);
  assert.equal(p.ws.open, false);
});

test('a code can only be claimed once', async () => {
  const w = makeWorld();
  assert.equal(await w.room.claim('ABCDE'), true);
  assert.equal(await w.room.claim('ABCDE'), false);
});

test('first player is host; only the host starts; only the drawer gets the choices', async () => {
  const { sam, alex } = await twoPlayers();
  assert.equal(sam.last('welcome').hostId, sam.id);
  assert.equal(alex.state().players.length, 2);
  await alex.send({ t: 'start' });
  assert.equal(alex.state().phase, 'lobby');
  await sam.send({ t: 'start', settings: { rounds: 1, drawTime: 60 } });
  const drawer = sam.state().drawerId === sam.id ? sam : alex;
  const guesser = drawer === sam ? alex : sam;
  assert.equal(drawer.state().choices.length, 3);
  assert.equal(guesser.state().choices, null);
});

test('the word never reaches a guesser until they get it or the turn ends', async () => {
  const { sam, alex } = await twoPlayers();
  await sam.send({ t: 'start', settings: { rounds: 1, drawTime: 60 } });
  const drawer = sam.state().drawerId === sam.id ? sam : alex;
  const guesser = drawer === sam ? alex : sam;
  await drawer.send({ t: 'choose', index: 0 });
  const word = drawer.state().word;
  assert.ok(word);
  assert.equal(guesser.state().word, null);
  assert.ok(!JSON.stringify(guesser.ws.inbox).includes(`"${word}"`));
  // drawer can't give it away in chat
  await drawer.send({ t: 'guess', text: `it is ${word}` });
  assert.match(drawer.last('note').text, /Shh/);
  assert.ok(!JSON.stringify(guesser.ws.inbox).includes(word));
  // right guess ends the turn (only 1 guesser) and shows the word
  await guesser.send({ t: 'guess', text: word.toUpperCase() });
  assert.equal(guesser.state().phase, 'reveal');
  assert.equal(guesser.state().word, word);
  assert.ok(guesser.state().players.find((p) => p.id === guesser.id).score > 0);
});

test('only the drawer can draw, and late joiners get the picture', async () => {
  const { sam, alex, w } = await twoPlayers();
  await sam.send({ t: 'start' });
  const drawer = sam.state().drawerId === sam.id ? sam : alex;
  const guesser = drawer === sam ? alex : sam;
  await drawer.send({ t: 'choose', index: 1 });
  const op = { type: 'stroke', color: '#000', size: 3, points: [[0.1, 0.1], [0.2, 0.2]] };
  await guesser.send({ t: 'op', op });
  assert.equal(drawer.all('op').length, 0);
  await drawer.send({ t: 'op', op });
  assert.deepEqual(guesser.last('op').op, op);
  const kim = await w.connect('Kim');
  assert.deepEqual(kim.last('board').ops, [op]);
});

test('uses alarms: picks a word for a slow drawer, shows hints, ends the turn, moves on', async () => {
  const { w, sam } = await twoPlayers();
  await sam.send({ t: 'start', settings: { rounds: 1, drawTime: 40 } });
  assert.equal(sam.state().phase, 'choosing');
  assert.equal(w.disk.alarm, w.clock.t + 15000);
  await w.wait(15000);
  assert.equal(sam.state().phase, 'drawing');
  const start = w.clock.t;
  const hint0 = sam.state().hint;
  // nothing happens every second: the next alarm is the first hint (or the end)
  assert.ok(w.disk.alarm >= start + 20000);
  await w.wait(40000);
  assert.equal(sam.state().phase, 'reveal');
  assert.ok(sam.all('ev').some((m) => m.ev.type === 'reveal'));
  assert.ok(!/[a-z]/.test(hint0));
  await w.wait(10000);
  assert.equal(sam.state().phase, 'choosing');
  assert.equal(sam.state().round, 1);
});

test('hint letters appear at half time for long words', async () => {
  const w = makeWorld({ words: ['elephant', 'butterfly', 'crocodile', 'umbrella'] });
  await w.room.claim('ABCDE');
  const sam = await w.connect('Sam');
  await w.connect('Alex');
  await sam.send({ t: 'start', settings: { rounds: 1, drawTime: 60 } });
  const drawerIsSam = sam.state().drawerId === sam.id;
  const watcher = drawerIsSam ? [...w.sockets][1] : sam.ws;
  const hintOf = () => [...watcher.inbox].reverse().find((m) => m.t === 'state').state.hint;
  await w.wait(15000); // word picked automatically
  assert.ok(!/[a-z]/.test(hintOf()));
  await w.wait(30000);
  assert.equal((hintOf().match(/[a-z]/g) || []).length, 1);
  await w.wait(15000);
  assert.equal((hintOf().match(/[a-z]/g) || []).length, 2);
});

test('saves per turn, not per message, and survives hibernation', async () => {
  const { w, sam, alex } = await twoPlayers();
  await sam.send({ t: 'start', settings: { rounds: 2, drawTime: 60 } });
  const drawer = sam.state().drawerId === sam.id ? sam : alex;
  const guesser = drawer === sam ? alex : sam;
  await drawer.send({ t: 'choose', index: 0 });
  const word = drawer.state().word;
  const saves = w.disk.saves;
  for (let i = 0; i < 50; i++) {
    await drawer.send({ t: 'live', start: i === 0, color: '#000', size: 3, points: [[0.5, 0.5]] });
    await guesser.send({ t: 'guess', text: `nope${i}` });
  }
  assert.equal(w.disk.saves, saves, 'strokes and chat are not saved');

  // the room naps, then wakes for the next message
  w.hibernate();
  await guesser.send({ t: 'guess', text: word });
  assert.equal(guesser.state().phase, 'reveal');
  assert.ok(guesser.state().players.find((p) => p.id === guesser.id).score > 0);
  await w.wait(10000);
  assert.equal(sam.state().phase, 'choosing');
  assert.notEqual(sam.state().drawerId, drawer.id);
});

test('deletes the room a week after the game ends and everyone has gone', async () => {
  const { w, sam, alex } = await twoPlayers();
  await sam.send({ t: 'start', settings: { rounds: 1 } });
  await alex.leave(); // fewer than 2 players ends the game
  assert.equal(sam.state().phase, 'gameover');
  await sam.leave();
  assert.ok(w.disk.saved);
  assert.equal(w.disk.alarm, w.disk.saved.meta.lastActive + WEEK);
  await w.wait(WEEK);
  assert.equal(w.disk.deleted, 1);
  assert.equal(w.disk.saved, null);
  // the code is free again
  assert.equal(await w.room.claim('ABCDE'), true);
});

test('the host passes on when they leave', async () => {
  const { w, sam, alex } = await twoPlayers();
  await w.connect('Kim');
  await sam.leave();
  assert.equal(alex.state().hostId, alex.id);
});

test('only the host can turn Claude on or off', async () => {
  const { sam, alex } = await twoPlayers();
  await alex.send({ t: 'claude', on: true });
  assert.equal(alex.state().aiAvailable, false);
  await sam.send({ t: 'claude', on: true });
  assert.equal(alex.state().aiAvailable, true);
  await alex.send({ t: 'claude', on: false });
  assert.equal(alex.state().aiAvailable, true);
});

test('Claude drawing for a guest: word goes to the host only, strokes come back', async () => {
  const w = makeWorld();
  await w.room.claim('ABCDE');
  const host = await w.connect('Host');
  const a = await w.connect('A');
  const b = await w.connect('B');
  await host.send({ t: 'claude', on: true });
  await host.send({ t: 'start', settings: { rounds: 1 } });
  // skip to a turn where a guest draws
  const players = { [host.id]: host, [a.id]: a, [b.id]: b };
  let drawer = players[host.state().drawerId];
  while (drawer === host) {
    await host.send({ t: 'choose', index: 0 });
    const word = host.state().word;
    await a.send({ t: 'guess', text: word });
    await b.send({ t: 'guess', text: word });
    await w.wait(10000);
    drawer = players[host.state().drawerId];
  }
  const other = drawer === a ? b : a;
  await drawer.send({ t: 'choose', index: 0, ai: true });
  const job = host.last('ai-draw');
  assert.ok(job);
  assert.equal(job.word, drawer.state().word);
  assert.equal(other.all('ai-draw').length, 0);
  assert.equal(other.state().aiDrawing, true);
  // the drawer can't draw over Claude, but Claude's strokes go out
  const op = { type: 'stroke', color: '#000', size: 3, points: [[0.1, 0.1]] };
  await drawer.send({ t: 'op', op });
  assert.equal(other.all('op').length, 0);
  await other.send({ t: 'ai-op', turn: job.turn, op }); // not the host: ignored
  assert.equal(other.all('op').length, 0);
  await host.send({ t: 'ai-op', turn: job.turn, op });
  assert.deepEqual(other.last('op').op, op);
  // Claude's note shows when the turn ends
  await host.send({ t: 'ai-note', turn: job.turn, text: 'Added water.' });
  assert.equal(other.all('ev').some((m) => m.ev.type === 'ainote'), false);
  await w.wait(60000);
  assert.equal(other.all('ev').some((m) => m.ev.type === 'ainote'), true);
  assert.ok(host.all('ai-stop').length >= 1);
});

test('if Claude fails, the drawer gets the pen back', async () => {
  const w = makeWorld();
  await w.room.claim('ABCDE');
  const host = await w.connect('Host');
  const a = await w.connect('A');
  await host.send({ t: 'claude', on: true });
  await host.send({ t: 'start' });
  const drawer = host.state().drawerId === host.id ? host : a;
  await drawer.send({ t: 'choose', index: 0, ai: true });
  const job = host.last('ai-draw');
  await host.send({ t: 'ai-fail', turn: job.turn, why: 'out of credit' });
  assert.equal(drawer.state().aiDrawing, false);
  assert.match(a.last('note').text, /out of credit/);
});

test('a room holds up to 20 players', async () => {
  const w = makeWorld();
  await w.room.claim('ABCDE');
  for (let i = 1; i <= 20; i++) await w.connect(`P${i}`);
  assert.equal(w.room.game.players.length, 20);
  const late = await w.connect('P21');
  assert.match(late.last('reject').reason, /full/);
});

test('the host sets the pause between turns, and the room waits that long', async () => {
  const { w, sam, alex } = await twoPlayers();
  await sam.send({ t: 'start', settings: { rounds: 2, revealTime: 20 } });
  assert.equal(sam.state().settings.revealTime, 20);
  const drawer = sam.state().drawerId === sam.id ? sam : alex;
  const guesser = drawer === sam ? alex : sam;
  await drawer.send({ t: 'choose', index: 0 });
  await guesser.send({ t: 'guess', text: drawer.state().word });
  assert.equal(sam.state().phase, 'reveal');
  await w.wait(15000);
  assert.equal(sam.state().phase, 'reveal');
  await w.wait(5000);
  assert.equal(sam.state().phase, 'choosing');
});

test('a silly pause between turns is ignored', async () => {
  const { sam } = await twoPlayers();
  await sam.send({ t: 'start', settings: { revealTime: 9999 } });
  assert.equal(sam.state().settings.revealTime, 10);
});
