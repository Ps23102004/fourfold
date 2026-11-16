// voice.js: voice chat between the players. Mesh: one RTCPeerConnection to each other player (at most 5), audio goes
// straight between the browsers; only the small offers, answers and candidates travel through the server (send / onSignal).
// Who calls whom: both sides say {k:'hello'} when they enable; the impolite side (larger id) answers a hello by creating
// the connection and offering, the polite side answers with {k:'hi'} so the impolite side offers. Only the impolite side
// adds the audio transceiver, so the first negotiation never collides; later renegotiation (ICE restart) can collide and
// is handled by the perfect negotiation pattern (polite rolls back, impolite ignores the colliding offer).
// The microphone is one sender per connection: sender.replaceTrack(track | null), never a renegotiation.

const SDP_MAX = 11000, CAND_MAX = 1500;                      // the server drops messages over 12,000 characters
const MODES = ['off', 'ptt', 'open'];
const DISCONNECT_WAIT = 4;                                   // seconds of 'disconnected' before an ICE restart
const BLOCKED_RETRY = 1;                                     // seconds between play() retries while autoplay blocks us
const MEDIA_DEFAULT = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });

export function createVoice(opts = {}) {
  const selfId = typeof opts.selfId === 'function' ? opts.selfId : () => null;
  const sendRaw = typeof opts.send === 'function' ? opts.send : () => {};
  const iceServers = Array.isArray(opts.iceServers) ? opts.iceServers : [];
  const RTC = 'RTC' in opts ? opts.RTC : globalThis.RTCPeerConnection;
  const getMedia = opts.getMedia || MEDIA_DEFAULT;
  const AC = 'AudioContext' in opts ? opts.AudioContext : (globalThis.AudioContext || globalThis.webkitAudioContext);
  const doc = 'doc' in opts ? opts.doc : globalThis.document;

  const known = new Set();          // players in the room (peerJoined / peerLeft)
  const greeted = new Set();        // players I said hello to since I enabled
  const peers = new Map();          // id -> connection record
  const muted = new Set();
  const chains = new Map();         // id -> promise of the signals being handled, in arrival order
  const listeners = [];
  let enabled = false, disposed = false, mic = 'off', pttDown = false, volume = 1;
  let ctx = null, stream = null, track = null, micPending = null, micGen = 0;
  let selfMeter = null, selfLevel = 0, gestureArmed = false, frameDt = 0;

  const emit = (ev) => { for (const fn of listeners) { try { fn(ev); } catch (e) { console.error(e); } } };
  const send = (id, data) => { try { sendRaw(id, data); } catch (e) { console.warn('voice send', e); } };
  const talkingNow = () => mic === 'open' || (mic === 'ptt' && pttDown);
  const polite = (id) => String(selfId()) < String(id);

  function supported() {
    if (disposed) return { ok: false, reason: 'Voice was shut down' };
    if (typeof RTC !== 'function') return { ok: false, reason: 'This browser has no voice chat support (WebRTC)' };
    if (globalThis.isSecureContext === false) return { ok: false, reason: 'Voice needs https or localhost: open the https link shown in the lobby' };
    if (!opts.getMedia && !(globalThis.navigator && navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return { ok: false, reason: 'This browser has no microphone support' };
    return { ok: true, reason: '' };
  }

  // ---- level meters: one AnalyserNode per stream, RMS of the waveform, fast attack and slow release ----
  function meter(s) {
    if (!ctx || !s) return null;
    try {
      const src = ctx.createMediaStreamSource(s), an = ctx.createAnalyser();
      an.fftSize = 256; src.connect(an);                       // not connected to the speakers: the <audio> element plays it
      return { src, an, buf: new Float32Array(an.fftSize) };
    } catch (e) { return null; }
  }
  function unmeter(m) { if (!m) return; try { m.src.disconnect(); m.an.disconnect(); } catch (e) {} m.src = m.an = m.buf = null; }
  function readLevel(m, prev, dt) {
    if (!m || !m.an) return prev * Math.exp(-dt * 4);
    m.an.getFloatTimeDomainData(m.buf);
    let sum = 0; for (let i = 0; i < m.buf.length; i++) sum += m.buf[i] * m.buf[i];
    const target = Math.min(1, Math.sqrt(sum / m.buf.length) * 5);       // a normal speaking voice is about 0.05..0.2 RMS
    const k = target > prev ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 4);
    return prev + (target - prev) * k;
  }

  // ---- autoplay: play() can be refused until the player clicks or presses a key ----
  function onGesture() {
    gestureArmed = false;
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    peers.forEach(tryPlay);
  }
  function armGesture() {
    if (gestureArmed || !doc || !doc.addEventListener) return;
    gestureArmed = true;
    doc.addEventListener('pointerdown', onGesture, { once: true });
    doc.addEventListener('keydown', onGesture, { once: true });
  }
  function disarmGesture() {
    if (!gestureArmed || !doc) return;
    gestureArmed = false;
    doc.removeEventListener('pointerdown', onGesture, { once: true });
    doc.removeEventListener('keydown', onGesture, { once: true });
  }
  function tryPlay(p) {
    if (!p.audio || !p.blocked) return;
    p.retry = BLOCKED_RETRY;
    let r; try { r = p.audio.play(); } catch (e) { r = null; }
    if (r && r.then) r.then(() => { p.blocked = false; }, () => { p.blocked = true; armGesture(); });
    else p.blocked = false;
  }

  // ---- connections ----
  function setState(p, state) {
    if (p.state === state) return;
    p.state = state; emit({ type: 'peer', id: p.id, state });
  }
  function sendTrackTo(p) {
    if (!p.tx || p.closed) return;
    try { const r = p.tx.sender.replaceTrack(track); if (r && r.catch) r.catch(() => {}); } catch (e) {}
  }
  function createPeer(id, offerer) {
    let pc; try { pc = new RTC({ iceServers }); } catch (e) { emit({ type: 'error', text: 'Could not start voice to a player' }); return null; }
    const p = { id, pc, tx: null, polite: polite(id), makingOffer: false, ignoreOffer: false, state: '',
      audio: null, stream: null, meter: null, level: 0, blocked: false, retry: 0, restarted: false, discT: 0, closed: false };
    peers.set(id, p);
    setState(p, 'connecting');
    pc.onnegotiationneeded = async () => {
      if (p.closed) return;
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        if (!p.closed) sendSdp(p, pc.localDescription);
      } catch (e) { console.warn('voice offer', e); } finally { p.makingOffer = false; }
    };
    pc.onicecandidate = (e) => {
      if (p.closed || !e.candidate) return;                          // null = end of candidates: nothing to tell
      const c = e.candidate, cand = { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex };
      if (typeof cand.candidate === 'string' && cand.candidate.length <= CAND_MAX) send(id, { k: 'ice', c: cand });
    };
    pc.ontrack = (e) => attachRemote(p, (e.streams && e.streams[0]) || (globalThis.MediaStream ? new MediaStream([e.track]) : null));
    pc.onconnectionstatechange = () => {
      if (p.closed) return;
      const s = pc.connectionState;
      if (s === 'connected') { p.restarted = false; p.discT = 0; setState(p, 'connected'); }
      else if (s === 'disconnected') p.discT = DISCONNECT_WAIT;    // counted down in update(); often recovers by itself
      else if (s === 'failed') iceFailed(p);
    };
    if (offerer) { try { p.tx = pc.addTransceiver('audio', { direction: 'sendrecv' }); sendTrackTo(p); } catch (e) { console.warn('voice transceiver', e); } }
    return p;
  }
  function iceFailed(p) {
    p.discT = 0;
    if (!p.restarted && typeof p.pc.restartIce === 'function') { p.restarted = true; setState(p, 'connecting'); p.pc.restartIce(); }
    else setState(p, 'failed');                                      // the other connections keep working
  }
  function sendSdp(p, d) {
    if (!d || typeof d.sdp !== 'string') return;
    if (d.sdp.length > SDP_MAX) { emit({ type: 'error', text: 'Voice setup message too large' }); return; }
    send(p.id, { k: 'sdp', d: { type: d.type, sdp: d.sdp } });
  }
  function attachRemote(p, s) {
    if (p.closed || !s || p.stream === s) return;
    p.stream = s;
    if (doc && doc.createElement && !p.audio) {
      const a = p.audio = doc.createElement('audio');
      a.autoplay = true; a.playsInline = true;
    }
    if (p.audio) {
      p.audio.srcObject = s; p.audio.muted = muted.has(p.id); p.audio.volume = volume;
      p.blocked = true; tryPlay(p);                                  // needed in Chrome for the analyser to see data too
    }
    unmeter(p.meter); p.meter = meter(s);
  }
  function closePeer(p, sayBye) {
    if (p.closed) return;
    p.closed = true;
    if (sayBye) send(p.id, { k: 'bye' });
    const pc = p.pc;
    pc.onnegotiationneeded = pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = null;
    try { pc.close(); } catch (e) {}
    if (p.audio) { try { p.audio.pause(); } catch (e) {} p.audio.srcObject = null; if (p.audio.remove) p.audio.remove(); }
    unmeter(p.meter);
    p.pc = p.tx = p.audio = p.stream = p.meter = null;
    peers.delete(p.id);
    emit({ type: 'peer', id: p.id, state: 'closed' });
  }

  async function handle(id, data) {
    if (!enabled || disposed) return;
    const k = data.k;
    let p = peers.get(id);
    if (k === 'bye') { if (p) closePeer(p, false); return; }
    if (k === 'hello' || k === 'hi') {
      if (k === 'hello' && p) { closePeer(p, false); p = null; }    // they restarted voice: start over
      if (p) return;
      if (polite(id)) { if (k === 'hello') send(id, { k: 'hi' }); }
      else createPeer(id, true);
      return;
    }
    if (k === 'sdp') {
      const d = data.d;
      if (!d || (d.type !== 'offer' && d.type !== 'answer') || typeof d.sdp !== 'string' || d.sdp.length > SDP_MAX) return;
      if (!p) { if (d.type !== 'offer') return; p = createPeer(id, false); if (!p) return; }
      const pc = p.pc;
      if (d.type === 'answer' && pc.signalingState !== 'have-local-offer') return;   // stale answer
      const collision = d.type === 'offer' && (p.makingOffer || pc.signalingState !== 'stable');
      p.ignoreOffer = !p.polite && collision;
      if (p.ignoreOffer) return;
      if (collision) await pc.setLocalDescription({ type: 'rollback' });
      if (p.closed) return;
      await pc.setRemoteDescription({ type: d.type, sdp: d.sdp });
      if (p.closed) return;
      if (d.type === 'offer') {
        if (!p.tx) {                                                  // the offerer's transceiver arrived with the offer
          p.tx = pc.getTransceivers().find((t) => t.receiver && t.receiver.track && t.receiver.track.kind === 'audio') || null;
          if (p.tx) { p.tx.direction = 'sendrecv'; sendTrackTo(p); }
        }
        await pc.setLocalDescription();
        if (!p.closed) sendSdp(p, pc.localDescription);
      }
      return;
    }
    if (k === 'ice') {
      const c = data.c;
      if (!p || !c || typeof c.candidate !== 'string' || c.candidate.length > CAND_MAX) return;
      try { await p.pc.addIceCandidate({ candidate: c.candidate, sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null }); }
      catch (e) { if (!p.ignoreOffer && !p.closed) console.warn('voice candidate', e); }
    }
  }

  function onSignal(fromId, data) {
    if (!enabled || disposed || typeof fromId !== 'string' || !known.has(fromId)) return;
    if (!data || typeof data !== 'object' || typeof data.k !== 'string') return;
    // one chain per player, so a candidate never overtakes the offer it belongs to
    const run = () => handle(fromId, data).catch((e) => console.warn('voice signal', e));
    const next = (chains.get(fromId) || Promise.resolve()).then(run);
    chains.set(fromId, next);
    next.then(() => { if (chains.get(fromId) === next) chains.delete(fromId); });
  }

  function hello(id) {
    if (!enabled || greeted.has(id) || !selfId()) return;
    greeted.add(id); send(id, { k: 'hello' });
  }

  // ---- public ----
  async function setEnabled(on) {
    if (disposed) return { ok: false, reason: 'Voice was shut down' };
    if (!on) {
      if (!enabled) return { ok: true, reason: '' };
      enabled = false;
      peers.forEach((p) => closePeer(p, true));
      greeted.clear();
      releaseMic();
      disarmGesture();
      emit({ type: 'enabled', on: false });
      return { ok: true, reason: '' };
    }
    if (enabled) return { ok: true, reason: '' };
    const sup = supported();
    if (!sup.ok) return sup;
    if (!ctx && AC) { try { ctx = new AC(); } catch (e) { ctx = null; } }  // meters only: voice works without it
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (ctx && ctx.state === 'suspended') armGesture();
    enabled = true;
    emit({ type: 'enabled', on: true });
    for (const id of known) hello(id);
    return { ok: true, reason: '' };
  }

  function releaseMic() {
    micGen++;
    const had = mic !== 'off';
    mic = 'off';
    if (stream) { for (const t of stream.getTracks()) { try { t.stop(); } catch (e) {} } }
    stream = track = null;
    unmeter(selfMeter); selfMeter = null; selfLevel = 0;
    peers.forEach(sendTrackTo);
    if (had) emit({ type: 'mic', mode: 'off' });
  }

  async function setMic(mode) {
    if (disposed) return { ok: false, reason: 'Voice was shut down' };
    if (!MODES.includes(mode)) return { ok: false, reason: 'Unknown microphone mode' };
    if (mode === 'off') { releaseMic(); return { ok: true, reason: '' }; }
    if (!enabled) { const r = await setEnabled(true); if (!r.ok) return r; }
    if (!stream) {
      const gen = micGen;
      if (!micPending) micPending = Promise.resolve().then(getMedia).finally(() => { micPending = null; });
      let s;
      try { s = await micPending; }
      catch (e) {
        const n = e && e.name;
        const reason = n === 'NotAllowedError' || n === 'SecurityError' ? 'Microphone permission was denied (allow it in the browser address bar)'
          : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'No microphone found'
          : n === 'NotReadableError' ? 'The microphone is busy in another app' : 'Could not open the microphone';
        emit({ type: 'error', text: reason });
        return { ok: false, reason };
      }
      if (gen !== micGen || !enabled || disposed) {                 // turned off while the browser was asking
        if (s && !stream) for (const t of s.getTracks()) t.stop();
        return { ok: false, reason: 'Microphone was turned off' };
      }
      if (!stream) {
        const t = s && s.getAudioTracks && s.getAudioTracks()[0];
        if (!t) { if (s) for (const x of s.getTracks()) x.stop(); return { ok: false, reason: 'No microphone found' }; }
        stream = s; track = t;
        selfMeter = meter(s);
        peers.forEach(sendTrackTo);
      }
    }
    mic = mode;
    track.enabled = talkingNow();
    emit({ type: 'mic', mode });
    return { ok: true, reason: '' };
  }

  function tick(p) {
    if (p.blocked && p.audio && (p.retry -= frameDt) <= 0) tryPlay(p);
    if (p.discT > 0 && (p.discT -= frameDt) <= 0 && p.pc && p.pc.connectionState === 'disconnected') iceFailed(p);
    p.level = readLevel(p.meter, p.level, frameDt);
  }

  const voice = {
    supported,
    get enabled() { return enabled; },
    get mic() { return mic; },
    get talking() { return enabled && talkingNow(); },
    get volume() { return volume; },
    setEnabled,
    setMic,
    ptt(down) { pttDown = !!down; if (track) track.enabled = talkingNow(); },
    peerJoined(id) {
      if (disposed || typeof id !== 'string' || !id || id === selfId()) return;
      known.add(id); hello(id);
    },
    peerLeft(id) {
      known.delete(id); greeted.delete(id); muted.delete(id);
      const p = peers.get(id); if (p) closePeer(p, false);
    },
    onSignal,
    speaking(id) {
      if (id != null && id === selfId()) return enabled && talkingNow() ? selfLevel : 0;
      const p = peers.get(id); return p && !muted.has(id) ? p.level : 0;
    },
    setMuted(id, m) {
      if (m) muted.add(id); else muted.delete(id);
      const p = peers.get(id); if (p && p.audio) p.audio.muted = !!m;
    },
    isMuted(id) { return muted.has(id); },
    setVolume(v) {
      volume = Math.max(0, Math.min(1, Number(v) || 0));
      peers.forEach((p) => { if (p.audio) p.audio.volume = volume; });
    },
    status() {
      const s = supported(), out = {};
      peers.forEach((p) => { out[p.id] = p.state; });
      return { enabled, mic, talking: voice.talking, supported: s.ok, reason: s.reason, peers: out };
    },
    update(dt) {
      if (!enabled || disposed) return;
      frameDt = dt > 0 && dt < 1 ? dt : 0.016;
      peers.forEach(tick);
      selfLevel = talkingNow() ? readLevel(selfMeter, selfLevel, frameDt) : 0;
    },
    on(fn) { if (typeof fn === 'function') listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    dispose() {
      if (disposed) return;
      if (enabled) { enabled = false; peers.forEach((p) => closePeer(p, true)); }
      releaseMic();
      disarmGesture();
      disposed = true;
      if (ctx) { try { ctx.close(); } catch (e) {} ctx = null; }
      known.clear(); greeted.clear(); muted.clear(); listeners.length = 0;
    },
  };
  return voice;
}

// A synthetic microphone for tests and dev: a tone at moderate level. Stopping its track also closes its AudioContext.
export function fakeMicStream(AudioContextCtor = globalThis.AudioContext, freq = 440) {
  const ac = new AudioContextCtor(), osc = ac.createOscillator(), gain = ac.createGain(), dest = ac.createMediaStreamDestination();
  osc.frequency.value = freq; gain.gain.value = 0.2;
  osc.connect(gain); gain.connect(dest); osc.start();
  if (ac.state === 'suspended' && ac.resume) ac.resume().catch(() => {});
  const t = dest.stream.getAudioTracks()[0];
  if (t) { const stop = t.stop.bind(t); t.stop = () => { stop(); try { osc.stop(); ac.close(); } catch (e) {} }; }
  return dest.stream;
}
