/* BeatPad SP-16 — application */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const LS = 'beatpad.v2';
const lsGet = k => { try { return localStorage.getItem(LS + '.' + k); } catch (_) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(LS + '.' + k, v); } catch (_) {} };
const BANKS = 'ABCD';
const padLabel = i => BANKS[i >> 4] + String((i % 16) + 1).padStart(2, '0');
const setOn = (e, on) => { if (!e) return; e.classList.toggle('on', !!on); if (e.hasAttribute('aria-pressed')) e.setAttribute('aria-pressed', on ? 'true' : 'false'); };

/* =========================================================
   STATE
   ========================================================= */
const DEFAULT_CODES = ['KeyZ','KeyX','KeyC','KeyV','KeyA','KeyS','KeyD','KeyF','KeyQ','KeyW','KeyE','KeyR','Digit1','Digit2','Digit3','Digit4'];
function codeLabel(code, key) {
  if (!code) return '';
  let m;
  if ((m = code.match(/^Key([A-Z])$/))) return m[1];
  if ((m = code.match(/^Digit(\d)$/))) return m[1];
  if ((m = code.match(/^Numpad(\d)$/))) return 'N' + m[1];
  const map = {ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',Backslash:'\\',Minus:'-',Equal:'=',Backquote:'`',Tab:'TAB',Enter:'↵',Backspace:'⌫',NumpadAdd:'N+',NumpadSubtract:'N-',NumpadMultiply:'N*',NumpadDivide:'N/',NumpadDecimal:'N.',NumpadEnter:'N↵'};
  if (map[code]) return map[code];
  if (key && key.length === 1) return key.toUpperCase();
  return code.slice(0, 4).toUpperCase();
}
const defaultKeys = () => DEFAULT_CODES.map(c => ({code: c, label: codeLabel(c)}));
const defaultMidi = () => Array.from({length: 16}, (_, i) => 36 + i);
function newPad() {
  return {name: '', buffer: null, vol: .85, pan: 0, tune: 0, filter: 1, reso: .7, start: 0, end: 1, reverse: false,
    attack: 0, decay: 0, mode: 'oneshot', group: 0, poly: 'poly', sRev: 0, sDly: 0, mute: false, solo: false};
}
const newPattern = (bars = 1) => ({bars, rows: {}});
const defaultFx = () => ({revSize: 2.2, revRet: .5, dlyDiv: .75, dlyFb: .35, dlyTone: .55, dlyRet: .45, drive: 0, bits: 16, eqLo: 0, eqMid: 0, eqHi: 0});

let pads = Array.from({length: 64}, newPad);
let patterns = Array.from({length: 16}, () => newPattern(1));
let song = [{pat: 0, reps: 4}];
let keyMap = defaultKeys();
let midiMap = defaultMidi();
const S = {bpm: 90, swing: 0, metro: false, quant: true, full: false, nr: false, nrRate: .25, bank: 0, sel: 0, pat: 0,
  songMode: false, follow: true, barPage: 0, stepEdit: false, kpage: 0, master: 80, fx: defaultFx(),
  midiIn: 'all', midiOut: '', midiCh: 9, clock: 'internal', mixBank: 0};
const userSounds = [];
let recCount = 0;

const patLen = p => p.bars * 16;
const getNote = (p, i, s) => (p.rows[i] && p.rows[i][s]) || null;
function setNote(p, i, s, n) {
  if (!p.rows[i]) { if (!n) return; p.rows[i] = Array(patLen(p)).fill(0); }
  p.rows[i][s] = n || 0;
  if (!n && !p.rows[i].some(Boolean)) delete p.rows[i];
}
function resizePattern(p, bars) {
  const old = patLen(p), len = bars * 16;
  for (const k in p.rows) { const r = p.rows[k], nr = Array(len).fill(0); for (let s = 0; s < len; s++) { const src = r[s % old]; nr[s] = src ? {...src} : 0; } p.rows[k] = nr; }
  p.bars = bars;
}
const patEmpty = p => !Object.keys(p.rows).length;
const anySolo = () => pads.some(p => p.solo);
const audible = i => { const p = pads[i]; return p.buffer && !p.mute && (!anySolo() || p.solo); };
const stepDur = () => 60 / S.bpm / 4;
const cutoff = f => 60 * Math.pow(20000 / 60, f);
const velGain = v => Math.pow(clamp(v, 0, 1), 1.5);

/* =========================================================
   UNDO / AUTOSAVE
   ========================================================= */
const undoStack = [], redoStack = [];
const snapshot = () => ({pads: pads.map(p => ({...p})), patterns: structuredClone(patterns), song: structuredClone(song), bpm: S.bpm, swing: S.swing});
function restore(s) { pads = s.pads.map(p => ({...p})); patterns = structuredClone(s.patterns); song = structuredClone(s.song); S.bpm = s.bpm; S.swing = s.swing; S.pat = Math.min(S.pat, 15); refreshAll(); dirty(); }
function pushUndo() { undoStack.push(snapshot()); if (undoStack.length > 80) undoStack.shift(); redoStack.length = 0; dirty(); updUndo(); }
function undo() { if (!undoStack.length) { toast('Nothing to undo'); return; } redoStack.push(snapshot()); restore(undoStack.pop()); updUndo(); setStatus('UNDO'); }
function redo() { if (!redoStack.length) { toast('Nothing to redo'); return; } undoStack.push(snapshot()); restore(redoStack.pop()); updUndo(); setStatus('REDO'); }
function updUndo() { $('#btnUndo').disabled = !undoStack.length; $('#btnRedo').disabled = !redoStack.length; }
function undoOnce(input) { let armed = true; const arm = () => { if (armed) { pushUndo(); armed = false; } }; input.addEventListener('pointerdown', arm); input.addEventListener('keydown', arm); input.addEventListener('change', () => { armed = true; }); }

let saveTimer = null, lastSaved = null;
function dirty() { clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 1500); }
function serialize(forFile) {
  const ids = new Map(), buffers = {}; let n = 0;
  const padsOut = pads.map(p => {
    const o = {...p}; delete o.buffer;
    if (p.buffer) {
      let id = ids.get(p.buffer);
      if (id == null) { id = 'b' + n++; ids.set(p.buffer, id); buffers[id] = forFile ? Codec.b64(Codec.wav(p.buffer)) : {sr: p.buffer.sampleRate, ch: DSP.chans(p.buffer)}; }
      o.buf = id;
    }
    return o;
  });
  return {app: 'BeatPad', version: 2, bpm: S.bpm, swing: S.swing, metro: S.metro, quant: S.quant, songMode: S.songMode, fx: S.fx, master: S.master,
    keyMap, midiMap, patterns, song, pads: padsOut, buffers};
}
async function autosave() {
  try { await Store.put('project', serialize(false), 'autosave'); lastSaved = new Date(); }
  catch (e) { console.warn('autosave failed', e); }
}
const decodeCtx = () => new OfflineAudioContext(2, 1, 44100);
async function deserialize(d) {
  if (!d || d.app !== 'BeatPad') throw new Error('bad');
  const bufs = {};
  if (d.version === 1 || !d.version) return deserializeV1(d);
  for (const [id, b] of Object.entries(d.buffers || {})) {
    if (typeof b === 'string') bufs[id] = await decodeCtx().decodeAudioData(Codec.unb64(b));
    else if (b && b.ch && b.ch.length) bufs[id] = DSP.makeBuffer(b.ch.map(c => c instanceof Float32Array ? c : new Float32Array(c)), b.sr || 44100);
  }
  const num = (v, a, b, def) => (typeof v === 'number' && isFinite(v)) ? clamp(v, a, b) : def;
  const np = (d.pads || []).slice(0, 64).map(s => {
    const p = newPad(); s = s || {};
    p.name = String(s.name || '').slice(0, 24); p.buffer = s.buf ? bufs[s.buf] || null : null;
    p.vol = num(s.vol, 0, 1, .85); p.pan = num(s.pan, -1, 1, 0); p.tune = Math.round(num(s.tune, -24, 24, 0)); p.filter = num(s.filter, 0, 1, 1); p.reso = num(s.reso, .5, 15, .7);
    p.start = num(s.start, 0, 1, 0); p.end = num(s.end, 0, 1, 1); if (p.end <= p.start) { p.start = 0; p.end = 1; }
    p.reverse = !!s.reverse; p.attack = num(s.attack, 0, .5, 0); p.decay = num(s.decay, 0, 3, 0);
    p.mode = ['oneshot', 'gate', 'loop'].includes(s.mode) ? s.mode : 'oneshot'; p.group = Math.round(num(s.group, 0, 8, 0)); p.poly = s.poly === 'mono' ? 'mono' : 'poly';
    p.sRev = num(s.sRev, 0, 1, 0); p.sDly = num(s.sDly, 0, 1, 0); p.mute = !!s.mute; p.solo = !!s.solo;
    return p;
  });
  while (np.length < 64) np.push(newPad());
  const npats = Array.from({length: 16}, (_, k) => {
    const s = (d.patterns || [])[k]; const p = newPattern(s ? Math.round(num(s.bars, 1, 4, 1)) : 1);
    if (s && s.rows) for (const [key, row] of Object.entries(s.rows)) {
      const i = +key; if (!(i >= 0 && i < 64) || !Array.isArray(row)) continue;
      for (let st = 0; st < patLen(p); st++) { const n = row[st]; if (n && typeof n === 'object') setNote(p, i, st, {v: num(n.v, .01, 1, 1), n: num(n.n, -.5, .5, 0), p: num(n.p, .05, 1, 1)}); }
    }
    return p;
  });
  pads = np; patterns = npats;
  song = Array.isArray(d.song) && d.song.length ? d.song.slice(0, 64).map(r => ({pat: Math.round(num(r && r.pat, 0, 15, 0)), reps: Math.round(num(r && r.reps, 1, 16, 1))})) : [{pat: 0, reps: 4}];
  if (Array.isArray(d.keyMap) && d.keyMap.length === 16) keyMap = d.keyMap.map(k => ({code: typeof (k && k.code) === 'string' ? k.code : null, label: String((k && k.label) || '').slice(0, 4)}));
  if (Array.isArray(d.midiMap) && d.midiMap.length === 16) midiMap = d.midiMap.map(n => Math.round(num(n, 0, 127, 36)));
  S.bpm = Math.round(num(d.bpm, 40, 240, 90)); S.swing = num(d.swing, 0, .3, 0); S.metro = !!d.metro; S.quant = d.quant !== false; S.songMode = !!d.songMode;
  S.master = num(d.master, 0, 100, 80);
  const f = d.fx || {}, df = defaultFx();
  S.fx = {revSize: num(f.revSize, .3, 8, df.revSize), revRet: num(f.revRet, 0, 1, df.revRet), dlyDiv: num(f.dlyDiv, .0833, 2, df.dlyDiv), dlyFb: num(f.dlyFb, 0, .92, df.dlyFb),
    dlyTone: num(f.dlyTone, 0, 1, df.dlyTone), dlyRet: num(f.dlyRet, 0, 1, df.dlyRet), drive: num(f.drive, 0, 1, 0), bits: Math.round(num(f.bits, 3, 16, 16)),
    eqLo: num(f.eqLo, -15, 15, 0), eqMid: num(f.eqMid, -15, 15, 0), eqHi: num(f.eqHi, -15, 15, 0)};
}
async function deserializeV1(d) {
  if (!Array.isArray(d.pads) || d.pads.length !== 16) throw new Error('bad');
  const np = Array.from({length: 64}, newPad);
  for (let i = 0; i < 16; i++) {
    const s = d.pads[i] || {}, p = np[i];
    p.name = String(s.name || '').slice(0, 24); p.vol = clamp(+s.vol || 0, 0, 1); p.tune = clamp(Math.round(+s.tune || 0), -24, 24);
    p.filter = clamp(s.filter == null ? 1 : +s.filter, 0, 1); p.reverse = !!s.reverse; p.start = clamp(+s.start || 0, 0, 1); p.end = clamp(s.end == null ? 1 : +s.end, 0, 1);
    if (p.end <= p.start) { p.start = 0; p.end = 1; }
    p.group = clamp(Math.round(+s.choke || 0), 0, 8); p.mute = !!s.mute;
    if (s.wav) p.buffer = await decodeCtx().decodeAudioData(Codec.unb64(s.wav));
    if (s.code) keyMap[i] = {code: String(s.code), label: String(s.keyLabel || '').slice(0, 4)};
  }
  pads = np; patterns = Array.from({length: 16}, () => newPattern(1));
  if (Array.isArray(d.pattern)) for (let i = 0; i < 16; i++) for (let s = 0; s < 16; s++) if (d.pattern[i] && d.pattern[i][s]) setNote(patterns[0], i, s, {v: 1, n: 0, p: 1});
  S.bpm = clamp(Math.round(+d.bpm || 90), 40, 240); S.swing = clamp(+d.swing || 0, 0, .3);
}

/* =========================================================
   AUDIO ENGINE
   ========================================================= */
let ctx = null, G = null, analyser = null, recDest = null;
const irCache = {};
/* The reverb impulse must match the context's sample rate (44.1 kHz offline, often 48 kHz live), or ConvolverNode throws. */
function irBuffer(sr) { const k = S.fx.revSize + '@' + sr; if (!irCache[k]) { for (const x in irCache) if (x.endsWith('@' + sr)) delete irCache[x]; irCache[k] = DSP.makeIR(S.fx.revSize, sr); } return irCache[k]; }
function driveCurve(a) { const k = 1 + a * 24, n = 4096, c = new Float32Array(n), t = Math.tanh(k); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / t; } return c; }
function crushCurve(bits) { const steps = Math.pow(2, bits - 1), n = 65536, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.round(x * steps) / steps; } return c; }
const masterLevel = () => Math.pow(S.master / 100, 1.5);
const dlyTime = () => clamp(S.fx.dlyDiv * 60 / S.bpm, .01, 3.9);
function buildGraph(c) {
  const g = {c};
  g.input = c.createGain(); g.revIn = c.createGain(); g.dlyIn = c.createGain(); g.mix = c.createGain();
  g.conv = c.createConvolver(); g.conv.buffer = irBuffer(c.sampleRate); g.revRet = c.createGain();
  g.revIn.connect(g.conv); g.conv.connect(g.revRet); g.revRet.connect(g.mix);
  g.delay = c.createDelay(4); g.fb = c.createGain(); g.tone = c.createBiquadFilter(); g.tone.type = 'lowpass'; g.dlyRet = c.createGain();
  g.dlyIn.connect(g.delay); g.delay.connect(g.tone); g.tone.connect(g.fb); g.fb.connect(g.delay); g.tone.connect(g.dlyRet); g.dlyRet.connect(g.mix);
  g.input.connect(g.mix);
  g.lo = c.createBiquadFilter(); g.lo.type = 'lowshelf'; g.lo.frequency.value = 180;
  g.mid = c.createBiquadFilter(); g.mid.type = 'peaking'; g.mid.frequency.value = 1000; g.mid.Q.value = .8;
  g.hi = c.createBiquadFilter(); g.hi.type = 'highshelf'; g.hi.frequency.value = 6000;
  g.drive = c.createWaveShaper(); g.drive.oversample = '2x'; g.crush = c.createWaveShaper();
  g.comp = c.createDynamicsCompressor(); g.comp.threshold.value = -10; g.comp.knee.value = 6; g.comp.ratio.value = 4; g.comp.attack.value = .003; g.comp.release.value = .15;
  g.master = c.createGain();
  g.mix.connect(g.lo); g.lo.connect(g.mid); g.mid.connect(g.hi); g.hi.connect(g.drive); g.drive.connect(g.crush); g.crush.connect(g.comp); g.comp.connect(g.master); g.master.connect(c.destination);
  applyFx(g);
  return g;
}
function applyFx(g) {
  if (!g) return; const f = S.fx;
  g.revRet.gain.value = f.revRet; g.delay.delayTime.value = dlyTime(); g.fb.gain.value = f.dlyFb;
  g.tone.frequency.value = 500 * Math.pow(24, f.dlyTone); g.dlyRet.gain.value = f.dlyRet;
  g.lo.gain.value = f.eqLo; g.mid.gain.value = f.eqMid; g.hi.gain.value = f.eqHi;
  g.drive.curve = f.drive > 0 ? driveCurve(f.drive) : null;
  g.crush.curve = f.bits < 16 ? crushCurve(f.bits) : null;
  g.master.gain.value = masterLevel();
  if (g.conv.buffer !== irBuffer(g.c.sampleRate)) { // swap convolver for a new room size
    const nc = g.c.createConvolver(); nc.buffer = irBuffer(g.c.sampleRate);
    try { g.revIn.disconnect(g.conv); g.conv.disconnect(); } catch (_) {}
    g.revIn.connect(nc); nc.connect(g.revRet); g.conv = nc;
  }
}
function initAudio() {
  if (ctx) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {} // iPhone: play even with the Silent switch on
  ctx = new (window.AudioContext || window.webkitAudioContext)({latencyHint: 'interactive'});
  try { G = buildGraph(ctx); }
  catch (e) {
    console.error(e); const fx = S.fx; S.fx = defaultFx(); S.fx.revRet = 0;
    try { G = buildGraph(ctx); } catch (e2) { S.fx = fx; showAudioError(e2); throw e2; }
    S.fx = fx; toast('Effects were reset to fix an audio problem');
  }
  analyser = ctx.createAnalyser(); analyser.fftSize = 1024; G.master.connect(analyser);
  if (ctx.createMediaStreamDestination) { recDest = ctx.createMediaStreamDestination(); G.master.connect(recDest); }
  if (AIO.outId && ctx.setSinkId) ctx.setSinkId(AIO.outId).catch(() => {});
  setInterval(clockLoop, 25);
}
function showAudioError(e) {
  setStatus('AUDIO ENGINE FAILED — ' + (e && e.message ? e.message : e), true);
  toast("Audio couldn't start in this browser. Try reloading, or another browser.");
}
const decode = ab => { initAudio(); return new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)); };
const revCache = new WeakMap();
function revBuf(b) { let r = revCache.get(b); if (!r) { r = DSP.reversed(b); revCache.set(b, r); } return r; }

const makeReg = () => ({byPad: new Map(), byGroup: new Map()});
const live = makeReg();
function regAdd(map, k, v) { let s = map.get(k); if (!s) map.set(k, s = new Set()); s.add(v); }
function stopVoice(v, t, rel = .012) {
  if (v.stopped) return; v.stopped = true;
  try { v.env.gain.cancelScheduledValues(t); v.env.gain.setTargetAtTime(0, t, rel); v.src.stop(t + rel * 8); } catch (_) {}
}
function chokeSet(set, t) { if (!set) return; for (const v of set) stopVoice(v, t); set.clear(); }
/* Play pad i on context c at time `when`. holdUntil = time to release Note-on / Loop pads. */
function trigger(c, g, reg, i, when, vel, holdUntil) {
  const p = pads[i]; if (!p.buffer) return null;
  if (p.group) chokeSet(reg.byGroup.get(p.group), when);
  if (p.poly === 'mono' || p.mode !== 'oneshot') chokeSet(reg.byPad.get(i), when);
  const buf = p.reverse ? revBuf(p.buffer) : p.buffer;
  const src = c.createBufferSource(); src.buffer = buf; src.playbackRate.value = Math.pow(2, p.tune / 12);
  const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff(p.filter); f.Q.value = p.reso;
  const env = c.createGain(), pan = c.createStereoPanner(), out = c.createGain();
  pan.pan.value = p.pan; out.gain.value = p.vol * velGain(vel);
  src.connect(f); f.connect(env); env.connect(pan); pan.connect(out); out.connect(g.input);
  if (p.sRev > 0) { const s = c.createGain(); s.gain.value = p.sRev; out.connect(s); s.connect(g.revIn); }
  if (p.sDly > 0) { const s = c.createGain(); s.gain.value = p.sDly; out.connect(s); s.connect(g.dlyIn); }
  const dur = buf.duration;
  let s = p.start * dur, e = p.end * dur; if (p.reverse) { s = (1 - p.end) * dur; e = (1 - p.start) * dur; }
  const len = Math.max(.005, e - s), atk = Math.max(.002, p.attack);
  env.gain.setValueAtTime(0, when); env.gain.linearRampToValueAtTime(1, when + atk);
  let stopAt = null;
  if (p.decay > 0) { env.gain.setTargetAtTime(0, when + atk, p.decay / 4); stopAt = when + atk + p.decay * 1.2; }
  if (p.mode === 'loop') { src.loop = true; src.loopStart = s; src.loopEnd = e; src.start(when, s); }
  else src.start(when, s, len);
  if (holdUntil != null && p.mode !== 'oneshot') stopAt = stopAt == null ? holdUntil : Math.min(stopAt, holdUntil);
  if (stopAt != null) { env.gain.setTargetAtTime(0, stopAt, .012); try { src.stop(stopAt + .1); } catch (_) {} }
  const v = {pad: i, src, env};
  regAdd(reg.byPad, i, v); if (p.group) regAdd(reg.byGroup, p.group, v);
  src.onended = () => { const a = reg.byPad.get(i); if (a) a.delete(v); if (p.group) { const b = reg.byGroup.get(p.group); if (b) b.delete(v); } };
  return v;
}
function noteOff(i, t) { if (pads[i].mode === 'oneshot') return; chokeSet(live.byPad.get(i), t); }
function allNotesOff() { if (!ctx) return; for (const [i, set] of live.byPad) if (pads[i] && pads[i].mode !== 'oneshot') chokeSet(set, ctx.currentTime); }
function previewPad(i) {
  if (!ctx || !pads[i].buffer) return;
  trigger(ctx, G, live, i, ctx.currentTime, 1, pads[i].mode === 'oneshot' ? null : ctx.currentTime + .8);
}
function click(t, acc) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = acc ? 1600 : 1000;
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(acc ? .45 : .25, t + .001); g.gain.exponentialRampToValueAtTime(.0001, t + .05);
  o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + .06);
}

/* =========================================================
   TRANSPORT / SCHEDULER
   ========================================================= */
let isPlaying = false, recUndoDone = false;
const P = {pat: 0, step: 0, nextTime: 0, anchor: 0, songIdx: 0, songRep: 0, queued: null};
const skip = new Set();
const held = new Map(); // pad -> {vel, next}
const LOOK = .12;
function clockLoop() { if (!ctx) return; if (isPlaying) tick(); if (S.nr && held.size) nrTick(); }
function play() {
  initAudio(); if (ctx.state === 'suspended') ctx.resume();
  if (isPlaying) return;
  isPlaying = true; skip.clear(); recUndoDone = false;
  P.step = 0; P.songIdx = 0; P.songRep = 0; P.queued = null;
  P.pat = S.songMode && song.length ? song[0].pat : S.pat;
  if (S.songMode && S.pat !== P.pat) { S.pat = P.pat; renderGrid(); }
  P.nextTime = ctx.currentTime + .06; P.anchor = P.nextTime;
  if (S.clock === 'send') midiSend([0xfa], P.nextTime);
  setOn($('#btnPlay'), true); updPatLabel(); tour.notify('play'); notifyState();
}
function stop() {
  if (!isPlaying) { setPlayhead(-1); allNotesOff(); return; }
  isPlaying = false; skip.clear(); P.queued = null; allNotesOff();
  if (S.clock === 'send') midiSend([0xfc]);
  midiPanic();
  setOn($('#btnPlay'), false); setPlayhead(-1); updPatLabel(); renderSong(); notifyState();
}
function tick() {
  const sd = stepDur();
  while (P.nextTime < ctx.currentTime + LOOK) {
    schedStep(P.pat, P.step, P.nextTime, sd);
    P.nextTime += sd; P.step++;
    if (P.step >= patLen(patterns[P.pat])) { P.step = 0; advancePattern(); }
  }
}
function advancePattern() {
  const prev = P.pat;
  if (S.songMode && song.length) {
    P.songRep++;
    if (P.songRep >= song[P.songIdx].reps) { P.songRep = 0; P.songIdx = (P.songIdx + 1) % song.length; }
    P.pat = song[P.songIdx].pat;
  } else if (P.queued != null) { P.pat = P.queued; P.queued = null; }
  const at = P.nextTime, pat = P.pat;
  later(at, () => {
    if (S.songMode && S.pat !== pat) { S.pat = pat; S.barPage = 0; renderGrid(); }
    updPatLabel(); renderSong();
  });
  if (prev !== P.pat) skip.clear();
}
function holdSteps(p, i, s) {
  const row = p.rows[i], len = patLen(p); if (!row) return len;
  for (let d = 1; d <= len; d++) if (row[(s + d) % len]) return d;
  return len;
}
const later = (t, fn) => setTimeout(fn, Math.max(0, (t - ctx.currentTime) * 1000));
function schedStep(pi, s, t, sd) {
  if (s === 0) P.anchor = t;
  const pat = patterns[pi], tt = t + (s % 2 ? S.swing * sd : 0), hits = [];
  for (const key in pat.rows) {
    const i = +key, n = pat.rows[key][s]; if (!n) continue;
    const k = pi + ':' + i + ':' + s; if (skip.has(k)) { skip.delete(k); continue; }
    if (n.p < 1 && Math.random() > n.p) continue;
    if (!audible(i)) continue;
    const when = Math.max(ctx.currentTime, tt + n.n * sd);
    const hold = pads[i].mode !== 'oneshot' ? when + holdSteps(pat, i, s) * sd : null;
    trigger(ctx, G, live, i, when, n.v, hold);
    midiNote(i, n.v, when, hold ? hold - when : sd * .9);
    hits.push([i, n.v, when]);
  }
  if (S.metro && s % 4 === 0) click(tt, s % 16 === 0);
  if (S.clock === 'send') for (let k = 0; k < 6; k++) midiSend([0xf8], t + k * sd / 6);
  later(tt, () => { if (!isPlaying) return; if (pi === P.pat || pi === S.pat) setPlayhead(pi === S.pat ? s : -1, pi); hits.forEach(([i, v]) => flashPad(i, v)); });
}
function nrTick() {
  const iv = S.nrRate * 60 / S.bpm;
  for (const [i, h] of held) {
    if (h.next == null) {
      if (isPlaying) { const k = Math.ceil((ctx.currentTime - P.anchor) / iv - 1e-6); h.next = P.anchor + k * iv; }
      else h.next = ctx.currentTime;
    }
    while (h.next < ctx.currentTime + .1) {
      const t = Math.max(h.next, ctx.currentTime);
      if (audible(i)) { trigger(ctx, G, live, i, t, h.vel, pads[i].mode === 'oneshot' ? null : t + iv * .9); midiNote(i, h.vel, t, iv * .9); }
      if (isPlaying && S.seqRec) recordAt(i, h.vel, t);
      const v = h.vel; later(t, () => flashPad(i, v));
      h.next += iv;
    }
  }
}
function recordAt(i, vel, t) {
  const pi = P.pat, pat = patterns[pi], len = patLen(pat), sd = stepDur();
  if (!recUndoDone) { pushUndo(); recUndoDone = true; }
  const raw = (t - P.anchor) / sd, abs = Math.round(raw);
  const step = ((abs % len) + len) % len;
  const nudge = S.quant ? 0 : clamp(raw - abs, -.5, .5);
  const ex = getNote(pat, i, step);
  if (ex && S.quant) ex.v = Math.max(ex.v, vel);
  else setNote(pat, i, step, {v: +vel.toFixed(2), n: +nudge.toFixed(3), p: 1});
  const stepTime = P.anchor + abs * sd;
  if (stepTime >= P.nextTime - 1e-4) skip.add(pi + ':' + i + ':' + step);
  if (pi === S.pat) renderGrid(); dirty();
}
function setBpm(v) { S.bpm = clamp(Math.round(+v || 90), 40, 240); $('#bpm').value = S.bpm; if (G) G.delay.delayTime.value = dlyTime(); dirty(); notifyState(); }
const taps = [];
function tapTempo() {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0;
  taps.push(now); if (taps.length > 5) taps.shift();
  if (taps.length >= 2) { setBpm(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1))); setStatus('TAP TEMPO ' + S.bpm + ' BPM'); }
}

/* =========================================================
   PAD INPUT
   ========================================================= */
function padDown(i, vel) {
  if (!ctx || !G || !powered) return;
  if (ctx.state === 'suspended') ctx.resume();
  if (S.full) vel = 1;
  select(i); flashPad(i, vel); tour.notify('hit');
  const p = pads[i];
  if (!p.buffer) { setStatus('EMPTY PAD — open the Library or press Sample Record'); return; }
  if (S.nr) { held.set(i, {vel, next: null}); return; }
  held.set(i, {vel, next: null});
  if (!p.mute) trigger(ctx, G, live, i, ctx.currentTime, vel, null);
  midiNote(i, vel, ctx.currentTime, null);
  if (isPlaying && S.seqRec) recordAt(i, vel, ctx.currentTime);
}
function padUp(i) {
  if (!held.has(i)) return;
  held.delete(i);
  if (ctx) { noteOff(i, ctx.currentTime); midiNoteOff(i); }
}
function velFromPointer(e, target) {
  if (S.full) return 1;
  if (e.pointerType === 'pen' && e.pressure > 0) return clamp(e.pressure, .1, 1);
  const r = target.getBoundingClientRect();
  const dx = Math.abs((e.clientX - r.left) / r.width - .5) * 2, dy = Math.abs((e.clientY - r.top) / r.height - .5) * 2;
  return clamp(1 - .78 * Math.pow(Math.max(dx, dy), 1.4), .2, 1);
}

/* =========================================================
   UI — PADS
   ========================================================= */
const ORDER = [12,13,14,15,8,9,10,11,4,5,6,7,0,1,2,3];
const padEls = [];
function buildPads() {
  const wrap = $('#pads');
  ORDER.forEach(slot => {
    const b = el('button', 'pad'); b.dataset.slot = slot;
    b.innerHTML = '<span class="key"></span><span class="num"></span><span class="nm"></span>';
    const idx = () => S.bank * 16 + slot;
    b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); padDown(idx(), velFromPointer(e, b)); });
    const up = () => padUp(idx());
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    b.addEventListener('click', e => { if (e.detail === 0) { padDown(idx(), 1); setTimeout(() => padUp(idx()), 160); } });
    b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('dragover', e => { e.preventDefault(); b.classList.add('drop'); });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', e => { e.preventDefault(); b.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) loadFileToPad(f, idx()); });
    padEls[slot] = b; wrap.appendChild(b);
  });
}
function renderPads() {
  for (let slot = 0; slot < 16; slot++) {
    const i = S.bank * 16 + slot, p = pads[i], b = padEls[slot];
    b.querySelector('.num').textContent = slot + 1;
    b.querySelector('.nm').textContent = p.buffer ? p.name : 'Empty';
    b.querySelector('.key').textContent = keyMap[slot].label || '';
    b.classList.toggle('empty', !p.buffer); b.classList.toggle('sel', i === S.sel);
    b.setAttribute('aria-label', `Pad ${padLabel(i)}, ${p.buffer ? p.name : 'empty'}${keyMap[slot].label ? ', key ' + keyMap[slot].label : ''}`);
  }
  $$('#banks .bank').forEach(b => setOn(b, +b.dataset.b === S.bank));
  $('#bankLbl').textContent = 'BANK ' + BANKS[S.bank];
  ledRefresh(); notifyState();
}
function flashPad(i, v = 1) {
  ledFlash(i); remoteHit(i, v);
  if (i >> 4 !== S.bank) return;
  const b = padEls[i % 16]; b.style.setProperty('--v', (.35 + .65 * v).toFixed(2));
  b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
}
function setBank(b) {
  S.bank = clamp(b, 0, 3); S.sel = S.bank * 16 + (S.sel % 16);
  renderPads(); renderGrid(); select(S.sel, true); setStatus('BANK ' + BANKS[S.bank]);
}
function select(i, force) {
  if (i === S.sel && !force) return;
  S.sel = i;
  padEls.forEach((b, slot) => b.classList.toggle('sel', S.bank * 16 + slot === S.sel));
  $$('.rl').forEach(r => r.classList.toggle('sel', S.bank * 16 + (+r.dataset.slot) === S.sel));
  syncKnobs(); setOn($('#btnReverse'), pads[i].reverse);
  updateScreen(); drawWave();
  if (!$('#editModal').hidden) fillEdit();
}
function assignBuffer(i, buffer, name, keep) {
  const p = keep ? {...pads[i]} : newPad();
  p.buffer = buffer; p.name = String(name || 'Sample').slice(0, 24); if (!keep) { p.start = 0; p.end = 1; } else { p.start = 0; p.end = 1; }
  pads[i] = p; renderPads(); renderGrid(); if (i === S.sel) select(i, true); dirty();
}
function addUserSound(name, buffer) { userSounds.unshift({name, buffer}); if (userSounds.length > 60) userSounds.pop(); }

/* =========================================================
   UI — KNOBS (3 pages)
   ========================================================= */
const pct = v => Math.round(v * 100) + '%';
const KPAGES = [
  [{k: 'tune', l: 'TUNE', min: -24, max: 24, step: 1, def: 0, fmt: v => (v > 0 ? '+' : '') + v + ' st'},
   {k: 'filter', l: 'FILTER', min: 0, max: 1, step: .01, def: 1, fmt: v => v >= 1 ? 'OPEN' : Math.round(cutoff(v)) + ' Hz'},
   {k: 'vol', l: 'LEVEL', min: 0, max: 1, step: .01, def: .85, fmt: pct}],
  [{k: 'attack', l: 'ATTACK', min: 0, max: .5, step: .005, def: 0, fmt: v => Math.round(v * 1000) + ' ms'},
   {k: 'decay', l: 'DECAY', min: 0, max: 3, step: .02, def: 0, fmt: v => v === 0 ? 'FULL' : v.toFixed(2) + ' s'},
   {k: 'pan', l: 'PAN', min: -1, max: 1, step: .02, def: 0, fmt: v => Math.abs(v) < .01 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100)}],
  [{k: 'sRev', l: 'REVERB', min: 0, max: 1, step: .01, def: 0, fmt: pct},
   {k: 'sDly', l: 'DELAY', min: 0, max: 1, step: .01, def: 0, fmt: pct},
   {k: 'reso', l: 'RESO', min: .5, max: 15, step: .1, def: .7, fmt: v => 'Q ' + v.toFixed(1)}],
];
function Knob(root, n) {
  const dial = root.querySelector('.dial'), kv = root.querySelector('.kv'), kl = root.querySelector('.kl');
  let o = null, v = 0, sy = null, sv = 0;
  root.tabIndex = 0; root.setAttribute('role', 'slider');
  const show = () => {
    const t = (v - o.min) / (o.max - o.min); dial.style.transform = `rotate(${-135 + 270 * t}deg)`; kv.textContent = o.fmt(v);
    root.setAttribute('aria-valuemin', o.min); root.setAttribute('aria-valuemax', o.max); root.setAttribute('aria-valuenow', v); root.setAttribute('aria-valuetext', o.fmt(v));
  };
  const set = (nv, emit) => { v = +clamp(Math.round(nv / o.step) * o.step, o.min, o.max).toFixed(4); show(); if (emit) knobChange(o.k, v); };
  root.addEventListener('pointerdown', e => { e.preventDefault(); root.focus(); root.setPointerCapture(e.pointerId); sy = e.clientY; sv = v; pushUndo(); });
  root.addEventListener('pointermove', e => { if (sy === null) return; set(sv + (sy - e.clientY) / 160 * (o.max - o.min), true); });
  const up = () => { if (sy !== null) { sy = null; previewPad(S.sel); } };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
  root.addEventListener('wheel', e => { e.preventDefault(); pushUndoThrottled(); set(v - Math.sign(e.deltaY) * Math.max(o.step, (o.max - o.min) / 100), true); }, {passive: false});
  root.addEventListener('dblclick', () => { pushUndo(); set(o.def, true); previewPad(S.sel); });
  root.addEventListener('keydown', e => {
    const big = (o.max - o.min) / 10, sm = Math.max(o.step, (o.max - o.min) / 100);
    const map = {ArrowUp: sm, ArrowRight: sm, ArrowDown: -sm, ArrowLeft: -sm, PageUp: big, PageDown: -big};
    if (e.key in map) { e.preventDefault(); e.stopPropagation(); pushUndoThrottled(); set(v + map[e.key], true); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); e.stopPropagation(); pushUndo(); set(e.key === 'Home' ? o.min : o.max, true); }
  });
  return {config(opts, val) { o = opts; kl.textContent = `K${n} · ${opts.l}`; root.setAttribute('aria-label', `Knob ${n}: ${opts.l}`); v = val; set(val, false); }};
}
let lastUndoT = 0;
function pushUndoThrottled() { const t = performance.now(); if (t - lastUndoT > 800) pushUndo(); lastUndoT = t; }
const knobs = [Knob($('#k1'), 1), Knob($('#k2'), 2), Knob($('#k3'), 3)];
function syncKnobs() {
  const pg = KPAGES[S.kpage], p = pads[S.sel];
  pg.forEach((o, j) => knobs[j].config(o, p[o.k]));
  $('#kPageLbl').textContent = `${S.kpage + 1}/3`;
}
function knobChange(k, v) { pads[S.sel][k] = v; updateScreen(); dirty(); if (!$('#mixerModal').hidden) renderMixer(); }

/* =========================================================
   UI — SCREEN, WAVEFORM, METER
   ========================================================= */
let statusTimer, toastTimer;
function setStatus(msg, sticky) { $('#status').textContent = msg || ''; clearTimeout(statusTimer); if (msg && !sticky) statusTimer = setTimeout(() => $('#status').textContent = '', 3500); }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3000); }
function updateScreen() {
  const p = pads[S.sel], d = p.buffer ? p.buffer.duration : 0, slot = S.sel % 16;
  $('#scrPad').textContent = `PAD ${padLabel(S.sel)} · ${(p.buffer ? p.name : 'Empty').toUpperCase()}`;
  const info = [['START', (p.start * d).toFixed(3) + 's'], ['END', (p.end * d).toFixed(3) + 's'], ['TUNE', (p.tune > 0 ? '+' : '') + p.tune],
    ['FLT', p.filter >= 1 ? 'OPEN' : Math.round(cutoff(p.filter)) + 'Hz'], ['LVL', pct(p.vol)], ['PAN', KPAGES[1][2].fmt(p.pan)],
    ['MODE', {oneshot: '1-SHOT', gate: 'NOTE-ON', loop: 'LOOP'}[p.mode]], ['KEY', keyMap[slot].label || '—']];
  if (p.group) info.push(['GRP', p.group]); if (p.reverse) info.push(['REV', 'ON']);
  if (p.mute) info.push(['MUTED', '']); if (p.solo) info.push(['SOLO', '']);
  $('#scrInfo').replaceChildren(...info.map(([k, v]) => el('span', null, (k + ' ' + v).trim())));
}
function drawWaveOn(cv, p, slices) {
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!r.width) return;
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = r.width, H = r.height, mid = H / 2;
  g.fillStyle = '#050607'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#14171b'; g.lineWidth = 1;
  for (let x = 0; x < W; x += W / 16) { g.beginPath(); g.moveTo(x + .5, 0); g.lineTo(x + .5, H); g.stroke(); }
  g.beginPath(); g.moveTo(0, mid + .5); g.lineTo(W, mid + .5); g.stroke();
  if (!p.buffer) { g.fillStyle = '#777'; g.font = '12px ui-monospace,monospace'; g.textAlign = 'center'; g.fillText('EMPTY PAD — load or record a sound', W / 2, mid + 4); return; }
  const d = p.buffer.getChannelData(0), n = d.length, sx = p.start * W, ex = p.end * W;
  for (let x = 0; x < W; x++) {
    const a = Math.floor(x / W * n), b = Math.max(a + 1, Math.floor((x + 1) / W * n)), st = Math.max(1, Math.floor((b - a) / 64));
    let mn = 0, mx = 0; for (let i = a; i < b; i += st) { const v = d[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    g.fillStyle = (x >= sx && x <= ex) ? '#f3c532' : '#4d4214';
    g.fillRect(x, mid - mx * mid * .92, 1, Math.max(1, (mx - mn) * mid * .92));
  }
  if (slices) { g.fillStyle = '#36d1ff'; slices.forEach((f, k) => { const x = Math.round(f * W); g.fillRect(x, 0, 1, H); g.font = 'bold 9px ui-monospace,monospace'; g.fillText(k + 1, x + 3, H - 4); }); }
  [[sx, 'S'], [ex, 'E']].forEach(([x, l]) => {
    g.fillStyle = '#fff'; g.fillRect(Math.round(x) - 1, 0, 2, H); g.fillRect(Math.round(x) - (l === 'S' ? 0 : 14), 0, 14, 14);
    g.fillStyle = '#000'; g.font = 'bold 10px ui-monospace,monospace'; g.textAlign = 'center'; g.fillText(l, Math.round(x) + (l === 'S' ? 7 : -7), 11); g.textAlign = 'left';
  });
}
const drawWave = () => drawWaveOn($('#wave'), pads[S.sel]);
(function waveDrag() {
  const cv = $('#wave'); let which = null;
  const frac = e => { const r = cv.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
  const move = e => { const p = pads[S.sel], x = frac(e); if (which === 'start') p.start = Math.min(x, p.end - .002); else p.end = Math.max(x, p.start + .002); drawWave(); updateScreen(); };
  cv.addEventListener('pointerdown', e => { const p = pads[S.sel]; if (!p.buffer) return; pushUndo(); const x = frac(e); which = Math.abs(x - p.start) <= Math.abs(x - p.end) ? 'start' : 'end'; cv.setPointerCapture(e.pointerId); move(e); });
  cv.addEventListener('pointermove', e => { if (which) move(e); });
  const up = () => { if (which) { which = null; previewPad(S.sel); dirty(); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
})();
const mbuf = new Float32Array(1024); let meterPeak = 0, micAnalyser = null;
function meterLoop() {
  requestAnimationFrame(meterLoop);
  const cv = $('#meter'), g = cv.getContext('2d'), W = cv.width, H = cv.height, an = micAnalyser || analyser;
  let pk = 0; if (an) { an.getFloatTimeDomainData(mbuf); for (let i = 0; i < mbuf.length; i++) { const a = Math.abs(mbuf[i]); if (a > pk) pk = a; } }
  meterPeak = Math.max(pk, meterPeak * .9);
  const segs = 12, lit = Math.round(Math.min(1, meterPeak * 1.15) * segs), sh = H / segs;
  g.clearRect(0, 0, W, H);
  for (let s = 0; s < segs; s++) { g.globalAlpha = s < lit ? 1 : .16; g.fillStyle = s >= 10 ? '#e0202f' : s >= 8 ? '#f08a24' : '#35c26a'; const y = H - (s + 1) * sh + 2; g.fillRect(2, y, W / 2 - 4, sh - 3); g.fillRect(W / 2 + 2, y, W / 2 - 4, sh - 3); }
  g.globalAlpha = 1;
  pollGamepads();
  if (!$('#settingsModal').hidden && inp) { const db = Math.max(-60, inputPeakDb()); $('#aLevel').style.width = ((db + 60) / 60 * 100).toFixed(1) + '%'; $('#aLevel').classList.toggle('hot', db > -3); }
}

/* =========================================================
   UI — SEQUENCER GRID, STEP EDIT, SONG
   ========================================================= */
const cellEls = Array.from({length: 16}, () => []), headEls = [];
let selCell = null; // {i, s}
function buildGrid() {
  const grid = $('#grid'); grid.replaceChildren(el('div'));
  for (let c = 0; c < 16; c++) { const h = el('div', 'hc'); headEls[c] = h; grid.appendChild(h); }
  for (let slot = 0; slot < 16; slot++) {
    const rl = el('div', 'rl'); rl.dataset.slot = slot;
    const mb = el('button', 'mb', 'M'), sb = el('button', 'mb solo', 'S'), sp = el('span');
    mb.title = 'Mute'; sb.title = 'Solo'; mb.setAttribute('aria-pressed', 'false'); sb.setAttribute('aria-pressed', 'false');
    mb.addEventListener('click', e => { e.stopPropagation(); const p = pads[S.bank * 16 + slot]; p.mute = !p.mute; renderGrid(); updateScreen(); dirty(); });
    sb.addEventListener('click', e => { e.stopPropagation(); const p = pads[S.bank * 16 + slot]; p.solo = !p.solo; renderGrid(); updateScreen(); dirty(); });
    rl.append(mb, sb, sp);
    rl.addEventListener('click', () => { select(S.bank * 16 + slot); previewPad(S.sel); });
    grid.appendChild(rl);
    for (let c = 0; c < 16; c++) {
      const b = el('button', 'cell' + ((c >> 2) % 2 ? ' alt' : ''));
      b.addEventListener('click', () => cellClick(slot, c));
      cellEls[slot][c] = b; grid.appendChild(b);
    }
  }
}
function cellClick(slot, c) {
  const pat = patterns[S.pat], i = S.bank * 16 + slot, s = S.barPage * 16 + c, n = getNote(pat, i, s);
  pushUndo();
  if (S.stepEdit) {
    if (!n) setNote(pat, i, s, {v: 1, n: 0, p: 1});
    selCell = {i, s}; showStepEditor();
  } else {
    setNote(pat, i, s, n ? null : {v: 1, n: 0, p: 1});
    if (!n && ctx && !isPlaying) previewPad(i);
  }
  renderGrid();
}
function renderGrid() {
  const pat = patterns[S.pat]; S.barPage = clamp(S.barPage, 0, pat.bars - 1);
  const off = S.barPage * 16;
  for (let c = 0; c < 16; c++) { const s = off + c; headEls[c].textContent = s % 4 === 0 ? `${(s >> 4) + 1}.${((s >> 2) % 4) + 1}` : '·'; }
  for (let slot = 0; slot < 16; slot++) {
    const i = S.bank * 16 + slot, p = pads[i], row = pat.rows[i];
    for (let c = 0; c < 16; c++) {
      const s = off + c, n = row ? row[s] : 0, b = cellEls[slot][c];
      b.classList.toggle('on', !!n); b.classList.toggle('prob', !!n && n.p < 1); b.classList.toggle('nudged', !!n && Math.abs(n.n) > .01);
      b.classList.toggle('sel', !!(S.stepEdit && selCell && selCell.i === i && selCell.s === s));
      if (n) { b.style.setProperty('--v', n.v); b.style.setProperty('--n', n.n); }
      b.setAttribute('aria-pressed', n ? 'true' : 'false');
      b.setAttribute('aria-label', `${padLabel(i)} ${p.buffer ? p.name : 'empty'}, step ${(s >> 4) + 1}.${((s >> 2) % 4) + 1}.${(s % 4) + 1}${n ? `, velocity ${Math.round(n.v * 127)}${n.p < 1 ? ', chance ' + Math.round(n.p * 100) + '%' : ''}` : ''}`);
    }
  }
  $$('.rl').forEach(r => {
    const slot = +r.dataset.slot, i = S.bank * 16 + slot, p = pads[i];
    r.querySelector('span').textContent = `${padLabel(i)} ${p.buffer ? p.name : '—'}`;
    const [mb, sb] = r.querySelectorAll('.mb'); setOn(mb, p.mute); setOn(sb, p.solo);
    r.classList.toggle('muted', p.mute); r.classList.toggle('sel', i === S.sel);
  });
  const bp = $('#barPages');
  if (bp.children.length !== pat.bars) {
    bp.replaceChildren(...Array.from({length: pat.bars}, (_, k) => { const b = el('button', 'mini', 'Bar ' + (k + 1)); b.setAttribute('aria-pressed', 'false'); b.onclick = () => { S.barPage = k; setOn($('#btnFollow'), S.follow = false); renderGrid(); }; return b; }));
  }
  [...bp.children].forEach((b, k) => setOn(b, k === S.barPage));
  $('#patBars').value = pat.bars;
  updPatLabel();
  if (S.stepEdit && selCell) showStepEditor(); else $('#stepEditor').hidden = true;
}
let lastHead = -1;
function setPlayhead(s) {
  if (lastHead >= 0) { headEls[lastHead].classList.remove('now'); for (let r = 0; r < 16; r++) cellEls[r][lastHead].classList.remove('now'); lastHead = -1; }
  if (s < 0) { $('#scrMode').textContent = 'READY'; return; }
  const page = s >> 4;
  if (S.follow && page !== S.barPage) { S.barPage = page; renderGrid(); }
  if (page === S.barPage) { const c = s % 16; lastHead = c; headEls[c].classList.add('now'); for (let r = 0; r < 16; r++) cellEls[r][c].classList.add('now'); }
  $('#scrMode').textContent = `${S.seqRec ? '● REC' : '▶ PLAY'}  P${String(S.pat + 1).padStart(2, '0')}  ${page + 1}.${((s >> 2) % 4) + 1}.${(s % 4) + 1}`;
}
function updPatLabel() {
  const pat = patterns[S.pat], q = isPlaying && P.queued != null;
  let t = `P${String(S.pat + 1).padStart(2, '0')} · ${pat.bars} BAR${pat.bars > 1 ? 'S' : ''}${patEmpty(pat) ? ' · EMPTY' : ''}`;
  if (S.songMode) t = `SONG ${isPlaying ? P.songIdx + 1 : 1}/${song.length} · P${String(S.pat + 1).padStart(2, '0')}`;
  else if (q) t = `P${String(P.pat + 1).padStart(2, '0')} → P${String(S.pat + 1).padStart(2, '0')}`;
  const l = $('#patLbl'); l.textContent = t; l.classList.toggle('queued', q); notifyState();
}
function setPattern(k) {
  k = (k + 16) % 16; if (k === S.pat) return;
  S.pat = k; S.barPage = 0; selCell = null;
  if (isPlaying && !S.songMode) P.queued = k;
  renderGrid(); tour.notify('pattern');
}
function showStepEditor() {
  const pat = patterns[S.pat]; const n = selCell && getNote(pat, selCell.i, selCell.s);
  const box = $('#stepEditor'); if (!n) { box.hidden = true; return; }
  box.hidden = false; const s = selCell.s;
  $('#seLbl').textContent = `${padLabel(selCell.i)} · STEP ${(s >> 4) + 1}.${((s >> 2) % 4) + 1}.${(s % 4) + 1}`;
  $('#seVel').value = Math.round(n.v * 127); $('#seVelV').textContent = Math.round(n.v * 127);
  $('#seNudge').value = Math.round(n.n * 100); $('#seNudgeV').textContent = (n.n > 0 ? '+' : '') + Math.round(n.n * 100) + '%';
  $('#seProb').value = Math.round(n.p * 100); $('#seProbV').textContent = Math.round(n.p * 100) + '%';
}
function stepEdit(field, v) { const n = selCell && getNote(patterns[S.pat], selCell.i, selCell.s); if (!n) return; n[field] = v; renderGrid(); dirty(); }
function renderSong() {
  const list = $('#songList'); list.replaceChildren();
  song.forEach((r, k) => {
    const row = el('div', 'songrow' + (isPlaying && S.songMode && P.songIdx === k ? ' now' : ''));
    const sel = el('select'); sel.setAttribute('aria-label', `Song step ${k + 1} pattern`);
    for (let j = 0; j < 16; j++) { const o = el('option', null, `P${String(j + 1).padStart(2, '0')} · ${patterns[j].bars}B${patEmpty(patterns[j]) ? ' (empty)' : ''}`); o.value = j; sel.appendChild(o); }
    sel.value = r.pat; sel.onchange = () => { pushUndo(); r.pat = +sel.value; renderSong(); };
    const minus = el('button', 'mini', '−'), reps = el('span', 'reps', '×' + r.reps), plus = el('button', 'mini', '+');
    minus.setAttribute('aria-label', 'Fewer repeats'); plus.setAttribute('aria-label', 'More repeats');
    minus.onclick = () => { if (r.reps > 1) { pushUndo(); r.reps--; renderSong(); } };
    plus.onclick = () => { if (r.reps < 16) { pushUndo(); r.reps++; renderSong(); } };
    const upb = el('button', 'mini', '↑'), dn = el('button', 'mini', '↓'), del = el('button', 'mini', '✕');
    upb.setAttribute('aria-label', 'Move up'); dn.setAttribute('aria-label', 'Move down'); del.setAttribute('aria-label', 'Remove');
    upb.onclick = () => { if (k > 0) { pushUndo(); [song[k - 1], song[k]] = [song[k], song[k - 1]]; renderSong(); } };
    dn.onclick = () => { if (k < song.length - 1) { pushUndo(); [song[k + 1], song[k]] = [song[k], song[k + 1]]; renderSong(); } };
    del.onclick = () => { if (song.length > 1) { pushUndo(); song.splice(k, 1); renderSong(); } };
    row.append(el('span', 'idx', String(k + 1).padStart(2, '0')), sel, minus, reps, plus, el('span', 'sp'), upb, dn, del);
    list.appendChild(row);
  });
  const bars = song.reduce((a, r) => a + r.reps * patterns[r.pat].bars, 0), secs = bars * 4 * 60 / S.bpm;
  $('#songInfo').textContent = `${bars} bars · ${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')} at ${S.bpm} BPM`;
  updPatLabel();
}
function setSeqTab(song) {
  setOn($('#tabPattern'), !song); setOn($('#tabSong'), song);
  $('#tabPattern').setAttribute('aria-selected', !song); $('#tabSong').setAttribute('aria-selected', song);
  $('#patPane').hidden = song; $('#songPane').hidden = !song; $('#patTools').hidden = song;
  if (song) renderSong();
}

/* =========================================================
   SAMPLING, FILES, LIBRARY, KITS, FREESOUND
   ========================================================= */
async function loadFileToPad(file, i) {
  try {
    const buf = await decode(await file.arrayBuffer());
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 24);
    pushUndo(); assignBuffer(i, buf, name); addUserSound(name, buf); select(i, true);
    toast(`Loaded "${name}" → ${padLabel(i)}`);
  } catch (e) { toast("Couldn't read that file — try WAV or MP3"); }
}
async function loadUrlToPad(url, name, i) {
  setStatus('DOWNLOADING…', true);
  try {
    const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = await decode(await r.arrayBuffer());
    pushUndo(); assignBuffer(i, buf, name); addUserSound(name, buf); select(i, true);
    setStatus(''); toast(`Loaded "${name}" → ${padLabel(i)}`); renderLibrary();
  } catch (e) { setStatus(''); toast('Download failed (' + e.message + '). The site may block cross-origin access.'); }
}
function autoTrim(i) {
  const p = pads[i], d = p.buffer.getChannelData(0), n = d.length, sr = p.buffer.sampleRate;
  let a = 0; while (a < n && Math.abs(d[a]) < .02) a++;
  let b = n - 1; while (b > a && Math.abs(d[b]) < .01) b--;
  if (a >= n) return;
  p.start = Math.max(0, a - sr * .01) / n; p.end = Math.min(n, b + sr * .08) / n;
}

const kitCache = {};
async function getKit(name) { if (!kitCache[name]) kitCache[name] = DSP.buildKit(name); return kitCache[name]; }
function fillPadSelect(sel, value) {
  sel.replaceChildren();
  for (let b = 0; b < 4; b++) {
    const og = document.createElement('optgroup'); og.label = 'Bank ' + BANKS[b];
    for (let s = 0; s < 16; s++) { const i = b * 16 + s, o = el('option', null, `${padLabel(i)} — ${pads[i].buffer ? pads[i].name : 'Empty'}`); o.value = i; og.appendChild(o); }
    sel.appendChild(og);
  }
  sel.value = value;
}
function previewBuffer(buf) { initAudio(); const s = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = .8; s.buffer = buf; s.connect(g); g.connect(G.input); s.start(); }
function libRow(name, sub, buf, onLoad) {
  const row = el('div', 'lrow');
  const pb = el('button', 'mini', '▶'); pb.setAttribute('aria-label', 'Preview ' + name); pb.onclick = () => buf ? previewBuffer(buf) : null;
  const t = el('div', 't', name); t.appendChild(el('small', null, sub));
  const lb = el('button', 'mini blue', 'Load → Pad'); lb.setAttribute('aria-label', 'Load ' + name + ' to pad'); lb.onclick = onLoad;
  row.append(pb, t, lb); return row;
}
async function renderLibrary() {
  const list = $('#libList'); list.replaceChildren();
  const target = () => +$('#libTarget').value;
  if (userSounds.length) {
    list.appendChild(el('div', 'grp', 'Your sounds (this session)'));
    userSounds.forEach(u => list.appendChild(libRow(u.name, u.buffer.duration.toFixed(2) + 's', u.buffer, () => { const i = target(); pushUndo(); assignBuffer(i, u.buffer, u.name); toast(`"${u.name}" → ${padLabel(i)}`); fillPadSelect($('#libTarget'), i); })));
  }
  for (const kit of DSP.KITS) {
    const h = el('div', 'grp', kit + ' kit'); list.appendChild(h);
    const sounds = await getKit(kit);
    sounds.forEach(s => list.appendChild(libRow(s.name, s.buffer.duration.toFixed(2) + 's', s.buffer, () => {
      const i = target(); pushUndo(); assignBuffer(i, s.buffer, s.name); pads[i].group = s.group; toast(`"${s.name}" → ${padLabel(i)}`); fillPadSelect($('#libTarget'), i);
    })));
  }
}
function loadKitIntoBank(sounds, bank, label) {
  pushUndo();
  sounds.slice(0, 16).forEach((s, k) => {
    const i = bank * 16 + k;
    if (s.params) { const p = {...newPad(), ...s.params}; p.buffer = s.buffer; pads[i] = p; }
    else { const p = newPad(); p.buffer = s.buffer; p.name = s.name; p.group = s.group || 0; pads[i] = p; }
  });
  setBank(bank); renderPads(); renderGrid(); dirty(); toast(`${label} → bank ${BANKS[bank]}`);
}
async function renderKits() {
  const sk = $('#starterKits'); sk.replaceChildren();
  DSP.KITS.forEach(name => sk.appendChild(libRow(name, '16 sounds', null, async () => loadKitIntoBank(await getKit(name), +$('#kitBank').value, name + ' kit'))));
  sk.querySelectorAll('.lrow .mini:first-child').forEach((b, k) => { b.onclick = async () => { const kit = await getKit(DSP.KITS[k]); initAudio(); kit.slice(0, 4).forEach((s, j) => setTimeout(() => previewBuffer(s.buffer), j * 220)); }; });
  const mk = $('#myKits'); mk.replaceChildren();
  let kits = [];
  try { kits = await Store.all('kits'); } catch (_) { mk.textContent = 'Saved kits need IndexedDB, which is unavailable here.'; return; }
  if (!kits.length) { mk.textContent = 'No saved kits yet.'; return; }
  kits.forEach(k => {
    const row = el('div', 'lrow'); const t = el('div', 't', k.name); t.appendChild(el('small', null, new Date(k.date).toLocaleDateString()));
    const lb = el('button', 'mini blue', 'Load'), db = el('button', 'mini', 'Delete');
    lb.onclick = () => loadKitIntoBank(k.pads.map(p => ({params: {...p, buffer: undefined, data: undefined}, buffer: p.data ? DSP.makeBuffer(p.data.ch, p.data.sr) : null})), +$('#kitBank').value, k.name);
    db.onclick = async () => { await Store.del('kits', k.id); renderKits(); };
    row.append(t, lb, db); mk.appendChild(row);
  });
}
async function saveKit() {
  const name = ($('#kitName').value.trim() || `Kit ${new Date().toLocaleString()}`).slice(0, 40);
  const padsOut = [];
  for (let s = 0; s < 16; s++) { const p = {...pads[S.bank * 16 + s]}; const b = p.buffer; delete p.buffer; p.data = b ? {sr: b.sampleRate, ch: DSP.chans(b)} : null; padsOut.push(p); }
  try { await Store.put('kits', {name, date: Date.now(), pads: padsOut}); toast(`Saved kit "${name}"`); $('#kitName').value = ''; renderKits(); }
  catch (e) { toast('Could not save the kit in this browser'); }
}
let fsAudio = null;
async function fsSearch() {
  const key = $('#fsKey').value.trim(), out = $('#fsOut');
  if (!key) { toast('Paste your Freesound API key first'); return; }
  lsSet('fskey', key);
  const q = $('#fsQuery').value.trim() || 'drum hit';
  out.textContent = 'Searching…';
  try {
    const url = 'https://freesound.org/apiv2/search/text/?query=' + encodeURIComponent(q) + '&filter=' + encodeURIComponent('duration:[0 TO 30]') + '&fields=id,name,username,duration,license,previews&page_size=25&token=' + encodeURIComponent(key);
    const r = await fetch(url); if (!r.ok) throw new Error(r.status === 401 ? 'API key was rejected' : 'HTTP ' + r.status);
    const j = await r.json(); out.replaceChildren();
    if (!j.results || !j.results.length) { out.textContent = 'No results.'; return; }
    j.results.forEach(s => {
      const lic = String(s.license).replace(/^https?:\/\/creativecommons.org\/(licenses|publicdomain)\//, 'CC ').replace(/\/$/, '');
      const row = libRow(String(s.name), `by ${s.username} · ${(+s.duration).toFixed(1)}s · ${lic}`, null, () => loadUrlToPad(s.previews['preview-hq-mp3'], String(s.name).replace(/\.[^.]+$/, '').slice(0, 24), +$('#libTarget').value));
      row.querySelector('.mini').onclick = () => { if (fsAudio) fsAudio.pause(); fsAudio = new Audio(s.previews['preview-lq-mp3']); fsAudio.play(); };
      out.appendChild(row);
    });
    out.appendChild(el('p', 'note', 'Sounds are Creative Commons licensed — check each license and credit the creator if you publish.'));
  } catch (e) { out.textContent = 'Search failed: ' + e.message; }
}

/* =========================================================
   SAMPLE EDIT: PAD / CHOP / WARP / TOOLS
   ========================================================= */
let chopSlices = [];
function editTab() { const t = $('#editModal .tab.on'); return t ? t.dataset.tab : 'pad'; }
function fillEdit() {
  const p = pads[S.sel];
  $('#editTitle').textContent = `Sample Edit · ${padLabel(S.sel)} ${p.buffer ? p.name : '(empty)'}`;
  $('#pName').value = p.name; $('#pMode').value = p.mode; $('#pGroup').value = p.group; $('#pPoly').value = p.poly;
  const reg = p.buffer ? (p.end - p.start) * p.buffer.duration : 0;
  $('#warpInfo').textContent = p.buffer ? `Trimmed region: ${reg.toFixed(3)} s (${(reg / (240 / S.bpm)).toFixed(2)} bars at ${S.bpm} BPM).` : 'Load a sample on this pad first.';
  $('#wFrom').value = S.bpm;
  computeChop(); drawEdit();
}
function computeChop() {
  const p = pads[S.sel]; chopSlices = [];
  if (!p.buffer) { $('#chopInfo').textContent = 'Load a sample on this pad first.'; return; }
  const mode = $('#chopMode').value;
  $('#chopNWrap').hidden = mode !== 'equal'; $('#chopSensWrap').hidden = mode !== 'transient';
  if (mode === 'equal') { const n = +$('#chopN').value; for (let k = 0; k < n; k++) chopSlices.push(p.start + (p.end - p.start) * k / n); }
  else chopSlices = DSP.detectOnsets(p.buffer, p.start, p.end, +$('#chopSens').value / 100, 16);
  const start = +$('#chopStart').value, avail = 16 - start, n = Math.min(chopSlices.length, avail);
  $('#chopInfo').textContent = `${chopSlices.length} slice${chopSlices.length === 1 ? '' : 's'} → bank ${BANKS[+$('#chopBank').value]}, pads ${start + 1}–${start + n}${chopSlices.length > avail ? ` (${chopSlices.length - avail} won't fit)` : ''}. Existing sounds on those pads are replaced.`;
}
function drawEdit() { drawWaveOn($('#editWave'), pads[S.sel], editTab() === 'chop' ? chopSlices : null); }
function doChop() {
  const src = pads[S.sel]; if (!src.buffer || !chopSlices.length) return;
  const bank = +$('#chopBank').value, start = +$('#chopStart').value, n = Math.min(chopSlices.length, 16 - start);
  pushUndo();
  const bounds = [...chopSlices, src.end], base = src.name.replace(/\s+\d+$/, '').slice(0, 18);
  for (let k = 0; k < n; k++) {
    const p = newPad(); p.buffer = src.buffer; p.name = `${base} ${k + 1}`; p.start = bounds[k]; p.end = bounds[k + 1]; p.reverse = false; p.vol = src.vol;
    pads[bank * 16 + start + k] = p;
  }
  let msg = `Chopped into ${n} pads (bank ${BANKS[bank]})`;
  if ($('#chopPat').checked) {
    const sd = stepDur(), regionSec = (src.end - src.start) * src.buffer.duration;
    const bars = clamp(Math.ceil(regionSec / (16 * sd) - 1e-3), 1, 4);
    let target = patterns.findIndex((p, k) => k !== S.pat && patEmpty(p)); if (target < 0) target = (S.pat + 1) % 16;
    const pat = patterns[target] = newPattern(bars);
    for (let k = 0; k < n; k++) {
      const pos = (bounds[k] - src.start) * src.buffer.duration / sd, step = Math.round(pos);
      if (step < patLen(pat)) setNote(pat, bank * 16 + start + k, step, {v: 1, n: +clamp(pos - step, -.5, .5).toFixed(3), p: 1});
    }
    S.pat = target; S.barPage = 0; msg += ` + pattern P${String(target + 1).padStart(2, '0')}`;
  }
  S.bank = bank; S.sel = bank * 16 + start;
  closeModal($('#editModal')); renderPads(); renderGrid(); select(S.sel, true); dirty(); toast(msg);
}
function doWarp(kind) {
  const p = pads[S.sel]; if (!p.buffer) { toast('Load a sample first'); return; }
  const region = DSP.crop(p.buffer, p.start, p.end);
  let out, label;
  try {
    if (kind === 'pitch') { const st = clamp(Math.round(+$('#wSemi').value || 0), -12, 12); if (!st) return; out = DSP.pitchShift(region, st); label = `pitch ${st > 0 ? '+' : ''}${st} st`; }
    else {
      let ratio;
      if (kind === 'bars') ratio = (+$('#wBars').value * 4 * 60 / S.bpm) / region.duration;
      else if (kind === 'bpm') ratio = clamp(+$('#wFrom').value || S.bpm, 40, 240) / S.bpm;
      else ratio = clamp(+$('#wPct').value || 100, 25, 400) / 100;
      if (ratio < .25 || ratio > 4) { toast('That stretch is too extreme (max 4× either way)'); return; }
      out = DSP.stretch(region, ratio); label = `stretched to ${out.duration.toFixed(2)} s`;
    }
  } catch (e) { console.error(e); toast('Processing failed'); return; }
  pushUndo(); assignBuffer(S.sel, out, p.name, true); addUserSound(p.name + ' (warped)', out);
  fillEdit(); toast('Warp: ' + label);
}
function doTool(t) {
  const i = S.sel, p = pads[i];
  if (t === 'clear') { pushUndo(); pads[i] = newPad(); renderPads(); renderGrid(); select(i, true); dirty(); toast('Pad cleared'); return; }
  if (!p.buffer) { toast('This pad is empty'); return; }
  if (t === 'dupe') {
    let j = -1; for (let k = 1; k < 64; k++) { const c = (i + k) % 64; if (!pads[c].buffer) { j = c; break; } }
    if (j < 0) { toast('No empty pads left'); return; }
    pushUndo(); pads[j] = {...p}; renderPads(); renderGrid(); dirty(); toast(`Copied to ${padLabel(j)}`); return;
  }
  pushUndo();
  if (t === 'normalize') assignBuffer(i, DSP.normalized(p.buffer), p.name, true), pads[i].start = p.start, pads[i].end = p.end;
  else if (t === 'crop') assignBuffer(i, DSP.crop(p.buffer, p.start, p.end), p.name, true);
  else if (t === 'fade') { assignBuffer(i, DSP.faded(DSP.crop(p.buffer, p.start, p.end)), p.name, true); }
  else if (t === 'reverse') { assignBuffer(i, DSP.reversed(p.buffer), p.name, true); pads[i].start = 1 - p.end; pads[i].end = 1 - p.start; }
  select(i, true); fillEdit(); toast({normalize: 'Normalized', crop: 'Cropped to trim', fade: 'Cropped + edges faded', reverse: 'Sample reversed'}[t]);
}

/* =========================================================
   MIXER & FX
   ========================================================= */
function vfader(value, label, onInput) {
  const w = el('div', 'vslot'), inp = el('input', 'hfader'); inp.type = 'range'; inp.min = 0; inp.max = 100; inp.value = value; inp.setAttribute('aria-label', label);
  undoOnce(inp); inp.addEventListener('input', () => onInput(+inp.value)); w.appendChild(inp); return w;
}
function hslider(lbl, min, max, value, aria, onInput) {
  const l = el('label', null, lbl), inp = el('input', 's'); inp.type = 'range'; inp.min = min; inp.max = max; inp.value = value; inp.setAttribute('aria-label', aria);
  undoOnce(inp); inp.addEventListener('input', () => onInput(+inp.value)); l.appendChild(inp); return l;
}
function renderMixer() {
  $$('#mixBanks .mini').forEach(b => setOn(b, +b.dataset.b === S.mixBank));
  const box = $('#mixStrips'); box.replaceChildren();
  for (let s = 0; s < 16; s++) {
    const i = S.mixBank * 16 + s, p = pads[i], name = `${padLabel(i)} ${p.name || 'empty'}`;
    const st = el('div', 'strip-ch' + (i === S.sel ? ' sel' : ''));
    st.append(el('div', 'no', padLabel(i)), el('div', 'nm', p.buffer ? p.name : '—'));
    st.append(hslider('PAN', -100, 100, Math.round(p.pan * 100), name + ' pan', v => { p.pan = v / 100; dirty(); syncIfSel(i); }));
    st.append(hslider('REV', 0, 100, Math.round(p.sRev * 100), name + ' reverb send', v => { p.sRev = v / 100; dirty(); syncIfSel(i); }));
    st.append(hslider('DLY', 0, 100, Math.round(p.sDly * 100), name + ' delay send', v => { p.sDly = v / 100; dirty(); syncIfSel(i); }));
    st.append(vfader(Math.round(p.vol * 100), name + ' level', v => { p.vol = v / 100; dirty(); syncIfSel(i); }));
    const ms = el('div', 'ms'), mb = el('button', 'mb', 'M'), sb = el('button', 'mb solo', 'S');
    mb.setAttribute('aria-label', name + ' mute'); sb.setAttribute('aria-label', name + ' solo'); mb.setAttribute('aria-pressed', 'false'); sb.setAttribute('aria-pressed', 'false');
    setOn(mb, p.mute); setOn(sb, p.solo);
    mb.onclick = () => { p.mute = !p.mute; setOn(mb, p.mute); renderGrid(); dirty(); };
    sb.onclick = () => { p.solo = !p.solo; setOn(sb, p.solo); renderGrid(); dirty(); };
    ms.append(mb, sb); st.appendChild(ms);
    const pv = el('button', 'mini', '▶'); pv.setAttribute('aria-label', 'Preview ' + name); pv.onclick = () => previewPad(i); st.appendChild(pv);
    box.appendChild(st);
  }
}
function syncIfSel(i) { if (i === S.sel) { syncKnobs(); updateScreen(); } }
const FX_DEFS = [
  ['EQ', [['Low', 'eqLo', -15, 15, .5, v => (v > 0 ? '+' : '') + v + ' dB'], ['Mid', 'eqMid', -15, 15, .5, v => (v > 0 ? '+' : '') + v + ' dB'], ['High', 'eqHi', -15, 15, .5, v => (v > 0 ? '+' : '') + v + ' dB']]],
  ['Reverb', [['Room size', 'revSize', .3, 6, .1, v => v.toFixed(1) + ' s'], ['Return', 'revRet', 0, 1, .01, pct]]],
  ['Delay', [['Time', 'dlyDiv', null, null, null, null, [[.25, '1/16'], [.5, '1/8'], [.75, '1/8 dotted'], [1 / 3, '1/8 triplet'], [1, '1/4'], [1.5, '1/4 dotted']]],
    ['Feedback', 'dlyFb', 0, .9, .01, pct], ['Tone', 'dlyTone', 0, 1, .01, pct], ['Return', 'dlyRet', 0, 1, .01, pct]]],
  ['Color', [['Drive', 'drive', 0, 1, .01, pct], ['Bitcrush', 'bits', null, null, null, null, [[16, 'Off'], [12, '12-bit'], [10, '10-bit'], [8, '8-bit'], [6, '6-bit'], [4, '4-bit']]]]],
];
let irTimer = null;
function buildFx() {
  const grid = $('#fxGrid'); grid.replaceChildren();
  FX_DEFS.forEach(([title, rows]) => {
    const box = el('div', 'fxbox'); box.appendChild(el('h3', null, title));
    rows.forEach(([lbl, key, min, max, step, fmt, opts]) => {
      const row = el('label', 'fxrow'); row.appendChild(el('span', null, lbl));
      let ctl, val = el('span', 'chip');
      if (opts) {
        ctl = el('select'); opts.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; ctl.appendChild(o); });
        const cur = opts.reduce((a, o) => Math.abs(o[0] - S.fx[key]) < Math.abs(a[0] - S.fx[key]) ? o : a); ctl.value = cur[0]; val.textContent = '';
        ctl.onchange = () => { S.fx[key] = +ctl.value; applyFx(G); dirty(); };
      } else {
        ctl = el('input'); ctl.type = 'range'; ctl.min = min; ctl.max = max; ctl.step = step; ctl.value = S.fx[key]; val.textContent = fmt(S.fx[key]);
        ctl.oninput = () => {
          S.fx[key] = +ctl.value; val.textContent = fmt(S.fx[key]); dirty();
          if (key === 'revSize') { clearTimeout(irTimer); irTimer = setTimeout(() => applyFx(G), 250); } else applyFx(G);
        };
      }
      ctl.setAttribute('aria-label', `${title} ${lbl}`);
      row.append(ctl, val); box.appendChild(row);
    });
    grid.appendChild(box);
  });
  const rb = el('button', 'mini', 'Reset FX'); rb.onclick = () => { S.fx = defaultFx(); applyFx(G); buildFx(); dirty(); };
  grid.appendChild(rb);
}

/* =========================================================
   MIDI
   ========================================================= */
let midi = null, midiOutPort = null, clockTimes = [], ledTimer = null;
function flashMidiLed() { const l = $('#midiLed'); l.classList.add('on'); clearTimeout(ledTimer); ledTimer = setTimeout(() => l.classList.remove('on'), 90); }
const perfTime = t => performance.now() + (t - ctx.currentTime) * 1000;
function midiSend(data, t) { if (!midiOutPort) return; try { midiOutPort.send(data, t != null && ctx ? perfTime(t) : undefined); } catch (_) {} }
function midiNote(i, vel, t, dur) {
  if (!midiOutPort) return;
  const ch = S.midiCh & 15, note = 36 + i;
  midiSend([0x90 | ch, note, clamp(Math.round(vel * 127), 1, 127)], t);
  if (dur != null) midiSend([0x80 | ch, note, 0], t + dur);
}
function midiNoteOff(i) { if (midiOutPort) midiSend([0x80 | (S.midiCh & 15), 36 + i, 0]); }
function midiPanic() { if (midiOutPort) midiSend([0xb0 | (S.midiCh & 15), 123, 0]); }
function noteToPad(n) { const slot = midiMap.indexOf(n); if (slot >= 0) return S.bank * 16 + slot; if (n >= 36 && n < 100) return n - 36; return null; }
function onMidi(e) {
  const [st, d1, d2] = e.data, type = st & 0xf0;
  if (st === 0xf8) { if (S.clock === 'follow') clockIn(e.timeStamp); return; }
  if (st === 0xfa) { if (S.clock === 'follow') { stop(); play(); } return; }
  if (st === 0xfb) { if (S.clock === 'follow') play(); return; }
  if (st === 0xfc) { if (S.clock === 'follow') stop(); return; }
  if (st >= 0xf0) return;
  flashMidiLed();
  const ch = st & 15;
  if (type === 0xb0) { midiBind('cc', ch, d1, d2); return; }
  if (type !== 0x90 && type !== 0x80) return;
  if (midiBind('note', ch, d1, type === 0x90 ? d2 : 0)) return;
  if (type === 0x90 && d2 > 0) {
    if (mapping) { const slot = S.sel % 16; midiMap = midiMap.map(n => n === d1 ? -1 : n); midiMap[slot] = d1; setMapping(false); dirty(); toast(`MIDI note ${d1} → pad ${slot + 1} (any bank)`); tour.notify('map'); return; }
    const i = noteToPad(d1); if (i != null) { IO.padCh = ch; padDown(i, d2 / 127); }
  } else if (type === 0x80 || (type === 0x90 && d2 === 0)) { const i = noteToPad(d1); if (i != null) padUp(i); }
}
function clockIn(ts) {
  if (clockTimes.length && ts - clockTimes[clockTimes.length - 1] > 500) clockTimes = [];
  clockTimes.push(ts); if (clockTimes.length > 48) clockTimes.shift();
  if (clockTimes.length >= 24 && clockTimes.length % 12 === 0) {
    const per = (clockTimes[clockTimes.length - 1] - clockTimes[0]) / (clockTimes.length - 1), bpm = 60000 / (per * 24);
    if (Math.abs(bpm - S.bpm) >= .6) setBpm(bpm);
  }
}
async function enableMidi(quiet) {
  if (!navigator.requestMIDIAccess) { $('#midiStatus').textContent = 'Web MIDI is not available in this browser. Use Chrome, Edge or Opera on a computer.'; return; }
  try { midi = await navigator.requestMIDIAccess(); }
  catch (e) { if (!quiet) $('#midiStatus').textContent = 'MIDI access was blocked. Allow it in your browser\'s site settings and try again.'; return; }
  lsSet('midi', '1'); midi.onstatechange = fillMidi; fillMidi();
  $('#midiEnable').hidden = true; $('#midiForm').hidden = false;
}
function fillMidi() {
  if (!midi) return;
  const ins = [...midi.inputs.values()], outs = [...midi.outputs.values()];
  $('#midiStatus').textContent = `MIDI ready · ${ins.length} input${ins.length === 1 ? '' : 's'}, ${outs.length} output${outs.length === 1 ? '' : 's'} found.`;
  const mi = $('#midiIn'); mi.replaceChildren(Object.assign(el('option', null, 'All inputs'), {value: 'all'}), Object.assign(el('option', null, 'None'), {value: 'none'}), ...ins.map(p => Object.assign(el('option', null, p.name), {value: p.id})));
  mi.value = [...mi.options].some(o => o.value === S.midiIn) ? S.midiIn : 'all';
  const mo = $('#midiOut'); mo.replaceChildren(Object.assign(el('option', null, 'None'), {value: ''}), ...outs.map(p => Object.assign(el('option', null, p.name), {value: p.id})));
  mo.value = [...mo.options].some(o => o.value === S.midiOut) ? S.midiOut : '';
  ins.forEach(p => { p.onmidimessage = (S.midiIn === 'all' || S.midiIn === p.id) ? onMidi : null; });
  midiOutPort = S.midiOut ? midi.outputs.get(S.midiOut) || null : null;
  const lo = $('#ledOut'); lo.replaceChildren(Object.assign(el('option', null, 'Off'), {value: ''}), ...outs.map(p => Object.assign(el('option', null, p.name), {value: p.id})));
  lo.value = [...lo.options].some(o => o.value === IO.ledOutId) ? IO.ledOutId : '';
  ledRefresh();
  const mpc = ins.find(p => /mpc/i.test(p.name));
  if (mpc && !lsGet('mpcHint')) { lsSet('mpcHint', '1'); toast(`${mpc.name} detected — open Setup → MIDI and press "Learn pads" to map it`); }
}

/* =========================================================
   EXPORT
   ========================================================= */
function arrangement(range) {
  const seq = []; let at = 0;
  if (range === 'song') { for (const r of song) for (let k = 0; k < r.reps; k++) { seq.push({pat: r.pat, at}); at += patLen(patterns[r.pat]); } }
  else { for (let k = 0; k < +range; k++) { seq.push({pat: S.pat, at}); at += patLen(patterns[S.pat]); } }
  return {seq, total: at};
}
function events(range) {
  const {seq, total} = arrangement(range), ev = [];
  for (const {pat, at} of seq) {
    const p = patterns[pat], len = patLen(p);
    for (const key in p.rows) {
      const i = +key, row = p.rows[key];
      for (let s = 0; s < len; s++) {
        const n = row[s]; if (!n) continue;
        if (n.p < 1 && Math.random() > n.p) continue;
        ev.push({pad: i, pos: Math.max(0, at + s + (s % 2 ? S.swing : 0) + n.n), v: n.v, hold: holdSteps(p, i, s)});
      }
    }
  }
  ev.sort((a, b) => a.pos - b.pos);
  return {ev, total};
}
async function render(ev, total, solo) {
  const sd = stepDur(), len = total * sd, tail = 1 + Math.max(S.fx.revRet > 0 ? S.fx.revSize : 0, S.fx.dlyRet > 0 && S.fx.dlyFb > 0 ? 3 : 0);
  const sr = 44100, oc = new OfflineAudioContext(2, Math.ceil((len + tail) * sr), sr);
  const g = buildGraph(oc), reg = makeReg();
  for (const e of ev) {
    if (solo != null ? e.pad !== solo : !audible(e.pad)) continue;
    if (!pads[e.pad].buffer) continue;
    const t = e.pos * sd; trigger(oc, g, reg, e.pad, t, e.v, pads[e.pad].mode !== 'oneshot' ? t + e.hold * sd : null);
  }
  const out = await oc.startRendering();
  let last = 0; for (let c = 0; c < 2; c++) { const d = out.getChannelData(c); for (let i = d.length - 1; i > last; i--) if (Math.abs(d[i]) > .0005) { last = i; break; } }
  const n = Math.min(out.length, Math.max(Math.ceil(len * sr), last + Math.ceil(.05 * sr)));
  return DSP.makeBuffer([out.getChannelData(0).slice(0, n), out.getChannelData(1).slice(0, n)], sr);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
async function doExport() {
  const what = $('#exportWhat').value, range = $('#exportRange').value, btn = $('#btnExport');
  const {ev, total} = events(range);
  if (!ev.length) { toast(range === 'song' ? 'The song has no notes yet' : 'This pattern is empty — add some steps first'); return; }
  const tag = range === 'song' ? 'song' : `P${String(S.pat + 1).padStart(2, '0')}x${range}`, base = `beatpad-${tag}-${S.bpm}bpm-${stamp()}`;
  btn.disabled = true;
  try {
    if (what === 'midi') {
      const notes = ev.map(e => ({tick: Math.round(e.pos * 24), dur: pads[e.pad].mode !== 'oneshot' ? Math.round(e.hold * 24) : 22, note: 36 + e.pad, vel: e.v}));
      Codec.download(Codec.smf(notes, S.bpm, 96, 'BeatPad ' + tag), base + '.mid'); toast('Exported MIDI file (pads → notes 36–99, channel 10)');
    } else if (what === 'stems') {
      const used = [...new Set(ev.map(e => e.pad))].filter(i => audible(i)).sort((a, b) => a - b), bufs = [];
      for (let k = 0; k < used.length; k++) {
        const i = used[k]; setStatus(`RENDERING STEM ${k + 1}/${used.length} · ${padLabel(i)}`, true);
        bufs.push(await render(ev, total, i));
      }
      const L = Math.max(...bufs.map(b => b.length)); // pad every stem to the same length
      const files = bufs.map((b, k) => {
        const chs = DSP.chans(b).map(d => { const o = new Float32Array(L); o.set(d); return o; });
        return {name: `${padLabel(used[k])}-${Codec.safeName(pads[used[k]].name)}.wav`, data: new Uint8Array(Codec.wav(DSP.makeBuffer(chs, b.sampleRate)))};
      });
      setStatus('PACKING ZIP…', true);
      Codec.download(Codec.zip(files), base + '-stems.zip'); toast(`Exported ${files.length} stems (WAV, same length, line up at 0:00)`);
    } else {
      setStatus('RENDERING…', true);
      const buf = await render(ev, total, null);
      let blob;
      if (what === 'mp3') { setStatus('ENCODING MP3…', true); blob = await Codec.mp3(buf); } else blob = new Blob([Codec.wav(buf)], {type: 'audio/wav'});
      Codec.download(blob, `${base}.${what}`); toast(`Exported ${what.toUpperCase()} (${buf.duration.toFixed(1)} s)`);
    }
  } catch (e) {
    console.error(e); toast(e.message === 'encoder' ? "MP3 encoder couldn't load — choose WAV instead" : 'Export failed');
  } finally { btn.disabled = false; setStatus(''); }
}
let takeRec = null;
function toggleTake() {
  initAudio();
  if (takeRec) { takeRec.stop(); return; }
  if (!recDest || !window.MediaRecorder) { toast('Live recording is not supported in this browser'); return; }
  const chunks = [], rec = new MediaRecorder(recDest.stream); takeRec = rec;
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    takeRec = null; setOn($('#btnTake'), false); setStatus('ENCODING TAKE…', true);
    const blob = new Blob(chunks, {type: rec.mimeType});
    try { const buf = await decode(await blob.arrayBuffer()); Codec.download(await Codec.mp3(buf), `beatpad-take-${stamp()}.mp3`); toast('Take exported as MP3'); }
    catch (e) { Codec.download(blob, `beatpad-take-${stamp()}.${(rec.mimeType || '').includes('mp4') ? 'm4a' : 'webm'}`); toast('Saved take in its original format'); }
    setStatus('');
  };
  rec.start(); setOn($('#btnTake'), true); toast('Recording take — play anything, press Rec Take to stop');
}
function saveProject() {
  setStatus('SAVING…', true);
  setTimeout(() => {
    Codec.download(new Blob([JSON.stringify(serialize(true))], {type: 'application/json'}), `beatpad-project-${stamp()}.json`);
    setStatus(''); toast('Project file saved (sounds, patterns, song, mixer, maps)');
  }, 20);
}
async function openProject(file) {
  initAudio();
  try { const d = JSON.parse(await file.text()); pushUndo(); await deserialize(d); refreshAll(); dirty(); toast('Project opened'); }
  catch (e) { console.error(e); toast("That doesn't look like a BeatPad project file"); }
}

/* =========================================================
   MODALS, KEY MAPPING, KEYBOARD
   ========================================================= */
let lastFocus = null;
function openModal(id, tab) {
  const m = $(id); lastFocus = document.activeElement; m.hidden = false;
  if (tab) { const t = m.querySelector(`.tab[data-tab="${tab}"]`); if (t) t.click(); }
  const f = m.querySelector('.x:not(.mxbtn)'); if (f) f.focus();
}
function closeModal(m) { m.hidden = true; if (fsAudio) fsAudio.pause(); if (lastFocus && lastFocus.focus) lastFocus.focus(); }
const openModalEl = () => $$('.modal').find(m => !m.hidden);
$$('.modal').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) closeModal(m); });
  const tabs = m.querySelectorAll('.tab');
  tabs.forEach(t => t.addEventListener('click', () => {
    tabs.forEach(x => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
    m.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== t.dataset.tab);
    if (m.id === 'editModal') { if (t.dataset.tab === 'chop') computeChop(); drawEdit(); }
    if (m.id === 'library' && t.dataset.tab === 'kits') renderKits();
  }));
});
/* pop-up sizing: remember a size you drag, maximize button, double-click the title bar */
$$('.modal').forEach(m => {
  const sh = m.querySelector('.sheet'), head = m.querySelector('.sheet-head'), x = head.querySelector('.x');
  const wrap = el('div', 'hbtns'), mx = el('button', 'x mxbtn', '⤢'); mx.title = 'Maximize'; mx.setAttribute('aria-label', 'Maximize panel');
  x.replaceWith(wrap); wrap.append(mx, x);
  const key = 'size.' + m.id;
  const setMax = on => { sh.classList.toggle('max', on); mx.textContent = on ? '⤡' : '⤢'; mx.title = on ? 'Restore size' : 'Maximize'; mx.setAttribute('aria-label', mx.title + ' panel'); lsSet(key + '.max', on ? '1' : ''); redrawModal(m); };
  mx.onclick = () => setMax(!sh.classList.contains('max'));
  head.addEventListener('dblclick', e => { if (!e.target.closest('button')) setMax(!sh.classList.contains('max')); });
  try { const v = JSON.parse(lsGet(key) || 'null'); if (v && v.w > 300 && v.h > 200) { sh.style.width = v.w + 'px'; sh.style.height = v.h + 'px'; } } catch (_) {}
  if (lsGet(key + '.max')) setMax(true);
  let t = null;
  if (window.ResizeObserver) new ResizeObserver(() => {
    if (m.hidden || sh.classList.contains('max')) return;
    if (sh.style.width || sh.style.height) { clearTimeout(t); t = setTimeout(() => lsSet(key, JSON.stringify({w: Math.round(sh.offsetWidth), h: Math.round(sh.offsetHeight)})), 300); }
    redrawModal(m);
  }).observe(sh);
});
function redrawModal(m) { if (m.id === 'editModal' && !m.hidden) requestAnimationFrame(drawEdit); }
let mapping = false;
function setMapping(on) { mapping = on; setOn($('#btnMapKey'), on); setStatus(on ? `MAP: press a key or hit a MIDI pad for PAD ${(S.sel % 16) + 1} (Esc cancels)` : '', on); }
const SHORTCUT_CODES = new Set(['Space']);
document.addEventListener('keydown', e => {
  if (!powered) { if ((e.code === 'Enter' || e.code === 'Space') && !$('#power').disabled && !(e.target.matches && e.target.matches('input,select,textarea'))) { e.preventDefault(); powerOn(); } return; }
  const t = e.target;
  const typing = t.matches && t.matches('input:not([type=range]):not([type=checkbox]),textarea,select');
  if (IO.learning && !typing) {
    e.preventDefault();
    if (e.code === 'Escape') { IO.learning = null; setStatus(''); renderBinds(); return; }
    if (/^(Meta|Control|Alt)/.test(e.code) || e.repeat) return;
    learnFrom({t: 'key', code: e.code}); return;
  }
  if ((IO.padLearn >= 0 || IO.knobLearn >= 0) && e.code === 'Escape') { IO.padLearn = IO.knobLearn = -1; setStatus(''); renderLearnInfo(); return; }
  if (mapping) {
    e.preventDefault();
    if (e.code === 'Escape') { setMapping(false); return; }
    if (SHORTCUT_CODES.has(e.code)) { toast('Space is reserved for Play/Stop'); return; }
    if (/^(Meta|Control|Alt|Shift)/.test(e.code)) return;
    const slot = S.sel % 16;
    keyMap.forEach(k => { if (k.code === e.code) { k.code = null; k.label = ''; } });
    keyMap[slot] = {code: e.code, label: codeLabel(e.code, e.key)};
    setMapping(false); renderPads(); updateScreen(); dirty(); tour.notify('map'); toast(`Key ${keyMap[slot].label} → pad ${slot + 1} (every bank)`);
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !typing && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && !typing && e.code === 'KeyY') { e.preventDefault(); redo(); return; }
  if (typing) return;
  const onSlider = t.getAttribute && t.getAttribute('role') === 'slider';
  if (tour.active && !onSlider) {
    if (e.code === 'ArrowRight' || e.code === 'Enter') { e.preventDefault(); tour.next(); return; }
    if (e.code === 'ArrowLeft') { e.preventDefault(); tour.prev(); return; }
    if (e.code === 'Escape') { tour.end(); return; }
  }
  if (e.code === 'Escape') { const m = openModalEl(); if (m) closeModal(m); return; }
  if (openModalEl()) return;
  if (keyBind(e, true)) return;
  const slot = keyMap.findIndex(k => k.code === e.code);
  if (e.repeat) { if (slot >= 0 || e.code === 'Space') e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.shiftKey && /^Digit[1-4]$/.test(e.code)) { e.preventDefault(); setBank(+e.code.slice(5) - 1); return; }
  if (slot >= 0) { e.preventDefault(); padDown(S.bank * 16 + slot, 1); return; }
  if (e.code === 'Space') { e.preventDefault(); isPlaying ? stop() : play(); return; }
  if (onSlider) return;
  const sc = {BracketLeft: () => setPattern(S.pat - 1), BracketRight: () => setPattern(S.pat + 1), KeyN: toggleNR, KeyM: toggleMetro, KeyL: toggleFull, KeyT: tapTempo}[e.code];
  if (sc) { e.preventDefault(); sc(); }
});
document.addEventListener('keyup', e => { if (keyBind(e, false)) return; const slot = keyMap.findIndex(k => k.code === e.code); if (slot >= 0) padUp(S.bank * 16 + slot); });
window.addEventListener('blur', () => { [...held.keys()].forEach(padUp); });
function toggleNR() { S.nr = !S.nr; setOn($('#btnNR'), S.nr); if (!S.nr) [...held.keys()].forEach(i => { const h = held.get(i); if (h) h.next = null; }); setStatus(S.nr ? `NOTE REPEAT ${$('#nrRate').selectedOptions[0].text} — hold a pad` : 'NOTE REPEAT OFF'); tour.notify('nr'); notifyState(); }
function toggleMetro() { S.metro = !S.metro; setOn($('#btnMetro'), S.metro); dirty(); notifyState(); }
function toggleFull() { S.full = !S.full; setOn($('#btnFull'), S.full); setStatus(S.full ? 'FULL LEVEL ON' : 'VELOCITY ON'); notifyState(); }

