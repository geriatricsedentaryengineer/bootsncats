/**
 * @fileoverview Studio › Create: Step Sequencer + Looper, Sound Designer, Export & Share.
 */

import {
  SOUNDS,
  PATTERN_PRESETS,
  PERFORMER_IDS,
  PERFORMERS,
  DOF_KEYS,
  makePattern,
  midiToName,
  readyPosture,
  registerCustomSound,
} from '../driver/beatbox-patterns.js';
import { PAD_DEFS, BEATPAD_KITS } from '../synth/beatpad-engine.js';
import { scoreToMidiBytes } from '../io/midi.js';
import { encodeWav, downloadBlob, stamp, VideoRecorder } from '../io/export.js';
import { buildShareUrl, copyText } from '../io/share.js';
import { h, btn, section, selectEl, rangeEl, checkEl, row } from './ui.js';

const DEFAULT_ROWS = ['kick', 'snare', 'hat', 'openHat', 'inK', 'click', 'rim', 'kick808', 'lipRoll', 'throat'];
const MAX_STEPS = 32;
const CUSTOM_KEY = 'bootsncats.customSounds.v1';

const DESIGN_DOFS = [
  ['pLung', 'Lungs (kPa)', 0.05],
  ['foldGap', 'Vocal-fold gap', 0.02],
  ['foldTension', 'Fold tension', 0.05],
  ['falseFold', 'False folds', 0.05],
  ['larynxY', 'Larynx height', 0.05],
  ['velum', 'Soft palate', 0.05],
  ['jaw', 'Jaw', 0.02],
  ['lipAp', 'Lips (mm)', 0.1],
  ['lipTension', 'Lip tension', 0.05],
  ['tongueTip', 'Tongue tip (mm)', 0.1],
  ['tongueBody', 'Tongue body', 0.05],
  ['tongueBack', 'Tongue back (mm)', 0.1],
];

export function loadCustomSounds() {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
    for (const spec of list) registerCustomSound(spec);
    return list;
  } catch (_) {
    return [];
  }
}

function saveCustomSounds(list) {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(list));
  } catch (_) {
    // session only
  }
}

export class CreateTab {
  constructor(studio, root) {
    this.studio = studio;
    this.model = studio.model;
    this.audio = studio.audio;
    this.root = root;
    this.customSounds = loadCustomSounds();
    this.seq = this._emptySeq();
    this.pattern = null;
    this.recording = false;
    this._buildSequencer();
    this._buildDesigner();
    this._buildExport();
    this._installLooperHooks();
    // Starter groove
    this.loadFromScore(PATTERN_PRESETS[0]);
  }

  _emptySeq() {
    const rows = {};
    for (const r of DEFAULT_ROWS) rows[r] = new Array(MAX_STEPS).fill(false);
    return {
      bpm: 92,
      swing: 0.1,
      bars: 2,
      voiceMode: 'hum',
      performer: 'tenor',
      rowOrder: [...DEFAULT_ROWS],
      rows,
      hum: new Array(MAX_STEPS).fill(null),
      humNote: 36,
    };
  }

  get totalSteps() {
    return 16 * this.seq.bars;
  }

