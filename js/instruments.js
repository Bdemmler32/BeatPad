/* BeatPad — instruments: General MIDI soundfont loader, built-in synthesized instruments, scales and chords */
(function () {
'use strict';
const SR = 44100;
const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const noteName = m => KEYS[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
function parseNote(s) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(s); if (!m) return null;
  return {C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11}[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] + 1) * 12;
}
const SCALES = {
  'minor': [0, 2, 3, 5, 7, 8, 10], 'major': [0, 2, 4, 5, 7, 9, 11], 'dorian': [0, 2, 3, 5, 7, 9, 10], 'mixolydian': [0, 2, 4, 5, 7, 9, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11], 'minor pentatonic': [0, 3, 5, 7, 10], 'major pentatonic': [0, 2, 4, 7, 9], 'blues': [0, 3, 5, 6, 7, 10],
  'chromatic': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
const scaleOf = cfg => SCALES[cfg.scale] || SCALES.minor;
const rootOf = cfg => 12 * (cfg.octave + 1) + cfg.key;
function degree(cfg, d) { const sc = scaleOf(cfg); return rootOf(cfg) + sc[((d % sc.length) + sc.length) % sc.length] + 12 * Math.floor(d / sc.length); }
const padNote = (cfg, slot) => degree(cfg, slot);
function chordNotes(cfg, slot) {
  if (!cfg.chords || cfg.chords === 'off') return [padNote(cfg, slot)];
  if (cfg.scale === 'chromatic') { const r = rootOf(cfg) + slot; return cfg.chords === '7th' ? [r, r + 4, r + 7, r + 10] : [r, r + 4, r + 7]; }
  const ds = cfg.chords === '7th' ? [0, 2, 4, 6] : [0, 2, 4];
  return ds.map(x => degree(cfg, slot + x));
}
const inScale = (cfg, m) => scaleOf(cfg).includes((((m - cfg.key) % 12) + 12) % 12);

/* ---------- catalog ---------- */
const GM = ['acoustic_grand_piano', 'bright_acoustic_piano', 'electric_grand_piano', 'honkytonk_piano', 'electric_piano_1', 'electric_piano_2', 'harpsichord', 'clavinet',
  'celesta', 'glockenspiel', 'music_box', 'vibraphone', 'marimba', 'xylophone', 'tubular_bells', 'dulcimer', 'drawbar_organ', 'percussive_organ', 'rock_organ', 'church_organ',
  'reed_organ', 'accordion', 'harmonica', 'tango_accordion', 'acoustic_guitar_nylon', 'acoustic_guitar_steel', 'electric_guitar_jazz', 'electric_guitar_clean',
  'electric_guitar_muted', 'overdriven_guitar', 'distortion_guitar', 'guitar_harmonics', 'acoustic_bass', 'electric_bass_finger', 'electric_bass_pick', 'fretless_bass',
  'slap_bass_1', 'slap_bass_2', 'synth_bass_1', 'synth_bass_2', 'violin', 'viola', 'cello', 'contrabass', 'tremolo_strings', 'pizzicato_strings', 'orchestral_harp', 'timpani',
  'string_ensemble_1', 'string_ensemble_2', 'synth_strings_1', 'synth_strings_2', 'choir_aahs', 'voice_oohs', 'synth_choir', 'orchestra_hit', 'trumpet', 'trombone', 'tuba',
  'muted_trumpet', 'french_horn', 'brass_section', 'synth_brass_1', 'synth_brass_2', 'soprano_sax', 'alto_sax', 'tenor_sax', 'baritone_sax', 'oboe', 'english_horn', 'bassoon',
  'clarinet', 'piccolo', 'flute', 'recorder', 'pan_flute', 'blown_bottle', 'shakuhachi', 'whistle', 'ocarina', 'lead_1_square', 'lead_2_sawtooth', 'lead_3_calliope',
  'lead_4_chiff', 'lead_5_charang', 'lead_6_voice', 'lead_7_fifths', 'lead_8_bass__lead', 'pad_1_new_age', 'pad_2_warm', 'pad_3_polysynth', 'pad_4_choir', 'pad_5_bowed',
  'pad_6_metallic', 'pad_7_halo', 'pad_8_sweep', 'fx_1_rain', 'fx_2_soundtrack', 'fx_3_crystal', 'fx_4_atmosphere', 'fx_5_brightness', 'fx_6_goblins', 'fx_7_echoes',
  'fx_8_scifi', 'sitar', 'banjo', 'shamisen', 'koto', 'kalimba', 'bagpipe', 'fiddle', 'shanai', 'tinkle_bell', 'agogo', 'steel_drums', 'woodblock', 'taiko_drum',
  'melodic_tom', 'synth_drum', 'reverse_cymbal', 'guitar_fret_noise', 'breath_noise', 'seashore', 'bird_tweet', 'telephone_ring', 'helicopter', 'applause', 'gunshot'];
const FAMILIES = [
  ['Pianos', /piano|harpsichord|clavinet/], ['Organ & Accordion', /organ|accordion|harmonica/], ['Guitars', /guitar_(?!fret)|banjo|sitar|shamisen|koto/],
  ['Basses', /^(acoustic_bass|electric_bass|fretless_bass|slap_bass|synth_bass)/], ['Strings', /violin|viola|cello|contrabass|strings|harp|fiddle|timpani/],
  ['Choir & Voice', /choir|voice/], ['Woodwinds', /sax|oboe|english_horn|bassoon|clarinet|piccolo|flute|recorder|whistle|ocarina|shakuhachi|bottle|bagpipe|shanai/],
  ['Brass', /trumpet|trombone|tuba|horn|brass|orchestra_hit/], ['Mallets & Bells', /celesta|glockenspiel|music_box|vibraphone|marimba|xylophone|tubular|dulcimer|kalimba|steel_drums|tinkle|agogo|woodblock|taiko|melodic_tom|synth_drum/],
  ['Synth Leads & Pads', /^(lead_|pad_|fx_)/], ['Sound FX', /./],
];
const pretty = n => n === 'lead_8_bass__lead' ? 'Lead 8 (Bass + Lead)' : n.replace(/__/g, ' + ').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/\b(\d)\b/, '$1');
const SYNTHS = [
  ['syn:keys', 'Synth Keys'], ['syn:epiano', 'Electric Piano'], ['syn:organ', 'Drawbar Organ'], ['syn:guitar', 'Plucked Guitar'],
  ['syn:bass', 'Saw Bass'], ['syn:pad', 'Warm Pad'], ['syn:bell', 'Bell'], ['syn:lead', 'Square Lead'],
];
const catalog = [
  ...SYNTHS.map(([id, name]) => ({id, name, family: 'Built-in (works offline)'})),
  ...GM.map(n => ({id: 'gm:' + n, name: pretty(n), family: FAMILIES.find(([, re]) => re.test(n))[0]})),
];
const displayName = id => { const c = catalog.find(x => x.id === id); return c ? c.name : String(id); };
const releaseFor = id => /pad|strings|choir|voice|organ|atmosphere|halo|sweep|bowed|syn:pad|syn:organ/.test(id) ? (/organ/.test(id) ? .08 : 1.1) : /guitar|bass|pluck|pizzicato|harp|koto|banjo|sitar/.test(id) ? .25 : .35;

/* ---------- soundfont loader (MIDI.js format, cached for offline use) ---------- */
const SF_BASE = new URLSearchParams(location.search).get('sfbase') || 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/';
async function fetchText(url) {
  if (window.caches) {
    try {
      const c = await caches.open('bp-instruments'), hit = await c.match(url);
      if (hit) return hit.text();
      const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status);
      c.put(url, r.clone()).catch(() => {}); return r.text();
    } catch (e) { if (/HTTP/.test(e.message)) throw e; }
  }
  const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text();
}
function parseSoundfont(text) {
  const map = new Map(), re = /"([A-G][b#]?-?\d)"\s*:\s*"data:audio\/([\w.+-]+);base64,([A-Za-z0-9+/=]+)"/g; let m;
  while ((m = re.exec(text))) { const n = parseNote(m[1]); if (n != null) map.set(n, m[3]); }
  if (!map.size) throw new Error('no notes found');
  return map;
}
let decoder = null;
function decodeB64(b64) {
  const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  decoder = decoder || new OfflineAudioContext(1, 1, SR);
  return new Promise((res, rej) => decoder.decodeAudioData(u.buffer, res, rej));
}

