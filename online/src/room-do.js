// The Durable Object for one room. All the game logic is in room.js; this
// file connects it to Cloudflare:
//   - WebSockets use the hibernation API, so the room can sleep between moves
//     and costs nothing while nobody is doing anything. Each socket remembers
//     which player it is (its "attachment"), so nobody is lost when it wakes.
//   - Timings use one alarm (word picking, hint letters, end of turn, and
//     the clean-up a week after the last game).
//   - The room is saved in this object's own SQLite storage.

import { DurableObject } from 'cloudflare:workers';
import { Room } from './room.js';
import * as claude from './claude.js';

const OPEN = 1;

export class RoomObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Answer the browsers' keep-alive pings without waking the room up.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    // ANTHROPIC_URL is only for local testing against a pretend API (.dev.vars).
    const url = env.ANTHROPIC_URL || undefined;
    this.room = new Room({
      claude: {
        draw: (args) => claude.draw({ ...args, url }),
        guess: (args) => claude.guess({ ...args, url }),
      },
      io: {
        sockets: () => ctx.getWebSockets().filter((ws) => ws.readyState === OPEN),
        attachment: (ws) => ws.deserializeAttachment(),
        setAttachment: (ws, data) => {
          try {
            ws.serializeAttachment(data);
          } catch {
            // the socket has already gone
          }
        },
        send: (ws, msg) => {
          try {
            ws.send(JSON.stringify(msg));
          } catch {
            // the socket has already gone
          }
        },
        close: (ws) => {
          try {
            ws.close(1000, 'bye');
          } catch {
            // already closed
          }
        },
      },
      store: {
        save: (data) => ctx.storage.put('room', data),
        setAlarm: (ms) => ctx.storage.setAlarm(ms),
        deleteAll: async () => {
          await ctx.storage.deleteAlarm();
          await ctx.storage.deleteAll();
        },
      },
    });
    ctx.blockConcurrencyWhile(async () => {
      this.room.load(await ctx.storage.get('room'));
      this.room.alarmAt = await ctx.storage.getAlarm();
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/claim') {
      const ok = await this.room.claim(url.searchParams.get('code'));
      return Response.json({ ok });
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    await this.room.message(ws, message);
  }

  async webSocketClose(ws) {
    await this.room.closed(ws);
  }

  async webSocketError(ws) {
    await this.room.closed(ws);
  }

  async alarm() {
    await this.room.alarm();
  }
}
