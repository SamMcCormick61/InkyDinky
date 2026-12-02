// InkyDinky on Cloudflare.
//
//   POST /api/rooms           -> makes a new room and returns { code }
//   GET  /api/rooms/CODE/ws   -> WebSocket into that room's Durable Object
//   anything else             -> the web page (files in ../public)

export { RoomObject } from './room-do.js';

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function makeCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return [...bytes].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
}

function roomStub(env, code) {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = makeCode();
        const res = await roomStub(env, code).fetch(`https://room/claim?code=${code}`);
        const { ok } = await res.json();
        if (ok) return Response.json({ code });
      }
      return Response.json({ error: 'Could not make a room. Please try again.' }, { status: 503 });
    }

    const match = url.pathname.match(/^\/api\/rooms\/([A-Z]{5})\/ws$/);
    if (match) {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected a WebSocket', { status: 426 });
      }
      return roomStub(env, match[1]).fetch(request);
    }

    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(request);
  },
};
