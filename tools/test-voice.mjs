// voice.js: the voice chat engine against fake WebRTC / media / AudioContext / document classes and an in-memory
// signalling bus (the same send / onSignal shape the server relay gives). node tools/test-voice.mjs
import assert from 'node:assert/strict';
import { createVoice } from '../public/js/voice.js';

// ---- fakes ----
const live = new Set(), openPCs = new Set(), pcById = new Map();
let uidN = 0, nodesLive = 0;
class FakeTrack { constructor(kind = 'audio') { this.kind = kind; this.enabled = true; this.readyState = 'live'; live.add(this); } stop() { this.readyState = 'ended'; live.delete(this); } }
class FakeStream { constructor(tracks = [], sender = null) { this.tracks = tracks; this.sender = sender; } getTracks() { return this.tracks; } getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); } }
const mkTx = (direction) => ({ direction, mid: null, receiver: { track: { kind: 'audio' } },
  sender: { track: null, replaced: 0, replaceTrack(t) { this.track = t; this.replaced++; return Promise.resolve(); } } });
const later = () => new Promise((r) => setTimeout(r, 0));
const parse = (sdp, key) => Number((sdp.match(new RegExp(key + '=(\\d+)')) || [])[1] || 0);
class FakePC {
  constructor(cfg) {
    this.cfg = cfg; this.uid = ++uidN; this.signalingState = 'stable'; this.connectionState = 'new';
    this.localDescription = this.remoteDescription = null; this.tx = []; this.offers = 0; this.rollbacks = 0; this.cands = 0; this.iceGen = 0;
    this.remoteUid = 0; this.tracked = false; openPCs.add(this); pcById.set(this.uid, this);
  }
  _nn() { if (this._q) return; this._q = true; setTimeout(() => { this._q = false; if (!this.closed && this.signalingState === 'stable' && this.onnegotiationneeded) this.onnegotiationneeded(); }, 0); }
  addTransceiver(kind, o) { const t = mkTx(o.direction); this.tx.push(t); this._nn(); return t; }
  getTransceivers() { return this.tx; }
  _sdp(type) { return `v=0 uid=${this.uid} m=${this.tx.length} ice=${this.iceGen} t=${type}`; }
  async setLocalDescription(d) {
    await later(); if (this.closed) throw new Error('closed');
    if (d && d.type === 'rollback') { if (this.signalingState !== 'have-local-offer') throw new Error('bad rollback'); this.rollbacks++; this.signalingState = 'stable'; this.localDescription = null; return; }
    if (this.signalingState === 'stable' || this.signalingState === 'have-local-offer') { this.offers++; this.localDescription = { type: 'offer', sdp: this._sdp('offer') }; this.signalingState = 'have-local-offer'; }
    else if (this.signalingState === 'have-remote-offer') { this.localDescription = { type: 'answer', sdp: this._sdp('answer') }; this.signalingState = 'stable'; this._link(); }
    setTimeout(() => { if (this.closed || !this.onicecandidate) return;
      this.onicecandidate({ candidate: { candidate: 'candidate:1 1 udp 2122260223 127.0.0.1 ' + (5000 + this.uid) + ' typ host', sdpMid: '0', sdpMLineIndex: 0 } });
      this.onicecandidate({ candidate: null }); }, 0);
  }
  async setRemoteDescription(d) {
    await later(); if (this.closed) throw new Error('closed');
    if (d.type === 'offer') {
      if (this.signalingState !== 'stable') throw Object.assign(new Error('offer in state ' + this.signalingState), { name: 'InvalidStateError' });
      const m = parse(d.sdp, 'm'); while (this.tx.length < m) this.tx.push(mkTx('recvonly'));
      this.signalingState = 'have-remote-offer';
    } else {
      if (this.signalingState !== 'have-local-offer') throw Object.assign(new Error('answer in state ' + this.signalingState), { name: 'InvalidStateError' });
      this.signalingState = 'stable';
    }
    this.remoteDescription = d; this.remoteUid = parse(d.sdp, 'uid');
    if (d.type === 'answer') this._link();
  }
  _link() { const o = pcById.get(this.remoteUid); if (o && !o.closed && o.remoteUid === this.uid) { this._up(o); o._up(this); } }
  _up(other) {
    if (this.connectionState !== 'connected') { this.connectionState = 'connected'; this.onconnectionstatechange && this.onconnectionstatechange(); }
    if (!this.tracked && this.ontrack && other.tx[0]) { this.tracked = true; const rt = new FakeTrack(); live.delete(rt); this.ontrack({ track: rt, streams: [new FakeStream([], other.tx[0].sender)] }); }
  }
  async addIceCandidate(c) { if (!this.remoteDescription) throw new Error('no remote description'); this.cands++; }
  restartIce() { this.iceGen++; this._nn(); }
  fire(state) { this.connectionState = state; this.onconnectionstatechange && this.onconnectionstatechange(); }
  close() { this.closed = true; this.signalingState = 'closed'; this.connectionState = 'closed'; openPCs.delete(this); }
}
// loudness the analyser sees: a remote stream follows the other side's sender track, a local stream its own track
const loud = (s) => { const t = s.sender ? s.sender.track : s.tracks[0]; return t && t.enabled && t.readyState === 'live' ? 0.1 : 0; };
class FakeAC {
  constructor() { this.state = 'running'; FakeAC.made++; }
  createMediaStreamSource(stream) { nodesLive++; return { stream, connect(n) { n.src = this; }, disconnect() { if (!this.off) { this.off = true; nodesLive--; } } }; }
  createAnalyser() { return { fftSize: 2048, src: null, connect() {}, disconnect() {}, getFloatTimeDomainData(b) { b.fill(this.src ? loud(this.src.stream) : 0); } }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  close() { this.state = 'closed'; FakeAC.closed++; return Promise.resolve(); }
}
FakeAC.made = FakeAC.closed = 0;
function fakeDoc() {
  const d = { block: false, els: [], ls: new Map(),
    createElement(tag) { const a = { tag, srcObject: null, muted: false, volume: 1, playing: false, removed: false,
      play() { if (d.block) return Promise.reject(Object.assign(new Error('autoplay'), { name: 'NotAllowedError' })); a.playing = true; return Promise.resolve(); },
      pause() { a.playing = false; }, remove() { a.removed = true; } }; d.els.push(a); return a; },
    addEventListener(t, fn) { if (!d.ls.has(t)) d.ls.set(t, new Set()); d.ls.get(t).add(fn); },
    removeEventListener(t, fn) { d.ls.get(t) && d.ls.get(t).delete(fn); },
    dispatch(t) { const s = d.ls.get(t); if (!s) return; for (const fn of [...s]) { s.delete(fn); fn({ type: t }); } },
    count() { let n = 0; for (const s of d.ls.values()) n += s.size; return n; } };
  return d;
}

// ---- the bus: JSON round trip like socket.io, async delivery, size and rate bookkeeping ----
function room(ids, o = {}) {
  const v = new Map(), stats = { msgs: 0, maxLen: 0, kinds: {} };
  const docs = new Map();
  for (const id of ids) add(id);
  function add(id) {
    const doc = fakeDoc(); docs.set(id, doc);
    const voice = createVoice({ selfId: () => id, RTC: FakePC, AudioContext: FakeAC, doc,
      getMedia: o.getMedia || (async () => new FakeStream([new FakeTrack()])),
      send: (to, data) => { const s = JSON.stringify(data); stats.msgs++; stats.maxLen = Math.max(stats.maxLen, s.length); stats.kinds[data.k] = (stats.kinds[data.k] || 0) + 1;
        setTimeout(() => { const t = v.get(to); if (t) t.onSignal(id, JSON.parse(s)); }, 0); } });
    for (const [oid, ov] of v) { ov.peerJoined(id); voice.peerJoined(oid); }
    v.set(id, voice); return voice;
  }
  return { v, stats, docs, add, get: (id) => v.get(id) };
}
const settle = async (n = 120) => { for (let i = 0; i < n; i++) await later(); };
const connectedTo = (voice) => Object.values(voice.status().peers).filter((s) => s === 'connected').length;
const allConnected = (r) => { for (const voice of r.v.values()) assert.equal(connectedTo(voice), r.v.size - 1, 'peers ' + JSON.stringify(voice.status().peers)); };
const reset = () => { for (const pc of openPCs) pc.close(); for (const t of live) t.stop(); pcById.clear(); nodesLive = 0; };
const totalOffers = () => { let n = 0; for (const pc of pcById.values()) n += pc.offers; return n; };

const fails = []; let passed = 0;
async function test(name, fn) {
  reset();
  try { await fn(); passed++; console.log('ok -', name); }
  catch (e) { fails.push(name + ': ' + (e && e.message)); console.log('FAIL -', name, '\n   ', e && e.message); }
}

await test('two peers enable at the same instant (glare on enable) connect, one transceiver each', async () => {
  const r = room(['a', 'b']);
  await Promise.all([r.get('a').setEnabled(true), r.get('b').setEnabled(true)]);
  await settle(); allConnected(r);
  assert.equal(openPCs.size, 2); for (const pc of openPCs) { assert.equal(pc.tx.length, 1); assert.equal(pc.signalingState, 'stable'); assert.equal(pc.cfg.iceServers.length, 0); }
  assert.equal(r.get('a').enabled, true);
});
await test('six peers enable at the same time: 15 connections, each sees 5 connected', async () => {
  const r = room(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true)));
  await settle(); allConnected(r); assert.equal(openPCs.size, 30);
});
await test('six peers enable one after the other', async () => {
  const r = room(['f', 'a', 'e', 'b', 'd', 'c']);
  for (const x of r.v.values()) { await x.setEnabled(true); await settle(20); }
  await settle(); allConnected(r);
});
await test('late joiner: five connected, a sixth joins the room and enables later', async () => {
  const r = room(['k1', 'k2', 'k3', 'k4', 'k5']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  const z = r.add('k0'); await settle(20);
  assert.equal(Object.keys(z.status().peers).length, 0, 'not enabled: no connections');
  await z.setEnabled(true); await settle(); allConnected(r);
});
await test('renegotiation glare: both sides restart ICE at once, polite rolls back, both stable and connected', async () => {
  const r = room(['a', 'b']);
  await Promise.all([r.get('a').setEnabled(true), r.get('b').setEnabled(true)]); await settle();
  for (const pc of openPCs) pc.restartIce();
  await settle();
  let rb = 0; for (const pc of openPCs) { assert.equal(pc.signalingState, 'stable'); rb += pc.rollbacks; }
  assert.equal(rb, 1, 'exactly one rollback (the polite side)'); allConnected(r);
});
await test('ICE failure: one restart, then failed for that peer only', async () => {
  const r = room(['a', 'b', 'c']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  const a = r.get('a'), ev = []; a.on((e) => ev.push(e));
  const pc = [...openPCs][0];
  const before = pc.iceGen; pc.fire('failed');
  assert.equal(pc.iceGen, before + 1, 'restartIce called'); pc.fire('failed');
  const states = [...r.v.values()].flatMap((x) => Object.values(x.status().peers));
  assert.ok(states.includes('failed'), 'one peer reported failed ' + JSON.stringify(states));
  assert.equal(states.filter((s) => s === 'connected').length, 5, 'the rest still connected');
  // disconnected waits, then restarts from update()
  const pc2 = [...openPCs].find((p) => p !== pc && p.connectionState === 'connected'); const g = pc2.iceGen; pc2.fire('disconnected');
  for (const x of r.v.values()) x.update(0.5); assert.equal(pc2.iceGen, g, 'no restart at 0.5 s');
  for (let i = 0; i < 10; i++) for (const x of r.v.values()) x.update(0.5); assert.equal(pc2.iceGen, g + 1, 'restart after waiting');
});
await test('peer leaves and rejoins; disable and enable again reconnects', async () => {
  const r = room(['a', 'b', 'c']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  const c = r.get('c'); c.dispose(); r.v.delete('c'); for (const x of r.v.values()) x.peerLeft('c');
  await settle(); assert.equal(openPCs.size, 2, 'only a-b left'); allConnected(r);
  const c2 = r.add('c2'); await c2.setEnabled(true); await settle(); allConnected(r); assert.equal(openPCs.size, 6);
  const b = r.get('b'); await b.setEnabled(false); await settle();
  assert.equal(connectedTo(r.get('a')), 1, 'a dropped b on bye'); assert.equal(openPCs.size, 2);
  await b.setEnabled(true); await settle(); allConnected(r); assert.equal(openPCs.size, 6);
});
await test('mic permission denied: ok false, plain reason, mic stays off', async () => {
  const r = room(['a', 'b'], { getMedia: () => Promise.reject(Object.assign(new Error('nope'), { name: 'NotAllowedError' })) });
  const a = r.get('a'); const res = await a.setMic('open');
  assert.equal(res.ok, false); assert.match(res.reason, /permission was denied/); assert.equal(a.mic, 'off'); assert.equal(a.talking, false);
  assert.equal(a.enabled, true, 'setMic enabled voice for the caller');
  const r2 = room(['x', 'y'], { getMedia: () => Promise.reject(Object.assign(new Error('none'), { name: 'NotFoundError' })) });
  assert.match((await r2.get('x').setMic('ptt')).reason, /No microphone/);
  assert.equal((await a.setMic('loud')).ok, false, 'bad mode refused');
});
await test('mic changes use replaceTrack, never a new offer; off stops the device', async () => {
  const r = room(['a', 'b', 'c']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  const offers = totalOffers(), a = r.get('a');
  assert.equal((await a.setMic('open')).ok, true); await settle(20);
  assert.equal(a.mic, 'open'); assert.equal(a.talking, true);
  const t = [...live].find((x) => x.kind === 'audio' && x.enabled);
  const senders = [...openPCs].map((p) => p.tx[0].sender).filter((s) => s.track === t);
  assert.equal(senders.length, 2, 'my track on both my connections');
  await a.setMic('ptt'); await a.setMic('open'); await a.setMic('off'); await settle(20);
  assert.equal(totalOffers(), offers, 'no renegotiation'); assert.equal(t.readyState, 'ended', 'device released');
  for (const s of senders) assert.equal(s.track, null);
  assert.equal(a.mic, 'off');
  await a.setMic('open'); await settle(); const late = r.add('d'); await late.setEnabled(true); await settle();
  const t2 = [...live].find((x) => x.enabled && x !== t && [...openPCs].some((p) => p.tx[0] && p.tx[0].sender.track === x));
  assert.equal([...openPCs].filter((p) => p.tx[0].sender.track === t2).length, 3, 'a late joiner gets my live mic too');
});
await test('push to talk toggles track.enabled', async () => {
  const r = room(['a', 'b']); const a = r.get('a');
  await a.setMic('ptt'); const t = [...live][0];
  assert.equal(t.enabled, false); assert.equal(a.talking, false);
  a.ptt(true); assert.equal(t.enabled, true); assert.equal(a.talking, true);
  a.ptt(false); assert.equal(t.enabled, false);
  await a.setMic('open'); assert.equal(t.enabled, true); a.ptt(false); assert.equal(t.enabled, true, 'ptt key ignored in open mode');
});
await test('speaking levels: open mic is heard, mic off is silent, muted reads 0, self level', async () => {
  const r = room(['a', 'b', 'c']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  const a = r.get('a'), b = r.get('b'); await a.setMic('open'); await settle(20);
  for (let i = 0; i < 20; i++) for (const x of r.v.values()) x.update(0.05);
  assert.ok(b.speaking('a') > 0.3, 'b hears a: ' + b.speaking('a')); assert.ok(b.speaking('c') < 0.01, 'c silent');
  assert.ok(a.speaking('a') > 0.3, 'self level'); assert.equal(b.speaking('b'), 0, 'my own level is 0 while not talking');
  await a.setMic('ptt'); for (let i = 0; i < 60; i++) b.update(0.05);
  assert.ok(b.speaking('a') < 0.01, 'ptt released: level decays ' + b.speaking('a'));
  b.setMuted('a', true); assert.equal(b.isMuted('a'), true); assert.equal(b.speaking('a'), 0);
});
await test('mute and master volume reach the audio elements', async () => {
  const r = room(['a', 'b', 'c']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  const b = r.get('b'), els = r.docs.get('b').els; assert.equal(els.length, 2);
  for (const e of els) { assert.ok(e.srcObject, 'stream attached'); assert.equal(e.autoplay, true); assert.equal(e.playsInline, true); assert.equal(e.playing, true); }
  b.setMuted('a', true); assert.equal(els.filter((e) => e.muted).length, 1);
  b.setMuted('a', false); assert.equal(els.filter((e) => e.muted).length, 0);
  b.setVolume(0.3); assert.equal(b.volume, 0.3); for (const e of els) assert.equal(e.volume, 0.3);
  b.setVolume(7); assert.equal(b.volume, 1); b.setVolume('x'); assert.equal(b.volume, 0);
});
await test('autoplay blocked: retried on the next pointerdown, and from update()', async () => {
  const r = room(['a', 'b']); const d = r.docs.get('b'); d.block = true;
  await Promise.all([r.get('a').setEnabled(true), r.get('b').setEnabled(true)]); await settle();
  assert.equal(d.els[0].playing, false); assert.ok(d.count() >= 1, 'gesture listeners armed');
  d.block = false; d.dispatch('pointerdown'); await settle(5); assert.equal(d.els[0].playing, true);
  const r2 = room(['x', 'y']); const d2 = r2.docs.get('y'); d2.block = true;
  await Promise.all([r2.get('x').setEnabled(true), r2.get('y').setEnabled(true)]); await settle();
  d2.block = false; for (let i = 0; i < 30; i++) r2.get('y').update(0.05); await settle(5); assert.equal(d2.els[0].playing, true);
});
await test('signals from unknown ids, garbage, and signals while disabled are ignored', async () => {
  const r = room(['a', 'b']); const a = r.get('a'), b = r.get('b');
  b.onSignal('a', { k: 'hello' }); await settle(); assert.equal(openPCs.size, 0, 'b not enabled: hello ignored');
  await a.setEnabled(true); await b.setEnabled(true); await settle(); const n = openPCs.size;
  const junk = [null, undefined, 42, 'x', [], {}, { k: 7 }, { k: 'sdp' }, { k: 'sdp', d: { type: 'offer', sdp: 5 } }, { k: 'sdp', d: { type: 'pranswer', sdp: 'x' } },
    { k: 'sdp', d: { type: 'offer', sdp: 'x'.repeat(20000) } }, { k: 'sdp', d: { type: 'answer', sdp: 'v=0 uid=999' } }, { k: 'ice', c: null }, { k: 'ice', c: { candidate: 3 } },
    { k: 'ice', c: { candidate: 'y'.repeat(5000) } }, { k: 'what' }];
  for (const j of junk) { a.onSignal('b', j); a.onSignal('zzz', { k: 'hello' }); a.onSignal(null, j); a.onSignal({}, j); }
  a.onSignal('zzz', { k: 'sdp', d: { type: 'offer', sdp: 'v=0 uid=1 m=1' } });
  await settle(); assert.equal(openPCs.size, n, 'no new connections'); allConnected(r);
});
await test('every call is safe before selfId, after dispose, and twice', async () => {
  let me = null; const v = createVoice({ selfId: () => me, RTC: FakePC, AudioContext: FakeAC, doc: fakeDoc(), send() { throw new Error('socket gone'); }, getMedia: async () => new FakeStream([new FakeTrack()]) });
  v.peerJoined('q'); await v.setEnabled(true); await v.setEnabled(true); v.update(0.016); v.update(NaN); v.speaking(null); v.speaking('q'); v.ptt(true);
  me = 'm'; v.peerJoined('q'); v.peerJoined('q'); v.onSignal('q', { k: 'hi' }); await settle();
  v.dispose(); v.dispose(); v.update(0.1); v.peerJoined('x'); v.peerLeft('x'); v.setMuted('x', true); v.setVolume(0.5); v.ptt(false); v.onSignal('q', { k: 'hello' });
  assert.equal((await v.setEnabled(true)).ok, false); assert.equal((await v.setMic('open')).ok, false); assert.equal(v.status().enabled, false);
  const none = createVoice({ RTC: undefined, AudioContext: undefined, doc: undefined, getMedia: async () => null });
  assert.equal(none.supported().ok, false); assert.match(none.supported().reason, /no voice chat support/); assert.equal((await none.setMic('open')).ok, false);
});
await test('dispose releases everything: no open connections, no live tracks, nodes, elements or listeners', async () => {
  const r = room(['a', 'b', 'c', 'd']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  for (const x of r.v.values()) await x.setMic('open'); await settle();
  for (const x of r.v.values()) x.update(0.05);
  assert.ok(openPCs.size === 12 && live.size >= 4 && nodesLive > 0);
  const closedBefore = FakeAC.closed;
  for (const x of r.v.values()) x.dispose(); await settle();
  assert.equal(openPCs.size, 0); assert.equal(live.size, 0, 'mic tracks stopped');
  assert.equal(nodesLive, 0, 'audio nodes disconnected'); assert.equal(FakeAC.closed - closedBefore, 4, 'contexts closed');
  for (const d of r.docs.values()) { assert.equal(d.count(), 0, 'listeners removed'); for (const e of d.els) { assert.equal(e.srcObject, null); assert.equal(e.removed, true); } }
});
await test('no growth after many enable/disable and join/leave cycles', async () => {
  const r = room(['a', 'b', 'c']); const a = r.get('a');
  for (let i = 0; i < 25; i++) {
    await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await a.setMic(i % 2 ? 'ptt' : 'open'); await settle(40);
    const j = r.add('j' + i); await j.setEnabled(true); await settle(40);
    j.dispose(); r.v.delete('j' + i); for (const x of r.v.values()) x.peerLeft('j' + i);
    await Promise.all([...r.v.values()].map((x) => x.setEnabled(false))); await settle(10);
  }
  assert.equal(openPCs.size, 0); assert.equal(live.size, 0, 'mic tracks stopped');
  for (const x of r.v.values()) { assert.deepEqual(x.status().peers, {}); assert.equal(x.mic, 'off'); }
  assert.equal(nodesLive, 0, 'nodes ' + nodesLive);
  for (const d of r.docs.values()) assert.equal(d.count(), 0);
});
await test('every message under the 12,000 character limit, and few messages per connection', async () => {
  const r = room(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  await Promise.all([...r.v.values()].map((x) => x.setEnabled(true))); await settle();
  assert.ok(r.stats.maxLen < 12000, 'max ' + r.stats.maxLen);
  assert.ok(r.stats.msgs / 15 < 12, 'messages per connection ' + (r.stats.msgs / 15).toFixed(1) + ' ' + JSON.stringify(r.stats.kinds));
});

if (fails.length) { console.log('\n' + fails.length + ' FAILED:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('\nPASS test-voice (' + passed + ' checks)');