/* =========================================================
   PERIPHERALS — actions + bindings (keys, MIDI notes/CC, gamepad, pedals), pad LEDs
   ========================================================= */
const IO = {binds: [], learning: null, padLearn: -1, knobLearn: -1, padCh: 9, ledOutId: '', ccDown: new Set(), gpPrev: {}, gpT: 0, padHeld: {}, gpSeen: false};
const ACTIONS = {};
const defA = (id, l, g, o) => { ACTIONS[id] = Object.assign({id, l, g}, o); };
function toggleSeqRec() { S.seqRec = !S.seqRec; setOn($('#btnSeqRec'), S.seqRec); recUndoDone = false; if (S.seqRec && !isPlaying) play(); notifyState(); }
function setNR(on) { if (!!S.nr !== on) toggleNR(); }
function selectStep(d) { const i = (S.sel + d + 64) % 64; if (i >> 4 !== S.bank) { S.bank = i >> 4; renderPads(); renderGrid(); } select(i); previewPad(i); }
defA('playstop', 'Play / Stop', 'Transport', {press: () => isPlaying ? stop() : play()});
defA('play', 'Play', 'Transport', {press: play});
defA('stop', 'Stop', 'Transport', {press: stop});
defA('seqrec', 'Seq Record on/off', 'Transport', {press: toggleSeqRec});
defA('metro', 'Metronome on/off', 'Transport', {press: toggleMetro});
defA('tap', 'Tap tempo', 'Transport', {press: tapTempo});
defA('samplerec', 'Sample Record start/stop', 'Recording', {press: () => toggleMic()});
defA('take', 'Rec Take start/stop', 'Recording', {press: toggleTake});
defA('undo', 'Undo', 'Recording', {press: undo});
defA('redo', 'Redo', 'Recording', {press: redo});
defA('nrhold', 'Note Repeat (hold)', 'Performance', {press: () => setNR(true), release: () => setNR(false)});
defA('nr', 'Note Repeat on/off', 'Performance', {press: toggleNR});
defA('full', 'Full Level on/off', 'Performance', {press: toggleFull});
defA('preview', 'Play selected pad', 'Performance', {press: v => padDown(S.sel, v || 1), release: () => padUp(S.sel)});
defA('bankprev', 'Previous bank', 'Navigation', {press: () => setBank((S.bank + 3) % 4)});
defA('banknext', 'Next bank', 'Navigation', {press: () => setBank((S.bank + 1) % 4)});
defA('patprev', 'Previous pattern', 'Navigation', {press: () => setPattern(S.pat - 1)});
defA('patnext', 'Next pattern', 'Navigation', {press: () => setPattern(S.pat + 1)});
defA('padprev', 'Select previous pad', 'Navigation', {press: () => selectStep(-1)});
defA('padnext', 'Select next pad', 'Navigation', {press: () => selectStep(1)});
defA('kpage', 'Next knob page', 'Navigation', {press: () => $('#btnKPage').click()});
for (let j = 0; j < 3; j++) defA('k' + (j + 1), `Knob K${j + 1} (current page)`, 'Knobs & levels', {cont: true,
  get: () => { const o = KPAGES[S.kpage][j]; return (pads[S.sel][o.k] - o.min) / (o.max - o.min); },
  set: f => { const o = KPAGES[S.kpage][j]; pushUndoThrottled(); pads[S.sel][o.k] = +clamp(Math.round((o.min + f * (o.max - o.min)) / o.step) * o.step, o.min, o.max).toFixed(4); syncKnobs(); updateScreen(); dirty(); }});
