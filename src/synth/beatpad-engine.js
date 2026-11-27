/**
 * @fileoverview BeatPad — Playable Physical Beatbox (QWERTY pads + hum keyboard + macro rack)
 *
 * Drives the same articulatory vocal-tract model as the auto-beat patterns:
 *  - 12 percussion pads (Q–V) fire real articulatory gestures (ejective kicks/hats, inward K,
 *    tongue clicks, lip roll, 808 kick, throat bass, inward hat, nasal snort).
 *  - A 12-key chromatic hum keyboard (G–') plays a sustained bass voice in one of three
 *    physical voice types: HUM (nasal "mm" through a lowered soft palate), LIP (pitched lip-buzz
 *    bass) or GROWL (open-throat voice with false-fold period doubling).
 *  - While humming, egressive pads automatically switch to tongue-pump (velaric) mechanics.
 *  - Macro rack: Breath, Glide, Punch, Grit, Decay, Throat length, Wah and an LFO.
 */

import { applyVoiceLayer, midiToName, clamp, lerp, SOUNDS } from '../driver/beatbox-patterns.js';

export const PAD_DEFS = [
  { code: 'KeyQ', label: 'Q', sound: 'hat', glyph: 't', name: 'Hi-Hat' },
  { code: 'KeyW', label: 'W', sound: 'openHat', glyph: 'tss', name: 'Open Hat' },
  { code: 'KeyE', label: 'E', sound: 'click', glyph: 'tk', name: 'Click' },
  { code: 'KeyR', label: 'R', sound: 'rim', glyph: 'Kch', name: 'Rimshot' },
  { code: 'KeyA', label: 'A', sound: 'kick', glyph: 'B', name: 'Kick' },
  { code: 'KeyS', label: 'S', sound: 'snare', glyph: 'Pf', name: 'Spit Snare' },
  { code: 'KeyD', label: 'D', sound: 'inK', glyph: 'K<', name: 'Inward K' },
  { code: 'KeyF', label: 'F', sound: 'kick808', glyph: 'Bm', name: '808 Kick' },
  { code: 'KeyZ', label: 'Z', sound: 'lipRoll', glyph: 'brr', name: 'Lip Roll' },
  { code: 'KeyX', label: 'X', sound: 'throat', glyph: 'Grr', name: 'Throat Bass' },
  { code: 'KeyC', label: 'C', sound: 'inHat', glyph: 's<', name: 'Inward Hat' },
  { code: 'KeyV', label: 'V', sound: 'snort', glyph: 'n<', name: 'Snort' },
];

export const HUM_KEY_DEFS = [
  { code: 'KeyG', label: 'G', note: 'C', semi: 0, black: false, xSlot: 0 },
  { code: 'KeyY', label: 'Y', note: 'C#', semi: 1, black: true, xSlot: 0.65 },
  { code: 'KeyH', label: 'H', note: 'D', semi: 2, black: false, xSlot: 1 },
  { code: 'KeyU', label: 'U', note: 'D#', semi: 3, black: true, xSlot: 1.72 },
  { code: 'KeyJ', label: 'J', note: 'E', semi: 4, black: false, xSlot: 2 },
  { code: 'KeyK', label: 'K', note: 'F', semi: 5, black: false, xSlot: 3 },
  { code: 'KeyO', label: 'O', note: 'F#', semi: 6, black: true, xSlot: 3.63 },
  { code: 'KeyL', label: 'L', note: 'G', semi: 7, black: false, xSlot: 4 },
  { code: 'KeyP', label: 'P', note: 'G#', semi: 8, black: true, xSlot: 4.68 },
  { code: 'Semicolon', label: ';', note: 'A', semi: 9, black: false, xSlot: 5 },
  { code: 'BracketLeft', label: '[', note: 'A#', semi: 10, black: true, xSlot: 5.73 },
  { code: 'Quote', label: "'", note: 'B', semi: 11, black: false, xSlot: 6 },
];

const CODE_TO_PAD = new Map(PAD_DEFS.map((p) => [p.code, p]));
const CODE_TO_SEMI = new Map(HUM_KEY_DEFS.map((k) => [k.code, k.semi]));

const MODE_TO_LAYER = { hum: 'hum', lip: 'lip', growl: 'throat' };

