/**
 * @fileoverview Archival Vellum Kymograph — Dry Beatbox Sonogram (40 Hz – 12 kHz, log scale)
 *
 * Scrolls the dry worklet spectrum (2048-pt, tapped before mic EQ & room) on a logarithmic frequency
 * axis so kick-drum lows, hum bass and hi-hat sibilance all stay legible, alongside cycle-counted
 * Prussian-blue (vocal-fold hum f0) and Venetian-vermilion (lip-roll rate) traces, at a frame-rate
 * independent 120 px/s with 1.0 s copperplate ticks.
 */

import { clamp } from '../physics/vocal-tract-model.js';

const MIN_FREQ_HZ = 40.0;
const MAX_FREQ_HZ = 12000.0;
const LOG_SPAN = Math.log(MAX_FREQ_HZ / MIN_FREQ_HZ);
const SCROLL_PX_PER_SEC = 120.0;
const SERIF_STACK = '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';
const GRID = [
  { hz: 100, label: '100' },
  { hz: 1000, label: '1k' },
  { hz: 5000, label: '5k' },
];

export class BioacousticKymograph {
  constructor() {
    this.offCanvas = document.createElement('canvas');
    this.offCtx = this.offCanvas.getContext('2d');
    this.bufW = 0;
    this.bufH = 0;
    this._scrollCarry = 0.0;
    this._tickOffsetPx = 0.0;
    this._curStripY = null;
    this._lastViewportKey = '';
  }

  _ensureBuffer(w, h) {
    const tw = Math.max(120, Math.floor(w));
    const th = Math.max(48, Math.floor(h));
    if (this.bufW === tw && this.bufH === th) return;
    this.bufW = tw;
    this.bufH = th;
    this.offCanvas.width = tw;
    this.offCanvas.height = th;
    this.offCtx.clearRect(0, 0, tw, th);
  }

  _freqToY(f, h) {
    const norm = clamp(Math.log(Math.max(f, MIN_FREQ_HZ) / MIN_FREQ_HZ) / LOG_SPAN, 0, 1);
    return h - 1 - norm * (h - 2);
  }

  _yToFreq(y, h) {
    const norm = 1.0 - y / (h - 1);
    return MIN_FREQ_HZ * Math.exp(norm * LOG_SPAN);
  }