  // ------------------------------------------------------------------------------------------
  // Sequencer
  // ------------------------------------------------------------------------------------------
  _buildSequencer() {
    const { el, body } = section('Step Sequencer & Looper', 'Click cells to program a beat. Turn on ● Rec while it plays and whatever you play (BeatPad pads, hum keys, taps on the anatomy, your mic in Mirror mode) is recorded into the grid.');
    this.seqPlayBtn = btn('▶ Play', () => this.togglePlay(), 'primary');
    this.recBtn = btn('● Rec', () => this.toggleRec());
    const clear = btn('Clear', () => {
      const keepOrder = this.seq.rowOrder;
      const s = this._emptySeq();
      s.bpm = this.seq.bpm;
      s.swing = this.seq.swing;
      s.bars = this.seq.bars;
      s.rowOrder = keepOrder;
      for (const r of keepOrder) s.rows[r] = new Array(MAX_STEPS).fill(false);
      this.seq = s;
      this._renderGrid();
      this._rebuild();
    });
    const presets = selectEl(
      [{ value: '', label: 'Load…' }, ...PATTERN_PRESETS.map((p, i) => ({ value: String(i), label: p.commonName })), { value: 'typed', label: 'From Learn › Type a Beat' }],
      '',
      (v) => {
        if (v === 'typed') this.loadFromScore(this.studio.learn.parsed.pattern);
        else if (v !== '') this.loadFromScore(PATTERN_PRESETS[parseInt(v, 10)]);
      }
    );
    this.bpmCtl = rangeEl('Tempo', 50, 190, 1, this.seq.bpm, (v) => `${v} BPM`, (v) => {
      this.seq.bpm = v;
      this._rebuild();
    });
    this.swingCtl = rangeEl('Swing', 0, 0.33, 0.01, this.seq.swing, (v) => `${Math.round(v * 100)}%`, (v) => {
      this.seq.swing = v;
      this._rebuild();
    });
    this.barsSel = selectEl([{ value: 1, label: '1 bar' }, { value: 2, label: '2 bars' }], this.seq.bars, (v) => {
      this.seq.bars = parseInt(v, 10);
      this._renderGrid();
      this._rebuild();
    });
    this.voiceSel = selectEl(
      [
        { value: 'hum', label: 'Bass: hum' },
        { value: 'lip', label: 'Bass: lip buzz' },
        { value: 'throat', label: 'Bass: growl' },
      ],
      this.seq.voiceMode,
      (v) => {
        this.seq.voiceMode = v;
        this._rebuild();
      }
    );
    this.perfSel = selectEl(PERFORMER_IDS.map((id) => ({ value: id, label: PERFORMERS[id].label })), this.seq.performer, (v) => {
      this.seq.performer = v;
      this._rebuild();
    });
    const notes = [];
    for (let m = 24; m <= 60; m++) notes.push({ value: m, label: `Paint note ${midiToName(m)}` });
    this.noteSel = selectEl(notes, this.seq.humNote, (v) => {
      this.seq.humNote = parseInt(v, 10);
    });
    this.addRowSel = selectEl([{ value: '', label: '+ Add row…' }], '', (v) => {
      if (v && !this.seq.rowOrder.includes(v)) {
        this.seq.rowOrder.push(v);
        this.seq.rows[v] = new Array(MAX_STEPS).fill(false);
        this._renderGrid();
      }
      this.addRowSel.value = '';
    });
    this.quantize = true;
    this.gridEl = h('div', { class: 'st-grid' });
    body.append(
      row(this.seqPlayBtn, this.recBtn, clear, presets),
      this.bpmCtl,
      this.swingCtl,
      row(this.barsSel, this.voiceSel, this.perfSel),
      this.gridEl,
      row(this.noteSel, this.addRowSel),
      h('div', { class: 'st-sub' }, 'Hum row: click = paint note · click again = hold (~) · again = clear.')
    );
    this.root.appendChild(el);
    this._refreshAddRow();
    this._renderGrid();
  }

  _refreshAddRow() {
    const sel = this.addRowSel;
    sel.innerHTML = '';
    sel.appendChild(h('option', { value: '' }, '+ Add row…'));
    for (const id of Object.keys(SOUNDS)) {
      if (this.seq.rowOrder.includes(id)) continue;
      sel.appendChild(h('option', { value: id }, `${SOUNDS[id].glyph} ${SOUNDS[id].name}`));
    }
  }

