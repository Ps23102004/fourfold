// tools/test-net.mjs: end-to-end checks for server.js, the Socket.IO v4 relay.
// Spawns the server on a spare port and talks to it with a tiny Socket.IO
// client over Node's built-in WebSocket (no extra packages).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = 39000 + Math.floor(Math.random() * 1000);
// Reach the spawned server directly: this environment sets HTTP(S)_PROXY with
// an empty NO_PROXY, which would route even localhost through the proxy.
for (const k of ["NO_PROXY", "no_proxy"]) {
  if (!process.env[k]?.includes("127.0.0.1"))
    process.env[k] = [process.env[k], "127.0.0.1,localhost"].filter(Boolean).join(",");
}
const RA = "NETA", RB = "NETB";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const roomInfo = (c) => fetch(`http://127.0.0.1:${PORT}/room?room=${c}`).then((r) => r.json());
const health = () => fetch(`http://127.0.0.1:${PORT}/healthz`).then((r) => r.json());

// Minimal Socket.IO v4 client: engine "0" open -> reply "40", "2" ping ->
// "3" pong, events as 42["name",data], ack answers as 43<id>[...].
class Client {
  constructor(room) {
    this.room = room; this.log = []; this.pending = new Map();
    this.waiters = []; this.acks = new Map(); this.seq = 0; this.id = null;
  }
  async open() {
    const ws = (this.ws = new WebSocket(
      `ws://127.0.0.1:${PORT}/socket.io/?EIO=4&transport=websocket&room=${this.room}`));
    ws.onmessage = (m) => this.frame(String(m.data));
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("ws error")); });
    const t0 = Date.now();
    while (!this.id && Date.now() - t0 < 5000) await sleep(20);
    if (!this.id) throw new Error("no socket.io session for room " + this.room);
  }
  frame(f) {
    if (f === "2") return this.ws.send("3");
    if (f[0] === "0") return this.ws.send("40");
    if (f.startsWith("40")) { try { this.id = JSON.parse(f.slice(2)).sid; } catch {} return; }
    if (f.startsWith("43")) {
      const m = /^43(\d+)(.*)/s.exec(f);
      if (m && this.acks.has(m[1])) { const r = this.acks.get(m[1]); this.acks.delete(m[1]); r(JSON.parse(m[2])[0]); }
      return;
    }
    if (!f.startsWith("42")) return;
    let ev, data;
    try { [ev, data] = JSON.parse(f.slice(2)); } catch { return; }
    this.log.push([ev, data]);
    const i = this.waiters.findIndex((w) => w.name === ev);
    if (i >= 0) { const [w] = this.waiters.splice(i, 1); clearTimeout(w.timer); w.res(data); return; }
    if (!this.pending.has(ev)) this.pending.set(ev, []);
    this.pending.get(ev).push(data);
  }
  emit(name, data) { this.ws.send("42" + JSON.stringify([name, data])); }
  emitAck(name, ...args) {
    const id = String(++this.seq);
    this.ws.send("42" + id + JSON.stringify([name, ...args]));
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.acks.delete(id); rej(new Error("ack timeout: " + name)); }, 3000);
      this.acks.set(id, (v) => { clearTimeout(timer); res(v); });
    });
  }
  next(name, ms = 3000) {
    const q = this.pending.get(name);
    if (q?.length) return Promise.resolve(q.shift());
    return new Promise((res, rej) => {
      const w = { name, res };
      w.timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        rej(new Error("timeout waiting for " + name));
      }, ms);
      this.waiters.push(w);
    });
  }
  collect(name) { return this.log.filter(([e]) => e === name).length; }
  close() { try { this.ws.close(); } catch {} }
}

