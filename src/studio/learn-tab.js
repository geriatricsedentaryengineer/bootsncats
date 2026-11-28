/**
 * @fileoverview Studio › Learn: Type-to-beat, Sound Coach cards, Lessons.
 */

import { SOUNDS, SOUND_INFO, PERFORMER_IDS, PERFORMERS } from '../driver/beatbox-patterns.js';
import { parseBeatText } from '../learn/beat-text.js';
import { LESSONS, loadProgress, saveProgress } from '../learn/lessons.js';
import { h, btn, section, selectEl, rangeEl, row } from './ui.js';
import { listenForSound, listenHumBeat, listenAny } from './practice-engine.js';

export class LearnTab {
  constructor(studio, root) {
    this.studio = studio;
    this.model = studio.model;
    this.root = root;
    this.text = {
      value: 'boots and cats and boots and cats and',
      bpm: 90,
      grid: 8,
      swing: 0,
      performer: 'tenor',
    };
    this.parsed = null;
    this._buildTypeToBeat();
    this._buildCoach();
    this._buildLessons();
  }

  // ------------------------------------------------------------------------------------------
  // Type-to-beat
  // ------------------------------------------------------------------------------------------
  _buildTypeToBeat() {
    const { el, body } = section('Type a Beat', 'Type words or beatbox notation and BootsNCats performs it. Try "boots and cats and", "B t Pf t", "(B t K t)x2", "B+C2 ~ t+C2 ~".');
    this.textArea = h('textarea', { class: 'st-textarea', rows: 3, spellcheck: 'false' });
    this.textArea.value = this.text.value;
    this.textArea.addEventListener('input', () => {
      this.text.value = this.textArea.value;
      this._reparse(true);
    });
    this.chips = h('div', { class: 'st-chips' });
    this.warn = h('div', { class: 'st-warn' });
    const bpm = rangeEl('Tempo', 50, 180, 1, this.text.bpm, (v) => `${v} BPM`, (v) => {
      this.text.bpm = v;
      this._reparse(true);
    });
    const grid = selectEl([{ value: 8, label: 'Each word = 8th note' }, { value: 16, label: 'Each word = 16th note' }], this.text.grid, (v) => {
      this.text.grid = parseInt(v, 10);
      this._reparse(true);
    });
    const swing = rangeEl('Swing', 0, 0.33, 0.01, 0, (v) => `${Math.round(v * 100)}%`, (v) => {
      this.text.swing = v;
      this._reparse(true);
    });
    const perf = selectEl(PERFORMER_IDS.map((id) => ({ value: id, label: PERFORMERS[id].label })), this.text.performer, (v) => {
      this.text.performer = v;
      this._reparse(true);
    });
    this.playBtn = btn('▶ Play', () => this.togglePlay(), 'primary');
    const examples = selectEl(
      [
        { value: '', label: 'Examples…' },
        { value: 'boots and cats and boots and cats and', label: 'Boots and cats' },
        { value: 'B t Pf t B B Pf t', label: 'Basic groove' },
        { value: 'B t K t B B K t', label: 'Inward K groove' },
        { value: 'B tk Pf tk B B Pf tss', label: 'Clicks + open hat' },
        { value: 'B+C2 ~ t+C2 ~ Pf+D#2 ~ t+C2 ~', label: 'Humming beat' },
        { value: '(B t:t t Pf t)x2 brr . K tss', label: 'Rolls & lip roll' },
        { value: 'Bm . t . Pf . t . Bm Bm t . Pf . zz< .', label: '808 + zipper' },
      ],
      '',
      (v) => {
        if (!v) return;
        this.textArea.value = v;
        this.text.value = v;
        this._reparse(true);
      }
    );
    body.append(this.textArea, row(this.playBtn, examples), this.chips, this.warn, bpm, row(grid, perf), swing);
    this.root.appendChild(el);
    this._reparse(false);
  }

  _reparse(live) {
    this.parsed = parseBeatText(this.text.value, {
      bpm: this.text.bpm,
      grid: this.text.grid,
      swing: this.text.swing,
      performer: this.text.performer,
    });
    this.chips.innerHTML = '';
    this.chipEls = this.parsed.tokens.map((tk) => {
      const label = tk.rest ? '·' : tk.text;
      const c = h('span', { class: `st-chip${tk.unknown ? ' bad' : ''}${tk.rest ? ' rest' : ''}`, title: tk.sounds.map((s) => SOUNDS[s]?.name).join(' + ') || (tk.midi ? 'hum' : '') }, label);
      this.chips.appendChild(c);
      return c;
    });
    this.warn.textContent = this.parsed.unknown.length ? `Unknown: ${[...new Set(this.parsed.unknown)].join(', ')} (treated as rests)` : '';
    if (live && this.model.scorePattern && this.model.scorePattern.commonName === 'Typed Beat') {
      const t = this.model.scoreTime;
      this.model.scorePattern = this.parsed.pattern;
      this.model.scoreTime = t % this.parsed.pattern.cycleDuration;
    }
  }