  _renderGrid() {
    const n = this.totalSteps;
    this.gridEl.innerHTML = '';
    this.gridEl.style.setProperty('--steps', String(n));
    this.cellEls = [];
    for (const id of this.seq.rowOrder) {
      const s = SOUNDS[id];
      if (!s) continue;
      const cells = [];
      const label = h('button', { type: 'button', class: 'st-grid-label', title: `${s.name} — click to hear`, onclick: () => this.studio.playSound(id) }, s.glyph);
      const r = h('div', { class: 'st-grid-row' }, label);
      for (let i = 0; i < n; i++) {
        const c = h('button', { type: 'button', class: `st-cell${i % 4 === 0 ? ' beat' : ''}${this.seq.rows[id][i] ? ' on' : ''}` });
        c.addEventListener('click', () => {
          this.seq.rows[id][i] = !this.seq.rows[id][i];
          c.classList.toggle('on', this.seq.rows[id][i]);
          if (this.seq.rows[id][i]) this.studio.playSound(id);
          this._rebuild();
        });
        r.appendChild(c);
        cells.push(c);
      }
      this.cellEls.push(cells);
      this.gridEl.appendChild(r);
    }
    // Hum lane
    const humCells = [];
    const hr = h('div', { class: 'st-grid-row hum' }, h('span', { class: 'st-grid-label' }, '♪'));
    for (let i = 0; i < n; i++) {
      const c = h('button', { type: 'button', class: `st-cell hum${i % 4 === 0 ? ' beat' : ''}` });
      const paint = () => {
        const v = this.seq.hum[i];
        c.classList.toggle('on', v !== null);
        c.textContent = v === null ? '' : v === '~' ? '~' : midiToName(v).replace(/(\d)$/, '$1');
      };
      paint();
      c.addEventListener('click', () => {
        const v = this.seq.hum[i];
        this.seq.hum[i] = v === null ? this.seq.humNote : v === '~' ? null : '~';
        paint();
        this._rebuild();
      });
      hr.appendChild(c);
      humCells.push(c);
    }
    this.cellEls.push(humCells);
    this.gridEl.appendChild(hr);
    this._refreshAddRow();
  }

  buildPattern() {
    const n = this.totalSteps;
    const stepEvents = [];
    for (const id of this.seq.rowOrder) {
      const r = this.seq.rows[id];
      if (!r || !SOUNDS[id]) continue;
      for (let i = 0; i < n; i++) if (r[i]) stepEvents.push({ step: i, sound: id });
    }
    const voice = [];
    for (let i = 0; i < n; i++) {
      const v = this.seq.hum[i];
      if (typeof v !== 'number') continue;
      let len = 1;
      while (i + len < n && this.seq.hum[i + len] === '~') len++;
      voice.push([i, len - 0.12, v, { mode: this.seq.voiceMode }]);
    }
    return makePattern({
      commonName: 'Sequencer',
      performer: this.seq.performer,
      bpm: this.seq.bpm,
      swing: this.seq.swing,
      stepEvents,
      voice,
      voiceMode: this.seq.voiceMode,
      totalSteps: n,
      punch: 0.7,
      decay: 0.35,
    });
  }

  _rebuild() {
    this.pattern = this.buildPattern();
    if (this.model.scorePattern && this.model.scorePattern.commonName === 'Sequencer') {
      const t = this.model.scoreTime;
      this.model.scorePattern = this.pattern;
      this.model.scoreTime = t % this.pattern.cycleDuration;
      this.model.applyPerformer(this.model.currentPerformer, false);
    }
  }

  togglePlay() {
    this.audio.unlock();
    if (this.model.scorePattern && this.model.scorePattern.commonName === 'Sequencer') {
      this.model.stopScore();
      return;
    }
    this.pattern = this.buildPattern();
    this.model.playScore(this.pattern, { loop: true });
  }

  toggleRec() {
    this.recording = !this.recording;
    this.recBtn.classList.toggle('rec', this.recording);
    if (this.recording && !(this.model.scorePattern && this.model.scorePattern.commonName === 'Sequencer')) this.togglePlay();
  }

  _currentStep(extraSec = 0) {
    const sp = this.model.scorePattern;
    if (!sp || sp.commonName !== 'Sequencer') return -1;
    const t = (((this.model.scoreTime + extraSec) % sp.cycleDuration) + sp.cycleDuration) % sp.cycleDuration;
    return Math.round(t / sp.stepDur) % this.totalSteps;
  }

  _installLooperHooks() {
    this.model.onSoundTriggered = (id, pre, opts) => {
      if (!this.recording || opts.silentHook) return;
      const st = this._currentStep(pre);
      if (st < 0) return;
      if (!this.seq.rowOrder.includes(id)) {
        this.seq.rowOrder.push(id);
        this.seq.rows[id] = new Array(MAX_STEPS).fill(false);
        this.seq.rows[id][st] = true;
        this._renderGrid();
      } else {
        this.seq.rows[id][st] = true;
        const ri = this.seq.rowOrder.indexOf(id);
        if (this.cellEls[ri] && this.cellEls[ri][st]) this.cellEls[ri][st].classList.add('on');
      }
      this._rebuild();
    };
    this.studio.synth.onHumNote = (midi) => {
      if (!this.recording) return;
      const st = this._currentStep(0);
      if (st < 0) return;
      this.seq.hum[st] = midi;
      this._renderGrid();
      this._rebuild();
    };
  }

