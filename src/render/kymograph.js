/**
 * @fileoverview Live sonogram ribbon (light theme) — dry worklet spectrum on a log axis
 * (40 Hz – 12 kHz) with vocal-fold hum (teal) and lip-roll (coral) traces, scrolling at a
 * frame-rate independent 110 px/s. Draws into its own canvas in the dock.
 */

import { clamp } from '../physics/vocal-tract-model.js';

const MIN_F = 40.0;
const MAX_F = 12000.0;
const LOG_SPAN = Math.log(MAX_F / MIN_F);
const PX_PER_SEC = 110.0;
const GRID = [
  { hz: 100, label: '100' },
  { hz: 1000, label: '1k' },
  { hz: 5000, label: '5k' },
];

export class BioacousticKymograph {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.buf = document.createElement('canvas');
    this.bctx = this.buf.getContext('2d');
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this._carry = 0;
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(60, Math.round(rect.width));
    const h = Math.max(20, Math.round(rect.height));
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.buf.width = w;
    this.buf.height = h;
    this.bctx.clearRect(0, 0, w, h);
  }

  _fy(f, h) {
    const n = clamp(Math.log(Math.max(f, MIN_F) / MIN_F) / LOG_SPAN, 0, 1);
    return h - 1 - n * (h - 2);
  }

  _yf(y, h) {
    return MIN_F * Math.exp((1 - y / (h - 1)) * LOG_SPAN);
  }

  render(model, audio, dt = 1 / 60) {
    this._resize();
    const { w, h } = this;
    const b = this.bctx;
    this._carry += clamp(dt, 0.001, 0.05) * PX_PER_SEC;
    const scroll = Math.floor(this._carry);
    if (scroll > 0) {
      this._carry -= scroll;
      b.globalCompositeOperation = 'copy';
      b.drawImage(this.buf, -scroll, 0);
      b.globalCompositeOperation = 'source-over';
      b.clearRect(w - scroll, 0, scroll, h);
      const spec = audio.getSpectrum();
      const t = audio.telemetry;
      if (spec && spec.bins) {
        const { bins, nyquist } = spec;
        const n = bins.length;
        for (let y = 0; y < h; y++) {
          const f0 = this._yf(y + 0.5, h);
          const f1 = this._yf(y - 0.5, h);
          const b0 = clamp(Math.floor((f0 / nyquist) * n), 0, n - 1);
          const b1 = clamp(Math.ceil((f1 / nyquist) * n), b0, n - 1);
          let mx = 0;
          for (let k = b0; k <= b1; k++) if (bins[k] > mx) mx = bins[k];
          const mag = mx / 255;
          if (mag > 0.1) {
            const ink = Math.pow((mag - 0.1) / 0.9, 1.1);
            const lowish = y > h * 0.6;
            b.fillStyle = lowish ? `rgba(224, 108, 85, ${clamp(ink * 0.85, 0, 0.9).toFixed(3)})` : `rgba(14, 124, 153, ${clamp(ink * 0.8, 0, 0.9).toFixed(3)})`;
            b.fillRect(w - scroll, y, scroll, 1.2);
          }
        }
      }
      if (t.activeV && t.f0V >= MIN_F) {
        b.fillStyle = 'rgba(124, 92, 230, 0.9)';
        b.fillRect(w - scroll, this._fy(t.f0V, h) - 1, scroll, 2);
      }
      if (t.activeLip && t.fLip > 10) {
        b.fillStyle = 'rgba(224, 83, 61, 0.9)';
        b.fillRect(w - scroll, this._fy(Math.max(MIN_F, t.fLip), h) - 1, scroll, 2);
      }
    }
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    c.strokeStyle = 'rgba(91, 102, 117, 0.16)';
    c.lineWidth = 1;
    c.font = '500 9.5px Inter, system-ui, sans-serif';
    c.fillStyle = 'rgba(91, 102, 117, 0.8)';
    for (const g of GRID) {
      const y = Math.round(this._fy(g.hz, h)) + 0.5;
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
      c.fillText(g.label, 4, y - 2);
    }
    c.drawImage(this.buf, 0, 0);
  }
}
