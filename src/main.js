/**
 * @fileoverview Entrypoint for BootsNCats — the interactive physical beatbox vocal-tract instrument
 */

import { BeatboxAudioEngine } from './audio/audio-engine.js';
import { VocalTractModel } from './physics/vocal-tract-model.js';
import { BeatboxAnatomicalRenderer } from './render/anatomical-renderer.js';
import { FloatingLabelsRenderer } from './render/floating-labels.js';
import { BioacousticKymograph } from './render/kymograph.js';
import { TactileController } from './interaction/tactile-controller.js';
import { BeatPadEngine } from './synth/beatpad-engine.js';
import { StudioPanel } from './studio/studio-panel.js';

class BootsNCatsApp {
  constructor() {
    this.canvas = document.getElementById('tract-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.audio = new BeatboxAudioEngine();
    this.model = new VocalTractModel();
    this.synth = new BeatPadEngine(this.model, this.audio);
    this.model.synthEngine = this.synth;
    this.synth.mountUI(document.body);
    this.anatRenderer = new BeatboxAnatomicalRenderer(this.model);
    this.labelsRenderer = new FloatingLabelsRenderer(this.model);
    this.kymograph = new BioacousticKymograph();
    this.controller = new TactileController(this.canvas, this.model, this.audio, this.anatRenderer, this.labelsRenderer);
    this.studio = new StudioPanel({ model: this.model, audio: this.audio, synth: this.synth, canvas: this.canvas });

    this.dpr = 1;
    this.lastTimestamp = performance.now();
    this.model.onLayoutChange = () => this._applyCssVars();

    window.addEventListener('resize', () => this.resize());
    this.resize();

    requestAnimationFrame((ts) => this.loop(ts));
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.model.setViewport(w, h);
    this._applyCssVars();
  }

  _applyCssVars() {
    const lay = this.model.layout;
    const u = lay.uiScale || 1;
    const root = document.documentElement.style;
    root.setProperty('--u', u.toFixed(4));
    if (lay.isPortrait) {
      const h = lay.height;
      root.setProperty('--safe-side', `${lay.safeSide}px`);
      root.setProperty('--synth-bottom', `${Math.round(h - lay.kymoY + 6 * u)}px`);
      root.setProperty('--synth-top-clear', `${Math.round(lay.selectorY + lay.selectorH + 8 * u)}px`);
    }
  }

  renderSingleFrame(dt) {
    this.model.step(dt, this.audio.telemetry);

    if (this.model.consumeConfigDirty()) this.audio.updateConfig(this.model.getAudioConfig());
    const frames = this.model.drainParamFrames();
    this.audio.pushFrames(frames, this.model.getAudioParams(), this.model.currentPerformer);

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const { width, height } = this.model.layout;
    this.anatRenderer.render(ctx, dt, this.audio.telemetry);
    this.labelsRenderer.render(ctx, dt, this.audio.telemetry);
    this.kymograph.render(ctx, width, height, this.model, this.audio, dt);
    ctx.restore();
    this.studio.frame(dt);
  }

  loop(timestamp) {
    const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTimestamp) * 0.001));
    this.lastTimestamp = timestamp;
    this.renderSingleFrame(dt);
    requestAnimationFrame((ts) => this.loop(ts));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new BootsNCatsApp();
});
