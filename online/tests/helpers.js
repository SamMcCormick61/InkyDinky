// A pretend Durable Object for testing room.js in Node: fake sockets,
// fake storage, and a clock the test moves by hand.
import { Room } from '../src/room.js';

export function makeWorld({ words = ['apple', 'banana', 'cherry', 'grape', 'lemon', 'mango'], claude } = {}) {
  const clock = { t: 1_000_000 };
  const disk = { saved: null, saves: 0, alarm: null, deleted: 0 };
  const sockets = new Set();
  const io = {
    sockets: () => [...sockets].filter((s) => s.open),
    attachment: (ws) => ws.att,
    setAttachment: (ws, data) => { ws.att = data; },
    send: (ws, msg) => ws.inbox.push(JSON.parse(JSON.stringify(msg))),
    close: (ws) => { ws.open = false; },
  };
  const store = {
    save: async (data) => { disk.saved = JSON.parse(JSON.stringify(data)); disk.saves++; },
    setAlarm: async (ms) => { disk.alarm = ms; },
    deleteAll: async () => { disk.saved = null; disk.alarm = null; disk.deleted++; },
  };
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const make = () => new Room({ io, store, now: () => clock.t, random, words, ...(claude ? { claude } : {}) });
  const world = {
    clock, disk, sockets, io,
    room: make(),
    // Throws the room away and loads it from "disk", like waking from hibernation.
    hibernate() {
      world.room = make();
      world.room.load(disk.saved);
      world.room.alarmAt = disk.alarm;
    },
    async connect(name, extra = {}) {
      const ws = { open: true, att: { id: null }, inbox: [] };
      sockets.add(ws);
      const p = {
        ws,
        send: (msg) => world.room.message(ws, JSON.stringify(msg)),
        last: (t) => [...ws.inbox].reverse().find((m) => m.t === t),
        all: (t) => ws.inbox.filter((m) => m.t === t),
        state: () => p.last('state')?.state,
        leave: async () => { ws.open = false; await world.room.closed(ws); },
        get id() { return ws.att?.id; },
      };
      await p.send({ t: 'hello', name, ...extra });
      return p;
    },
    // Moves the clock on and fires the alarm if it's due.
    async wait(ms) {
      clock.t += ms;
      while (disk.alarm != null && disk.alarm <= clock.t) await world.room.alarm();
    },
  };
  return world;
}
