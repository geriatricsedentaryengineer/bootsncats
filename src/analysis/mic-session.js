/**
 * @fileoverview Shared microphone session. Any feature (mirror, copy-me, coach checks, lessons,
 * calibration) acquires the mic by name; it stays open while at least one feature holds it.
 * Hits and hum-voice events from the BeatAnalyzer are broadcast to all subscribers.
 */

import { BeatAnalyzer, loadCalibration, saveCalibration, featureVector } from './beat-analyzer.js';

export class MicSession {
  constructor(audio) {
    this.audio = audio;
    this.holders = new Set();
    this.listeners = new Set();
    this.analyzer = null;
    this.running = false;
    this.starting = null;
    this.calibration = loadCalibration();
    this.error = null;
  }

  get level() {
    if (!this.analyzer) return 0;
    return Math.max(0, Math.min(1, (this.analyzer.lastDb - this.analyzer.floorDb) / 40));
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit(type, data) {
    for (const fn of this.listeners) {
      try {
        fn(type, data);
      } catch (err) {
        console.error(err);
      }
    }
  }

  async acquire(name) {
    this.holders.add(name);
    if (this.running) return true;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      try {
        await this.audio.unlock();
        this.analyzer = new BeatAnalyzer(this.audio.ctx.sampleRate, {
          calibration: this.calibration,
          onHit: (h) => this._emit('hit', h),
          onVoice: (v) => this._emit('voice', v),
        });
        await this.audio.startMic((chunk) => this.analyzer.pushChunk(chunk.samples, chunk.time));
        this.running = true;
        this.error = null;
        this._emit('state', { running: true });
        return true;
      } catch (err) {
        this.error = err;
        this.holders.delete(name);
        this._emit('state', { running: false, error: err });
        return false;
      } finally {
        this.starting = null;
      }
    })();
    return this.starting;
  }

  release(name) {
    this.holders.delete(name);
    if (this.holders.size === 0 && this.running) {
      this.audio.stopMic();
      this.running = false;
      this.analyzer = null;
      this._emit('state', { running: false });
    }
  }

  isHeld(name) {
    return this.holders.has(name);
  }

  /** Teach the classifier one example of `sound` */
  addCalibrationExample(sound, features) {
    const v = featureVector(features);
    const cur = this.calibration[sound] || { n: 0, mean: v.map(() => 0) };
    const n = cur.n + 1;
    cur.mean = cur.mean.map((m, i) => m + (v[i] - m) / n);
    cur.n = n;
    this.calibration[sound] = cur;
    saveCalibration(this.calibration);
    if (this.analyzer) this.analyzer.setCalibration(this.calibration);
  }

  clearCalibration() {
    this.calibration = {};
    saveCalibration(this.calibration);
    if (this.analyzer) this.analyzer.setCalibration(this.calibration);
  }
}
