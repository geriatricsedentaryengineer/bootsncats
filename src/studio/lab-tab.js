/**
 * @fileoverview Studio › Lab: Slow motion & step-through, live pressure graph, X-ray layers,
 * comparative anatomy (A/B performers), and the Airflow Lab (same sound, three airstreams).
 */

import { SOUNDS, SOUND_INFO, PERFORMER_IDS, PERFORMERS } from '../driver/beatbox-patterns.js';
import { h, btn, section, selectEl, checkEl, row } from './ui.js';

const MECH_TEXT = {
  pulmonic: 'Pulmonic: the lungs push air up through an open throat. Pressure builds everywhere behind the closure — breathy and loud, but it costs breath.',
  glottalic: 'Glottalic (ejective): the vocal folds lock shut and the voice box shoots up like a piston, squeezing only the air in the mouth. Dry, punchy, uses no breath — the classic beatbox kick.',
  velaric: 'Velaric: the back of the tongue seals the mouth and the tongue body pumps the tiny pocket of air in front of it. Works while you hum through your nose!',
};

export class LabTab {
  constructor(studio, root) {
    this.studio = studio;
    this.model = studio.model;
    this.root = root;
    this._buildSlowMo();
    this._buildGraph();
    this._buildXray();
    this._buildCompare();
    this._buildAirflow();
  }

  // ------------------------------------------------------------------------------------------
  _buildSlowMo() {
    const { el, body } = section('Slow Motion & Step-Through', 'Slow everything down, or freeze a single sound and scrub through it frame by frame: watch the seal, the pressure build-up, the release and the tail.');
    const speeds = [1, 0.5, 0.25, 0.1, 0];
    this.speedBtns = speeds.map((s) =>
      btn(s === 0 ? '❚❚' : `×${s}`, () => {
        this.model.setTimeScale(s);
        this._syncSpeed();
      })
    );
    this.stepSound = 'kick';
    this.soundSel = selectEl(Object.keys(SOUNDS).map((id) => ({ value: id, label: SOUNDS[id].name })), 'kick', (v) => {
      this.stepSound = v;
      this._setupScrub();
    });
    this.scrub = h('input', { type: 'range', class: 'st-scrub', min: -60, max: 120, step: 1, value: -40 });
    this.scrub.addEventListener('input', () => {
      this.model.setInspect(this.stepSound, parseFloat(this.scrub.value) / 1000);
      this._scrubLabel();
    });
    this.phaseLbl = h('div', { class: 'st-status' });
    this.freezeBtn = btn('⏸ Freeze & scrub', () => this.toggleFreeze(), 'primary');
    this.playSlowBtn = btn('▶ Play ×0.1', () => {
      this.model.setInspect(null);
      this._syncFreeze();
      this.studio.playSound(this.stepSound, { slow: 0.1 });
      this._following = true;
    });
    body.append(row(h('span', { class: 'st-lbl' }, 'Speed'), ...this.speedBtns), row(this.soundSel, this.freezeBtn, this.playSlowBtn), this.scrub, this.phaseLbl);
    this.root.appendChild(el);
    this._setupScrub();
    this._syncSpeed();
  }

  _syncSpeed() {
    const ts = this.model.timeScale;
    [1, 0.5, 0.25, 0.1, 0].forEach((s, i) => this.speedBtns[i].classList.toggle('active', Math.abs(ts - s) < 1e-3));
  }

  _setupScrub() {
    const def = SOUNDS[this.stepSound];
    const c = { perf: this.model.currentPerformer, punch: 0.7, decay: 0.4, grit: 0, breath: 0.9 };
    this.scrub.min = String(Math.round(-def.pre * 1000) - 10);
    this.scrub.max = String(Math.round(def.len(c) * 1000) + 60);
    this.scrub.value = this.scrub.min;
    if (this.model.inspect) this.model.setInspect(this.stepSound, parseFloat(this.scrub.value) / 1000);
    this._scrubLabel();
  }