  render(ctx, width, height, model, audioEngine, dt = 1 / 60) {
    const isPortrait = Boolean(model.layout.isPortrait);
    const u = isPortrait ? model.layout.uiScale || 1 : 1;
    const safeDt = clamp(dt, 0.001, 0.05);
    const marginX = Math.max(46, Math.min(88, width * 0.058));
    const stripW = isPortrait ? Math.max(150, width - model.layout.safeSide * 2) : Math.max(180, width - marginX * 2 - 28);
    const stripH = isPortrait ? model.layout.kymoH : 72;
    const stripX = isPortrait ? model.layout.safeSide : marginX + 10;
    const isPad = Boolean(model.currentPattern?.isBeatPad);
    const targetY = isPortrait
      ? isPad ? model.layout.kymoYSynth ?? model.layout.kymoY : model.layout.kymoYNatural ?? model.layout.kymoY
      : height - stripH - 26;

    const vpKey = `${width}x${height}:${isPortrait ? 1 : 0}`;
    if (this._curStripY === null || this._lastViewportKey !== vpKey) {
      this._curStripY = targetY;
      this._lastViewportKey = vpKey;
    } else if (isPortrait) {
      this._curStripY += (targetY - this._curStripY) * (1.0 - Math.exp(-safeDt * 7.5));
      if (Math.abs(targetY - this._curStripY) < 0.25) this._curStripY = targetY;
    } else {
      this._curStripY = targetY;
    }
    const stripY = Math.round(this._curStripY);
    this._ensureBuffer(stripW, stripH);

    const pxPerSec = isPortrait ? SCROLL_PX_PER_SEC * 0.72 * u : SCROLL_PX_PER_SEC;
    const deltaPx = safeDt * pxPerSec;
    this._scrollCarry += deltaPx;
    this._tickOffsetPx = (this._tickOffsetPx + deltaPx) % pxPerSec;
    const scrollPx = Math.floor(this._scrollCarry);

    if (scrollPx > 0) {
      this._scrollCarry -= scrollPx;
      const octx = this.offCtx;
      octx.globalCompositeOperation = 'copy';
      octx.drawImage(this.offCanvas, -scrollPx, 0);
      octx.globalCompositeOperation = 'source-over';
      octx.clearRect(this.bufW - scrollPx, 0, scrollPx, this.bufH);

      const spec = audioEngine.getSpectrum();
      const telem = audioEngine.telemetry;
      if (spec && spec.bins) {
        const { bins, nyquist } = spec;
        const n = bins.length;
        const rowThick = 1.35 * u;
        for (let py = 0; py < this.bufH; py++) {
          const fLo = this._yToFreq(py + 0.5, this.bufH);
          const fHi = this._yToFreq(py - 0.5, this.bufH);
          const b0 = clamp(Math.floor((fLo / nyquist) * n), 0, n - 1);
          const b1 = clamp(Math.ceil((fHi / nyquist) * n), b0, n - 1);
          let mx = 0;
          for (let b = b0; b <= b1; b++) if (bins[b] > mx) mx = bins[b];
          const mag = mx / 255.0;
          if (mag > 0.1) {
            const ink = Math.pow((mag - 0.1) / 0.9, 1.15);
            octx.fillStyle = `rgba(68, 52, 36, ${clamp(ink * 0.86, 0, 0.9).toFixed(3)})`;
            octx.fillRect(this.bufW - scrollPx, py, scrollPx, rowThick);
          }
        }
      }

      const traceH = (isPortrait ? 1.65 : 1.5) * u;
      if (telem.activeV && telem.f0V >= MIN_FREQ_HZ && telem.f0V <= MAX_FREQ_HZ) {
        const y = this._freqToY(telem.f0V, this.bufH);
        octx.fillStyle = `rgba(28, 104, 134, ${clamp(0.5 + (telem.rmsV || 0) * 0.4, 0.5, 0.86).toFixed(3)})`;
        octx.fillRect(this.bufW - scrollPx, y - traceH * 0.5, scrollPx, traceH);
      }
      if (telem.activeLip && telem.fLip >= MIN_FREQ_HZ * 0.5) {
        const y = this._freqToY(Math.max(MIN_FREQ_HZ, telem.fLip), this.bufH);
        octx.fillStyle = 'rgba(184, 62, 38, 0.8)';
        octx.fillRect(this.bufW - scrollPx, y - traceH * 0.5, scrollPx, traceH);
      }
    }

    ctx.save();
    ctx.fillStyle = 'rgba(251, 246, 235, 0.68)';
    ctx.fillRect(stripX, stripY, stripW, stripH);
    const inset = 2.5 * u;
    ctx.strokeStyle = 'rgba(104, 84, 62, 0.42)';
    ctx.lineWidth = 0.82 * u;
    ctx.strokeRect(stripX, stripY, stripW, stripH);
    ctx.strokeStyle = 'rgba(104, 84, 62, 0.20)';
    ctx.lineWidth = 0.52 * u;
    ctx.strokeRect(stripX + inset, stripY + inset, stripW - inset * 2, stripH - inset * 2);

    for (const gl of GRID) {
      const gy = stripY + this._freqToY(gl.hz, stripH);
      ctx.strokeStyle = 'rgba(108, 88, 66, 0.14)';
      ctx.lineWidth = 0.7 * u;
      ctx.beginPath();
      ctx.moveTo(stripX + 4 * u, gy);
      ctx.lineTo(stripX + stripW - 4 * u, gy);
      ctx.stroke();
      if (!isPortrait) {
        ctx.strokeStyle = 'rgba(104, 84, 62, 0.52)';
        ctx.beginPath();
        ctx.moveTo(stripX - 3.5, gy);
        ctx.lineTo(stripX, gy);
        ctx.stroke();
        ctx.font = `italic 10.5px ${SERIF_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(84, 68, 50, 0.78)';
        ctx.fillText(`${gl.label} Hz`, stripX - 6, gy + 3.5);
      }
    }

    ctx.strokeStyle = 'rgba(104, 84, 62, 0.34)';
    ctx.lineWidth = 0.65 * u;
    for (let tx = stripX + stripW - this._tickOffsetPx; tx > stripX + 4 * u; tx -= pxPerSec) {
      ctx.beginPath();
      ctx.moveTo(tx, stripY + stripH - inset);
      ctx.lineTo(tx, stripY + stripH);
      ctx.stroke();
    }

    const clipPad = Math.max(2, Math.round(2 * u));
    ctx.save();
    ctx.beginPath();
    ctx.rect(stripX + clipPad, stripY + clipPad, stripW - clipPad * 2, stripH - clipPad * 2);
    ctx.clip();
    ctx.drawImage(this.offCanvas, stripX, stripY);
    ctx.restore();

    if (isPortrait) {
      ctx.save();
      ctx.font = `italic ${(9.2 * u).toFixed(1)}px ${SERIF_STACK}`;
      ctx.textAlign = 'left';
      ctx.shadowColor = 'rgba(251, 246, 235, 0.95)';
      ctx.shadowBlur = 3.5 * u;
      for (const gl of GRID) {
        const gy = stripY + this._freqToY(gl.hz, stripH);
        ctx.fillStyle = 'rgba(84, 68, 50, 0.80)';
        ctx.fillText(gl.label, stripX + 5.5 * u, gy + 3.0 * u);
      }
      ctx.restore();
    } else {
      ctx.font = `italic 10px ${SERIF_STACK}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(84, 68, 50, 0.7)';
      ctx.fillText('blue = vocal-fold hum · red = lip roll', stripX + stripW - 6, stripY - 5);
      ctx.textAlign = 'left';
      ctx.font = `600 12px ${SERIF_STACK}`;
      ctx.fillStyle = 'rgba(42, 32, 24, 0.85)';
      ctx.fillText('BootsNCats', stripX, stripY - 6);
      const wW = ctx.measureText('BootsNCats').width;
      ctx.font = `italic 10px ${SERIF_STACK}`;
      ctx.fillStyle = 'rgba(84, 68, 50, 0.7)';
      ctx.fillText('· plate of the beatboxing voice', stripX + wW + 5, stripY - 6);
    }
    ctx.restore();
  }
}
