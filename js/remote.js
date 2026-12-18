/* BeatPad Remote — phone pad controller. Talks to the BeatPad host over a WebRTC data channel (PeerJS). */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ORDER = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3];
let conn = null, peer = null, bank = 0, bankSet = false, names = Array(64).fill(''), st = {}, wake = null, retry = 0;
let view = 'pads', kOct = 3, kOctSet = false, types = ['drums', 'drums', 'drums', 'drums'], insts = ['', '', '', ''];
const NN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const padEls = [];

function opts() {
  const q = new URLSearchParams(location.search), o = {debug: 0, config: {iceServers: [{urls: 'stun:stun.l.google.com:19302'}]}};
  if (q.get('peerhost')) { o.host = q.get('peerhost'); o.port = +(q.get('peerport') || 443); o.path = q.get('peerpath') || '/'; o.secure = q.get('peersecure') !== '0'; }
  return o;
}
function send(m) { if (conn && conn.open) try { conn.send(m); } catch (_) {} }
function buildUI() {
  const bk = $('#banks');
  'ABCD'.split('').forEach((L, b) => { const x = document.createElement('button'); x.className = 'b'; x.textContent = L; x.onclick = () => { bank = b; bankSet = true; render(); }; bk.appendChild(x); });
  const wrap = $('#pads');
  ORDER.forEach(slot => {
    const p = document.createElement('button'); p.className = 'pad'; p.innerHTML = '<span class="n"></span><span class="nm"></span>';
    p.querySelector('.n').textContent = slot + 1;
    const ptrs = new Map();
    p.addEventListener('pointerdown', e => {
      e.preventDefault(); p.setPointerCapture(e.pointerId);
      const r = p.getBoundingClientRect(), dx = Math.abs((e.clientX - r.left) / r.width - .5) * 2, dy = Math.abs((e.clientY - r.top) / r.height - .5) * 2;
      const v = clamp(1 - .78 * Math.pow(Math.max(dx, dy), 1.4), .2, 1);
      ptrs.set(e.pointerId, bank); send({t: 'down', b: bank, s: slot, v: +v.toFixed(2)}); flash(slot, v);
      if (navigator.vibrate) navigator.vibrate(8);
    });
    const up = e => { if (!ptrs.has(e.pointerId)) return; const b = ptrs.get(e.pointerId); ptrs.delete(e.pointerId); send({t: 'up', b, s: slot}); };
    p.addEventListener('pointerup', up); p.addEventListener('pointercancel', up); p.addEventListener('lostpointercapture', up);
    p.addEventListener('contextmenu', e => e.preventDefault());
    padEls[slot] = p; wrap.appendChild(p);
  });
  $('#play').onclick = () => send({t: 'act', a: 'playstop'});
  $('#rec').onclick = () => send({t: 'act', a: 'seqrec'});
  $('#metro').onclick = () => send({t: 'act', a: 'metro'});
  const nr = $('#nr');
  let nrDown = false;
  nr.addEventListener('pointerdown', e => { e.preventDefault(); nrDown = true; send({t: 'nr', on: true}); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => nr.addEventListener(ev, () => { if (nrDown) { nrDown = false; send({t: 'nr', on: false}); } }));
  $('#vPads').onclick = () => setView('pads'); $('#vKeys').onclick = () => setView('keys');
  $('#kDn').onclick = () => { kOct = clamp(kOct - 1, 0, 7); kOctSet = true; buildKeys(); render(); };
  $('#kUp').onclick = () => { kOct = clamp(kOct + 1, 0, 7); kOctSet = true; buildKeys(); render(); };
  keyInput(); addEventListener('resize', buildKeys);
  $('#go').onclick = () => { const c = $('#code').value.trim().toLowerCase(); if (/^bp-[a-z0-9]{4,12}$/.test(c)) { location.hash = c; connect(c); } else $('#cmsg').textContent = 'That code should look like bp-xxxxxx.'; };
}
function setView(v) {
  view = v; $('#vPads').classList.toggle('on', v === 'pads'); $('#vKeys').classList.toggle('on', v === 'keys');
  $('#pads').hidden = v !== 'pads'; $('#keysv').hidden = v !== 'keys';
  if (v === 'keys') buildKeys();
}
const keyEls = new Map();
function buildKeys() {
  const box = $('#pkbIn'); if (view !== 'keys' || !box.clientWidth) return;
  const octs = box.clientWidth > 560 ? 3 : box.clientWidth > 340 ? 2 : 1, lo = 12 * (kOct + 1), hi = lo + 12 * octs;
  const whites = []; for (let m = lo; m <= hi; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) whites.push(m);
  const ww = 100 / whites.length; box.replaceChildren(); keyEls.clear();
  for (let m = lo; m <= hi; m++) {
    const black = [1, 3, 6, 8, 10].includes(m % 12), k = document.createElement('div');
    k.className = 'pk ' + (black ? 'b' : 'w'); k.dataset.n = m;
    if (black) { const wi = whites.findIndex(w => w > m); k.style.left = (wi * ww - ww * .3) + '%'; k.style.width = (ww * .6) + '%'; }
    else { k.style.left = (whites.indexOf(m) * ww) + '%'; k.style.width = ww + '%'; if (m % 12 === 0) k.textContent = 'C' + (Math.floor(m / 12) - 1); }
    keyEls.set(m, k); box.appendChild(k);
  }
}
function keyInput() {
  const box = $('#pkb'), ptr = new Map();
  const noteAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.classList.contains('pk') ? +el.dataset.n : null; };
  const on = (id, n, v) => { ptr.set(id, n); send({t: 'kn', b: bank, n, v}); const k = keyEls.get(n); if (k) k.classList.add('on'); if (navigator.vibrate) navigator.vibrate(6); };
  const off = id => { const n = ptr.get(id); if (n == null) return; ptr.delete(id); send({t: 'ko', b: bank, n}); const k = keyEls.get(n); if (k && ![...ptr.values()].includes(n)) k.classList.remove('on'); };
  box.addEventListener('pointerdown', e => {
    e.preventDefault(); box.setPointerCapture(e.pointerId);
    const n = noteAt(e.clientX, e.clientY); if (n == null) return;
    const k = keyEls.get(n), r = k.getBoundingClientRect(), v = clamp(.35 + .65 * (e.clientY - r.top) / r.height, .2, 1);
    on(e.pointerId, n, +v.toFixed(2));
  });
  box.addEventListener('pointermove', e => { if (!ptr.has(e.pointerId)) return; const n = noteAt(e.clientX, e.clientY); if (n != null && n !== ptr.get(e.pointerId)) { off(e.pointerId); on(e.pointerId, n, .8); } });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => box.addEventListener(ev, e => off(e.pointerId)));
  box.addEventListener('contextmenu', e => e.preventDefault());
}
function flash(slot, v) { const p = padEls[slot]; p.style.setProperty('--v', (.35 + .65 * v).toFixed(2)); p.classList.remove('hit'); void p.offsetWidth; p.classList.add('hit'); }
function render() {
  [...$('#banks').children].forEach((b, k) => b.classList.toggle('on', k === bank));
  for (let s = 0; s < 16; s++) { const nm = names[bank * 16 + s] || ''; padEls[s].querySelector('.nm').textContent = nm || 'Empty'; padEls[s].classList.toggle('empty', !nm); }
  $('#play').classList.toggle('on', !!st.playing); $('#rec').classList.toggle('on', !!st.rec); $('#nr').classList.toggle('on', !!st.nr); $('#metro').classList.toggle('on', !!st.metro);
  $('#kLbl').textContent = `C${kOct} · BANK ${'ABCD'[bank]}`;
  $('#kInfo').textContent = types[bank] === 'inst' ? `Playing ${insts[bank] || 'instrument'} on bank ${'ABCD'[bank]}. Slide across the keys for a glissando.` : `Bank ${'ABCD'[bank]} is a drum bank — the keys play the pad selected on the computer at different pitches.`;
  $('#lcd').textContent = conn && conn.open ? `${st.playing ? '▶' : '■'} ${st.bpm || '--'} BPM · P${String(st.pat || 1).padStart(2, '0')} · BANK ${'ABCD'[bank]}` : 'NOT CONNECTED';
}
function onData(d) {
  if (!d || typeof d !== 'object') return;
  if (d.t === 'state') {
    if (Array.isArray(d.names) && d.names.length === 64) names = d.names.map(n => String(n || '').slice(0, 24));
    if (Array.isArray(d.types) && d.types.length === 4) types = d.types.map(x => x === 'inst' ? 'inst' : 'drums');
    if (Array.isArray(d.insts) && d.insts.length === 4) insts = d.insts.map(x => String(x || '').slice(0, 40));
    if (!kOctSet && d.kbOct != null) { const o = clamp(+d.kbOct | 0, 0, 7); if (o !== kOct) { kOct = o; buildKeys(); } }
    st = {playing: !!d.playing, rec: !!d.rec, nr: !!d.nr, metro: !!d.metro, bpm: clamp(+d.bpm || 0, 0, 999) | 0, pat: clamp(+d.pat || 1, 1, 16) | 0};
    // Start on the computer's bank once; after that the phone keeps its own bank choice.
    if (!bankSet) { bank = clamp(+d.bank || 0, 0, 3) | 0; bankSet = true; }
    render();
  } else if (d.t === 'keys' && Array.isArray(d.n)) { d.n.slice(0, 8).forEach(n => { const k = keyEls.get(+n); if (k) k.classList.toggle('on', !!d.on); });
  } else if (d.t === 'hit') { const i = +d.i; if (i >> 4 === bank) flash(i % 16, clamp(+d.v || 1, 0, 1)); }
}
async function keepAwake() { try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch (_) {} }
function setDot(c) { const d = $('#dot'); d.className = 'dot ' + c; }
function connect(id) {
  $('#cmsg').textContent = 'Connecting…'; setDot('');
  if (peer) { try { peer.destroy(); } catch (_) {} }
  peer = new Peer(undefined, opts());
  peer.on('open', () => {
    conn = peer.connect(id, {reliable: true});
    conn.on('open', () => { retry = 0; $('#connect').hidden = true; setDot('ok'); keepAwake(); render(); });
    conn.on('data', onData);
    conn.on('close', () => { setDot('bad'); render(); reconnect(id); });
    conn.on('error', () => {});
  });
  peer.on('error', e => {
    setDot('bad');
    if (e.type === 'peer-unavailable') { $('#connect').hidden = false; $('#cmsg').textContent = 'BeatPad isn\'t waiting for that code. On the computer, open Setup → Phone and press Start, then scan again.'; }
    else reconnect(id);
  });
}
function reconnect(id) {
  if (retry > 5) { $('#connect').hidden = false; $('#cmsg').textContent = 'Lost connection to BeatPad. Check both devices are online, then tap Connect.'; $('#code').value = id; return; }
  retry++; setTimeout(() => connect(id), 1000 * retry);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && conn && conn.open) keepAwake(); });
buildUI(); render();
const id = decodeURIComponent(location.hash.slice(1)).toLowerCase();
if (/^bp-[a-z0-9]{4,12}$/.test(id)) { $('#code').value = id; connect(id); }
})();
