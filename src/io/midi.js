/**
 * @fileoverview MIDI for BootsNCats: Standard MIDI File import/export and live Web MIDI input.
 *  - Drums (channel 10, or any note in "drums" mode) map to beatbox sounds via General MIDI.
 *  - Pitched notes become the hum/bass voice (monophonic, lowest note wins, folded into range).
 *  - Velocity sets Punch.
 */

import { gmToSound, SOUND_INFO, makePattern } from '../driver/beatbox-patterns.js';

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------
function readVLQ(view, pos) {
  let value = 0;
  let b;
  do {
    b = view.getUint8(pos++);
    value = (value << 7) | (b & 0x7f);
  } while (b & 0x80);
  return { value, pos };
}

export function parseMidiFile(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const str = (p, n) => String.fromCharCode(...new Uint8Array(arrayBuffer, p, n));
  if (str(0, 4) !== 'MThd') throw new Error('Not a MIDI file');
  const hdrLen = view.getUint32(4);
  const nTracks = view.getUint16(10);
  const division = view.getUint16(12);
  if (division & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');
  let pos = 8 + hdrLen;

  const raw = []; // {tick, type, ch, note, vel, tempo}
  for (let t = 0; t < nTracks && pos < view.byteLength; t++) {
    if (str(pos, 4) !== 'MTrk') break;
    const len = view.getUint32(pos + 4);
    let p = pos + 8;
    const end = p + len;
    let tick = 0;
    let status = 0;
    while (p < end) {
      const d = readVLQ(view, p);
      tick += d.value;
      p = d.pos;
      let b = view.getUint8(p);
      if (b === 0xff) {
        const type = view.getUint8(p + 1);
        const l = readVLQ(view, p + 2);
        if (type === 0x51 && l.value === 3) {
          const us = (view.getUint8(l.pos) << 16) | (view.getUint8(l.pos + 1) << 8) | view.getUint8(l.pos + 2);
          raw.push({ tick, type: 'tempo', tempo: us });
        }
        p = l.pos + l.value;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        const l = readVLQ(view, p + 1);
        p = l.pos + l.value;
        continue;
      }
      if (b & 0x80) {
        status = b;
        p++;
      }
      const hi = status & 0xf0;
      const ch = status & 0x0f;
      if (hi === 0x90 || hi === 0x80) {
        const note = view.getUint8(p);
        const vel = view.getUint8(p + 1);
        p += 2;
        raw.push({ tick, type: hi === 0x90 && vel > 0 ? 'on' : 'off', ch, note, vel });
      } else if (hi === 0xc0 || hi === 0xd0) {
        p += 1;
      } else {
        p += 2;
      }
    }
    pos = end;
  }

  // Tick -> seconds with a tempo map
  raw.sort((a, b) => a.tick - b.tick);
  let usPerQ = 500000;
  let lastTick = 0;
  let lastSec = 0;
  let firstTempo = null;
  const events = [];
  for (const e of raw) {
    const sec = lastSec + ((e.tick - lastTick) * usPerQ) / division / 1e6;
    lastTick = e.tick;
    lastSec = sec;
    if (e.type === 'tempo') {
      usPerQ = e.tempo;
      if (firstTempo === null) firstTempo = e.tempo;
      continue;
    }
    events.push({ time: sec, type: e.type, ch: e.ch, note: e.note, vel: e.vel });
  }
  const bpm = 60000000 / (firstTempo || 500000);
  return { events, duration: lastSec, bpm };
}

/** Converts a parsed MIDI file into a BootsNCats score */
export function midiToScore(parsed, { mode = 'auto', name = 'MIDI file', performer = 'tenor' } = {}) {
  const timedEvents = [];
  const pitched = [];
  const open = new Map();
  for (const e of parsed.events) {
    const isDrum = mode === 'drums' || (mode === 'auto' && e.ch === 9);
    if (isDrum) {
      if (e.type === 'on') timedEvents.push({ time: e.time, sound: gmToSound(e.note), opts: { punch: Math.max(0.2, e.vel / 127) } });
    } else if (e.type === 'on') {
      open.set(`${e.ch}:${e.note}`, e);
    } else {
      const k = `${e.ch}:${e.note}`;
      const on = open.get(k);
      if (on) {
        pitched.push({ start: on.time, len: e.time - on.time, midi: on.note });
        open.delete(k);
      }
    }
  }
  // Monophonic bass line: at overlaps keep the lowest note; fold into a hummable range
  pitched.sort((a, b) => a.start - b.start || a.midi - b.midi);
  const notes = [];
  for (const n of pitched) {
    let m = n.midi;
    while (m > 60) m -= 12;
    while (m < 28) m += 12;
    const prev = notes[notes.length - 1];
    if (prev && n.start < prev.start + prev.len - 0.01) {
      if (m < prev.midi) {
        prev.len = Math.max(0.03, n.start - prev.start);
        notes.push({ start: n.start, len: n.len, midi: m });
      }
      continue;
    }
    notes.push({ start: n.start, len: Math.max(0.05, n.len), midi: m });
  }
  const duration = Math.max(parsed.duration, ...timedEvents.map((e) => e.time + 0.3), ...notes.map((n) => n.start + n.len), 0.5);
  return makePattern({
    commonName: name,
    performer,
    bpm: parsed.bpm,
    timedEvents,
    timedNotes: notes.map((n) => ({ ...n, mode: 'hum' })),
    cycleSeconds: duration + 0.2,
    punch: 0.7,
    decay: 0.35,
  });
}

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------
function vlq(n) {
  const bytes = [n & 0x7f];
  n >>= 7;
  while (n > 0) {
    bytes.unshift((n & 0x7f) | 0x80);
    n >>= 7;
  }
  return bytes;
}

/**
 * events: [{time, sound, vel}] seconds; notes: [{start, len, midi}] seconds
 * -> Uint8Array Standard MIDI File (type 0): drums on channel 10, hum on channel 1
 */
export function scoreToMidiBytes({ events = [], notes = [], bpm = 100 }) {
  const PPQ = 480;
  const secToTick = (s) => Math.max(0, Math.round((s * bpm * PPQ) / 60));
  const msgs = [];
  for (const e of events) {
    const note = SOUND_INFO[e.sound]?.gm ?? 38;
    const vel = Math.max(1, Math.min(127, Math.round((e.vel ?? 0.8) * 127)));
    msgs.push({ tick: secToTick(e.time), data: [0x99, note, vel] });
    msgs.push({ tick: secToTick(e.time + 0.06), data: [0x89, note, 0] });
  }
  for (const n of notes) {
    msgs.push({ tick: secToTick(n.start), data: [0x90, n.midi, 96] });
    msgs.push({ tick: secToTick(n.start + n.len), data: [0x80, n.midi, 0] });
  }
  msgs.sort((a, b) => a.tick - b.tick || (a.data[0] & 0xf0) - (b.data[0] & 0xf0));
  const us = Math.round(60000000 / bpm);
  const track = [0x00, 0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff];
  const name = Array.from('BootsNCats').map((c) => c.charCodeAt(0));
  track.push(0x00, 0xff, 0x03, name.length, ...name);
  let last = 0;
  for (const m of msgs) {
    track.push(...vlq(m.tick - last), ...m.data);
    last = m.tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00);
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 0xff, PPQ & 0xff];
  const tl = track.length;
  const trkHdr = [0x4d, 0x54, 0x72, 0x6b, (tl >>> 24) & 0xff, (tl >>> 16) & 0xff, (tl >>> 8) & 0xff, tl & 0xff];
  return new Uint8Array([...header, ...trkHdr, ...track]);
}

