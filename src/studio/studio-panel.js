/**
 * @fileoverview BootsNCats Studio — the learning, practice, creation and lab drawer.
 */

import { SOUNDS } from '../driver/beatbox-patterns.js';
import { parseBeatText } from '../learn/beat-text.js';
import { MicSession } from '../analysis/mic-session.js';
import { readHashState } from '../io/share.js';
import { h } from './ui.js';
import { CopyMe } from './practice-engine.js';
import { LearnTab } from './learn-tab.js';
import { PracticeTab } from './practice-tab.js';
import { CreateTab } from './create-tab.js';
import { LabTab } from './lab-tab.js';

const TABS = [
  { id: 'learn', label: 'Learn' },
  { id: 'practice', label: 'Practice' },
  { id: 'create', label: 'Create' },
  { id: 'lab', label: 'Lab' },
];

export class StudioPanel {
  constructor({ model, audio, synth, canvas }) {
    this.model = model;
    this.audio = audio;
    this.synth = synth;
    this.canvas = canvas;
    this.mic = new MicSession(audio);
    this.copyMe = new CopyMe({ model, audio, mic: this.mic });
    this.open = false;
    this.activeTab = 'learn';
    this._slowRestore = null;

    this.toggleBtn = h('button', { type: 'button', id: 'studio-toggle', title: 'Open the BootsNCats Studio (learn, practice, create, lab)' }, '☰ Studio');
    this.toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setOpen(!this.open);
      e.currentTarget.blur();
    });
    this.toggleBtn.addEventListener('pointerdown', (e) => e.stopPropagation());

    this.tabBtns = new Map();
    this.panes = new Map();
    const tabBar = h('nav', { class: 'st-tabs' });
    const content = h('div', { class: 'st-content' });
    for (const t of TABS) {
      const b = h('button', { type: 'button', class: 'st-tab', onclick: () => this.showTab(t.id) }, t.label);
      tabBar.appendChild(b);
      this.tabBtns.set(t.id, b);
      const pane = h('div', { class: 'st-pane' });
      content.appendChild(pane);
      this.panes.set(t.id, pane);
    }
    this.drawer = h(
      'aside',
      { id: 'studio-drawer', class: 'is-closed', 'aria-label': 'BootsNCats Studio' },
      h('header', { class: 'st-header' }, h('div', { class: 'st-title' }, 'BootsNCats ', h('span', {}, 'Studio')), h('button', { type: 'button', class: 'st-close', onclick: () => this.setOpen(false), title: 'Close' }, '✕')),
      tabBar,
      content
    );
    // Keep pointer events inside the drawer from reaching the canvas
    this.drawer.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.audio.unlock();
    });
    this.toastEl = h('div', { id: 'st-toast' });
    document.body.append(this.toggleBtn, this.drawer, this.toastEl);

    this.learn = new LearnTab(this, this.panes.get('learn'));
    this.create = new CreateTab(this, this.panes.get('create'));
    this.practice = new PracticeTab(this, this.panes.get('practice'));
    this.lab = new LabTab(this, this.panes.get('lab'));
    this.showTab('learn');

    const shared = readHashState();
    if (shared) {
      try {
        this.create.applySharedState(shared);
        this.setOpen(true);
        this.showTab('create');
        this.toast('Shared beat loaded — press ▶ Play in the sequencer (or Learn › Type a Beat).');
      } catch (err) {
        console.error(err);
        this.toast('That share link could not be read.');
      }
    }
  }

  setOpen(open) {
    this.open = open;
    this.drawer.classList.toggle('is-closed', !open);
    this.toggleBtn.classList.toggle('active', open);
  }

  showTab(id) {
    this.activeTab = id;
    for (const [k, b] of this.tabBtns) b.classList.toggle('active', k === id);
    for (const [k, p] of this.panes) p.style.display = k === id ? '' : 'none';
    if (!this.open) this.setOpen(true);
  }

  toast(msg) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this.toastEl.classList.remove('show'), 3800);
  }

  // ------------------------------------------------------------------------------------------
  // Shared actions used by tabs
  // ------------------------------------------------------------------------------------------
  playSound(id, { slow = null, opts = {} } = {}) {
    if (!SOUNDS[id]) return;
    this.audio.unlock();
    this.model.setInspect(null);
    this.model.triggerSound(id, { ...opts, silentHook: true });
    if (slow) {
      this.model.setTimeScale(slow);
      this._slowRestore = { id, armed: false };
    }
  }

  openStepThrough(id) {
    this.showTab('lab');
    this.lab.openStepThrough(id);
  }

  playTextOnce(text, bpm) {
    this.audio.unlock();
    const { pattern } = parseBeatText(text, { bpm, grid: 8 });
    pattern.commonName = 'Lesson demo';
    this.model.playScore(pattern, { loop: false });
  }

  async runCopyMe(text, bpm, onStatus, onFrame = null) {
    if (this.copyMe.running) {
      this.copyMe.stop();
      return null;
    }
    if (this.model.scorePattern) this.model.stopScore();
    this.model.driverPlaying = false;
    const { pattern } = parseBeatText(text, { bpm, grid: 8 });
    return this.copyMe.run(pattern, {
      onFrame,
      onPhase: (phase, info) => {
        if (!onStatus) return;
        if (phase === 'listen') onStatus('👂 Listen… (count-in, then BootsNCats plays it)');
        else if (phase === 'countin') onStatus('🎤 Your turn after the count-in…');
        else if (phase === 'perform') onStatus('🎤 Go! Copy the beat');
        else if (phase === 'result') onStatus(`Score ${info.score}/100`);
        else if (phase === 'error') onStatus(info.message === 'stopped' ? 'Stopped.' : `Problem: ${info.message}`);
      },
    });
  }

  frame(dt) {
    // Restore normal speed after a slow single-sound demo
    if (this._slowRestore) {
      const lt = this.model.getShotProgress(this._slowRestore.id);
      if (lt != null) this._slowRestore.armed = true;
      if (this._slowRestore.armed && lt == null) {
        this.model.setTimeScale(1);
        this._slowRestore = null;
      }
    }
    if (!this.open) return;
    if (this.activeTab === 'learn') this.learn.frame(dt);
    if (this.activeTab === 'practice') this.practice.frame(dt);
    if (this.activeTab === 'create') this.create.frame(dt);
    this.lab.frame(this.activeTab === 'lab');
  }
}
