/**
 * @fileoverview Generic audio tap: forwards mono chunks (with their AudioContext timestamp) to the
 * main thread. Used for the microphone (beat analyzer) and for recording BootsNCats' output to WAV.
 */

class TapProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.size = (options && options.processorOptions && options.processorOptions.size) || 1024;
    this.buf = new Float32Array(this.size);
    this.n = 0;
    this.active = true;
    this.port.onmessage = (e) => {
      if (e.data && e.data.type === 'active') this.active = Boolean(e.data.value);
    };
  }

  process(inputs) {
    const inp = inputs[0];
    if (this.active && inp && inp.length > 0 && inp[0]) {
      const a = inp[0];
      const b = inp.length > 1 ? inp[1] : null;
      for (let i = 0; i < a.length; i++) {
        this.buf[this.n++] = b ? 0.5 * (a[i] + b[i]) : a[i];
        if (this.n >= this.size) {
          const time = currentTime + (i - (this.size - 1)) / sampleRate;
          this.port.postMessage({ type: 'chunk', samples: this.buf, time }, [this.buf.buffer]);
          this.buf = new Float32Array(this.size);
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('tap-processor', TapProcessor);
