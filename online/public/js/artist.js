// InkyDinkyBot as a drawing helper in online rooms.
//
// InkyDinkyBot isn't a player. The host turns it on with their own API key, and then
// any player can ask InkyDinkyBot to draw their word for them. It runs in the host's
// browser and draws stroke by stroke at hand speed, like a person would.
//
// If the host's browser can't reach Anthropic (a company firewall, say), the
// artist is switched to go via the game server (viaServer): the browser then
// sends its key with each request, the server calls InkyDinkyBot, and the strokes
// come back to be drawn here at the same speed.

import { Pen } from './pen.js';
import * as realAi from './ai.js';

// Pen speeds (1 = normal hand speed).
export const SPEEDS = {
  'very-slow': { label: 'Very slow, like a person', value: 0.4 },
  slow: { label: 'Slow', value: 0.7 },
  normal: { label: 'Normal', value: 1 },
  fast: { label: 'Fast', value: 1.6 },
};

export const DEFAULT_ARTIST_SETTINGS = {
  model: realAi.MODELS[0].id,
  speed: 'very-slow',
  style: 'human',
  context: true,
};

// The pen normally draws on a board too; here everything goes out through `out`.
const NO_BOARD = { liveStart() {}, liveAppend() {}, remoteOp() {} };

export class ClaudeArtist {
  constructor({ apiKey, settings = {}, ai = realAi }) {
    this.ai = ai;
    this.settings = { ...DEFAULT_ARTIST_SETTINGS, ...settings };
    this.spent = 0; // rough API cost in dollars
    this.viaServer = false;
    this.onBlocked = null; // called once when InkyDinkyBot switches to going via the server
    this.setKey(apiKey);
  }

  setKey(apiKey) {
    this.key = apiKey || '';
    this.client = apiKey ? this.ai.makeClient(apiKey) : null;
  }

  // True if err means this browser can't reach Anthropic at all.
  isBlocked(err) {
    return Boolean(this.ai.isBlocked?.(err));
  }

  // From now on, InkyDinkyBot goes via the game server.
  useServer() {
    if (this.viaServer) return;
    this.viaServer = true;
    this.onBlocked?.();
  }

  // What the server needs to call InkyDinkyBot for us. The key is used for that one call.
  serverRequest() {
    return { key: this.key, model: this.settings.model, context: this.settings.context };
  }

  imageOf(canvas) {
    return this.ai.canvasImage(canvas);
  }

  // A pen that draws strokes that come from the server.
  makePen(out) {
    return new Pen(NO_BOARD, { style: this.settings.style, speed: this.speed, out });
  }

  update(settings) {
    this.settings = { ...this.settings, ...settings };
  }

  get speed() {
    return SPEEDS[this.settings.speed]?.value ?? (Number(this.settings.speed) || 0.4);
  }

  friendlyError(err) {
    return this.ai.friendlyError(err);
  }

  // Looks at a canvas and returns { guess } (used by the InkyDinkyBot player).
  async guess({ canvas, avoid = [], signal }) {
    const result = await this.ai.guessDrawing({ client: this.client, model: this.settings.model, canvas, avoid, signal });
    this.spent += result.cost || 0;
    return result;
  }

  // Draws `word`, sending each stroke to `out` ({ liveStart, liveAppend, op })
  // as it goes. Returns { stop(), notes, done }:
  //   notes resolves with InkyDinkyBot's explanation of its context clues (or '')
  //   as soon as InkyDinkyBot has written it, which is usually before the pen is done;
  //   done resolves when the drawing is finished.
  draw({ word, out, signal }) {
    const pen = this.makePen(out);
    const context = this.settings.context;
    let seen = 0;
    const request = this.ai.drawWord({
      client: this.client,
      model: this.settings.model,
      word,
      context,
      signal,
      onOp: (op) => {
        seen++;
        pen.push(op);
      },
    }).then((result) => {
      this.spent += result.cost || 0;
      if (!result.ops.length) throw new Error("InkyDinkyBot didn't send any drawing commands.");
      return result;
    });
    request.catch(() => pen.stop());
    const done = request.then(() => pen.finish());
    done.catch(() => {}); // failures are reported through notes
    return {
      stop: () => pen.stop(),
      opsSeen: () => seen,
      notes: request.then((r) => (context ? r.notes : '')),
      done,
    };
  }
}