defA('master', 'Master volume', 'Knobs & levels', {cont: true, get: () => S.master / 100, set: f => { S.master = Math.round(f * 100); $('#fader').value = S.master; $('#faderVal').textContent = S.master; if (G) G.master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, .02); dirty(); }});
defA('swing', 'Swing', 'Knobs & levels', {cont: true, get: () => S.swing / .3, set: f => { S.swing = clamp(f, 0, 1) * .3; syncSwing(); dirty(); }});
defA('bpm', 'Tempo (40–240)', 'Knobs & levels', {cont: true, get: () => (S.bpm - 40) / 200, set: f => setBpm(40 + clamp(f, 0, 1) * 200)});
for (let n = 1; n <= 16; n++) defA('pad' + n, `Pad ${n} (current bank)`, 'Pads', {
  press: v => { const i = S.bank * 16 + n - 1; IO.padHeld[n] = i; padDown(i, v == null ? 1 : v); },
  release: () => { const i = IO.padHeld[n]; if (i != null) { padUp(i); delete IO.padHeld[n]; } }});

const sameSrc = (a, b) => a.t === b.t && (a.t === 'key' ? a.code === b.code : a.t === 'note' || a.t === 'cc' ? a.ch === b.ch && a.n === b.n : a.t === 'gpb' ? a.b === b.b : a.axis === b.axis && (a.dir || 0) === (b.dir || 0));
function bindLabel(b) {
  if (b.t === 'key') return 'Key ' + codeLabel(b.code);
  if (b.t === 'note') return `Note ${b.n} · ch${b.ch + 1}`;
  if (b.t === 'cc') return `CC ${b.n} · ch${b.ch + 1}${b.mode === 'rel' ? ' · relative' : ''}`;
  if (b.t === 'gpb') return 'Gamepad button ' + b.b;
  return `Gamepad stick axis ${b.axis}${b.dir ? (b.dir > 0 ? '+' : '−') : ''}`;
}
function saveBinds() { lsSet('binds', JSON.stringify(IO.binds)); }
function loadBinds() {
  try { const a = JSON.parse(lsGet('binds') || '[]'); if (Array.isArray(a)) IO.binds = a.filter(b => b && ACTIONS[b.a] && ['key', 'note', 'cc', 'gpb', 'gpa'].includes(b.t)); } catch (_) {}
  const pc = lsGet('padCh'); if (pc != null) IO.padCh = clamp(+pc || 0, 0, 15);
  IO.ledOutId = lsGet('ledOut') || '';
}
function learnFrom(src) {
  const a = IO.learning; if (!a) return false;
  IO.binds = IO.binds.filter(b => !sameSrc(b, src));
  IO.binds.push(Object.assign({a}, src)); IO.learning = null; saveBinds(); renderBinds();
  setStatus(''); toast(`${bindLabel(src)} → ${ACTIONS[a].l}`); return true;
}
function startLearn(a) { IO.learning = a; renderBinds(); setStatus(`LEARN: press a key, MIDI pad/knob/button, pedal or gamepad button for "${ACTIONS[a].l}" (Esc cancels)`, true); }
function fire(b, down, val) {
  const A = ACTIONS[b.a]; if (!A) return;
  if (A.cont) return;
  if (down) A.press && A.press(val); else A.release && A.release();
}
function bindsFor(pred) { return IO.binds.filter(pred); }

