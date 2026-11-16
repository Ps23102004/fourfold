import express from "express";
import http from "http";
import { Server } from "socket.io";
import https from "https";
import os from "os";
import { existsSync, readFileSync, mkdirSync } from "fs";
import { execFileSync } from "child_process";

const app = express();
const server = http.createServer(app);

const ELEMENTS = ["fire", "water", "earth", "wind", "storm", "shade"];
import { validWeapon, defaultWeapon } from "./public/js/weapons.js";      // a weapon only ever belongs to its deva (docs/ROUND8-WEAPONS.md)
const ARENAS = ["mandir", "swarga", "naraka", "kailash", "samudra"];        // public/js/arenas.js
const MODES = ["auto", "trial", "duel", "ffa", "teams", "dm", "tdm"];
const SEATS = 6;                                                            // six devas, six fighters (people + AI)

// Rooms. Every page names one in its address (?room=CODE), sent with the socket handshake; a page with no code is in the
// room MAIN, so LAN play works as it always did. On a hosted server this keeps strangers out of each other's fights.
// A room holds the arena every client loads (host's choice, default the mandir), the last match snapshot the host
// published (late joiners get it at once), the room size (cap: 2 to 6 fighters, people are let in up to it), its people
// and its host. It is dropped 20 s after its last page has gone (everyone reloading into a new arena is back by then).
const MAX_ROOMS = 500, ROOM_TTL = Number(process.env.ROOM_TTL_MS) || 20000;      // ROOM_TTL_MS: tests shorten it
const rooms = new Map();
const roomCode = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || "MAIN";
function roomOf(code) {
  let r = rooms.get(code);
  if (!r && rooms.size < MAX_ROOMS) { r = { code, arena: "mandir", match: null, cap: SEATS, players: new Map(), sockets: new Set(), hostId: null, emptyMark: null }; rooms.set(code, r); }
  return r || null;
}

// the machine's addresses on the local network, so the lobby can show friends where to connect
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === "IPv4" && !a.internal) out.push(a.address);
  return out;
}
let httpsUp = false;
// in Docker the machine's own address is not visible to the game: set PUBLIC_HOST (comma separated) to show the right one
const inviteUrls = () => { const ips = process.env.PUBLIC_HOST ? process.env.PUBLIC_HOST.split(",").map((a) => a.trim()).filter(Boolean) : lanAddresses(); return { http: ips.map((a) => `http://${a}:${port}`), https: httpsUp ? ips.map((a) => `https://${a}:${httpsPort}`) : [] }; };
// read by main.js before it loads the arena (GET /room?room=CODE); the lobby shows who is in
app.get("/room", (req, res) => {
  res.set("Cache-Control", "no-store");
  const code = roomCode(req.query.room), r = rooms.get(code);
  res.json({ room: code, arena: r ? r.arena : "mandir", players: r ? r.players.size : 0, seats: r ? r.cap : SEATS, cap: r ? r.cap : SEATS, settings: (r && r.match && r.match.settings) || null, urls: inviteUrls() });
});
app.get("/healthz", (req, res) => res.json({ ok: true, rooms: rooms.size }));      // for a host's health check
// optional cutscene clips (ROUND4.md section 10): with no index the game asks anyway, so answer "none" instead of a 404
app.get("/assets/cine/index.json", (req, res, next) => (existsSync("./public/assets/cine/index.json") ? next() : res.json({})));
app.use("/", express.static("./public"));
app.use("/vendor/three", express.static("./node_modules/three"));

const io = new Server(server, { maxHttpBufferSize: 1e6 });

function recomputeHost(R) {
  R.hostId = null;
  let best = null;
  for (const [id, p] of R.players) {
    const better = best === null || (best.hidden && !p.hidden) || (best.hidden === p.hidden && p.joinedAt < best.joinedAt);
    if (better) {
      best = p;
      R.hostId = id;
    }
  }
}

function playersMap(R) {
  const out = {};
  for (const [id, p] of R.players) {
    out[id] = { name: p.name, el: p.el, color: p.color, weapon: p.weapon, emblem: p.emblem, s: p.s, slot: p.slot };
  }
  return out;
}

// at most n messages a second from one page (a fighter sends 20 states a second; a burst of casts is a few dozen events)
const perSecond = (n) => { let t = 0, c = 0; return () => { const now = Date.now(); if (now - t >= 1000) { t = now; c = 0; } return ++c <= n; }; };

// one address may hold only so many connections open (a room of six, a few tabs, a household behind one router): a public server must not let
// a single machine fill the 500 rooms. Behind a proxy the visitor's address comes from a header, and only the header YOUR proxy sets is believed
// (a visitor can send any header himself): TRUST_PROXY=1 (Caddy, nginx) reads the LAST x-forwarded-for entry, the one the proxy itself appended;
// TRUST_PROXY=cloudflare (Cloudflare Tunnel) reads cf-connecting-ip, which Cloudflare's edge always overwrites. Unset: the socket's own address.
const MAX_PER_IP = Number(process.env.MAX_CONN_PER_IP) || 24, perIp = new Map();
const ipOf = (s) => {
  const h = s.handshake.headers, t = process.env.TRUST_PROXY;
  let f = "";
  if (t === "cloudflare") f = String(h["cf-connecting-ip"] || "").trim();
  else if (t) f = String(h["x-forwarded-for"] || "").split(",").pop().trim();
  return f || s.handshake.address || "?";
};

