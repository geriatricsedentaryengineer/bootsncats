/**
 * @fileoverview Studio › Practice: Mic Mirror, Copy-Me, Teach-your-sounds calibration,
 * Audio-file-to-anatomy, and MIDI (live keyboard/pads + .mid import).
 */

import { SOUNDS, makePattern, midiToName } from '../driver/beatbox-patterns.js';
import { DETECTABLE_SOUNDS, transcribeBuffer } from '../analysis/beat-analyzer.js';
import { parseMidiFile, midiToScore, LiveMidi } from '../io/midi.js';
import { parseBeatText } from '../learn/beat-text.js';
import { h, btn, section, selectEl, checkEl, row, MiniSpectrogram, soundColor } from './ui.js';

export class PracticeTab {
  constructor(studio, root) {
    this.studio = studio;
    this.model = studio.model;
    this.audio = studio.audio;
    this.mic = studio.mic;
    this.root = root;
    this._buildMirror();
    this._buildCopyMe();
    this._buildCalibration();
    this._buildFile();
    this._buildMidi();
  }

  // ------------------------------------------------------------------------------------------
  // Mic mirror
  // ------------------------------------------------------------------------------------------
  _buildMirror() {
    const { el, body } = section('Mic Mirror', 'Beatbox into your mic and the anatomy shows the closest matching gesture: what your lips, tongue and throat are probably doing. Headphones help.');
    this.mirrorOn = false;
    this.mirrorHear = false;
    this.mirrorBtn = btn('🎤 Start mirror', () => this.toggleMirror(), 'primary');
    this.meter = h('div', { class: 'st-meter' }, h('div', { class: 'st-meter-fill' }));
    this.mirrorLog = h('div', { class: 'st-log' });
    this.mirrorVoice = h('div', { class: 'st-sub' }, 'Hum: —');
    const hear = checkEl('Let BootsNCats copy me out loud', false, (v) => {
      this.mirrorHear = v;
      if (this.mirrorOn) this.audio.setModelMuted(!v);
    });
    body.append(row(this.mirrorBtn, hear), this.meter, this.mirrorVoice, this.mirrorLog);
    this.root.appendChild(el);
  }

  async toggleMirror() {
    if (this.mirrorOn) {
      this.mirrorOn = false;
      if (this._mirrorUnsub) this._mirrorUnsub();
      this.mic.release('mirror');
      this.model.externalVoice = null;
      this.audio.setModelMuted(false);
      this.mirrorBtn.textContent = '🎤 Start mirror';
      return;
    }
    this.mirrorBtn.textContent = 'Starting…';
    const ok = await this.mic.acquire('mirror');
    if (!ok) {
      this.mirrorBtn.textContent = '🎤 Start mirror';
      this.studio.toast(`Microphone unavailable: ${this.mic.error?.message || 'permission denied'}`);
      return;
    }
    this.mirrorOn = true;
    this.mirrorBtn.textContent = '■ Stop mirror';
    this.audio.setModelMuted(!this.mirrorHear);
    this._mirrorUnsub = this.mic.subscribe((type, d) => {
      if (type === 'hit') {
        this.model.triggerSound(d.sound, { punch: Math.min(1, 0.3 + d.level / 40) });
        const item = h('span', { class: 'st-logitem', style: { borderColor: soundColor(d.sound) } }, `${SOUNDS[d.sound]?.glyph || d.sound} ${Math.round(d.conf * 100)}%`);
        this.mirrorLog.prepend(item);
        while (this.mirrorLog.childNodes.length > 14) this.mirrorLog.lastChild.remove();
      } else if (type === 'voice') {
        if (d.on && Number.isFinite(d.midi)) {
          if (!this.model.externalVoice) this.model.externalVoice = { midi: d.midi, mode: 'hum', lt: 0 };
          else this.model.externalVoice.midi = d.midi;
          this.mirrorVoice.textContent = `Hum: ${midiToName(d.midi)} (${Math.round(d.f0)} Hz)`;
        } else {
          this.model.externalVoice = null;
          this.mirrorVoice.textContent = 'Hum: —';
        }
      }
    });
  }

