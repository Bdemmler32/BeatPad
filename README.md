# BeatPad SP-16 — Web Sampling Workstation

An MPC-style sampler and beat maker that runs entirely in the browser. It needs no install, no build step and no server. You can install it as an app, and it works offline once loaded.

## Features

### Playing
- **64 velocity-sensitive pads** in 4 banks (A–D). Hits near the center of a pad are louder; MIDI controllers send real velocity; a pen uses its pressure. **Full Level** forces maximum volume.
- **Keyboard and MIDI mapping**: select a pad, press **Map Key/MIDI**, then press a key or hit a controller pad. Defaults are `Z X C V / A S D F / Q W E R / 1 2 3 4` and MIDI notes 36–51.
- **Note Repeat** in 1/4 to 1/32, including triplets. It follows the grid while playing.

### Instruments, keyboard & piano roll
- **Any bank can be an instrument.** Press *Drum Bank* to switch it to *Instrument Bank*, then *Choose Instrument* (or Library → Instruments). There are 8 built-in synths that work offline (keys, e-piano, organ, plucked guitar, bass, pad, bell, lead) and the 128 General MIDI instruments (piano, guitars, strings, brass, choir, synths…). Each GM instrument downloads once on first use, then it's cached for offline use.
- On an instrument bank the 16 pads play notes of the key and scale you choose, or whole triads/7th chords. Octave buttons shift them.
- **Keyboard module**: play it with a mouse or touch (slide for glissando), a MIDI keyboard, or your computer keys (A W S E D F T G Y H U J K O L P ; with Z/X for octave). On a drum bank it plays the selected pad at any pitch.
- **Piano roll**: on an instrument bank the sequencer becomes a piano roll. Click to add a note, drag to move it, drag its right edge to lengthen it, click to delete. Live playing records into it while Seq Record is on.
- Exports include instruments: the mix, a stem per instrument bank, and the MIDI file (instrument banks A–D on MIDI channels 1–4, drums on 10). MIDI out sends instrument banks on channels 1–4 too.
- The phone remote has a **Keys** view (Pads / Keys switch) that plays the bank the phone is on.

### Pop-out modules (multi-display)
- Hover any module: the top-right buttons move it into **its own window** (drag it to another monitor) or, in Chrome/Edge, a **floating window** that stays on top of other apps. *Return to workstation* or *Bring back* puts it back.
- BeatPad remembers which modules were popped out and where. When you power on next time it reopens them. In Chrome/Edge, allow the "window management" prompt so windows go back to the right display. If the browser holds a window back, use the *Restore windows* button in the header.
- Pop-outs are for computers; on phones use the phone remote.

### Sequencing
- **16 patterns**, each 1–4 bars. A pattern you pick while the beat is playing switches in when the current one ends.
- **Song mode**: chain patterns with a repeat count for each step.
- **Live recording**: Quantize keeps hits on the grid; switching it off keeps your exact timing.
- **Step edit**: set the velocity, timing nudge and chance to play of each hit.
- Swing, tap tempo, a metronome, and Double / Copy to grow patterns quickly.
- **Undo/redo** for nearly every change, including a whole recording pass.

### Sound design
- **Sample Edit**:
  - Play mode: one-shot, note-on (plays while held) or loop.
  - Mute groups, so an open hi-hat can cut off a closed one.
  - Mono or poly playback.
- **Knob pages**:
  - Page 1: tune, filter, level.
  - Page 2: attack, decay, pan.
  - Page 3: reverb send, delay send, filter resonance.
- **Chop**: split a sample into equal slices or at the drum hits it detects, spread the slices across pads, and optionally build a pattern that replays them.
- **Warp**: change a sample's length without changing its pitch (fit it to bars, convert between tempos, or set a percentage), or change its pitch without changing its length.
- **Tools**: normalize, crop, fade, reverse, copy to another pad, clear.
- **Master FX**: 3-band EQ, reverb, tempo-synced delay, drive and bitcrush.

### Sounds
- **Four starter kits**, all synthesized in the browser: Boom Bap, Trap, House and Lo-Fi.
- **Saved kits**: save the current bank as a kit and reload it into any bank later.
- **Freesound search**, using a free API key from https://freesound.org/apiv2/apply.
- Load from a URL, load a file, or **drag a file onto a pad**.
- **Mic sampling**: recordings land on the selected pad and are trimmed automatically.

