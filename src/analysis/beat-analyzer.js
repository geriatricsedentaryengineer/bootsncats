/**
 * @fileoverview Beatbox Listener — onset detection, sound classification and hum pitch tracking.
 *
 * Streaming analysis of mic or file audio (any sample rate):
 *  - 1024-pt Hann FFT every 256 samples; log-spectral-flux onset function with adaptive median
 *    threshold, energy gate above a tracked noise floor and a 70 ms refractory period.
 *  - Each onset gathers ~60 ms of features (6 band-energy fractions, spectral centroid, flatness,
 *    decay in dB, voiced fraction) and is classified. Out of the box a rule set based on beatbox
 *    acoustics is used; after the user teaches it their own sounds (≥3 classes), a nearest-centroid
 *    classifier on their recordings takes over.
 *  - Hum / bass voice: McLeod normalized-square-difference pitch on a 4× decimated 2048-sample
 *    window, with hysteresis, reported as MIDI notes.
 *
 * Honest limit: this recognizes which beatbox sound you most likely made and when — it cannot
 * measure the exact shape of your mouth. The anatomy shows the closest matching gesture.
 */

const BANDS = [
  [20, 120],
  [120, 400],
  [400, 1500],
  [1500, 4000],
  [4000, 9000],
  [9000, 16000],
];

export const DETECTABLE_SOUNDS = ['kick', 'snare', 'hat', 'openHat', 'inK', 'click', 'rim', 'lipRoll', 'throat', 'vox'];

const CAL_KEY = 'bootsncats.calibration.v1';

export function loadCalibration() {
  try {
    const raw = localStorage.getItem(CAL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

export function saveCalibration(cal) {
  try {
    localStorage.setItem(CAL_KEY, JSON.stringify(cal));
  } catch (_) {
    // storage unavailable — calibration lives for this session only
  }
}

function freqToMidi(f) {
  return 69 + 12 * Math.log2(f / 440);
}

class FFT {
  constructor(n) {
    this.n = n;
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / n);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / n);
    }
    this.re = new Float32Array(n);
    this.im = new Float32Array(n);
  }

  /** In-place forward transform of real input; returns {re, im} */
  run(input) {
    const n = this.n;
    const re = this.re;
    const im = this.im;
    for (let i = 0; i < n; i++) {
      re[this.rev[i]] = input[i];
      im[i] = 0;
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0; j < half; j++) {
          const k = j * step;
          const tr = re[i + j + half] * this.cos[k] - im[i + j + half] * this.sin[k];
          const ti = re[i + j + half] * this.sin[k] + im[i + j + half] * this.cos[k];
          re[i + j + half] = re[i + j] - tr;
          im[i + j + half] = im[i + j] - ti;
          re[i + j] += tr;
          im[i + j] += ti;
        }
      }
    }
    return { re, im };
  }
}

export function featureVector(f) {
  return [...f.fr, Math.log10(Math.max(50, f.centroid)) / 4, f.flatness, f.decay / 30, f.voiced];
}

/** Rule-based classifier grounded in beatbox acoustics */
function classifyRules(f) {
  const [b0, b1, b2, b3, b4, b5] = f.fr;
  const low = b0 + b1;
  const mid = b3;
  const lowmid = b2;
  const high = b4 + b5;
  const decay = f.decay;
  const v = f.voiced;
  const flat = f.flatness;
  const cen = f.centroid;
  const s = {
    kick: 2.0 * low - high - 0.5 * mid + (decay > 10 ? 0.3 : 0) - 0.6 * v,
    snare: 1.2 * (mid + high) + 0.8 * flat - Math.abs(low - 0.25) + (cen > 1500 && cen < 5500 ? 0.3 : 0) - 0.4 * v + (decay > 6 && decay < 22 ? 0.2 : 0),
    hat: 2.0 * high - low + (decay > 12 ? 0.4 : -0.3) + (cen > 5000 ? 0.4 : 0) - 0.5 * v,
    openHat: 2.0 * high - low + (decay < 8 ? 0.5 : -0.4) + (cen > 4500 ? 0.3 : 0) - 0.5 * v,
    inK: 1.6 * mid + lowmid - 0.5 * high - low + (decay < 10 ? 0.3 : 0) + 0.4 * flat - 0.5 * v,
    click: 1.2 * (lowmid + mid) - low + (decay > 18 ? 0.6 : -0.3) - 0.5 * flat - 0.3 * v,
    rim: mid + 0.8 * high - low + (decay > 12 ? 0.2 : 0) - 0.4 * v,
    lipRoll: 1.6 * low + 0.5 * lowmid - high - 0.6 * v + (decay < 8 ? 0.5 : -0.3),
    throat: 1.2 * low + lowmid + 1.0 * v + 0.3 * flat + (decay < 8 ? 0.3 : 0) - high,
    vox: 1.5 * v + lowmid + 0.5 * mid - high + (decay < 8 ? 0.2 : 0),
  };
  return s;
}

