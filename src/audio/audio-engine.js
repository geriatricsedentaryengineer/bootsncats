/**
 * @fileoverview WebAudio Coordinator for the Human Beatbox Voice Instrument
 *
 * Streams ~4 ms articulatory frames into the BeatboxTractProcessor AudioWorklet, then runs the dry
 * voice through a close-miked "beatbox vocal mic" chain: proximity-effect low shelf (beatboxers
 * cup the mic, which is where the kick's chest-thump lives), a presence lift for hats, gentle tape
 * saturation, a punchy bus compressor, a small studio room and a transparent safety limiter.
 * A dry FFT analyser taps the worklet directly for the scientific sonogram.
 */

import { foldF0, lipOscF0, clamp } from '../driver/beatbox-patterns.js';

export class BeatboxAudioEngine {
  constructor() {
    this.ctx = null;
    this.workletNode = null;
    this.analyser = null;
    this.freqBins = null;
    this.isReady = false;
    this.isInitializing = false;

    this.telemetry = {
      f0V: 118.0,
      fLip: 30.0,
      ampV: 0.0,
      ampLip: 0.0,
      activeV: false,
      activeLip: false,
      ptpV: 0.4,
      ptpLip: 0.4,
      rmsV: 0.0,
      rmsM: 0.0,
      rmsOut: 0.0,
      p0: 0.0,
      p1: 0.0,
      p2: 0.0,
      ug: 0.0,
      un: 0.0,
      uv: 0.0,
      ut: 0.0,
      ul: 0.0,
      burstLips: 0.0,
      burstTip: 0.0,
      burstBack: 0.0,
      burstGlottis: 0.0,
      burstNose: 0.0,
      queueMs: 0.0,
    };

    this._pendingConfig = null;

    // I/O extensions
    this.outGain = null;
    this.mediaDest = null;
    this.micStream = null;
    this.micSource = null;
    this.micAnalyser = null;
    this.micBins = null;
    this.micTap = null;
    this.recTap = null;
    this.recChunks = null;
    this._tapModuleReady = null;
    this._fileSource = null;
  }

  /** Unlocks and initializes WebAudio on the first user gesture */
  async unlock() {
    if (this.isReady) {
      if (this.ctx && this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    if (this.isInitializing) return;
    this.isInitializing = true;

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive', sampleRate: 48000 });

      const workletUrl = new URL('./beatbox-worklet.js', import.meta.url).href;
      await this.ctx.audioWorklet.addModule(workletUrl);

      this.workletNode = new AudioWorkletNode(this.ctx, 'beatbox-tract-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      this.workletNode.port.onmessage = (e) => {
        if (e.data && e.data.type === 'telemetry') Object.assign(this.telemetry, e.data);
      };

      // Dry analyser (2048-pt for bass resolution down to ~40 Hz)
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.1;
      this.freqBins = new Uint8Array(this.analyser.frequencyBinCount);

      // Close-mic beatbox chain
      const subCut = this.ctx.createBiquadFilter();
      subCut.type = 'highpass';
      subCut.frequency.value = 32;
      subCut.Q.value = 0.7;

      const proximity = this.ctx.createBiquadFilter();
      proximity.type = 'lowshelf';
      proximity.frequency.value = 140;
      proximity.gain.value = 7.5;

      const boxy = this.ctx.createBiquadFilter();
      boxy.type = 'peaking';
      boxy.frequency.value = 420;
      boxy.Q.value = 1.1;
      boxy.gain.value = -2.5;

      const presence = this.ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 5200;
      presence.Q.value = 0.9;
      presence.gain.value = 2.2;

      const air = this.ctx.createBiquadFilter();
      air.type = 'lowpass';
      air.frequency.value = 15000;
      air.Q.value = 0.5;

      const drive = this.ctx.createWaveShaper();
      drive.curve = this._buildSaturationCurve(1.6);
      drive.oversample = '2x';

      const busComp = this.ctx.createDynamicsCompressor();
      busComp.threshold.value = -18;
      busComp.knee.value = 8;
      busComp.ratio.value = 3.5;
      busComp.attack.value = 0.006;
      busComp.release.value = 0.12;

      const makeup = this.ctx.createGain();
      makeup.gain.value = 1.35;

      const dryGain = this.ctx.createGain();
      dryGain.gain.value = 0.86;
      const wetGain = this.ctx.createGain();
      wetGain.gain.value = 0.14;
      const convolver = this.ctx.createConvolver();
      convolver.buffer = this._buildRoom(this.ctx, 0.5);
      const wetFilter = this.ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.value = 5200;

      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 2.0;
      limiter.ratio.value = 16.0;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.06;

      const fade = this.ctx.createGain();
      const t0 = this.ctx.currentTime;
      fade.gain.setValueAtTime(0.0001, t0);
      fade.gain.exponentialRampToValueAtTime(1.0, t0 + 0.025);

      this.workletNode.connect(this.analyser);
      this.workletNode.connect(subCut);
      subCut.connect(proximity);
      proximity.connect(boxy);
      boxy.connect(presence);
      presence.connect(air);
      air.connect(drive);
      drive.connect(busComp);
      busComp.connect(makeup);
      makeup.connect(dryGain);
      makeup.connect(convolver);
      convolver.connect(wetFilter);
      wetFilter.connect(wetGain);
      dryGain.connect(limiter);
      wetGain.connect(limiter);
      limiter.connect(fade);
      this.outGain = this.ctx.createGain();
      this.outGain.gain.value = 1.0;
      fade.connect(this.outGain);
      this.outGain.connect(this.ctx.destination);
      this.mixBus = this.ctx.createGain(); // model + file playback + metronome, for recording/video
      this.outGain.connect(this.mixBus);

      if (this.ctx.state === 'suspended') await this.ctx.resume();

      this.isReady = true;
      if (this._pendingConfig) {
        this.updateConfig(this._pendingConfig);
        this._pendingConfig = null;
      }
    } catch (err) {
      console.error('BeatboxAudioEngine initialization error:', err);
    } finally {
      this.isInitializing = false;
    }
  }

  _buildSaturationCurve(k) {
    const n = 2048;
    const curve = new Float32Array(n);
    const norm = Math.tanh(k);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(k * x) / norm;
    }
    return curve;
  }