/* keyboard */
function keyBind(e, down) {
  const list = bindsFor(b => b.t === 'key' && b.code === e.code); if (!list.length) return false;
  e.preventDefault(); if (down && e.repeat) return true;
  list.forEach(b => fire(b, down)); return true;
}

/* MIDI notes + CC (returns true when consumed) */
function midiBind(type, ch, n, v) {
  if (type === 'note') {
    const on = v > 0;
    if (on && IO.learning) return learnFrom({t: 'note', ch, n});
    if (on && IO.padLearn >= 0) {
      midiMap = midiMap.map(x => x === n ? -1 : x); midiMap[IO.padLearn] = n; IO.padCh = ch; lsSet('padCh', ch);
      IO.padLearn++; dirty();
      if (IO.padLearn >= 16) { IO.padLearn = -1; setStatus(''); toast('All 16 controller pads learned'); ledRefresh(); }
      else setStatus(`PAD LEARN: now hit pad ${IO.padLearn + 1} on your controller (Esc to stop)`, true);
      renderLearnInfo(); return true;
    }
    const list = bindsFor(b => b.t === 'note' && b.ch === ch && b.n === n); if (!list.length) return false;
    list.forEach(b => fire(b, on, v / 127)); return true;
  }
  // CC
  if (IO.learning) { if (v === 0) return true; return learnFrom({t: 'cc', ch, n, mode: [1, 2, 3, 61, 62, 63, 65, 66, 67, 125, 126, 127].includes(v) && ACTIONS[IO.learning].cont ? 'rel' : 'abs'}); }
  if (IO.knobLearn >= 0) {
    const a = 'k' + (IO.knobLearn + 1), src = {t: 'cc', ch, n, mode: [1, 2, 3, 63, 65, 125, 126, 127].includes(v) ? 'rel' : 'abs'};
    IO.binds = IO.binds.filter(b => !sameSrc(b, src) && !(b.a === a && b.t === 'cc')); IO.binds.push(Object.assign({a}, src)); saveBinds();
    IO.knobLearn++; if (IO.knobLearn >= 3) { IO.knobLearn = -1; setStatus(''); toast('Knobs K1–K3 learned'); } else setStatus(`KNOB LEARN: now turn the knob you want as K${IO.knobLearn + 1}`, true);
    renderLearnInfo(); renderBinds(); return true;
  }
  const list = bindsFor(b => b.t === 'cc' && b.ch === ch && b.n === n); if (!list.length) return false;
  list.forEach(b => {
    const A = ACTIONS[b.a];
    if (A.cont) {
      if (b.mode === 'rel') { const d = v < 64 ? v : v - 128; A.set(clamp(A.get() + d / 100, 0, 1)); }
      else A.set(v / 127);
    } else {
      const key = ch + ':' + n, was = IO.ccDown.has(key);
      if (v >= 64 && !was) { IO.ccDown.add(key); fire(b, true, 1); }
      else if (v < 64 && was) { IO.ccDown.delete(key); fire(b, false); }
    }
  });
  return true;
}