### Mixing and connectivity
- **Mixer**: level, pan, mute, solo and reverb/delay sends for every pad.
- **MIDI in, MIDI out and MIDI clock** (send, or follow another device's tempo, start and stop). This works in Chrome, Edge and Opera on desktop.
- **Export**:
  - The mix as MP3 or WAV, for a pattern (×1 to ×8) or the whole song.
  - **Stems**: one WAV per pad in a ZIP, all the same length.
  - A **MIDI file** (pads map to notes 36–99 on channel 10).
  - **Rec Take**: record a live performance as MP3.
- **Autosave** to browser storage (IndexedDB), plus **Save/Open** of a portable project file. Projects from v1 still open.

### Hardware (Setup button)
- **Controllers:**
  - **Learn pads 1→16** maps any MIDI pad controller in one pass; **Learn knobs K1–K3** does the same for knobs or faders.
  - **Pad lights:** controller pads light up to show loaded pads and flash when played (choose a "Light controller pads via" output).
- **Akai MPC Sample guide:** in the MPC's MIDI CONFIG menu, set **MIDI Port → USB** and **Pad MIDI Out → Always**, then learn its pads. Tempo sync works either way via MIDI Clock.
- **Controls tab:** assign any **keyboard key, MIDI note/knob/button, foot pedal or game controller** to about 40 actions: transport, recording, undo, note repeat, banks, patterns, knobs, master volume, swing, tempo and pads 1–16. Knobs can be absolute, or **relative** for endless encoders.
- **Game controllers:** a standard layout loads automatically (buttons = pads, with velocity-sensitive triggers; Start = play/stop; sticks = knobs).
- **Audio I/O:**
  - Choose the **input** (interface, mixer, turntable) and **output** device (Chrome/Edge 110+).
  - Input gain, stereo/mono/left/right channels, and **input monitoring**.
  - **Wait-for-sound recording**: Sample Record starts when the input passes a threshold, with optional auto-stop on silence.
  - A latency readout.
- **Phone remote:** press **Start**, scan the QR code, and your phone becomes a wireless 16-pad controller:
  - Multi-touch, velocity from where you tap, and its own bank buttons.
  - Play, Rec, hold-to-repeat and Metro buttons.
  - Pads flash in sync and the screen stays awake.
  - It connects directly between the two devices (WebRTC). The free public PeerJS pairing server only introduces them. To use your own pairing server, add `?peerhost=your.host&peerport=443&peerpath=/` to the BeatPad address; the QR code passes it on to the phone.

### Accessibility
- Full keyboard control: Tab to any control, Enter to press it, arrow keys to turn knobs.
- Screen-reader labels and live status announcements.
- High-contrast mode.
- A guided onboarding tour (Help).

### Workstation
- **Power switch** (top right): BeatPad opens powered off, dimmed and blurred, with the switch glowing. Flip it, tap the unit or press Enter to start. Switching off stops playback and pauses the audio engine.
- **Full-width layout:** on wide screens (1500 px and up) the display and sequencer sit beside the pads, so everything fits on a 1080p screen.
- **Organize Workstation:** press **Organize** and drag any of the 10 modules (Display, Sample, Pad Controls, Master, Knobs & Pads, Tempo, Pattern, Sequence, Export, Sequencer) into the left, center, right or wide columns, or the full-width top and bottom rows. It works with mouse or touch. Layouts are saved per screen size, and **Reset layout** restores the defaults.

## Run it on GitHub Pages

1. Create a repository and upload **everything in this folder**, keeping the subfolders.
2. Go to **Settings → Pages**, set the source to *Deploy from a branch*, then choose `main` and `/ (root)`.
3. Open `https://<user>.github.io/<repo>/`. Your browser's menu offers **Install app**.

Mic access, MIDI, the phone remote, offline mode and app installation all need HTTPS, which GitHub Pages provides. To run it locally, use `python3 -m http.server`, then open `http://localhost:8000`. Opening the file directly only partly works.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Space | Play / Stop |
| Ctrl/⌘+Z, Ctrl/⌘+Shift+Z | Undo / Redo |
| Shift+1–4 | Bank A–D |
| `[` `]` | Previous / next pattern |
| N · M · L · T | Note repeat · Metronome · Full level · Tap tempo |
| Esc | Close panel / cancel mapping |

## Project layout

| Path | Purpose |
|---|---|
| `index.html` | Page layout |
| `css/style.css` | Hardware-style look, phone layout, high-contrast mode |
| `js/app.js` | App logic: audio engine, sequencer, interface, MIDI, export, tour |
| `js/dsp.js` | Drum synthesis, reverb, time-stretch, pitch shift, hit detection |
| `js/codec.js` | WAV, MP3, ZIP and MIDI file writers |
| `js/store.js` | IndexedDB autosave and kits |
| `remote.html`, `js/remote.js` | Phone remote page |
| `lib/peerjs.min.js` | [PeerJS](https://peerjs.com) WebRTC pairing (MIT) |
| `lib/qrcode.js` | [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) |
| `lib/lame.min.js` | [lamejs](https://github.com/zhuker/lamejs) MP3 encoder (LGPL-3.0, unmodified) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable app and offline support |

When you change any file, bump `VERSION` in `sw.js` so installed copies update.

## Licensing notes
- General MIDI instruments are streamed from the MIDI.js Soundfonts project (FluidR3_GM by Frank Wen, Creative Commons Attribution 3.0). Built-in synth instruments are generated in the browser.

- Sounds from Freesound keep their own Creative Commons licenses. Credit the creators when you publish.
- lamejs is LGPL-3.0 and is included as a separate, unmodified file. PeerJS and qrcode-generator are MIT-licensed.
- Web MIDI and choosing an output device work in Chromium browsers (Chrome, Edge, Opera) on a computer. Game controllers, audio input and the phone remote work in all modern browsers.
