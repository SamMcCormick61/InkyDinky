// One InkyDinky room: the game rules, who is connected, and the drawing.
//
// This file has no Cloudflare APIs in it, so the tests can run it in Node.
// room-do.js wraps it in a Durable Object and passes in:
//   io:    sockets() -> [ws], attachment(ws), setAttachment(ws, data), send(ws, msg), close(ws)
//   store: save(data), setAlarm(ms), deleteAll()
//
// The server owns the one true copy of the game. Players send requests; the
// room checks them against the rules and tells everyone what happened. The
// word is only ever sent to the drawer, to players who have guessed it, and
// on the answer screen.
//
// InkyDinkyBot runs in the host's browser with the host's own API key. When a
// drawer asks for InkyDinkyBot, the room sends the word to the host's browser only,
// and accepts InkyDinkyBot's strokes back from it.
//
// If the host's browser can't reach Anthropic (a company firewall, say), it
// switches InkyDinkyBot to go "via the server": the room then keeps the word to
// itself, asks the host's browser for the key at the start of each drawing,
// calls InkyDinkyBot from here (claude.js), and sends the strokes to the host's
// browser to be drawn at hand speed. The key is used for that one call only
// and is never saved. A InkyDinkyBot player can have its guesses sent the same way.
//
// "InkyDinkyBot hosts" (a lobby option): InkyDinkyBot draws every turn and every
// person, the host too, guesses. The room picks the word for InkyDinkyBot and
// always uses the "via the server" route, so the word and the choices never
// reach any player's browser until the answer screen. The host's browser still
// lends its key for each drawing, so if the host leaves, the game ends.
//
// Saving: the room saves when something happens that it couldn't work out
// again after a nap: players joining or leaving, a turn starting, the word
// being picked, a right guess, the game ending. Strokes, chat, hints and the
// answer screen are never saved, so a turn costs a handful of writes at most.

import { Game, BOT_ID } from './game.js';
import * as realClaude from './claude.js';
import { WORDS } from '../public/js/words.js';
import { VERSION } from '../public/js/version.js';

export const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_OPS = 5000;

export class Room {
  constructor({ io, store, now = Date.now, random = Math.random, words = WORDS, claude = realClaude }) {
    this.io = io;
    this.claude = claude;
    this.aiRun = null;      // InkyDinkyBot drawing from this server: { turn, ctrl }
    this.guessing = new Set(); // InkyDinkyBot players with a guess on its way
    this.store = store;
    this.now = now;
    this.random = random;
    this.words = words;
    this.ops = [];          // the current drawing (kept in memory only)
    this.aiNotes = null;    // InkyDinkyBot's note for the current turn (memory only)
    this.botFails = 0;      // drawings in a row InkyDinkyBot couldn't do while hosting
    this.dirty = false;
    this.alarmAt = null;
    this.reset();
  }

  reset() {
    this.meta = { code: null, claimed: false, lastActive: 0, hostId: null, aiOn: false, aiVia: 'direct', turnNo: 0, aiTurn: null };
    this.setGame(new Game({ words: this.words, random: this.random, now: this.now }));
  }

  setGame(game) {
    this.game = game;
    game.on((ev) => this.onGameEvent(ev));
  }

  // Restores a saved room (called when the Durable Object wakes up).
  load(saved) {
    if (!saved) return;
    this.meta = { ...this.meta, ...saved.meta };
    this.setGame(Game.restore(saved.game, { words: this.words, random: this.random, now: this.now }));
  }

  serialize() {
    return { meta: this.meta, game: this.game.toJSON() };
  }

  // ----- creating the room -----

  // Reserves this room for a new game. False if it's already in use.
  async claim(code) {
    if (this.meta.claimed) return false;
    this.meta.code = code;
    this.meta.claimed = true;
    this.dirty = true;
    await this.flush();
    return true;
  }

  // ----- sockets -----

  playerSockets() {
    const out = [];
    for (const ws of this.io.sockets()) {
      const id = this.io.attachment(ws)?.id;
      if (id) out.push([ws, id]);
    }
    return out;
  }

  hostSocket() {
    return this.playerSockets().find(([, id]) => id === this.meta.hostId)?.[0] ?? null;
  }