/* gamepads + gamepad-style foot pedals */
const GP_DEFAULTS = [[0, 'pad1'], [1, 'pad2'], [2, 'pad3'], [3, 'pad4'], [4, 'pad5'], [5, 'pad6'], [6, 'pad7'], [7, 'pad8'], [12, 'pad9'], [13, 'pad10'], [14, 'pad11'], [15, 'pad12'], [10, 'pad13'], [11, 'pad14'], [9, 'playstop'], [8, 'seqrec']];
function loadGamepadDefaults() {
  IO.binds = IO.binds.filter(b => b.t !== 'gpb' && b.t !== 'gpa');
  GP_DEFAULTS.forEach(([b, a]) => IO.binds.push({a, t: 'gpb', b}));
  IO.binds.push({a: 'k1', t: 'gpa', axis: 0}, {a: 'k2', t: 'gpa', axis: 1}, {a: 'k3', t: 'gpa', axis: 3});
  saveBinds(); renderBinds();
}
function pollGamepads() {
  if (!navigator.getGamepads) return;
  const now = performance.now(), dt = IO.gpT ? Math.min(.1, (now - IO.gpT) / 1000) : 0; IO.gpT = now;
  const pads_ = [...navigator.getGamepads()].filter(Boolean);
  if (!pads_.length) return;
  if (!IO.gpSeen) {
    IO.gpSeen = true;
    if (!IO.binds.some(b => b.t === 'gpb' || b.t === 'gpa')) { loadGamepadDefaults(); toast(`Gamepad connected: ${pads_[0].id.slice(0, 40)} — default layout loaded`); }
    renderGpStatus();
  }
  for (const gp of pads_) {
    const prev = IO.gpPrev[gp.index] || (IO.gpPrev[gp.index] = {b: [], a: []});
    gp.buttons.forEach((btn, bi) => {
      const down = btn.pressed || btn.value > .5, was = !!prev.b[bi]; prev.b[bi] = down;
      if (down === was) return;
      if (down && IO.learning) { learnFrom({t: 'gpb', b: bi}); return; }
      bindsFor(b => b.t === 'gpb' && b.b === bi).forEach(b => fire(b, down, btn.value > 0 && btn.value < 1 ? clamp(btn.value * 1.4, .2, 1) : 1));
    });
    gp.axes.forEach((val, ai) => {
      const dir = val > .6 ? 1 : val < -.6 ? -1 : 0, wasDir = prev.a[ai] || 0; prev.a[ai] = dir;
      if (dir && dir !== wasDir && IO.learning) { learnFrom(ACTIONS[IO.learning].cont ? {t: 'gpa', axis: ai} : {t: 'gpa', axis: ai, dir}); return; }
      bindsFor(b => b.t === 'gpa' && b.axis === ai).forEach(b => {
        const A = ACTIONS[b.a];
        if (A.cont) { if (Math.abs(val) > .2) A.set(clamp(A.get() - val * dt * .9, 0, 1)); } // push stick up = increase
        else if (b.dir) { const on = dir === b.dir, wasOn = wasDir === b.dir; if (on !== wasOn) fire(b, on, 1); }
      });
    });
  }
}
addEventListener('gamepadconnected', () => { IO.gpSeen = false; renderGpStatus(); });
addEventListener('gamepaddisconnected', renderGpStatus);
function renderGpStatus() {
  const g = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  $('#gpStatus').textContent = g.length ? `Connected: ${g.map(x => x.id.replace(/\(.*?\)/g, '').trim().slice(0, 40)).join(', ')}` : 'No gamepad detected. Plug one in (or pair over Bluetooth) and press any button.';
}