/* ---------- built-in synthesized instruments ---------- */
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
function norm(chs, t = .8) { let p = 0; for (const d of chs) for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i])); if (p) for (const d of chs) for (let i = 0; i < d.length; i++) d[i] *= t / p; return chs; }
function karplus(f, dur) {
  const n = Math.ceil(dur * SR), out = new Float32Array(n), N = Math.max(2, Math.round(SR / f)), buf = new Float32Array(N);
  let lp = 0; for (let i = 0; i < N; i++) { lp += .55 * ((Math.random() * 2 - 1) - lp); buf[i] = lp; }
  const loss = .9965 - Math.min(.006, f / 400000);
  let idx = 0, body = 0;
  for (let i = 0; i < n; i++) {
    const cur = buf[idx], nxt = buf[(idx + 1) % N]; buf[idx] = (cur + nxt) * .5 * loss; idx = (idx + 1) % N;
    body += .35 * (cur - body); out[i] = cur * .7 + body * .5;
  }
  const fadeN = Math.floor(SR * .05); for (let i = 0; i < fadeN; i++) out[n - 1 - i] *= i / fadeN;
  return out;
}
async function renderSynth(type, m) {
  const f = mtof(m);
  if (type === 'guitar') return {ch: norm([karplus(f, 3)]), sr: SR};
  const durs = {keys: 2.4, epiano: 2.8, organ: 4, bass: 2, pad: 5, bell: 3.2, lead: 3};
  const dur = durs[type] || 3, c = new OfflineAudioContext(1, Math.ceil(dur * SR), SR), out = c.createGain(); out.connect(c.destination);
  const osc = (t, fr) => { const o = c.createOscillator(); o.type = t; o.frequency.value = fr; return o; };
  const envG = (a, d, peak = 1, sus = 0) => { const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(peak, a); if (sus) { g.gain.setTargetAtTime(peak * sus, a, d / 3); } else g.gain.setTargetAtTime(0, a, d / 4); return g; };
  const fm = (ratio, idx0, idx1, decT, carT = 'sine', amp = 1, dec = 2) => {
    const car = osc(carT, f), mod = osc('sine', f * ratio), mg = c.createGain();
    mg.gain.setValueAtTime(f * idx0, 0); mg.gain.setTargetAtTime(f * idx1, 0, decT);
    mod.connect(mg).connect(car.frequency); const g = envG(.004, dec, amp); car.connect(g).connect(out); car.start(0); mod.start(0);
  };
  if (type === 'keys') fm(1, 1.6, .1, .35, 'sine', 1, 2.2);
  else if (type === 'epiano') { fm(1, .8, .05, .5, 'sine', 1, 2.6); fm(14, 2.2, 0, .02, 'sine', .18, .4); }
  else if (type === 'bell') { fm(3.5, 3, .2, .8, 'sine', 1, 3); fm(1, .3, 0, .4, 'sine', .3, 1.5); }
  else if (type === 'organ') { [[1, .7], [2, .45], [3, .3], [4, .2], [.5, .35]].forEach(([h, a]) => { const o = osc('sine', f * h), g = c.createGain(); g.gain.value = a; o.connect(g).connect(envG(.01, 1, 1, .95)).connect(out); o.start(0); }); }
  else if (type === 'bass') {
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 4; lp.frequency.setValueAtTime(Math.min(4000, f * 18), 0); lp.frequency.setTargetAtTime(f * 3, 0, .12);
    const g = envG(.004, 1.6, 1, .5); lp.connect(g).connect(out);
    [osc('sawtooth', f), osc('square', f / 2)].forEach((o, k) => { const a = c.createGain(); a.gain.value = k ? .5 : 1; o.connect(a).connect(lp); o.start(0); });
  } else if (type === 'pad') {
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(6000, 600 + f * 3); lp.Q.value = .8;
    const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(1, .45); g.gain.setTargetAtTime(.85, .45, 1); lp.connect(g).connect(out);
    [-12, -5, 0, 6, 11].forEach(dt => { const o = osc('sawtooth', f); o.detune.value = dt; o.connect(lp); o.start(0); });
  } else { // lead
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(9000, f * 8);
    lp.connect(envG(.006, 1, 1, .8)).connect(out); [osc('square', f), osc('sawtooth', f * 1.003)].forEach(o => { o.connect(lp); o.start(0); });
  }
  const b = await c.startRendering();
  return {ch: norm([b.getChannelData(0)]), sr: SR};
}