  _scrubLabel() {
    const def = SOUNDS[this.stepSound];
    const ms = parseFloat(this.scrub.value);
    const c = { perf: this.model.currentPerformer, punch: 0.7, decay: 0.4, grit: 0, breath: 0.9 };
    const lenMs = def.len(c) * 1000;
    let phase;
    if (ms < -def.pre * 1000) phase = 'Rest — before the gesture';
    else if (ms < -def.pre * 500) phase = 'Seal — closing the airway';
    else if (ms < 0) phase = 'Build-up — pressure (or suction) grows behind the seal';
    else if (ms < 15) phase = 'Release — the burst';
    else if (ms < lenMs) phase = 'Tail — friction, ringing or voicing';
    else phase = 'Recovery — back to the ready posture';
    const t = this.studio.audio.telemetry;
    this.phaseLbl.textContent = `${ms >= 0 ? '+' : ''}${Math.round(ms)} ms · ${phase} · mouth ${(t.p2 || 0).toFixed(2)} kPa · throat ${(t.p0 || 0).toFixed(2)} kPa`;
  }

  toggleFreeze() {
    if (this.model.inspect) this.model.setInspect(null);
    else this.model.setInspect(this.stepSound, parseFloat(this.scrub.value) / 1000);
    this._syncFreeze();
  }

  _syncFreeze() {
    this.freezeBtn.textContent = this.model.inspect ? '▶ Unfreeze' : '⏸ Freeze & scrub';
  }

  openStepThrough(id) {
    this.stepSound = id;
    this.soundSel.value = id;
    this._setupScrub();
    this.model.setInspect(id, parseFloat(this.scrub.value) / 1000);
    this._syncFreeze();
  }

  // ------------------------------------------------------------------------------------------
  _buildGraph() {
    const { el, body } = section('Pressure Graph', 'Live air pressure in the lungs, throat, mid-mouth pocket and front of the mouth (kPa). Above zero = squeezed, below = suction.');
    this.graph = h('canvas', { class: 'st-graph', width: 320, height: 120 });
    const legend = h(
      'div',
      { class: 'st-legend' },
      h('span', { style: { color: '#7A5A3A' } }, '■ lungs'),
      h('span', { style: { color: '#B84228' } }, '■ throat'),
      h('span', { style: { color: '#3F7F4A' } }, '■ mid-mouth'),
      h('span', { style: { color: '#1C6886' } }, '■ front mouth')
    );
    body.append(this.graph, legend);
    this.root.appendChild(el);
  }

  _drawGraph() {
    const cv = this.graph;
    const ctx = cv.getContext('2d');
    const W = cv.width;
    const H = cv.height;
    ctx.fillStyle = '#F5F6F7';
    ctx.fillRect(0, 0, W, H);
    const range = 3.0;
    const Y = (v) => H / 2 - (Math.max(-range, Math.min(range, v)) / range) * (H / 2 - 4);
    ctx.strokeStyle = 'rgba(104,84,62,0.25)';
    ctx.beginPath();
    ctx.moveTo(0, Y(0));
    ctx.lineTo(W, Y(0));
    ctx.stroke();
    ctx.font = '9px ui-monospace, Menlo, monospace';
    ctx.fillStyle = 'rgba(84,68,50,0.7)';
    ctx.fillText('+3 kPa', 2, 10);
    ctx.fillText('−3 kPa', 2, H - 3);
    const hist = this.model.pressureHistory;
    const series = [
      ['pl', '#7A5A3A'],
      ['p0', '#B84228'],
      ['p1', '#3F7F4A'],
      ['p2', '#1C6886'],
    ];
    for (const [k, col] of series) {
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      hist.forEach((e, i) => {
        const x = (i / Math.max(1, hist.length - 1)) * W;
        if (i === 0) ctx.moveTo(x, Y(e[k]));
        else ctx.lineTo(x, Y(e[k]));
      });
      ctx.stroke();
    }
  }