  // ------------------------------------------------------------------------------------------
  // Copy-Me
  // ------------------------------------------------------------------------------------------
  _buildCopyMe() {
    const { el, body } = section('Copy Me', 'BootsNCats plays a beat after a count-in, then it is your turn. You get a score, a timing chart, both sonograms and tips.');
    this.cmText = h('input', { class: 'st-input', value: 'B t Pf t B B Pf t' });
    this.cmBpm = h('input', { class: 'st-input st-num', type: 'number', min: 50, max: 180, value: 85 });
    this.cmUseTyped = checkEl('Use the beat from Learn › Type a Beat', false, () => {});
    this.cmBtn = btn('▶ Start round', () => this.runCopyRound(), 'primary');
    this.cmStatus = h('div', { class: 'st-status' });
    this.specTarget = new MiniSpectrogram(320, 56, '28, 104, 134');
    this.specMine = new MiniSpectrogram(320, 56, '158, 56, 32');
    this.cmTimeline = h('canvas', { class: 'st-timeline', width: 320, height: 54 });
    this.cmTips = h('ul', { class: 'st-tips' });
    body.append(
      row(h('span', { class: 'st-lbl' }, 'Beat'), this.cmText, this.cmBpm, h('span', { class: 'st-lbl' }, 'BPM')),
      this.cmUseTyped,
      row(this.cmBtn),
      this.cmStatus,
      h('div', { class: 'st-sub' }, 'Target sonogram'),
      this.specTarget.canvas,
      h('div', { class: 'st-sub' }, 'Your sonogram'),
      this.specMine.canvas,
      h('div', { class: 'st-sub' }, 'Timing (top = target, bottom = you)'),
      this.cmTimeline,
      this.cmTips
    );
    this.root.appendChild(el);
  }

  async runCopyRound() {
    if (this.studio.copyMe.running) {
      this.studio.copyMe.stop();
      return;
    }
    let text = this.cmText.value;
    let bpm = parseFloat(this.cmBpm.value) || 85;
    if (this.cmUseTyped.input.checked) {
      const ts = this.studio.learn.getTextState();
      text = ts.value;
      bpm = ts.bpm;
    }
    this.cmBtn.textContent = '■ Stop';
    this.specTarget.clear();
    this.specMine.clear();
    this.cmTips.innerHTML = '';
    const res = await this.studio.runCopyMe(text, bpm, (msg) => {
      this.cmStatus.textContent = msg;
    }, (phase, u) => {
      if (phase === 'listen') this.specTarget.pushAt(u, this.audio.getSpectrum());
      else this.specMine.pushAt(u, this.audio.getMicSpectrum());
    });
    this.cmBtn.textContent = '▶ Start round';
    if (res) this._showResult(res);
  }