/* controller pad lights (MIDI feedback) */
function ledPort() { return IO.ledOutId && midi ? midi.outputs.get(IO.ledOutId) || null : null; }
function ledSlot(slot, lvl) { const p = ledPort(), n = midiMap[slot]; if (!p || n < 0) return; try { p.send([0x90 | IO.padCh, n, lvl]); } catch (_) {} }
function ledRefresh() { if (!ledPort()) return; for (let s = 0; s < 16; s++) { const i = S.bank * 16 + s; ledSlot(s, pads[i].buffer ? (i === S.sel ? 64 : 20) : 0); } }
const ledTimers = {};
function ledFlash(i) { if (!ledPort() || i >> 4 !== S.bank) return; const s = i % 16; ledSlot(s, 127); clearTimeout(ledTimers[s]); ledTimers[s] = setTimeout(() => ledSlot(s, pads[i].buffer ? (i === S.sel ? 64 : 20) : 0), 110); }

/* setup UI: bindings list + learn helpers */
function renderBinds() {
  const box = $('#bindList'); if (!box) return; box.replaceChildren();
  let group = '';
  Object.values(ACTIONS).forEach(A => {
    if (A.g !== group) { group = A.g; box.appendChild(el('div', 'grp', group)); }
    const row = el('div', 'bindrow' + (IO.learning === A.id ? ' learning' : ''));
    row.appendChild(el('span', 'bl', A.l));
    const chips = el('span', 'chips');
    IO.binds.filter(b => b.a === A.id).forEach(b => {
      const c = el('span', 'bchip', bindLabel(b));
      if (b.t === 'cc' && A.cont) { const m = el('button', 'mini', b.mode === 'rel' ? 'REL' : 'ABS'); m.title = 'Absolute knob/fader, or relative (endless) encoder'; m.onclick = () => { b.mode = b.mode === 'rel' ? 'abs' : 'rel'; saveBinds(); renderBinds(); }; c.appendChild(m); }
      const x = el('button', 'mini', '✕'); x.setAttribute('aria-label', 'Remove ' + bindLabel(b)); x.onclick = () => { IO.binds = IO.binds.filter(y => y !== b); saveBinds(); renderBinds(); };
      c.appendChild(x); chips.appendChild(c);
    });
    const lb = el('button', 'mini blue', IO.learning === A.id ? 'Listening…' : 'Learn');
    lb.onclick = () => IO.learning === A.id ? (IO.learning = null, setStatus(''), renderBinds()) : startLearn(A.id);
    row.append(chips, lb); box.appendChild(row);
  });
}
function renderLearnInfo() {
  const n = midiMap.filter(x => x >= 0).length;
  $('#padLearnInfo').textContent = IO.padLearn >= 0 ? `Listening — hit pad ${IO.padLearn + 1} of 16 on your controller…` :
    IO.knobLearn >= 0 ? `Listening — turn the knob for K${IO.knobLearn + 1}…` :
    `Pad notes: ${midiMap.map(x => x < 0 ? '—' : x).join(' ')} (channel ${IO.padCh + 1})`;
}

/* =========================================================
   AUDIO INTERFACES — input/output devices, gain, monitoring, threshold record
   ========================================================= */
const AIO = {inId: lsGet('inId') || '', outId: lsGet('outId') || '', chan: lsGet('inChan') || 'stereo', gain: +(lsGet('inGain') || 100),
  monitor: false, thresh: lsGet('thresh') === '1', thrDb: +(lsGet('thrDb') || -30), autoStop: lsGet('autoStop') !== '0'};
let inp = null, micState = 'idle', micRec = null, micTimer = null, armTimer = null;
const lvlBuf = new Float32Array(1024);
function inputPeakDb() { if (!inp) return -120; inp.an.getFloatTimeDomainData(lvlBuf); let p = 0; for (let i = 0; i < lvlBuf.length; i++) { const a = Math.abs(lvlBuf[i]); if (a > p) p = a; } return 20 * Math.log10(p + 1e-9); }
async function openInput() {
  initAudio(); if (ctx.state === 'suspended') ctx.resume();
  if (inp && inp.id === AIO.inId) return inp;
  closeInput();
  if (!navigator.mediaDevices) throw new Error('unsupported');
  const audio = {echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: {ideal: 2}};
  if (AIO.inId) audio.deviceId = {exact: AIO.inId};
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({audio}); }
  catch (e) { if (AIO.inId && e.name === 'OverconstrainedError') { AIO.inId = ''; lsSet('inId', ''); stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}}); } else throw e; }
  const src = ctx.createMediaStreamSource(stream), g = ctx.createGain(), an = ctx.createAnalyser(), dest = ctx.createMediaStreamDestination(), mon = ctx.createGain();
  an.fftSize = 1024; g.gain.value = AIO.gain / 100; mon.gain.value = AIO.monitor ? 1 : 0;
  src.connect(g); g.connect(an); g.connect(dest); g.connect(mon); mon.connect(ctx.destination);
  inp = {stream, src, g, an, dest, mon, id: AIO.inId}; micAnalyser = an;
  listDevices();
  return inp;
}
function closeInput() {
  if (!inp) return;
  inp.stream.getTracks().forEach(t => t.stop());
  try { inp.src.disconnect(); inp.g.disconnect(); inp.mon.disconnect(); } catch (_) {}
  inp = null; micAnalyser = null;
}
function maybeCloseInput() { if (!AIO.monitor && micState === 'idle') closeInput(); }
async function toggleMic() {
  if (micState === 'rec') { micRec && micRec.stop(); return; }
  if (micState === 'armed') { clearInterval(armTimer); micState = 'idle'; setOn($('#btnRecSample'), false); setStatus('ARM CANCELLED'); maybeCloseInput(); return; }
  if (!window.MediaRecorder) { toast('Recording is not supported in this browser'); return; }
  try { await openInput(); }
  catch (e) { toast('Input blocked — allow microphone/audio-input access for this page and try again'); return; }
  const target = S.sel;
  if (AIO.thresh) {
    micState = 'armed'; setOn($('#btnRecSample'), true);
    setStatus(`ARMED → PAD ${padLabel(target)} — recording starts when the input passes ${AIO.thrDb} dB (press again to cancel)`, true);
    armTimer = setInterval(() => { if (inputPeakDb() > AIO.thrDb) { clearInterval(armTimer); startRec(target); } }, 10);
  } else startRec(target);
}
function startRec(target) {
  micState = 'rec'; const chunks = [], rec = new MediaRecorder(inp.dest.stream); micRec = rec;
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  rec.onstop = async () => {
    clearInterval(armTimer); clearTimeout(micTimer); micState = 'idle'; micRec = null;
    setOn($('#btnRecSample'), false); setStatus(''); maybeCloseInput();
    try {
      let buf = await decode(await new Blob(chunks, {type: rec.mimeType}).arrayBuffer());
      const ch = DSP.chans(buf);
      if (AIO.chan === 'left') buf = DSP.makeBuffer([ch[0].slice()], buf.sampleRate);
      else if (AIO.chan === 'right') buf = DSP.makeBuffer([(ch[1] || ch[0]).slice()], buf.sampleRate);
      else if (AIO.chan === 'mono') buf = DSP.makeBuffer([DSP.mono(buf)], buf.sampleRate);
      const name = 'Rec ' + (++recCount);
      pushUndo(); assignBuffer(target, buf, name); autoTrim(target); addUserSound(name, buf); select(target, true);
      toast(`Recorded "${name}" → ${padLabel(target)}`); tour.notify('rec');
    } catch (e) { toast("Couldn't process the recording"); }
  };
  rec.start(); setOn($('#btnRecSample'), true);
  setStatus(`● RECORDING → PAD ${padLabel(target)} — press Sample Record again to stop`, true);
  micTimer = setTimeout(() => micRec && micRec.stop(), 60000);
  if (AIO.thresh && AIO.autoStop) {
    let quiet = 0;
    armTimer = setInterval(() => { if (inputPeakDb() < AIO.thrDb - 6) { quiet += 10; if (quiet > 1500 && micRec) micRec.stop(); } else quiet = 0; }, 10);
  }
}
async function listDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  const devs = await navigator.mediaDevices.enumerateDevices();
  const ins = devs.filter(d => d.kind === 'audioinput'), outs = devs.filter(d => d.kind === 'audiooutput');
  const named = ins.some(d => d.label);
  const ai = $('#aIn'); ai.replaceChildren(Object.assign(el('option', null, 'System default input'), {value: ''}),
    ...ins.filter(d => d.deviceId && d.deviceId !== 'default').map((d, k) => Object.assign(el('option', null, d.label || `Input ${k + 1}`), {value: d.deviceId})));
  ai.value = [...ai.options].some(o => o.value === AIO.inId) ? AIO.inId : '';
  $('#aAllow').hidden = named;
  const canSink = !!(window.AudioContext && AudioContext.prototype.setSinkId);
  const ao = $('#aOut'); ao.replaceChildren(Object.assign(el('option', null, 'System default output'), {value: ''}),
    ...outs.filter(d => d.deviceId && d.deviceId !== 'default').map((d, k) => Object.assign(el('option', null, d.label || `Output ${k + 1}`), {value: d.deviceId})));
  ao.value = [...ao.options].some(o => o.value === AIO.outId) ? AIO.outId : ''; ao.disabled = !canSink;
  $('#aOutNote').textContent = canSink ? '' : 'Choosing an output device needs Chrome or Edge 110+. Other browsers use the system output.';
  renderLatency();
}
function renderLatency() { if (!ctx) { $('#aLat').textContent = 'Latency appears after power-on.'; return; } const ms = ((ctx.baseLatency || 0) + (ctx.outputLatency || 0)) * 1000; $('#aLat').textContent = `Output latency ≈ ${ms ? Math.round(ms) + ' ms' : 'not reported by this browser'} · sample rate ${ctx.sampleRate} Hz`; }
async function setOutput(id) {
  AIO.outId = id; lsSet('outId', id);
  if (ctx && ctx.setSinkId) { try { await ctx.setSinkId(id || ''); toast('Output device changed'); } catch (e) { toast("Couldn't switch output: " + (e.message || e.name)); } }
  renderLatency();
}
function syncAudioUI() {
  $('#aChan').value = AIO.chan; $('#aGain').value = AIO.gain; $('#aGainV').textContent = AIO.gain + '%';
  $('#aMon').checked = AIO.monitor; $('#aThresh').checked = AIO.thresh; $('#aThr').value = AIO.thrDb; $('#aThrV').textContent = AIO.thrDb + ' dB'; $('#aAuto').checked = AIO.autoStop;
}

