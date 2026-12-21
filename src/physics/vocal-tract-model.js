/**
 * @fileoverview 2D Viscoelastic Human Vocal Tract Model (Beatbox Articulators)
 *
 * Maintains the articulatory state of a beatboxer's voice — lungs, vocal folds, false folds, larynx
 * height, soft palate, jaw, lips and three tongue regions — in physiological units. Muscle targets
 * (auto-beat patterns, BeatPad keys, taps, drags and Shift-drag loops) are integrated through damped
 * viscoelastic springs in ~4 ms control chunks; every chunk is streamed to the audio worklet with its
 * duration so percussion timing stays sample-accurate regardless of display frame rate.
 *
 * Also exposes normalized 2D landmarks for the midsagittal head & neck plate.
 */

import {
  PATTERN_PRESETS,
  PERFORMERS,
  SOUNDS,
  DOF_KEYS,
  readyPosture,
  applyVoiceLayer,
  clamp,
  lerp,
  smoothstep,
} from '../driver/beatbox-patterns.js';

export { clamp, lerp };

const DOF_DEFS = {
  pLung: { min: -1.8, max: 2.8, rest: 0.1, stiffness: 70.0, damping: 15.0, fast: true },
  foldGap: { min: -0.32, max: 1.0, rest: 0.62, stiffness: 110.0, damping: 18.0, fast: true },
  foldTension: { min: -1.1, max: 1.9, rest: 0.0, stiffness: 90.0, damping: 16.0, fast: true },
  falseFold: { min: 0.0, max: 1.0, rest: 0.0, stiffness: 80.0, damping: 15.0, fast: true },
  larynxY: { min: -1.1, max: 1.1, rest: 0.0, stiffness: 85.0, damping: 15.0, fast: true },
  velum: { min: 0.0, max: 1.0, rest: 0.85, stiffness: 80.0, damping: 15.0, fast: false },
  jaw: { min: 0.0, max: 1.0, rest: 0.06, stiffness: 70.0, damping: 14.0, fast: false },
  lipAp: { min: -3.0, max: 22.0, rest: -0.4, stiffness: 95.0, damping: 17.0, fast: true },
  lipTension: { min: 0.0, max: 1.6, rest: 0.3, stiffness: 80.0, damping: 15.0, fast: true },
  lipProtrude: { min: -0.6, max: 1.0, rest: 0.0, stiffness: 75.0, damping: 14.0, fast: false },
  tongueTip: { min: -3.0, max: 16.0, rest: 5.0, stiffness: 95.0, damping: 17.0, fast: true },
  tongueBody: { min: -1.1, max: 1.1, rest: 0.15, stiffness: 85.0, damping: 16.0, fast: true },
  tongueFront: { min: -1.0, max: 1.0, rest: 0.0, stiffness: 75.0, damping: 14.0, fast: false },
  tongueBack: { min: -3.0, max: 18.0, rest: 7.0, stiffness: 90.0, damping: 16.0, fast: true },
  pharynxWidth: { min: 0.5, max: 1.7, rest: 1.0, stiffness: 70.0, damping: 14.0, fast: false },
  tractLenCm: { min: 14.6, max: 21.0, rest: 17.0, stiffness: 60.0, damping: 13.0, fast: false },
};

const CONTROL_CHUNK_SEC = 1.0 / 240.0; // ~4.2 ms articulatory control resolution
/** Anatomy plate coordinate system: design units -> normalized = (d - O) / S */
export const DESIGN = { OX: 356, OY: 460, S: 460 };

/** Tissue grouping used for tremor, tap sounds and loop channels */
export const PART_IDS = [
  'lips',
  'tongueTip',
  'tongueBody',
  'tongueBack',
  'velum',
  'jaw',
  'pharynx',
  'larynx',
  'folds',
  'lungs',
];

/** What a quick tap on each organ plays */
export const PART_TAP_SOUND = {
  lips: 'kick',
  tongueTip: 'hat',
  tongueBody: 'click',
  tongueBack: 'inK',
  velum: 'snort',
  jaw: 'rim',
  pharynx: 'throat',
  larynx: 'kick808',
  folds: 'vox',
  lungs: 'breath',
};

function rotAbout(px, py, cx, cy, ang) {
  const dx = px - cx;
  const dy = py - cy;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}