  /** Quantizes any score (preset, typed beat, MIDI file) onto the grid */
  loadFromScore(score) {
    if (!score) return;
    const s = this._emptySeq();
    s.bpm = Math.round(score.bpm || 96);
    s.swing = score.swing || 0;
    const stepDur = 60 / s.bpm / 4;
    const total = Math.round(score.cycleDuration / stepDur);
    s.bars = total > 16 ? 2 : 1;
    const n = 16 * s.bars;
    s.performer = score.performer && PERFORMERS[score.performer] ? score.performer : 'tenor';
    for (const ev of score.events) {
      const st = Math.round(ev.time / stepDur);
      if (st >= n) continue;
      if (!s.rows[ev.sound]) {
        s.rowOrder.push(ev.sound);
        s.rows[ev.sound] = new Array(MAX_STEPS).fill(false);
      }
      s.rows[ev.sound][st] = true;
    }
    for (const note of score.notes) {
      const st = Math.round(note.start / stepDur);
      const len = Math.max(1, Math.round(note.len / stepDur));
      if (st >= n) continue;
      s.hum[st] = Math.round(note.midi);
      for (let k = 1; k < len && st + k < n; k++) s.hum[st + k] = '~';
      s.voiceMode = note.mode === 'lip' || note.mode === 'throat' ? note.mode : 'hum';
    }
    this.seq = s;
    this.bpmCtl.set(s.bpm);
    this.swingCtl.set(s.swing);
    this.barsSel.value = String(s.bars);
    this.voiceSel.value = s.voiceMode;
    this.perfSel.value = s.performer;
    this._renderGrid();
    this._rebuild();
  }

  getSeqState() {
    const n = this.totalSteps;
    const grid = {};
    for (const id of this.seq.rowOrder) {
      const r = this.seq.rows[id];
      if (r && r.slice(0, n).some(Boolean)) grid[id] = r.slice(0, n).map((b) => (b ? '1' : '0')).join('');
    }
    return {
      bpm: this.seq.bpm,
      swing: this.seq.swing,
      bars: this.seq.bars,
      voiceMode: this.seq.voiceMode,
      performer: this.seq.performer,
      grid,
      hum: this.seq.hum.slice(0, n),
    };
  }

  setSeqState(st) {
    const s = this._emptySeq();
    Object.assign(s, {
      bpm: st.bpm ?? s.bpm,
      swing: st.swing ?? s.swing,
      bars: st.bars ?? s.bars,
      voiceMode: st.voiceMode ?? s.voiceMode,
      performer: st.performer ?? s.performer,
    });
    for (const [id, bits] of Object.entries(st.grid || {})) {
      if (!SOUNDS[id]) continue;
      if (!s.rows[id]) {
        s.rowOrder.push(id);
        s.rows[id] = new Array(MAX_STEPS).fill(false);
      }
      for (let i = 0; i < bits.length && i < MAX_STEPS; i++) s.rows[id][i] = bits[i] === '1';
    }
    (st.hum || []).forEach((v, i) => {
      if (i < MAX_STEPS) s.hum[i] = v;
    });
    this.seq = s;
    this.bpmCtl.set(s.bpm);
    this.swingCtl.set(s.swing);
    this.barsSel.value = String(s.bars);
    this.voiceSel.value = s.voiceMode;
    this.perfSel.value = s.performer;
    this._renderGrid();
    this._rebuild();
  }