export const BEATPAD_KITS = [
  {
    id: 'classic',
    name: 'Classic Kit',
    mode: 'hum',
    octave: 2,
    breath: 0.9,
    glideMs: 30,
    punch: 0.7,
    grit: 0.1,
    decay: 0.35,
    throatCm: 17.0,
    wah: 0.0,
    lfoRate: 4.0,
    lfoDepth: 0.0,
    lfoTarget: 'wah',
  },
  {
    id: 'hum808',
    name: '808 Hum',
    mode: 'hum',
    octave: 2,
    breath: 1.0,
    glideMs: 90,
    punch: 0.8,
    grit: 0.25,
    decay: 0.55,
    throatCm: 17.6,
    wah: 0.0,
    lfoRate: 5.2,
    lfoDepth: 0.08,
    lfoTarget: 'pitch',
  },
  {
    id: 'lipbass',
    name: 'Lip Bass',
    mode: 'lip',
    octave: 2,
    breath: 1.05,
    glideMs: 40,
    punch: 0.6,
    grit: 0.0,
    decay: 0.45,
    throatCm: 17.0,
    wah: 0.3,
    lfoRate: 6.0,
    lfoDepth: 0.12,
    lfoTarget: 'wah',
  },
  {
    id: 'growl',
    name: 'Throat Growl',
    mode: 'growl',
    octave: 2,
    breath: 1.1,
    glideMs: 60,
    punch: 0.7,
    grit: 0.8,
    decay: 0.4,
    throatCm: 18.2,
    wah: 0.45,
    lfoRate: 4.67,
    lfoDepth: 0.6,
    lfoTarget: 'wah',
  },
  {
    id: 'clicks',
    name: 'Liquid Clicks',
    mode: 'hum',
    octave: 3,
    breath: 0.85,
    glideMs: 20,
    punch: 0.55,
    grit: 0.0,
    decay: 0.25,
    throatCm: 15.6,
    wah: 0.15,
    lfoRate: 8.0,
    lfoDepth: 0.2,
    lfoTarget: 'throat',
  },
  {
    id: 'scifi',
    name: 'Sci-Fi Wobble',
    mode: 'hum',
    octave: 3,
    breath: 0.95,
    glideMs: 180,
    punch: 0.6,
    grit: 0.3,
    decay: 0.5,
    throatCm: 16.5,
    wah: 0.5,
    lfoRate: 3.0,
    lfoDepth: 0.7,
    lfoTarget: 'wah',
  },
];

export class BeatPadEngine {
  constructor(model, audioEngine) {
    this.model = model;
    this.audio = audioEngine;

    this.activeKitIndex = 0;
    this.voiceMode = 'hum'; // 'hum' | 'lip' | 'growl'
    this.holdEnabled = false;
    this.octave = 2; // 1..4  (C1 .. B4 hum range)

    this.params = {
      breath: 0.9,
      glideMs: 30,
      punch: 0.7,
      grit: 0.1,
      decay: 0.35,
      throatCm: 17.0,
      wah: 0.0,
      lfoRate: 4.0,
      lfoDepth: 0.0,
      lfoTarget: 'wah', // 'wah' | 'pitch' | 'throat' | 'grit'
    };

    this.heldCodes = new Map(); // code -> {midi, order}
    this.pointerHeld = new Map(); // pointerId -> midi
    this.latchedMidi = null;
    this._noteOrder = 0;

    this.curMidi = 36.0;
    this.wasVoicing = false;
    this.voiceTime = 0.0;
    this.lfoPhase = 0.0;
    this.lastHumMidi = null;
    this.displayMidi = null;
    this.padFlash = new Map(); // sound -> remaining seconds
    this.padOverrides = new Map(); // pad code -> custom sound id
    this.onHumNote = null; // looper hook
    this._clock = 0.0;

    this.drawerExpanded = false;
    this._wasActive = false;
    this._hasRevealedOnce = false;
    this.sidebarEl = null;
    this.ui = {};

    this.loadKit(0, true);
  }

  get isActiveSpecies() {
    return Boolean(this.model.currentPattern?.isBeatPad);
  }