export class VocalTractModel {
  constructor() {
    this.time = 0.0;

    this.dofs = {};
    for (const [k, def] of Object.entries(DOF_DEFS)) {
      this.dofs[k] = {
        value: def.rest,
        vel: 0.0,
        prev: def.rest,
        rest: def.rest,
        min: def.min,
        max: def.max,
        baseStiffness: def.stiffness,
        baseDamping: def.damping,
        stiffness: def.stiffness,
        damping: def.damping,
        fast: def.fast,
      };
    }

    // Auto-Beat driver
    this.activePatternIndex = 0;
    this.driverPlaying = false;
    this.driverTime = 0.0;
    this.synthEngine = null;
    this.lastDriverResult = null;

    // One-shot articulatory gestures from taps & BeatPad pads
    this.oneShots = [];
    this.recentShots = []; // {id, age} for visuals & labels

    // Shift-drag gesture loops per organ
    this.partLoops = new Map();

    // Active pointer grabs: Map<pointerId, GrabState>
    this.activeGrabs = new Map();
    this.hoveredPart = null;

    // Emergent tremor / flutter when poked or scrubbed fast
    this.tremor = {
      ampLips: 0.0,
      ampTongue: 0.0,
      ampVoice: 0.0,
      ampBreath: 0.0,
      phaseA: 0.0,
      phaseB: 1.7,
      ripples: [],
    };

    this._humActiveNow = false;
    this._paramFrames = [];
    this._configDirty = true;

    // Score player (typed beats, sequencer, MIDI, lessons, transcriptions)
    this.scorePattern = null;
    this.scoreLoop = true;
    this.scoreTime = 0.0;
    this.onScoreEnd = null;
    this.onScoreLoop = null;
    this.lastScoreResult = null;

    // Slow motion / step-through
    this.timeScale = 1.0;
    this.inspect = null; // {sound, lt, opts}

    // Comparative anatomy
    this.performerOverrideId = null;
    this.abCompare = null; // {a, b, current}

    // Externally driven voice (mic mirror, MIDI hum)
    this.externalVoice = null; // {midi, mode, wah}

    // X-ray layers
    this.overlays = { airflow: true, pressure: true, muscles: false, phonetics: true };
    this.activeSound = null; // {id, lt}
    this.pressureHistory = [];

    // Hooks for looper / UI
    this.onSoundTriggered = null;

    this.layout = { width: 1280, height: 800, cx: 640, cy: 410, scale: 260 };
    this.landmarks = {};
    this.applyPerformer(this.currentPerformer, true);
    this.updateLandmarks();
  }

  get currentPattern() {
    return PATTERN_PRESETS[this.activePatternIndex];
  }

  // Backwards-friendly alias used by shared UI code
  get currentSpecies() {
    return this.currentPattern;
  }

  get currentPerformer() {
    if (this.performerOverrideId && PERFORMERS[this.performerOverrideId]) return PERFORMERS[this.performerOverrideId];
    if (this.scorePattern && PERFORMERS[this.scorePattern.performer]) return PERFORMERS[this.scorePattern.performer];
    return PERFORMERS[this.currentPattern.performer] || PERFORMERS.tenor;
  }

  setPerformerOverride(id) {
    this.performerOverrideId = id && PERFORMERS[id] ? id : null;
    this.applyPerformer(this.currentPerformer, false);
  }

  /** Plays any score built with makePattern(). loop=false stops at the end and calls onEnd. */
  playScore(pattern, { loop = true, onEnd = null, onLoop = null } = {}) {
    this.driverPlaying = false;
    this.inspect = null;
    this.scorePattern = pattern;
    this.scoreLoop = loop;
    this.scoreTime = 0.0;
    this.onScoreEnd = onEnd;
    this.onScoreLoop = onLoop;
    this.applyPerformer(this.currentPerformer, false);
  }

  stopScore() {
    const cb = this.onScoreEnd;
    this.scorePattern = null;
    this.onScoreEnd = null;
    this.onScoreLoop = null;
    this.lastScoreResult = null;
    this.applyPerformer(this.currentPerformer, false);
    if (cb) cb();
  }

  setTimeScale(s) {
    this.timeScale = clamp(s, 0, 1);
  }

  /** Freeze the anatomy at a given moment of a gesture (scrubber); null to leave */
  setInspect(sound, lt, opts = {}) {
    this.inspect = sound ? { sound, lt, opts } : null;
  }

  /** Seconds since release of the most recent one-shot of `soundId` (null if none playing) */
  getShotProgress(soundId) {
    for (let i = this.oneShots.length - 1; i >= 0; i--) {
      if (this.oneShots[i].id === soundId) return this.time - this.oneShots[i].release;
    }
    return null;
  }

  applyPerformer(perf, snapImmediate = false) {
    this.dofs.tractLenCm.rest = perf.tractLenCm;
    const speed = perf.speedScale || 1.0;
    for (const d of Object.values(this.dofs)) {
      d.stiffness = d.baseStiffness * (d.fast ? speed : 1.0);
      d.damping = d.baseDamping * (d.fast ? Math.sqrt(speed) : 1.0);
      if (snapImmediate) {
        d.value = d.rest;
        d.prev = d.rest;
        d.vel = 0.0;
      }
    }
    this._configDirty = true;
  }

