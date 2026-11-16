// The room this page plays in: ?room=CODE in its address. With none, a page opened on this computer or the local network
// joins the room MAIN (LAN play as before), and a page on a hosted server gets a fresh private room of its own (the address
// then carries the code, so the invite link is just the address).
const isLan = (h) => !h.includes('.') || /\.local$/.test(h) || /^(127|10)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h);      // no dot: localhost, [::1], a machine name like arena-pc
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
export function newRoomCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += A[Math.random() * A.length | 0]; return s; }
function pageRoom() {
  const u = new URL(location.href), c = cleanCode(u.searchParams.get('room'));
  if (c) return c;
  if (isLan(location.hostname)) return 'MAIN';
  const n = newRoomCode(); u.searchParams.set('room', n); history.replaceState(null, '', u.toString()); return n;
}
export const net = {
  code: pageRoom(),           // this page's room
  inviteUrl() { const u = new URL(location.href); u.hash = ''; if (net.code === 'MAIN' && isLan(location.hostname)) u.searchParams.delete('room'); else u.searchParams.set('room', net.code); return u.toString(); },      // off the LAN a page without a code would get a new room
  roomUrl() { return '/room?room=' + encodeURIComponent(net.code); },      // GET: the room's arena, size and who is in
  id: null,
  hostId: null,
  room: null,                 // last match snapshot from the host (late joiners)
  cap: 6,                     // room size the host chose (2..6)
  arena: null,                // the room's arena id from the welcome (null from a server that does not keep one)
  offset: 0,                  // server clock minus local clock, ms
  now() { return (Date.now() + net.offset) / 1000; },      // shared clock in seconds: use it to time casts and rounds
  players: new Map(),
  listeners: new Map(),
  isHost() { return net.id !== null && net.id === net.hostId; },
  count() { return net.players.size; },
  on(type, fn) {
    if (!net.listeners.has(type)) net.listeners.set(type, []);
    net.listeners.get(type).push(fn);
  },
  connect() {
    const socket = net._socket = io({ query: { room: net.code } });
    // a connection that comes back (Wi-Fi blip, server restart) is a new socket the server has never seen: main.js rejoins
    let connects = 0;
    socket.on('connect', () => { if (++connects > 1) net._emit('reconnect'); });
    socket.on('welcome', ({ id, host, room, arena, cap, now, players }) => {
      net.id = id; net.cap = Number.isInteger(cap) ? cap : 6;
      net.hostId = host; net.arena = typeof arena === 'string' ? arena : null;
      net.room = room || null; if (Number.isFinite(now)) net.offset = now - Date.now();
      net.players.clear();
      for (const [pid, p] of Object.entries(players)) net.players.set(pid, p);
      net._emit('welcome');
    });
    socket.on('joined', ({ id, name, el, color, slot, weapon }) => {
      const player = { name, el, color, weapon: weapon || null, slot, emblem: null, s: null };
      net.players.set(id, player);
      net._emit('joined', id, player);
    });
    socket.on('left', ({ id }) => {
      net._emit('left', id);
      net.players.delete(id);
    });
    socket.on('state', ({ id, s }) => {
      if (net.players.has(id)) net.players.get(id).s = s;
      net._emit('state', id, s);
    });
    socket.on('ev', (ev) => net._emit('ev:' + ev.t, ev));
    socket.on('pick', ({ id, el, color, weapon }) => { const p = net.players.get(id); if (p) { p.el = el; p.color = color; p.weapon = weapon || null; } net._emit('pick', id, el, color, weapon || null); });
    socket.on('emblem', ({ id, data }) => {
      if (net.players.has(id)) net.players.get(id).emblem = data;
      net._emit('emblem', id, data);
    });
    socket.on('host', ({ id }) => {
      net.hostId = id;
      net._emit('host', id);
    });
    socket.on('full', () => net._emit('full'));
    socket.on('cap', ({ n }) => { if (Number.isInteger(n)) { net.cap = n; net._emit('cap', n); } });      // the host changed the room size
    socket.on('rtc', ({ from, data }) => net._emit('rtc', from, data));      // voice chat signalling from another player
    socket.on('arena', (m) => { if (m && typeof m.id === 'string') { net.arena = m.id; net._emit('arena', m.id, m.keep || null); } });      // the host changed the arena
    const sync = () => { const t0 = Date.now(); socket.emit('clock', (srv) => { const t1 = Date.now(); if (t1 - t0 < 400) net.offset = srv + (t1 - t0) / 2 - t1; }); };
    socket.on('connect', sync); setInterval(sync, 15000);
    document.addEventListener('visibilitychange', () => socket.emit('vis', { v: document.visibilityState === 'visible' }));
  },
  _emit(type, ...args) {
    const fns = net.listeners.get(type);
    if (fns) fns.forEach(fn => fn(...args));
  },
  join({ name, el, color, weapon }) {
    net._socket.emit('join', { name, el, color, weapon });
  },
  sendState(s) {
    if (net.id) net._socket.emit('state', s);
  },
  ev(t, data = {}) {
    net._socket.emit('ev', { ...data, t });      // t last: a data field can never overwrite the event type
  },
  setRoom(m) { net.room = m; net._socket.emit('room', m); },
  setArena(id, keep) { net._socket.emit('arena', { id, keep }); },      // host only (the server checks)
  setCap(n) { net._socket.emit('cap', { n }); },      // host only: room size 2..6
  rtc(to, data) { if (net.id) net._socket.emit('rtc', { to, data }); },      // voice chat signalling to one player
  pick(el, color, weapon) { net._socket.emit('pick', { el, color, weapon }); const p = net.players.get(net.id); if (p) { p.el = el; p.color = color; p.weapon = weapon || null; } },
  sendEmblem(data) {
    net._socket.emit('emblem', { data });
    if (net.id && net.players.has(net.id)) net.players.get(net.id).emblem = data;
  }
};