  // ------------------------------------------------------------------------------------------
  // UI
  // ------------------------------------------------------------------------------------------
  mountUI(container = document.body) {
    if (typeof document === 'undefined' || this.sidebarEl) return;

    const el = document.createElement('aside');
    el.id = 'beatpad-sidebar';
    el.className = 'synth-sidebar is-hidden';
    el.setAttribute('aria-label', 'BootsNCats BeatPad controls');

    el.innerHTML = `
      <div class="synth-plate-inner">
        <div class="synth-mobile-bar" aria-label="BeatPad quick controls">
          <div class="synth-mob-preset" role="group" aria-label="Kit">
            <button type="button" class="synth-mob-arrow" id="bp-kit-prev" aria-label="Previous kit">‹</button>
            <button type="button" class="synth-mob-pname" id="bp-kit-cur" title="Tap to cycle kit">1 Classic Kit</button>
            <button type="button" class="synth-mob-arrow" id="bp-kit-next" aria-label="Next kit">›</button>
          </div>
          <div class="synth-oct-box synth-mob-oct" title="Hum octave">
            <button type="button" class="synth-oct-btn" id="bp-mob-oct-dn" aria-label="Octave down">−</button>
            <span class="synth-oct-val" id="bp-mob-oct-val">OCT 2</span>
            <button type="button" class="synth-oct-btn" id="bp-mob-oct-up" aria-label="Octave up">+</button>
          </div>
          <button type="button" class="synth-drawer-btn" id="bp-drawer-toggle" aria-expanded="false">Sliders ▴</button>
        </div>

        <div class="synth-collapsible-rack" id="bp-collapsible-rack">
          <section class="synth-section synth-desktop-presets" aria-label="Kits">
            <div class="synth-preset-grid" id="bp-kit-grid"></div>
          </section>

          <section class="synth-section synth-routing-bar" aria-label="Voice type and octave">
            <div class="synth-mode-group" role="group" aria-label="Bass voice type">
              <button type="button" class="synth-seg-btn active" data-mode="hum" title="Nasal hum: lips sealed, soft palate lowered, voice out of the nose">HUM</button>
              <button type="button" class="synth-seg-btn" data-mode="lip" title="Pitched lip-buzz bass">LIP</button>
              <button type="button" class="synth-seg-btn" data-mode="growl" title="Open-throat growl with false-fold rattle">GROWL</button>
            </div>
            <button type="button" class="synth-hold-btn" id="bp-hold-btn" title="Latch the hum note hands-free (Spacebar)">HOLD</button>
            <div class="synth-oct-box" title="Hum octave (− / =)">
              <button type="button" class="synth-oct-btn" id="bp-oct-dn" aria-label="Octave down">−</button>
              <span class="synth-oct-val" id="bp-oct-val">OCT 2</span>
              <button type="button" class="synth-oct-btn" id="bp-oct-up" aria-label="Octave up">+</button>
            </div>
          </section>

          <section class="synth-section" aria-label="Physical voice macros">
            <div class="synth-knob-grid">
              <label class="synth-ctrl" for="bc-breath">
                <div class="sc-top"><span>Breath</span><output id="bo-breath">0.90 kPa</output></div>
                <input id="bc-breath" type="range" min="0.50" max="1.60" step="0.02" value="0.9" />
              </label>
              <label class="synth-ctrl" for="bc-glide">
                <div class="sc-top"><span>Glide</span><output id="bo-glide">30 ms</output></div>
                <input id="bc-glide" type="range" min="0" max="350" step="2" value="30" />
              </label>
              <label class="synth-ctrl" for="bc-punch">
                <div class="sc-top"><span>Punch</span><output id="bo-punch">70%</output></div>
                <input id="bc-punch" type="range" min="0" max="1" step="0.01" value="0.7" />
              </label>
              <label class="synth-ctrl" for="bc-grit">
                <div class="sc-top"><span>Grit</span><output id="bo-grit">10%</output></div>
                <input id="bc-grit" type="range" min="0" max="1" step="0.01" value="0.1" />
              </label>
              <label class="synth-ctrl" for="bc-decay">
                <div class="sc-top"><span>Decay</span><output id="bo-decay">35%</output></div>
                <input id="bc-decay" type="range" min="0" max="1" step="0.01" value="0.35" />
              </label>
              <label class="synth-ctrl" for="bc-throat">
                <div class="sc-top"><span>Throat Length</span><output id="bo-throat">17.0 cm</output></div>
                <input id="bc-throat" type="range" min="14.6" max="21" step="0.1" value="17" />
              </label>
              <label class="synth-ctrl" for="bc-wah">
                <div class="sc-top"><span>Mouth Wah</span><output id="bo-wah">0%</output></div>
                <input id="bc-wah" type="range" min="0" max="1" step="0.01" value="0" />
              </label>
              <label class="synth-ctrl" for="bc-lfodepth">
                <div class="sc-top"><span>LFO Depth</span><output id="bo-lfodepth">0%</output></div>
                <input id="bc-lfodepth" type="range" min="0" max="1" step="0.01" value="0" />
              </label>
            </div>
            <div class="synth-lfo-strip">
              <label class="synth-ctrl synth-lfo-rate" for="bc-lforate">
                <div class="sc-top"><span>LFO Rate</span><output id="bo-lforate">4.0 Hz</output></div>
                <input id="bc-lforate" type="range" min="0.2" max="18.0" step="0.1" value="4" />
              </label>
              <div class="synth-lfo-targets" role="group" aria-label="LFO target">
                <button type="button" class="synth-tgt-btn active" data-target="wah">Wah</button>
                <button type="button" class="synth-tgt-btn" data-target="pitch">Pitch</button>
                <button type="button" class="synth-tgt-btn" data-target="throat">Throat</button>
                <button type="button" class="synth-tgt-btn" data-target="grit">Grit</button>
              </div>
            </div>
          </section>
        </div>

        <section class="synth-section bp-pad-section" aria-label="Percussion pads">
          <div class="bp-pads" id="bp-pads"></div>
        </section>

        <section class="synth-section synth-kbd-section" aria-label="Hum bass keyboard">
          <div class="synth-piano bp-piano" id="bp-piano"></div>
          <div class="synth-legend">
            <div><b>Q–V</b> Pads · <b>G–'</b> Hum keys · <b>Space</b> Hold</div>
            <div><b>− / =</b> Octave · <b>, / .</b> Breath · <b>1–6</b> Kits</div>
          </div>
        </section>
      </div>
    `;

    container.appendChild(el);
    this.sidebarEl = el;

    el.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      this.audio.unlock();
    });

    // Kits
    const kitGrid = el.querySelector('#bp-kit-grid');
    this.ui.kitBtns = BEATPAD_KITS.map((k, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'synth-preset-btn';
      btn.innerHTML = `<span class="sp-num">${idx + 1}</span><span>${k.name}</span>`;
      btn.addEventListener('click', () => {
        this.loadKit(idx, false);
        btn.blur();
      });
      kitGrid.appendChild(btn);
      return btn;
    });

    // Pads
    const padsEl = el.querySelector('#bp-pads');
    this.ui.padEls = new Map();
    for (const pd of PAD_DEFS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'bp-pad';
      b.title = `${pd.name} (${pd.label} key)`;
      b.innerHTML = `<span class="bp-pad-key">${pd.label}</span><span class="bp-pad-glyph">${pd.glyph}</span><span class="bp-pad-name">${pd.name}</span>`;
      b.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.audio.unlock();
        this.triggerPad(this._padSound(pd));
      });
      b.addEventListener('pointerup', () => b.blur());
      padsEl.appendChild(b);
      this.ui.padEls.set(pd.sound, b);
    }

    // Hum keys
    const pianoEl = el.querySelector('#bp-piano');
    this.ui.keyEls = new Map();
    for (const kd of HUM_KEY_DEFS) {
      const keyBtn = document.createElement('button');
      keyBtn.type = 'button';
      keyBtn.className = `synth-key ${kd.black ? 'is-black' : 'is-white'}`;
      keyBtn.style.setProperty('--slot', String(kd.xSlot));
      keyBtn.title = `${kd.note} (${kd.label} key)`;
      keyBtn.innerHTML = `<span class="sk-char">${kd.label}</span><span class="sk-note">${kd.note}</span>`;
      keyBtn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.audio.unlock();
        try {
          keyBtn.setPointerCapture(ev.pointerId);
        } catch (_) {
          // synthetic pointer
        }
        this._pressPointerSemi(kd.semi, ev.pointerId);
      });
      const release = (ev) => {
        ev.stopPropagation();
        this.pointerHeld.delete(ev.pointerId);
        keyBtn.blur();
      };
      keyBtn.addEventListener('pointerup', release);
      keyBtn.addEventListener('pointercancel', release);
      pianoEl.appendChild(keyBtn);
      this.ui.keyEls.set(kd.semi, keyBtn);
    }

    this.ui.modeBtns = Array.from(el.querySelectorAll('.synth-seg-btn'));
    this.ui.holdBtn = el.querySelector('#bp-hold-btn');
    this.ui.octVal = el.querySelector('#bp-oct-val');
    this.ui.mobOctVal = el.querySelector('#bp-mob-oct-val');
    this.ui.mobKitCur = el.querySelector('#bp-kit-cur');
    this.ui.drawerToggle = el.querySelector('#bp-drawer-toggle');
    this.ui.targetBtns = Array.from(el.querySelectorAll('.synth-tgt-btn'));

    const cycleKit = (delta) => {
      const n = BEATPAD_KITS.length;
      this.loadKit((((this.activeKitIndex + delta) % n) + n) % n, false);
    };
    el.querySelector('#bp-kit-prev').addEventListener('click', (ev) => {
      cycleKit(-1);
      ev.currentTarget.blur();
    });
    el.querySelector('#bp-kit-next').addEventListener('click', (ev) => {
      cycleKit(1);
      ev.currentTarget.blur();
    });
    this.ui.mobKitCur.addEventListener('click', (ev) => {
      cycleKit(1);
      ev.currentTarget.blur();
    });
    for (const id of ['#bp-oct-dn', '#bp-mob-oct-dn']) {
      el.querySelector(id).addEventListener('click', (ev) => {
        this.shiftOctave(-1);
        ev.currentTarget.blur();
      });
    }
    for (const id of ['#bp-oct-up', '#bp-mob-oct-up']) {
      el.querySelector(id).addEventListener('click', (ev) => {
        this.shiftOctave(1);
        ev.currentTarget.blur();
      });
    }
    this.ui.drawerToggle.addEventListener('click', (ev) => {
      this.setDrawerExpanded(!this.drawerExpanded);
      ev.currentTarget.blur();
    });
    for (const btn of this.ui.modeBtns) {
      btn.addEventListener('click', () => {
        this.setVoiceMode(btn.dataset.mode);
        btn.blur();
      });
    }
    this.ui.holdBtn.addEventListener('click', () => {
      this.toggleHold();
      this.ui.holdBtn.blur();
    });
    for (const btn of this.ui.targetBtns) {
      btn.addEventListener('click', () => {
        this.params.lfoTarget = btn.dataset.target;
        this._syncUI();
        btn.blur();
      });
    }

    const bindSlider = (id, outId, onInput) => {
      const input = el.querySelector(`#${id}`);
      const output = el.querySelector(`#${outId}`);
      this.ui[id] = input;
      this.ui[outId] = output;
      input.addEventListener('input', () => {
        onInput(parseFloat(input.value));
        this._syncReadoutsOnly();
      });
      input.addEventListener('change', () => input.blur());
      input.addEventListener('pointerup', () => input.blur());
    };
    bindSlider('bc-breath', 'bo-breath', (v) => { this.params.breath = v; });
    bindSlider('bc-glide', 'bo-glide', (v) => { this.params.glideMs = v; });
    bindSlider('bc-punch', 'bo-punch', (v) => { this.params.punch = v; });
    bindSlider('bc-grit', 'bo-grit', (v) => { this.params.grit = v; });
    bindSlider('bc-decay', 'bo-decay', (v) => { this.params.decay = v; });
    bindSlider('bc-throat', 'bo-throat', (v) => { this.params.throatCm = v; });
    bindSlider('bc-wah', 'bo-wah', (v) => { this.params.wah = v; });
    bindSlider('bc-lfodepth', 'bo-lfodepth', (v) => { this.params.lfoDepth = v; });
    bindSlider('bc-lforate', 'bo-lforate', (v) => { this.params.lfoRate = v; });

    this._bindKeyboardEvents();
    this._syncUI();
  }

  _bindKeyboardEvents() {
    if (typeof window === 'undefined') return;
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.isActiveSpecies) return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const tag = e.target?.tagName;
        if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && e.target.type !== 'range')) return;
        const code = e.code;

        if (code === 'Space') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.audio.unlock();
          this.toggleHold();
          return;
        }
        if (code === 'Escape') {
          this.panicReleaseAll();
          return;
        }
        if (code === 'Minus') {
          e.preventDefault();
          if (!e.repeat) this.shiftOctave(-1);
          return;
        }
        if (code === 'Equal') {
          e.preventDefault();
          if (!e.repeat) this.shiftOctave(1);
          return;
        }
        if (code === 'Comma' || code === 'Period') {
          e.preventDefault();
          const d = code === 'Comma' ? -0.06 : 0.06;
          this.params.breath = clamp(this.params.breath + d, 0.5, 1.6);
          this._syncUI();
          return;
        }
        if (!e.repeat && code >= 'Digit1' && code <= 'Digit6') {
          const idx = parseInt(code.slice(5), 10) - 1;
          if (idx >= 0 && idx < BEATPAD_KITS.length) {
            e.preventDefault();
            this.audio.unlock();
            this.loadKit(idx, false);
          }
          return;
        }
        if (CODE_TO_PAD.has(code)) {
          e.preventDefault();
          if (e.repeat) return;
          this.audio.unlock();
          this.triggerPad(this._padSound(CODE_TO_PAD.get(code)));
          return;
        }
        if (CODE_TO_SEMI.has(code)) {
          e.preventDefault();
          if (e.repeat || this.heldCodes.has(code)) return;
          this.audio.unlock();
          this._noteOn(code, this._semiToMidi(CODE_TO_SEMI.get(code)));
        }
      },
      { capture: true }
    );
    window.addEventListener(
      'keyup',
      (e) => {
        if (this.heldCodes.has(e.code)) this.heldCodes.delete(e.code);
      },
      { capture: true }
    );
    window.addEventListener('blur', () => this._releasePhysicalKeys());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._releasePhysicalKeys();
    });
  }

  setDrawerExpanded(expanded) {
    this.drawerExpanded = Boolean(expanded);
    if (!this.sidebarEl) return;
    this.sidebarEl.classList.toggle('is-expanded', this.drawerExpanded);
    if (this.ui.drawerToggle) {
      this.ui.drawerToggle.setAttribute('aria-expanded', String(this.drawerExpanded));
      this.ui.drawerToggle.textContent = this.drawerExpanded ? 'Sliders ▾' : 'Sliders ▴';
      this.ui.drawerToggle.classList.toggle('active', this.drawerExpanded);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Playing
  // ------------------------------------------------------------------------------------------
  _semiToMidi(semi) {
    return (this.octave + 1) * 12 + semi;
  }

  _rootMidi() {
    return this.lastHumMidi ?? (this.octave + 1) * 12;
  }

  _padSound(pd) {
    const o = this.padOverrides.get(pd.code);
    return o && SOUNDS[o] ? o : pd.sound;
  }

  /** Assign a (custom) sound to a pad; null restores the default */
  setPadOverride(code, soundId) {
    const pd = PAD_DEFS.find((p) => p.code === code);
    if (!pd) return;
    if (soundId && SOUNDS[soundId]) this.padOverrides.set(code, soundId);
    else this.padOverrides.delete(code);
    const btn = this.ui.padEls?.get(pd.sound);
    if (btn) {
      const s = SOUNDS[this._padSound(pd)];
      btn.querySelector('.bp-pad-glyph').textContent = s.glyph;
      btn.querySelector('.bp-pad-name').textContent = s.name;
    }
  }

  triggerPad(sound) {
    const opts = {};
    if (sound === 'kick808' || sound === 'throat') opts.midi = this._rootMidi();
    if (sound === 'lipRoll' && this.voiceMode === 'lip') opts.midi = this._rootMidi();
    this.model.triggerSound(sound, opts);
    this.padFlash.set(sound, 0.12);
  }

  _pressPointerSemi(semi, pointerId) {
    const midi = this._semiToMidi(semi);
    const hadHeld = this.heldCodes.size > 0 || this.pointerHeld.size > 0;
    this.pointerHeld.set(pointerId, { midi, order: ++this._noteOrder });
    this._handleNoteTrigger(midi, hadHeld);
  }

  _noteOn(code, midi) {
    const hadHeld = this.heldCodes.size > 0 || this.pointerHeld.size > 0;
    this.heldCodes.set(code, { midi, order: ++this._noteOrder });
    this._handleNoteTrigger(midi, hadHeld);
  }

  _handleNoteTrigger(midi, hadHeld) {
    if (this.model.driverPlaying) this.model.driverPlaying = false;
    this.lastHumMidi = midi;
    if (this.onHumNote) this.onHumNote(midi, this.voiceMode);
    if (this.holdEnabled) {
      this.latchedMidi = !hadHeld && this.latchedMidi === midi ? null : midi;
    }
  }

  _releasePhysicalKeys() {
    this.heldCodes.clear();
    this.pointerHeld.clear();
  }

  panicReleaseAll() {
    this._releasePhysicalKeys();
    this.latchedMidi = null;
    this.holdEnabled = false;
    this._syncUI();
  }

  loadKit(index, silentInit = false) {
    const idx = clamp(index, 0, BEATPAD_KITS.length - 1);
    const k = BEATPAD_KITS[idx];
    this.activeKitIndex = idx;
    this.voiceMode = k.mode;
    this.octave = k.octave;
    Object.assign(this.params, {
      breath: k.breath,
      glideMs: k.glideMs,
      punch: k.punch,
      grit: k.grit,
      decay: k.decay,
      throatCm: k.throatCm,
      wah: k.wah,
      lfoRate: k.lfoRate,
      lfoDepth: k.lfoDepth,
      lfoTarget: k.lfoTarget,
    });
    if (!silentInit) this._syncUI();
  }

  setVoiceMode(mode) {
    if (!(mode in MODE_TO_LAYER)) return;
    this.voiceMode = mode;
    this._syncUI();
  }

  toggleHold() {
    this.holdEnabled = !this.holdEnabled;
    if (this.holdEnabled) {
      const top = this._topHeldMidi();
      if (top !== null) this.latchedMidi = top;
    } else {
      this.latchedMidi = null;
    }
    this._syncUI();
  }

  shiftOctave(delta) {
    const prev = this.octave;
    this.octave = clamp(this.octave + delta, 1, 4);
    const diff = (this.octave - prev) * 12;
    if (diff !== 0) {
      if (this.latchedMidi !== null) this.latchedMidi = clamp(this.latchedMidi + diff, 24, 71);
      if (this.lastHumMidi !== null) this.lastHumMidi = clamp(this.lastHumMidi + diff, 24, 71);
    }
    this._syncUI();
  }

  _topHeldMidi() {
    let best = null;
    for (const v of this.heldCodes.values()) if (!best || v.order > best.order) best = v;
    for (const v of this.pointerHeld.values()) if (!best || v.order > best.order) best = v;
    return best ? best.midi : null;
  }

  _currentNote() {
    const held = this._topHeldMidi();
    if (held !== null) return held;
    if (this.holdEnabled && this.latchedMidi !== null) return this.latchedMidi;
    return null;
  }

  _lfo() {
    return Math.sin(this.lfoPhase) * this.params.lfoDepth;
  }

  _effective() {
    const lfo = this._lfo();
    const tgt = this.params.lfoTarget;
    return {
      wah: clamp(this.params.wah + (tgt === 'wah' ? 0.5 * lfo : 0.0) + (tgt === 'wah' && this.params.wah < 0.06 ? 0.5 * Math.abs(lfo) : 0), 0, 1),
      grit: clamp(this.params.grit + (tgt === 'grit' ? 0.45 * lfo : 0.0), 0, 1),
      pitchSt: tgt === 'pitch' ? 1.4 * lfo : 0.0,
      throatCm: clamp(this.params.throatCm + (tgt === 'throat' ? 2.4 * lfo : 0.0), 14.6, 21.0),
    };
  }

  /** Macro context for one-shot pad/tap gestures */
  getShotContext(perf) {
    const eff = this._effective();
    return {
      perf,
      punch: this.params.punch,
      decay: this.params.decay,
      grit: eff.grit,
      wah: eff.wah,
      breath: this.params.breath,
      breathScale: this.params.breath / 0.9,
    };
  }

  /** Macro context for the BeatPad auto-groove */
  getPatternContext(perf) {
    const eff = this._effective();
    return {
      perf,
      punch: this.params.punch,
      decay: this.params.decay,
      grit: eff.grit,
      wah: eff.wah,
      breath: this.params.breath,
      breathScale: this.params.breath / 0.9,
      voiceModeOverride: MODE_TO_LAYER[this.voiceMode],
      octaveShift: this.octave - 2,
    };
  }

  /**
   * Called every ~4 ms control chunk from VocalTractModel. Writes live hum-voice targets.
   */
  stepAndApplyTargets(dt, targets, perf) {
    this._clock += dt;
    if (!this.isActiveSpecies) return { activeVoicePlay: false, humActive: false };

    this.lfoPhase = (this.lfoPhase + dt * 2.0 * Math.PI * this.params.lfoRate) % (2.0 * Math.PI);
    for (const [k, v] of this.padFlash) {
      const nv = v - dt;
      if (nv <= 0) this.padFlash.delete(k);
      else this.padFlash.set(k, nv);
    }

    const eff = this._effective();
    targets.tractLenCm = eff.throatCm;

    if (this.model.driverPlaying) {
      const res = this.model.lastDriverResult;
      this.displayMidi = res?.voiceMidi ?? null;
      return { activeVoicePlay: false, humActive: Boolean(res?.humActive) };
    }

    const note = this._currentNote();
    if (note === null) {
      this.wasVoicing = false;
      this.displayMidi = null;
      return { activeVoicePlay: false, humActive: false };
    }

    if (!this.wasVoicing) {
      this.curMidi = note;
      this.voiceTime = 0.0;
    } else {
      const tau = this.params.glideMs * 0.001;
      const a = tau <= 0.0015 ? 1.0 : 1.0 - Math.exp(-dt / tau);
      this.curMidi = lerp(this.curMidi, note, a);
    }
    this.wasVoicing = true;
    this.voiceTime += dt;
    this.displayMidi = note;
    this.lastHumMidi = note;

    const layer = MODE_TO_LAYER[this.voiceMode];
    applyVoiceLayer(layer, this.voiceTime, Infinity, targets, {
      perf,
      midi: this.curMidi + eff.pitchSt,
      wah: eff.wah,
      grit: eff.grit,
      punch: this.params.punch,
      breath: this.params.breath,
    });
    return { activeVoicePlay: true, humActive: layer === 'hum' };
  }

  /** Once per display frame: sidebar visibility, keycap & pad highlights */
  syncFrame() {
    const active = this.isActiveSpecies;
    if (active !== this._wasActive) {
      this._wasActive = active;
      if (!active) {
        this._releasePhysicalKeys();
        this.displayMidi = null;
      }
      if (this.sidebarEl) {
        if (active) {
          if (!this._hasRevealedOnce) {
            this._hasRevealedOnce = true;
            this.sidebarEl.classList.add('is-first-reveal');
            requestAnimationFrame(() => {
              if (!this.sidebarEl || !this.isActiveSpecies) return;
              void this.sidebarEl.offsetWidth;
              this.sidebarEl.classList.remove('is-hidden');
            });
          } else {
            this.sidebarEl.classList.remove('is-first-reveal', 'is-hidden');
          }
        } else {
          this.setDrawerExpanded(false);
          this.sidebarEl.classList.remove('is-first-reveal');
          this.sidebarEl.classList.add('is-hidden');
        }
      }
    }
    if (!active || !this.sidebarEl) return;

    // Auto-groove pad flashes
    const res = this.model.lastDriverResult;
    if (this.model.driverPlaying && res?.lastSound) this.padFlash.set(res.lastSound, 0.06);

    for (const pd of PAD_DEFS) {
      const btn = this.ui.padEls.get(pd.sound);
      if (btn) btn.classList.toggle('hit', this.padFlash.has(this._padSound(pd)) || this.padFlash.has(pd.sound));
    }
    const m = this.displayMidi;
    const base = (this.octave + 1) * 12;
    for (const [semi, btn] of this.ui.keyEls) {
      const keyMidi = base + semi;
      const hit = m !== null && (keyMidi === Math.round(m) || ((m < base || m > base + 11) && ((Math.round(m) % 12) + 12) % 12 === semi));
      btn.classList.toggle('voice-l', hit);
    }
  }

  _syncReadoutsOnly() {
    if (!this.sidebarEl) return;
    const p = this.params;
    this.ui['bo-breath'].textContent = `${p.breath.toFixed(2)} kPa`;
    this.ui['bo-glide'].textContent = `${Math.round(p.glideMs)} ms`;
    this.ui['bo-punch'].textContent = `${Math.round(p.punch * 100)}%`;
    this.ui['bo-grit'].textContent = `${Math.round(p.grit * 100)}%`;
    this.ui['bo-decay'].textContent = `${Math.round(p.decay * 100)}%`;
    this.ui['bo-throat'].textContent = `${p.throatCm.toFixed(1)} cm`;
    this.ui['bo-wah'].textContent = `${Math.round(p.wah * 100)}%`;
    this.ui['bo-lfodepth'].textContent = `${Math.round(p.lfoDepth * 100)}%`;
    this.ui['bo-lforate'].textContent = `${p.lfoRate.toFixed(1)} Hz`;
  }

  _syncUI() {
    if (!this.sidebarEl) return;
    const p = this.params;
    this.ui['bc-breath'].value = String(p.breath);
    this.ui['bc-glide'].value = String(p.glideMs);
    this.ui['bc-punch'].value = String(p.punch);
    this.ui['bc-grit'].value = String(p.grit);
    this.ui['bc-decay'].value = String(p.decay);
    this.ui['bc-throat'].value = String(p.throatCm);
    this.ui['bc-wah'].value = String(p.wah);
    this.ui['bc-lfodepth'].value = String(p.lfoDepth);
    this.ui['bc-lforate'].value = String(p.lfoRate);
    this._syncReadoutsOnly();

    this.ui.kitBtns.forEach((btn, idx) => btn.classList.toggle('active', idx === this.activeKitIndex));
    for (const btn of this.ui.modeBtns) btn.classList.toggle('active', btn.dataset.mode === this.voiceMode);
    for (const btn of this.ui.targetBtns) btn.classList.toggle('active', btn.dataset.target === p.lfoTarget);
    this.ui.holdBtn.classList.toggle('active', this.holdEnabled);
    const octLabel = `OCT ${this.octave}`;
    this.ui.octVal.textContent = octLabel;
    if (this.ui.mobOctVal) this.ui.mobOctVal.textContent = octLabel;
    if (this.ui.mobKitCur) {
      this.ui.mobKitCur.textContent = `${this.activeKitIndex + 1} ${BEATPAD_KITS[this.activeKitIndex].name}`;
    }
    if (this.ui.holdBtn) {
      this.ui.holdBtn.title = this.latchedMidi !== null
        ? `Latched ${midiToName(this.latchedMidi)} — tap again to release (Spacebar)`
        : 'Latch the hum note hands-free (Spacebar)';
    }
  }
}
