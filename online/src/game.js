// InkyDinky rules for the server.
//
// The same rules as public/js/game.js, but driven by clock times instead of a
// tick every second, so the room can sleep between moves. Each phase stores
// when it ends (`endsAt`, in ms). The room asks `dueAt()` when it next needs to
// wake up, sets a Durable Object alarm for then, and calls `advance()` when the
// alarm fires.
//
// Everything is plain data so the whole game can be saved and restored
// (toJSON / Game.restore) when the room wakes from hibernation.

import { normalise, levenshtein, DEFAULT_SETTINGS } from '../public/js/game.js';

export { normalise, levenshtein };

export const SETTINGS = {
  ...DEFAULT_SETTINGS,
  chooseTime: 15, // seconds the drawer has to pick a word before one is picked for them
  botHost: false, // InkyDinkyBot draws every turn and every person guesses
};

// The drawer id used when InkyDinkyBot hosts. It isn't a player: it has no
// score and never guesses.
export const BOT_ID = 'bot';

const SAVED_FIELDS = [
  'settings', 'players', 'phase', 'round', 'turnIndex', 'drawerId', 'choices', 'word',
  'endsAt', 'drawStart', 'guessed', 'revealed', 'turnPoints', 'usedWords', 'nextId',
];

export class Game {
  constructor({ words, settings = {}, random = Math.random, now = Date.now } = {}) {
    if (!words || words.length === 0) throw new Error('Game needs a word list');
    this.words = words;
    this.random = random;
    this.now = now;
    this.listeners = new Set();
    this.settings = { ...SETTINGS, ...settings };
    this.players = [];
    this.phase = 'lobby'; // lobby | choosing | drawing | reveal | gameover
    this.round = 0;
    this.turnIndex = -1;
    this.drawerId = null;
    this.choices = [];
    this.word = null;
    this.endsAt = 0;
    this.drawStart = 0;
    this.guessed = [];
    this.revealed = [];
    this.turnPoints = {};
    this.usedWords = [];
    this.nextId = 1;
  }

  static restore(data, opts) {
    const g = new Game(opts);
    for (const k of SAVED_FIELDS) if (data[k] !== undefined) g[k] = data[k];
    return g;
  }

  toJSON() {
    const out = {};
    for (const k of SAVED_FIELDS) out[k] = this[k];
    return out;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(type, data = {}) {
    for (const fn of this.listeners) fn({ type, ...data });
  }

  // ----- players -----

  addPlayer(name, { isAI = false } = {}) {
    const clean = String(name || '').trim().slice(0, 20);
    if (!clean) throw new Error('Player needs a name');
    if (this.players.length >= this.settings.maxPlayers) throw new Error('Room is full');
    if (this.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`${clean} is already playing`);
    }
    const player = { id: `p${this.nextId++}`, name: clean, score: 0, isAI: Boolean(isAI) };
    this.players.push(player);
    this.emit('players');
    return player;
  }

