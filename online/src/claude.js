// Calls InkyDinkyBot from the game server, for hosts whose browser can't reach
// Anthropic (for example behind a company firewall).
//
// The host's browser sends its API key with each request. The key is used for
// that one call and then dropped: it is never saved, logged, or sent back.
// Requests are built here from the game's own prompts, so this can't be used
// as a general-purpose proxy.

import {
  BETAS, isModel, drawRequest, guessRequest, lineReader, cleanGuess, costOf,
} from '../public/js/ai-core.js';

const API = 'https://api.anthropic.com/v1/messages?beta=true';

function headers(key) {
  return {
    'content-type': 'application/json',
    'x-api-key': key,
    'anthropic-version': '2023-06-01',
    'anthropic-beta': BETAS.join(','),
  };
}

export function checkKey(key) {
  if (typeof key !== 'string' || !/^[\x21-\x7e]{10,300}$/.test(key)) throw new Error("That API key didn't work. Check it and try again.");
}

function checkModel(model) {
  if (!isModel(model)) throw new Error('Unknown AI level.');
}

// A short message for the players, without anything from the request.
export function friendly(status, body) {
  if (status === 401) return "That API key didn't work. Check it and try again.";
  if (status === 403) return "That API key isn't allowed to use this model.";
  if (status === 429) return 'Too many requests right now. Wait a moment and try again.';
  if (status === 529 || status === 503) return 'InkyDinkyBot is busy right now. Try again in a moment.';
  const detail = body?.error?.message ? `: ${String(body.error.message).slice(0, 120)}` : '';
  return `InkyDinkyBot error ${status}${detail}`;
}

async function post(key, body, signal, fetchFn, url = API) {
  checkKey(key);
  let res;
  try {
    res = await fetchFn(url, { method: 'POST', headers: headers(key), body: JSON.stringify(body), signal });
  } catch (err) {
    if (signal?.aborted) throw new Error('Stopped.');
    throw new Error("The game server couldn't reach InkyDinkyBot.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(friendly(res.status, body));
  }
  return res;
}

// Streams a drawing. Calls onOp(op) for each finished command.
// Resolves with { notes, cost, ops }.
export async function draw({ key, model, word, context, onOp = () => {}, signal, fetchFn = fetch, url }) {
  checkModel(model);
  const res = await post(key, { ...drawRequest({ model, word, context: Boolean(context) }), stream: true }, signal, fetchFn, url);
  let ops = 0;
  const notes = [];
  const reader = lineReader({
    onOp: (op) => {
      ops++;
      onOp(op);
    },
    onNote: (n) => notes.push(n),
  });
  const usage = { input_tokens: 0, output_tokens: 0 };
  let usedModel = model;
  let stop = null;

  for await (const ev of sseEvents(res.body)) {
    if (ev.type === 'message_start') {
      usedModel = ev.message?.model || model;
      usage.input_tokens = ev.message?.usage?.input_tokens || 0;
      usage.output_tokens = ev.message?.usage?.output_tokens || 0;
    } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
      reader.push(ev.delta.text);
    } else if (ev.type === 'message_delta') {
      if (ev.usage?.output_tokens != null) usage.output_tokens = ev.usage.output_tokens;
      stop = ev.delta?.stop_reason ?? stop;
    } else if (ev.type === 'error') {
      throw new Error(ev.error?.type === 'overloaded_error' ? 'InkyDinkyBot is busy right now. Try again in a moment.' : 'InkyDinkyBot stopped with an error.');
    }
  }
  reader.end();
  if (stop === 'refusal') throw new Error('InkyDinkyBot declined to draw that word. Try another one.');
  if (!ops) throw new Error("InkyDinkyBot didn't send any drawing commands.");
  return { notes: notes.join(' '), cost: costOf(usedModel, usage), ops };
}

// Shows InkyDinkyBot a drawing (base64 PNG) and resolves with { guess, cost }.
export async function guess({ key, model, image, avoid = [], signal, fetchFn = fetch, url }) {
  checkModel(model);
  if (typeof image !== 'string' || image.length > 900_000) throw new Error('That drawing is too big to send.');
  const words = (Array.isArray(avoid) ? avoid : []).slice(0, 10).map((w) => String(w).slice(0, 40));
  const res = await post(key, guessRequest({ model, image, avoid: words }), signal, fetchFn, url);
  const message = await res.json();
  if (message.stop_reason === 'refusal') throw new Error('InkyDinkyBot declined to guess this one.');
  const text = (message.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
  return { guess: cleanGuess(text), cost: costOf(message.model || model, message.usage) };
}

// Reads a server-sent events stream and yields each event's JSON data.
async function* sseEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const chunk = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = chunk.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
      if (!data) continue;
      try {
        yield JSON.parse(data);
      } catch {
        // ignore anything that isn't JSON
      }
    }
  }
}