/* =========================================================
   PHONE REMOTE — WebRTC via PeerJS; phone opens remote.html
   ========================================================= */
const RM = {peer: null, conns: new Set(), id: null};
let stateTimer = null;
const loaded = {};
function loadLib(src) { if (!loaded[src]) loaded[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error('load ' + src)); }; document.head.appendChild(s); }); return loaded[src]; }
function peerParams() { const q = new URLSearchParams(location.search), o = new URLSearchParams(); ['peerhost', 'peerport', 'peerpath', 'peersecure'].forEach(k => { if (q.get(k)) o.set(k, q.get(k)); }); return o; }
function peerOpts() {
  const q = peerParams(), o = {debug: 0, config: {iceServers: [{urls: 'stun:stun.l.google.com:19302'}]}};
  if (q.get('peerhost')) { o.host = q.get('peerhost'); o.port = +(q.get('peerport') || 443); o.path = q.get('peerpath') || '/'; o.secure = q.get('peersecure') !== '0'; }
  return o;
}
const rmStatus = t => { $('#rmStatus').textContent = t; };
async function startRemote() {
  if (RM.peer) return;
  try { await Promise.all([loadLib('lib/peerjs.min.js'), loadLib('lib/qrcode.js')]); } catch (e) { rmStatus('Could not load the pairing library.'); return; }
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789'; RM.id = 'bp-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => abc[b % abc.length]).join('');
  rmStatus('Connecting to the pairing service…'); $('#rmStart').hidden = true; $('#rmStop').hidden = false;
  const peer = new Peer(RM.id, peerOpts()); RM.peer = peer;
  peer.on('open', () => {
    const q = peerParams(), url = new URL('remote.html', location.href); url.search = q.toString(); url.hash = RM.id;
    const qr = qrcode(0, 'M'); qr.addData(url.href); qr.make();
    $('#rmQR').innerHTML = qr.createSvgTag({cellSize: 5, margin: 3, scalable: true});
    const a = $('#rmLink'); a.href = url.href; a.textContent = url.href; $('#rmCode').textContent = RM.id; $('#rmInfo').hidden = false;
    rmStatus('Ready — scan the code with your phone camera. Phone and computer can be on any network.');
  });
  peer.on('connection', conn => {
    conn.held = new Set();
    conn.on('open', () => { RM.conns.add(conn); sendState(conn); rmStatus(`${RM.conns.size} phone${RM.conns.size > 1 ? 's' : ''} connected`); toast('Phone remote connected'); });
    conn.on('data', d => onRemote(conn, d));
    conn.on('close', () => { RM.conns.delete(conn); conn.held.forEach(i => padUp(i)); rmStatus(RM.conns.size ? `${RM.conns.size} phone(s) connected` : 'Phone disconnected — waiting for a phone…'); });
    conn.on('error', () => {});
  });
  peer.on('disconnected', () => { if (RM.peer === peer && !peer.destroyed) peer.reconnect(); });
  peer.on('error', e => { rmStatus('Pairing problem: ' + (e.type || e.message) + '. Check your internet connection and try again.'); if (e.type === 'network' || e.type === 'server-error' || e.type === 'unavailable-id') stopRemote(true); });
}
function stopRemote(keepMsg) {
  RM.conns.forEach(c => { c.held.forEach(i => padUp(i)); try { c.close(); } catch (_) {} }); RM.conns.clear();
  if (RM.peer) { try { RM.peer.destroy(); } catch (_) {} RM.peer = null; }
  $('#rmStart').hidden = false; $('#rmStop').hidden = true; $('#rmInfo').hidden = true; if (!keepMsg) rmStatus('Phone remote is off.');
}
const REMOTE_OK = new Set(['playstop', 'seqrec', 'metro', 'tap', 'undo', 'full']);
function onRemote(conn, d) {
  if (!d || typeof d !== 'object') return;
  const int = (v, a, b) => clamp(Math.round(+v || 0), a, b);
  if (d.t === 'down' || d.t === 'up') {
    const i = int(d.b, 0, 3) * 16 + int(d.s, 0, 15);
    if (d.t === 'down') { conn.held.add(i); padDown(i, clamp(+d.v || 1, .05, 1)); } else { conn.held.delete(i); padUp(i); }
  } else if (d.t === 'act' && REMOTE_OK.has(d.a)) ACTIONS[d.a].press();
  else if (d.t === 'nr') setNR(!!d.on);
  else if (d.t === 'bank') { /* phone browses banks on its own; nothing to change here */ }
}
function stateMsg() { return {t: 'state', bank: S.bank, names: pads.map(p => p.buffer ? p.name : ''), playing: isPlaying, rec: !!S.seqRec, nr: !!S.nr, metro: !!S.metro, bpm: S.bpm, pat: S.pat + 1}; }
function sendState(conn) { try { conn.send(stateMsg()); } catch (_) {} }
function notifyState() { if (!RM.conns.size) return; clearTimeout(stateTimer); stateTimer = setTimeout(() => { const m = stateMsg(); RM.conns.forEach(c => { try { c.send(m); } catch (_) {} }); }, 60); }
function remoteHit(i, v) { if (!RM.conns.size) return; RM.conns.forEach(c => { try { c.send({t: 'hit', i, v}); } catch (_) {} }); }

/* =========================================================
   ONBOARDING TOUR
   ========================================================= */
const TOUR = [
  {t: null, title: 'Welcome to BeatPad SP-16 👋', body: 'A sampling workstation inspired by hardware MPCs. This tour takes about two minutes. Use Next or the → key; you can skip any time and replay it from Help.'},
  {t: '.pwr-wrap', title: 'Power switch', body: 'Flip this to turn the workstation on or off. Off stops playback, silences the audio engine and dims the unit — your work stays exactly where it is.'},
  {t: '#btnOrganize', title: 'Organize Workstation', body: 'Rearrange the workstation your way: press Organize, then drag any module (pads, display, sequencer, transport…) into another column. Layouts are saved separately for wide and standard screens; Reset puts them back.'},
  {t: '#pads', title: 'Velocity-sensitive pads', body: 'Tap a pad, or press its key. Hits near the center are louder, edges are softer; MIDI controllers send real velocity. Pads also light up when the sequencer plays them.', wait: 'hit', tryText: '👉 Try it: hit any pad'},
  {t: '#padCtl', title: 'Banks, Full Level & Note Repeat', body: 'Four banks (A–D) give you 64 pads — switch with these buttons or Shift+1–4. Full Level makes every hit max volume. Note Repeat retriggers a held pad at the chosen rate — perfect for hi-hat rolls.'},
  {t: '#btnMapKey', title: 'Map keys and MIDI', body: 'Select a pad, press Map Key/MIDI, then press any keyboard key — or hit a pad on a MIDI controller. Mappings follow the pad position across all banks.'},
  {t: '#screen', title: 'The screen', body: 'Shows the selected pad\'s waveform and settings. Drag the white S and E markers to trim the sample; release to hear it.'},
  {t: '#knobs', title: 'Three knob pages', body: 'Page 1: tune, filter, level. Page 2: attack, decay, pan. Page 3: reverb send, delay send, filter resonance. Drag, scroll or use arrow keys; double-click resets.'},
  {t: '#btnEdit', title: 'Sample Edit & Chop', body: 'Sample Edit sets play mode (one-shot, note-on, loop), mute groups and polyphony, and has Warp — time-stretch a loop to your tempo or pitch-shift without changing length. Chop slices a loop across pads and can build a pattern from it.'},
  {t: '#btnLibrary', title: 'Sounds & kits', body: 'Four starter kits (Boom Bap, Trap, House, Lo-Fi), your own saved kits, Freesound search, and loading from a URL. You can also drag audio files straight onto a pad.'},
  {t: '#btnRecSample', title: 'Record your own', body: 'Select a pad, press Sample Record and make some noise. Press it again to stop — the clip lands on that pad, auto-trimmed.'},
  {t: '#transportMain', title: 'Play', body: 'A starter beat is loaded. Press Play or Space. Set tempo with − / +, by typing, or with Tap Tempo.', wait: 'play', tryText: '👉 Try it: press Play'},
  {t: '#patternBox', title: 'Patterns & Song mode', body: '16 patterns, each 1–4 bars. Switching patterns while playing waits for the current one to finish, like hardware. Turn on Song Mode to play the chain you build in the Song tab.'},
  {t: '#btnSeqRec', title: 'Record live', body: 'Arm Seq Record while playing and tap pads. With Quantize on, hits snap to the grid; turn it off to keep your exact timing. Undo removes a whole recording pass.'},
  {t: '#seq', title: 'Step sequencer', body: 'Click cells to add hits — brighter means louder. Step Edit lets you set each hit\'s velocity, nudge its timing and give it a chance to play (striped = chance). Double and Copy grow patterns fast. M mutes, S solos.'},
  {t: '#btnMixer', title: 'Mixer · FX', body: 'Level, pan, mute, solo and reverb/delay sends for every pad, plus master EQ, reverb, tempo-synced delay, drive and bitcrush.'},
  {t: '#btnSettings', title: 'Hardware · Setup', body: 'Connect gear here: MIDI controllers (one-press pad learn, knob learn, pad lights, MPC Sample guide), any knob/button/key/gamepad/foot pedal assigned to any control, audio interfaces with monitoring and auto-start recording, and your phone as a wireless pad.'},
  {t: '#exportBox', title: 'Export', body: 'Render a pattern or the whole song as MP3 or WAV, export every pad as a separate stem (ZIP) for your other music software, or export a MIDI file. Rec Take records a live performance.'},
  {t: '#btnUndo', title: 'Undo, autosave, files', body: 'Undo/Redo (Ctrl/⌘+Z) covers almost everything. Your work autosaves in this browser; Save writes a project file you can open anywhere.'},
  {t: '#btnTour', title: "You're ready 🎛️", body: 'Replay this tour any time from Help. You can also install BeatPad as an app from your browser menu so it works offline.'},
];
const tour = {
  i: 0, active: false, el: null,
  start() { this.active = true; this.i = 0; $('#tour').hidden = false; this.show(); },
  end() { this.active = false; $('#tour').hidden = true; lsSet('tour', '1'); },
  next() { if (this.i < TOUR.length - 1) { this.i++; this.show(); } else this.end(); },
  prev() { if (this.i > 0) { this.i--; this.show(); } },
  show() {
    const s = TOUR[this.i];
    $('#tourStep').textContent = `${this.i + 1} / ${TOUR.length}`;
    $('#tourTitle').textContent = s.title; $('#tourBody').textContent = s.body; $('#tourTry').textContent = s.tryText || '';
    $('#tourBack').disabled = this.i === 0; $('#tourNext').textContent = this.i === TOUR.length - 1 ? 'Finish' : 'Next';
    $('#tourSkip').hidden = this.i === TOUR.length - 1;
    this.el = s.t ? $(s.t) : null;
    if (this.el) this.el.scrollIntoView({block: 'center', behavior: 'smooth'});
    this.place(); setTimeout(() => this.place(), 450);
    $('#tourNext').focus({preventScroll: true});
  },
  place() {
    if (!this.active) return;
    const hole = $('#tourHole'), card = $('#tourCard'), vw = innerWidth, vh = innerHeight, cw = Math.min(360, vw - 24);
    card.style.width = cw + 'px'; const ch = card.offsetHeight;
    if (!this.el) { hole.classList.add('none'); hole.style.cssText = `left:${vw / 2}px;top:${vh / 2}px;width:0;height:0`; card.style.left = (vw - cw) / 2 + 'px'; card.style.top = Math.max(12, (vh - ch) / 2) + 'px'; return; }
    hole.classList.remove('none');
    const r = this.el.getBoundingClientRect(), pd = 8, L = Math.max(4, r.left - pd), T = Math.max(4, r.top - pd);
    const W = Math.min(vw - 4, r.right + pd) - L, H = Math.min(vh - 4, r.bottom + pd) - T;
    hole.style.cssText = `left:${L}px;top:${T}px;width:${W}px;height:${H}px`;
    let top; if (T + H + 12 + ch < vh) top = T + H + 12; else if (T - 12 - ch > 0) top = T - 12 - ch; else top = vh - ch - 12;
    card.style.left = clamp(r.left + r.width / 2 - cw / 2, 12, vw - cw - 12) + 'px'; card.style.top = Math.max(12, top) + 'px';
  },
  notify(ev) { if (!this.active || TOUR[this.i].wait !== ev) return; const at = this.i; $('#tourTry').textContent = '✓ Nice!'; setTimeout(() => { if (this.active && this.i === at) this.next(); }, 800); },
};
$('#tourNext').onclick = () => tour.next(); $('#tourBack').onclick = () => tour.prev(); $('#tourSkip').onclick = () => tour.end();
addEventListener('scroll', () => tour.place(), {passive: true, capture: true});
let rz; addEventListener('resize', () => { tour.place(); clearTimeout(rz); rz = setTimeout(() => { drawWave(); if (!$('#editModal').hidden) drawEdit(); }, 80); });

/* =========================================================
   WIRING
   ========================================================= */
function refreshAll() {
  S.sel = clamp(S.sel, 0, 63);
  $('#bpm').value = S.bpm; syncSwing(); $('#fader').value = S.master; $('#faderVal').textContent = Math.round(S.master);
  setOn($('#btnMetro'), S.metro); setOn($('#btnQuant'), S.quant); setOn($('#btnSong'), S.songMode); setOn($('#btnFull'), S.full); setOn($('#btnNR'), S.nr);
  applyFx(G); renderPads(); renderGrid(); renderSong(); select(S.sel, true); updUndo();
  if (!$('#mixerModal').hidden) { renderMixer(); buildFx(); }
}
function syncSwing() { const v = Math.round(S.swing / .5 * 100); $('#swing').value = v; $('#swingVal').textContent = v + '%'; }