// ---------------------------------------------------------------------------------------------
// Live Web MIDI
// ---------------------------------------------------------------------------------------------
export class LiveMidi {
  constructor({ onDrum, onNoteOn, onNoteOff, onStatus }) {
    this.onDrum = onDrum;
    this.onNoteOn = onNoteOn;
    this.onNoteOff = onNoteOff;
    this.onStatus = onStatus;
    this.mode = 'auto'; // 'auto' | 'drums' | 'hum'
    this.access = null;
    this.enabled = false;
  }

  async enable() {
    if (!navigator.requestMIDIAccess) throw new Error('Web MIDI is not supported in this browser (try Chrome or Edge).');
    this.access = await navigator.requestMIDIAccess();
    this.enabled = true;
    const bind = () => {
      const names = [];
      for (const input of this.access.inputs.values()) {
        input.onmidimessage = (m) => this._onMessage(m.data);
        names.push(input.name);
      }
      if (this.onStatus) this.onStatus(names);
    };
    bind();
    this.access.onstatechange = bind;
  }

  disable() {
    if (this.access) {
      for (const input of this.access.inputs.values()) input.onmidimessage = null;
      this.access.onstatechange = null;
    }
    this.enabled = false;
  }

  _onMessage(data) {
    if (!this.enabled || !data || data.length < 3) return;
    const hi = data[0] & 0xf0;
    const ch = data[0] & 0x0f;
    const note = data[1];
    const vel = data[2];
    const on = hi === 0x90 && vel > 0;
    const off = hi === 0x80 || (hi === 0x90 && vel === 0);
    const drum = this.mode === 'drums' || (this.mode === 'auto' && ch === 9);
    if (drum) {
      if (on && this.onDrum) this.onDrum(gmToSound(note), vel / 127);
      return;
    }
    if (on && this.onNoteOn) this.onNoteOn(note, vel / 127);
    if (off && this.onNoteOff) this.onNoteOff(note);
  }
}
