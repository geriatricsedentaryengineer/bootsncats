/**
 * @fileoverview Entrypoint for BootsNCats — the interactive physical beatbox vocal-tract instrument,
 * presented in the light "clinical glass" shell with the realistic live anatomy plate.
 */

import { BeatboxAudioEngine } from './audio/audio-engine.js';
import { VocalTractModel } from './physics/vocal-tract-model.js';
import { BeatboxAnatomicalRenderer } from './render/anatomical-renderer.js';
import { FloatingLabelsRenderer } from './render/floating-labels.js';
import { BioacousticKymograph } from './render/kymograph.js';
import { TactileController } from './interaction/tactile-controller.js';
import { BeatPadEngine } from './synth/beatpad-engine.js';
import { StudioPanel } from './studio/studio-panel.js';
import { AppShell } from './ui/app-shell.js';

/** Window size (CSS px) at which the UI is drawn at 100%; smaller desktop windows scale down */
const UI_REF_W = 1650;
const UI_REF_H = 890;
/** Never shrink the UI below this, to keep text readable */
const UI_MIN_SCALE = 0.75;

class BootsNCatsApp {
  constructor() {
    this.canvas = document.getElementById('tract-canvas');
    this.ctx = this.canvas.getContext('2d');

    this.audio = new BeatboxAudioEngine();
    this.model = new VocalTractModel();
    this.synth = new BeatPadEngine(this.model, this.audio);
    this.model.synthEngine = this.synth;
    this.anatRenderer = new BeatboxAnatomicalRenderer(this.model);
    this.labelsRenderer = new FloatingLabelsRenderer(this.model);
    this.controller = new TactileController(this.canvas, this.model, this.audio, this.anatRenderer, this.labelsRenderer);
    this.studio = new StudioPanel({ model: this.model, audio: this.audio, synth: this.synth, canvas: this.canvas });
    if (this.studio.toggleBtn) this.studio.toggleBtn.style.display = 'none';

    this.shell = new AppShell({ model: this.model, audio: this.audio, synth: this.synth, studio: this.studio, labels: this.labelsRenderer });
    this.synth.mountUI(document.body);
    this.kymograph = new BioacousticKymograph(this.shell.specCanvas);

    this.dpr = 1;
    this._stageKey = '';
    this.lastTimestamp = performance.now();
    this.model.onLayoutChange = () => {
      this._stageKey = '';
    };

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
    // UI density: on landscape desktop windows smaller than the reference size the panels,
    // text and callout cards scale down together (like browser zoom), so the anatomy keeps
    // its room. Phones / portrait keep their own layout at full size.
    const desktop = w >= 900 && h <= w * 1.05;
    this.uiScale = desktop ? Math.min(1, Math.max(UI_MIN_SCALE, Math.min(w / UI_REF_W, h / UI_REF_H))) : 1;
    document.documentElement.style.setProperty('--ui-scale', this.uiScale.toFixed(4));
    this._stageKey = '';
    this._syncStage();
  }

  /** Fit the anatomy into the free stage rectangle between the panels */
  _syncStage() {
    const st = this.shell.getStageRect();
    const key = `${window.innerWidth}|${window.innerHeight}|${this.uiScale}|${Math.round(st.x)}|${Math.round(st.y)}|${Math.round(st.w)}|${Math.round(st.h)}`;
    if (key === this._stageKey) return;
    this._stageKey = key;
    this.model.setViewport(window.innerWidth, window.innerHeight, st, this.uiScale);
    document.documentElement.classList.toggle('is-portrait', this.model.layout.isPortrait);
  }

  renderSingleFrame(dt) {
    this._syncStage();
    this.model.step(dt, this.audio.telemetry);

    if (this.model.consumeConfigDirty()) this.audio.updateConfig(this.model.getAudioConfig());
    const frames = this.model.drainParamFrames();
    this.audio.pushFrames(frames, this.model.getAudioParams(), this.model.currentPerformer);

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.anatRenderer.render(ctx, dt, this.audio.telemetry);
    this.labelsRenderer.render(ctx, dt, this.audio.telemetry);
    ctx.restore();
    this.kymograph.render(this.model, this.audio, dt);
    this.shell.frame(dt);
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