export class BeatAnalyzer {
  constructor(sampleRate, { onHit = null, onVoice = null, calibration = null } = {}) {
    this.sr = sampleRate;
    this.N = 1024;
    this.hop = 256;
    this.fft = new FFT(this.N);
    this.win = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (this.N - 1));
    this.frame = new Float32Array(this.N);
    this.mag = new Float32Array(this.N / 2);
    this.prevLog = new Float32Array(this.N / 2);
    this.maxBin = Math.min(this.N / 2 - 1, Math.floor((12000 / sampleRate) * this.N));
    this.binHz = sampleRate / this.N;

    this.pending = new Float32Array(16384);
    this.pendLen = 0;
    this.pendTime = null; // time of pending[0]
    this.pos = 0;

    this.onHit = onHit;
    this.onVoice = onVoice;
    this.calibration = calibration || {};

    this.floorDb = -70;
    this.lastDb = -100;
    this.odfHist = [];
    this.prevOdf = 0;
    this.lastOnset = -1;
    this.hit = null;
    this.frameCount = 0;

    // Pitch / voice
    this.pitchBuf = new Float32Array(512);
    this.f0 = 0;
    this.clarity = 0;
    this.voiced = false;
    this.voicedRun = 0;
    this.unvoicedRun = 0;
    this.f0Hist = [];
    this.voiceMidi = null;
    this.voiceActive = false;
  }

  setCalibration(cal) {
    this.calibration = cal || {};
  }

  /** Append audio; `time` is the timestamp (seconds) of samples[0] */
  pushChunk(samples, time) {
    if (this.pendTime === null) this.pendTime = time;
    if (this.pendLen + samples.length > this.pending.length) {
      const bigger = new Float32Array(Math.max(this.pending.length * 2, this.pendLen + samples.length));
      bigger.set(this.pending.subarray(0, this.pendLen));
      this.pending = bigger;
    }
    this.pending.set(samples, this.pendLen);
    this.pendLen += samples.length;

    while (this.pos + this.N <= this.pendLen) {
      this._analyzeFrame(this.pos, this.pendTime + (this.pos + this.N * 0.5) / this.sr);
      this.pos += this.hop;
    }
    // Keep 2048 samples of history for the pitch window
    const keepFrom = Math.max(0, this.pos - 2048);
    if (keepFrom > 4096) {
      this.pending.copyWithin(0, keepFrom, this.pendLen);
      this.pendLen -= keepFrom;
      this.pos -= keepFrom;
      this.pendTime += keepFrom / this.sr;
    }
  }

  finish() {
    if (this.hit) this._finishHit(true);
    if (this.voiceActive) {
      this.voiceActive = false;
      if (this.onVoice) this.onVoice({ time: this.lastFrameTime || 0, midi: null, on: false });
    }
  }

  _analyzeFrame(start, time) {
    this.lastFrameTime = time;
    const N = this.N;
    const x = this.pending;
    for (let i = 0; i < N; i++) this.frame[i] = x[start + i] * this.win[i];
    const { re, im } = this.fft.run(this.frame);

    let total = 0;
    let wsum = 0;
    let msum = 0;
    let logSum = 0;
    let odf = 0;
    const band = [0, 0, 0, 0, 0, 0];
    for (let k = 1; k <= this.maxBin; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      const m = Math.sqrt(p);
      this.mag[k] = m;
      total += p;
      const f = k * this.binHz;
      wsum += f * m;
      msum += m;
      logSum += Math.log(p + 1e-12);
      const lg = Math.log(m + 1e-6);
      const d = lg - this.prevLog[k];
      if (d > 0) odf += d;
      this.prevLog[k] = lg;
      for (let b = 0; b < 6; b++) {
        if (f >= BANDS[b][0] && f < BANDS[b][1]) {
          band[b] += p;
          break;
        }
      }
    }
    const nb = this.maxBin;
    odf /= nb;
    const db = 10 * Math.log10(total / (N * N) + 1e-12);
    this.lastDb = db;
    const centroid = msum > 0 ? wsum / msum : 0;
    const flatness = total > 0 ? Math.exp(logSum / nb) / (total / nb + 1e-12) : 0;

    // Noise floor: falls fast, rises slowly
    this.floorDb += (db < this.floorDb ? 0.25 : 0.0015) * (db - this.floorDb);

    // Pitch every other frame
    if ((this.frameCount++ & 1) === 0) this._pitch(start + N, time);

    // Hit collection
    if (this.hit) {
      const h = this.hit;
      h.frames++;
      for (let b = 0; b < 6; b++) h.band[b] += band[b];
      h.cenW += centroid * total;
      h.eW += total;
      h.flat += flatness;
      if (db > h.peakDb) h.peakDb = db;
      h.endDb = db;
      if (this.clarity > 0.78 && this.f0 > 50) h.voicedFrames++;
      if (time - h.time >= 0.06) this._finishHit(false);
    }

    // Onset detection
    this.odfHist.push(odf);
    if (this.odfHist.length > 24) this.odfHist.shift();
    const sorted = [...this.odfHist].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1] || 0;
    const thr = median * 1.6 + 0.06;
    const gate = db > this.floorDb + 14 && db > -62;
    if (!this.hit && gate && odf > thr && odf > this.prevOdf && time - this.lastOnset > 0.07) {
      this.lastOnset = time;
      this.hit = {
        time: time - (this.N * 0.5) / this.sr * 0.5,
        frames: 1,
        band: band.slice(),
        cenW: centroid * total,
        eW: total,
        flat: flatness,
        peakDb: db,
        endDb: db,
        voicedFrames: this.clarity > 0.78 && this.f0 > 50 ? 1 : 0,
      };
    }
    this.prevOdf = odf;
  }

  _finishHit() {
    const h = this.hit;
    this.hit = null;
    if (!h) return;
    const bt = h.band.reduce((a, b) => a + b, 0) || 1e-12;
    const features = {
      fr: h.band.map((b) => b / bt),
      centroid: h.eW > 0 ? h.cenW / h.eW : 0,
      flatness: h.flat / h.frames,
      decay: h.peakDb - h.endDb,
      voiced: h.voicedFrames / h.frames,
      peakDb: h.peakDb,
    };
    const res = this.classify(features);
    if ((res.sound === 'vox' || res.sound === 'throat') && this.voiceActive) return; // belongs to the sustained voice
    if (this.onHit) this.onHit({ time: h.time, sound: res.sound, conf: res.conf, features, level: h.peakDb - this.floorDb });
  }

  classify(features) {
    const cal = this.calibration || {};
    const classes = Object.keys(cal).filter((k) => cal[k] && cal[k].n > 0);
    if (classes.length >= 3) {
      const v = featureVector(features);
      let best = null;
      let bestD = Infinity;
      let second = Infinity;
      for (const k of classes) {
        const m = cal[k].mean;
        let d = 0;
        for (let i = 0; i < v.length; i++) d += (v[i] - m[i]) * (v[i] - m[i]);
        if (d < bestD) {
          second = bestD;
          bestD = d;
          best = k;
        } else if (d < second) second = d;
      }
      const conf = second === Infinity ? 0.9 : Math.max(0.05, Math.min(0.99, 1 - Math.sqrt(bestD) / (Math.sqrt(second) + 1e-6)));
      return { sound: best, conf, source: 'calibrated' };
    }
    const s = classifyRules(features);
    const entries = Object.entries(s).sort((a, b) => b[1] - a[1]);
    const gap = entries[0][1] - entries[1][1];
    return { sound: entries[0][0], conf: Math.max(0.05, Math.min(0.95, 0.35 + gap)), source: 'rules' };
  }

  _pitch(end, time) {
    if (end < 2048) return;
    const x = this.pending;
    const pb = this.pitchBuf;
    const start = end - 2048;
    let energy = 0;
    for (let i = 0; i < 512; i++) {
      const j = start + i * 4;
      const v = 0.25 * (x[j] + x[j + 1] + x[j + 2] + x[j + 3]);
      pb[i] = v;
      energy += v * v;
    }
    const srd = this.sr / 4;
    const minLag = Math.max(2, Math.floor(srd / 700));
    const maxLag = Math.min(255, Math.ceil(srd / 50));
    let best = 0;
    let bestLag = 0;
    const nsdf = this._nsdf || (this._nsdf = new Float32Array(260));
    for (let tau = minLag; tau <= maxLag; tau++) {
      let r = 0;
      let m = 0;
      for (let i = 0; i + tau < 512; i++) {
        r += pb[i] * pb[i + tau];
        m += pb[i] * pb[i] + pb[i + tau] * pb[i + tau];
      }
      nsdf[tau] = m > 0 ? (2 * r) / m : 0;
      if (nsdf[tau] > best) best = nsdf[tau];
    }
    // McLeod: first local peak above 0.85 * global max
    for (let tau = minLag + 1; tau < maxLag; tau++) {
      if (nsdf[tau] > 0.85 * best && nsdf[tau] >= nsdf[tau - 1] && nsdf[tau] >= nsdf[tau + 1]) {
        bestLag = tau;
        break;
      }
    }
    if (!bestLag || energy < 1e-7) {
      this.clarity = 0;
      this.f0 = 0;
    } else {
      const a = nsdf[bestLag - 1];
      const b = nsdf[bestLag];
      const c = nsdf[bestLag + 1];
      const den = a - 2 * b + c;
      const shift = den !== 0 ? 0.5 * (a - c) / den : 0;
      this.f0 = srd / (bestLag + shift);
      this.clarity = b;
    }

    const voicedNow = this.clarity > 0.8 && this.f0 > 50 && this.f0 < 700 && this.lastDb > this.floorDb + 12;
    if (voicedNow) {
      this.voicedRun++;
      this.unvoicedRun = 0;
      this.f0Hist.push(this.f0);
      if (this.f0Hist.length > 5) this.f0Hist.shift();
    } else {
      this.unvoicedRun++;
      this.voicedRun = 0;
    }
    if (!this.voiceActive && this.voicedRun >= 4) {
      this.voiceActive = true;
    }
    if (this.voiceActive) {
      if (this.unvoicedRun >= 6) {
        this.voiceActive = false;
        this.voiceMidi = null;
        if (this.onVoice) this.onVoice({ time, midi: null, on: false });
      } else if (voicedNow) {
        const med = [...this.f0Hist].sort((p, q) => p - q)[this.f0Hist.length >> 1];
        this.voiceMidi = freqToMidi(med);
        if (this.onVoice) this.onVoice({ time, midi: this.voiceMidi, f0: med, on: true, clarity: this.clarity });
      }
    }
  }
}

