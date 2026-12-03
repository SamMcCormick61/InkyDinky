// InkyDinkyBot as a drawer and a guesser.
//
// InkyDinkyBot replies with simple drawing commands, one stroke per line, streamed as
// it writes them. Each finished line becomes a drawing op straight away, so the
// picture appears one line at a time, just like a person drawing.
//
//   stroke <colour> <width 1-4> x,y x,y x,y ...
//   fill <colour> x,y
//
// Coordinates are on a 100 x 75 grid (the canvas is 4:3), origin top left.
//
// Players use their own InkyDinkyBot API key, which stays in their browser and is
// sent only to Anthropic.

import Anthropic from './vendor/anthropic-sdk.mjs';
import {
  MODELS, COLOR_NAMES, CONTEXT_HINT, NO_CONTEXT_HINT, BETAS,
  parseLine, parseNote, drawRequest, guessRequest, lineReader, cleanGuess, costOf,
} from './ai-core.js';

export { MODELS, COLOR_NAMES, CONTEXT_HINT, NO_CONTEXT_HINT, parseLine, parseNote, costOf };

export function makeClient(apiKey) {
  // Each player brings their own key, so calling Anthropic from the page is intended here.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

// ---------- drawing ----------

// Asks InkyDinkyBot to draw a word. Calls onOp(op) for each finished command as it
// streams in, and resolves with { ops, notes, text, usage, cost, model }.
export async function drawWord({ client, model, word, context = false, onOp = () => {}, signal }) {
  const stream = client.beta.messages.stream({ ...drawRequest({ model, word, context }), betas: BETAS }, { signal });

  let text = '';
  const ops = [];
  const notes = [];
  const reader = lineReader({
    onOp: (op) => {
      ops.push(op);
      onOp(op);
    },
    onNote: (note) => notes.push(note),
  });
  stream.on('text', (delta) => {
    text += delta;
    reader.push(delta);
  });

  const message = await stream.finalMessage();
  reader.end();
  if (message.stop_reason === 'refusal') {
    throw new Error("InkyDinkyBot declined to draw that word. Try another one.");
  }
  return { ops, notes: notes.join(' '), text, usage: message.usage, cost: costOf(message.model || model, message.usage), model: message.model };
}

// ---------- guessing ----------

// Turns a canvas into the base64 PNG that InkyDinkyBot looks at.
export function canvasImage(canvas) {
  return canvas.toDataURL('image/png').split(',')[1];
}

// Shows InkyDinkyBot the canvas and returns its guess.
// avoid: earlier wrong guesses, so InkyDinkyBot tries something new.
export async function guessDrawing({ client, model, canvas, avoid = [], signal }) {
  const image = canvasImage(canvas);
  const message = await client.beta.messages.create({ ...guessRequest({ model, image, avoid }), betas: BETAS }, { signal });
  if (message.stop_reason === 'refusal') throw new Error('InkyDinkyBot declined to guess this one.');
  const guess = cleanGuess(message.content.filter((b) => b.type === 'text').map((b) => b.text).join(' '));
  return { guess, usage: message.usage, cost: costOf(message.model || model, message.usage) };
}

// True when the browser couldn't reach Anthropic at all (for example a
// company firewall), as opposed to Anthropic answering with an error.
export function isBlocked(err) {
  return err instanceof Anthropic.APIConnectionError && !(err instanceof Anthropic.APIUserAbortError);
}

export function friendlyError(err) {
  if (err instanceof Anthropic.AuthenticationError) return "That API key didn't work. Check it and try again.";
  if (err instanceof Anthropic.PermissionDeniedError) return "That API key isn't allowed to use this model.";
  if (err instanceof Anthropic.RateLimitError) return 'Too many requests right now. Wait a moment and try again.';
  if (err instanceof Anthropic.APIUserAbortError) return 'Stopped.';
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach InkyDinkyBot. Check your internet connection.";
  if (err instanceof Anthropic.APIError) return `InkyDinkyBot error ${err.status ?? ''}: ${err.message}`;
  return err?.message || String(err);
}