  // ------------------------------------------------------------------------------------------
  _buildXray() {
    const { el, body } = section('X-Ray Layers', 'Choose what the anatomy plate shows.');
    const ov = this.model.overlays;
    body.append(
      checkEl('Airflow filaments', ov.airflow, (v) => {
        ov.airflow = v;
      }),
      checkEl('Pressure tint (red = squeeze, blue = suction)', ov.pressure, (v) => {
        ov.pressure = v;
      }),
      checkEl('Muscle activity glow', ov.muscles, (v) => {
        ov.muscles = v;
      }),
      checkEl('Phonetic tags (IPA + airstream)', ov.phonetics, (v) => {
        ov.phonetics = v;
      })
    );
    this.root.appendChild(el);
  }

  // ------------------------------------------------------------------------------------------
  _buildCompare() {
    const { el, body } = section('Compare Anatomy', 'Same beat, different body. Longer tracts sound darker and deeper; vocal-fold size sets the hum pitch range.');
    const opts = [{ value: '', label: 'Pattern default' }, ...PERFORMER_IDS.map((id) => ({ value: id, label: PERFORMERS[id].label }))];
    this.perfSel = selectEl(opts, '', (v) => {
      this.model.setABCompare(null);
      this.abChk.input.checked = false;
      this.model.setPerformerOverride(v || null);
    });
    this.abA = 'alto';
    this.abB = 'bass';
    const selA = selectEl(PERFORMER_IDS.map((id) => ({ value: id, label: `A: ${PERFORMERS[id].label}` })), this.abA, (v) => {
      this.abA = v;
      if (this.abChk.input.checked) this.model.setABCompare(this.abA, this.abB);
    });
    const selB = selectEl(PERFORMER_IDS.map((id) => ({ value: id, label: `B: ${PERFORMERS[id].label}` })), this.abB, (v) => {
      this.abB = v;
      if (this.abChk.input.checked) this.model.setABCompare(this.abA, this.abB);
    });
    this.abChk = checkEl('Alternate A / B on every loop', false, (on) => {
      if (on) this.model.setABCompare(this.abA, this.abB);
      else {
        this.model.setABCompare(null);
        this.model.setPerformerOverride(this.perfSel.value || null);
      }
    });
    body.append(row(h('span', { class: 'st-lbl' }, 'Performer'), this.perfSel), row(selA, selB), this.abChk);
    this.root.appendChild(el);
  }

  // ------------------------------------------------------------------------------------------
  _buildAirflow() {
    const { el, body } = section('Airflow Lab', 'The same sound made with three different air sources. Watch where the pressure comes from in the plate and the graph.');
    this.afSound = 'snare';
    const sel = selectEl(
      ['kick', 'snare', 'hat', 'openHat', 'rim'].map((id) => ({ value: id, label: SOUNDS[id].name })),
      'snare',
      (v) => {
        this.afSound = v;
      }
    );
    this.afSlow = false;
    const slow = checkEl('Slow ×0.2', false, (v) => {
      this.afSlow = v;
    });
    this.afText = h('p', { class: 'st-body' }, 'Pick an airstream.');
    const play = (mech) => {
      this.afText.textContent = MECH_TEXT[mech];
      this.studio.playSound(this.afSound, { slow: this.afSlow ? 0.2 : null, opts: { mechanism: mech } });
    };
    const all = async () => {
      for (const m of ['pulmonic', 'glottalic', 'velaric']) {
        play(m);
        await new Promise((r) => setTimeout(r, this.afSlow ? 2600 : 900));
      }
    };
    body.append(
      row(sel, slow),
      row(btn('Pulmonic', () => play('pulmonic')), btn('Glottalic', () => play('glottalic')), btn('Velaric', () => play('velaric')), btn('▶ All three', all, 'primary')),
      this.afText
    );
    this.root.appendChild(el);
  }

  frame(visible) {
    this._syncSpeed();
    this._syncFreeze();
    if (this._following) {
      const lt = this.model.getShotProgress(this.stepSound);
      if (lt == null) this._following = false;
      else this.scrub.value = String(Math.round(lt * 1000));
    }
    if (visible) {
      this._drawGraph();
      if (this.model.inspect || this._following) this._scrubLabel();
    }
  }

  static info(id) {
    return SOUND_INFO[id];
  }
}
