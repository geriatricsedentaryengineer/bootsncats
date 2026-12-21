/**
 * @fileoverview BootsNCats app shell — light "clinical glass" chrome around the live anatomy:
 * header (brand, search, mute, X-ray layers, mode tabs, labels, fullscreen, menu), the
 * "Now showing" sound card, and the bottom dock (play, pattern picker, live step strip,
 * slow-motion speeds, mic mirror) with the sonogram ribbon.
 */

import { PATTERN_PRESETS, SOUNDS, SOUND_INFO } from '../driver/beatbox-patterns.js';
import { PAD_DEFS } from '../synth/beatpad-engine.js';

const COLORS = {
  kick: '#E0533D',
  snare: '#F59E0B',
  hat: '#38BDF8',
  openHat: '#7DD3FC',
  inK: '#6366F1',
  click: '#34D399',
  rim: '#A78BFA',
  kick808: '#F43F5E',
  lipRoll: '#FB7185',
  throat: '#B45309',
  inHat: '#0EA5E9',
  snort: '#64748B',
};

export function soundColor(id) {
  return COLORS[id] || '#94A3B8';
}

const ICONS = {
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  sound: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 8.5a5 5 0 010 7"/><path d="M19.5 6a8.5 8.5 0 010 12"/></svg>',
  muted: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
  layers: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
  tag: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8" r="1.5"/></svg>',
  expand: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  menu: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 9h14M5 15h9"/></svg>',
  mic: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>',
  prev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
};

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

function roundBtn(icon, label) {
  const b = el('button', 'sh-round', ICONS[icon]);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  return b;
}

export class AppShell {
  constructor({ model, audio, synth, studio, labels }) {
    this.model = model;
    this.audio = audio;
    this.synth = synth;
    this.studio = studio;
    this.labels = labels;
    this.muted = false;
    this.cardId = null;
    this._stepKey = '';
    this._stepMaps = new WeakMap();
    this._build();
    this.showCard('kick');
  }