  async message(ws, text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const job = this.handle(ws, msg);
    await this.flush();
    // A call to InkyDinkyBot keeps going after the message is handled.
    if (job) {
      await job;
      await this.flush();
    }
  }

  handle(ws, msg) {
    const g = this.game;
    const id = this.io.attachment(ws)?.id;

    if (msg.t === 'hello') {
      if (id) return;
      if (!this.meta.claimed) return this.reject(ws, "Couldn't find that room. Check the code, or ask the host for a new link.");
      try {
        const player = g.addPlayer(msg.name, { isAI: Boolean(msg.isAI) });
        this.io.setAttachment(ws, { id: player.id });
        if (!player.isAI && !g.player(this.meta.hostId)) this.meta.hostId = player.id;
        this.send(ws, { t: 'welcome', id: player.id, hostId: this.meta.hostId, code: this.meta.code, version: VERSION });
        this.send(ws, { t: 'board', ops: this.ops });
        this.broadcast({ t: 'note', text: `${player.name} joined.` }, ws);
        this.syncAll();
      } catch (err) {
        this.reject(ws, err.message);
      }
      return;
    }
    if (!id || !g.player(id)) return;
    const isDrawer = id === g.drawerId;
    const isHost = id === this.meta.hostId;
    const ai = this.meta.aiTurn;
    const aiNow = Boolean(ai && ai.turn === this.meta.turnNo && g.phase === 'drawing');

    switch (msg.t) {
      case 'start':
        if (!isHost || !(g.phase === 'lobby' || g.phase === 'gameover')) return;
        try {
          const settings = pickSettings(msg.settings);
          settings.botHost = Boolean(msg.settings?.botHost && this.meta.aiOn && this.hostSocket());
          this.botFails = 0;
          g.start(settings);
        } catch (err) {
          this.send(ws, { t: 'note', text: err.message });
        }
        break;
      case 'choose':
        if (isDrawer && g.phase === 'choosing') {
          const index = Number(msg.index);
          if (!Number.isInteger(index) || !g.choices[index]) return;
          this.wantsAi = Boolean(msg.ai && this.meta.aiOn && this.hostSocket());
          g.chooseWord(index);
        }
        break;
      case 'guess': {
        const result = g.guess(id, msg.text);
        if (result.kind === 'hidden') this.send(ws, { t: 'note', text: "Shh, don't give the word away!" });
        break;
      }
      case 'live':
        if (isDrawer && g.phase === 'drawing' && !aiNow) this.broadcast(cleanLive(msg), ws);
        break;
      case 'op':
        if (isDrawer && g.phase === 'drawing' && msg.op && !aiNow) this.addOp(msg.op, ws);
        break;
      case 'undo':
        if (isDrawer && g.phase === 'drawing' && this.ops.length && !aiNow) {
          this.ops.pop();
          this.broadcast({ t: 'undo' }, ws);
        }
        break;

      // ----- from InkyDinkyBot, running in the host's browser -----
      case 'claude':
        if (!isHost) return;
        this.meta.aiOn = Boolean(msg.on);
        this.meta.aiVia = msg.via === 'server' ? 'server' : 'direct';
        if (!this.meta.aiOn) {
          this.stopAi(true);
          if (this.botHosting()) this.botGone('the host turned InkyDinkyBot off');
        }
        this.dirty = true;
        this.syncAll();
        break;
      case 'ai-live':
        if (isHost && aiNow && msg.turn === ai.turn) this.broadcast(cleanLive(msg));
        break;
      case 'ai-op':
        if (isHost && aiNow && msg.turn === ai.turn && msg.op) this.addOp(msg.op, null);
        break;
      case 'ai-note':
        if (isHost && ai && msg.turn === ai.turn) {
          this.aiNotes = String(msg.text || '').slice(0, 400);
          // The turn may already be over if everyone guessed quickly.
          if (g.phase === 'reveal' || g.phase === 'gameover') this.shareNote();
        }
        break;
      case 'ai-fail':
        if (isHost && aiNow && msg.turn === ai.turn) this.aiFailed(String(msg.why || 'something went wrong').slice(0, 200));
        break;

      // ----- InkyDinkyBot via the server, for hosts who can't reach Anthropic -----
      case 'ai-run':
        if (isHost && aiNow && msg.turn === ai.turn && !this.aiRun) return this.runAi(ws, msg);
        break;
      case 'ai-guess':
        if (g.player(id).isAI) return this.runGuess(ws, id, msg);
        break;
    }
    return null;
  }