  selectPattern(index, forcePlay = undefined) {
    if (this.scorePattern) this.stopScore();
    if (index === this.activePatternIndex && this.driverPlaying && forcePlay === false) {
      this.driverPlaying = false;
      return;
    }
    this.activePatternIndex = clamp(index, 0, PATTERN_PRESETS.length - 1);
    const pat = this.currentPattern;
    const shouldPlay = forcePlay !== undefined ? Boolean(forcePlay) : pat.autoPlayOnSelect !== false;
    this.applyPerformer(this.currentPerformer, false);
    this.driverPlaying = shouldPlay;
    if (shouldPlay) this.driverTime = 0.0;
    if (this.onLayoutChange) this.onLayoutChange();
    this.updateLandmarks();
  }

  toggleDriver() {
    this.driverPlaying = !this.driverPlaying;
    if (this.driverPlaying) this.driverTime = 0.0;
  }

  cyclePattern(delta) {
    const count = PATTERN_PRESETS.length;
    this.selectPattern((((this.activePatternIndex + delta) % count) + count) % count);
  }

  /** Schedules a one-shot beatbox gesture; the release lands `pre` seconds from now */
  triggerSound(soundId, opts = {}) {
    const def = SOUNDS[soundId];
    if (!def) return;
    this.oneShots.push({ id: soundId, release: this.time + def.pre + 0.003, opts });
    if (this.oneShots.length > 16) this.oneShots.shift();
    if (this.onSoundTriggered && !opts.silentHook) this.onSoundTriggered(soundId, def.pre, opts);
    this.recentShots.push({ id: soundId, age: -def.pre });
    if (this.recentShots.length > 12) this.recentShots.shift();
  }

  /** Visual ripple + tremor kick when a tissue is touched */
  triggerTissuePoke(partId, nx, ny, strength = 0.65) {
    const s = clamp(strength, 0.15, 1.5);
    const w = this.tremor;
    w.ripples.push({ partId, nx, ny, age: 0.0, strength: s });
    if (w.ripples.length > 12) w.ripples.shift();
    if (partId === 'lips' || partId === 'jaw') w.ampLips = clamp(w.ampLips + 0.5 * s, 0, 1.3);
    if (partId.startsWith('tongue')) w.ampTongue = clamp(w.ampTongue + 0.5 * s, 0, 1.3);
    if (partId === 'folds' || partId === 'larynx' || partId === 'pharynx') {
      w.ampVoice = clamp(w.ampVoice + 0.5 * s, 0, 1.3);
    }
    if (partId === 'lungs') w.ampBreath = clamp(w.ampBreath + 0.55 * s, 0, 1.3);
  }

  clearAllLoops() {
    this.partLoops.clear();
  }

  startLoopRecording(partId) {
    this.partLoops.set(partId, { recording: true, active: false, samples: [], duration: 0, cursor: 0 });
  }

