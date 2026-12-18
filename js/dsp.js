/* BeatPad — DSP: drum-kit synthesis, reverb IR, time-stretch, pitch-shift, slicing helpers */
(function () {
'use strict';
const SR = 44100;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- buffers ---------- */
function makeBuffer(channels, sr) {
  const b = new AudioBuffer({length: Math.max(1, channels[0].length), numberOfChannels: channels.length, sampleRate: sr});
  channels.forEach((d, i) => b.copyToChannel(d, i));
  return b;
}
function chans(buf) { const a = []; for (let c = 0; c < buf.numberOfChannels; c++) a.push(buf.getChannelData(c)); return a; }
function mono(buf) {
  const n = buf.length, out = new Float32Array(n), cs = chans(buf);
  for (const d of cs) for (let i = 0; i < n; i++) out[i] += d[i] / cs.length;
  return out;
}
function normalizeInPlace(b, target = .9) {
  let pk = 0; const cs = chans(b);
  for (const d of cs) for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; }
  if (pk > 0) { const k = target / pk; for (const d of cs) for (let i = 0; i < d.length; i++) d[i] *= k; }
  return b;
}
function normalized(buf, target = .95) {
  const out = makeBuffer(chans(buf).map(d => d.slice()), buf.sampleRate);
  return normalizeInPlace(out, target);
}
function crop(buf, s, e) {
  const a = Math.floor(s * buf.length), z = Math.max(a + 1, Math.floor(e * buf.length));
  return makeBuffer(chans(buf).map(d => d.slice(a, z)), buf.sampleRate);
}
function reversed(buf) { return makeBuffer(chans(buf).map(d => d.slice().reverse()), buf.sampleRate); }
function faded(buf, ms = 8) {
  const out = makeBuffer(chans(buf).map(d => d.slice()), buf.sampleRate);
  const n = Math.min(Math.floor(buf.sampleRate * ms / 1000), Math.floor(out.length / 2));
  for (const d of chans(out)) for (let i = 0; i < n; i++) { const g = i / n; d[i] *= g; d[d.length - 1 - i] *= g; }
  return out;
}
function resample(data, outLen) {
  const out = new Float32Array(outLen), r = (data.length - 1) / Math.max(1, outLen - 1);
  for (let i = 0; i < outLen; i++) { const x = i * r, i0 = Math.floor(x), f = x - i0; out[i] = data[i0] * (1 - f) + (data[i0 + 1] || 0) * f; }
  return out;
}

/* ---------- WSOLA time-stretch (ratio = new length / old length) ---------- */
function stretch(buf, ratio) {
  ratio = clamp(ratio, .25, 4);
  const sr = buf.sampleRate, N = 2 * Math.round(sr * .023), Hs = N / 2, Ha = Hs / ratio, tol = Math.round(N / 4);
  const inLen = buf.length, outLen = Math.max(1, Math.round(inLen * ratio));
  const src = chans(buf), m = mono(buf);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
  const out = src.map(() => new Float32Array(outLen + N)), norm = new Float32Array(outLen + N);
  let prev = 0;
  for (let k = 0; k * Hs < outLen; k++) {
    const nominal = Math.round(k * Ha);
    let pos = nominal;
    if (k > 0) {
      const target = prev + Hs; let best = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = nominal + d; if (p < 0 || p + Hs >= inLen) continue;
        let s = 0; for (let i = 0; i < Hs; i += 4) s += (m[target + i] || 0) * m[p + i];
        if (s > best) { best = s; pos = p; }
      }
    }
    pos = clamp(pos, 0, Math.max(0, inLen - 1)); const o = k * Hs;
    for (let c = 0; c < src.length; c++) { const S = src[c], O = out[c]; for (let i = 0; i < N && pos + i < inLen; i++) O[o + i] += S[pos + i] * win[i]; }
    for (let i = 0; i < N; i++) norm[o + i] += win[i];
    prev = pos;
  }
  for (const O of out) for (let i = 0; i < outLen; i++) if (norm[i] > 1e-3) O[i] /= norm[i];
  return makeBuffer(out.map(O => O.slice(0, outLen)), sr);
}
function pitchShift(buf, semis) {
  if (!semis) return buf;
  const r = Math.pow(2, semis / 12), s = stretch(buf, r);
  return makeBuffer(chans(s).map(d => resample(d, buf.length)), buf.sampleRate);
}

