// Network connections for online rooms.
//
// Every player (the host too) connects to the InkyDinky server with a
// WebSocket. The server runs the room, so it works across any networks.
//
// Every connection looks the same to the rest of the game:
//   conn.send(message)   conn.onMessage(fn)   conn.onClose(fn)   conn.close()

const CODE_LETTERS = /[^A-Z]/g;
const PING_MS = 30000;

export function cleanCode(text) {
  return String(text || '').toUpperCase().replace(CODE_LETTERS, '').slice(0, 5);
}

// The server is the site the page came from, unless ?server= says otherwise
// (handy for testing a page against another copy of the server).
function serverUrl(path) {
  const base = new URLSearchParams(location.search).get('server') || location.origin;
  return new URL(path, base);
}

class Conn {
  constructor(ws) {
    this.ws = ws;
    this.messageFns = new Set();
    this.closeFns = new Set();
    this.closed = false;
    ws.addEventListener('message', (e) => {
      if (e.data === 'pong') return;
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      for (const fn of this.messageFns) fn(msg);
    });
    ws.addEventListener('close', () => this.ended());
    // Keep the connection alive through proxies. The server answers these
    // without waking the room.
    this.pinger = setInterval(() => ws.readyState === 1 && ws.send('ping'), PING_MS);
  }
  send(msg) {
    if (!this.closed && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }
  onMessage(fn) {
    this.messageFns.add(fn);
  }
  onClose(fn) {
    this.closeFns.add(fn);
  }
  ended() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pinger);
    for (const fn of this.closeFns) fn();
  }
  close() {
    if (this.closed) return;
    this.ws.close(1000);
    this.ended();
  }
}

// Asks the server for a new room. Resolves to its 5-letter code.
export async function createRoom() {
  let res;
  try {
    res = await fetch(serverUrl('/api/rooms'), { method: 'POST' });
  } catch {
    throw new Error("Couldn't reach the game server. Check your internet connection and try again.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.code) throw new Error(body.error || 'Could not create a room. Please try again.');
  return body.code;
}

// Opens a connection to a room. Resolves once it's open.
export function joinRoom(code, onProgress = () => {}) {
  onProgress('Connecting…');
  const url = serverUrl(`/api/rooms/${cleanCode(code)}/ws`);
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("Couldn't reach the game server. Check your internet connection and try again."));
    }, 15000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(new Conn(ws));
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error("Couldn't reach the game server. Check your internet connection and try again."));
    });
  });
}
