// Multiplayer rooms over WebRTC (peer-to-peer) using PeerJS.
// The host's device is the room: it runs the real game and relays state; guests connect to it directly.
// A small public "broker" (PeerJS cloud) only introduces devices to each other — no game data is stored there.
// Use ?peer=host:port to point at a self-hosted broker (npx peerjs --port 9000), e.g. for local testing.

export const PROTOCOL = 1;
export const MAX_PLAYERS = 5;
const PREFIX = 'wordtree-v1-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I lookalikes

let peerLib = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (!peerLib) {
    peerLib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('./vendor/peerjs.min.js', import.meta.url).href;
      s.onload = () => resolve(window.Peer);
      s.onerror = () => { peerLib = null; reject(new Error('Could not load the multiplayer module.')); };
      document.head.appendChild(s);
    });
  }
  return peerLib;
}
function options() {
  const q = new URLSearchParams(location.search).get('peer');
  if (q) {
    const [host, port] = q.split(':');
    return { host, port: Number(port) || 9000, path: '/', secure: location.protocol === 'https:' && host !== 'localhost', debug: 1 };
  }
  return { debug: 1 };
}
export function newCode() {
  let c = '';
  const r = crypto.getRandomValues(new Uint32Array(5));
  for (const n of r) c += ALPHABET[n % ALPHABET.length];
  return c;
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

function friendly(err) {
  const t = err?.type || '';
  if (t === 'peer-unavailable') return "No room with that code. Check it and try again.";
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return "Can't reach the multiplayer service. Check your internet connection.";
  if (t === 'browser-incompatible') return "This browser doesn't support online play.";
  return err?.message || 'Connection problem.';
}

class Emitter {
  constructor() { this.h = {}; }
  on(k, f) { (this.h[k] ||= []).push(f); return this; }
  emit(k, v) { for (const f of this.h[k] || []) f(v); }
}

/** The host: owns the room code, accepts up to MAX_PLAYERS-1 guests, relays messages. */
export class HostRoom extends Emitter {
  constructor(settings, name) {
    super();
    this.settings = settings; // {mode, difficulty, vocab, timer, minutes, max}
    this.players = [{ gid: 'h', name, conn: null, online: true }];
    this.nextGuest = 1;
    this.inGame = false;
    this.wins = {};
  }
  async open() {
    const Peer = await loadPeer();
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = newCode();
      try {
        this.peer = await new Promise((resolve, reject) => {
          const p = new Peer(PREFIX + code, options());
          p.once('open', () => resolve(p));
          p.once('error', (e) => { p.destroy(); reject(e); });
        });
        this.code = code;
        break;
      } catch (e) {
        if (e.type !== 'unavailable-id') throw new Error(friendly(e));
      }
    }
    if (!this.peer) throw new Error("Couldn't create a room. Please try again.");
    this.peer.on('connection', (conn) => this.accept(conn));
    this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch { /* closing */ } });
    return this.code;
  }
  get guests() { return this.players.filter(p => p.gid !== 'h'); }
  accept(conn) {
    conn.on('data', (m) => this.onData(conn, m));
    conn.on('close', () => this.drop(conn));
    conn.on('error', () => this.drop(conn));
  }
  onData(conn, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') {
      if (m.v !== PROTOCOL) { conn.send({ t: 'deny', reason: 'Please update Word Tree to join this room.' }); return; }
      const active = this.players.filter(p => p.online);
      if (active.length >= this.settings.max) { conn.send({ t: 'deny', reason: 'This room is full.' }); return; }
      let name = String(m.name || 'Player').trim().slice(0, 12) || 'Player';
      if (/^you$/i.test(name)) name = 'Player';
      while (this.players.some(p => p.online && p.name === name)) name = name.slice(0, 10) + (Math.floor(Math.random() * 90) + 10);
      const pl = { gid: 'p' + this.nextGuest++, name, conn, online: true, waiting: this.inGame };
      this.players.push(pl);
      conn.peerGid = pl.gid;
      conn.send({ t: 'welcome', gid: pl.gid, code: this.code });
      this.emit('join', pl);
      this.broadcastLobby();
      return;
    }
    const pl = this.players.find(p => p.conn === conn);
    if (!pl) return;
    if (m.t === 'leave') { conn.close(); this.drop(conn); return; }
    this.emit('message', { from: pl.gid, m });
  }
  drop(conn) {
    const pl = this.players.find(p => p.conn === conn && p.online);
    if (!pl) return;
    pl.online = false;
    this.emit('leave', pl);
    this.broadcastLobby();
  }
  lobby() {
    return {
      t: 'lobby', code: this.code, settings: this.settings, inGame: this.inGame, wins: this.wins,
      players: this.players.filter(p => p.online).map(p => ({ gid: p.gid, name: p.name, waiting: !!p.waiting })),
    };
  }
  broadcastLobby() { const l = this.lobby(); this.send(l); this.emit('lobby', l); }
  send(m, toGid = null) {
    for (const p of this.players) {
      if (!p.conn || !p.online || (toGid && p.gid !== toGid)) continue;
      try { p.conn.send(m); } catch { /* dropped */ }
    }
  }
  close() {
    this.send({ t: 'closed' });
    setTimeout(() => { try { this.peer?.destroy(); } catch { /* ignore */ } }, 300);
  }
}

/** A guest: connects to a room code and talks only to the host. */
export class GuestRoom extends Emitter {
  constructor(code, name) { super(); this.code = cleanCode(code); this.name = name; }
  async join() {
    const Peer = await loadPeer();
    this.peer = await new Promise((resolve, reject) => {
      const p = new Peer(options());
      p.once('open', () => resolve(p));
      p.once('error', (e) => { p.destroy(); reject(new Error(friendly(e))); });
    });
    return new Promise((resolve, reject) => {
      const conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
      this.conn = conn;
      const timer = setTimeout(() => reject(new Error("Couldn't reach that room. Check the code and that the host is still online.")), 15000);
      this.peer.on('error', (e) => { clearTimeout(timer); reject(new Error(friendly(e))); this.emit('error', friendly(e)); });
      conn.on('open', () => conn.send({ t: 'hello', v: PROTOCOL, name: this.name }));
      conn.on('data', (m) => {
        if (m?.t === 'welcome') { clearTimeout(timer); this.gid = m.gid; resolve(m); return; }
        if (m?.t === 'deny') { clearTimeout(timer); reject(new Error(m.reason)); return; }
        this.emit('message', m);
      });
      conn.on('close', () => { clearTimeout(timer); this.emit('closed'); });
    });
  }
  send(m) { try { this.conn?.open && this.conn.send(m); } catch { /* dropped */ } }
  leave() {
    this.send({ t: 'leave' });
    setTimeout(() => { try { this.peer?.destroy(); } catch { /* ignore */ } }, 200);
  }
}