  togglePlay() {
    this.studio.audio.unlock();
    if (this.model.scorePattern && this.model.scorePattern.commonName === 'Typed Beat') {
      this.model.stopScore();
      return;
    }
    this._reparse(false);
    this.model.playScore(this.parsed.pattern, { loop: true });
  }

  getTextState() {
    return { ...this.text };
  }

  setTextState(t) {
    Object.assign(this.text, t);
    this.textArea.value = this.text.value;
    this._reparse(false);
  }

  // ------------------------------------------------------------------------------------------
  // Coach cards
  // ------------------------------------------------------------------------------------------
  _buildCoach() {
    const { el, body } = section('Sound Coach', 'Pick a sound to see exactly how to make it — then try it into your mic.');
    this.coachGrid = h('div', { class: 'st-soundgrid' });
    this.coachCard = h('div', { class: 'st-card' });
    body.append(this.coachGrid, this.coachCard);
    this.root.appendChild(el);
    this.refreshSoundGrid();
    this.showCoach('kick');
  }

  refreshSoundGrid() {
    this.coachGrid.innerHTML = '';
    for (const id of Object.keys(SOUNDS)) {
      const s = SOUNDS[id];
      this.coachGrid.appendChild(
        h('button', { type: 'button', class: 'st-soundbtn', title: s.name, onclick: () => this.showCoach(id) }, h('b', {}, s.glyph), h('span', {}, s.name))
      );
    }
  }

  showCoach(id) {
    const s = SOUNDS[id];
    const info = SOUND_INFO[id] || {};
    this.coachId = id;
    const status = h('div', { class: 'st-status' });
    const tryIt = async () => {
      status.textContent = info.detect ? `Listening… make the ${s.name} sound 3 times` : 'Listening… (the mic cannot tell this sound apart yet — any sound counts)';
      const res = await listenForSound(this.studio.mic, id, {
        count: 3,
        seconds: 10,
        onProgress: (p) => {
          status.textContent = `Heard ${p.matched}/${p.count} · last: ${SOUNDS[p.last.sound]?.name || p.last.sound}`;
        },
      });
      if (res.error) status.textContent = `Mic error: ${res.error}`;
      else if (res.ok) status.textContent = `✓ Nailed it — ${res.matched}/${res.count}`;
      else status.textContent = `Not yet (${res.matched}/${res.count}). Heard: ${res.heard.map((x) => SOUNDS[x]?.name || x).join(', ') || 'nothing'}. Check the tips above.`;
    };
    this.coachCard.innerHTML = '';
    this.coachCard.append(
      h('div', { class: 'st-card-head' }, h('span', { class: 'st-glyph' }, s.glyph), h('div', {}, h('div', { class: 'st-card-title' }, s.name), h('div', { class: 'st-sub' }, `${info.ipa || ''} · ${info.mechanism || ''}`))),
      h('div', { class: 'st-place' }, h('b', {}, 'Where: '), info.place || '—'),
      h('ol', { class: 'st-how' }, ...(info.how || []).map((x) => h('li', {}, x))),
      info.mistakes && info.mistakes.length ? h('div', { class: 'st-mistakes' }, h('b', {}, 'Common mistakes'), h('ul', {}, ...info.mistakes.map((x) => h('li', {}, x)))) : null,
      row(
        btn('▶ Play', () => this.studio.playSound(id), 'primary'),
        btn('🐢 Slow ×0.15', () => this.studio.playSound(id, { slow: 0.15 })),
        btn('⏱ Step through', () => this.studio.openStepThrough(id)),
        btn('🎤 Try it', tryIt)
      ),
      status
    );
  }