/* ---------- onset / transient detection, returns fractions of the whole buffer ---------- */
function detectOnsets(buf, s0, e0, sens, max) {
  const m = mono(buf), sr = buf.sampleRate, a = Math.floor(s0 * m.length), z = Math.floor(e0 * m.length);
  const hop = 256, win = 512, energies = [];
  for (let i = a; i + win < z; i += hop) { let e = 0; for (let j = 0; j < win; j++) e += m[i + j] * m[i + j]; energies.push(e / win); }
  const peak = Math.max(1e-12, ...energies), thr = 3.2 - 2.6 * clamp(sens, 0, 1), gap = Math.round(.06 * sr / hop);
  const cand = [{i: a, s: Infinity}]; let last = -gap;
  for (let k = 3; k < energies.length; k++) {
    const e = energies[k]; if (e < peak * 1e-4) continue;
    const prevAvg = (energies[k - 1] + energies[k - 2] + energies[k - 3]) / 3 + 1e-12;
    const d = Math.log(e / prevAvg);
    if (d > thr && k - last >= gap) { cand.push({i: a + k * hop, s: d}); last = k; }
  }
  let keep = cand.slice(1).sort((x, y) => y.s - x.s).slice(0, max - 1);
  keep = [cand[0], ...keep].sort((x, y) => x.i - y.i);
  return keep.map(c => {
    let best = c.i, bv = Infinity; const lo = Math.max(a, c.i - Math.round(sr * .006));
    for (let i = c.i; i >= lo; i--) { const v = Math.abs(m[i]); if (v < bv) { bv = v; best = i; } }
    return best / m.length;
  });
}

/* ---------- reverb impulse response ---------- */
function makeIR(seconds, sr = SR) {
  const len = Math.max(1, Math.floor(sr * seconds)), pre = Math.floor(sr * .012), out = [];
  for (let c = 0; c < 2; c++) {
    const d = new Float32Array(len + pre); let y = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len, x = (Math.random() * 2 - 1) * Math.exp(-6.9 * t);
      const a = .92 - .8 * t; y += a * (x - y); d[pre + i] = y;
    }
    out.push(d);
  }
  return normalizeInPlace(makeBuffer(out, sr), .5);
}

/* ---------- lo-fi degrade ---------- */
function lofi(b) {
  const sr = b.sampleRate, a = 1 - Math.exp(-2 * Math.PI * 3600 / sr);
  for (const d of chans(b)) {
    let y = 0;
    for (let i = 0; i < d.length; i++) {
      y += a * (d[i] - y);
      let v = Math.tanh(y * 1.6) / Math.tanh(1.6);
      v = Math.round(v * 512) / 512 + (Math.random() * 2 - 1) * .004;
      d[i] = v;
    }
  }
  return normalizeInPlace(b);
}

/* ---------- synthesis helpers ---------- */
function render(dur, fn) {
  const c = new OfflineAudioContext(1, Math.ceil(dur * SR), SR);
  fn(c, c.destination);
  return c.startRendering().then(b => normalizeInPlace(b));
}
function noiseSrc(c, dur) {
  const b = c.createBuffer(1, Math.ceil(dur * c.sampleRate), c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(); s.buffer = b; return s;
}
const G = c => c.createGain();
function env(g, t, peak, a, d) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); return g; }
function filt(c, type, f, q = .7) { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
function osc(c, type, f) { const o = c.createOscillator(); o.type = type; o.frequency.value = f; return o; }
function shaper(c, amt) { const ws = c.createWaveShaper(), n = 2048, cur = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; cur[i] = Math.tanh(x * amt); } ws.curve = cur; return ws; }
function metal(c, out, dur, hp) { const f = filt(c, 'highpass', hp); [2, 3, 4.16, 5.43, 6.79, 8.21].forEach(r => { const o = osc(c, 'square', 40 * r); o.connect(f); o.start(0); o.stop(dur); }); f.connect(out); }
function sweep(c, out, type, f0, f1, t, peak, dec) { const o = osc(c, type, f0); o.frequency.setValueAtTime(f0, 0); o.frequency.exponentialRampToValueAtTime(f1, t); o.connect(env(G(c), 0, peak, .002, dec)).connect(out); o.start(0); o.stop(dec + .1); }
function noiseHit(c, out, dur, type, f, q, peak, a, d) { const n = noiseSrc(c, dur); n.connect(filt(c, type, f, q)).connect(env(G(c), 0, peak, a, d)).connect(out); n.start(0); }