io.on("connection", (socket) => {
  const q = socket.handshake.query || {};
  const ip = ipOf(socket);      // checked BEFORE the room is looked up: a refused connection must never create one
  if ((perIp.get(ip) || 0) >= MAX_PER_IP) { socket.emit("full"); socket.disconnect(true); return; }
  const R = roomOf(roomCode(q.room));
  if (!R) { socket.emit("full"); socket.disconnect(true); return; }
  perIp.set(ip, (perIp.get(ip) || 0) + 1);
  const code = R.code, all = () => io.to(code), others = () => socket.to(code);
  socket.join(code); R.sockets.add(socket.id); R.emptyMark = null;
  const stateOk = perSecond(40), evOk = perSecond(120);

  socket.on("join", (m) => {
    if (R.players.has(socket.id)) return;      // one fighter per page
    const { name, el, color } = m || {};
    if (R.players.size >= Math.min(SEATS, R.cap)) {
      socket.emit("full");
      return;
    }
    const n = String(name ?? "").trim().slice(0, 16);
    const nm = n.length ? n : "Wanderer";
    const t = ELEMENTS.includes(el) ? el : "fire";
    const used = new Set([...R.players.values()].map((p) => p.slot)); let slot = 0; while (used.has(slot)) slot++;      // 0..5, stable while connected
    const c = typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#d9482b";
    const p = { name: nm, el: t, color: c, weapon: validWeapon(t, m && m.weapon) || defaultWeapon(t), emblem: null, s: null, slot, joinedAt: Date.now() };
    R.players.set(socket.id, p);
    const wasEmpty = R.players.size === 1;
    recomputeHost(R);
    socket.emit("welcome", { id: socket.id, host: R.hostId, room: R.match, arena: R.arena, cap: R.cap, code, now: Date.now(), players: playersMap(R) });
    others().emit("joined", { id: socket.id, name: p.name, el: p.el, color: p.color, weapon: p.weapon, slot: p.slot });
    if (wasEmpty) all().emit("host", { id: R.hostId });
  });

  socket.on("vis", (m) => {                       // a hidden tab barely runs, so it must not be the host
    const p = R.players.get(socket.id); if (!p) return;
    p.hidden = !(m && m.v === true);
    const old = R.hostId; recomputeHost(R);
    if (old !== R.hostId) all().emit("host", { id: R.hostId });
  });

  socket.on("state", (s) => {
    const p = R.players.get(socket.id); if (!p || !stateOk() || typeof s !== "object" || s === null) return;
    if (JSON.stringify(s).length > 12000) return;      // a fighter with five bots is about 3 KB
    p.s = s;
    socket.volatile.to(code).emit("state", { id: socket.id, s });
  });

  socket.on("ev", (payload) => {
    if (!R.players.has(socket.id) || !evOk() || typeof payload !== "object" || payload === null) return;
    const ev = { ...payload, from: socket.id };
    if (typeof ev.to === "string" && ev.to !== socket.id) {
      if (R.players.has(ev.to)) io.to(ev.to).emit("ev", ev);      // only to someone in this room
    } else {
      others().emit("ev", ev);
    }
  });

  socket.on("room", (m) => {                      // host only: the match snapshot (phase, scores, settings)
    if (socket.id !== R.hostId || typeof m !== "object" || m === null || JSON.stringify(m).length > 4000) return;
    R.match = m;
  });

  // host only: a new arena. Everyone reloads into it and rejoins by itself; the match in progress ends (warm-up there).
  // keep = the host's AI seats and match settings, so whoever is host after the reload can bring them back.
  socket.on("arena", (m) => {
    if (socket.id !== R.hostId || !m || !ARENAS.includes(m.id) || m.id === R.arena) return;
    const k = m.keep && typeof m.keep === "object" ? m.keep : {};
    const int = (v, hi) => (Number.isInteger(v) && v >= 0 && v <= hi ? v : 0);
    const nul = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);      // the game type's lives / kills / minutes / regen / pickups ride along (public/js/rules.js cleanRules)
    const keep = { bots: typeof k.bots === "string" && /^fill[2-6]$/.test(k.bots) ? k.bots : int(k.bots, 5), skill: int(k.skill, 3), mode: MODES.includes(k.mode) ? k.mode : "auto", finishers: k.finishers !== false,
      lives: nul(k.lives, 1, 5), kills: nul(k.kills, 5, 30), minutes: nul(k.minutes, 2, 10) ?? 5, regen: k.regen !== false, pickups: k.pickups !== false };
    R.arena = m.id; R.match = null;
    all().emit("arena", { id: R.arena, keep });
  });

  // host only: the room size (2 to 6 fighters, people and AI together); never below the people already in
  socket.on("cap", (m) => {
    if (socket.id !== R.hostId) return;
    const n = Number(m && m.n);
    if (!Number.isInteger(n) || n < 2 || n > SEATS) return;
    R.cap = Math.max(n, R.players.size);
    all().emit("cap", { n: R.cap });
  });

  // voice chat: WebRTC offers, answers and candidates from one player to another. The audio goes straight between the browsers.
  socket.on("rtc", (m) => {
    if (!R.players.has(socket.id) || !m || typeof m.to !== "string" || m.to === socket.id || !R.players.has(m.to)) return;
    const t = Date.now();
    if (t - (socket.rtcT || 0) > 1000) { socket.rtcT = t; socket.rtcN = 0; }
    if (++socket.rtcN > 80) return;
    let size = 0;
    try { size = JSON.stringify(m.data).length; } catch { return; }
    if (size > 12000) return;
    io.to(m.to).emit("rtc", { from: socket.id, data: m.data });
  });

  socket.on("pick", (m) => {                      // change element or colour between rounds
    const p = R.players.get(socket.id); if (!p || !m) return;
    if (ELEMENTS.includes(m.el)) p.el = m.el;
    p.weapon = validWeapon(p.el, m.weapon) || (validWeapon(p.el, p.weapon) ? p.weapon : defaultWeapon(p.el));      // keeps the old choice only while it still fits the deva
    if (typeof m.color === "string" && /^#[0-9a-fA-F]{6}$/.test(m.color)) p.color = m.color;
    others().emit("pick", { id: socket.id, el: p.el, color: p.color, weapon: p.weapon });
  });

  socket.on("clock", (cb) => { if (typeof cb === "function") cb(Date.now()); });      // clients measure their offset to the server clock

  socket.on("emblem", (m) => {
    const { data } = m || {};
    if (!R.players.has(socket.id)) return;
    if (typeof data !== "string" || !data.startsWith("data:image/") || data.length > 400000) return;
    R.players.get(socket.id).emblem = data;
    others().emit("emblem", { id: socket.id, data });
  });

  socket.on("disconnect", () => {
    { const n = (perIp.get(ip) || 1) - 1; if (n > 0) perIp.set(ip, n); else perIp.delete(ip); }
    R.sockets.delete(socket.id);
    if (R.players.has(socket.id)) {
      R.players.delete(socket.id);
      others().emit("left", { id: socket.id });
      const old = R.hostId;
      recomputeHost(R);
      if (old !== R.hostId) all().emit("host", { id: R.hostId });
      if (R.players.size === 0) R.match = null;
    }
    if (R.sockets.size === 0) {
      // the room outlives a moment of emptiness: when everyone reloads into a new arena it is empty for a second
      // (the mark: a timer from an earlier emptiness, outlived by a rejoin and a new arena choice, must not drop it)
      const mark = R.emptyMark = {};
      setTimeout(() => { if (R.sockets.size === 0 && R.emptyMark === mark && rooms.get(code) === R) rooms.delete(code); }, ROOM_TTL);
    }
  });
});