  // InkyDinkyBot draws the word from here; the host's browser plays the strokes.
  async runAi(hostWs, msg) {
    const g = this.game;
    const turn = this.meta.turnNo;
    const ctrl = new AbortController();
    const run = { turn, ctrl };
    this.aiRun = run;
    const live = () => this.aiRun === run && this.meta.turnNo === turn;
    try {
      const result = await this.claude.draw({
        key: msg.key,
        model: msg.model,
        word: g.word,
        context: msg.context,
        signal: ctrl.signal,
        onOp: (op) => {
          if (live() && g.phase === 'drawing') this.send(hostWs, { t: 'ai-pen', turn, op });
        },
      });
      if (!live()) return;
      this.botFails = 0;
      this.send(hostWs, { t: 'ai-done', turn, cost: result.cost || 0 });
      if (result.notes && this.meta.aiTurn?.turn === turn) {
        this.aiNotes = String(result.notes).slice(0, 400);
        // The turn may already be over if everyone guessed quickly.
        if (g.phase === 'reveal' || g.phase === 'gameover') this.shareNote();
      }
    } catch (err) {
      if (ctrl.signal.aborted || !live() || g.phase !== 'drawing') return;
      this.aiFailed(err.message);
    } finally {
      if (this.aiRun === run) this.aiRun = null;
    }
  }

  // A InkyDinkyBot player's guess, for hosts who can't reach Anthropic.
  async runGuess(ws, playerId, msg) {
    const id = msg.id;
    if (this.guessing.has(playerId) || this.game.phase !== 'drawing') {
      return this.send(ws, { t: 'ai-guess-result', id, error: 'Not now.' });
    }
    this.guessing.add(playerId);
    try {
      const { guess, cost } = await this.claude.guess({ key: msg.key, model: msg.model, image: msg.image, avoid: msg.avoid });
      this.send(ws, { t: 'ai-guess-result', id, guess, cost });
    } catch (err) {
      this.send(ws, { t: 'ai-guess-result', id, error: err.message });
    } finally {
      this.guessing.delete(playerId);
    }
  }

  addOp(op, from) {
    if (this.ops.length >= MAX_OPS) return;
    this.ops.push(op);
    this.broadcast({ t: 'op', op }, from);
  }

  reject(ws, reason) {
    this.send(ws, { t: 'reject', reason });
    this.io.close(ws);
  }

  async closed(ws) {
    const id = this.io.attachment(ws)?.id;
    this.io.setAttachment(ws, { id: null });
    if (!id) return;
    const g = this.game;
    const player = g.player(id);
    if (!player) return;
    this.broadcast({ t: 'note', text: `${player.name} left.` });
    if (id === this.meta.hostId) {
      // InkyDinkyBot ran in the host's browser, so it goes with them.
      this.meta.hostId = g.players.find((p) => p.id !== id && !p.isAI)?.id ?? null;
      if (this.meta.aiOn) {
        this.meta.aiOn = false;
        if (this.botHosting()) this.botGone('the host left, and InkyDinkyBot was using their key');
        else if (this.meta.aiTurn) this.aiFailed('the host left');
      }
      const next = g.player(this.meta.hostId);
      if (next) this.broadcast({ t: 'note', text: `${next.name} is the host now.` });
    }
    const wasDrawer = id === g.drawerId;
    g.removePlayer(id);
    if (wasDrawer) this.ops = [];
    this.dirty = true;
    this.syncAll();
    await this.flush();
  }

  // ----- alarms -----

  async alarm() {
    this.alarmAt = null;
    this.game.advance();
    if (this.game.dueAt() == null && this.now() >= this.meta.lastActive + WEEK) {
      if (this.playerSockets().length === 0) {
        // A finished or abandoned game: forget it, so the free storage stays empty.
        await this.store.deleteAll();
        this.reset();
        return;
      }
      this.dirty = true; // people are still here, so check again in a week
    }
    await this.flush();
  }