  _showResult(res) {
    this.cmStatus.textContent = `Score ${res.score}/100 · hits ${Math.round(res.hitRate * 100)}% · sounds ${Math.round(res.classAcc * 100)}% · timing ${Math.round(res.timing * 100)}%`;
    this.cmTips.innerHTML = '';
    for (const t of res.tips) this.cmTips.appendChild(h('li', {}, t));
    const cv = this.cmTimeline;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#FBF6EB';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = 'rgba(104,84,62,0.3)';
    ctx.beginPath();
    ctx.moveTo(0, cv.height / 2);
    ctx.lineTo(cv.width, cv.height / 2);
    ctx.stroke();
    const X = (t) => (t / res.dur) * (cv.width - 8) + 4;
    ctx.font = '600 9px ui-monospace, Menlo, monospace';
    for (const p of res.pairs) {
      ctx.fillStyle = soundColor(p.target.sound);
      ctx.fillRect(X(p.target.time) - 1.5, 6, 3, 16);
      ctx.fillText(SOUNDS[p.target.sound]?.glyph || '', X(p.target.time) + 2, 14);
      if (p.mine) {
        ctx.fillStyle = soundColor(p.mine.sound);
        ctx.fillRect(X(p.mine.time) - 1.5, 32, 3, 16);
        ctx.strokeStyle = Math.abs(p.err) < 0.04 ? 'rgba(63,127,74,0.7)' : 'rgba(184,66,40,0.7)';
        ctx.beginPath();
        ctx.moveTo(X(p.target.time), 22);
        ctx.lineTo(X(p.mine.time), 32);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(184,66,40,0.8)';
        ctx.fillText('✕', X(p.target.time) - 3, 44);
      }
    }
    for (const e of res.extras) {
      ctx.fillStyle = 'rgba(120,120,120,0.6)';
      ctx.fillRect(X(Math.max(0, e.time)) - 1, 36, 2, 10);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Calibration
  // ------------------------------------------------------------------------------------------
  _buildCalibration() {
    const { el, body } = section('Teach It Your Sounds', 'Everyone\'s kick sounds a bit different. Record 3 examples of at least 3 sounds and the mic will recognise YOUR sounds instead of generic rules.');
    this.calSound = 'kick';
    const sel = selectEl(DETECTABLE_SOUNDS.map((s) => ({ value: s, label: SOUNDS[s]?.name || s })), 'kick', (v) => {
      this.calSound = v;
    });
    this.calStatus = h('div', { class: 'st-status' });
    this.calList = h('div', { class: 'st-sub' });
    body.append(row(sel, btn('🎤 Record 3', () => this.recordCalibration(), 'primary'), btn('Reset', () => {
      this.mic.clearCalibration();
      this._renderCal();
    })), this.calStatus, this.calList);
    this.root.appendChild(el);
    this._renderCal();
  }

  _renderCal() {
    const cal = this.mic.calibration;
    const keys = Object.keys(cal);
    this.calList.textContent = keys.length
      ? `Taught: ${keys.map((k) => `${SOUNDS[k]?.name || k} (${cal[k].n})`).join(', ')}${keys.length < 3 ? ' — teach at least 3 sounds to switch to your profile' : ' — using your profile ✓'}`
      : 'Nothing taught yet — using built-in rules.';
  }

  async recordCalibration() {
    const ok = await this.mic.acquire('calibrate');
    if (!ok) {
      this.calStatus.textContent = `Mic error: ${this.mic.error?.message || ''}`;
      return;
    }
    const sound = this.calSound;
    let n = 0;
    this.calStatus.textContent = `Make the ${SOUNDS[sound].name} sound… (0/3)`;
    await new Promise((resolve) => {
      const unsub = this.mic.subscribe((type, d) => {
        if (type !== 'hit') return;
        this.mic.addCalibrationExample(sound, d.features);
        n++;
        this.calStatus.textContent = `Make the ${SOUNDS[sound].name} sound… (${n}/3)`;
        if (n >= 3) {
          unsub();
          resolve();
        }
      });
      setTimeout(() => {
        unsub();
        resolve();
      }, 15000);
    });
    this.mic.release('calibrate');
    this.calStatus.textContent = n >= 3 ? `✓ Learned your ${SOUNDS[sound].name}` : `Only got ${n} examples — try again a bit louder.`;
    this._renderCal();
  }

  // ------------------------------------------------------------------------------------------
  // Audio file -> anatomy
  // ------------------------------------------------------------------------------------------
  _buildFile() {
    const { el, body } = section('Audio File → Anatomy', 'Load a beatbox recording (WAV, MP3, M4A…). BootsNCats finds every hit and hum note, then performs it in sync with your file.');
    const input = h('input', { type: 'file', accept: 'audio/*', class: 'st-file' });
    input.addEventListener('change', () => input.files[0] && this.loadAudioFile(input.files[0]));
    this.fileStatus = h('div', { class: 'st-status' });
    this.fileHear = 'original';
    const hear = selectEl(
      [
        { value: 'original', label: 'Hear: original file' },
        { value: 'model', label: 'Hear: BootsNCats' },
        { value: 'both', label: 'Hear: both' },
      ],
      'original',
      (v) => {
        this.fileHear = v;
        this._applyFileMix();
      }
    );
    this.filePlayBtn = btn('▶ Play with anatomy', () => this.toggleFilePlay(), 'primary');
    this.fileTimeline = h('canvas', { class: 'st-timeline', width: 320, height: 40 });
    body.append(input, row(this.filePlayBtn, hear), this.fileStatus, this.fileTimeline);
    this.root.appendChild(el);
  }

  async loadAudioFile(file) {
    this.fileStatus.textContent = 'Decoding…';
    try {
      const buf = await this.audio.decodeFile(await file.arrayBuffer());
      this.fileStatus.textContent = 'Listening for beats…';
      await new Promise((r) => setTimeout(r, 30));
      const data = buf.getChannelData(0);
      const tr = transcribeBuffer(data, buf.sampleRate, this.mic.calibration);
      this.fileBuffer = buf;
      this.fileScore = makePattern({
        commonName: `File: ${file.name}`,
        performer: 'tenor',
        timedEvents: tr.hits.map((hh) => ({ time: hh.time, sound: hh.sound, opts: { punch: Math.max(0.3, Math.min(1, hh.level / 40)) } })),
        timedNotes: tr.notes.map((n) => ({ ...n, mode: 'hum' })),
        cycleSeconds: tr.duration,
        noWrap: true,
        punch: 0.7,
        decay: 0.35,
      });
      const counts = {};
      for (const hh of tr.hits) counts[hh.sound] = (counts[hh.sound] || 0) + 1;
      this.fileStatus.textContent = `${tr.duration.toFixed(1)} s · ${tr.hits.length} hits (${Object.entries(counts).map(([k, v]) => `${v} ${SOUNDS[k]?.glyph || k}`).join(', ') || 'none'}) · ${tr.notes.length} hum notes`;
      this._drawFileTimeline(tr);
    } catch (err) {
      this.fileStatus.textContent = `Could not read that file: ${err.message}`;
    }
  }

  _drawFileTimeline(tr) {
    const cv = this.fileTimeline;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#FBF6EB';
    ctx.fillRect(0, 0, cv.width, cv.height);
    const X = (t) => (t / tr.duration) * (cv.width - 4) + 2;
    for (const n of tr.notes) {
      ctx.fillStyle = 'rgba(28,104,134,0.35)';
      ctx.fillRect(X(n.start), 26, Math.max(1, X(n.start + n.len) - X(n.start)), 10);
    }
    for (const hh of tr.hits) {
      ctx.fillStyle = soundColor(hh.sound);
      ctx.fillRect(X(hh.time), 4, 2, 18);
    }
  }

  _applyFileMix() {
    this.audio.setFileGain(this.fileHear === 'model' ? 0 : 1);
    this.audio.setModelMuted(this.fileHear === 'original');
  }

  toggleFilePlay() {
    if (this.model.scorePattern === this.fileScore && this.fileScore) {
      this.model.stopScore();
      return;
    }
    if (!this.fileScore) {
      this.studio.toast('Load an audio file first');
      return;
    }
    this.audio.unlock();
    const lat = this.audio.outputLatency;
    this.audio.playBuffer(this.fileBuffer, this.audio.now() + lat);
    this.model.playScore(this.fileScore, {
      loop: false,
      onEnd: () => {
        this.audio.stopBuffer();
        this.audio.setModelMuted(false);
        this.filePlayBtn.textContent = '▶ Play with anatomy';
      },
    });
    this._applyFileMix();
    this.filePlayBtn.textContent = '■ Stop';
  }

  // ------------------------------------------------------------------------------------------
  // MIDI
  // ------------------------------------------------------------------------------------------
  _buildMidi() {
    const { el, body } = section('MIDI', 'Play BootsNCats from a pad controller or keyboard (channel 10 = drums, other channels = hum bass), or import a .mid file.');
    this.held = [];
    this.midiVoice = 'hum';
    this.live = new LiveMidi({
      onDrum: (sound, vel) => this.model.triggerSound(sound, { punch: Math.max(0.2, vel) }),
      onNoteOn: (note) => {
        let m = note;
        while (m > 64) m -= 12;
        while (m < 26) m += 12;
        this.held.push({ note, m });
        this.model.externalVoice = { midi: m, mode: this.midiVoice, lt: this.model.externalVoice ? this.model.externalVoice.lt : 0 };
      },
      onNoteOff: (note) => {
        this.held = this.held.filter((x) => x.note !== note);
        if (this.held.length && this.model.externalVoice) this.model.externalVoice.midi = this.held[this.held.length - 1].m;
        else if (!this.held.length) this.model.externalVoice = null;
      },
      onStatus: (names) => {
        this.midiStatus.textContent = names.length ? `Connected: ${names.join(', ')}` : 'No MIDI inputs found — plug one in.';
      },
    });
    this.midiStatus = h('div', { class: 'st-status' });
    const enable = btn('🎹 Enable live MIDI', async () => {
      try {
        await this.studio.audio.unlock();
        await this.live.enable();
      } catch (err) {
        this.midiStatus.textContent = err.message;
      }
    }, 'primary');
    const mode = selectEl(
      [
        { value: 'auto', label: 'Auto (ch.10 = drums)' },
        { value: 'drums', label: 'All notes = drums' },
        { value: 'hum', label: 'All notes = hum' },
      ],
      'auto',
      (v) => {
        this.live.mode = v;
      }
    );
    const voice = selectEl(
      [
        { value: 'hum', label: 'Voice: hum' },
        { value: 'lip', label: 'Voice: lip bass' },
        { value: 'throat', label: 'Voice: growl' },
      ],
      'hum',
      (v) => {
        this.midiVoice = v;
      }
    );
    const file = h('input', { type: 'file', accept: '.mid,.midi,audio/midi', class: 'st-file' });
    this.midiFileStatus = h('div', { class: 'st-status' });
    this.midiLoop = true;
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      try {
        const parsed = parseMidiFile(await f.arrayBuffer());
        this.midiScore = midiToScore(parsed, { mode: this.live.mode, name: `MIDI: ${f.name}` });
        this.midiFileStatus.textContent = `${parsed.events.length} events · ${parsed.duration.toFixed(1)} s · ${Math.round(parsed.bpm)} BPM`;
      } catch (err) {
        this.midiFileStatus.textContent = `Could not read: ${err.message}`;
      }
    });
    const playMidi = btn('▶ Play MIDI file', () => {
      if (!this.midiScore) return this.studio.toast('Import a .mid file first');
      if (this.model.scorePattern === this.midiScore) return this.model.stopScore();
      this.audio.unlock();
      return this.model.playScore(this.midiScore, { loop: this.midiLoop });
    });
    const loop = checkEl('Loop', true, (v) => {
      this.midiLoop = v;
    });
    const toSeq = btn('→ Sequencer', () => {
      if (!this.midiScore) return this.studio.toast('Import a .mid file first');
      this.studio.create.loadFromScore(this.midiScore);
      this.studio.showTab('create');
      return null;
    });
    body.append(row(enable, mode, voice), this.midiStatus, file, row(playMidi, loop, toSeq), this.midiFileStatus);
    this.root.appendChild(el);
  }

  frame() {
    const lvl = this.mic.running ? this.mic.level : 0;
    const fill = this.meter.firstChild;
    fill.style.width = `${Math.round(lvl * 100)}%`;
  }

  /** helper used by studio for typed beats */
  static buildTarget(text, bpm, performer) {
    return parseBeatText(text, { bpm, grid: 8, performer }).pattern;
  }
}
