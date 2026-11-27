/**
 * @fileoverview Tiny DOM helpers + shared widgets for the BootsNCats Studio drawer.
 */

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

export function btn(label, onClick, cls = '') {
  return h('button', { type: 'button', class: `st-btn ${cls}`.trim(), onclick: (e) => { onClick(e); e.currentTarget.blur(); } }, label);
}

export function section(title, sub = null) {
  const body = h('div', { class: 'st-sec-body' });
  const el = h('section', { class: 'st-sec' }, h('h3', { class: 'st-sec-title' }, title), sub ? h('p', { class: 'st-sub' }, sub) : null, body);
  return { el, body };
}

export function selectEl(options, value, onChange) {
  const s = h('select', { class: 'st-select' });
  for (const o of options) {
    const opt = h('option', { value: o.value }, o.label);
    if (String(o.value) === String(value)) opt.selected = true;
    s.appendChild(opt);
  }
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

export function rangeEl(label, min, max, step, value, fmt, onInput) {
  const out = h('output', {}, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    out.textContent = fmt(v);
    onInput(v);
  });
  const wrap = h('label', { class: 'st-range' }, h('span', {}, label), input, out);
  wrap.input = input;
  wrap.output = out;
  wrap.set = (v) => {
    input.value = String(v);
    out.textContent = fmt(v);
  };
  return wrap;
}

export function checkEl(label, checked, onChange) {
  const input = h('input', { type: 'checkbox' });
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onChange(input.checked));
  const wrap = h('label', { class: 'st-check' }, input, h('span', {}, label));
  wrap.input = input;
  return wrap;
}

export function row(...children) {
  return h('div', { class: 'st-row' }, ...children);
}

/** Scrolling log-frequency mini spectrogram for practice comparisons */
export class MiniSpectrogram {
  constructor(width = 300, height = 64, color = '68, 52, 36') {
    this.canvas = h('canvas', { class: 'st-spec', width, height });
    this.ctx = this.canvas.getContext('2d');
    this.color = color;
    this.clear();
  }

  clear() {
    this.x = 0;
    this.ctx.fillStyle = '#FBF6EB';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Draw one column at fraction `u` (0..1) of the strip */
  pushAt(u, spec) {
    if (!spec) return;
    const { bins, nyquist } = spec;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const x = Math.floor(Math.max(0, Math.min(0.999, u)) * W);
    const n = bins.length;
    for (let y = 0; y < H; y++) {
      const norm = 1 - y / (H - 1);
      const f = 40 * Math.exp(norm * Math.log(12000 / 40));
      const b = Math.min(n - 1, Math.floor((f / nyquist) * n));
      const mag = bins[b] / 255;
      if (mag > 0.12) {
        this.ctx.fillStyle = `rgba(${this.color}, ${Math.min(0.9, (mag - 0.12) * 1.1).toFixed(3)})`;
        this.ctx.fillRect(x, y, 2, 1);
      }
    }
  }

  marker(u, color, label) {
    const W = this.canvas.width;
    const x = Math.floor(u * W);
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, 0, 1.5, this.canvas.height);
    if (label) {
      this.ctx.font = '600 9px ui-monospace, Menlo, monospace';
      this.ctx.fillText(label, x + 2, 10);
    }
  }
}

export const SOUND_COLORS = {
  kick: '#9E3820',
  snare: '#C8742A',
  hat: '#2E6B7E',
  openHat: '#4A8DA0',
  inK: '#1C4F86',
  click: '#3F7F4A',
  rim: '#7A3E8E',
  lipRoll: '#B8462E',
  throat: '#5C4A2E',
  vox: '#8A6A3A',
};

export function soundColor(id) {
  return SOUND_COLORS[id] || '#5A4938';
}