  // Saves if anything important changed, and makes sure the alarm is set
  // for the next thing the room has to do on its own.
  async flush() {
    if (!this.meta.claimed) return;
    if (this.dirty) {
      this.dirty = false;
      this.meta.lastActive = this.now();
      await this.store.save(this.serialize());
    }
    const due = this.game.dueAt() ?? this.meta.lastActive + WEEK;
    if (due !== this.alarmAt) {
      this.alarmAt = due;
      await this.store.setAlarm(due);
    }
  }

  // ----- game events out -----

  onGameEvent(ev) {
    switch (ev.type) {
      case 'players':
        this.dirty = true;
        break;
      case 'start':
        this.dirty = true;
        this.broadcast({ t: 'ev', ev: { type: 'start' } });
        if (this.game.settings.botHost) {
          this.broadcast({ t: 'note', text: '🤖 InkyDinkyBot is hosting: it picks and draws every word, and everyone guesses.' });
        }
        break;
      case 'turn':
        this.dirty = true;
        this.meta.turnNo++;
        this.wantsAi = false;
        this.stopAi(true);
        this.ops = [];
        this.broadcast({ t: 'board', ops: [] });
        this.broadcast({ t: 'ev', ev: { type: 'turn', drawerId: ev.drawerId, round: ev.round } });
        // InkyDinkyBot picks its word straight away, so skip the "choosing" state.
        if (ev.drawerId === BOT_ID) return;
        break;
      case 'drawing':
        this.dirty = true;
        this.broadcast({ t: 'ev', ev: { type: 'drawing', drawerId: ev.drawerId } });
        if (this.wantsAi || ev.drawerId === BOT_ID) this.startAi();
        this.wantsAi = false;
        break;
      case 'chat':
        this.broadcast({ t: 'ev', ev: { type: 'chat', playerId: ev.playerId, text: ev.text } });
        break;
      case 'close':
        // Only the person who guessed needs to know they were close.
        this.sendTo(ev.playerId, { t: 'ev', ev: { type: 'close', text: ev.text } });
        break;
      case 'correct':
        this.dirty = true;
        this.broadcast({ t: 'ev', ev: { type: 'correct', playerId: ev.playerId, points: ev.points } });
        break;
      case 'reveal':
        this.broadcast({ t: 'ev', ev: { type: 'reveal', word: ev.word, reason: ev.reason, points: ev.points } });
        this.stopAi(false); // after the reveal, so InkyDinkyBot's note shows on it
        break;
      case 'gameover':
        this.dirty = true;
        this.stopAi(false);
        this.broadcast({ t: 'ev', ev: { type: 'gameover', ranking: ev.ranking.map(({ id, name, score }) => ({ id, name, score })) } });
        break;
    }
    if (ev.type !== 'players') this.syncAll();
  }

  // ----- InkyDinkyBot drawing for a player -----

  botHosting() {
    const g = this.game;
    return Boolean(g.settings.botHost && g.phase !== 'lobby' && g.phase !== 'gameover');
  }

  startAi() {
    const g = this.game;
    const hostWs = this.hostSocket();
    const botHost = g.drawerId === BOT_ID;
    if (!hostWs || (botHost && !this.meta.aiOn)) {
      if (botHost) this.botGone('InkyDinkyBot is turned off');
      return;
    }
    this.meta.aiTurn = { turn: this.meta.turnNo, drawerId: g.drawerId };
    this.aiNotes = null;
    const drawer = g.player(g.drawerId);
    if (!botHost) this.broadcast({ t: 'note', text: drawer?.isAI ? '🤖 InkyDinkyBot is drawing.' : `🤖 InkyDinkyBot is drawing for ${drawer?.name ?? 'the drawer'}.` });
    if (this.meta.aiVia === 'server' || botHost) {
      // The host's browser only sends its key; the word stays here.
      this.send(hostWs, { t: 'ai-draw', turn: this.meta.turnNo, via: 'server' });
    } else {
      this.send(hostWs, { t: 'ai-draw', turn: this.meta.turnNo, word: g.word });
    }
  }