/* ---------- instrument objects ---------- */
class Instrument {
  constructor(id) { this.id = id; this.name = displayName(id); this.synth = id.startsWith('syn:'); this.bufs = new Map(); this.pending = new Map(); this.raw = null; this.loading = null; this.release = releaseFor(id); }
  load() {
    if (this.synth) return Promise.resolve(this);
    if (!this.loading) this.loading = fetchText(SF_BASE + this.id.slice(3) + '-mp3.js').then(t => { this.raw = parseSoundfont(t); return this; })
      .catch(e => { this.loading = null; throw e; });
    return this.loading;
  }
  get loaded() { return this.synth || !!this.raw; }
  nearest(m) { if (this.synth) return m; let best = null; for (const k of this.raw.keys()) if (best == null || Math.abs(k - m) < Math.abs(best - m)) best = k; return best; }
  /* returns a promise for {buf, rate} */
  note(m) {
    m = Math.max(12, Math.min(120, Math.round(m)));
    if (this.bufs.has(m)) return Promise.resolve(this.bufs.get(m));
    if (this.pending.has(m)) return this.pending.get(m);
    const p = (async () => {
      let v;
      if (this.synth) { const r = await renderSynth(this.id.slice(4), m); v = {buf: DSP.makeBuffer(r.ch, r.sr), rate: 1}; }
      else { await this.load(); const n = this.nearest(m); v = {buf: await decodeB64(this.raw.get(n)), rate: Math.pow(2, (m - n) / 12)}; }
      this.bufs.set(m, v); this.pending.delete(m); return v;
    })();
    p.catch(() => this.pending.delete(m));
    this.pending.set(m, p); return p;
  }
  get(m) { return this.bufs.get(Math.round(m)) || null; }
  warm(list) { return Promise.all([...new Set(list)].map(m => this.note(m).catch(() => null))); }
}
const cache = new Map();
const get = id => { if (!cache.has(id)) cache.set(id, new Instrument(id)); return cache.get(id); };

window.INST = {KEYS, SCALES, noteName, parseNote, padNote, chordNotes, inScale, rootOf, catalog, displayName, get, SF_BASE};
})();