  finishLoopRecording(partId) {
    const loop = this.partLoops.get(partId);
    if (!loop || !loop.recording) return;
    loop.recording = false;
    if (loop.samples.length >= 12 && loop.duration >= 0.3) {
      loop.active = true;
      loop.cursor = 0;
    } else {
      this.partLoops.delete(partId);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Simulation
  // ------------------------------------------------------------------------------------------
  step(dt, audioTelemetry) {
    const frameDt = clamp(dt, 0.001, 0.05);
    let remaining = frameDt;
    while (remaining > 1e-6) {
      const chunk = Math.min(CONTROL_CHUNK_SEC, remaining);
      remaining -= chunk;
      // Slow motion: articulators & scores advance by chunk*timeScale, audio frames keep real duration
      this._stepChunk(chunk * this.timeScale, chunk);
    }

    const t = audioTelemetry || {};
    this.pressureHistory.push({
      p0: t.p0 || 0,
      p1: t.p1 || 0,
      p2: t.p2 || 0,
      pl: this.dofs.pLung.value,
      rms: t.rmsOut || 0,
    });
    if (this.pressureHistory.length > 240) this.pressureHistory.shift();

    for (const r of this.recentShots) r.age += frameDt;
    this.recentShots = this.recentShots.filter((r) => r.age < 0.6);
    const ripples = this.tremor.ripples;
    for (let i = ripples.length - 1; i >= 0; i--) {
      ripples[i].age += frameDt;
      if (ripples[i].age > 0.78) ripples.splice(i, 1);
    }

    if (this.synthEngine) this.synthEngine.syncFrame();
    this.updateLandmarks(audioTelemetry);
  }

  _stepChunk(dt, realDt = dt) {
    this.time += dt;
    const perf = this.currentPerformer;
    const pat = this.currentPattern;
    this.activeSound = null;

    // 1. Baseline posture: inspector freeze, score, autonomous beat pattern, or quiet breathing at rest
    let targets;
    this._humActiveNow = false;
    if (this.inspect && SOUNDS[this.inspect.sound]) {
      const def = SOUNDS[this.inspect.sound];
      targets = readyPosture(perf);
      const c = { perf, punch: 0.7, decay: 0.4, grit: 0.0, breath: 0.9, breathScale: 1.0, ...this.inspect.opts };
      def.apply(this.inspect.lt, targets, c);
      this.activeSound = { id: this.inspect.sound, lt: this.inspect.lt };
    } else if (this.scorePattern) {
      const sp = this.scorePattern;
      const prevT = this.scoreTime;
      this.scoreTime += dt;
      if (!this.scoreLoop && this.scoreTime > sp.cycleDuration + 0.15) {
        this.stopScore();
        targets = readyPosture(perf);
      } else {
        if (this.scoreLoop && Math.floor(this.scoreTime / sp.cycleDuration) > Math.floor(prevT / sp.cycleDuration)) {
          this._onCycleWrap();
          if (this.onScoreLoop) this.onScoreLoop();
        }
        const ctx = this.synthEngine && pat.isBeatPad ? this.synthEngine.getShotContext(perf) : { perf };
        const res = sp.evaluate(this.scoreLoop ? this.scoreTime : Math.min(this.scoreTime, sp.cycleDuration + 0.1), ctx);
        targets = res.targets;
        this._humActiveNow = res.humActive;
        this.lastScoreResult = res;
        if (res.activeSound) this.activeSound = res.activeSound;
      }
    } else if (this.driverPlaying) {
      const cyc = pat.cycleDuration;
      if (Math.floor((this.driverTime + dt) / cyc) > Math.floor(this.driverTime / cyc)) this._onCycleWrap();
      this.driverTime += dt;
      const ctx = this.synthEngine && pat.isBeatPad ? this.synthEngine.getPatternContext(perf) : { perf };
      const res = pat.evaluate(this.driverTime, ctx);
      targets = res.targets;
      this._humActiveNow = res.humActive;
      this.lastDriverResult = res;
      if (res.activeSound) this.activeSound = res.activeSound;
    } else {
      this.lastDriverResult = null;
      targets = {};
      for (const [k, d] of Object.entries(this.dofs)) targets[k] = d.rest;
      const breathHz = 0.24;
      const s = Math.sin(this.time * 2.0 * Math.PI * breathHz);
      targets.pLung = 0.05 + 0.12 * s;
      targets.foldGap = 0.62 + 0.12 * Math.max(0, -s);
    }

    // 2. BeatPad live layer (hum keys, macros)
    let synthVoice = false;
    if (this.synthEngine) {
      const res = this.synthEngine.stepAndApplyTargets(dt, targets, perf);
      synthVoice = Boolean(res?.activeVoicePlay);
      if (res?.humActive) this._humActiveNow = true;
    }

    // 2b. External voice (mic mirror hum / MIDI keyboard)
    if (this.externalVoice && Number.isFinite(this.externalVoice.midi)) {
      const ev = this.externalVoice;
      ev.lt = (ev.lt || 0) + dt;
      applyVoiceLayer(ev.mode || 'hum', ev.lt, Infinity, targets, {
        perf,
        midi: ev.midi,
        wah: ev.wah ?? 0.0,
        grit: ev.grit ?? 0.0,
        punch: 0.6,
        breath: 0.9,
      });
      synthVoice = true;
      if ((ev.mode || 'hum') === 'hum') this._humActiveNow = true;
    }

    // 3. One-shot gestures (taps & pads)
    const shotCtxBase = this.synthEngine && pat.isBeatPad
      ? this.synthEngine.getShotContext(perf)
      : { perf, punch: pat.punch ?? 0.65, decay: pat.decay ?? 0.4, grit: pat.grit ?? 0.0, breath: 0.9 };
    let shotActive = false;
    for (let i = this.oneShots.length - 1; i >= 0; i--) {
      const sh = this.oneShots[i];
      const def = SOUNDS[sh.id];
      const c = { ...shotCtxBase, ...sh.opts, hum: this._humActiveNow };
      const lt = this.time - sh.release;
      if (lt > def.len(c) + 0.08) {
        this.oneShots.splice(i, 1);
      }
    }
    for (const sh of this.oneShots) {
      const def = SOUNDS[sh.id];
      const c = { ...shotCtxBase, ...sh.opts, hum: this._humActiveNow };
      const lt = this.time - sh.release;
      if (lt >= -def.pre - 0.003) {
        def.apply(lt, targets, c);
        shotActive = true;
        this.activeSound = { id: sh.id, lt };
      }
    }

    // 4. Shift-drag organ loops
    for (const loop of this.partLoops.values()) {
      if (loop.recording) continue;
      if (!loop.active || loop.samples.length < 2) continue;
      loop.cursor = (loop.cursor + dt) % loop.duration;
      const idxApprox = (loop.cursor / loop.duration) * (loop.samples.length - 1);
      const i0 = Math.floor(idxApprox);
      const i1 = Math.min(i0 + 1, loop.samples.length - 1);
      const frac = idxApprox - i0;
      const s0 = loop.samples[i0].targets;
      const s1 = loop.samples[i1].targets;
      for (const k of Object.keys(s0)) {
        targets[k] = lerp(s0[k], s1[k] ?? s0[k], frac);
      }
    }
    const anyLoopActive = Array.from(this.partLoops.values()).some((l) => l.active);

    // 5. Live tactile grabs (multi-touch)
    const held = new Set();
    const grabbed = new Set();
    let maxIntensity = 0.0;
    for (const grab of this.activeGrabs.values()) {
      if (grab.armed) continue; // still a tap — the tap gesture is playing
      grabbed.add(grab.partId);
      for (const [k, v] of Object.entries(grab.dofTargets)) {
        targets[k] = v;
        held.add(k);
      }
      maxIntensity = Math.max(maxIntensity, grab.intensity || 0.6);

      if (grab.pointerSpeed > 0.7) {
        const boost = clamp((grab.pointerSpeed - 0.7) * 0.07, 0, 0.35);
        const w = this.tremor;
        if (grab.partId === 'lips' || grab.partId === 'jaw') w.ampLips = clamp(w.ampLips + boost, 0, 1.3);
        if (grab.partId.startsWith('tongue')) w.ampTongue = clamp(w.ampTongue + boost, 0, 1.3);
        if (grab.partId === 'folds' || grab.partId === 'larynx') w.ampVoice = clamp(w.ampVoice + boost, 0, 1.3);
        if (grab.partId === 'lungs') w.ampBreath = clamp(w.ampBreath + boost, 0, 1.3);
      }

      const loop = this.partLoops.get(grab.partId);
      if (loop && loop.recording) {
        loop.duration += dt;
        loop.samples.push({ t: loop.duration, targets: { ...grab.dofTargets } });
        if (loop.duration > 7.5) this.finishLoopRecording(grab.partId);
      }
    }

    // 6. Physiological reflexes so manual sculpting always makes sound
    const autonomous = this.driverPlaying || synthVoice || shotActive;
    const setIfFree = (k, v) => {
      if (!held.has(k)) targets[k] = v;
    };
    if (grabbed.size > 0 && !autonomous) {
      const articulatorGrab = Array.from(grabbed).some((p) => p !== 'lungs');
      if (articulatorGrab && !grabbed.has('lungs') && !grabbed.has('larynx')) {
        setIfFree('pLung', Math.max(targets.pLung, 0.75 + 0.6 * maxIntensity));
      }
      if (grabbed.has('lips') || grabbed.has('tongueTip') || grabbed.has('tongueBack') || grabbed.has('tongueBody')) {
        setIfFree('velum', 0.0);
      }
      if ((grabbed.has('tongueTip') || grabbed.has('tongueBack') || grabbed.has('tongueBody')) && !grabbed.has('lips')) {
        setIfFree('lipAp', Math.max(targets.lipAp, 3.0));
        setIfFree('jaw', Math.max(targets.jaw, 0.14));
      }
      const voicing = grabbed.has('folds') || grabbed.has('pharynx') || grabbed.has('jaw') || grabbed.has('velum');
      if (voicing) {
        setIfFree('foldGap', 0.05);
        if (!grabbed.has('lungs')) setIfFree('pLung', Math.max(targets.pLung, 0.9));
        if (!grabbed.has('lips') && !grabbed.has('velum')) {
          setIfFree('lipAp', Math.max(targets.lipAp, grabbed.has('jaw') ? 2.0 : 6.0));
          setIfFree('jaw', Math.max(targets.jaw, 0.2));
        }
        if (grabbed.has('velum') && !grabbed.has('lips')) setIfFree('lipAp', 1.2);
      }
      if (grabbed.has('larynx') && !grabbed.has('folds')) {
        setIfFree('foldGap', -0.26);
        setIfFree('velum', 0.0);
      }
      if (grabbed.has('lungs') && grabbed.size === 1) {
        setIfFree('lipAp', Math.max(targets.lipAp, 3.0));
        setIfFree('jaw', Math.max(targets.jaw, 0.12));
      }
    }
    if (anyLoopActive && !this.driverPlaying && !synthVoice) {
      if (!held.has('pLung') && !this.partLoops.has('lungs')) targets.pLung = Math.max(targets.pLung, 0.8);
    }

    // 7. Decay tremor flutter
    const w = this.tremor;
    const decay = Math.exp(-dt * 4.4);
    w.ampLips *= decay;
    w.ampTongue *= decay;
    w.ampVoice *= decay;
    w.ampBreath *= decay;
    const hz = (perf.tremorHz || 6.5) * 2.6;
    w.phaseA += dt * 2.0 * Math.PI * hz;
    w.phaseB += dt * 2.0 * Math.PI * hz * 1.17;

    // 8. Integrate viscoelastic springs (critical damping under autonomous control for crisp attacks)
    const fastDrive = this.driverPlaying || Boolean(this.scorePattern) || synthVoice || shotActive;
    const snap = Boolean(this.inspect);
    const speed = perf.speedScale || 1.0;
    const omegaFast = 270.0 * Math.sqrt(speed);
    const omegaSlow = 125.0;
    const nSub = Math.max(4, Math.ceil(dt / 0.00025));
    const subDt = dt / nSub;
    for (const [k, d] of Object.entries(this.dofs)) {
      d.prev = d.value;
      let kSpring = d.stiffness;
      let cDamp = d.damping;
      if (held.has(k)) {
        kSpring = d.stiffness * 5.2;
        cDamp = d.damping * 2.35;
      } else if (fastDrive) {
        const omega = d.fast ? omegaFast : omegaSlow;
        kSpring = omega * omega;
        cDamp = 2.0 * omega;
      }
      const tgt = clamp(targets[k] ?? d.rest, d.min, d.max);
      if (snap && !held.has(k)) {
        // Inspector: pose exactly at the scrubbed instant
        d.value = tgt;
        d.vel = 0.0;
        continue;
      }
      if (dt <= 0) continue;
      for (let s = 0; s < nSub; s++) {
        const force = kSpring * (tgt - d.value) - cDamp * d.vel;
        d.vel += force * subDt;
        d.value = clamp(d.value + d.vel * subDt, d.min, d.max);
      }
    }

    // 9. Stream this control chunk to the audio worklet
    this._paramFrames.push({ dur: realDt, vec: this.getParamVector() });
    if (this._paramFrames.length > 96) this._paramFrames.splice(0, this._paramFrames.length - 96);
  }

  /** A/B anatomy comparison flips performer on every loop of the beat */
  _onCycleWrap() {
    if (!this.abCompare) return;
    const ab = this.abCompare;
    ab.current = ab.current === ab.a ? ab.b : ab.a;
    this.performerOverrideId = ab.current;
    this.applyPerformer(this.currentPerformer, false);
  }

  setABCompare(a, b) {
    if (!a || !b) {
      this.abCompare = null;
      return;
    }
    this.abCompare = { a, b, current: a };
    this.setPerformerOverride(a);
  }

  drainParamFrames() {
    const out = this._paramFrames;
    this._paramFrames = [];
    return out;
  }

  consumeConfigDirty() {
    const dirty = this._configDirty;
    this._configDirty = false;
    return dirty;
  }

  /** Effective (jaw-coupled, tremor-perturbed) articulator values sent to the physical model */
  getAudioParams() {
    const d = this.dofs;
    const w = this.tremor;
    const flA = Math.sin(w.phaseA);
    const flB = Math.sin(w.phaseB);
    const jaw = d.jaw.value;
    const lipAp = d.lipAp.value + 0.7 * w.ampLips * flA;
    const tip = d.tongueTip.value + 0.7 * w.ampTongue * flB;
    const back = d.tongueBack.value + 0.6 * w.ampTongue * flA;
    return {
      pLung: clamp(d.pLung.value + 0.25 * w.ampBreath * flB, -1.8, 2.8),
      foldGap: d.foldGap.value,
      foldTension: clamp(d.foldTension.value + 0.07 * w.ampVoice * flA, -1.1, 1.9),
      falseFold: d.falseFold.value,
      larynxY: d.larynxY.value,
      velum: d.velum.value,
      jaw,
      lipAp: Math.max(lipAp, (jaw - 0.6) * 25.0),
      lipTension: d.lipTension.value,
      lipProtrude: d.lipProtrude.value,
      tongueTip: tip + Math.max(0.0, jaw - 0.5) * 14.0,
      tongueBody: d.tongueBody.value,
      tongueFront: d.tongueFront.value,
      tongueBack: back + Math.max(0.0, jaw - 0.7) * 8.0,
      pharynxWidth: d.pharynxWidth.value,
      tractLenCm: d.tractLenCm.value,
    };
  }

  getParamVector() {
    const p = this.getAudioParams();
    const vec = new Float32Array(DOF_KEYS.length);
    for (let i = 0; i < DOF_KEYS.length; i++) vec[i] = p[DOF_KEYS[i]];
    return vec;
  }

  getAudioConfig() {
    const perf = this.currentPerformer;
    return {
      f0Base: perf.f0Base,
      lipF0: perf.lipF0,
      glotAmp: perf.glotAmp,
      voiceGain: perf.voiceGain,
      noiseGain: perf.noiseGain,
      nasalGain: perf.nasalGain,
      lipWidthMm: perf.lipWidthMm,
    };
  }

  // ------------------------------------------------------------------------------------------
  // Layout: the shell gives us a free "stage" rectangle (between the sound card, the pads panel,
  // the header and the dock); the anatomy and its pill labels are fitted inside it.
  // ------------------------------------------------------------------------------------------
  setViewport(width, height, stage = null, uiScale = 1) {
    const st = stage || { x: 0, y: 0, w: width, h: height };
    const isPortrait = width < 900 || height > width * 1.05;
    const withLabels = !isPortrait && st.w >= 700 * uiScale;
    const labelRoom = withLabels ? 380 * uiScale : 16;
    // Figure spans design x 100..666 (incl. glottis inset) and y 30..900 -> norm 1.23 x 1.89
    const scale = Math.max(140, Math.min((st.w - labelRoom) / 1.24, (st.h - 12) / 1.89));
    const cx = st.x + st.w * 0.5 - 0.06 * scale;
    const cy = st.y + st.h * 0.5 - (5 / DESIGN.S) * scale;
    Object.assign(this.layout, {
      width,
      height,
      stage: st,
      isPortrait,
      withLabels,
      uiScale,
      scale,
      cx,
      cy,
    });
    this.updateLandmarks();
  }

  toScreen(nx, ny) {
    return { x: this.layout.cx + nx * this.layout.scale, y: this.layout.cy + ny * this.layout.scale };
  }

  toNorm(x, y) {
    return { nx: (x - this.layout.cx) / this.layout.scale, ny: (y - this.layout.cy) / this.layout.scale };
  }

  /** Screen px -> anatomy design coordinates */
  toDesign(x, y) {
    const n = this.toNorm(x, y);
    return { x: n.nx * DESIGN.S + DESIGN.OX, y: n.ny * DESIGN.S + DESIGN.OY };
  }

  /**
   * Live midsagittal geometry in DESIGN coordinates (the realistic anatomy plate's own units,
   * head facing right). Every aperture is drawn from the same effective value the acoustic model
   * hears, so what you see is what you get.
   */
  updateLandmarks(telem = null) {
    const p = this.getAudioParams();
    const jaw = clamp(p.jaw, 0, 1);
    const jawAng = 0.32 * jaw;
    const pivot = { x: 372, y: 300 };
    const R = (x, y, k = 1.0) => rotAbout(x, y, pivot.x, pivot.y, jawAng * k);
    const lar = -22 * clamp(p.larynxY, -1.1, 1.1) + 6 * (p.tractLenCm - 17.0);
    const pw = p.pharynxWidth;
    const MM_L = 3.0;
    const MM_T = 2.4;

    const wallX = (y) => {
      let x;
      if (y < 300) x = 326;
      else if (y < 330) x = lerp(326, 322, (y - 300) / 30);
      else if (y < 450) x = lerp(322, 318, (y - 330) / 120);
      else x = lerp(318, 324, clamp((y - 450) / 80, 0, 1));
      return x - 7 * (pw - 1.0);
    };
    const palate = [
      { x: 494, y: 318 },
      { x: 470, y: 320 },
      { x: 440, y: 318 },
      { x: 410, y: 318 },
      { x: 382, y: 319 },
    ];
    const palY = (x) => {
      for (let i = 0; i < palate.length - 1; i++) {
        const a = palate[i];
        const b = palate[i + 1];
        if (x <= a.x && x >= b.x) return lerp(a.y, b.y, (a.x - x) / (a.x - b.x));
      }
      return x > palate[0].x ? palate[0].y : palate[palate.length - 1].y;
    };

    // Soft palate
    const velOpen = clamp(p.velum, 0, 1);
    const velBase = { x: 382, y: 312 };
    const velTip = { x: lerp(wallX(332) + 6, 352, velOpen), y: lerp(332, 364, velOpen) };
    const velMid = { x: lerp(velBase.x, velTip.x, 0.5) + 2, y: lerp(velBase.y, velTip.y, 0.5) + lerp(6, 10, velOpen) };
    const velUnderY = (x) => {
      const u = clamp((velBase.x - x) / Math.max(1, velBase.x - velTip.x), 0, 1);
      return lerp(velBase.y + 8, velTip.y + 6, u);
    };

    // Lips
    const pr = p.lipProtrude;
    const lipOpen = Math.max(0, p.lipAp) * MM_L;
    const lipPress = clamp(-p.lipAp / 3.0, 0, 1);
    const stomX = 512 + 8 * pr;
    const upperLipInner = { x: stomX, y: 331 - 0.3 * lipOpen };
    const lowerBase = R(512, 333, 0.9);
    const lowerLipInner = { x: lerp(lowerBase.x, stomX, 0.7), y: upperLipInner.y + lipOpen + 2 };
    const lowerLipDy = lowerLipInner.y - lowerBase.y;

    // Teeth
    const upperTooth = { root: { x: 492, y: 302 }, tip: { x: 507, y: 340 } };
    const lowerTooth = { root: R(493, 374), tip: R(505, 340) };

    // Tongue
    const front = p.tongueFront;
    const tipAp = Math.max(0, p.tongueTip);
    const backAp = Math.max(0, p.tongueBack);
    const bodyApMm = 3.0 + (1.0 - p.tongueBody) * 8.5 + jaw * 7.0;
    const tipPt = { x: 492 + 4 * front, y: 321 + tipAp * MM_T };
    const bodyX = 440 + 16 * front;
    const bodyPt = { x: bodyX, y: palY(bodyX) + 2 + bodyApMm * MM_T * 0.9 };
    const bladeX = lerp(bodyPt.x, tipPt.x, 0.55);
    const bladePt = { x: bladeX, y: Math.max(palY(bladeX) + 3, lerp(bodyPt.y, tipPt.y, 0.55) + 3) };
    const backX = 372 + 10 * front;
    const backPt = { x: backX, y: velUnderY(backX) + 3 + backAp * MM_T };
    const rootPt = { x: 346 + 14 * (pw - 1) - 4 * Math.min(0, front), y: 392 + lar * 0.3 };
    const rootLow = { x: rootPt.x + 4, y: 428 + lar * 0.7 };
    const underTip = { x: tipPt.x - 14, y: tipPt.y + 20 };
    const floorFront = R(474, 394, 0.85);
    const floorMid = R(430, 420, 0.7);
    const hyoid = { x: 386, y: 446 + lar * 0.8 };

    // Larynx & below
    const glottisY = 491 + lar;
    const epiglottisTip = { x: 340, y: 406 + lar * 0.6 };

    // Lungs
    const pL = p.pLung;
    const infl = clamp(1.0 + (0.1 * Math.max(0, -pL)) / 1.6 - (0.07 * Math.max(0, pL)) / 2.6, 0.9, 1.12);
    // Lateral-view lung (both lungs overlap in a median section): posterior & anterior halves
    const lungLd = { x: 262, y: 792, rx: 74 * infl, ry: 124 * infl };
    const lungRd = { x: 392, y: 792, rx: 78 * infl, ry: 124 * infl };
    const insetD = { x: 612, y: 560, r: 54 };

    const chin = R(504, 404);
    const vibLips = telem ? clamp((telem.ampLip || 0) * 3.5, 0, 3.5) : 0;

    const d = {
      jaw,
      jawAng,
      pivot,
      R,
      lar,
      pw,
      wallX,
      palate,
      palY,
      velOpen,
      velBase,
      velTip,
      velMid,
      pr,
      lipOpen,
      lipPress,
      stomX,
      upperLipInner,
      lowerLipInner,
      lowerLipDy,
      upperTooth,
      lowerTooth,
      tipPt,
      bladePt,
      bodyPt,
      backPt,
      rootPt,
      rootLow,
      underTip,
      floorFront,
      floorMid,
      hyoid,
      glottisY,
      epiglottisTip,
      lungL: lungLd,
      lungR: lungRd,
      infl,
      inset: insetD,
      chin,
      vibLips,
      falseFold: p.falseFold,
      foldGap: p.foldGap,
    };

    const Nn = (q) => ({ x: (q.x - DESIGN.OX) / DESIGN.S, y: (q.y - DESIGN.OY) / DESIGN.S });
    const Ne = (e) => ({ ...Nn(e), rx: e.rx / DESIGN.S, ry: e.ry / DESIGN.S });
    this.landmarks = {
      d,
      inset: { ...Nn(insetD), r: insetD.r / DESIGN.S },
      lungL: Ne(lungLd),
      lungR: Ne(lungRd),
      diaphragmY: (950 - DESIGN.OY) / DESIGN.S,
      falseFold: p.falseFold,
      foldGap: p.foldGap,
    };
    const anchorsD = {
      lips: { x: stomX + 10, y: 0.5 * (upperLipInner.y + lowerLipInner.y) },
      tongueTip: { x: tipPt.x - 4, y: tipPt.y + 6 },
      tongueBody: { x: bodyPt.x, y: bodyPt.y + 14 },
      tongueBack: { x: backPt.x, y: backPt.y + 12 },
      velum: { x: velMid.x, y: velMid.y - 2 },
      jaw: chin,
      pharynx: { x: wallX(380) + 12, y: 380 },
      larynx: { x: 402, y: 488 + lar },
      folds: { x: insetD.x - insetD.r * 0.7, y: insetD.y - insetD.r * 0.7 },
      lungs: { x: 418, y: 772 },
    };
    this._anchors = {};
    for (const [k, v] of Object.entries(anchorsD)) {
      const n = Nn(v);
      this._anchors[k] = { nx: n.x, ny: n.y };
    }
    this._anchorsD = anchorsD;
  }

  getPartAnchorNorm(partId) {
    return (this._anchors && this._anchors[partId]) || { nx: 0, ny: 0 };
  }

  getPartAnchorDesign(partId) {
    return (this._anchorsD && this._anchorsD[partId]) || { x: DESIGN.OX, y: DESIGN.OY };
  }
}

export { smoothstep };