const srv = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, PORT: String(PORT), NO_HTTPS: "1", ROOM_TTL_MS: "300" },
  stdio: "ignore",
});
const clients = [];
const connect = async (room) => { const c = new Client(room); clients.push(c); await c.open(); return c; };
let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log("ok  " + name); }
  catch (e) { failed++; console.log("FAIL  " + name + " :: " + (e?.message ?? e)); }
};

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await health()).ok) break; } catch {}
    await sleep(150);
  }
  assert.equal((await health()).ok, true, "server did not come up");

  let A1, A2, A3, B1;

  await check("1 join: first welcome hosts itself, second lists both, joined broadcast", async () => {
    A1 = await connect(RA);
    A1.emit("join", { name: "A1", el: "fire", color: "#d9482b" });
    const w1 = await A1.next("welcome");
    assert.equal(w1.host, w1.id);
    assert.equal(w1.id, A1.id);
    B1 = await connect(RB); // listening early so check 3 also covers A2's join
    A2 = await connect(RA);
    A2.emit("join", { name: "A2", el: "water", color: "#2e3f8f" });
    const w2 = await A2.next("welcome");
    assert.equal(Object.keys(w2.players).length, 2);
    assert.ok(w2.players[w1.id] && w2.players[w2.id]);
    assert.equal((await A1.next("joined")).id, w2.id);
  });

  await check("2 state relayed in-room as {id, s}", async () => {
    A1.emit("state", { x: 1 });
    const s = await A2.next("state");
    assert.equal(s.id, A1.id);
    assert.deepEqual(s.s, { x: 1 });
  });

  await check("3 rooms separate; codes case-insensitive", async () => {
    B1.emit("join", { name: "B1", el: "earth", color: "#2f8f6b" });
    await B1.next("welcome");
    A1.emit("state", { x: 2 });
    await sleep(300);
    assert.equal(B1.collect("state"), 0);
    assert.equal(B1.collect("joined"), 0);
    assert.equal((await roomInfo(RA)).players, 2);
    assert.equal((await roomInfo(RB)).players, 1);
    const lo = await roomInfo(RA.toLowerCase());
    assert.equal(lo.room, RA);
    assert.equal(lo.players, 2);
  });

  await check("4 direct ev delivered only within same room", async () => {
    A1.emit("ev", { to: B1.id, tag: "cross" });
    await sleep(200);
    assert.equal(B1.collect("ev"), 0);
    A1.emit("ev", { to: A2.id, tag: "direct" });
    const e = await A2.next("ev");
    assert.equal(e.tag, "direct");
    assert.equal(e.from, A1.id);
  });

  await check("5 second join from same page ignored", async () => {
    A1.emit("join", { name: "A1b", el: "wind", color: "#e0a020" });
    await sleep(150);
    assert.equal((await roomInfo(RA)).players, 2);
  });

  await check("6 host caps at 2, third joiner gets full", async () => {
    A1.emit("cap", { n: 2 });
    assert.equal((await A2.next("cap")).n, 2);
    A3 = await connect(RA);
    A3.emit("join", { name: "A3", el: "storm", color: "#888888" });
    await A3.next("full");
    assert.equal((await roomInfo(RA)).players, 2);
  });

  await check("7 state rate limit: 100 fast sends, at most 45 arrive", async () => {
    await sleep(1100); // let the 40/s window reset so the burst starts fresh
    const base = A2.collect("state");
    for (let i = 0; i < 100; i++) A1.emit("state", { x: i });
    await sleep(1200);
    const got = A2.collect("state") - base;
    assert.ok(got > 0 && got <= 45, `got ${got} states`);
  });

  await check("8 host migrates: survivor gets left + host", async () => {
    const old = A1.id;
    A1.close();
    assert.equal((await A2.next("left")).id, old);
    assert.equal((await A2.next("host")).id, A2.id);
  });

  await check("9 empty room cleaned up after TTL", async () => {
    const before = (await health()).rooms;
    B1.close();
    let after = before;
    for (let i = 0; i < 20 && after >= before; i++) { await sleep(100); after = (await health()).rooms; }
    assert.ok(after < before, `rooms ${before} -> ${after}`);
  });

  await check("10 clock ack returns server time", async () => {
    const t = await A2.emitAck("clock");
    assert.equal(typeof t, "number");
    assert.ok(Math.abs(Date.now() - t) < 5000, `clock off by ${Date.now() - t}ms`);
  });
} catch (e) {
  failed++;
  console.log("FAIL  setup :: " + (e?.message ?? e));
} finally {
  for (const c of clients) c.close();
  srv.kill();
}
if (failed) { console.log(failed + " check(s) FAILED"); process.exit(1); }
console.log("all net checks passed");