  // ------------------------------------------------------------------------------------------
  _build() {
    const shell = el('div', 'sh-shell');
    shell.id = 'shell';

    // Header
    const header = el('header', 'sh-header');
    const left = el('div', 'sh-hleft');
    left.appendChild(el('div', 'sh-brand', 'Boots<span>N</span>Cats'));
    this.searchBtn = roundBtn('search', 'Search sounds');
    this.muteBtn = roundBtn('sound', 'Mute');
    this.layersBtn = roundBtn('layers', 'X-ray layers');
    left.append(this.searchBtn, this.muteBtn, this.layersBtn);
    const tabs = el('nav', 'sh-tabs');
    tabs.setAttribute('aria-label', 'Mode');
    this.tabBtns = new Map();
    for (const [id, label] of [['explore', 'Explore'], ['learn', 'Learn'], ['practice', 'Practice'], ['create', 'Create'], ['lab', 'Lab']]) {
      const b = el('button', 'sh-tab', label);
      b.type = 'button';
      b.addEventListener('click', () => {
        if (id === 'explore') this.studio.setOpen(false);
        else this.studio.showTab(id);
        b.blur();
      });
      tabs.appendChild(b);
      this.tabBtns.set(id, b);
    }
    const right = el('div', 'sh-hright');
    this.labelsBtn = roundBtn('tag', 'Show or hide labels');
    this.fullBtn = roundBtn('expand', 'Full screen');
    this.menuBtn = roundBtn('menu', 'Open the Studio');
    right.append(this.labelsBtn, this.fullBtn, this.menuBtn);
    header.append(left, tabs, right);

    // Sound card
    const card = el('aside', 'sh-card');
    card.setAttribute('aria-label', 'Sound card');
    card.innerHTML = `
      <div class="sh-card-top"><span class="sh-eyebrow">NOW SHOWING</span><span class="sh-chip" data-k="key"></span></div>
      <div class="sh-card-head"><div class="sh-glyph" data-k="glyph"></div><div><h1 data-k="name"></h1><div class="sh-sub" data-k="meta"></div></div></div>
      <div>
        <div class="sh-eyebrow">GESTURE TIMELINE</div>
        <div class="sh-phases"><span>Seal</span><span>Build</span><span>Release</span><span>Tail</span></div>
        <canvas class="sh-spark" width="300" height="70" aria-label="Live mouth and throat pressure"></canvas>
      </div>
      <div class="sh-place" data-k="place"></div>
      <ol class="sh-how" data-k="how"></ol>
      <div class="sh-card-actions">
        <button type="button" class="sh-btn dark" data-a="slow">Slow motion ×0.1</button>
        <button type="button" class="sh-btn" data-a="step">Step through</button>
        <button type="button" class="sh-btn" data-a="try">Coach &amp; mic</button>
      </div>`;
    this.card = card;
    this.cardEls = {};
    for (const e of card.querySelectorAll('[data-k]')) this.cardEls[e.dataset.k] = e;
    this.phaseEls = Array.from(card.querySelectorAll('.sh-phases span'));
    this.spark = card.querySelector('.sh-spark');
    card.querySelector('[data-a="slow"]').addEventListener('click', (e) => {
      this.studio.playSound(this.cardId, { slow: 0.1 });
      e.currentTarget.blur();
    });
    card.querySelector('[data-a="step"]').addEventListener('click', (e) => {
      this.studio.openStepThrough(this.cardId);
      e.currentTarget.blur();
    });
    card.querySelector('[data-a="try"]').addEventListener('click', (e) => {
      this.studio.showTab('learn');
      this.studio.learn.showCoach(this.cardId);
      e.currentTarget.blur();
    });

    // Stage + right spacer
    this.stage = el('div', 'sh-stage');
    this.stage.id = 'stage';
    const rightSpace = el('div', 'sh-rightspace');

    // Dock
    const dockWrap = el('footer', 'sh-dockwrap');
    const specWrap = el('div', 'sh-specwrap');
    this.specCanvas = el('canvas', 'sh-spec');
    this.specCanvas.setAttribute('aria-label', 'Live sonogram');
    specWrap.appendChild(this.specCanvas);
    const dock = el('div', 'sh-dock');
    this.playBtn = el('button', 'sh-play', '▶');
    this.playBtn.type = 'button';
    this.playBtn.setAttribute('aria-label', 'Play or pause');
    const patNav = el('div', 'sh-patnav');
    this.prevBtn = el('button', 'sh-arrow', ICONS.prev);
    this.prevBtn.type = 'button';
    this.prevBtn.setAttribute('aria-label', 'Previous pattern');
    this.patBtn = el('button', 'sh-patbtn', '<b></b><span></span>');
    this.patBtn.type = 'button';
    this.patBtn.setAttribute('aria-label', 'Choose a beat pattern');
    this.nextBtn = el('button', 'sh-arrow', ICONS.next);
    this.nextBtn.type = 'button';
    this.nextBtn.setAttribute('aria-label', 'Next pattern');
    patNav.append(this.prevBtn, this.patBtn, this.nextBtn);
    this.steps = el('div', 'sh-steps');
    this.stepEls = [];
    for (let i = 0; i < 16; i++) {
      const s = el('div', `sh-step${i % 4 === 0 ? ' beat' : ''}`);
      this.steps.appendChild(s);
      this.stepEls.push(s);
    }
    const speeds = el('div', 'sh-speeds');
    this.speedBtns = [1, 0.5, 0.25, 0.1].map((v) => {
      const b = el('button', 'sh-speed', `×${v}`);
      b.type = 'button';
      b.addEventListener('click', () => {
        this.model.setTimeScale(v);
        b.blur();
      });
      speeds.appendChild(b);
      return { v, b };
    });
    this.micBtn = el('button', 'sh-round sm', ICONS.mic);
    this.micBtn.type = 'button';
    this.micBtn.setAttribute('aria-label', 'Mic mirror');
    this.micBtn.title = 'Mic mirror: the anatomy copies you';
    dock.append(this.playBtn, patNav, this.steps, speeds, this.micBtn);
    dockWrap.append(specWrap, dock);
    this.dockWrap = dockWrap;

    shell.append(header, card, this.stage, rightSpace, dockWrap);
    document.body.appendChild(shell);

    // Popovers
    this.pop = el('div', 'sh-pop');
    this.pop.hidden = true;
    document.body.appendChild(this.pop);
    document.addEventListener('pointerdown', (e) => {
      if (!this.pop.hidden && !this.pop.contains(e.target) && !e.target.closest('.sh-round, .sh-patbtn')) this._closePop();
    });

    // Wiring
    this.playBtn.addEventListener('click', (e) => {
      this.audio.unlock();
      if (this.model.scorePattern) this.model.stopScore();
      else this.model.toggleDriver();
      e.currentTarget.blur();
    });
    this.prevBtn.addEventListener('click', (e) => {
      this.audio.unlock();
      this.model.cyclePattern(-1);
      e.currentTarget.blur();
    });
    this.nextBtn.addEventListener('click', (e) => {
      this.audio.unlock();
      this.model.cyclePattern(1);
      e.currentTarget.blur();
    });
    this.patBtn.addEventListener('click', () => this._openPatterns());
    this.micBtn.addEventListener('click', (e) => {
      this.studio.practice.toggleMirror();
      e.currentTarget.blur();
    });
    this.searchBtn.addEventListener('click', () => this._openSearch());
    this.layersBtn.addEventListener('click', () => this._openLayers());
    this.muteBtn.addEventListener('click', (e) => {
      this.audio.unlock();
      this.muted = !this.muted;
      this.audio.setModelMuted(this.muted);
      this.muteBtn.innerHTML = this.muted ? ICONS.muted : ICONS.sound;
      this.muteBtn.classList.toggle('active', this.muted);
      e.currentTarget.blur();
    });
    this.labelsBtn.addEventListener('click', (e) => {
      this.labels.hidden = !this.labels.hidden;
      this.labelsBtn.classList.toggle('active', this.labels.hidden);
      e.currentTarget.blur();
    });
    this.fullBtn.addEventListener('click', (e) => {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else document.documentElement.requestFullscreen?.().catch(() => {});
      e.currentTarget.blur();
    });
    this.menuBtn.addEventListener('click', (e) => {
      this.studio.setOpen(!this.studio.open);
      e.currentTarget.blur();
    });
    for (const n of [header, card, dockWrap]) n.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.audio.unlock();
    });
  }

  // ------------------------------------------------------------------------------------------
  _anchorPop(btn) {
    // getBoundingClientRect is in screen px; the popover's own left/top/size are in its
    // zoomed (--ui-scale) units, so convert between the two.
    const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    const r = btn.getBoundingClientRect();
    this.pop.hidden = false;
    const pw = this.pop.offsetWidth * z;
    const ph = this.pop.offsetHeight * z;
    let x = r.left;
    let y = r.bottom + 8;
    if (y + ph > window.innerHeight - 8) y = r.top - ph - 8;
    x = Math.min(Math.max(8, x), window.innerWidth - pw - 8);
    this.pop.style.left = `${x / z}px`;
    this.pop.style.top = `${Math.max(8, y) / z}px`;
  }

  _closePop() {
    this.pop.hidden = true;
    this.pop.innerHTML = '';
  }

  _openPatterns() {
    if (!this.pop.hidden) return this._closePop();
    this.pop.innerHTML = '';
    const title = el('div', 'sh-pop-title', 'Beat patterns');
    this.pop.appendChild(title);
    PATTERN_PRESETS.forEach((p, i) => {
      const b = el('button', `sh-pop-item${i === this.model.activePatternIndex && !this.model.scorePattern ? ' active' : ''}`);
      b.type = 'button';
      b.innerHTML = `<span class="sh-pop-glyph">${p.glyph}</span><span><b>${p.commonName}</b><small>${p.isBeatPad ? p.subtitle : `${p.subtitle} · ${p.bpm} BPM`}</small></span>`;
      b.addEventListener('click', () => {
        this.audio.unlock();
        this.model.selectPattern(i);
        this._closePop();
      });
      this.pop.appendChild(b);
    });
    this._anchorPop(this.patBtn);
    return null;
  }

  _openSearch() {
    if (!this.pop.hidden) return this._closePop();
    this.pop.innerHTML = '';
    const input = el('input', 'sh-pop-input');
    input.placeholder = 'Search sounds — kick, snare, inward…';
    const list = el('div', 'sh-pop-list');
    const render = () => {
      const q = input.value.trim().toLowerCase();
      list.innerHTML = '';
      for (const id of Object.keys(SOUNDS)) {
        const s = SOUNDS[id];
        const info = SOUND_INFO[id] || {};
        const hay = `${s.name} ${s.glyph} ${(info.words || []).join(' ')} ${info.mechanism || ''}`.toLowerCase();
        if (q && !hay.includes(q)) continue;
        const b = el('button', 'sh-pop-item');
        b.type = 'button';
        b.innerHTML = `<span class="sh-pop-glyph">${s.glyph}</span><span><b>${s.name}</b><small>${info.ipa || ''} · ${info.mechanism || ''}</small></span>`;
        b.addEventListener('click', () => {
          this.audio.unlock();
          this.showCard(id);
          this.studio.playSound(id);
        });
        list.appendChild(b);
      }
    };
    input.addEventListener('input', render);
    this.pop.append(input, list);
    render();
    this._anchorPop(this.searchBtn);
    input.focus();
    return null;
  }

  _openLayers() {
    if (!this.pop.hidden) return this._closePop();
    this.pop.innerHTML = '';
    this.pop.appendChild(el('div', 'sh-pop-title', 'X-ray layers'));
    const ov = this.model.overlays;
    for (const [k, label] of [['airflow', 'Airflow particles'], ['pressure', 'Pressure tint (red squeeze · blue suction)'], ['muscles', 'Muscle activity glow'], ['phonetics', 'Phonetic tags']]) {
      const row = el('label', 'sh-pop-check');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(ov[k]);
      cb.addEventListener('change', () => {
        ov[k] = cb.checked;
      });
      row.append(cb, document.createTextNode(label));
      this.pop.appendChild(row);
    }
    this._anchorPop(this.layersBtn);
    return null;
  }

  // ------------------------------------------------------------------------------------------
  showCard(id) {
    if (!SOUNDS[id] || id === this.cardId) return;
    this.cardId = id;
    const s = SOUNDS[id];
    const info = SOUND_INFO[id] || {};
    const pad = PAD_DEFS.find((p) => p.sound === id);
    const col = soundColor(id);
    this.cardEls.key.textContent = pad ? `Key ${pad.label}` : s.glyph;
    this.cardEls.glyph.textContent = s.glyph;
    this.cardEls.glyph.style.background = `${col}22`;
    this.cardEls.glyph.style.color = '#18202B';
    this.cardEls.name.textContent = s.name;
    this.cardEls.meta.textContent = `${info.ipa || ''} · ${info.mechanism || ''}`;
    this.cardEls.place.innerHTML = `<b>Where</b> ${info.place || '—'}`;
    this.cardEls.how.innerHTML = '';
    for (const step of (info.how || []).slice(0, 4)) {
      const li = document.createElement('li');
      li.textContent = step;
      this.cardEls.how.appendChild(li);
    }
  }

  _drawSpark() {
    const cv = this.spark;
    const ctx = cv.getContext('2d');
    const W = cv.width;
    const H = cv.height;
    ctx.clearRect(0, 0, W, H);
    const hist = this.model.pressureHistory;
    const n = Math.min(hist.length, 150);
    const start = hist.length - n;
    const Y = (v) => H * 0.62 - Math.max(-1.6, Math.min(2.6, v)) * (H * 0.22);
    ctx.strokeStyle = '#CBD3DC';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(0, Y(0));
    ctx.lineTo(W, Y(0));
    ctx.stroke();
    ctx.setLineDash([]);
    const line = (key, col, wdt, fill) => {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i / Math.max(1, 149)) * W;
        const y = Y(hist[start + i][key]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = wdt;
      ctx.stroke();
      if (fill && n > 1) {
        ctx.lineTo(((n - 1) / 149) * W, Y(0));
        ctx.lineTo(0, Y(0));
        ctx.closePath();
        ctx.fillStyle = 'rgba(232, 163, 23, 0.12)';
        ctx.fill();
      }
    };
    line('p0', 'rgba(124, 92, 230, 0.6)', 1.2, false);
    line('p2', '#E8A317', 2.2, true);
    const last = hist[hist.length - 1] || { p2: 0 };
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#18202B';
    ctx.textAlign = 'right';
    ctx.fillText(`${last.p2 >= 0 ? '+' : ''}${last.p2.toFixed(2)} kPa`, W - 2, 12);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#5B6675';
    ctx.font = '400 10px Inter, system-ui, sans-serif';
    ctx.fillText('mouth (amber) · throat (violet)', 2, H - 3);
  }

  _stepMap(pattern) {
    let m = this._stepMaps.get(pattern);
    if (m) return m;
    const total = Math.max(1, Math.round(pattern.cycleDuration / pattern.stepDur));
    m = new Array(total).fill(null);
    for (const ev of pattern.events) {
      const raw = ev.step != null ? ev.step : (ev.time || 0) / pattern.stepDur;
      const st = ((Math.floor(raw + 1e-6) % total) + total) % total;
      if (!m[st]) m[st] = ev.sound;
    }
    this._stepMaps.set(pattern, m);
    return m;
  }

  frame() {
    const m = this.model;
    // Sound card follows the most recent gesture
    if (m.activeSound && m.activeSound.id !== this.cardId && SOUNDS[m.activeSound.id] && !SOUNDS[m.activeSound.id].custom) this.showCard(m.activeSound.id);
    let phase = -1;
    if (m.activeSound && m.activeSound.id === this.cardId) {
      const def = SOUNDS[this.cardId];
      const lt = m.activeSound.lt;
      const L = def.len({ punch: 0.6, decay: 0.4, grit: 0, breath: 0.9, perf: m.currentPerformer });
      if (lt < -def.pre * 0.5) phase = 0;
      else if (lt < 0) phase = 1;
      else if (lt < 0.015) phase = 2;
      else if (lt < L + 0.03) phase = 3;
    }
    this.phaseEls.forEach((e, i) => e.classList.toggle('on', i === phase));
    this._drawSpark();

    // Transport
    const sp = m.scorePattern;
    const pat = sp || m.currentPattern;
    const playing = Boolean(sp) || m.driverPlaying;
    this.playBtn.textContent = playing ? '❚❚' : '▶';
    const perf = m.currentPerformer;
    const name = sp ? sp.commonName || 'Score' : pat.commonName;
    const sub = `${Math.round(pat.bpm || 0)} BPM · ${perf.label}`;
    const key = `${name}|${sub}`;
    if (key !== this._patKey) {
      this._patKey = key;
      this.patBtn.querySelector('b').textContent = name;
      this.patBtn.querySelector('span').textContent = sub;
    }
    for (const { v, b } of this.speedBtns) b.classList.toggle('active', Math.abs(m.timeScale - v) < 1e-3);
    this.micBtn.classList.toggle('active', Boolean(this.studio.practice.mirrorOn));

    // Step strip
    if (pat && pat.stepDur && pat.events) {
      const map = this._stepMap(pat);
      const t = sp ? m.scoreTime : m.driverTime;
      const cyc = pat.cycleDuration;
      const tl = ((t % cyc) + cyc) % cyc;
      const cur = playing ? Math.floor(tl / pat.stepDur) % map.length : -1;
      const bar = cur >= 0 ? Math.floor(cur / 16) : 0;
      const k2 = `${map.length}|${bar}|${cur}|${playing}|${this._patKey}`;
      if (k2 !== this._stepKey) {
        this._stepKey = k2;
        for (let i = 0; i < 16; i++) {
          const idx = bar * 16 + i;
          const snd = idx < map.length ? map[idx] : null;
          const e = this.stepEls[i];
          const now = idx === cur;
          e.textContent = snd ? SOUNDS[snd]?.glyph || '' : '';
          const col = snd ? soundColor(snd) : null;
          e.style.background = col ? (now ? col : `${col}2E`) : now ? '#CBD3DC' : '';
          e.style.color = now && col ? '#FFFFFF' : '';
          e.classList.toggle('now', now);
        }
      }
    }

    // Tabs
    const active = this.studio.open ? this.studio.activeTab : 'explore';
    for (const [id, b] of this.tabBtns) b.classList.toggle('active', id === active);
    this.menuBtn.classList.toggle('active', this.studio.open);
  }

  /** Free rectangle for the anatomy (CSS px) */
  getStageRect() {
    const r = this.stage.getBoundingClientRect();
    let bottom = r.bottom;
    const pad = document.getElementById('beatpad-sidebar');
    const narrow = window.innerWidth < 900;
    if (pad && narrow && !pad.classList.contains('is-hidden')) {
      const pr = pad.getBoundingClientRect();
      if (pr.height > 0) bottom = Math.min(bottom, pr.top - 6);
    }
    return { x: r.left, y: r.top, w: r.width, h: Math.max(120, bottom - r.top) };
  }
}
