// InkyDinky online play: host a room or join one with a code or link.
//
// Every player's page (the host's too) works the same way: it sends requests
// to the InkyDinky server and draws whatever state the server sends back.
// The server keeps the word secret until you need to know it.

import { createRoom, joinRoom, cleanCode } from './net.js';
import { VERSION } from './version.js';
import { DrawingBoard } from './canvas.js';
import {
  $, showScreen, setHint, setTimer, setRound, renderPlayers, clearChat, addChat, addLine,
  renderReveal, renderRanking, renderChoices, setToolbar, load, save, loadKey, saveKey,
} from './ui.js';

export function startOnline(board, { onLocal }) {
  let conn = null;
  let me = null;        // my player id
  let hostId = null;
  let code = null;
  let state = null;
  let phaseShown = null;
  let leaving = false;

  document.body.classList.add('mode-online');
  const params = new URLSearchParams(location.search);

  // ---------- start screen ----------

  $('my-name').value = load('name', '');
  const linkCode = cleanCode(params.get('room'));
  if (linkCode) $('join-code').value = linkCode;

  setHint(linkCode ? `You're invited to room ${linkCode}` : 'Welcome to InkyDinky!', true);
  renderPlayers([]);
  setGuessing(false);
  setToolbar(false);
  showScreen('home');
  (linkCode && !$('my-name').value ? $('my-name') : linkCode ? $('join-code') : $('my-name')).focus();

  function myName() {
    const name = $('my-name').value.trim().slice(0, 20);
    if (!name) {
      $('home-error').textContent = 'Type your name first.';
      $('my-name').focus();
      return null;
    }
    save('name', name);
    return name;
  }

  function busy(on, text = '') {
    for (const id of ['host-btn', 'local-btn']) $(id).disabled = on;
    $('join-form').querySelector('button').disabled = on;
    $('home-error').textContent = text;
    $('home-error').classList.toggle('muted', on);
  }

  $('host-btn').addEventListener('click', async () => {
    const name = myName();
    if (!name) return;
    busy(true, 'Creating a room…');
    try {
      code = await createRoom();
      connect(await joinRoom(code, (text) => busy(true, text)), name, true);
      history.replaceState(null, '', roomUrl(code));
    } catch (err) {
      busy(false, err.message);
    }
  });

  $('join-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = myName();
    if (!name) return;
    const c = cleanCode($('join-code').value);
    if (c.length !== 5) {
      $('home-error').textContent = 'Room codes are 5 letters.';
      $('join-code').focus();
      return;
    }
    busy(true, 'Joining…');
    try {
      code = c;
      connect(await joinRoom(c, (text) => busy(true, text)), name, false);
    } catch (err) {
      busy(false, err.message);
    }
  });

  $('local-btn').addEventListener('click', onLocal);

  function roomUrl(c) {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('room', c);
    if (params.get('server')) url.searchParams.set('server', params.get('server'));
    return url.href;
  }

  // ---------- connection ----------

  function connect(c, name, isHost) {
    conn = c;
    conn.onMessage(onMessage);
    conn.onClose(() => {
      if (leaving) return;
      board.setEnabled(false);
      setToolbar(false);
      setGuessing(false);
      stopCountdown();
      stopAiDrawing(true);
      player?.leave();
      message('Disconnected', 'Lost the connection to the game server. Check your internet connection, then join again with the room code.', true);
    });
    conn.send({ t: 'hello', name, isHost });
  }

  function send(msg) {
    conn?.send(msg);
  }

  function message(title, text, withButton = false) {
    $('msg-title').textContent = title;
    $('msg-text').textContent = text;
    $('msg-btn').hidden = !withButton;
    showScreen('message');
  }

  $('msg-btn').addEventListener('click', () => {
    leaving = true;
    const url = new URL(roomUrl(code || ''));
    url.searchParams.delete('room');
    location.href = url.href;
  });

  // Warn before closing the tab in the middle of a game.
  addEventListener('beforeunload', (e) => {
    if (state && state.phase !== 'lobby' && state.phase !== 'gameover' && !leaving) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ---------- messages from the server ----------

  function onMessage(msg) {
    switch (msg.t) {
      case 'welcome':
        me = msg.id;
        hostId = msg.hostId;
        code = msg.code;
        clearChat();
        addLine(me === hostId ? `Room ${code} is open. Share the link to invite friends.` : `You joined room ${code}.`);
        if (msg.version && msg.version !== VERSION) {
          addLine(`The server has version ${msg.version} and this page has ${VERSION}. Refresh the page to get the latest.`, 'close');
        }
        break;
      case 'reject':
        busy(false, msg.reason);
        leaving = true;
        conn.close();
        conn = null;
        break;
      case 'state':
        state = msg.state;
        hostId = state.hostId;
        render();
        break;
      case 'note':
        addLine(msg.text);
        break;
      case 'board':
        board.load(msg.ops || []);
        break;
      case 'live':
        if (msg.start) board.liveStart(msg.color, msg.size, msg.points);
        else board.liveAppend(msg.points);
        break;
      case 'op':
        board.remoteOp(msg.op);
        break;
      case 'undo':
        board.remoteUndo();
        break;
      case 'ev':
        onEvent(msg.ev);
        break;
      case 'ai-draw':
        if (msg.via === 'server') startAiViaServer(msg.turn);
        else startAiDrawing(msg.turn, msg.word);
        break;
      case 'ai-pen':
        if (aiJob && aiJob.turn === msg.turn) aiJob.pen?.push(msg.op);
        break;
      case 'ai-done':
        if (artist) artist.spent += Number(msg.cost) || 0;
        break;
      case 'ai-stop':
        if (aiJob && aiJob.turn === msg.turn) stopAiDrawing(msg.abort);
        break;
    }
  }

  const BOT_ID = 'bot'; // the drawer when InkyDinkyBot hosts (see src/game.js)

  function nameOf(id) {
    if (id === BOT_ID) return 'InkyDinkyBot';
    return state?.players.find((p) => p.id === id)?.name ?? 'Someone';
  }

  function onEvent(ev) {
    switch (ev.type) {
      case 'start':
        clearChat();
        addLine('Game on!');
        break;
      case 'turn':
        addLine(ev.drawerId === me ? "You're drawing next." : `${nameOf(ev.drawerId)} is drawing next.`);
        break;
      case 'chat':
        addChat(nameOf(ev.playerId), ev.text);
        break;
      case 'close':
        addLine(`“${ev.text}” is close!`, 'close');
        break;
      case 'correct':
        addLine(ev.playerId === me ? `You got it! +${ev.points}` : `${nameOf(ev.playerId)} guessed it!`, 'good');
        break;
      case 'ainote':
        addLine(`💡 InkyDinkyBot's clues: ${ev.text}`);
        $('reveal-note').textContent = `💡 InkyDinkyBot's clues: ${ev.text}`;
        $('reveal-note').hidden = false;
        break;
      case 'reveal':
        $('reveal-note').hidden = true;
        if (ev.word) addLine(`The word was “${ev.word}”.`);
        renderReveal({ word: ev.word, reason: ev.reason, points: ev.points, players: state?.players ?? [] });
        break;
      case 'gameover':
        renderRanking(ev.ranking);
        break;
    }
  }

  // ---------- drawing out ----------

  board.on((ev) => {
    if (!state || state.drawerId !== me || state.phase !== 'drawing' || state.aiDrawing) return;
    if (ev.type === 'live') send({ t: 'live', start: ev.start, color: ev.color, size: ev.size, points: ev.points });
    else if (ev.type === 'op') send({ t: 'op', op: ev.op });
    else if (ev.type === 'undo') send({ t: 'undo' });
  });

  // ---------- render from state ----------

  function render() {
    const s = state;
    const amHost = me && me === hostId;
    const drawing = s.drawerId === me;
    // When InkyDinkyBot hosts, show it at the top of the list as the drawer.
    const botHosting = s.settings?.botHost && s.phase !== 'lobby' && s.phase !== 'gameover';
    const listed = botHosting ? [{ id: BOT_ID, name: 'InkyDinkyBot (host)', isAI: true, score: '' }, ...s.players] : s.players;
    renderPlayers(listed, {
      drawerId: s.phase === 'gameover' || s.phase === 'lobby' ? null : s.drawerId,
      guessed: s.players.filter((p) => p.guessed).map((p) => p.id),
      youId: me,
      hostId,
    });

    if (s.phase === 'lobby') setRound(0);
    else setRound(s.round, s.rounds);

    const canDraw = s.phase === 'drawing' && drawing && !s.aiDrawing;
    if (board.enabled !== canDraw) board.setEnabled(canDraw);
    setToolbar(canDraw);

    // The server sends how long is left; the countdown runs here.
    if (s.phase === 'drawing' || s.phase === 'reveal') startCountdown(s.timeLeftMs ?? s.timeLeft * 1000);
    else stopCountdown();

    const meGuessed = s.players.find((p) => p.id === me)?.guessed;
    if (s.phase === 'drawing') {
      if (drawing) setHint(s.aiDrawing ? `🤖 InkyDinkyBot is drawing: ${s.word}` : `Draw: ${s.word}`, true);
      else if (meGuessed) setHint(s.word, true);
      else setHint(s.hint);
    }
    setGuessing(s.phase !== 'lobby', s.phase === 'drawing' && !drawing && !meGuessed);

    // Only switch overlays when the phase changes, so typing isn't interrupted.
    const key = `${s.phase}:${s.drawerId}:${s.round}`;
    if (key === phaseShown && s.phase !== 'lobby') return;
    phaseShown = key;

    switch (s.phase) {
      case 'lobby':
        showLobby(amHost, s);
        break;
      case 'choosing':
        if (drawing && s.choices) {
          setHint("It's your turn to draw!", true);
          $('ai-choose-wrap').hidden = !s.aiAvailable;
          renderChoices(s.choices, (i) => send({ t: 'choose', index: i, ai: Boolean(s.aiAvailable && $('ai-choose').checked) }));
          showScreen('choose');
        } else {
          setHint(`${nameOf(s.drawerId)} is choosing a word…`, true);
          message(`${nameOf(s.drawerId)} is choosing a word`, 'Get ready to guess!');
        }
        break;
      case 'drawing':
        showScreen(null);
        if (!drawing) $('guess').focus();
        break;
      case 'reveal':
        setHint(s.word || '', true);
        $('reveal-count').textContent = Math.max(0, s.timeLeft);
        setTimeout(() => state.phase === 'reveal' && showScreen('reveal'), 600);
        break;
      case 'gameover':
        setHint('Game over!', true);
        $('again').hidden = !amHost;
        $('new-players').hidden = true;
        $('gameover-wait').hidden = amHost;
        showScreen('gameover');
        break;
    }
  }

  let countdownEnd = 0;
  let countdownTimer = null;

  function startCountdown(ms) {
    countdownEnd = Date.now() + ms;
    showCountdown();
    if (!countdownTimer) countdownTimer = setInterval(showCountdown, 250);
  }

  function showCountdown() {
    const left = Math.max(0, Math.ceil((countdownEnd - Date.now()) / 1000));
    setTimer(left, state?.phase === 'drawing' && left <= 10);
    $('reveal-count').textContent = left;
  }

  function stopCountdown() {
    clearInterval(countdownTimer);
    countdownTimer = null;
    $('timer').hidden = true;
  }

  function showLobby(amHost, s) {
    setHint(`Room ${code}`, true);
    $('room-code').textContent = code;
    $('room-link').value = roomUrl(code);
    $('host-controls').hidden = !amHost;
    if (amHost && $('ai-box').open) loadArtistLib();
    if (!amHost && artist) turnClaudeOff();
    $('guest-wait').hidden = amHost;
    showStartButton();
    showScreen('online-lobby');
  }

  function botHostWanted() {
    return Boolean(artist && $('ai-host').checked);
  }

  function showStartButton() {
    if (!state) return;
    const count = state.players.length;
    const enough = count >= (botHostWanted() ? 1 : 2);
    $('start-online').disabled = !enough;
    $('start-online').textContent = !enough
      ? 'Waiting for players to join…'
      : botHostWanted() ? `Start with InkyDinkyBot hosting (${count} guessing)` : `Start game with ${count}`;
  }

  $('ai-host').addEventListener('change', showStartButton);

  function gameSettings() {
    return { rounds: $('online-rounds').value, drawTime: $('online-time').value, revealTime: $('online-pause').value, botHost: botHostWanted() };
  }

  $('copy-link').addEventListener('click', async () => {
    const link = $('room-link').value;
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'InkyDinky', text: `Join my InkyDinky game! Room ${code}`, url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      $('copy-link').textContent = 'Copied!';
    } catch {
      $('room-link').select();
      $('copy-link').textContent = 'Press Ctrl+C';
    }
    setTimeout(() => ($('copy-link').textContent = 'Copy link'), 2000);
  });

  $('start-online').addEventListener('click', () => send({ t: 'start', settings: gameSettings() }));
  $('again').addEventListener('click', () => send({ t: 'start', settings: gameSettings() }));

  // ---------- InkyDinkyBot drawing for players (set up by the host) ----------
  //
  // InkyDinkyBot isn't a player. The host turns it on with their own API key, and
  // then any drawer can pick "Let InkyDinkyBot draw it". InkyDinkyBot runs in the host's
  // browser, so the key never leaves it except to go to Anthropic. When a
  // drawer asks for InkyDinkyBot, the server sends the word to this browser and
  // InkyDinkyBot's strokes go back to the server from here.

  let artist = null;
  let artistLib = null;
  let player = null; // InkyDinkyBot playing as a player (bot.js)
  const stored = loadKey();
  $('ai-key').value = stored.key;
  $('ai-remember').checked = stored.remembered;

  function loadArtistLib() {
    if (!artistLib) {
      artistLib = Promise.all([import('./artist.js'), import('./ai.js')]).then(([lib, ai]) => {
        const saved = { ...lib.DEFAULT_ARTIST_SETTINGS, ...load('artistSettings', {}) };
        for (const m of ai.MODELS) $('ai-model').append(new Option(m.label, m.id));
        for (const [id, sp] of Object.entries(lib.SPEEDS)) $('ai-speed').append(new Option(sp.label, id));
        $('ai-model').value = ai.MODELS.some((m) => m.id === saved.model) ? saved.model : lib.DEFAULT_ARTIST_SETTINGS.model;
        $('ai-speed').value = lib.SPEEDS[saved.speed] ? saved.speed : lib.DEFAULT_ARTIST_SETTINGS.speed;
        $('ai-style').value = saved.style === 'neat' ? 'neat' : 'human';
        $('ai-context').value = saved.context ? 'on' : 'off';
        return lib;
      });
      artistLib.catch((err) => {
        artistLib = null;
        $('ai-error').textContent = `Couldn't load InkyDinkyBot: ${err.message}`;
      });
    }
    return artistLib;
  }

  function artistSettings() {
    return {
      model: $('ai-model').value,
      speed: $('ai-speed').value,
      style: $('ai-style').value,
      context: $('ai-context').value === 'on',
    };
  }

  function showArtist() {
    $('ai-player').hidden = !artist;
    $('ai-player-note').hidden = !artist;
    $('ai-host-wrap').hidden = !artist;
    if (!artist) $('ai-host').checked = false;
    showStartButton();
    $('ai-player').textContent = player ? 'Remove InkyDinkyBot player' : 'Add InkyDinkyBot as a player';
    $('ai-add').textContent = artist ? 'Turn InkyDinkyBot off' : 'Turn InkyDinkyBot on';
    $('ai-add').classList.toggle('ghost', Boolean(artist));
    $('ai-summary').textContent = artist ? '🤖 InkyDinkyBot is on ✓' : '🤖 InkyDinkyBot: draw for players, play, or host';
  }

  $('ai-box').addEventListener('toggle', () => $('ai-box').open && loadArtistLib());
  for (const id of ['ai-model', 'ai-speed', 'ai-style', 'ai-context']) {
    $(id).addEventListener('change', () => {
      const settings = artistSettings();
      save('artistSettings', settings);
      artist?.update(settings);
    });
  }
  const keyChanged = () => {
    const key = $('ai-key').value.trim();
    saveKey(key, $('ai-remember').checked);
    if (key) artist?.setKey(key);
  };
  $('ai-key').addEventListener('change', keyChanged);
  $('ai-remember').addEventListener('change', keyChanged);

  function turnClaudeOff() {
    player?.leave();
    player = null;
    stopAiDrawing(true);
    artist = null;
    send({ t: 'claude', on: false });
    showArtist();
  }

  let aiJob = null; // InkyDinkyBot's drawing for the current turn: { turn, ctrl, job }

  function aiOut(turn, live) {
    return {
      liveStart: (color, size, points) => live() && send({ t: 'ai-live', turn, start: true, color, size, points }),
      liveAppend: (points) => live() && send({ t: 'ai-live', turn, points }),
      op: (op) => live() && send({ t: 'ai-op', turn, op }),
    };
  }

  function startAiDrawing(turn, word) {
    stopAiDrawing(true);
    if (!artist) {
      send({ t: 'ai-fail', turn, why: 'InkyDinkyBot is turned off' });
      return;
    }
    const ctrl = new AbortController();
    const job = { turn, ctrl, job: null };
    aiJob = job;
    const live = () => aiJob === job;
    const failed = (err) => {
      if (ctrl.signal.aborted || !live()) return;
      // This browser can't reach Anthropic (a firewall, say): go via the game server instead.
      if (artist.isBlocked(err) && !job.job?.opsSeen()) {
        artist.useServer();
        startAiViaServer(turn);
        return;
      }
      aiJob = null;
      send({ t: 'ai-fail', turn, why: artist?.friendlyError ? artist.friendlyError(err) : err?.message });
    };
    try {
      job.job = artist.draw({ word, out: aiOut(turn, live), signal: ctrl.signal });
    } catch (err) {
      failed(err);
      return;
    }
    job.job.notes.then((text) => text && send({ t: 'ai-note', turn, text }), failed);
  }

  // InkyDinkyBot via the game server: this browser sends only its key, the server
  // calls InkyDinkyBot and sends the strokes here to be drawn at hand speed.
  function startAiViaServer(turn) {
    stopAiDrawing(true);
    if (!artist) {
      send({ t: 'ai-fail', turn, why: 'InkyDinkyBot is turned off' });
      return;
    }
    const job = { turn, ctrl: new AbortController(), job: null, pen: null };
    aiJob = job;
    job.pen = artist.makePen(aiOut(turn, () => aiJob === job));
    job.job = { stop: () => job.pen.stop() };
    send({ t: 'ai-run', turn, ...artist.serverRequest() });
  }

  function claudeBlocked() {
    send({ t: 'claude', on: true, via: 'server' });
    addLine("🤖 This network can't reach InkyDinkyBot directly, so InkyDinkyBot is going via the game server.");
  }

  // Stops InkyDinkyBot's pen. abort also cancels the request to InkyDinkyBot; otherwise
  // it carries on so InkyDinkyBot's note can still arrive for the answer screen.
  function stopAiDrawing(abort) {
    const job = aiJob;
    if (!job) return;
    job.job?.stop();
    if (abort) {
      job.ctrl.abort();
      aiJob = null;
    }
  }

  $('ai-add').addEventListener('click', async () => {
    $('ai-error').textContent = '';
    if (artist) {
      turnClaudeOff();
      return;
    }
    const key = $('ai-key').value.trim();
    if (!key) {
      $('ai-error').textContent = 'Paste your AI API key first.';
      $('ai-key').focus();
      return;
    }
    if (!state || state.hostId !== me) return;
    keyChanged();
    const lib = await loadArtistLib();
    artist = new lib.ClaudeArtist({ apiKey: key, settings: artistSettings() });
    artist.onBlocked = claudeBlocked;
    send({ t: 'claude', on: true });
    showArtist();
  });

  $('ai-player').addEventListener('click', async () => {
    $('ai-error').textContent = '';
    if (player) {
      player.leave();
      player = null;
      showArtist();
      return;
    }
    if (!artist || !conn) return;
    const { ClaudePlayer } = await import('./bot.js');
    const p = new ClaudePlayer({
      artist,
      makeBoard: () => new DrawingBoard(document.createElement('canvas')),
      onStatus: (text, isError) => {
        if (p.rejected) {
          if (player === p) player = null;
          showArtist();
          $('ai-error').textContent = text;
          return;
        }
        addLine(`🤖 ${text}`, isError ? 'close' : 'sys');
      },
    });
    player = p;
    showArtist();
    try {
      p.join(await joinRoom(code));
    } catch (err) {
      if (player === p) player = null;
      showArtist();
      $('ai-error').textContent = err.message;
    }
  });

  // ---------- guessing ----------

  function setGuessing(enabled, guessing = false) {
    $('guess').disabled = !enabled;
    $('guess-form').classList.toggle('disabled', !enabled);
    $('guess').placeholder = guessing ? 'Type your guess…' : 'Chat…';
  }

  $('guess-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('guess');
    const text = input.value.trim();
    if (!text) return;
    send({ t: 'guess', text });
    input.value = '';
    input.focus();
  });

  return {
    get state() { return state; },
    get me() { return me; },
  };
}