  /** Small treated studio room (zero external assets, deterministic seed) */
  _buildRoom(ctx, durationSec) {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const buffer = ctx.createBuffer(2, length, rate);
    let seed = 0x2545f491;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed * 4.656612873077393e-10;
    };
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0.0;
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        const env = 0.7 * Math.exp(-t * 18.0) + 0.3 * Math.exp(-t * 7.5);
        lp += (0.42 - 0.22 * (t / durationSec)) * (rand() - lp);
        data[i] = lp * env * 0.34;
      }
      const taps = ch === 0 ? [0.0062, 0.0131, 0.0228] : [0.0071, 0.0149, 0.0251];
      const gains = [0.18, -0.1, 0.07];
      for (let k = 0; k < taps.length; k++) {
        const idx = Math.floor(taps[k] * rate);
        if (idx < length) data[idx] += gains[k];
      }
    }
    return buffer;
  }

  /** Performer anatomy constants */
  updateConfig(config) {
    if (!this.isReady || !this.workletNode) {
      this._pendingConfig = config;
      return;
    }
    this.workletNode.port.postMessage({ type: 'config', config });
  }

  /** Streams articulatory control frames [{dur, vec: Float32Array}] */
  pushFrames(frames, previewParams = null, perf = null) {
    if (!frames || frames.length === 0) return;
    if (!this.isReady || !this.workletNode) {
      if (previewParams && perf) this._computeOfflinePreview(previewParams, perf);
      return;
    }
    const buffers = frames.map((f) => f.vec.buffer);
    this.workletNode.port.postMessage({ type: 'frames', frames }, buffers);
  }

  /** Instant tactile impulse at a place of articulation */
  poke(place = 'lips', strength = 0.5) {
    if (this.isReady && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'poke', place, strength });
    }
  }

  // ------------------------------------------------------------------------------------------
  // I/O: mute, mic, recording, file playback, metronome
  // ------------------------------------------------------------------------------------------
  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** Approximate time from a model articulation to sound leaving the speakers */
  get outputLatency() {
    if (!this.ctx) return 0.04;
    return 0.03 + (this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0);
  }

  setModelMuted(muted) {
    if (!this.outGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.outGain.gain.cancelScheduledValues(t);
    this.outGain.gain.setTargetAtTime(muted ? 0.0 : 1.0, t, 0.015);
  }

  async _ensureTapModule() {
    if (!this._tapModuleReady) {
      const url = new URL('./tap-worklet.js', import.meta.url).href;
      this._tapModuleReady = this.ctx.audioWorklet.addModule(url);
    }
    return this._tapModuleReady;
  }

  _makeTap(onChunk, size = 1024) {
    const node = new AudioWorkletNode(this.ctx, 'tap-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { size },
    });
    node.port.onmessage = (e) => {
      if (e.data && e.data.type === 'chunk') onChunk(e.data);
    };
    // Keep the node pulled by the graph without making sound
    const sink = this.ctx.createGain();
    sink.gain.value = 0.0;
    node.connect(sink);
    sink.connect(this.ctx.destination);
    node._sink = sink;
    return node;
  }

  async startMic(onChunk) {
    await this.unlock();
    if (!this.isReady) throw new Error('Audio is not available');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser does not allow microphone access here (needs HTTPS or localhost).');
    }
    await this._ensureTapModule();
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false },
    });
    this.micSource = this.ctx.createMediaStreamSource(this.micStream);
    this.micAnalyser = this.ctx.createAnalyser();
    this.micAnalyser.fftSize = 2048;
    this.micAnalyser.smoothingTimeConstant = 0.1;
    this.micBins = new Uint8Array(this.micAnalyser.frequencyBinCount);
    this.micSource.connect(this.micAnalyser);
    this.micTap = this._makeTap(onChunk, 1024);
    this.micSource.connect(this.micTap);
    return this.ctx.sampleRate;
  }

  stopMic() {
    try {
      if (this.micTap) {
        this.micTap.port.postMessage({ type: 'active', value: false });
        this.micTap.disconnect();
        this.micTap._sink.disconnect();
      }
      if (this.micSource) this.micSource.disconnect();
      if (this.micStream) this.micStream.getTracks().forEach((t) => t.stop());
    } catch (_) {
      // already torn down
    }
    this.micTap = null;
    this.micSource = null;
    this.micStream = null;
    this.micAnalyser = null;
  }

  getMicSpectrum() {
    if (!this.micAnalyser) return null;
    this.micAnalyser.getByteFrequencyData(this.micBins);
    return { bins: this.micBins, nyquist: this.ctx.sampleRate * 0.5 };
  }

  /** Records everything you hear (model + file + metronome) to memory for WAV export */
  async startRecording() {
    await this.unlock();
    await this._ensureTapModule();
    this.recChunks = [];
    this.recTap = this._makeTap((c) => this.recChunks && this.recChunks.push(c.samples), 4096);
    this.mixBus.connect(this.recTap);
  }

  stopRecording() {
    if (!this.recTap) return null;
    this.recTap.port.postMessage({ type: 'active', value: false });
    try {
      this.mixBus.disconnect(this.recTap);
      this.recTap.disconnect();
      this.recTap._sink.disconnect();
    } catch (_) {
      // ignore
    }
    this.recTap = null;
    const chunks = this.recChunks || [];
    this.recChunks = null;
    const total = chunks.reduce((a, c) => a + c.length, 0);
    const out = new Float32Array(total);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return { samples: out, sampleRate: this.ctx.sampleRate };
  }

  /** MediaStream of the final mix (for video capture) */
  getOutputStream() {
    if (!this.ctx) return null;
    if (!this.mediaDest) {
      this.mediaDest = this.ctx.createMediaStreamDestination();
      this.mixBus.connect(this.mediaDest);
    }
    return this.mediaDest.stream;
  }

  async decodeFile(arrayBuffer) {
    await this.unlock();
    return await this.ctx.decodeAudioData(arrayBuffer);
  }

  playBuffer(buffer, when = 0, gain = 1.0) {
    this.stopBuffer();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(this.ctx.destination);
    g.connect(this.mixBus);
    src.start(when || this.ctx.currentTime);
    this._fileSource = src;
    this._fileGain = g;
    return src;
  }

  setFileGain(v) {
    if (this._fileGain) this._fileGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  stopBuffer() {
    if (this._fileSource) {
      try {
        this._fileSource.stop();
      } catch (_) {
        // not started
      }
      this._fileSource = null;
    }
  }

  /** Metronome tick at AudioContext time `when` */
  click(when, accent = false) {
    if (!this.ctx) return;
    const t = Math.max(when, this.ctx.currentTime);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1180;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.22, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(g);
    g.connect(this.ctx.destination);
    g.connect(this.mixBus);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  getSpectrum() {
    if (!this.isReady || !this.analyser || !this.freqBins) return null;
    this.analyser.getByteFrequencyData(this.freqBins);
    return { bins: this.freqBins, nyquist: this.ctx.sampleRate * 0.5 };
  }

  /** Silent telemetry estimate before audio is unlocked (keeps labels & traces meaningful) */
  _computeOfflinePreview(p, perf) {
    const t = this.telemetry;
    const gap = p.foldGap;
    let ptp = 0.26 + 0.1 * Math.max(0, p.foldTension + 0.6);
    if (gap > 0.06) ptp *= 1 + 40 * (gap - 0.06) ** 2;
    if (gap < -0.04) ptp *= 1 + 25 * (-0.04 - gap);
    t.ptpV = ptp;
    t.f0V = foldF0(perf, p.foldTension, p.pLung);
    t.fLip = lipOscF0(perf, p.lipTension);
    t.activeV = Math.abs(p.pLung) > ptp && gap < 0.3 && gap > -0.06;
    const lipSealed = p.lipAp > -1.6 && p.lipAp < 1.5 && p.lipTension <= 1.2;
    const ptpL = (0.28 + 0.42 * p.lipTension) * (1 + 1.8 * Math.max(0, -p.lipAp - 0.4));
    t.ptpLip = ptpL;
    t.activeLip = lipSealed && p.velum < 0.3 && Math.abs(p.pLung) > ptpL * 1.1;
    t.ampV = t.activeV ? 0.8 : 0.0;
    t.ampLip = t.activeLip ? 0.8 : 0.0;
    t.rmsV = 0.0;
    t.rmsM = 0.0;
    t.rmsOut = 0.0;
    const sealedMouth = p.lipAp <= 0 || p.tongueTip <= 0 || p.tongueBack <= 0;
    t.p2 = sealedMouth ? clamp(p.pLung, -1.8, 2.8) * 0.5 : 0.0;
    t.p0 = clamp(p.pLung, -1.8, 2.8) * 0.4;
    t.p1 = t.p2;
  }
}
