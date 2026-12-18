/* BeatPad — file formats: WAV, MP3 (lamejs), ZIP (store), Standard MIDI File, base64, downloads */
(function () {
'use strict';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function wav(buf) {
  const ch = Math.min(2, buf.numberOfChannels), sr = buf.sampleRate, n = buf.length;
  const ab = new ArrayBuffer(44 + n * ch * 2), v = new DataView(ab);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, n * ch * 2, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = clamp(data[c][i], -1, 1); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return ab;
}

function loadScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function loadLame() {
  if (window.lamejs) return;
  try { await loadScript('lib/lame.min.js'); } catch (_) {}
  if (!window.lamejs) { try { await loadScript('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js'); } catch (_) {} }
  if (!window.lamejs) throw new Error('encoder');
}
function f2i(f) { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const s = clamp(f[i], -1, 1); o[i] = s < 0 ? s * 0x8000 : s * 0x7fff; } return o; }
async function mp3(buf, kbps = 192) {
  await loadLame();
  const enc = new lamejs.Mp3Encoder(2, buf.sampleRate, kbps);
  const L = f2i(buf.getChannelData(0)), R = f2i(buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0));
  const chunks = [], bs = 1152;
  for (let i = 0; i < L.length; i += bs) {
    const m = enc.encodeBuffer(L.subarray(i, i + bs), R.subarray(i, i + bs)); if (m.length) chunks.push(new Uint8Array(m));
    if (i % (bs * 400) === 0) await new Promise(r => setTimeout(r, 0)); // keep UI responsive
  }
  const end = enc.flush(); if (end.length) chunks.push(new Uint8Array(end));
  return new Blob(chunks, {type: 'audio/mpeg'});
}

/* ---- ZIP (stored, no compression) ---- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(files) {
  const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), data = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + (p.byteLength || p.length), 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e.buffer], {type: 'application/zip'});
}

/* ---- Standard MIDI File, format 0. notes: [{tick, dur, note, vel}] ---- */
function smf(notes, bpm, ppq, name) {
  const vlq = n => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
  const ev = [];
  const us = Math.round(60000000 / bpm);
  ev.push({t: 0, d: [0xff, 0x03, ...vlq(name.length), ...[...name].map(ch => ch.charCodeAt(0) & 0x7f)]});
  ev.push({t: 0, d: [0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff]});
  ev.push({t: 0, d: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08]});
  notes.forEach(n => {
    ev.push({t: n.tick, o: 1, d: [0x90 | ((n.ch ?? 9) & 15), n.note & 0x7f, clamp(Math.round(n.vel * 127), 1, 127)]});
    ev.push({t: n.tick + n.dur, o: 0, d: [0x80 | ((n.ch ?? 9) & 15), n.note & 0x7f, 0]});
  });
  ev.sort((a, b) => a.t - b.t || (a.o ?? -1) - (b.o ?? -1));
  const end = ev.length ? ev[ev.length - 1].t : 0;
  const bytes = []; let last = 0;
  for (const e of ev) { bytes.push(...vlq(Math.max(0, e.t - last)), ...e.d); last = e.t; }
  bytes.push(...vlq(Math.max(0, end - last)), 0xff, 0x2f, 0x00);
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (ppq >> 8) & 0xff, ppq & 0xff];
  const L = bytes.length, trk = [0x4d, 0x54, 0x72, 0x6b, (L >>> 24) & 0xff, (L >>> 16) & 0xff, (L >>> 8) & 0xff, L & 0xff];
  return new Blob([new Uint8Array([...head, ...trk, ...bytes])], {type: 'audio/midi'});
}

function b64(ab) { let s = ''; const u = new Uint8Array(ab); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(str) { const s = atob(str), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; }
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
const safeName = s => String(s).replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').slice(0, 40) || 'pad';

window.Codec = {wav, mp3, loadLame, zip, smf, b64, unb64, download, safeName};
})();
