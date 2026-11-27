/**
 * @fileoverview Physical Human Beatbox Voice Model (AudioWorkletProcessor)
 *
 * Every sound emerges from articulator motion — there are no samples:
 *  - Kelly–Lochbaum flow-wave vocal tract (40 sections, 96 kHz internal) with a 3-port velopharyngeal
 *    junction into a 26-section nasal tract, plus a fractional-delay pharyngeal extension so tract
 *    length follows performer anatomy, larynx height and lip protrusion.
 *  - Quasi-static aerodynamics: three compliant cavities (pharynx / mid-oral pocket / front oral)
 *    separated by glottal, velar, alveolar and labial orifices, solved with an unconditionally stable
 *    implicit Bernoulli network every internal step. Cavity volume changes from larynx raising
 *    (glottalic ejectives: kicks, hats), tongue-body pumping (velaric clicks & humming-mode
 *    percussion) and jaw motion build and release real intra-oral pressure.
 *  - Reynolds-gated turbulence at each constriction (place-filtered: labial, alveolar sibilant,
 *    velar rasp, glottal aspiration, nasal snort), injected downstream for egressive and upstream for
 *    ingressive (inward) airflow, plus monopole bursts from abrupt orifice-flow changes.
 *  - Vocal folds and lips as Hopf limit-cycle oscillators driven by their transmural pressure:
 *    phonation threshold pressure, onset/offset dynamics, false-fold period doubling (growl), lip-roll
 *    self-oscillation and the post-release lip "boom" that gives a kick drum its body.
 *  - Parameters arrive as ~4 ms articulatory frames and are played back through a jitter buffer so
 *    beat timing is independent of display frame rate.
 */

const C_SOUND = 350.0; // m/s
const RHO = 1.14; // kg/m^3
const RHO_C2 = RHO * C_SOUND * C_SOUND;
const SQRT_2_RHO = Math.sqrt(2.0 / RHO);
const NU_AIR = 1.5e-5; // kinematic viscosity, m^2/s
const STEPS = 2; // internal steps per output sample

const N = 40; // oral tract sections (glottis -> lips)
const NOSE_N = 26;
const NOSE_START = 15;
const IDX_BACK = 19;
const IDX_TIP = 31;
const IDX_TEETH = 35;
const IDX_LIP0 = 37;

const GLOT_REFL = 0.75;
const LIP_REFL = -0.85;
const NOSE_REFL = -0.85;
const FADE = 0.9993;

const LARYNX_VOL = 1.4e-6; // m^3 per unit larynx travel (piston)
const TONGUE_VOL = 0.28e-6; // m^3 per unit tongue-body travel (velaric pump)
const JAW_VOL = 2.0e-6; // m^3 per unit jaw opening

// Dynamic param vector order — must match DOF_KEYS in beatbox-patterns.js
const P_LUNG = 0;
const P_FOLDGAP = 1;
const P_FOLDTEN = 2;
const P_FALSEFOLD = 3;
const P_LARYNX = 4;
const P_VELUM = 5;
const P_JAW = 6;
const P_LIPAP = 7;
const P_LIPTEN = 8;
const P_LIPPRO = 9;
const P_TIP = 10;
const P_BODY = 11;
const P_FRONT = 12;
const P_BACK = 13;
const P_PHARYNX = 14;
const P_TRACTLEN = 15;
const NP = 16;

const DEFAULT_VEC = [0.1, 0.62, 0.0, 0.0, 0.0, 0.85, 0.06, -0.4, 0.3, 0.0, 5.0, 0.15, 0.0, 7.0, 1.0, 17.0];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

/** aperture (mm) x width (mm) -> area (cm^2) */
function apArea(mm, widthMm) {
  return mm > 0.0 ? (mm * widthMm) / 100.0 : 0.0;
}

/** Chamberlin state-variable filter */
class SVF {
  constructor(fc, q, fs) {
    this.low = 0.0;
    this.band = 0.0;
    this.set(fc, q, fs);
  }
  set(fc, q, fs) {
    this.f = 2.0 * Math.sin((Math.PI * Math.min(fc, fs * 0.2)) / fs);
    this.q = 1.0 / q;
  }
  run(x) {
    this.low += this.f * this.band;
    const high = x - this.low - this.q * this.band;
    this.band += this.f * high;
    this.high = high;
    return this.band;
  }
}

class FracDelay {
  constructor(size = 64) {
    this.buf = new Float64Array(size);
    this.mask = size - 1;
    this.w = 0;
  }
  write(x) {
    this.w = (this.w + 1) & this.mask;
    this.buf[this.w] = x;
  }
  read(d) {
    const di = Math.floor(d);
    const fr = d - di;
    const a = this.buf[(this.w - di) & this.mask];
    const b = this.buf[(this.w - di - 1) & this.mask];
    return a + (b - a) * fr;
  }
}

class BeatboxTractProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.fs = sampleRate;
    this.fsInt = sampleRate * STEPS;
    this.dt = 1.0 / this.fsInt;
    this.sectionCm = (C_SOUND * 100.0) / this.fsInt;

    // Performer configuration
    this.cfg = {
      f0Base: 118.0,
      lipF0: 24.0,
      glotAmp: 0.2,
      voiceGain: 1.0,
      noiseGain: 1.0,
      nasalGain: 0.85,
      lipWidthMm: 26.0,
    };

    // Articulatory frame jitter buffer
    this.queue = [];
    this.queuedDur = 0.0;
    this.segFrom = Float64Array.from(DEFAULT_VEC);
    this.segTo = Float64Array.from(DEFAULT_VEC);
    this.p = Float64Array.from(DEFAULT_VEC);
    this.prevP = Float64Array.from(DEFAULT_VEC);
    this.segPos = 0.0;
    this.segDur = 0.01;
    this.starving = true;

    // Oral tract (flow waves)
    this.R = new Float64Array(N);
    this.L = new Float64Array(N);
    this.jR = new Float64Array(N + 1);
    this.jL = new Float64Array(N + 1);
    this.A = new Float64Array(N);
    this.refl = new Float64Array(N + 1);
    this.fade = new Float64Array(N).fill(FADE);
    for (let i = 0; i < N; i++) this.A[i] = 2.0;

    // Nasal tract
    this.nR = new Float64Array(NOSE_N);
    this.nL = new Float64Array(NOSE_N);
    this.njR = new Float64Array(NOSE_N + 1);
    this.njL = new Float64Array(NOSE_N + 1);
    this.nA = new Float64Array(NOSE_N);
    this.nRefl = new Float64Array(NOSE_N + 1);
    for (let i = 0; i < NOSE_N; i++) {
      const d = (2.0 * i) / NOSE_N;
      let diam = d < 1.0 ? 0.4 + 1.6 * d : 0.5 + 1.5 * (2.0 - d);
      diam = Math.min(diam, 1.9);
      this.nA[i] = diam * diam;
    }
    for (let i = 1; i < NOSE_N; i++) {
      const s = this.nA[i - 1] + this.nA[i];
      this.nRefl[i] = s > 1e-9 ? (this.nA[i - 1] - this.nA[i]) / s : 0.999;
    }

    this.extR = new FracDelay(64);
    this.extL = new FracDelay(64);
    this.extSteps = 0.0;

    // Aerodynamic state (Pa)
    this.P0 = 0.0;
    this.P1 = 0.0;
    this.P2 = 0.0;
    this.Ug = 0.0;
    this.Un = 0.0;
    this.Uv = 0.0;
    this.Ut = 0.0;
    this.Ul = 0.0;
    this.prevUv = 0.0;
    this.prevUt = 0.0;
    this.prevUl = 0.0;
    this.ugDC = 0.0;
    this.monoV = 0.0;
    this.monoT = 0.0;
    this.monoL = 0.0;
    this.monoV1 = 0.0;
    this.monoT1 = 0.0;
    this.monoL1 = 0.0;

    // Oscillators
    this.aG = 0.0;
    this.phiG = 0.0;
    this.cycleG = 0;
    this.muG = -1.0;
    this.f0G = 120.0;
    this.ptpG = 0.4;
    this.aL = 0.0;
    this.phiL = 0.0;
    this.muL = -1.0;
    this.fL = 30.0;
    this.ptpL = 0.4;
    this.lipKick = 0.0;
    this.prevLipStatic = 0.0;
    this.pistonLP = 0.0;

    // Derived control (per sample)
    this.Av = 0.0;
    this.At = 0.0;
    this.AlStatic = 0.0;
    this.An = 0.0;
    this.AgStatic = 0.0;
    this.c0 = 1e-5;
    this.c1 = 1e-5;
    this.c2 = 1e-5;
    this.dV0 = 0.0;
    this.dV1 = 0.0;
    this.dV2 = 0.0;
    this.bodyA = 2.0;
    this.tipA = 0.6;

    // Noise
    this.seed = 0x1234567;
    const fsI = this.fsInt;
    this.fGlot = new SVF(2200, 0.9, fsI);
    this.fVel = new SVF(1800, 1.3, fsI);
    this.fTip = new SVF(6500, 1.1, fsI);
    this.fTipHP = new SVF(3800, 0.7, fsI);
    this.fTipDark = new SVF(1900, 0.8, fsI);
    this.fLab = new SVF(1400, 0.4, fsI);
    this.fNose = new SVF(1100, 1.0, fsI);
    this.pokeEnv = { lips: 0.0, tip: 0.0, back: 0.0, glottis: 0.0, nose: 0.0 };

    // Output conditioning
    this.prevOut = 0.0;
    this.dcX = 0.0;
    this.dcY = 0.0;

    // Telemetry
    this.areaCounter = 0;
    this.telemCounter = 0;
    this.telemEvery = Math.round(this.fs / 60);
    this.acc = { v: 0.0, m: 0.0, o: 0.0, n: 0 };
    this.burst = { lips: 0.0, tip: 0.0, back: 0.0, glottis: 0.0, nose: 0.0 };
    this.burstSign = { lips: 1, tip: 1, back: 1, glottis: 1, nose: 1 };
    this.peakAL = 0.0;
    this.peakAG = 0.0;

    this.port.onmessage = (e) => this._onMessage(e.data);
    this._updateAreas();
  }

  _onMessage(msg) {
    if (!msg) return;
    if (msg.type === 'frames' && Array.isArray(msg.frames)) {
      for (const fr of msg.frames) {
        if (!fr || !fr.vec || !(fr.dur > 0)) continue;
        this.queue.push({ dur: fr.dur, vec: fr.vec });
        this.queuedDur += fr.dur;
      }
      // Recover from long stalls (hidden tab, GC): keep only the freshest ~60 ms
      if (this.queuedDur > 0.25) {
        while (this.queue.length > 1 && this.queuedDur > 0.06) {
          this.queuedDur -= this.queue.shift().dur;
        }
      }
    } else if (msg.type === 'config' && msg.config) {
      Object.assign(this.cfg, msg.config);
    } else if (msg.type === 'poke') {
      const s = clamp(msg.strength ?? 0.5, 0.0, 1.5);
      const place = msg.place || 'lips';
      if (place in this.pokeEnv) this.pokeEnv[place] = Math.max(this.pokeEnv[place], s);
      if (place === 'lips') this.lipKick += 0.5 * s;
      if (place === 'glottis') this.aG = Math.min(1.2, this.aG + 0.35 * s);
    }
  }

  _noise() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    return (x | 0) * 4.656612873077393e-10;
  }

  // ----------------------------------------------------------------------------------------
  // Parameter playback
  // ----------------------------------------------------------------------------------------
  _advanceParams() {
    const speed = this.queuedDur > 0.07 ? 1.15 : this.queuedDur > 0.045 ? 1.04 : 1.0;
    this.segPos += speed / this.fs;
    while (this.segPos >= this.segDur) {
      const canStart = this.queue.length > 0 && (!this.starving || this.queuedDur >= 0.018);
      if (!canStart) {
        this.segPos = this.segDur;
        this.starving = true;
        break;
      }
      const fr = this.queue.shift();
      this.queuedDur = Math.max(0.0, this.queuedDur - fr.dur);
      this.segFrom.set(this.segTo);
      for (let i = 0; i < NP; i++) {
        const v = fr.vec[i];
        this.segTo[i] = Number.isFinite(v) ? v : this.segFrom[i];
      }
      this.segPos -= this.segDur;
      if (this.segPos < 0.0) this.segPos = 0.0;
      this.segDur = Math.max(1e-4, fr.dur);
      this.starving = false;
    }
    const a = clamp(this.segPos / this.segDur, 0.0, 1.0);
    this.prevP.set(this.p);
    for (let i = 0; i < NP; i++) {
      this.p[i] = this.segFrom[i] + (this.segTo[i] - this.segFrom[i]) * a;
    }
  }

  // ----------------------------------------------------------------------------------------
  // Area function from articulators (cm^2)
  // ----------------------------------------------------------------------------------------
  _updateAreas() {
    const p = this.p;
    const A = this.A;
    const pw = clamp(p[P_PHARYNX], 0.5, 1.7);
    const ff = clamp(p[P_FALSEFOLD], 0.0, 1.0);
    const jaw = clamp(p[P_JAW], 0.0, 1.0);
    const front = clamp(p[P_FRONT], -1.0, 1.0);
    const protrude = clamp(p[P_LIPPRO], -0.6, 1.0);

    for (let i = 0; i <= 4; i++) {
      let a = 1.2 + 0.18 * i;
      if (i >= 1 && i <= 3) a *= 1.0 - 0.78 * ff;
      A[i] = a;
    }
    for (let i = 5; i <= 14; i++) {
      const s = (i - 5) / 9.0;
      A[i] = (1.9 + 1.9 * Math.sin(Math.min(1.0, s * 1.4) * Math.PI * 0.5)) * pw * (1.0 - 0.15 * s);
    }

    const backA = apArea(p[P_BACK], 22.0);
    const bodyApMm = 3.0 + (1.0 - clamp(p[P_BODY], -1.1, 1.1)) * 8.5 + jaw * 7.0;
    const bodyA = apArea(bodyApMm, 26.0);
    const tipA = apArea(p[P_TIP], 13.0);
    const teethA = apArea(1.2 + jaw * 16.0 + Math.max(0.0, p[P_LIPAP]) * 0.15, 30.0);
    const lipW = this.cfg.lipWidthMm * (1.0 - 0.35 * Math.max(0.0, protrude) + 0.15 * Math.max(0.0, -protrude));
    const lipA = apArea(p[P_LIPAP], lipW);
    const velA = 2.4 * pw;
    const bodyIdx = clamp(25 + Math.round(front * 2.0), 23, 27);

    const ctrl = this._ctrl || (this._ctrl = [
      [14, 0], [15, 0], [IDX_BACK, 0], [25, 0], [IDX_TIP, 0], [IDX_TEETH, 0], [IDX_LIP0, 0], [N - 1, 0],
    ]);
    ctrl[0][1] = A[14];
    ctrl[1][1] = velA;
    ctrl[2][1] = backA;
    ctrl[3][0] = bodyIdx;
    ctrl[3][1] = bodyA;
    ctrl[4][1] = tipA;
    ctrl[5][1] = teethA;
    ctrl[6][1] = lipA;
    ctrl[7][1] = lipA;
    for (let c = 0; c < ctrl.length - 1; c++) {
      const i0 = ctrl[c][0];
      const i1 = ctrl[c + 1][0];
      const a0 = ctrl[c][1];
      const a1 = ctrl[c + 1][1];
      for (let i = i0; i <= i1; i++) {
        const t = i1 > i0 ? (i - i0) / (i1 - i0) : 0.0;
        const w = 0.5 - 0.5 * Math.cos(Math.PI * t);
        A[i] = a0 + (a1 - a0) * w;
      }
    }
    // Keep exact zero at closures so reflection = 1 (complete seal)
    for (let i = 0; i < N; i++) if (A[i] < 1e-5) A[i] = 0.0;

    for (let i = 1; i < N; i++) {
      const s = A[i - 1] + A[i];
      this.refl[i] = s > 1e-7 ? (A[i - 1] - A[i]) / s : 0.999;
    }
    // Yielding soft-tissue walls + viscous boundary layer: loss grows as the lumen narrows
    // (perimeter/area ~ 1/radius). Small sealed pockets (clicks) are damped like flesh, not tubing.
    for (let i = 0; i < N; i++) {
      const loss = 0.00035 + 0.0022 / (Math.sqrt(A[i]) + 0.3);
      this.fade[i] = 1.0 - loss;
    }

    // Nasal port
    const vel = clamp(p[P_VELUM], 0.0, 1.0);
    this.nA[0] = 0.9 * Math.pow(vel, 1.5);
    {
      const s = this.nA[0] + this.nA[1];
      this.nRefl[1] = s > 1e-7 ? (this.nA[0] - this.nA[1]) / s : 0.999;
    }

    // Effective acoustic length -> pharyngeal extension
    const lenCm = clamp(p[P_TRACTLEN], 14.0, 21.5) + 0.8 * protrude - 0.7 * clamp(p[P_LARYNX], -1.1, 1.1);
    const ext = clamp((lenCm - N * this.sectionCm) / this.sectionCm, 0.0, 28.0);
    this.extSteps += (ext - this.extSteps) * 0.2;

    this.bodyA = bodyA;
    this.backA = backA;
    this.tipA = tipA;
  }

  // ----------------------------------------------------------------------------------------
  // Per-sample aerodynamic control quantities
  // ----------------------------------------------------------------------------------------
  _updateAeroControl() {
    const p = this.p;
    const pp = this.prevP;
    const pw = clamp(p[P_PHARYNX], 0.5, 1.7);
    const jaw = clamp(p[P_JAW], 0.0, 1.0);
    const body = clamp(p[P_BODY], -1.1, 1.1);
    const protrude = clamp(p[P_LIPPRO], -0.6, 1.0);

    this.Av = apArea(p[P_BACK], 22.0) * 1e-4;
    this.At = apArea(p[P_TIP], 13.0) * 1e-4;
    const lipW = this.cfg.lipWidthMm * (1.0 - 0.35 * Math.max(0.0, protrude) + 0.15 * Math.max(0.0, -protrude));
    this.AlStatic = apArea(p[P_LIPAP], lipW) * 1e-4;
    this.An = 0.9 * Math.pow(clamp(p[P_VELUM], 0.0, 1.0), 1.5) * 0.8e-4;
    const gap = p[P_FOLDGAP];
    this.AgStatic = (Math.max(0.0, gap) * 1.15 + (gap > -0.05 ? 0.003 : 0.0)) * 1e-4;

    const V0 = 55e-6 * pw;
    const V1 = (10.0 + 6.0 * (1.0 - body)) * 1e-6;
    const V2 = (7.0 + 22.0 * jaw + 3.0 * Math.max(0.0, protrude)) * 1e-6;
    this.c0 = (V0 * 2.5) / RHO_C2 / this.dt;
    this.c1 = (V1 * 2.0) / RHO_C2 / this.dt;
    this.c2 = (V2 * 3.0) / RHO_C2 / this.dt;

    // Cavity volume rates (m^3/s, positive = expansion)
    this.dV0 = -LARYNX_VOL * (p[P_LARYNX] - pp[P_LARYNX]) * this.fs;
    this.dV1 = -TONGUE_VOL * (p[P_BODY] - pp[P_BODY]) * this.fs;
    this.dV2 = JAW_VOL * (p[P_JAW] - pp[P_JAW]) * this.fs;
  }

  _turb(Am2, U, dP) {
    if (Am2 < 1e-10) return 0.0;
    const v = Math.abs(U) / Am2;
    const d = Math.sqrt((4.0 * Am2) / Math.PI);
    const re = (v * d) / NU_AIR;
    const gate = smoothstep(1800.0, 6000.0, re);
    return Math.min(1.6, Math.abs(dP) * gate * 6.0e-4);
  }

  _inject(k, x) {
    if (k < 0) k = 0;
    if (k > N - 1) k = N - 1;
    this.R[k] += 0.5 * x;
    this.L[k] += 0.5 * x;
  }

  _markBurst(place, amp, sign) {
    if (amp > this.burst[place]) {
      this.burst[place] = amp;
      this.burstSign[place] = sign;
    }
  }

  // ----------------------------------------------------------------------------------------
  // One internal step (96 kHz)
  // ----------------------------------------------------------------------------------------
  _step() {
    const p = this.p;
    const cfg = this.cfg;
    const dt = this.dt;
    const Pl = clamp(p[P_LUNG], -1.8, 2.8) * 1000.0;
    const ff = clamp(p[P_FALSEFOLD], 0.0, 1.0);

    // ---- Vocal folds (Hopf limit cycle) ----
    const gap = p[P_FOLDGAP];
    const ten = clamp(p[P_FOLDTEN], -1.1, 1.9);
    const dPg = (Pl - this.P0) * 0.001;
    const absDg = Math.abs(dPg);
    let ptp = 0.26 + 0.1 * Math.max(0.0, ten + 0.6);
    if (gap > 0.06) ptp *= 1.0 + 40.0 * (gap - 0.06) * (gap - 0.06);
    if (gap < -0.04) ptp *= 1.0 + 25.0 * (-0.04 - gap);
    this.ptpG = ptp;
    const muG = clamp((absDg - ptp) / ptp, -2.0, 2.0);
    this.muG = muG;
    const lamG = muG > 0.0 ? 160.0 : 90.0;
    this.aG += dt * lamG * (muG * this.aG - this.aG * this.aG * this.aG);
    if (muG > 0.0 && this.aG < 0.002) this.aG = 0.002;
    this.aG = clamp(this.aG, 0.0, 1.5);

    const pFactor = 1.0 + 0.05 * clamp(absDg - 0.8, -0.8, 2.5);
    let f0 = cfg.f0Base * Math.exp(1.2 * ten) * pFactor;
    if (ff > 0.05) f0 *= 1.0 + 0.03 * ff * this._noise();
    this.f0G = f0;
    this.phiG += 2.0 * Math.PI * f0 * dt;
    if (this.phiG >= 2.0 * Math.PI) {
      this.phiG -= 2.0 * Math.PI;
      this.cycleG++;
    }
    const x = this.phiG / (2.0 * Math.PI);
    const OQ = 0.62;
    let shape = 0.0;
    if (x < OQ) {
      const s = x / OQ;
      shape = s < 0.7 ? 0.5 * (1.0 - Math.cos((Math.PI * s) / 0.7)) : Math.cos((Math.PI * 0.5 * (s - 0.7)) / 0.3);
    }
    const parity = this.cycleG & 1;
    const halfPhase = (this.phiG + parity * 2.0 * Math.PI) * 0.5;
    let osc = this.aG * cfg.glotAmp * shape * (1.0 - 0.45 * ff * parity);
    osc *= 1.0 - 0.5 * ff * (0.5 + 0.5 * Math.cos(halfPhase));
    const Ag = this.AgStatic + Math.max(0.0, osc) * 1e-4;

    // ---- Lips (Hopf limit cycle: lip roll / lip buzz / post-kick flap) ----
    const lipAp = p[P_LIPAP];
    const lipTen = clamp(p[P_LIPTEN], 0.0, 1.6);
    const dPl = this.P2 * 0.001;
    const absDl = Math.abs(dPl);
    const canBuzz = lipAp > -1.6 && lipAp < 1.5 && lipTen <= 1.2;
    const ptpL = (0.28 + 0.42 * lipTen) * (1.0 + 1.8 * Math.max(0.0, -lipAp - 0.4)) * (1.0 + 1.5 * Math.max(0.0, lipAp - 0.6));
    this.ptpL = ptpL;
    const muL = canBuzz ? clamp((absDl - ptpL) / ptpL, -2.0, 2.0) : -2.5;
    this.muL = muL;
    const lamL = muL > 0.0 ? 110.0 : 12.0;
    this.aL += dt * lamL * (muL * this.aL - this.aL * this.aL * this.aL);
    if (muL > 0.0 && this.aL < 0.002) this.aL = 0.002;
    if (this.lipKick > 1e-4) {
      const k = this.lipKick * 0.012;
      this.aL += k;
      this.lipKick -= k;
    }
    this.aL = clamp(this.aL, 0.0, 1.5);
    const fL = cfg.lipF0 * Math.exp(1.6 * lipTen);
    this.fL = fL;
    this.phiL += 2.0 * Math.PI * fL * dt;
    if (this.phiL >= 2.0 * Math.PI) this.phiL -= 2.0 * Math.PI;
    const sinL = Math.sin(this.phiL);
    const lipShape = sinL > 0.0 ? Math.pow(sinL, 1.5) : 0.0;
    const Al = this.AlStatic + this.aL * 0.5e-4 * lipShape;

    // ---- Implicit Bernoulli cavity network ----
    const EPS = 2.0;
    const gG = (Ag * SQRT_2_RHO) / Math.sqrt(Math.abs(Pl - this.P0) + EPS);
    const gN = (this.An * SQRT_2_RHO) / Math.sqrt(Math.abs(this.P0) + EPS);
    const gV = (this.Av * SQRT_2_RHO) / Math.sqrt(Math.abs(this.P0 - this.P1) + EPS);
    const gT = (this.At * SQRT_2_RHO) / Math.sqrt(Math.abs(this.P1 - this.P2) + EPS);
    const gL = (Al * SQRT_2_RHO) / Math.sqrt(Math.abs(this.P2) + EPS);
    const c0 = this.c0;
    const c1 = this.c1;
    const c2 = this.c2;
    const P0o = this.P0;
    const P1o = this.P1;
    const P2o = this.P2;
    let P0 = P0o;
    let P1 = P1o;
    let P2 = P2o;
    for (let it = 0; it < 2; it++) {
      P0 = (c0 * P0o + gG * Pl + gV * P1 - this.dV0) / (c0 + gG + gN + gV);
      P1 = (c1 * P1o + gV * P0 + gT * P2 - this.dV1) / (c1 + gV + gT);
      P2 = (c2 * P2o + gT * P1 - this.dV2) / (c2 + gT + gL);
    }
    this.P0 = clamp(P0, -12000.0, 12000.0);
    this.P1 = clamp(P1, -12000.0, 12000.0);
    this.P2 = clamp(P2, -12000.0, 12000.0);
    this.Ug = gG * (Pl - this.P0);
    this.Un = gN * this.P0;
    this.Uv = gV * (this.P0 - this.P1);
    this.Ut = gT * (this.P1 - this.P2);
    this.Ul = gL * this.P2;

    // ---- Sources ----
    const ng = cfg.noiseGain;
    // Glottal flow (AC part) -> voice
    this.ugDC += (this.Ug - this.ugDC) * 0.0007;
    const uVoice = (this.Ug - this.ugDC) * 1000.0 * cfg.voiceGain;

    // Glottal aspiration (pulsed by fold opening)
    const nG = this._turb(Ag, this.Ug, Pl - this.P0) * 0.45 * (0.4 + 0.6 * shape) + this.pokeEnv.glottis * 0.4;
    const sigG = nG > 1e-5 ? this.fGlot.run(this._noise()) * nG * ng : (this.fGlot.run(0.0), 0.0);

    // Velar
    const nV = this._turb(this.Av, this.Uv, this.P0 - this.P1) + this.pokeEnv.back * 0.6;
    const sigV = nV > 1e-5 ? this.fVel.run(this._noise()) * nV * ng : (this.fVel.run(0.0), 0.0);
    const dUv = (this.Uv - this.prevUv) * this.fsInt;
    this.prevUv = this.Uv;
    this.monoV1 += (clamp(dUv * 0.05, -1.5, 1.5) - this.monoV1) * 0.13;
    this.monoV += (this.monoV1 - this.monoV) * 0.13;

    // Alveolar sibilant
    const nT = this._turb(this.At, this.Ut, this.P1 - this.P2) + this.pokeEnv.tip * 0.6;
    let sigT = 0.0;
    if (nT > 1e-5) {
      const w = this._noise();
      const sib = smoothstep(2.6, 0.7, p[P_TIP]) * (this.Ut >= 0.0 ? 1.0 : 0.75);
      const bright = this.fTip.run(w) * 0.8 + (this.fTipHP.run(w), this.fTipHP.high) * 0.6;
      const dark = this.fTipDark.run(w) * 1.1;
      sigT = (sib * bright + (1.0 - sib) * dark) * nT * ng;
    } else {
      this.fTip.run(0.0);
      this.fTipHP.run(0.0);
      this.fTipDark.run(0.0);
    }
    const dUt = (this.Ut - this.prevUt) * this.fsInt;
    this.prevUt = this.Ut;
    this.monoT1 += (clamp(dUt * 0.05, -1.5, 1.5) - this.monoT1) * 0.13;
    this.monoT += (this.monoT1 - this.monoT) * 0.13;

    // Labial
    const nL = this._turb(Al, this.Ul, this.P2) + this.pokeEnv.lips * 0.6;
    let sigL = 0.0;
    if (nL > 1e-5) {
      const w = this._noise();
      this.fLab.run(w);
      sigL = (w * 0.55 + this.fLab.high * 0.35) * nL * ng;
    } else {
      this.fLab.run(0.0);
    }
    const dUl = (this.Ul - this.prevUl) * this.fsInt;
    this.prevUl = this.Ul;
    this.monoL1 += (clamp(dUl * 0.05, -1.5, 1.5) - this.monoL1) * 0.13;
    this.monoL += (this.monoL1 - this.monoL) * 0.13;

    // Nasal snort turbulence
    const nN = this._turb(this.An, this.Un, this.P0) * 0.8 + this.pokeEnv.nose * 0.6;
    const sigN = nN > 1e-5 ? this.fNose.run(this._noise()) * nN * ng : (this.fNose.run(0.0), 0.0);

    // Poke envelopes decay (~12 ms)
    const pd = 1.0 - dt / 0.012;
    for (const k in this.pokeEnv) this.pokeEnv[k] *= pd;

    // Release-kicked lip flap (kick drum body) on fast labial opening under pressure
    if (this.AlStatic > 1.5e-6 && this.prevLipStatic <= 1.5e-6 && absDl > 0.22) {
      this.lipKick += Math.min(0.9, absDl * 0.35);
    }
    this.prevLipStatic = this.AlStatic;

    // ---- Waveguide: glottal end with fractional pharyngeal extension ----
    const R = this.R;
    const Lw = this.L;
    const jR = this.jR;
    const jL = this.jL;
    const refl = this.refl;

    this.extL.write(Lw[0]);
    const back = this.extL.read(this.extSteps);
    const gIn = uVoice + GLOT_REFL * back + (this.Ug >= 0.0 ? sigG : 0.0);
    this.extR.write(gIn);
    jR[0] = this.extR.read(this.extSteps);
    jL[N] = R[N - 1] * LIP_REFL;

    for (let i = 1; i < N; i++) {
      const r = refl[i];
      const w = r * (R[i - 1] + Lw[i]);
      jR[i] = R[i - 1] - w;
      jL[i] = Lw[i] + w;
    }

    // 3-port velopharyngeal junction (flow waves)
    {
      const i = NOSE_START;
      const Al3 = this.A[i - 1];
      const Ar3 = this.A[i];
      const An3 = this.nA[0];
      const denom = Al3 + Ar3 + An3;
      if (denom > 1e-7) {
        const S = R[i - 1] + Lw[i] + this.nL[0];
        const k = 2.0 * S / denom;
        jL[i] = k * Al3 - R[i - 1];
        jR[i] = k * Ar3 - Lw[i];
        this.njR[0] = k * An3 - this.nL[0];
      } else {
        this.njR[0] = this.nL[0];
      }
    }

    for (let i = 0; i < N; i++) {
      R[i] = jR[i] * this.fade[i];
      Lw[i] = jL[i + 1] * this.fade[i];
    }

    // Inject constriction sources (downstream for egressive, upstream for ingressive)
    const sV = sigV + this.monoV * 0.6;
    this._inject(this.Uv >= 0.0 ? IDX_BACK + 1 : IDX_BACK - 1, sV);
    const sT = sigT + this.monoT * 0.6;
    this._inject(this.Ut >= 0.0 ? IDX_TIP + 1 : IDX_TIP - 1, sT);
    const sL = sigL + this.monoL * 0.8;
    this._inject(this.Ul >= 0.0 ? N - 1 : IDX_LIP0 - 1, sL);
    if (this.Ug < 0.0) this._inject(1, sigG);

    const lipOut = R[N - 1];

    // ---- Nasal tract ----
    const nR = this.nR;
    const nLw = this.nL;
    const njR = this.njR;
    const njL = this.njL;
    njL[NOSE_N] = nR[NOSE_N - 1] * NOSE_REFL;
    for (let i = 1; i < NOSE_N; i++) {
      const w = this.nRefl[i] * (nR[i - 1] + nLw[i]);
      njR[i] = nR[i - 1] - w;
      njL[i] = nLw[i] + w;
    }
    for (let i = 0; i < NOSE_N; i++) {
      nR[i] = njR[i] * FADE;
      nLw[i] = njL[i + 1] * FADE;
    }
    if (nN > 1e-5) {
      nR[3] += 0.5 * sigN;
      nLw[3] += 0.5 * sigN;
    }
    const noseOut = nR[NOSE_N - 1];

    // ---- Lip piston radiation (kick "boom", lip-roll body) ----
    const omegaL = 2.0 * Math.PI * fL;
    const piston = (-1.4e-5 * this.aL * omegaL * omegaL * sinL) / (1.0 + (fL / 60.0) * (fL / 60.0));
    this.pistonLP += (piston - this.pistonLP) * 0.03;

    // Telemetry accumulators
    this.acc.v += uVoice * uVoice;
    const m = sV + sT + sL + sigN;
    this.acc.m += m * m;
    this._markBurst('lips', Math.abs(sL), this.Ul >= 0 ? 1 : -1);
    this._markBurst('tip', Math.abs(sT), this.Ut >= 0 ? 1 : -1);
    this._markBurst('back', Math.abs(sV), this.Uv >= 0 ? 1 : -1);
    this._markBurst('glottis', Math.abs(sigG), this.Ug >= 0 ? 1 : -1);
    this._markBurst('nose', Math.abs(sigN), this.Un >= 0 ? 1 : -1);
    if (this.aL > this.peakAL) this.peakAL = this.aL;
    if (this.aG > this.peakAG) this.peakAG = this.aG;

    return (lipOut + cfg.nasalGain * noseOut) * 0.55 + this.pistonLP;
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const chL = out[0];
    const chR = out.length > 1 ? out[1] : null;
    const n = chL.length;

    for (let s = 0; s < n; s++) {
      this._advanceParams();
      if ((this.areaCounter++ & 7) === 0) this._updateAreas();
      this._updateAeroControl();

      let acc = 0.0;
      for (let k = 0; k < STEPS; k++) acc += this._step();
      let x = acc / STEPS;

      // Gentle radiation tilt + DC blocker + safety soft clip
      const tilt = x - 0.5 * this.prevOut;
      this.prevOut = x;
      const y = tilt - this.dcX + 0.9985 * this.dcY;
      this.dcX = tilt;
      this.dcY = y;
      x = Math.tanh(1.1 * y) * 0.9;
      if (!Number.isFinite(x)) {
        this._resetState();
        x = 0.0;
      }

      chL[s] = x;
      if (chR) chR[s] = x;
      this.acc.o += x * x;
      this.acc.n++;

      if (++this.telemCounter >= this.telemEvery) {
        this.telemCounter = 0;
        this._postTelemetry();
      }
    }
    return true;
  }

  _resetState() {
    this.R.fill(0);
    this.L.fill(0);
    this.nR.fill(0);
    this.nL.fill(0);
    this.P0 = this.P1 = this.P2 = 0.0;
    this.aG = this.aL = 0.0;
    this.pistonLP = 0.0;
    this.dcX = this.dcY = this.prevOut = 0.0;
  }

  _postTelemetry() {
    const nS = Math.max(1, this.acc.n);
    const nI = nS * STEPS;
    const rmsV = Math.sqrt(this.acc.v / nI);
    const rmsM = Math.sqrt(this.acc.m / nI);
    const rmsOut = Math.sqrt(this.acc.o / nS);
    this.port.postMessage({
      type: 'telemetry',
      f0V: this.f0G,
      fLip: this.fL,
      ampV: this.peakAG,
      ampLip: this.peakAL,
      activeV: this.peakAG > 0.12 && this.muG > -0.2,
      activeLip: this.peakAL > 0.12 && this.muL > -0.2,
      ptpV: this.ptpG,
      ptpLip: this.ptpL,
      rmsV: Math.min(2.0, rmsV * 2.2),
      rmsM: Math.min(2.0, rmsM * 2.2),
      rmsOut,
      p0: this.P0 * 0.001,
      p1: this.P1 * 0.001,
      p2: this.P2 * 0.001,
      ug: this.Ug * 1000.0,
      un: this.Un * 1000.0,
      uv: this.Uv * 1000.0,
      ut: this.Ut * 1000.0,
      ul: this.Ul * 1000.0,
      burstLips: this.burst.lips * this.burstSign.lips,
      burstTip: this.burst.tip * this.burstSign.tip,
      burstBack: this.burst.back * this.burstSign.back,
      burstGlottis: this.burst.glottis * this.burstSign.glottis,
      burstNose: this.burst.nose * this.burstSign.nose,
      queueMs: this.queuedDur * 1000.0,
    });
    this.acc.v = this.acc.m = this.acc.o = 0.0;
    this.acc.n = 0;
    for (const k in this.burst) this.burst[k] = 0.0;
    this.peakAL = this.aL;
    this.peakAG = this.aG;
  }
}

registerProcessor('beatbox-tract-processor', BeatboxTractProcessor);