  // ------------------------------------------------------------------------------------------
  // Lessons
  // ------------------------------------------------------------------------------------------
  _buildLessons() {
    const { el, body } = section('Lessons', 'A step-by-step path from your first kick to humming while beatboxing. Each lesson is checked with your mic.');
    this.progress = loadProgress();
    this.lessonList = h('div', { class: 'st-lessons' });
    this.lessonView = h('div', { class: 'st-card' });
    body.append(this.lessonList, this.lessonView);
    this.root.appendChild(el);
    this._renderLessonList();
    const firstOpen = LESSONS.find((l) => !this.progress[l.id]) || LESSONS[0];
    this.showLesson(firstOpen.id);
  }

  _renderLessonList() {
    this.lessonList.innerHTML = '';
    LESSONS.forEach((l) => {
      const done = Boolean(this.progress[l.id]);
      this.lessonList.appendChild(
        h('button', { type: 'button', class: `st-lesson${done ? ' done' : ''}${this.lessonId === l.id ? ' active' : ''}`, onclick: () => this.showLesson(l.id) }, done ? '✓ ' : '', l.title)
      );
    });
  }

  showLesson(id) {
    const idx = LESSONS.findIndex((l) => l.id === id);
    const l = LESSONS[idx];
    this.lessonId = id;
    this._renderLessonList();
    const status = h('div', { class: 'st-status' });
    const demo = () => {
      if (l.demo.sound) this.studio.playSound(l.demo.sound);
      else this.studio.playTextOnce(l.demo.text, l.demo.bpm);
    };
    const check = async () => {
      const c = l.check;
      let res;
      status.textContent = 'Listening…';
      if (c.type === 'sound') {
        res = await listenForSound(this.studio.mic, c.sound, {
          count: c.count,
          seconds: 12,
          onProgress: (p) => {
            status.textContent = `Heard ${p.matched}/${p.count} · last: ${SOUNDS[p.last.sound]?.name || p.last.sound}`;
          },
        });
      } else if (c.type === 'pattern') {
        status.textContent = 'Listen first, then copy after the count-in…';
        const r = await this.studio.runCopyMe(c.text, c.bpm, (msg) => {
          status.textContent = msg;
        });
        res = r ? { ok: r.score >= c.minScore, score: r.score, tips: r.tips } : { ok: false, error: 'stopped' };
      } else if (c.type === 'humbeat') {
        res = await listenHumBeat(this.studio.mic, {
          hits: c.hits,
          seconds: c.seconds,
          onProgress: (p) => {
            status.textContent = `Hum ${(p.voicedMs / 1000).toFixed(1)} s · ${p.hits} hits`;
          },
        });
      } else {
        res = await listenAny(this.studio.mic, {
          hits: c.hits,
          seconds: c.seconds,
          onProgress: (p) => {
            status.textContent = `${p.hits} sounds…`;
          },
        });
      }
      if (res.error) {
        status.textContent = `Could not check: ${res.error}`;
        return;
      }
      if (res.ok) {
        this.progress[l.id] = Date.now();
        saveProgress(this.progress);
        status.textContent = `✓ Lesson complete${res.score != null ? ` — score ${res.score}` : ''}!`;
        this._renderLessonList();
      } else {
        status.textContent = `Keep practising${res.score != null ? ` — score ${res.score}` : ''}. ${res.tips ? res.tips.join(' ') : ''}`;
      }
    };
    this.lessonView.innerHTML = '';
    this.lessonView.append(
      h('div', { class: 'st-card-title' }, l.title),
      h('p', { class: 'st-body' }, l.body),
      row(
        btn('▶ Demo', demo, 'primary'),
        btn('🎤 Check me', check),
        l.demo.sound ? btn('📖 Coach card', () => this.showCoach(l.demo.sound)) : null,
        idx < LESSONS.length - 1 ? btn('Next →', () => this.showLesson(LESSONS[idx + 1].id)) : null
      ),
      status
    );
  }

  frame() {
    const sp = this.model.scorePattern;
    if (!this.chipEls) return;
    let cur = -1;
    if (sp && sp === this.parsed?.pattern) {
      const t = this.model.scoreTime % sp.cycleDuration;
      const stepF = t / sp.stepDur;
      cur = Math.floor(stepF / this.parsed.stepsPerToken);
    }
    if (cur !== this._curChip) {
      if (this._curChip >= 0 && this.chipEls[this._curChip]) this.chipEls[this._curChip].classList.remove('now');
      if (cur >= 0 && this.chipEls[cur]) this.chipEls[cur].classList.add('now');
      this._curChip = cur;
    }
    const playing = Boolean(sp && sp.commonName === 'Typed Beat');
    this.playBtn.textContent = playing ? '■ Stop' : '▶ Play';
  }
}