const port = process.env.PORT || 3000;
const httpsPort = process.env.HTTPS_PORT || Number(port) + 443;      // 3000 -> 3443

// HTTPS with a self-signed certificate, so friends on the same network can use the microphone (browsers allow it only on
// localhost or https). The certificate is made once with the openssl that comes with macOS and Linux; without it the game
// is plain http only and voice chat works on this computer (localhost) alone. A hosting platform gives real https: set
// NO_HTTPS=1 there.
function tlsOptions() {
  try {
    const key = process.env.TLS_KEY || "./certs/server.key", crt = process.env.TLS_CERT || "./certs/server.crt";
    if (!existsSync(key) || !existsSync(crt)) {
      mkdirSync("./certs", { recursive: true });
      const san = ["DNS:localhost", "IP:127.0.0.1", ...lanAddresses().map((a) => "IP:" + a)].join(",");
      execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "825", "-subj", "/CN=fourfold", "-addext", "subjectAltName=" + san], { stdio: "ignore", timeout: 20000 });
    }
    return { key: readFileSync(key), cert: readFileSync(crt) };
  } catch { return null; }
}

server.listen(port, () => {
  console.log(`http://localhost:${port}`);
  const tls = process.env.NO_HTTPS ? null : tlsOptions();
  if (!tls) return;
  const hs = https.createServer(tls, app);
  io.attach(hs, { maxHttpBufferSize: 1e6 });
  hs.on("error", (e) => console.log("https is off:", e.code || e.message));
  hs.listen(httpsPort, () => { httpsUp = true; console.log(`https://localhost:${httpsPort}  (self-signed: friends accept the warning once; this is what lets them use the microphone)`); });
});
