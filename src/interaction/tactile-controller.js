/**
 * @fileoverview Multi-Pointer Tactile Beatbox Controller
 *
 * Tap an organ to play its signature sound (lips = kick, tongue tip = hi-hat, tongue back = inward K,
 * tongue body = click, soft palate = snort, jaw = rimshot, throat = throat bass, voice box = 808,
 * vocal-fold inset = vocal blip, lungs = breath). Drag an organ to sculpt it continuously; Shift-drag
 * records that gesture as a loop. Also handles the pattern cards and Auto-Beat toggle.
 */

import { clamp, PART_TAP_SOUND } from '../physics/vocal-tract-model.js';

const DRAG_SLOP_PX = 6;

export class TactileController {
  constructor(canvas, model, audioEngine, anatomicalRenderer, labelsRenderer) {
    this.canvas = canvas;
    this.model = model;
    this.audio = audioEngine;
    this.anatRenderer = anatomicalRenderer;
    this.labelsRenderer = labelsRenderer;
    this._cardSwipe = null;
    this._bindEvents();
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    window.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      if (e.key === 'Escape') {
        this.model.clearAllLoops();
      } else if (e.key === ' ') {
        e.preventDefault();
        this.audio.unlock();
        this._toggleTransport();
      }
    });
  }

  _toggleTransport() {
    if (this.model.scorePattern) this.model.stopScore();
    else this.model.toggleDriver();
  }

  hitTest(x, y) {
    const btn = this.anatRenderer.autoSingButtonHit;
    if (btn && x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h) return 'plexus';

    for (const node of this.anatRenderer.speciesHitNodes) {
      if (x >= node.x && x <= node.x + node.w && y >= node.y && y <= node.y + node.h) return node.partId;
    }

    const { nx, ny } = this.model.toNorm(x, y);
    const L = this.model.landmarks;
    const slop = this.model.layout.isPortrait ? 1.4 : 1.15;

    // Glottis magnifier inset
    if (Math.hypot(nx - L.inset.x, ny - L.inset.y) <= L.inset.r * 1.05) return 'folds';

    // Nearest articulator anchor
    const parts = [
      { id: 'lips', r: 0.042 },
      { id: 'tongueTip', r: 0.034 },
      { id: 'tongueBody', r: 0.04 },
      { id: 'tongueBack', r: 0.038 },
      { id: 'velum', r: 0.032 },
      { id: 'jaw', r: 0.05 },
      { id: 'pharynx', r: 0.036 },
      { id: 'larynx', r: 0.045 },
    ];
    let best = null;
    let bestD = Infinity;
    for (const pt of parts) {
      const a = this.model.getPartAnchorNorm(pt.id);
      const d = Math.hypot(nx - a.nx, ny - a.ny);
      if (d < pt.r * slop && d < bestD) {
        bestD = d;
        best = pt.id;
      }
    }
    if (best) return best;

    // Lungs (chest)
    for (const lung of [L.lungL, L.lungR]) {
      const dx = (nx - lung.x) / (lung.rx * 1.05);
      const dy = (ny - lung.y) / (lung.ry * 1.05);
      if (dx * dx + dy * dy <= 1.0) return 'lungs';
    }

    // Broader fallback zones in anatomy-plate coordinates
    const d = this.model.toDesign(x, y);
    if (d.x > 494 && d.x < 545 && d.y > 300 && d.y < 368) return 'lips';
    if (d.x > 440 && d.x < 530 && d.y > 368 && d.y < 440) return 'jaw';
    if (d.x > 360 && d.x < 500 && d.y > 320 && d.y < 420) return 'tongueBody';
    if (d.x > 300 && d.x < 345 && d.y > 340 && d.y < 470) return 'pharynx';
    if (d.x > 330 && d.x < 420 && d.y > 440 && d.y < 540) return 'larynx';

    for (const box of this.labelsRenderer.hitBoxes) {
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return box.partId;
    }
    return null;
  }

  _onPointerDown(e) {
    if (e.button === 2) return;
    this.audio.unlock();

    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = this.hitTest(x, y);
    if (!hit) return;

    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch (_) {
      // Synthetic pointer
    }

    if (hit === 'plexus') {
      this._toggleTransport();
      return;
    }
    if (hit === 'species_prev') {
      this.model.cyclePattern(-1);
      return;
    }
    if (hit === 'species_next') {
      this.model.cyclePattern(1);
      return;
    }
    if (hit.startsWith('species_')) {
      const idx = parseInt(hit.split('_')[1], 10);
      if (this.model.layout.isPortrait) {
        this._cardSwipe = { pointerId: e.pointerId, startX: x, swiped: false };
      } else if (this.model.activePatternIndex === idx) {
        this.model.toggleDriver();
      } else {
        this.model.selectPattern(idx);
      }
      return;
    }

    const recordLoop = Boolean(e.shiftKey);
    if (recordLoop) this.model.startLoopRecording(hit);
    this._beginTissueGrab(e.pointerId, hit, x, y, recordLoop);
  }

  _beginTissueGrab(pointerId, partId, x, y, recordLoop) {
    const norm = this.model.toNorm(x, y);
    this.model.triggerTissuePoke(partId, norm.nx, norm.ny, 0.62);

    const grab = {
      pointerId,
      partId,
      recordLoop,
      armed: !recordLoop, // a tap plays the organ's sound; moving past the slop starts sculpting
      downX: x,
      downY: y,
      startNx: norm.nx,
      startNy: norm.ny,
      lastNx: norm.nx,
      lastNy: norm.ny,
      lastTime: performance.now(),
      screenX: x,
      screenY: y,
      pointerSpeed: 0.0,
      intensity: 0.6,
      initDofs: {},
      dofTargets: {},
    };

    if (grab.armed) {
      const sound = PART_TAP_SOUND[partId];
      if (sound) this.model.triggerSound(sound, {});
    } else {
      this._armSculpt(grab, norm.nx, norm.ny);
    }

    this.model.activeGrabs.set(pointerId, grab);
    this.canvas.style.cursor = 'grabbing';
  }

  _armSculpt(grab, nx, ny) {
    grab.armed = false;
    grab.startNx = nx;
    grab.startNy = ny;
    for (const [k, obj] of Object.entries(this.model.dofs)) grab.initDofs[k] = obj.value;
    this._updateGrabTargets(grab, nx, ny);
  }

  _onPointerMove(e) {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (this._cardSwipe && this._cardSwipe.pointerId === e.pointerId) {
      const u = this.model.layout.uiScale || 1;
      const dx = x - this._cardSwipe.startX;
      if (!this._cardSwipe.swiped && Math.abs(dx) > 26 * u) {
        this._cardSwipe.swiped = true;
        this.model.cyclePattern(dx < 0 ? 1 : -1);
      }
      return;
    }

    const grab = this.model.activeGrabs.get(e.pointerId);
    if (grab) {
      const norm = this.model.toNorm(x, y);
      const now = performance.now();
      const dtS = Math.max(0.004, (now - grab.lastTime) * 0.001);
      grab.pointerSpeed = Math.hypot(norm.nx - grab.lastNx, norm.ny - grab.lastNy) / dtS;
      grab.lastNx = norm.nx;
      grab.lastNy = norm.ny;
      grab.lastTime = now;
      grab.screenX = x;
      grab.screenY = y;

      if (grab.armed) {
        if (Math.hypot(x - grab.downX, y - grab.downY) > DRAG_SLOP_PX) this._armSculpt(grab, norm.nx, norm.ny);
        return;
      }
      this._updateGrabTargets(grab, norm.nx, norm.ny);
      return;
    }

    const hit = this.hitTest(x, y);
    this.model.hoveredPart = hit;
    if (!hit) this.canvas.style.cursor = 'default';
    else if (hit === 'plexus' || hit.startsWith('species_')) this.canvas.style.cursor = 'pointer';
    else this.canvas.style.cursor = 'grab';
  }

  _onPointerUp(e) {
    if (this._cardSwipe && this._cardSwipe.pointerId === e.pointerId) {
      const wasSwiped = this._cardSwipe.swiped;
      this._cardSwipe = null;
      if (!wasSwiped) this.model.toggleDriver();
      return;
    }
    const grab = this.model.activeGrabs.get(e.pointerId);
    if (!grab) return;
    if (grab.recordLoop) this.model.finishLoopRecording(grab.partId);
    this.model.activeGrabs.delete(e.pointerId);
    if (this.model.activeGrabs.size === 0) {
      this.canvas.style.cursor = this.model.hoveredPart ? 'grab' : 'default';
    }
  }

  _updateGrabTargets(grab, nx, ny) {
    const dnx = nx - grab.startNx;
    const dny = ny - grab.startNy;
    const init = grab.initDofs;
    const tgt = {};
    const L = this.model.landmarks;
    grab.intensity = clamp(0.5 + Math.hypot(dnx, dny) * 2.6, 0.45, 1.0);

    switch (grab.partId) {
      case 'lungs': {
        // Squeeze up/inward to blow (exhale); pull down/outward to inhale (inward sounds)
        const cx = 0.5 * (L.lungL.x + L.lungR.x);
        const inward = Math.abs(grab.startNx - cx) - Math.abs(nx - cx);
        tgt.pLung = clamp(Math.max(init.pLung, 0.1) - dny * 9.5 + inward * 6.0, -1.8, 2.8);
        break;
      }
      case 'folds': {
        // Horizontal: open/close the glottis; vertical: stretch for pitch
        tgt.foldGap = clamp(0.05 + dnx * 4.5, -0.32, 1.0);
        tgt.foldTension = clamp(init.foldTension - dny * 9.0, -1.1, 1.9);
        break;
      }
      case 'larynx': {
        // Raise the voice box fast with lips sealed = ejective kick; sideways squeezes the false folds
        tgt.larynxY = clamp(init.larynxY - dny * 22.0, -1.1, 1.1);
        tgt.falseFold = clamp(init.falseFold + Math.abs(dnx) * 7.0, 0, 1);
        break;
      }
      case 'pharynx': {
        tgt.pharynxWidth = clamp(init.pharynxWidth - dnx * 7.0, 0.5, 1.7);
        tgt.tractLenCm = clamp(init.tractLenCm + dny * 30.0, 14.6, 21.0);
        break;
      }
      case 'velum': {
        // Drag down to lower the soft palate (nasal), up to seal it
        tgt.velum = clamp(init.velum + dny * 14.0, 0, 1);
        break;
      }
      case 'tongueBack': {
        tgt.tongueBack = clamp(init.tongueBack + dny * 210.0, -3, 18);
        tgt.tongueFront = clamp(init.tongueFront + dnx * 8.0, -1, 1);
        break;
      }
      case 'tongueBody': {
        tgt.tongueBody = clamp(init.tongueBody - dny * 22.0, -1.1, 1.1);
        tgt.tongueFront = clamp(init.tongueFront + dnx * 8.0, -1, 1);
        break;
      }
      case 'tongueTip': {
        tgt.tongueTip = clamp(init.tongueTip + dny * 220.0, -3, 16);
        tgt.tongueFront = clamp(init.tongueFront + dnx * 6.0, -1, 1);
        break;
      }
      case 'jaw': {
        tgt.jaw = clamp(init.jaw + dny * 5.5, 0, 1);
        break;
      }
      case 'lips': {
        // Vertical: part/press the lips; horizontal: pout (rounder, tenser = higher lip-roll)
        tgt.lipAp = clamp(init.lipAp + dny * 160.0, -3, 22);
        tgt.lipProtrude = clamp(init.lipProtrude + dnx * 9.0, -0.6, 1.0);
        tgt.lipTension = clamp(init.lipTension + dnx * 6.0, 0, 1.6);
        break;
      }
      default:
        break;
    }
    grab.dofTargets = tgt;
  }
}
