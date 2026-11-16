export function createCombo(table, opts = {}) {
  const gap = opts.gap ?? 0.55;
  const mashWin = opts.mashWin ?? 0.5;
  let hist = '';
  let ctx = null;
  let lastT = -Infinity;
  let ls = [];

  function press(tok, t, air) {
    if (tok !== 'L' && tok !== 'H' && tok !== 'K') return null;      // L Strike, H Heavy tap, K Kick
    const c = air ? 'air' : 'ground';
    if (t - lastT > gap || c !== ctx) hist = '';
    hist += tok;
    ctx = c;
    lastT = t;
    if (tok === 'L') {
      ls.push(t);
      const cutoff = t - mashWin;
      while (ls.length && ls[0] < cutoff) ls.shift();
    }
    let m = table.find(e => e.ctx === ctx && e.seq === hist);
    if (m) return { id: m.id, k: m.k, n: hist.length };
    hist = tok;
    m = table.find(e => e.ctx === ctx && e.seq === hist);
    return m ? { id: m.id, k: m.k, n: hist.length } : null;
  }

  function mash(t) {
    const lo = t - mashWin;
    let c = 0;
    for (const x of ls) if (x >= lo && x <= t) c++;
    return c;
  }

  function reset() {
    hist = '';
    ctx = null;
    lastT = -Infinity;
    ls = [];
  }

  function seq() {
    return hist;
  }

  return { press, mash, reset, seq };
}