  removePlayer(id) {
    const index = this.players.findIndex((p) => p.id === id);
    if (index === -1) return;
    const wasDrawer = id === this.drawerId;
    this.players.splice(index, 1);
    if (index <= this.turnIndex) this.turnIndex--;
    this.guessed = this.guessed.filter((g) => g !== id);
    this.emit('players');
    if (this.phase !== 'lobby' && this.phase !== 'gameover') {
      if (this.players.length < this.minPlayers()) return this.finish();
      if (wasDrawer && (this.phase === 'choosing' || this.phase === 'drawing')) this.endTurn('drawer-left');
      else if (this.phase === 'drawing') this.checkAllGuessed();
    }
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  // With InkyDinkyBot drawing every turn, one person is enough to play.
  minPlayers() {
    return this.settings.botHost ? 1 : 2;
  }

  get drawer() {
    return this.player(this.drawerId);
  }

  hasGuessed(id) {
    return this.guessed.includes(id);
  }

  // ----- flow -----

  start(settings) {
    if (this.phase !== 'lobby' && this.phase !== 'gameover') throw new Error('A game is already running');
    if (settings) this.settings = { ...this.settings, ...settings };
    if (this.players.length < this.minPlayers()) throw new Error('Need at least 2 players');
    for (const p of this.players) p.score = 0;
    this.round = 1;
    this.turnIndex = -1;
    // usedWords is kept between games so a rematch doesn't repeat words.
    this.emit('start');
    this.nextTurn();
  }

  nextTurn() {
    this.turnIndex++;
    if (this.turnIndex >= this.players.length) {
      this.turnIndex = 0;
      this.round++;
    }
    if (this.round > this.settings.rounds) return this.finish();

    // When InkyDinkyBot hosts, a round is still one drawing per player, so a
    // game lasts about as long as usual, but InkyDinkyBot draws them all.
    const botHost = this.settings.botHost;
    this.drawerId = botHost ? BOT_ID : this.players[this.turnIndex].id;
    this.word = null;
    this.guessed = [];
    this.revealed = [];
    this.turnPoints = {};
    this.choices = this.pickWords(this.settings.choiceCount);
    this.phase = 'choosing';
    this.endsAt = this.now() + this.settings.chooseTime * 1000;
    this.emit('turn', { drawerId: this.drawerId, round: this.round });
    // InkyDinkyBot picks straight away, and nobody ever sees the choices.
    if (botHost) this.chooseWord(Math.floor(this.random() * this.choices.length));
  }

  pickWords(count) {
    let pool = this.words.filter((w) => !this.usedWords.includes(w));
    if (pool.length < count) {
      this.usedWords = [];
      pool = [...this.words];
    }
    const picked = [];
    while (picked.length < count && pool.length) {
      const i = Math.floor(this.random() * pool.length);
      picked.push(pool.splice(i, 1)[0]);
    }
    // Count offered words as used, not just the chosen one, so the same
    // choices don't keep coming back.
    this.usedWords.push(...picked);
    return picked;
  }

  chooseWord(index) {
    if (this.phase !== 'choosing') throw new Error('Not choosing a word right now');
    const word = this.choices[index];
    if (!word) throw new Error('No such word');
    this.word = word;
    if (!this.usedWords.includes(word)) this.usedWords.push(word);
    this.drawStart = this.now();
    this.endsAt = this.drawStart + this.settings.drawTime * 1000;
    this.phase = 'drawing';
    this.emit('drawing', { drawerId: this.drawerId });
  }

  // Seconds left in the current phase (rounded up).
  timeLeft() {
    return Math.max(0, Math.ceil((this.endsAt - this.now()) / 1000));
  }

  // When the room next needs to do something on its own, or null.
  dueAt() {
    switch (this.phase) {
      case 'choosing':
      case 'reveal':
        return this.endsAt;
      case 'drawing': {
        const hint = this.nextHintAt();
        return hint ? Math.min(hint, this.endsAt) : this.endsAt;
      }
      default:
        return null;
    }
  }

  // Does whatever is due by now: picks a word for a slow drawer, reveals hint
  // letters, ends the turn, or moves on from the answer screen.
  advance() {
    for (let guard = 0; guard < 10; guard++) {
      const now = this.now();
      if (this.phase === 'choosing' && now >= this.endsAt) {
        this.chooseWord(Math.floor(this.random() * this.choices.length));
      } else if (this.phase === 'drawing') {
        const before = this.revealed.length;
        this.maybeRevealLetter();
        if (now >= this.endsAt) this.endTurn('time');
        else {
          if (this.revealed.length !== before) this.emit('hint');
          return;
        }
      } else if (this.phase === 'reveal' && now >= this.endsAt) {
        this.nextTurn();
      } else return;
    }
  }

  endTurn(reason) {
    if (this.phase !== 'drawing' && this.phase !== 'choosing') return;
    // The drawer earns points for each player who got it.
    const drawer = this.drawer;
    if (drawer && this.guessed.length > 0) {
      const others = Math.max(1, this.players.length - 1);
      const bonus = Math.round((this.guessed.length / others) * 100) + this.guessed.length * 25;
      drawer.score += bonus;
      this.turnPoints[drawer.id] = bonus;
    }
    this.phase = 'reveal';
    this.endsAt = this.now() + this.settings.revealTime * 1000;
    this.emit('reveal', { word: this.word, reason, points: { ...this.turnPoints } });
  }

  finish() {
    this.phase = 'gameover';
    this.drawerId = null;
    this.endsAt = 0;
    const ranking = [...this.players].sort((a, b) => b.score - a.score);
    this.emit('gameover', { ranking });
  }

  // ----- guessing -----

  // Returns { kind: 'correct' | 'close' | 'wrong' | 'chat' | 'hidden' | 'ignored' }.
  guess(playerId, text) {
    const player = this.player(playerId);
    const raw = String(text || '').trim().slice(0, 100);
    if (!player || !raw) return { kind: 'ignored' };

    const canGuess = this.phase === 'drawing' && playerId !== this.drawerId && !this.hasGuessed(playerId);
    if (!canGuess) {
      // Stop the drawer and people who already know from leaking the answer.
      const knowsWord = this.phase === 'drawing' && (playerId === this.drawerId || this.hasGuessed(playerId));
      if (knowsWord && this.word && normalise(raw).includes(normalise(this.word))) {
        return { kind: 'hidden' };
      }
      this.emit('chat', { playerId, text: raw });
      return { kind: 'chat' };
    }

    const attempt = normalise(raw);
    const answer = normalise(this.word);
    if (attempt === answer) {
      const left = Math.max(0, this.endsAt - this.now()) / 1000;
      const points = Math.max(50, Math.round(300 * (left / this.settings.drawTime)));
      player.score += points;
      this.turnPoints[playerId] = points;
      this.guessed.push(playerId);
      this.emit('correct', { playerId, points });
      this.checkAllGuessed();
      return { kind: 'correct', points };
    }

    this.emit('chat', { playerId, text: raw });
    if (answer.length > 3 && levenshtein(attempt, answer) === 1) {
      this.emit('close', { playerId, text: raw });
      return { kind: 'close' };
    }
    return { kind: 'wrong' };
  }

  checkAllGuessed() {
    const guessers = this.players.filter((p) => p.id !== this.drawerId);
    if (this.phase === 'drawing' && guessers.length > 0 && guessers.every((p) => this.hasGuessed(p.id))) {
      this.endTurn('all-guessed');
    }
  }

  // ----- hints -----

  letterSlots() {
    return [...(this.word || '')].map((c, i) => (c === ' ' ? -1 : i)).filter((i) => i >= 0);
  }

  // How many letters should be showing: one at 50% and another at 75% of the
  // time used, but never more than a third of the letters.
  wantedHints(at) {
    const used = (at - this.drawStart) / (this.settings.drawTime * 1000);
    const max = Math.floor(this.letterSlots().length / 3);
    return Math.min(max, used >= 0.75 ? 2 : used >= 0.5 ? 1 : 0);
  }

  // When the next hint letter is due, or null if there are no more.
  nextHintAt() {
    if (!this.word) return null;
    const max = Math.min(2, Math.floor(this.letterSlots().length / 3));
    const shown = this.revealed.length;
    if (shown >= max) return null;
    const fraction = shown === 0 ? 0.5 : 0.75;
    return this.drawStart + Math.ceil(fraction * this.settings.drawTime * 1000);
  }

  maybeRevealLetter() {
    if (!this.word) return;
    const letters = this.letterSlots();
    const wanted = this.wantedHints(this.now());
    while (this.revealed.length < wanted) {
      const hidden = letters.filter((i) => !this.revealed.includes(i));
      if (!hidden.length) break;
      this.revealed.push(hidden[Math.floor(this.random() * hidden.length)]);
    }
  }

  // Word shown to guessers, e.g. "_ _ t   _ _ _ _" with spaces kept.
  hint() {
    if (!this.word) return '';
    return [...this.word].map((c, i) => (c === ' ' ? ' ' : this.revealed.includes(i) ? c : '_')).join('');
  }

  // What one player is allowed to see. The word is only included for the
  // drawer, for players who guessed it, and on the answer screen.
  snapshot(forPlayerId = null) {
    const knows = forPlayerId && (forPlayerId === this.drawerId || this.hasGuessed(forPlayerId));
    const timed = this.phase === 'choosing' || this.phase === 'drawing' || this.phase === 'reveal';
    return {
      phase: this.phase,
      round: this.round,
      rounds: this.settings.rounds,
      drawerId: this.drawerId,
      players: this.players.map((p) => ({ ...p, guessed: this.hasGuessed(p.id) })),
      timeLeft: timed ? this.timeLeft() : 0,
      timeLeftMs: timed ? Math.max(0, this.endsAt - this.now()) : 0,
      hint: this.hint(),
      word: (knows && this.phase === 'drawing') || this.phase === 'reveal' ? this.word : null,
      choices: forPlayerId === this.drawerId && this.phase === 'choosing' ? this.choices : null,
    };
  }
}