  // ------------------------------------------------------------------------------------------
  // Sound designer
  // ------------------------------------------------------------------------------------------
  _buildDesigner() {
    const { el, body } = section('Sound Designer', 'Invent a sound as a timeline of poses. Tip: drag the anatomy into a pose, then "Capture pose" into the selected keyframe. Times are in ms relative to the release (negative = closure).');
    this.design = { name: 'My Sound', glyph: '★', keys: [] };
    this.selKey = 0;
    const startFrom = selectEl([{ value: '', label: 'Start from…' }, ...Object.keys(SOUNDS).map((id) => ({ value: id, label: SOUNDS[id].name }))], '', (v) => {
      if (v) this._seedFromSound(v);
    });
    this.nameInput = h('input', { class: 'st-input', value: this.design.name, placeholder: 'Name' });
    this.glyphInput = h('input', { class: 'st-input st-num', value: this.design.glyph, maxlength: 4, placeholder: 'Glyph' });
    this.keyTable = h('div', { class: 'st-keytable' });
    const padSel = selectEl([{ value: '', label: 'Assign to pad…' }, ...PAD_DEFS.map((p) => ({ value: p.code, label: `${p.label} (${p.name})` }))], '', (v) => {
      this.assignPad = v;
    });
    this.savedList = h('div', { class: 'st-saved' });
    body.append(
      row(startFrom, this.nameInput, this.glyphInput),
      this.keyTable,
      row(
        btn('+ Key', () => this._addKey()),
        btn('− Key', () => this._removeKey()),
        btn('📷 Capture pose', () => this._capturePose(), 'primary')
      ),
      row(btn('▶ Preview', () => this._preview(1)), btn('🐢 Slow', () => this._preview(0.15)), btn('💾 Save sound', () => this._save(), 'primary')),
      row(padSel, btn('Assign', () => this._assignToPad())),
      this.savedList
    );
    this.root.appendChild(el);
    this._seedFromSound('kick');
    this._renderSaved();
  }

  _seedFromSound(id) {
    const def = SOUNDS[id];
    const perf = this.model.currentPerformer;
    const c = { perf, punch: 0.7, decay: 0.4, grit: 0, breath: 0.9, breathScale: 1, hum: false };
    const L = def.len(c);
    const times = [-def.pre, -def.pre * 0.4, 0, L * 0.35, L].map((t) => Math.round(t * 1000));
    const uniq = [...new Set(times)];
    this.design.keys = uniq.map((tms) => {
      const tg = readyPosture(perf);
      def.apply(tms / 1000, tg, c);
      const values = {};
      for (const [k] of DESIGN_DOFS) values[k] = Math.round(tg[k] * 100) / 100;
      return { t: tms, values };
    });
    this.design.name = `${def.name} (mine)`;
    this.nameInput.value = this.design.name;
    this.design.glyph = `${def.glyph}*`.slice(0, 4);
    this.glyphInput.value = this.design.glyph;
    this.selKey = 0;
    this._renderKeys();
  }

  _renderKeys() {
    const keys = this.design.keys;
    const t = h('table', { class: 'st-keys' });
    const head = h('tr', {}, h('th', {}, 'ms'));
    keys.forEach((k, ki) => {
      const inp = h('input', { type: 'number', step: 5, value: k.t, class: 'st-cellnum' });
      inp.addEventListener('change', () => {
        k.t = parseFloat(inp.value) || 0;
      });
      const radio = h('input', { type: 'radio', name: 'st-selkey' });
      radio.checked = ki === this.selKey;
      radio.addEventListener('change', () => {
        this.selKey = ki;
      });
      head.appendChild(h('th', {}, radio, inp));
    });
    t.appendChild(head);
    for (const [k, label, step] of DESIGN_DOFS) {
      const tr = h('tr', {}, h('td', { class: 'st-dof' }, label));
      for (const key of keys) {
        const inp = h('input', { type: 'number', step, value: key.values[k] ?? '', class: 'st-cellnum' });
        inp.addEventListener('change', () => {
          const v = parseFloat(inp.value);
          if (Number.isFinite(v)) key.values[k] = v;
          else delete key.values[k];
        });
        tr.appendChild(h('td', {}, inp));
      }
      t.appendChild(tr);
    }
    this.keyTable.innerHTML = '';
    this.keyTable.appendChild(t);
  }

  _addKey() {
    const keys = this.design.keys;
    const last = keys[keys.length - 1];
    keys.push({ t: (last ? last.t : 0) + 40, values: last ? { ...last.values } : {} });
    this.selKey = keys.length - 1;
    this._renderKeys();
  }