/* ---------- instruments: (opts) => [duration, (c,o)=>{}] ---------- */
const INST = {
  kick: ({f0 = 160, f1 = 45, sw = .13, dec = .6, click = .3, drive = 0} = {}) => [dec + .1, (c, o) => {
    let dst = o; if (drive) { const s = shaper(c, drive); s.connect(o); dst = s; }
    sweep(c, dst, 'sine', f0, f1, sw, 1, dec); if (click) noiseHit(c, dst, .03, 'highpass', 2500, .7, click, .001, .02);
  }],
  snare: ({tone = 200, tdec = .14, hp = 1300, ndec = .22} = {}) => [ndec + .12, (c, o) => {
    sweep(c, o, 'triangle', tone, tone * .82, .1, .6, tdec); noiseHit(c, o, ndec + .12, 'highpass', hp, .7, .85, .001, ndec);
  }],
  clap: ({bp = 1150, tail = .29} = {}) => [tail + .1, (c, o) => {
    const n = noiseSrc(c, tail + .1), g = G(c); g.gain.setValueAtTime(.0001, 0);
    [0, .011, .022].forEach(t => { g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(.08, t + .009); });
    g.gain.setValueAtTime(1, .033); g.gain.exponentialRampToValueAtTime(.0001, .033 + tail);
    n.connect(filt(c, 'bandpass', bp, 1.3)).connect(g).connect(o); n.start(0);
  }],
  hat: ({dec = .06, hp = 7000} = {}) => [dec + .1, (c, o) => {
    const g = env(G(c), 0, .8, .001, dec); metal(c, g, dec + .1, hp); g.connect(o);
    noiseHit(c, o, dec + .1, 'highpass', 9000, .7, .3, .001, dec * .8);
  }],
  ride: () => [1.6, (c, o) => {
    const g = env(G(c), 0, .5, .002, 1.4); metal(c, g, 1.6, 5500); g.connect(o);
    [3150, 4720].forEach(f => { const s = osc(c, 'sine', f); s.connect(env(G(c), 0, .25, .001, .9)).connect(o); s.start(0); s.stop(1.5); });
  }],
  snap: () => [.15, (c, o) => { noiseHit(c, o, .15, 'bandpass', 2600, 2.5, 1, .001, .07); noiseHit(c, o, .05, 'highpass', 6000, .7, .4, .0005, .015); }],
  rim: () => [.1, (c, o) => { const t = osc(c, 'triangle', 1700); t.connect(env(G(c), 0, .8, .0005, .03)).connect(o); t.start(0); t.stop(.1); noiseHit(c, o, .1, 'bandpass', 3000, 3, .5, .0005, .03); }],
  shaker: () => [.2, (c, o) => { const n = noiseSrc(c, .2), g = G(c); g.gain.setValueAtTime(.0001, 0); g.gain.exponentialRampToValueAtTime(.7, .035); g.gain.exponentialRampToValueAtTime(.0001, .15); n.connect(filt(c, 'highpass', 6000)).connect(g).connect(o); n.start(0); }],
  crash: ({dec = 1.7} = {}) => [dec + .3, (c, o) => { noiseHit(c, o, dec + .3, 'highpass', 4000, .7, .8, .002, dec); const g = env(G(c), 0, .35, .002, dec * .8); metal(c, g, dec + .3, 5000); g.connect(o); }],
  tom: ({f0 = 140, f1 = 85, dec = .45} = {}) => [dec + .1, (c, o) => { sweep(c, o, 'sine', f0, f1, dec * .65, 1, dec); noiseHit(c, o, .05, 'lowpass', 1500, .7, .15, .001, .03); }],
  cowbell: () => [.45, (c, o) => { const f = filt(c, 'bandpass', 800, 1.4), g = env(G(c), 0, .8, .001, .35); [540, 800].forEach(fr => { const s = osc(c, 'square', fr); s.connect(f); s.start(0); s.stop(.45); }); f.connect(g).connect(o); }],
  conga: ({f = 340} = {}) => [.3, (c, o) => { sweep(c, o, 'sine', f, f * .77, .05, 1, .22); noiseHit(c, o, .03, 'bandpass', 2000, 1, .2, .0005, .015); }],
  bass808: ({f = 55, dec = 1.35, drive = 2.2, glide = 0} = {}) => [dec + .15, (c, o) => {
    const s = osc(c, 'sine', f);
    if (glide) { s.frequency.setValueAtTime(f * 1.5, 0); s.frequency.exponentialRampToValueAtTime(f, glide); }
    else { s.frequency.setValueAtTime(f * 1.7, 0); s.frequency.exponentialRampToValueAtTime(f, .06); }
    s.connect(shaper(c, drive)).connect(env(G(c), 0, 1, .003, dec)).connect(o); s.start(0); s.stop(dec + .15);
  }],
  bassSaw: ({f = 55} = {}) => [.6, (c, o) => {
    const lp = filt(c, 'lowpass', 2200, 6); lp.frequency.setValueAtTime(2200, 0); lp.frequency.exponentialRampToValueAtTime(220, .25);
    [0, 7].forEach(dt => { const s = osc(c, 'sawtooth', f); s.detune.value = dt; s.connect(lp); s.start(0); s.stop(.6); });
    lp.connect(env(G(c), 0, .8, .003, .5)).connect(o);
  }],
  stab: ({notes = [261.63, 311.13, 392, 466.16], cut = 3500, dec = .6, type = 'sawtooth'} = {}) => [dec + .2, (c, o) => {
    const lp = filt(c, 'lowpass', cut, 2); lp.frequency.setValueAtTime(cut, 0); lp.frequency.exponentialRampToValueAtTime(Math.max(200, cut / 7), dec * .6);
    const g = env(G(c), 0, .5, .005, dec);
    notes.forEach(f => [-7, 7].forEach(dt => { const s = osc(c, type, f); s.detune.value = dt; s.connect(lp); s.start(0); s.stop(dec + .2); }));
    lp.connect(g).connect(o);
  }],
  organ: ({notes = [261.63, 329.63, 392, 493.88]} = {}) => [.7, (c, o) => {
    const g = G(c); g.gain.setValueAtTime(.0001, 0); g.gain.exponentialRampToValueAtTime(.4, .006); g.gain.setValueAtTime(.4, .35); g.gain.exponentialRampToValueAtTime(.0001, .65);
    notes.forEach(f => [[1, 1], [2, .5], [3, .3]].forEach(([h, a]) => { const s = osc(c, 'sine', f * h), sg = G(c); sg.gain.value = a; s.connect(sg).connect(g); s.start(0); s.stop(.7); }));
    g.connect(o);
  }],
  keys: ({notes = [261.63, 311.13, 392, 466.16], bright = 1.2, dec = 1.6} = {}) => [dec + .1, (c, o) => {
    const g = env(G(c), 0, .5, .004, dec);
    notes.forEach(f => {
      const car = osc(c, 'sine', f), mod = osc(c, 'sine', f), mg = G(c);
      mg.gain.setValueAtTime(f * bright, 0); mg.gain.exponentialRampToValueAtTime(f * .05, dec * .5);
      mod.connect(mg).connect(car.frequency); car.connect(g); car.start(0); mod.start(0); car.stop(dec + .1); mod.stop(dec + .1);
    });
    g.connect(o);
  }],
  pluck: ({f = 220} = {}) => [.8, (c, o) => {
    const lp = filt(c, 'lowpass', 5000, 4); lp.frequency.setValueAtTime(5000, 0); lp.frequency.exponentialRampToValueAtTime(260, .25);
    const s = osc(c, 'sawtooth', f), s2 = osc(c, 'square', f / 2); s.connect(lp); s2.connect(lp); s.start(0); s2.start(0); s.stop(.8); s2.stop(.8);
    lp.connect(env(G(c), 0, .8, .002, .6)).connect(o);
  }],
  zap: () => [.35, (c, o) => sweep(c, o, 'sine', 2000, 90, .25, .8, .28)],
  riser: () => [1.5, (c, o) => {
    const n = noiseSrc(c, 1.5), bp = filt(c, 'bandpass', 400, 3), g = G(c);
    bp.frequency.setValueAtTime(400, 0); bp.frequency.exponentialRampToValueAtTime(9000, 1.4);
    g.gain.setValueAtTime(.0001, 0); g.gain.exponentialRampToValueAtTime(.8, 1.35); g.gain.exponentialRampToValueAtTime(.0001, 1.5);
    n.connect(bp).connect(g).connect(o); n.start(0);
  }],
  vinyl: () => [2, (c, o) => {
    const b = c.createBuffer(1, 2 * c.sampleRate, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * .03 + (Math.random() < .0009 ? (Math.random() * 2 - 1) * .9 : 0);
    const s = c.createBufferSource(); s.buffer = b; s.connect(filt(c, 'bandpass', 2500, .5)).connect(o); s.start(0);
  }],
};

/* ---------- starter kits: [name, instrument, options, muteGroup, lofi] ---------- */
const KITS = {
  'Boom Bap': [
    ['Kick', 'kick'], ['Snare', 'snare'], ['Closed Hat', 'hat', {}, 1], ['Open Hat', 'hat', {dec: .42}, 1],
    ['Clap', 'clap'], ['Rim', 'rim'], ['Shaker', 'shaker'], ['Crash', 'crash'],
    ['Low Tom', 'tom'], ['High Tom', 'tom', {f0: 230, f1: 145, dec: .35}], ['Cowbell', 'cowbell'], ['Conga', 'conga'],
    ['808 Bass', 'bass808'], ['Chord Stab', 'stab'], ['Pluck', 'pluck'], ['Zap', 'zap'],
  ],
  'Trap': [
    ['Trap Kick', 'kick', {f0: 190, f1: 50, sw: .08, dec: .35, click: .45, drive: 1.5}], ['Trap Snare', 'snare', {tone: 230, tdec: .1, hp: 1800, ndec: .18}],
    ['Tight Hat', 'hat', {dec: .035, hp: 8500}, 1], ['Open Hat', 'hat', {dec: .3}, 1],
    ['Clap', 'clap', {bp: 1400, tail: .2}], ['Snap', 'snap'], ['Rim', 'rim'], ['Perc', 'conga', {f: 520}],
    ['808 C', 'bass808', {f: 65.41, dec: 2, drive: 3, glide: .06}, 2], ['808 D#', 'bass808', {f: 77.78, dec: 2, drive: 3, glide: .06}, 2],
    ['808 F', 'bass808', {f: 87.31, dec: 2, drive: 3, glide: .06}, 2], ['808 G', 'bass808', {f: 98, dec: 2, drive: 3, glide: .06}, 2],
    ['Bell', 'keys', {notes: [523.25, 783.99], bright: 3, dec: 1.2}], ['Dark Stab', 'stab', {notes: [130.81, 155.56, 196, 233.08], cut: 1800, dec: 1}],
    ['Riser', 'riser'], ['Crash', 'crash'],
  ],
  'House': [
    ['House Kick', 'kick', {f0: 130, f1: 48, sw: .1, dec: .38, click: .35, drive: 1.2}], ['Clap', 'clap', {tail: .4}],
    ['Closed Hat', 'hat', {dec: .05}, 1], ['Open Hat', 'hat', {dec: .25}, 1],
    ['Shaker', 'shaker'], ['Ride', 'ride'], ['Rim', 'rim'], ['Snare', 'snare', {tone: 180}],
    ['Conga Hi', 'conga', {f: 380}], ['Conga Lo', 'conga', {f: 260}], ['Cowbell', 'cowbell'], ['Crash', 'crash'],
    ['Bass C', 'bassSaw', {f: 65.41}], ['Bass G', 'bassSaw', {f: 98}], ['Organ Stab', 'organ'], ['Chord', 'stab', {notes: [220, 261.63, 329.63, 392, 493.88], cut: 2500}],
  ],
  'Lo-Fi': [
    ['Dusty Kick', 'kick', {f0: 120, f1: 50, dec: .45, click: .15}, 0, 1], ['Dusty Snare', 'snare', {tone: 190, hp: 900, ndec: .25}, 0, 1],
    ['Soft Hat', 'hat', {dec: .05, hp: 6000}, 1, 1], ['Open Hat', 'hat', {dec: .3, hp: 6000}, 1, 1],
    ['Rim', 'rim', {}, 0, 1], ['Shaker', 'shaker', {}, 0, 1], ['Snap', 'snap', {}, 0, 1], ['Vinyl', 'vinyl', {}, 0, 0],
    ['Keys Cm7', 'keys', {notes: [261.63, 311.13, 392, 466.16]}, 0, 1], ['Keys Fm9', 'keys', {notes: [174.61, 207.65, 261.63, 311.13, 392]}, 0, 1],
    ['Keys AbM7', 'keys', {notes: [207.65, 261.63, 311.13, 392]}, 0, 1], ['Keys G7', 'keys', {notes: [196, 246.94, 293.66, 349.23]}, 0, 1],
    ['Sub Bass', 'bass808', {f: 55, dec: .9, drive: 1.2}, 0, 1], ['Pluck', 'pluck', {f: 196}, 0, 1], ['Tom', 'tom', {}, 0, 1], ['Clap', 'clap', {}, 0, 1],
  ],
};
async function buildKit(name) {
  const def = KITS[name] || KITS['Boom Bap'];
  return Promise.all(def.map(async ([nm, inst, opts, group, lf]) => {
    const [dur, fn] = INST[inst](opts || {});
    let b = await render(dur, fn); if (lf) b = lofi(b);
    return {name: nm, buffer: b, group: group || 0};
  }));
}

window.DSP = {SR, makeBuffer, chans, mono, normalized, crop, reversed, faded, stretch, pitchShift, detectOnsets, makeIR, buildKit, KITS: Object.keys(KITS)};
})();