$('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
$('#btnLibrary').onclick = () => { fillPadSelect($('#libTarget'), S.sel); $('#kitBank').value = S.bank; openModal('#library'); renderLibrary(); };
$('#libTarget').onchange = e => { const i = +e.target.value; if (i >> 4 !== S.bank) { S.bank = i >> 4; renderPads(); renderGrid(); } select(i); };
$('#fsGo').onclick = fsSearch; $('#fsQuery').addEventListener('keydown', e => { if (e.key === 'Enter') fsSearch(); });
$('#urlGo').onclick = () => { const u = $('#urlIn').value.trim(); if (!/^https?:\/\//i.test(u)) { toast('Enter a full http(s) link'); return; } const nm = decodeURIComponent(u.split('/').pop().split('?')[0]).replace(/\.[^.]+$/, '').slice(0, 24) || 'URL sound'; loadUrlToPad(u, nm, +$('#libTarget').value); };
$('#kitSave').onclick = saveKit;
$('#btnMixer').onclick = () => { S.mixBank = S.bank; renderMixer(); buildFx(); openModal('#mixerModal'); };
$$('#mixBanks .mini').forEach(b => b.onclick = () => { S.mixBank = +b.dataset.b; renderMixer(); });
$('#btnSettings').onclick = () => {
  $('#storageInfo').textContent = lastSaved ? `Autosaved in this browser at ${lastSaved.toLocaleTimeString()}.` : 'Your project autosaves in this browser.';
  renderBinds(); renderLearnInfo(); renderGpStatus(); syncAudioUI(); listDevices(); openModal('#settingsModal');
};
// controllers
$('#padLearn').onclick = () => { if (!midi) { toast('Press Enable MIDI first'); return; } IO.knobLearn = -1; IO.padLearn = 0; renderLearnInfo(); setStatus('PAD LEARN: hit pad 1 on your controller (Esc to stop)', true); };
$('#knobLearn').onclick = () => { if (!midi) { toast('Press Enable MIDI first'); return; } IO.padLearn = -1; IO.knobLearn = 0; renderLearnInfo(); setStatus('KNOB LEARN: turn the knob you want as K1', true); };
$('#ledOut').onchange = e => { IO.ledOutId = e.target.value; lsSet('ledOut', IO.ledOutId); ledRefresh(); };
$('#gpDefaults').onclick = () => { loadGamepadDefaults(); toast('Gamepad default layout loaded'); };
let bindArm = null;
$('#bindsClear').onclick = () => { const b = $('#bindsClear'); if (!bindArm) { b.textContent = 'Tap again to clear all'; bindArm = setTimeout(() => { bindArm = null; b.textContent = 'Clear all assignments'; }, 2500); return; } clearTimeout(bindArm); bindArm = null; b.textContent = 'Clear all assignments'; IO.binds = []; saveBinds(); renderBinds(); };
// audio i/o
$('#aAllow').onclick = async () => { try { await openInput(); maybeCloseInput(); } catch (e) { toast('Input access was blocked'); } listDevices(); };
$('#aIn').onchange = e => { AIO.inId = e.target.value; lsSet('inId', AIO.inId); if (inp) { const keep = AIO.monitor; closeInput(); if (keep) openInput().catch(() => {}); } };
$('#aOut').onchange = e => setOutput(e.target.value);
$('#aChan').onchange = e => { AIO.chan = e.target.value; lsSet('inChan', AIO.chan); };
$('#aGain').oninput = e => { AIO.gain = +e.target.value; $('#aGainV').textContent = AIO.gain + '%'; lsSet('inGain', AIO.gain); if (inp) inp.g.gain.setTargetAtTime(AIO.gain / 100, ctx.currentTime, .02); };
$('#aMon').onchange = async e => { AIO.monitor = e.target.checked; if (AIO.monitor) { try { await openInput(); inp.mon.gain.value = 1; toast('Monitoring on — use headphones to avoid feedback'); } catch (_) { AIO.monitor = false; e.target.checked = false; toast('Input access was blocked'); } } else { if (inp) inp.mon.gain.value = 0; maybeCloseInput(); } };
$('#aThresh').onchange = e => { AIO.thresh = e.target.checked; lsSet('thresh', AIO.thresh ? '1' : ''); };
$('#aThr').oninput = e => { AIO.thrDb = +e.target.value; $('#aThrV').textContent = AIO.thrDb + ' dB'; lsSet('thrDb', AIO.thrDb); };
$('#aAuto').onchange = e => { AIO.autoStop = e.target.checked; lsSet('autoStop', AIO.autoStop ? '1' : '0'); };
$('#aTest').onclick = async () => { try { await openInput(); toast('Input open — watch the level bar'); setTimeout(maybeCloseInput, 8000); } catch (_) { toast('Input access was blocked'); } };
// phone
$('#rmStart').onclick = startRemote; $('#rmStop').onclick = () => stopRemote();
$('#rmCopy').onclick = () => { navigator.clipboard && navigator.clipboard.writeText($('#rmLink').href).then(() => toast('Link copied')); };
$('#btnSave').onclick = saveProject;
$('#btnOpen').onclick = () => $('#fileProject').click();
$('#fileProject').onchange = e => { const f = e.target.files[0]; if (f) openProject(f); e.target.value = ''; };
$('#btnTour').onclick = () => tour.start();
$('#btnRecSample').onclick = toggleMic;
$('#btnLoadFile').onclick = () => $('#fileAudio').click();
$('#fileAudio').onchange = e => { const f = e.target.files[0]; if (f) loadFileToPad(f, S.sel); e.target.value = ''; };
$('#btnEdit').onclick = () => { fillEdit(); openModal('#editModal', 'pad'); };
$('#btnChop').onclick = () => { $('#chopBank').value = (S.bank + 1) % 4; fillEdit(); openModal('#editModal', 'chop'); };
$('#btnMapKey').onclick = () => setMapping(!mapping);
$('#btnReverse').onclick = () => { pushUndo(); const p = pads[S.sel]; p.reverse = !p.reverse; setOn($('#btnReverse'), p.reverse); updateScreen(); previewPad(S.sel); };
$$('#banks .bank').forEach(b => b.onclick = () => setBank(+b.dataset.b));
$('#btnFull').onclick = toggleFull; $('#btnNR').onclick = toggleNR;
$('#nrRate').onchange = e => { S.nrRate = +e.target.value; };
$('#btnKPage').onclick = () => { S.kpage = (S.kpage + 1) % 3; syncKnobs(); setStatus(`KNOB PAGE ${S.kpage + 1}: ${KPAGES[S.kpage].map(o => o.l).join(' · ')}`); };
$('#fader').oninput = e => { S.master = +e.target.value; $('#faderVal').textContent = S.master; if (G) G.master.gain.setTargetAtTime(masterLevel(), ctx.currentTime, .02); dirty(); };
$('#btnPlay').onclick = play; $('#btnStop').onclick = stop;
$('#btnSeqRec').onclick = toggleSeqRec;
$('#btnMetro').onclick = toggleMetro; $('#btnTap').onclick = tapTempo;
$('#btnQuant').onclick = () => { S.quant = !S.quant; setOn($('#btnQuant'), S.quant); setStatus(S.quant ? 'QUANTIZE ON (1/16)' : 'QUANTIZE OFF — exact timing'); dirty(); };
$('#bpm').onchange = e => { pushUndo(); setBpm(e.target.value); renderSong(); };
$('#bpmDown').onclick = () => setBpm(S.bpm - 1); $('#bpmUp').onclick = () => setBpm(S.bpm + 1);
undoOnce($('#swing')); $('#swing').oninput = e => { S.swing = e.target.value / 100 * .5; $('#swingVal').textContent = e.target.value + '%'; dirty(); };
$('#patPrev').onclick = () => setPattern(S.pat - 1); $('#patNext').onclick = () => setPattern(S.pat + 1);
$('#patBars').onchange = e => { pushUndo(); resizePattern(patterns[S.pat], +e.target.value); renderGrid(); dirty(); };
$('#btnSong').onclick = () => { S.songMode = !S.songMode; setOn($('#btnSong'), S.songMode); if (S.songMode) setSeqTab(true); updPatLabel(); dirty(); if (isPlaying) { stop(); play(); } };
$('#btnExport').onclick = doExport; $('#btnTake').onclick = toggleTake;
$('#tabPattern').onclick = () => setSeqTab(false); $('#tabSong').onclick = () => setSeqTab(true);
$('#btnFollow').onclick = () => { S.follow = !S.follow; setOn($('#btnFollow'), S.follow); };
$('#btnStepEdit').onclick = () => { S.stepEdit = !S.stepEdit; setOn($('#btnStepEdit'), S.stepEdit); if (!S.stepEdit) selCell = null; $('#seqHint').textContent = S.stepEdit ? 'Step Edit: click a cell to select it (adds a hit if empty), then adjust it below.' : 'Click cells to add hits · brighter = louder · M mute · S solo · Space play/stop'; renderGrid(); };
$('#btnDouble').onclick = () => { const p = patterns[S.pat]; if (p.bars * 2 > 4) { toast('Patterns max out at 4 bars'); return; } pushUndo(); resizePattern(p, p.bars * 2); renderGrid(); dirty(); toast(`Doubled to ${p.bars} bars`); };
$('#btnCopyPat').onclick = () => {
  let t = patterns.findIndex((p, k) => k > S.pat && patEmpty(p)); if (t < 0) t = patterns.findIndex(p => patEmpty(p));
  if (t < 0) { toast('No empty patterns left'); return; }
  pushUndo(); patterns[t] = structuredClone(patterns[S.pat]); const from = S.pat; setPattern(t); toast(`Copied P${String(from + 1).padStart(2, '0')} → P${String(t + 1).padStart(2, '0')}`); dirty();
};
let clearArm = null;
$('#btnClear').onclick = () => {
  const b = $('#btnClear');
  if (!clearArm) { b.textContent = 'Sure?'; clearArm = setTimeout(() => { clearArm = null; b.textContent = 'Clear'; }, 2500); return; }
  clearTimeout(clearArm); clearArm = null; b.textContent = 'Clear';
  pushUndo(); patterns[S.pat].rows = {}; selCell = null; renderGrid(); dirty(); toast('Pattern cleared (Undo to restore)');
};
undoOnce($('#seVel')); undoOnce($('#seNudge')); undoOnce($('#seProb'));
$('#seVel').oninput = e => stepEdit('v', +e.target.value / 127);
$('#seNudge').oninput = e => stepEdit('n', +e.target.value / 100);
$('#seProb').oninput = e => stepEdit('p', +e.target.value / 100);
$('#seDel').onclick = () => { if (!selCell) return; pushUndo(); setNote(patterns[S.pat], selCell.i, selCell.s, null); selCell = null; renderGrid(); dirty(); };
$('#songAdd').onclick = () => { if (song.length >= 64) return; pushUndo(); song.push({pat: S.pat, reps: 1}); renderSong(); dirty(); };
// sample edit
$('#pName').onchange = e => { pushUndo(); pads[S.sel].name = e.target.value.slice(0, 24) || pads[S.sel].name; renderPads(); renderGrid(); updateScreen(); fillEdit(); };
$('#pMode').onchange = e => { pushUndo(); pads[S.sel].mode = e.target.value; updateScreen(); dirty(); };
$('#pGroup').onchange = e => { pushUndo(); pads[S.sel].group = +e.target.value; updateScreen(); dirty(); };
$('#pPoly').onchange = e => { pushUndo(); pads[S.sel].poly = e.target.value; dirty(); };
['#chopMode', '#chopN', '#chopBank', '#chopStart'].forEach(id => $(id).onchange = () => { computeChop(); drawEdit(); });
$('#chopSens').oninput = () => { computeChop(); drawEdit(); };
for (let s = 0; s < 16; s++) $('#chopStart').appendChild(Object.assign(el('option', null, 'Pad ' + (s + 1)), {value: s}));
$('#chopGo').onclick = doChop;
$$('[data-warp]').forEach(b => b.onclick = () => { setStatus('PROCESSING…', true); setTimeout(() => { doWarp(b.dataset.warp); setStatus(''); }, 30); });
$$('[data-tool]').forEach(b => b.onclick = () => doTool(b.dataset.tool));
// settings
$('#midiEnable').onclick = () => enableMidi(false);
$('#midiIn').onchange = e => { S.midiIn = e.target.value; lsSet('midiIn', S.midiIn); fillMidi(); };
$('#midiOut').onchange = e => { S.midiOut = e.target.value; lsSet('midiOut', S.midiOut); fillMidi(); };
for (let c = 0; c < 16; c++) $('#midiCh').appendChild(Object.assign(el('option', null, 'Channel ' + (c + 1) + (c === 9 ? ' (drums)' : '')), {value: c}));
$('#midiCh').onchange = e => { S.midiCh = +e.target.value; lsSet('midiCh', S.midiCh); };
$('#midiClock').onchange = e => { S.clock = e.target.value; lsSet('clock', S.clock); };
$('#btnResetKeys').onclick = () => { keyMap = defaultKeys(); renderPads(); updateScreen(); dirty(); toast('Keys reset to default'); };
$('#btnResetMidi').onclick = () => { midiMap = defaultMidi(); dirty(); toast('MIDI map reset (notes 36–51)'); };
$('#hcToggle').onchange = e => { document.body.classList.toggle('high-contrast', e.target.checked); lsSet('hc', e.target.checked ? '1' : ''); };
let newArm = null;
$('#btnNew').onclick = async () => {
  const b = $('#btnNew');
  if (!newArm) { b.textContent = 'Tap again to start over'; newArm = setTimeout(() => { newArm = null; b.textContent = 'New project'; }, 3000); return; }
  clearTimeout(newArm); newArm = null; b.textContent = 'New project';
  stop(); pushUndo(); await loadDefaults(); refreshAll(); dirty(); closeModal($('#settingsModal')); toast('New project (Undo brings the old one back)');
};
try { $('#fsKey').value = lsGet('fskey') || ''; } catch (_) {}

/* =========================================================
   BOOT
   ========================================================= */
async function loadDefaults() {
  pads = Array.from({length: 64}, newPad); patterns = Array.from({length: 16}, () => newPattern(1));
  song = [{pat: 0, reps: 2}, {pat: 1, reps: 2}];
  keyMap = defaultKeys(); midiMap = defaultMidi(); S.bpm = 90; S.swing = .08; S.fx = defaultFx(); S.songMode = false; S.pat = 0; S.bank = 0; S.sel = 0;
  for (let b = 0; b < 4; b++) {
    bootProgress(`Synthesizing ${DSP.KITS[b]} kit…`, (b + .5) / 4);
    const kit = await getKit(DSP.KITS[b]);
    kit.forEach((s, k) => { const p = newPad(); p.buffer = s.buffer; p.name = s.name; p.group = s.group; pads[b * 16 + k] = p; });
  }
  pads[13].sRev = .25; pads[14].sDly = .3; pads[1].sRev = .12;
  const put = (pat, i, steps, v = 1) => steps.forEach(s => setNote(patterns[pat], i, s, {v, n: 0, p: 1}));
  put(0, 0, [0, 7, 10]); put(0, 1, [4, 12]); put(0, 2, [0, 4, 8, 12]); put(0, 2, [2, 6, 10], .55); put(0, 3, [14], .8); put(0, 4, [12], .7); put(0, 12, [0, 10]);
  setNote(patterns[0], 2, 15, {v: .4, n: 0, p: .5});
  resizePattern(patterns[1], 1);
  put(1, 0, [0, 7, 9, 10]); put(1, 1, [4, 12]); put(1, 2, [0, 2, 4, 6, 8, 10, 12, 14], .7); put(1, 4, [12]); put(1, 12, [0, 9]); put(1, 13, [0], .8); put(1, 7, [0], .6);
}
function bootProgress(msg, f) { $('#powerMsg').textContent = msg; $('#bootBar').style.width = Math.round(f * 100) + '%'; }

/* =========================================================
   WORKSPACE LAYOUT — movable modules ("Organize Workstation")
   ========================================================= */
const ZONES = ['top', 'left', 'center', 'right', 'wide', 'bottom'];
const MODS = ['display', 'sample', 'padctl', 'master', 'pads', 'tempo', 'pattern', 'sequence', 'export', 'seq'];
const DEFAULT_LAYOUT = {
  wide: {top: [], left: ['sample', 'padctl', 'master'], center: ['pads'], right: ['tempo', 'pattern', 'sequence', 'export'], wide: ['display', 'seq'], bottom: []},
  std: {top: ['display'], left: ['sample', 'padctl', 'master'], center: ['pads'], right: ['tempo', 'pattern', 'sequence', 'export'], wide: ['seq'], bottom: []},
};
const layoutKey = () => innerWidth >= 1500 ? 'wide' : 'std';
let curLayout = null, organizing = false;
const modEl = id => document.querySelector(`.module[data-mod="${id}"]`);
const zoneEl = z => document.querySelector(`.zone[data-zone="${z}"]`);
function readLayout(k) {
  let l = null; try { l = JSON.parse(lsGet('layout.' + k) || 'null'); } catch (_) {}
  const def = DEFAULT_LAYOUT[k], out = {}, seen = new Set();
  ZONES.forEach(z => { out[z] = (l && Array.isArray(l[z]) ? l[z] : def[z]).filter(id => MODS.includes(id) && !seen.has(id) && seen.add(id)); });
  MODS.forEach(id => { if (!seen.has(id)) { const z = ZONES.find(zz => def[zz].includes(id)); out[z].push(id); seen.add(id); } }); // modules added in a later version
  return out;
}
function applyLayout(force) {
  const k = layoutKey(); if (k === curLayout && !force) return;
  curLayout = k; const l = readLayout(k);
  ZONES.forEach(z => l[z].forEach(id => zoneEl(z).appendChild(modEl(id))));
  $('#orgSize').textContent = k === 'wide' ? 'wide screens (1500 px and up)' : 'standard screens';
  requestAnimationFrame(() => { drawWave(); tour.place(); });
}
function saveLayout() {
  const l = {}; ZONES.forEach(z => { l[z] = [...zoneEl(z).querySelectorAll(':scope > .module')].map(m => m.dataset.mod); });
  lsSet('layout.' + curLayout, JSON.stringify(l));
}
function setOrganize(on) {
  organizing = on; $('#chassis').classList.toggle('organizing', on); $('#orgBar').hidden = !on; setOn($('#btnOrganize'), on);
  if (on) { if (tour.active) tour.end(); setStatus('ORGANIZE: drag modules into any column', true); } else setStatus('');
}
(function moduleDrag() {
  const ws = $('#workspace'); let d = null;
  const zoneAt = (x, y) => ZONES.map(zoneEl).find(z => { const r = z.getBoundingClientRect(); return r.width && x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12; });
  ws.addEventListener('pointerdown', e => {
    if (!organizing || e.button > 0) return;
    const m = e.target.closest('.module'); if (!m) return;
    e.preventDefault();
    const r = m.getBoundingClientRect(), gw = Math.min(r.width, 420), gh_ = Math.min(r.height, 160);
    const ph = el('div', 'placeholder'); ph.style.height = Math.min(r.height, 260) + 'px';
    const gh = el('div', 'drag-ghost', m.dataset.title); gh.style.width = gw + 'px'; gh.style.height = gh_ + 'px';
    document.body.appendChild(gh);
    const home = {p: m.parentNode, n: m.nextSibling};
    m.after(ph); m.classList.add('dragging'); document.body.classList.add('dragging-mod');
    d = {m, ph, gh, home, ox: Math.min(e.clientX - r.left, gw - 20), oy: Math.min(e.clientY - r.top, gh_ - 20), over: null};
    ws.setPointerCapture(e.pointerId); move(e);
  });
  function move(e) {
    if (!d) return;
    d.gh.style.left = (e.clientX - d.ox) + 'px'; d.gh.style.top = (e.clientY - d.oy) + 'px';
    const z = zoneAt(e.clientX, e.clientY);
    if (d.over && d.over !== z) { d.over.classList.remove('over'); d.over = null; }
    if (z) {
      z.classList.add('over'); d.over = z;
      const mods = [...z.querySelectorAll(':scope > .module:not(.dragging)')];
      const before = mods.find(mm => { const r = mm.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      if (before) { if (d.ph.nextSibling !== before) z.insertBefore(d.ph, before); } else if (z.lastElementChild !== d.ph) z.appendChild(d.ph);
    }
    if (e.clientY < 50) scrollBy(0, -14); else if (e.clientY > innerHeight - 50) scrollBy(0, 14);
  }
  function end(cancel) {
    if (!d) return;
    if (cancel) { d.ph.remove(); d.home.p.insertBefore(d.m, d.home.n); } else d.ph.replaceWith(d.m);
    d.m.classList.remove('dragging'); d.gh.remove(); if (d.over) d.over.classList.remove('over');
    document.body.classList.remove('dragging-mod');
    const title = d.m.dataset.title; d = null;
    if (!cancel) { saveLayout(); setStatus(`MOVED ${title.toUpperCase()}`, true); }
    requestAnimationFrame(() => drawWave());
  }
  ws.addEventListener('pointermove', move);
  ws.addEventListener('pointerup', () => end(false));
  ws.addEventListener('pointercancel', () => end(true));
  addEventListener('keydown', e => { if (d && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); end(true); } }, true);
})();
$('#btnOrganize').onclick = () => setOrganize(!organizing);
$('#orgDone').onclick = () => setOrganize(false);
$('#orgReset').onclick = () => { lsSet('layout.' + curLayout, ''); applyLayout(true); toast('Layout reset'); };
addEventListener('resize', () => applyLayout());
if (window.ResizeObserver) new ResizeObserver(() => drawWave()).observe($('#wave'));

/* =========================================================
   POWER
   ========================================================= */
let powered = false, everPowered = false;
function chime() {
  try { const t = ctx.currentTime + .02; [523.25, 783.99].forEach((f, k) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(.0001, t + k * .09); g.gain.exponentialRampToValueAtTime(.16, t + k * .09 + .01); g.gain.exponentialRampToValueAtTime(.0001, t + k * .09 + .35); o.connect(g); g.connect(G.master); o.start(t + k * .09); o.stop(t + k * .09 + .4); }); } catch (_) {}
}
async function powerOn() {
  if (powered || $('#power').disabled) return;
  try { initAudio(); await ctx.resume(); } catch (e) { return; }
  powered = true; $('#chassis').classList.remove('off'); $('#power').setAttribute('aria-checked', 'true');
  chime(); setStatus('BEATPAD SP-16 · READY');
  ORDER.forEach((slot, k) => setTimeout(() => flashPad(S.bank * 16 + slot, .7), 120 + ((3 - (k >> 2)) + (k % 4)) * 45));
  requestAnimationFrame(() => drawWave());
  if (!everPowered) { everPowered = true; if (!lsGet('tour')) setTimeout(() => tour.start(), 800); }
}
function powerOff() {
  if (!powered) return;
  stop(); if (micState !== 'idle') toggleMic(); if (takeRec) toggleTake(); [...held.keys()].forEach(padUp);
  if (organizing) setOrganize(false); if (tour.active) tour.end();
  const m = openModalEl(); if (m) closeModal(m);
  powered = false; $('#chassis').classList.add('off'); $('#power').setAttribute('aria-checked', 'false');
  $('#powerMsg').textContent = 'Powered off'; $('#bootBar').style.width = '0%';
  setTimeout(() => { if (!powered && ctx) ctx.suspend(); }, 250);
}
$('#power').onclick = () => powered ? powerOff() : powerOn();
$('#offVeil').addEventListener('click', powerOn);
async function boot() {
  applyLayout(true); bootProgress('Initializing…', .05);
  if (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) $('#bootHint').hidden = false;
  loadBinds();
  buildPads(); buildGrid(); meterLoop();
  if (lsGet('hc')) { document.body.classList.add('high-contrast'); $('#hcToggle').checked = true; }
  S.midiIn = lsGet('midiIn') || 'all'; S.midiOut = lsGet('midiOut') || ''; { const mc = lsGet('midiCh'); S.midiCh = mc == null ? 9 : clamp(+mc || 0, 0, 15); } S.clock = lsGet('clock') || 'internal';
  $('#midiClock').value = S.clock; $('#midiCh').value = S.midiCh;
  let restored = false;
  try { const d = await Store.get('project', 'autosave'); if (d) { bootProgress('Restoring your last session…', .5); await deserialize(d); restored = true; } }
  catch (e) { console.warn('restore failed', e); }
  if (!restored) { try { await loadDefaults(); } catch (e) { console.error(e); bootProgress('Kits unavailable — you can still load sounds', 1); } }
  refreshAll(); setSeqTab(false); setOn($('#btnFollow'), true);
  bootProgress(restored ? 'Session restored · power is off' : 'Kits loaded · power is off', 1);
  $('#power').disabled = false; $('#power').focus({preventScroll: true});
  if (lsGet('midi')) enableMidi(true);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) { clearTimeout(saveTimer); autosave(); } });
window.BeatPad = {get state() { return {S, pads, patterns, song, midiMap, IO, AIO, micState, inp: !!inp, remotes: RM.conns.size, remoteId: RM.id}; }, play, stop, padDown, padUp, setBank, setPattern, undo, redo, events, onMidi: e => onMidi(e), get isPlaying() { return isPlaying; }, get audio() { return {ctx, G}; }, get powered() { return powered; }, powerOn, powerOff, applyLayout};
boot();
})();