  _removeKey() {
    if (this.design.keys.length <= 2) return;
    this.design.keys.splice(this.selKey, 1);
    this.selKey = Math.max(0, this.selKey - 1);
    this._renderKeys();
  }

  _capturePose() {
    const key = this.design.keys[this.selKey];
    if (!key) return;
    for (const [k] of DESIGN_DOFS) key.values[k] = Math.round(this.model.dofs[k].value * 100) / 100;
    this._renderKeys();
    this.studio.toast(`Captured the current pose into key ${this.selKey + 1}`);
  }

  _specFromUI() {
    const name = this.nameInput.value.trim() || 'My Sound';
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'sound';
    return {
      id: `custom_${slug}`,
      name,
      glyph: (this.glyphInput.value || '★').slice(0, 4),
      keys: this.design.keys.map((k) => ({ t: k.t, values: { ...k.values } })),
    };
  }

  _preview(slow) {
    const spec = this._specFromUI();
    spec.id = 'custom__preview';
    registerCustomSound(spec);
    this.studio.playSound('custom__preview', { slow: slow < 1 ? slow : null });
  }

  _save() {
    const spec = this._specFromUI();
    registerCustomSound(spec);
    this.customSounds = this.customSounds.filter((s) => s.id !== spec.id);
    this.customSounds.push(spec);
    saveCustomSounds(this.customSounds);
    this._renderSaved();
    this._refreshAddRow();
    this.studio.learn.refreshSoundGrid();
    this.studio.toast(`Saved "${spec.name}" — it is now in the Coach, the sequencer "+ Add row" list and can be assigned to a pad.`);
  }

  _assignToPad() {
    if (!this.assignPad) return this.studio.toast('Choose a pad first');
    const spec = this._specFromUI();
    if (!SOUNDS[spec.id]) this._save();
    this.studio.synth.setPadOverride(this.assignPad, spec.id);
    this.studio.toast(`Pad ${PAD_DEFS.find((p) => p.code === this.assignPad).label} now plays "${spec.name}" (select BeatPad to play it)`);
    return null;
  }

  _renderSaved() {
    this.savedList.innerHTML = '';
    if (!this.customSounds.length) {
      this.savedList.appendChild(h('div', { class: 'st-sub' }, 'No saved sounds yet.'));
      return;
    }
    for (const spec of this.customSounds) {
      this.savedList.appendChild(
        row(
          h('span', { class: 'st-chip' }, `${spec.glyph} ${spec.name}`),
          btn('▶', () => this.studio.playSound(spec.id)),
          btn('Edit', () => {
            this.design = { name: spec.name, glyph: spec.glyph, keys: spec.keys.map((k) => ({ t: k.t, values: { ...k.values } })) };
            this.nameInput.value = spec.name;
            this.glyphInput.value = spec.glyph;
            this.selKey = 0;
            this._renderKeys();
          }),
          btn('✕', () => {
            this.customSounds = this.customSounds.filter((s) => s.id !== spec.id);
            saveCustomSounds(this.customSounds);
            this._renderSaved();
          })
        )
      );
    }
  }

  // ------------------------------------------------------------------------------------------
  // Export & share
  // ------------------------------------------------------------------------------------------
  _buildExport() {
    const { el, body } = section('Export & Share', 'Record what you hear as WAV, capture a video of the anatomy plate, export MIDI, or copy a link that rebuilds your beat anywhere.');
    this.recAudioBtn = btn('⏺ Record audio', () => this.toggleRecordAudio());
    this.recVideoBtn = btn('🎬 Record video', () => this.toggleRecordVideo());
    if (!VideoRecorder.supported()) this.recVideoBtn.disabled = true;
    const midiBtn = btn('⬇ Export MIDI', () => this.exportMidi());
    const shareBtn = btn('🔗 Copy share link', () => this.copyShare(), 'primary');
    this.shareIncludeCustom = checkEl('Include my custom sounds in the link', true, () => {});
    body.append(row(this.recAudioBtn, this.recVideoBtn), row(midiBtn, shareBtn), this.shareIncludeCustom);
    this.root.appendChild(el);
    this.video = new VideoRecorder();
  }