  aiFailed(why) {
    const ai = this.meta.aiTurn;
    if (!ai) return;
    const hostWs = this.hostSocket();
    if (hostWs) this.send(hostWs, { t: 'ai-stop', turn: ai.turn, abort: true });
    this.aiRun?.ctrl.abort();
    this.aiRun = null;
    this.meta.aiTurn = null;
    this.dirty = true;
    if (ai.drawerId === BOT_ID) {
      // Nobody else can draw, so skip the word. Two misses in a row (a bad
      // key, say) and the game stops rather than skipping every word.
      this.botFails++;
      if (this.botFails >= 2) return this.botGone(why);
      this.broadcast({ t: 'note', text: `🤖 InkyDinkyBot couldn't draw this one (${why}). On to the next word.` });
      this.game.endTurn('bot-failed');
      return;
    }
    const name = this.game.player(ai.drawerId)?.name ?? 'the drawer';
    this.broadcast({ t: 'note', text: `🤖 InkyDinkyBot couldn't draw this one (${why}). Over to you, ${name}!` });
    this.syncAll();
  }

  // InkyDinkyBot can't host any more, so the game ends.
  botGone(why) {
    if (!this.botHosting()) return;
    this.stopAi(true);
    this.broadcast({ t: 'note', text: `🤖 InkyDinkyBot can't carry on hosting (${why}), so the game is over.` });
    this.game.finish();
  }

  // Tells the host's browser to stop the pen. abortRequest also cancels the
  // request to InkyDinkyBot; otherwise it carries on so InkyDinkyBot's note can still
  // arrive for the answer screen.
  stopAi(abortRequest) {
    const ai = this.meta.aiTurn;
    if (!ai) return;
    const hostWs = this.hostSocket();
    if (hostWs) this.send(hostWs, { t: 'ai-stop', turn: ai.turn, abort: abortRequest });
    if (abortRequest) {
      this.aiRun?.ctrl.abort();
      this.aiRun = null;
      this.meta.aiTurn = null;
      this.aiNotes = null;
    } else {
      this.shareNote();
    }
  }

  shareNote() {
    const ai = this.meta.aiTurn;
    if (!ai || !this.aiNotes || ai.shared) return;
    ai.shared = true;
    this.broadcast({ t: 'ev', ev: { type: 'ainote', drawerId: ai.drawerId, text: this.aiNotes } });
  }

  // ----- sending -----

  syncAll() {
    const g = this.game;
    for (const [ws, id] of this.playerSockets()) {
      this.send(ws, {
        t: 'state',
        state: {
          ...g.snapshot(id),
          hostId: this.meta.hostId,
          settings: g.settings,
          aiAvailable: Boolean(this.meta.aiOn && this.hostSocket()),
          aiDrawing: Boolean(this.meta.aiTurn && this.meta.aiTurn.turn === this.meta.turnNo && g.phase === 'drawing'),
        },
      });
    }
  }

  send(ws, msg) {
    this.io.send(ws, msg);
  }

  broadcast(msg, except = null) {
    for (const [ws] of this.playerSockets()) if (ws !== except) this.send(ws, msg);
  }

  sendTo(playerId, msg) {
    for (const [ws, id] of this.playerSockets()) if (id === playerId) this.send(ws, msg);
  }
}

// Only pass on the fields a live stroke needs.
function cleanLive(msg) {
  const out = { t: 'live', points: Array.isArray(msg.points) ? msg.points.slice(0, 500) : [] };
  if (msg.start) Object.assign(out, { start: true, color: msg.color, size: msg.size });
  return out;
}

function pickSettings(s = {}) {
  const out = {};
  const rounds = Number(s.rounds);
  const drawTime = Number(s.drawTime);
  if (rounds >= 1 && rounds <= 10) out.rounds = Math.round(rounds);
  if (drawTime >= 20 && drawTime <= 240) out.drawTime = Math.round(drawTime);
  const revealTime = Number(s.revealTime);
  if (revealTime >= 3 && revealTime <= 60) out.revealTime = Math.round(revealTime);
  return out;
}