/**
 * Offline transcription of a decoded buffer -> {hits, notes, duration}
 * notes are merged hum segments [{start, len, midi}]
 */
export function transcribeBuffer(channelData, sampleRate, calibration = null) {
  const hits = [];
  const frames = [];
  const an = new BeatAnalyzer(sampleRate, {
    calibration,
    onHit: (h) => hits.push(h),
    onVoice: (v) => frames.push(v),
  });
  const chunk = 4096;
  for (let i = 0; i < channelData.length; i += chunk) {
    an.pushChunk(channelData.subarray(i, Math.min(channelData.length, i + chunk)), i / sampleRate);
  }
  an.finish();

  const notes = [];
  let cur = null;
  for (const f of frames) {
    if (!f.on || f.midi == null) {
      if (cur) {
        cur.len = f.time - cur.start;
        notes.push(cur);
        cur = null;
      }
      continue;
    }
    const m = Math.round(f.midi);
    if (cur && Math.abs(m - cur.midi) < 1) continue;
    if (cur) {
      cur.len = f.time - cur.start;
      notes.push(cur);
    }
    cur = { start: f.time, midi: m };
  }
  if (cur) {
    cur.len = channelData.length / sampleRate - cur.start;
    notes.push(cur);
  }
  const merged = notes.filter((n) => n.len >= 0.08);
  return { hits, notes: merged, duration: channelData.length / sampleRate };
}