  async toggleRecordAudio() {
    if (this.audio.recTap) {
      const res = this.audio.stopRecording();
      this.recAudioBtn.textContent = '⏺ Record audio';
      this.recAudioBtn.classList.remove('rec');
      if (res && res.samples.length) downloadBlob(encodeWav(res.samples, res.sampleRate), `BootsNCats-${stamp()}.wav`);
      return;
    }
    await this.audio.startRecording();
    this.recAudioBtn.textContent = '■ Stop & save WAV';
    this.recAudioBtn.classList.add('rec');
  }

  async toggleRecordVideo() {
    if (this.video.rec) {
      const res = await this.video.stop();
      this.recVideoBtn.textContent = '🎬 Record video';
      this.recVideoBtn.classList.remove('rec');
      if (res) downloadBlob(res.blob, `BootsNCats-${stamp()}.${res.ext}`);
      return;
    }
    await this.audio.unlock();
    try {
      this.video.start(this.studio.canvas, this.audio.getOutputStream());
      this.recVideoBtn.textContent = '■ Stop & save video';
      this.recVideoBtn.classList.add('rec');
    } catch (err) {
      this.studio.toast(`Video recording failed: ${err.message}`);
    }
  }

  exportMidi() {
    const sp = this.model.scorePattern || this.pattern || this.buildPattern();
    const bytes = scoreToMidiBytes({
      bpm: sp.bpm || 100,
      events: sp.events.map((e) => ({ time: e.time, sound: e.sound, vel: e.opts?.punch ?? 0.8 })),
      notes: sp.notes.map((n) => ({ start: n.start, len: n.len, midi: Math.round(n.midi) })),
    });
    downloadBlob(new Blob([bytes], { type: 'audio/midi' }), `BootsNCats-${stamp()}.mid`);
  }

  async copyShare() {
    const synth = this.studio.synth;
    const state = {
      v: 1,
      seq: this.getSeqState(),
      text: this.studio.learn.getTextState(),
      kit: { index: synth.activeKitIndex, mode: synth.voiceMode, octave: synth.octave, params: { ...synth.params } },
      performer: this.model.performerOverrideId,
      custom: this.shareIncludeCustom.input.checked ? this.customSounds : [],
    };
    const url = buildShareUrl(state);
    const ok = await copyText(url);
    this.studio.toast(ok ? 'Share link copied to the clipboard' : url);
  }

  applySharedState(state) {
    if (state.custom && Array.isArray(state.custom)) {
      for (const spec of state.custom) {
        registerCustomSound(spec);
        if (!this.customSounds.find((s) => s.id === spec.id)) this.customSounds.push(spec);
      }
      saveCustomSounds(this.customSounds);
      this._renderSaved();
      this.studio.learn.refreshSoundGrid();
    }
    if (state.seq) this.setSeqState(state.seq);
    if (state.text) this.studio.learn.setTextState(state.text);
    if (state.kit) {
      const synth = this.studio.synth;
      synth.loadKit(Math.max(0, Math.min(BEATPAD_KITS.length - 1, state.kit.index || 0)), false);
      if (state.kit.params) Object.assign(synth.params, state.kit.params);
      if (state.kit.mode) synth.setVoiceMode(state.kit.mode);
      if (state.kit.octave) synth.octave = state.kit.octave;
      synth._syncUI();
    }
    if (state.performer) this.model.setPerformerOverride(state.performer);
  }

  frame() {
    const playing = Boolean(this.model.scorePattern && this.model.scorePattern.commonName === 'Sequencer');
    this.seqPlayBtn.textContent = playing ? '■ Stop' : '▶ Play';
    const st = playing ? Math.floor((this.model.scoreTime % this.model.scorePattern.cycleDuration) / this.model.scorePattern.stepDur) : -1;
    if (st !== this._lastStep) {
      if (this.cellEls) {
        for (const cells of this.cellEls) {
          if (this._lastStep >= 0 && cells[this._lastStep]) cells[this._lastStep].classList.remove('now');
          if (st >= 0 && cells[st]) cells[st].classList.add('now');
        }
      }
      this._lastStep = st;
    }
  }
}

export { DOF_KEYS };
