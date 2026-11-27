/**
 * @fileoverview Hand-Tinted Anatomical Plate Renderer — Midsagittal Section of a Beatboxer
 *
 * Draws a 19th-century-style copperplate & watercolour midsagittal section of a human head, neck
 * and upper chest facing right: lungs & diaphragm, trachea, larynx with a magnified glottis inset,
 * pharynx, soft palate, tongue, teeth, jaw and lips. Every structure is driven live by the
 * articulatory model; airway lumens are tinted by real intra-oral pressure (vermilion = compressed,
 * Prussian blue = suction), ink airflow filaments follow the measured flows (reversing on inward
 * sounds), and bursts, spit, hiss and sound wavefronts are spawned from the audio telemetry.
 */

import { PATTERN_PRESETS, SOUND_INFO, SOUNDS } from '../driver/beatbox-patterns.js';
import { clamp, lerp } from '../physics/vocal-tract-model.js';

const SERIF_STACK = '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';

const PALETTE = {
  inkSepia: '#2A2018',
  inkSepiaMid: '#5A4938',
  inkLine: 'rgba(52, 38, 26, 0.72)',
  inkSoft: 'rgba(62, 46, 32, 0.32)',
  flesh: '#EDC9AE',
  fleshDeep: '#DDA88E',
  fleshShadow: 'rgba(160, 96, 72, 0.22)',
  muscle: '#C4604F',
  muscleDeep: '#9C3F33',
  tongue: '#CF6E60',
  mucosa: '#E59A8E',
  lip: '#C9605A',
  bone: '#F5EEDC',
  boneStroke: '#8A765A',
  cartilage: '#C9DCD8',
  cartilageStroke: '#557F7C',
  air: '#F8F4EA',
  brain: '#E8DFE2',
  lung: '#E7B2A8',
  accentVermilion: '#B84228',
  prussian: '#1C6886',
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Pressure (kPa) -> wash colour (vermilion for positive, Prussian blue for suction) */
function pressureTint(kPa, maxAlpha = 0.5) {
  const a = clamp(Math.abs(kPa) / 2.2, 0, 1) * maxAlpha;
  return kPa >= 0 ? `rgba(196, 70, 40, ${a.toFixed(3)})` : `rgba(28, 104, 150, ${a.toFixed(3)})`;
}

export class BeatboxAnatomicalRenderer {
  constructor(model) {
    this.model = model;
    this._paperCanvas = document.createElement('canvas');
    this._paperKey = '';

    this.particles = [];
    for (let i = 0; i < 90; i++) {
      this.particles.push({
        route: i % 4 === 0 ? 'nasal' : 'oral',
        side: i % 2 === 0 ? 'L' : 'R',
        s: Math.random(),
        lane: (Math.random() - 0.5) * 1.2,
        size: 0.8 + Math.random() * 0.8,
        speed: 0.0,
      });
    }
    this.puffs = [];
    this.soundWaves = [];
    this._waveCooldown = 0.0;
    this._strobe = 0.0;
    this._lipStrobe = 0.0;
    this._time = 0.0;

    this.speciesHitNodes = [];
    this.autoSingButtonHit = null;
  }

  /** Pressure tint respecting the X-ray "pressure" layer */
  _pt(kPa, maxAlpha) {
    return this.model.overlays.pressure ? pressureTint(kPa, maxAlpha) : 'rgba(0, 0, 0, 0)';
  }

  // ------------------------------------------------------------------------------------------
  // Geometry helpers
  // ------------------------------------------------------------------------------------------
  _P(x, y) {
    return this.model.toScreen(x, y);
  }

  _px(v) {
    return v * this.model.layout.scale;
  }

  _lw(v) {
    return Math.max(0.4, v * (this.model.layout.scale / 300));
  }

  _moveTo(ctx, pt) {
    const p = this._P(pt.x, pt.y);
    ctx.moveTo(p.x, p.y);
  }

  _lineTo(ctx, pt) {
    const p = this._P(pt.x, pt.y);
    ctx.lineTo(p.x, p.y);
  }

  _quadTo(ctx, c, pt) {
    const a = this._P(c.x, c.y);
    const b = this._P(pt.x, pt.y);
    ctx.quadraticCurveTo(a.x, a.y, b.x, b.y);
  }

  /** Catmull-Rom spline through normalized points (continues the current path) */
  _spline(ctx, pts, moveFirst = false) {
    if (pts.length < 2) return;
    const sp = pts.map((q) => this._P(q.x, q.y));
    if (moveFirst) ctx.moveTo(sp[0].x, sp[0].y);
    else ctx.lineTo(sp[0].x, sp[0].y);
    for (let i = 0; i < sp.length - 1; i++) {
      const p0 = sp[Math.max(0, i - 1)];
      const p1 = sp[i];
      const p2 = sp[i + 1];
      const p3 = sp[Math.min(sp.length - 1, i + 2)];
      const c1x = p1.x + (p2.x - p0.x) / 6;
      const c1y = p1.y + (p2.y - p0.y) / 6;
      const c2x = p2.x - (p3.x - p1.x) / 6;
      const c2y = p2.y - (p3.y - p1.y) / 6;
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, p2.x, p2.y);
    }
  }

  /** Polyline sampler by arc length (normalized coords) */
  _samplePolyline(pts, s) {
    if (!pts._len) {
      let total = 0;
      pts._seg = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        pts._seg.push(d);
        total += d;
      }
      pts._len = total;
    }
    let target = clamp(s, 0, 1) * pts._len;
    for (let i = 0; i < pts._seg.length; i++) {
      const d = pts._seg[i];
      if (target <= d || i === pts._seg.length - 1) {
        const t = d > 1e-9 ? clamp(target / d, 0, 1) : 0;
        const a = pts[i];
        const b = pts[i + 1];
        const tx = b.x - a.x;
        const ty = b.y - a.y;
        const n = Math.hypot(tx, ty) || 1;
        return { x: a.x + tx * t, y: a.y + ty * t, nx: -ty / n, ny: tx / n };
      }
      target -= d;
    }
    return { x: pts[0].x, y: pts[0].y, nx: 0, ny: 0 };
  }

  // ------------------------------------------------------------------------------------------
  // Main render
  // ------------------------------------------------------------------------------------------
  render(ctx, dt, telem) {
    const { width, height } = this.model.layout;
    const L = this.model.landmarks;
    const t = telem || {};
    const safeDt = clamp(dt, 0.001, 0.05);
    this._time += safeDt;

    this._stepEffects(safeDt, L, t);
    this._drawPaper(ctx, width, height);

    this._drawBodySilhouette(ctx, L);
    this._drawCraniumAndSpine(ctx, L);
    this._drawChest(ctx, L, t);
    this._drawNasalLumen(ctx, L, t);
    this._drawOralLumen(ctx, L, t);
    if (this.model.overlays.airflow) this._drawParticles(ctx, L, t);
    this._drawLarynx(ctx, L, t);
    this._drawTongue(ctx, L);
    this._drawPalateAndVelum(ctx, L);
    this._drawMandible(ctx, L);
    this._drawTeeth(ctx, L);
    this._drawLips(ctx, L, t);
    this._drawEffects(ctx, L);
    this._drawGlottisInset(ctx, L, t, safeDt);
    if (this.model.overlays.muscles) this._drawMuscleActivation(ctx);
    this._drawHighlights(ctx);
    if (this.model.overlays.phonetics) this._drawPhoneticTag(ctx, safeDt);
    this._drawTimeBanner(ctx, width);
    this._drawLoopBadges(ctx);
    this._drawSongSelectorPanel(ctx, width, height);
    this._drawTactileOverlays(ctx);
  }

  _drawPaper(ctx, width, height) {
    const key = `${width}x${height}`;
    if (this._paperKey !== key) {
      this._paperKey = key;
      this._paperCanvas.width = width;
      this._paperCanvas.height = height;
      const pctx = this._paperCanvas.getContext('2d');
      const rng = mulberry32(240917);
      const g = pctx.createRadialGradient(
        width * 0.5, height * 0.45, Math.min(width, height) * 0.08,
        width * 0.5, height * 0.5, Math.max(width, height) * 0.84
      );
      g.addColorStop(0, '#FDFBF4');
      g.addColorStop(0.65, '#F8F2E4');
      g.addColorStop(1, '#ECE1CB');
      pctx.fillStyle = g;
      pctx.fillRect(0, 0, width, height);
      const dimples = Math.min(3200, Math.floor((width * height) / 480));
      for (let i = 0; i < dimples; i++) {
        pctx.fillStyle = rng() > 0.46
          ? `rgba(146, 122, 88, ${(0.014 + rng() * 0.024).toFixed(3)})`
          : `rgba(255, 253, 247, ${(0.035 + rng() * 0.055).toFixed(3)})`;
        pctx.beginPath();
        pctx.arc(rng() * width, rng() * height, 0.6 + rng() * 1.8, 0, Math.PI * 2);
        pctx.fill();
      }
      const fibers = Math.min(1400, Math.floor((width * height) / 920));
      for (let i = 0; i < fibers; i++) {
        const fx = rng() * width;
        const fy = rng() * height;
        const len = 1.6 + rng() * 4.8;
        const ang = rng() * Math.PI * 2;
        pctx.strokeStyle = rng() > 0.38
          ? `rgba(128, 102, 70, ${(0.02 + rng() * 0.036).toFixed(3)})`
          : `rgba(255, 253, 246, ${(0.045 + rng() * 0.065).toFixed(3)})`;
        pctx.lineWidth = 0.58;
        pctx.beginPath();
        pctx.moveTo(fx, fy);
        pctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
        pctx.stroke();
      }
    }
    ctx.drawImage(this._paperCanvas, 0, 0);
  }

  // ------------------------------------------------------------------------------------------
  // Exterior & deep structures
  // ------------------------------------------------------------------------------------------
  _buildSilhouettePath(ctx, L) {
    const R = L.rotJaw;
    const pr = L.protrude;
    ctx.beginPath();
    this._moveTo(ctx, { x: -0.47, y: 0.93 });
    this._lineTo(ctx, { x: -0.465, y: 0.42 });
    this._quadTo(ctx, { x: -0.46, y: 0.31 }, { x: -0.38, y: 0.29 });
    this._quadTo(ctx, { x: -0.29, y: 0.26 }, { x: -0.245, y: 0.19 });
    this._quadTo(ctx, { x: -0.22, y: 0.04 }, { x: -0.255, y: -0.1 });
    this._quadTo(ctx, { x: -0.36, y: -0.18 }, { x: -0.41, y: -0.36 });
    this._quadTo(ctx, { x: -0.455, y: -0.66 }, { x: -0.22, y: -0.765 });
    this._quadTo(ctx, { x: -0.08, y: -0.84 }, { x: 0.06, y: -0.8 });
    this._quadTo(ctx, { x: 0.225, y: -0.77 }, { x: 0.255, y: -0.62 });
    this._quadTo(ctx, { x: 0.292, y: -0.555 }, { x: 0.302, y: -0.49 });
    this._quadTo(ctx, { x: 0.29, y: -0.462 }, { x: 0.286, y: -0.44 });
    this._quadTo(ctx, { x: 0.33, y: -0.39 }, { x: 0.392, y: -0.318 });
    this._quadTo(ctx, { x: 0.395, y: -0.278 }, { x: 0.336, y: -0.27 });
    this._quadTo(ctx, { x: 0.338 + 0.012 * pr, y: -0.238 }, { x: 0.362 + 0.024 * pr, y: -0.206 });
    this._quadTo(ctx, { x: 0.368 + 0.024 * pr, y: L.upperLipInner.y - 0.008 }, { x: L.stomionX + 0.014, y: L.upperLipInner.y });
    this._lineTo(ctx, { x: L.lowerLipInner.x + 0.014, y: L.lowerLipInner.y });
    const llOut = R(0.354 + 0.02 * pr, -0.137);
    this._quadTo(ctx, { x: llOut.x + 0.012, y: lerp(L.lowerLipInner.y, llOut.y, 0.4) }, llOut);
    this._quadTo(ctx, R(0.335, -0.114), R(0.324, -0.104));
    this._quadTo(ctx, R(0.347, -0.088), R(0.347, -0.056));
    this._quadTo(ctx, R(0.346, -0.014), R(0.3, -0.01));
    this._quadTo(ctx, R(0.24, 0.0, 0.8), R(0.17, 0.016, 0.5));
    this._quadTo(ctx, { x: 0.14, y: 0.03 }, { x: 0.136, y: 0.09 });
    this._lineTo(ctx, { x: 0.15, y: 0.24 });
    this._quadTo(ctx, { x: 0.18, y: 0.3 }, { x: 0.38, y: 0.32 });
    this._quadTo(ctx, { x: 0.425, y: 0.34 }, { x: 0.425, y: 0.45 });
    this._lineTo(ctx, { x: 0.425, y: 0.93 });
    // Engraved section cut along the bottom
    for (let i = 1; i <= 12; i++) {
      const x = lerp(0.425, -0.47, i / 12);
      this._lineTo(ctx, { x, y: 0.93 + (i % 2 === 0 ? 0.008 : -0.006) });
    }
    ctx.closePath();
  }

  _drawBodySilhouette(ctx, L) {
    const { cx, cy, scale } = this.model.layout;
    ctx.save();
    this._buildSilhouettePath(ctx, L);
    const g = ctx.createLinearGradient(cx - scale * 0.4, cy - scale * 0.8, cx + scale * 0.4, cy + scale * 0.9);
    g.addColorStop(0, '#F1D3BB');
    g.addColorStop(0.5, PALETTE.flesh);
    g.addColorStop(1, '#E4BCA2');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = PALETTE.inkLine;
    ctx.lineWidth = this._lw(1.5);
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  _drawCraniumAndSpine(ctx, L) {
    ctx.save();
    // Brain wash
    ctx.beginPath();
    this._spline(ctx, [
      { x: -0.36, y: -0.36 },
      { x: -0.39, y: -0.56 },
      { x: -0.22, y: -0.73 },
      { x: 0.04, y: -0.76 },
      { x: 0.2, y: -0.68 },
      { x: 0.24, y: -0.56 },
      { x: 0.16, y: -0.47 },
      { x: -0.02, y: -0.42 },
      { x: -0.2, y: -0.36 },
      { x: -0.36, y: -0.36 },
    ], true);
    ctx.closePath();
    ctx.fillStyle = PALETTE.brain;
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 96, 104, 0.35)';
    ctx.lineWidth = this._lw(0.8);
    ctx.stroke();
    // Gyri squiggles
    ctx.strokeStyle = 'rgba(132, 104, 112, 0.22)';
    ctx.lineWidth = this._lw(0.7);
    const rng = mulberry32(77);
    for (let i = 0; i < 14; i++) {
      const x0 = -0.3 + rng() * 0.46;
      const y0 = -0.7 + rng() * 0.24;
      ctx.beginPath();
      this._moveTo(ctx, { x: x0, y: y0 });
      for (let k = 1; k <= 4; k++) {
        this._quadTo(ctx, { x: x0 + k * 0.02, y: y0 + (k % 2 ? -0.02 : 0.02) }, { x: x0 + k * 0.025, y: y0 });
      }
      ctx.stroke();
    }

    // Skull vault (ivory band)
    ctx.beginPath();
    this._spline(ctx, [
      { x: -0.375, y: -0.34 },
      { x: -0.415, y: -0.56 },
      { x: -0.24, y: -0.75 },
      { x: 0.04, y: -0.785 },
      { x: 0.215, y: -0.71 },
      { x: 0.262, y: -0.58 },
      { x: 0.275, y: -0.48 },
    ], true);
    ctx.strokeStyle = PALETTE.bone;
    ctx.lineWidth = this._px(0.022);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.strokeStyle = 'rgba(138, 118, 90, 0.55)';
    ctx.lineWidth = this._lw(0.7);
    ctx.stroke();

    // Skull base
    ctx.beginPath();
    this._spline(ctx, [
      { x: -0.33, y: -0.33 },
      { x: -0.16, y: -0.37 },
      { x: -0.02, y: -0.41 },
      { x: 0.16, y: -0.44 },
      { x: 0.25, y: -0.47 },
    ], true);
    ctx.strokeStyle = PALETTE.bone;
    ctx.lineWidth = this._px(0.016);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(138, 118, 90, 0.5)';
    ctx.lineWidth = this._lw(0.6);
    ctx.stroke();

    // Cervical vertebrae & spinal cord
    ctx.fillStyle = 'rgba(238, 226, 200, 0.9)';
    ctx.strokeStyle = PALETTE.boneStroke;
    ctx.lineWidth = this._lw(0.8);
    const vx = -0.168;
    for (let i = 0; i < 8; i++) {
      const y = -0.31 + i * 0.07;
      const a = this._P(vx - 0.035, y);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(a.x, a.y, this._px(0.062), this._px(0.052), this._px(0.01));
      else ctx.rect(a.x, a.y, this._px(0.062), this._px(0.052));
      ctx.fill();
      ctx.stroke();
      // disc
      const dsc = this._P(vx - 0.03, y + 0.054);
      ctx.fillStyle = 'rgba(190, 210, 204, 0.75)';
      ctx.fillRect(dsc.x, dsc.y, this._px(0.052), this._px(0.012));
      ctx.fillStyle = 'rgba(238, 226, 200, 0.9)';
    }
    ctx.strokeStyle = 'rgba(210, 190, 160, 0.9)';
    ctx.lineWidth = this._px(0.018);
    ctx.beginPath();
    this._moveTo(ctx, { x: -0.212, y: -0.33 });
    this._quadTo(ctx, { x: -0.21, y: 0.0 }, { x: -0.232, y: 0.3 });
    ctx.stroke();
    ctx.restore();
  }

  _drawChest(ctx, L, t) {
    ctx.save();
    // Thoracic cavity
    ctx.beginPath();
    this._spline(ctx, [
      { x: -0.42, y: 0.42 },
      { x: -0.34, y: 0.34 },
      { x: -0.04, y: 0.36 },
      { x: 0.3, y: 0.35 },
      { x: 0.39, y: 0.44 },
      { x: 0.4, y: 0.9 },
      { x: -0.43, y: 0.9 },
      { x: -0.42, y: 0.42 },
    ], true);
    ctx.closePath();
    ctx.fillStyle = 'rgba(238, 214, 204, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 84, 66, 0.35)';
    ctx.lineWidth = this._lw(0.8);
    ctx.stroke();

    // Rib arcs
    ctx.strokeStyle = 'rgba(214, 196, 166, 0.85)';
    ctx.lineWidth = this._px(0.012);
    for (let i = 0; i < 5; i++) {
      const y = 0.43 + i * 0.09;
      ctx.beginPath();
      this._moveTo(ctx, { x: -0.41, y: y - 0.02 });
      this._quadTo(ctx, { x: -0.02, y: y + 0.05 }, { x: 0.39, y: y - 0.04 });
      ctx.stroke();
    }

    // Esophagus (collapsed, behind trachea)
    ctx.strokeStyle = 'rgba(196, 120, 104, 0.6)';
    ctx.lineWidth = this._px(0.016);
    ctx.lineCap = 'round';
    ctx.beginPath();
    this._moveTo(ctx, { x: -0.075, y: 0.085 + L.lar });
    this._quadTo(ctx, { x: -0.07, y: 0.3 }, { x: -0.055, y: 0.5 });
    ctx.stroke();

    // Lungs tinted by lung pressure
    const pLung = this.model.dofs.pLung.value;
    for (const lung of [L.lungL, L.lungR]) {
      const c = this._P(lung.x, lung.y);
      const g = ctx.createRadialGradient(c.x - this._px(lung.rx * 0.3), c.y - this._px(lung.ry * 0.3), this._px(0.02), c.x, c.y, this._px(Math.max(lung.rx, lung.ry)));
      g.addColorStop(0, '#F2C6BC');
      g.addColorStop(1, PALETTE.lung);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, this._px(lung.rx), this._px(lung.ry), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = this._pt(pLung, 0.35);
      ctx.fill();
      ctx.strokeStyle = 'rgba(140, 70, 60, 0.6)';
      ctx.lineWidth = this._lw(1.1);
      ctx.stroke();
      // Alveolar stipple
      const rng = mulberry32(lung === L.lungL ? 11 : 23);
      ctx.fillStyle = 'rgba(160, 80, 70, 0.22)';
      for (let i = 0; i < 70; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 0.9;
        ctx.beginPath();
        ctx.arc(c.x + Math.cos(a) * r * this._px(lung.rx), c.y + Math.sin(a) * r * this._px(lung.ry), this._lw(1.1), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Diaphragm dome
    ctx.beginPath();
    this._moveTo(ctx, { x: -0.42, y: L.diaphragmY + 0.04 });
    this._quadTo(ctx, { x: -0.21, y: L.diaphragmY - 0.08 }, { x: -0.02, y: L.diaphragmY });
    this._quadTo(ctx, { x: 0.18, y: L.diaphragmY - 0.08 }, { x: 0.39, y: L.diaphragmY + 0.04 });
    ctx.strokeStyle = 'rgba(156, 63, 51, 0.75)';
    ctx.lineWidth = this._px(0.016);
    ctx.stroke();

    // Trachea & bronchi
    const lar = L.lar;
    const trTop = 0.14 + lar;
    const carina = { x: 0.01, y: 0.43 };
    ctx.strokeStyle = 'rgba(205, 222, 218, 0.95)';
    ctx.lineWidth = this._px(0.038);
    ctx.lineCap = 'round';
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.03, y: trTop });
    this._quadTo(ctx, { x: 0.03, y: 0.3 }, carina);
    this._moveTo(ctx, carina);
    this._quadTo(ctx, { x: -0.08, y: 0.47 }, { x: L.lungL.x + 0.07, y: L.lungL.y - 0.05 });
    this._moveTo(ctx, carina);
    this._quadTo(ctx, { x: 0.09, y: 0.47 }, { x: L.lungR.x - 0.07, y: L.lungR.y - 0.05 });
    ctx.stroke();
    ctx.strokeStyle = 'rgba(248, 244, 234, 0.95)';
    ctx.lineWidth = this._px(0.022);
    ctx.stroke();
    // Cartilage rings
    ctx.strokeStyle = PALETTE.cartilageStroke;
    ctx.lineWidth = this._lw(0.9);
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const y = lerp(trTop + 0.01, carina.y - 0.02, u);
      const x = lerp(0.03, carina.x, u * u);
      ctx.beginPath();
      this._moveTo(ctx, { x: x - 0.019, y });
      this._quadTo(ctx, { x, y: y + 0.006 }, { x: x + 0.019, y });
      ctx.stroke();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Airway lumens
  // ------------------------------------------------------------------------------------------
  _oralLumenPath(ctx, L) {
    const lar = L.lar;
    const ut = L.upperTooth;
    const lt = L.lowerTooth;
    ctx.beginPath();
    this._moveTo(ctx, L.upperLipInner);
    this._lineTo(ctx, { x: ut.tip.x + 0.004, y: ut.tip.y + 0.004 });
    this._lineTo(ctx, { x: ut.tip.x - 0.008, y: ut.tip.y - 0.006 });
    this._quadTo(ctx, { x: 0.28, y: -0.226 }, L.alveolar);
    this._spline(ctx, [...L.palate, L.velBase]);
    // velum underside
    this._spline(ctx, [L.velBase, { x: L.velMid.x, y: L.velMid.y + 0.012 }, { x: L.velTip.x + 0.004, y: L.velTip.y + 0.006 }]);
    this._lineTo(ctx, { x: L.wallX(L.velTip.y), y: L.velTip.y });
    // posterior pharyngeal wall
    const wallPts = [];
    for (let i = 0; i <= 8; i++) {
      const y = lerp(L.velTip.y, 0.05 + lar, i / 8);
      wallPts.push({ x: L.wallX(y), y });
    }
    this._spline(ctx, wallPts);
    this._quadTo(ctx, { x: -0.03, y: 0.07 + lar }, { x: 0.008, y: L.glottisY });
    this._lineTo(ctx, { x: 0.055, y: L.glottisY });
    this._quadTo(ctx, { x: 0.05, y: 0.035 + lar }, { x: 0.02, y: 0.03 + lar });
    // epiglottis posterior surface
    this._quadTo(ctx, { x: -0.035, y: 0.015 + lar }, L.epiglottisTip);
    this._quadTo(ctx, { x: L.rootLow.x - 0.004, y: L.rootLow.y }, { x: L.rootLow.x + 0.006, y: L.rootLow.y - 0.012 });
    this._spline(ctx, [L.rootPt, L.backPt, L.bodyPt, L.bladePt, L.tipPt]);
    this._lineTo(ctx, { x: L.tipPt.x + 0.008, y: L.tipPt.y + 0.012 });
    this._lineTo(ctx, { x: lt.tip.x - 0.01, y: lt.tip.y + 0.006 });
    this._lineTo(ctx, { x: lt.tip.x + 0.004, y: lt.tip.y - 0.002 });
    this._lineTo(ctx, L.lowerLipInner);
    ctx.closePath();
  }

  _drawOralLumen(ctx, L, t) {
    const { scale } = this.model.layout;
    ctx.save();
    this._oralLumenPath(ctx, L);
    ctx.fillStyle = PALETTE.air;
    ctx.fill();
    // Pressure wash: pharynx (p0) -> mid-oral pocket (p1) -> front oral (p2)
    const a = this._P(-0.1, 0);
    const b = this._P(0.34, 0);
    const g = ctx.createLinearGradient(a.x, 0, b.x, 0);
    g.addColorStop(0, this._pt(t.p0 || 0, 0.55));
    g.addColorStop(0.3, this._pt(t.p0 || 0, 0.55));
    g.addColorStop(0.5, this._pt(t.p1 || 0, 0.6));
    g.addColorStop(0.78, this._pt(t.p2 || 0, 0.6));
    g.addColorStop(1, this._pt(t.p2 || 0, 0.6));
    ctx.fillStyle = g;
    ctx.fill();
    // Mucosal lining
    ctx.strokeStyle = 'rgba(190, 96, 84, 0.75)';
    ctx.lineWidth = this._lw(1.4);
    ctx.lineJoin = 'round';
    ctx.stroke();
    void scale;
    ctx.restore();
  }

  _drawNasalLumen(ctx, L, t) {
    ctx.save();
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.338, y: -0.272 });
    this._quadTo(ctx, { x: 0.34, y: -0.3 }, { x: 0.315, y: -0.315 });
    this._spline(ctx, [
      { x: 0.315, y: -0.315 },
      { x: 0.24, y: -0.37 },
      { x: 0.12, y: -0.395 },
      { x: -0.02, y: -0.39 },
      { x: -0.085, y: -0.355 },
    ]);
    this._quadTo(ctx, { x: L.wallX(-0.33) - 0.004, y: -0.335 }, { x: L.wallX(-0.3), y: -0.3 });
    this._lineTo(ctx, { x: L.wallX(L.velTip.y), y: L.velTip.y });
    this._lineTo(ctx, { x: L.velTip.x, y: L.velTip.y - 0.004 });
    // velum upper surface back to its base
    this._spline(ctx, [
      { x: L.velTip.x, y: L.velTip.y - 0.004 },
      { x: L.velMid.x - 0.006, y: L.velMid.y - 0.016 },
      { x: L.velBase.x, y: L.velBase.y - 0.02 },
    ]);
    // nasal floor (upper palate surface)
    this._spline(ctx, [
      { x: L.velBase.x, y: L.velBase.y - 0.02 },
      { x: 0.14, y: -0.312 },
      { x: 0.26, y: -0.288 },
      { x: 0.338, y: -0.272 },
    ]);
    ctx.closePath();
    ctx.fillStyle = PALETTE.air;
    ctx.fill();
    ctx.fillStyle = this._pt(t.p0 || 0, 0.35 * L.velOpen);
    ctx.fill();
    ctx.strokeStyle = 'rgba(190, 96, 84, 0.6)';
    ctx.lineWidth = this._lw(1.1);
    ctx.stroke();

    // Turbinates
    ctx.fillStyle = 'rgba(222, 150, 138, 0.55)';
    ctx.strokeStyle = 'rgba(160, 84, 72, 0.5)';
    ctx.lineWidth = this._lw(0.7);
    const turb = [
      { x: 0.12, y: -0.37, rx: 0.075, ry: 0.012 },
      { x: 0.1, y: -0.345, rx: 0.085, ry: 0.013 },
      { x: 0.11, y: -0.322, rx: 0.08, ry: 0.009 },
    ];
    for (const tb of turb) {
      const c = this._P(tb.x, tb.y);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, this._px(tb.rx), this._px(tb.ry), -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Airflow filaments
  // ------------------------------------------------------------------------------------------
  _routes(L) {
    const lar = L.lar;
    const lower = (side) => [
      side === 'L' ? { x: L.lungL.x, y: L.lungL.y } : { x: L.lungR.x, y: L.lungR.y },
      side === 'L' ? { x: -0.07, y: 0.48 } : { x: 0.07, y: 0.48 },
      { x: 0.01, y: 0.43 },
      { x: 0.03, y: 0.25 },
      { x: 0.03, y: L.glottisY },
      { x: -0.01, y: 0.03 + lar },
      { x: -0.065, y: -0.06 },
      { x: -0.078, y: -0.16 },
      { x: -0.072, y: -0.215 },
    ];
    const palY = (x) => {
      const p = L.palate;
      for (let i = 0; i < p.length - 1; i++) {
        if (x <= p[i].x && x >= p[i + 1].x) return lerp(p[i].y, p[i + 1].y, (p[i].x - x) / (p[i].x - p[i + 1].x));
      }
      return -0.285;
    };
    const oral = [
      { x: -0.035, y: -0.232 },
      { x: L.backPt.x, y: L.backPt.y - 0.012 },
      { x: L.bodyPt.x, y: 0.5 * (L.bodyPt.y + palY(L.bodyPt.x)) },
      { x: L.tipPt.x, y: 0.5 * (L.tipPt.y + L.alveolar.y) },
      { x: 0.3, y: 0.5 * (L.upperTooth.tip.y + L.lowerTooth.tip.y) },
      { x: L.stomionX + 0.008, y: 0.5 * (L.upperLipInner.y + L.lowerLipInner.y) },
      { x: 0.44, y: 0.5 * (L.upperLipInner.y + L.lowerLipInner.y) },
    ];
    const nasal = [
      { x: -0.085, y: -0.27 },
      { x: -0.07, y: -0.33 },
      { x: 0.05, y: -0.36 },
      { x: 0.22, y: -0.34 },
      { x: 0.33, y: -0.29 },
      { x: 0.358, y: -0.276 },
      { x: 0.43, y: -0.27 },
    ];
    return {
      oralL: [...lower('L'), ...oral],
      oralR: [...lower('R'), ...oral],
      nasalL: [...lower('L'), ...nasal],
      nasalR: [...lower('R'), ...nasal],
      branchS: 0.62,
    };
  }

  _drawParticles(ctx, L, t) {
    const routes = this._routes(L);
    const dt = this._lastDt || 1 / 60;
    const ug = t.ug || 0;
    const ul = t.ul || 0;
    const un = t.un || 0;
    const spd = (u) => Math.sign(u) * Math.min(1.6, Math.sqrt(Math.abs(u)) * 0.22);
    ctx.save();
    ctx.lineCap = 'round';
    for (const p of this.particles) {
      const branchFlow = p.route === 'oral' ? ul : un;
      const target = p.s < routes.branchS ? spd(ug) : spd(branchFlow);
      p.speed = lerp(p.speed, target, 1.0 - Math.exp(-dt * 10.0));
      p.s += dt * p.speed * 0.5;
      if (p.s > 1.0) {
        p.s -= 1.0;
        p.route = Math.abs(un) > Math.abs(ul) * (0.6 + Math.random()) ? 'nasal' : 'oral';
        p.lane = (Math.random() - 0.5) * 1.2;
      } else if (p.s < 0.0) {
        p.s += 1.0;
        p.route = Math.abs(un) > Math.abs(ul) * (0.6 + Math.random()) ? 'nasal' : 'oral';
      }
      const mag = Math.abs(p.speed);
      if (mag < 0.02) continue;
      const pts = routes[`${p.route}${p.side}`];
      const a = this._samplePolyline(pts, p.s);
      const b = this._samplePolyline(pts, clamp(p.s - Math.sign(p.speed) * 0.012, 0, 1));
      const off = p.lane * 0.008;
      const pa = this._P(a.x + a.nx * off, a.y + a.ny * off);
      const pb = this._P(b.x + b.nx * off, b.y + b.ny * off);
      const inward = p.speed < 0;
      ctx.strokeStyle = inward
        ? `rgba(28, 98, 140, ${clamp(mag * 0.9, 0.12, 0.7).toFixed(3)})`
        : `rgba(150, 70, 40, ${clamp(mag * 0.9, 0.12, 0.7).toFixed(3)})`;
      ctx.lineWidth = this._lw(p.size);
      ctx.beginPath();
      ctx.moveTo(pb.x, pb.y);
      ctx.lineTo(pa.x, pa.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Articulators
  // ------------------------------------------------------------------------------------------
  _drawTongue(ctx, L) {
    ctx.save();
    ctx.beginPath();
    this._spline(ctx, [L.rootLow, L.rootPt, L.backPt, L.bodyPt, L.bladePt, L.tipPt], true);
    this._spline(ctx, [L.tipPt, L.underTip, L.floorFront, L.floorMid, L.hyoid, L.rootLow]);
    ctx.closePath();
    const a = this._P(L.backPt.x, L.backPt.y);
    const b = this._P(L.floorMid.x, L.floorMid.y);
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, '#D97A6B');
    g.addColorStop(1, PALETTE.muscleDeep);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 40, 32, 0.8)';
    ctx.lineWidth = this._lw(1.3);
    ctx.stroke();
    // Genioglossus fan striations
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 220, 210, 0.28)';
    ctx.lineWidth = this._lw(0.8);
    const origin = L.floorFront;
    for (const q of [L.rootPt, L.backPt, L.bodyPt, L.bladePt]) {
      ctx.beginPath();
      this._moveTo(ctx, origin);
      this._quadTo(ctx, { x: lerp(origin.x, q.x, 0.5) - 0.01, y: lerp(origin.y, q.y, 0.5) + 0.01 }, q);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }

  _drawPalateAndVelum(ctx, L) {
    ctx.save();
    // Hard palate bone
    ctx.beginPath();
    this._spline(ctx, [L.alveolar, ...L.palate.slice(1)], true);
    this._lineTo(ctx, { x: L.velBase.x, y: L.velBase.y - 0.018 });
    this._spline(ctx, [
      { x: L.velBase.x, y: L.velBase.y - 0.018 },
      { x: 0.14, y: -0.31 },
      { x: 0.26, y: -0.286 },
      { x: 0.3, y: -0.268 },
    ]);
    this._lineTo(ctx, { x: 0.29, y: -0.252 });
    ctx.closePath();
    ctx.fillStyle = PALETTE.bone;
    ctx.fill();
    ctx.strokeStyle = PALETTE.boneStroke;
    ctx.lineWidth = this._lw(0.9);
    ctx.stroke();

    // Soft palate (velum) + uvula
    ctx.beginPath();
    this._moveTo(ctx, { x: L.velBase.x, y: L.velBase.y - 0.02 });
    this._spline(ctx, [
      { x: L.velBase.x, y: L.velBase.y - 0.02 },
      { x: L.velMid.x - 0.006, y: L.velMid.y - 0.016 },
      { x: L.velTip.x, y: L.velTip.y - 0.004 },
    ]);
    const tip = this._P(L.velTip.x, L.velTip.y + 0.002);
    ctx.arc(tip.x, tip.y, this._px(0.009), -Math.PI * 0.9, Math.PI * 0.4);
    this._spline(ctx, [
      { x: L.velTip.x + 0.004, y: L.velTip.y + 0.006 },
      { x: L.velMid.x, y: L.velMid.y + 0.012 },
      L.velBase,
    ]);
    ctx.closePath();
    ctx.fillStyle = PALETTE.mucosa;
    ctx.fill();
    ctx.fillStyle = hexToRgba('#9C3F33', 0.15 + 0.25 * (1 - L.velOpen));
    ctx.fill();
    ctx.strokeStyle = 'rgba(120, 48, 40, 0.8)';
    ctx.lineWidth = this._lw(1.1);
    ctx.stroke();
    ctx.restore();
  }

  _drawMandible(ctx, L) {
    const R = L.rotJaw;
    ctx.save();
    ctx.beginPath();
    this._spline(ctx, [
      R(0.296, -0.13),
      R(0.322, -0.07),
      R(0.31, -0.03),
      R(0.2, -0.03),
      R(0.06, -0.06),
      R(-0.02, -0.09),
      R(-0.035, -0.2),
      { x: L.jawPivot.x, y: L.jawPivot.y + 0.01 },
    ], true);
    ctx.strokeStyle = PALETTE.bone;
    ctx.lineWidth = this._px(0.022);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = 'rgba(138, 118, 90, 0.6)';
    ctx.lineWidth = this._lw(0.8);
    ctx.stroke();
    // Hyoid
    const h = this._P(L.hyoid.x + 0.01, L.hyoid.y + 0.012);
    ctx.fillStyle = PALETTE.bone;
    ctx.strokeStyle = PALETTE.boneStroke;
    ctx.beginPath();
    ctx.ellipse(h.x, h.y, this._px(0.022), this._px(0.008), -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawTooth(ctx, root, tip, width) {
    const dx = tip.x - root.x;
    const dy = tip.y - root.y;
    const n = Math.hypot(dx, dy) || 1;
    const nx = -dy / n;
    const ny = dx / n;
    ctx.beginPath();
    this._moveTo(ctx, { x: root.x + nx * width * 0.35, y: root.y + ny * width * 0.35 });
    this._quadTo(ctx, { x: lerp(root.x, tip.x, 0.6) + nx * width * 0.6, y: lerp(root.y, tip.y, 0.6) + ny * width * 0.6 }, { x: tip.x + nx * width * 0.15, y: tip.y + ny * width * 0.15 });
    this._lineTo(ctx, { x: tip.x - nx * width * 0.15, y: tip.y - ny * width * 0.15 });
    this._quadTo(ctx, { x: lerp(root.x, tip.x, 0.55) - nx * width * 0.55, y: lerp(root.y, tip.y, 0.55) - ny * width * 0.55 }, { x: root.x - nx * width * 0.35, y: root.y - ny * width * 0.35 });
    ctx.closePath();
    ctx.fillStyle = '#FBF7EC';
    ctx.fill();
    ctx.strokeStyle = PALETTE.boneStroke;
    ctx.lineWidth = this._lw(0.9);
    ctx.stroke();
  }

  _drawTeeth(ctx, L) {
    ctx.save();
    this._drawTooth(ctx, L.upperTooth.root, L.upperTooth.tip, 0.02);
    this._drawTooth(ctx, L.lowerTooth.root, L.lowerTooth.tip, 0.018);
    ctx.restore();
  }

  _drawLips(ctx, L, t) {
    const R = L.rotJaw;
    const pr = L.protrude;
    const vib = (t.ampLip || 0) > 0.05 ? L.vibLips * Math.sin(this._lipStrobe) : 0;
    const press = L.lipPress;
    ctx.save();
    // Upper lip
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.336, y: -0.27 });
    this._quadTo(ctx, { x: 0.338 + 0.012 * pr, y: -0.238 }, { x: 0.362 + 0.024 * pr, y: -0.206 });
    this._quadTo(ctx, { x: 0.368 + 0.024 * pr, y: L.upperLipInner.y - 0.008 - vib }, { x: L.stomionX + 0.014, y: L.upperLipInner.y - vib });
    this._lineTo(ctx, { x: L.upperLipInner.x - 0.012, y: L.upperLipInner.y - vib });
    this._quadTo(ctx, { x: 0.305, y: -0.2 }, { x: 0.302, y: -0.236 });
    this._quadTo(ctx, { x: 0.31, y: -0.262 }, { x: 0.336, y: -0.27 });
    ctx.closePath();
    ctx.fillStyle = PALETTE.lip;
    ctx.fill();
    if (press > 0.05) {
      ctx.fillStyle = `rgba(250, 230, 220, ${(0.35 * press).toFixed(3)})`;
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(110, 40, 34, 0.85)';
    ctx.lineWidth = this._lw(1.1);
    ctx.stroke();

    // Lower lip
    const llOut = R(0.354 + 0.02 * pr, -0.137);
    ctx.beginPath();
    this._moveTo(ctx, { x: L.lowerLipInner.x + 0.014, y: L.lowerLipInner.y + vib });
    this._quadTo(ctx, { x: llOut.x + 0.012, y: lerp(L.lowerLipInner.y, llOut.y, 0.4) + vib }, llOut);
    this._quadTo(ctx, R(0.335, -0.114), R(0.324, -0.104));
    this._lineTo(ctx, R(0.302, -0.12));
    this._quadTo(ctx, R(0.3, -0.152), { x: L.lowerLipInner.x - 0.012, y: L.lowerLipInner.y + vib });
    ctx.closePath();
    ctx.fillStyle = PALETTE.lip;
    ctx.fill();
    if (press > 0.05) {
      ctx.fillStyle = `rgba(250, 230, 220, ${(0.35 * press).toFixed(3)})`;
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(110, 40, 34, 0.85)';
    ctx.lineWidth = this._lw(1.1);
    ctx.stroke();
    ctx.restore();
  }

  _drawLarynx(ctx, L, t) {
    const lar = L.lar;
    ctx.save();
    // Thyroid shield
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.05, y: 0.03 + lar });
    this._quadTo(ctx, { x: 0.09, y: 0.03 + lar }, { x: 0.088, y: 0.06 + lar });
    this._lineTo(ctx, { x: 0.08, y: 0.125 + lar });
    this._lineTo(ctx, { x: 0.052, y: 0.13 + lar });
    ctx.closePath();
    ctx.fillStyle = PALETTE.cartilage;
    ctx.fill();
    ctx.strokeStyle = PALETTE.cartilageStroke;
    ctx.lineWidth = this._lw(1.0);
    ctx.stroke();
    // Cricoid ring
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.008, y: 0.115 + lar });
    this._lineTo(ctx, { x: 0.006, y: 0.15 + lar });
    this._lineTo(ctx, { x: 0.07, y: 0.15 + lar });
    this._lineTo(ctx, { x: 0.072, y: 0.135 + lar });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Arytenoid
    const ar = this._P(0.0, 0.055 + lar);
    ctx.beginPath();
    ctx.ellipse(ar.x, ar.y, this._px(0.012), this._px(0.02), 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Epiglottis
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.045, y: 0.045 + lar });
    this._quadTo(ctx, { x: -0.03, y: 0.03 + lar }, L.epiglottisTip);
    ctx.strokeStyle = 'rgba(176, 206, 198, 0.95)';
    ctx.lineWidth = this._px(0.011);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.strokeStyle = PALETTE.cartilageStroke;
    ctx.lineWidth = this._lw(0.8);
    ctx.stroke();

    // False (ventricular) & true vocal folds in section
    const ff = L.falseFold;
    const vib = (t.ampV || 0) > 0.05 ? 0.004 * Math.sin(this._strobe) * clamp(t.ampV, 0, 1) : 0;
    const gy = L.glottisY;
    ctx.fillStyle = hexToRgba('#D9867A', 0.85);
    ctx.strokeStyle = 'rgba(120, 48, 40, 0.8)';
    ctx.lineWidth = this._lw(0.9);
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.058, y: gy - 0.024 });
    this._quadTo(ctx, { x: 0.04 - 0.02 * ff, y: gy - 0.02 }, { x: 0.058, y: gy - 0.012 });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F6E9E2';
    ctx.beginPath();
    this._moveTo(ctx, { x: 0.058, y: gy - 0.006 + vib });
    this._lineTo(ctx, { x: 0.03, y: gy + vib });
    this._lineTo(ctx, { x: 0.058, y: gy + 0.006 + vib });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Leader to the glottis inset
    const from = this._P(0.06, gy);
    const to = this._P(L.inset.x - L.inset.r * 0.94, L.inset.y - L.inset.r * 0.25);
    ctx.strokeStyle = 'rgba(84, 68, 50, 0.45)';
    ctx.lineWidth = this._lw(0.8);
    ctx.setLineDash([this._lw(2.2), this._lw(2.0)]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Glottis inset (seen from above)
  // ------------------------------------------------------------------------------------------
  _drawGlottisInset(ctx, L, t, dt) {
    const f0 = t.f0V || 120;
    this._strobe += dt * 2.0 * Math.PI * clamp(2.5 + f0 * 0.025, 2.5, 14.0);
    this._lipStrobe += dt * 2.0 * Math.PI * clamp((t.fLip || 30) * 0.35, 3.0, 16.0);

    const c = this._P(L.inset.x, L.inset.y);
    const r = this._px(L.inset.r);
    ctx.save();
    ctx.fillStyle = 'rgba(251, 246, 235, 0.92)';
    ctx.strokeStyle = 'rgba(104, 84, 62, 0.55)';
    ctx.lineWidth = this._lw(1.0);
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.clip();

    // Mucosa background
    const g = ctx.createRadialGradient(c.x, c.y, r * 0.1, c.x, c.y, r);
    g.addColorStop(0, '#E8A196');
    g.addColorStop(1, '#C97366');
    ctx.fillStyle = g;
    ctx.fillRect(c.x - r, c.y - r, r * 2, r * 2);

    const gap = L.foldGap;
    const amp = clamp(t.ampV || 0, 0, 1.2);
    const vib = amp * Math.abs(Math.sin(this._strobe));
    const open = clamp(Math.max(0, gap) * 0.55 + vib * 0.16, 0, 0.6);
    const ant = { x: c.x, y: c.y - r * 0.72 };
    const postY = c.y + r * 0.5;
    const halfW = r * (0.03 + open);

    // Dark airway between folds (tinted by subglottal-to-supraglottal flow direction)
    ctx.fillStyle = (t.ug || 0) < -0.05 ? 'rgba(20, 50, 80, 0.85)' : 'rgba(40, 18, 14, 0.85)';
    ctx.beginPath();
    ctx.moveTo(ant.x, ant.y);
    ctx.quadraticCurveTo(c.x - halfW * 1.15, c.y, c.x - halfW, postY);
    ctx.lineTo(c.x + halfW, postY);
    ctx.quadraticCurveTo(c.x + halfW * 1.15, c.y, ant.x, ant.y);
    ctx.closePath();
    ctx.fill();

    // False folds (lateral, slide inward with grit)
    const ff = L.falseFold;
    ctx.fillStyle = 'rgba(214, 120, 108, 0.9)';
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(ant.x + sgn * r * 0.05, ant.y + r * 0.05);
      ctx.quadraticCurveTo(c.x + sgn * r * (0.62 - 0.36 * ff), c.y, c.x + sgn * r * (0.5 - 0.25 * ff), postY + r * 0.06);
      ctx.lineTo(c.x + sgn * r * 0.95, postY + r * 0.1);
      ctx.lineTo(c.x + sgn * r * 0.95, ant.y);
      ctx.closePath();
      ctx.fill();
    }

    // True vocal folds (pearly white)
    ctx.fillStyle = '#F7EFE9';
    ctx.strokeStyle = 'rgba(120, 60, 50, 0.7)';
    ctx.lineWidth = this._lw(0.8);
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(ant.x, ant.y);
      ctx.quadraticCurveTo(c.x + sgn * halfW * 1.15, c.y, c.x + sgn * halfW, postY);
      ctx.lineTo(c.x + sgn * (halfW + r * 0.16), postY);
      ctx.quadraticCurveTo(c.x + sgn * (halfW + r * 0.2), c.y, ant.x + sgn * r * 0.04, ant.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // Arytenoids
    ctx.fillStyle = 'rgba(200, 120, 110, 0.95)';
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(c.x + sgn * (halfW + r * 0.1), postY + r * 0.12, r * 0.12, r * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    ctx.font = `italic ${Math.max(8, this._lw(9.5)).toFixed(1)}px ${SERIF_STACK}`;
    ctx.fillStyle = 'rgba(84, 68, 50, 0.85)';
    ctx.textAlign = 'center';
    ctx.fillText('glottis, from above', c.x, c.y + r + this._lw(12));
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Effects: puffs, spit, hiss, wavefronts
  // ------------------------------------------------------------------------------------------
  _stepEffects(dt, L, t) {
    this._lastDt = dt;
    const lipsMid = { x: L.stomionX + 0.03, y: 0.5 * (L.upperLipInner.y + L.lowerLipInner.y) };
    const spawn = (kind, x, y, amp, dir) => {
      this.puffs.push({ kind, x, y, amp: clamp(amp, 0, 1.4), dir, age: 0 });
      if (this.puffs.length > 40) this.puffs.shift();
    };
    const thr = 0.16;
    if (Math.abs(t.burstLips || 0) > thr) spawn('lips', lipsMid.x, lipsMid.y, Math.abs(t.burstLips), Math.sign(t.burstLips));
    if (Math.abs(t.burstTip || 0) > thr) spawn('tip', L.tipPt.x + 0.03, L.tipPt.y - 0.012, Math.abs(t.burstTip), Math.sign(t.burstTip));
    if (Math.abs(t.burstBack || 0) > thr) spawn('back', L.backPt.x + 0.02, L.backPt.y - 0.02, Math.abs(t.burstBack), Math.sign(t.burstBack));
    if (Math.abs(t.burstNose || 0) > thr) spawn('nose', 0.37, -0.275, Math.abs(t.burstNose), Math.sign(t.burstNose));
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age > 0.45) this.puffs.splice(i, 1);
    }

    this._waveCooldown -= dt;
    const out = t.rmsOut || 0;
    if (out > 0.02 && this._waveCooldown <= 0) {
      const nasal = Math.abs(t.un || 0) > Math.abs(t.ul || 0) * 1.2;
      this.soundWaves.push({
        age: 0,
        amp: clamp(out * 4.0, 0.2, 1.0),
        x: nasal ? 0.37 : lipsMid.x,
        y: nasal ? -0.275 : lipsMid.y,
      });
      this._waveCooldown = lerp(0.26, 0.1, clamp(out * 5, 0, 1));
    }
    for (let i = this.soundWaves.length - 1; i >= 0; i--) {
      this.soundWaves[i].age += dt;
      if (this.soundWaves[i].age > 1.1) this.soundWaves.splice(i, 1);
    }
  }

  _drawEffects(ctx) {
    ctx.save();
    for (const p of this.puffs) {
      const prog = p.age / 0.45;
      const c = this._P(p.x, p.y);
      const outward = p.dir >= 0;
      const alpha = (1 - prog) * 0.55 * Math.min(1, p.amp);
      const col = outward ? '168, 70, 44' : '28, 98, 140';
      if (p.kind === 'lips' || p.kind === 'nose') {
        // Expanding puff
        const rr = this._px(0.012 + prog * 0.05 * p.amp);
        const shift = this._px((outward ? 1 : -1) * prog * 0.05);
        ctx.strokeStyle = `rgba(${col}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = this._lw(1.2);
        ctx.beginPath();
        ctx.arc(c.x + shift, c.y, rr, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
        if (outward && p.kind === 'lips' && p.amp > 0.45) {
          // Spit droplets
          const rng = mulberry32(Math.floor(p.y * 1e4) + Math.floor(p.amp * 100));
          ctx.fillStyle = `rgba(120, 150, 170, ${(alpha * 1.2).toFixed(3)})`;
          for (let k = 0; k < 6; k++) {
            const ang = (rng() - 0.5) * 0.9;
            const dist = this._px((0.02 + rng() * 0.08) * prog * 1.6);
            ctx.beginPath();
            ctx.arc(c.x + Math.cos(ang) * dist, c.y + Math.sin(ang) * dist + this._px(prog * prog * 0.02), this._lw(1.2), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        // Hiss hatching
        ctx.strokeStyle = `rgba(${col}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = this._lw(0.9);
        for (let k = 0; k < 4; k++) {
          const off = this._px((k - 1.5) * 0.006);
          const len = this._px(0.012 + 0.02 * p.amp);
          const sx = c.x + this._px((outward ? 1 : -1) * prog * 0.03);
          ctx.beginPath();
          ctx.moveTo(sx, c.y + off);
          ctx.lineTo(sx + (outward ? len : -len), c.y + off - len * 0.15);
          ctx.stroke();
        }
      }
    }
    for (const w of this.soundWaves) {
      const prog = w.age / 1.1;
      const c = this._P(w.x, w.y);
      const rr = this._px(0.03 + prog * 0.22);
      ctx.strokeStyle = `rgba(84, 64, 44, ${((1 - prog) * 0.42 * w.amp).toFixed(3)})`;
      ctx.lineWidth = this._lw(1.1);
      ctx.beginPath();
      ctx.arc(c.x, c.y, rr, -Math.PI * 0.32, Math.PI * 0.32);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawHighlights(ctx) {
    const ids = new Set();
    if (this.model.hoveredPart) ids.add(this.model.hoveredPart);
    for (const g of this.model.activeGrabs.values()) ids.add(g.partId);
    ctx.save();
    for (const id of ids) {
      if (id === 'plexus' || id.startsWith('species_')) continue;
      const a = this.model.getPartAnchorNorm(id);
      const c = this._P(a.nx, a.ny);
      const r = this._px(id === 'lungs' ? 0.08 : id === 'folds' ? 0.05 : 0.035);
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
      g.addColorStop(0, 'rgba(232, 160, 60, 0.32)');
      g.addColorStop(1, 'rgba(232, 160, 60, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** X-ray: glow each muscle group by how hard it is working (displacement + speed) */
  _drawMuscleActivation(ctx) {
    const d = this.model.dofs;
    const dev = (k, scale) => Math.abs(d[k].value - d[k].rest) / scale + Math.abs(d[k].vel) / (scale * 25);
    const groups = [
      ['lips', dev('lipAp', 6) + d.lipTension.value * 0.4 + Math.abs(d.lipProtrude.value) * 0.5],
      ['tongueTip', dev('tongueTip', 6)],
      ['tongueBody', dev('tongueBody', 1)],
      ['tongueBack', dev('tongueBack', 7)],
      ['velum', dev('velum', 0.8)],
      ['jaw', dev('jaw', 0.5)],
      ['larynx', dev('larynxY', 1) + d.falseFold.value],
      ['folds', Math.max(0, 0.4 - Math.abs(d.foldGap.value)) * 2 + dev('foldTension', 1.5)],
      ['pharynx', dev('pharynxWidth', 0.5)],
      ['lungs', Math.abs(d.pLung.value) / 1.5],
    ];
    ctx.save();
    for (const [id, actRaw] of groups) {
      const act = clamp(actRaw, 0, 1);
      if (act < 0.08) continue;
      const a = this.model.getPartAnchorNorm(id);
      const c = this._P(a.nx, a.ny);
      const r = this._px(id === 'lungs' ? 0.09 : 0.03 + 0.02 * act);
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
      g.addColorStop(0, `rgba(200, 40, 30, ${(0.45 * act).toFixed(3)})`);
      g.addColorStop(1, 'rgba(200, 40, 30, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** X-ray: phonetic cartouche at the place of articulation of the sound being made */
  _drawPhoneticTag(ctx, dt) {
    const act = this.model.activeSound;
    if (act && SOUNDS[act.id]) {
      this._tag = { id: act.id, hold: 0.45 };
    } else if (this._tag) {
      this._tag.hold -= dt;
      if (this._tag.hold <= 0) this._tag = null;
    }
    if (!this._tag) return;
    const def = SOUNDS[this._tag.id];
    const info = SOUND_INFO[this._tag.id] || {};
    const anchorId = { lips: 'lips', tip: 'tongueTip', back: 'tongueBack', glottis: 'larynx', nose: 'velum' }[def.place] || 'lips';
    const a = this.model.getPartAnchorNorm(anchorId);
    const c = this._P(a.nx, a.ny);
    const alpha = clamp(this._tag.hold / 0.2, 0, 1);
    const isPortrait = this.model.layout.isPortrait;
    const fs = isPortrait ? 9 * (this.model.layout.uiScale || 1) : 11;
    const line1 = `${info.ipa || ''}  ${def.name}`;
    const line2 = info.mechanism || '';
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${fs}px ${SERIF_STACK}`;
    const w1 = ctx.measureText(line1).width;
    ctx.font = `italic ${fs * 0.88}px ${SERIF_STACK}`;
    const w2 = isPortrait ? 0 : ctx.measureText(line2).width;
    const w = Math.max(w1, w2) + 12;
    const h = isPortrait ? fs + 8 : fs * 2.2 + 8;
    const bx = c.x - w * 0.5;
    const by = c.y - this._px(0.075) - h;
    ctx.fillStyle = 'rgba(252, 247, 236, 0.93)';
    ctx.strokeStyle = 'rgba(158, 56, 32, 0.6)';
    ctx.lineWidth = 0.9;
    ctx.fillRect(bx, by, w, h);
    ctx.strokeRect(bx, by, w, h);
    ctx.beginPath();
    ctx.moveTo(c.x, by + h);
    ctx.lineTo(c.x, c.y - this._px(0.012));
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8C2C16';
    ctx.font = `600 ${fs}px ${SERIF_STACK}`;
    ctx.fillText(line1, c.x, by + fs + 2);
    if (!isPortrait) {
      ctx.fillStyle = '#5E4E3D';
      ctx.font = `italic ${fs * 0.88}px ${SERIF_STACK}`;
      ctx.fillText(line2, c.x, by + fs * 2.1 + 3);
    }
    ctx.restore();
  }

  /** Slow-motion / step-through / score banner */
  _drawTimeBanner(ctx, width) {
    const m = this.model;
    let text = null;
    if (m.inspect) {
      const ms = Math.round(m.inspect.lt * 1000);
      text = `STEP-THROUGH · ${SOUNDS[m.inspect.sound]?.name || ''} · t = ${ms >= 0 ? '+' : ''}${ms} ms ${ms < 0 ? '(closure)' : '(release)'}`;
    } else if (m.timeScale < 0.999) {
      text = m.timeScale <= 0 ? 'PAUSED' : `SLOW MOTION × ${m.timeScale.toFixed(2)}`;
    }
    if (m.abCompare) {
      const perf = m.currentPerformer;
      text = `${text ? `${text}  ·  ` : ''}A/B ANATOMY: ${perf.label}`;
    } else if (m.performerOverrideId) {
      text = `${text ? `${text}  ·  ` : ''}${m.currentPerformer.label}`;
    }
    if (!text) return;
    const u = m.layout.isPortrait ? m.layout.uiScale || 1 : 1;
    const y = m.layout.isPortrait ? (m.layout.selectorY || 50) + (m.layout.selectorH || 30) + 10 * u : 22;
    ctx.save();
    ctx.font = `600 ${(10.5 * u).toFixed(1)}px ui-monospace, Menlo, Consolas, monospace`;
    const w = ctx.measureText(text).width + 18;
    ctx.fillStyle = 'rgba(42, 32, 24, 0.82)';
    ctx.fillRect(width * 0.5 - w * 0.5, y - 12 * u, w, 18 * u);
    ctx.fillStyle = '#FBF5E8';
    ctx.textAlign = 'center';
    ctx.fillText(text, width * 0.5, y + 1.5 * u);
    ctx.restore();
  }

  _drawLoopBadges(ctx) {
    if (this.model.partLoops.size === 0) return;
    ctx.save();
    ctx.font = `italic ${Math.max(9, this._lw(10)).toFixed(1)}px ${SERIF_STACK}`;
    ctx.textAlign = 'left';
    for (const [partId, loop] of this.model.partLoops) {
      const a = this.model.getPartAnchorNorm(partId);
      const c = this._P(a.nx, a.ny);
      const r = this._lw(7);
      const bx = c.x + this._lw(10);
      const by = c.y - this._lw(12);
      const prog = loop.active ? loop.cursor / Math.max(0.01, loop.duration) : 0;
      ctx.strokeStyle = loop.recording ? '#B84228' : '#1C6886';
      ctx.lineWidth = this._lw(1.4);
      ctx.beginPath();
      ctx.arc(bx, by, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (loop.recording ? 1 : prog || 0.01));
      ctx.stroke();
      ctx.fillStyle = loop.recording ? '#B84228' : '#1C6886';
      ctx.fillText(loop.recording ? 'rec' : 'loop', bx + r + this._lw(3), by + this._lw(3.5));
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Pattern selector (cards) — same plate design as before
  // ------------------------------------------------------------------------------------------
  _drawMiniMedallion(ctx, pat, cx, cy, r) {
    ctx.save();
    ctx.fillStyle = 'rgba(250, 244, 232, 0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = hexToRgba(pat.badgeColor, 0.22);
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.2, cy + r * 0.25, r * 0.85, r * 0.45, -0.4, 0, Math.PI * 2);
    ctx.fill();
    // Tiny profile silhouette
    ctx.fillStyle = hexToRgba('#D9A88E', 0.9);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.75, cy + r);
    ctx.quadraticCurveTo(cx - r * 0.7, cy - r * 0.9, cx - r * 0.05, cy - r * 0.85);
    ctx.quadraticCurveTo(cx + r * 0.25, cy - r * 0.6, cx + r * 0.2, cy - r * 0.25);
    ctx.lineTo(cx + r * 0.35, cy - r * 0.05);
    ctx.lineTo(cx + r * 0.18, cy + r * 0.05);
    ctx.quadraticCurveTo(cx + r * 0.25, cy + r * 0.45, cx - r * 0.1, cy + r * 0.5);
    ctx.lineTo(cx - r * 0.15, cy + r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // Glyph
    ctx.save();
    ctx.font = `700 ${(r * (pat.glyph.length > 2 ? 0.62 : 0.78)).toFixed(1)}px ${SERIF_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pat.badgeColor;
    ctx.fillText(pat.glyph, cx + r * 0.42, cy + r * 0.5);
    ctx.strokeStyle = 'rgba(104, 84, 62, 0.42)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawSongSelectorPanel(ctx, width, height) {
    if (this.model.layout.isPortrait) {
      this._drawPortraitTopSelector(ctx, width);
      return;
    }
    const compact = width < 820;
    const panelX = compact ? 16 : 24;
    const panelY = 20;
    const cardW = compact ? 176 : 228;
    const btnH = 34;
    const playing = this.model.driverPlaying;
    const isPad = Boolean(this.model.currentPattern.isBeatPad);

    ctx.save();
    this.autoSingButtonHit = { x: panelX, y: panelY, w: cardW, h: btnH };
    const isBtnHov = this.model.hoveredPart === 'plexus';
    ctx.fillStyle = playing ? 'rgba(248, 238, 222, 0.88)' : isBtnHov ? 'rgba(244, 235, 214, 0.84)' : 'rgba(251, 246, 235, 0.68)';
    ctx.fillRect(panelX, panelY, cardW, btnH);
    if (playing) {
      const wash = ctx.createLinearGradient(panelX, panelY, panelX + cardW, panelY);
      wash.addColorStop(0, 'rgba(176, 62, 36, 0.16)');
      wash.addColorStop(0.5, 'rgba(176, 62, 36, 0.06)');
      wash.addColorStop(1, 'rgba(176, 62, 36, 0.12)');
      ctx.fillStyle = wash;
      ctx.fillRect(panelX + 1, panelY + 1, cardW - 2, btnH - 2);
    }
    ctx.strokeStyle = playing ? 'rgba(158, 56, 32, 0.72)' : 'rgba(102, 82, 60, 0.44)';
    ctx.lineWidth = playing ? 1.05 : 0.8;
    ctx.strokeRect(panelX, panelY, cardW, btnH);
    ctx.strokeStyle = playing ? 'rgba(158, 56, 32, 0.30)' : 'rgba(102, 82, 60, 0.18)';
    ctx.lineWidth = 0.52;
    ctx.strokeRect(panelX + 2.5, panelY + 2.5, cardW - 5, btnH - 5);
    ctx.fillStyle = playing ? '#8C2C16' : PALETTE.inkSepia;
    ctx.font = `600 12.2px ${SERIF_STACK}`;
    ctx.textAlign = 'center';
    const score = this.model.scorePattern;
    ctx.fillText(
      score
        ? `■  Stop: ${score.commonName || 'Score'}`
        : isPad
          ? playing ? '❚❚  Pause BeatPad Groove' : '▶  Auto-Play BeatPad Groove'
          : playing ? '❚❚  Pause Beat' : '▶  Auto-Beat Pattern',
      panelX + cardW * 0.5,
      panelY + 21.5
    );

    this.speciesHitNodes = [];
    const startY = panelY + btnH + 7;
    const cardH = 38;
    const gapY = 5;
    for (let idx = 0; idx < PATTERN_PRESETS.length; idx++) {
      const pat = PATTERN_PRESETS[idx];
      const y = startY + idx * (cardH + gapY);
      const selected = this.model.activePatternIndex === idx;
      const activeSong = selected && (playing || Boolean(pat.isBeatPad));
      const hov = this.model.hoveredPart === `species_${idx}`;
      ctx.fillStyle = activeSong
        ? 'rgba(252, 246, 233, 0.88)'
        : selected ? 'rgba(251, 246, 235, 0.82)' : hov ? 'rgba(246, 239, 224, 0.78)' : 'rgba(251, 246, 235, 0.56)';
      ctx.fillRect(panelX, y, cardW, cardH);
      ctx.strokeStyle = activeSong ? pat.badgeColor : selected ? 'rgba(98, 78, 56, 0.56)' : 'rgba(108, 88, 66, 0.26)';
      ctx.lineWidth = activeSong ? 1.25 : 0.75;
      ctx.strokeRect(panelX, y, cardW, cardH);
      if (selected) {
        ctx.strokeStyle = activeSong ? pat.badgeColor : 'rgba(98, 78, 56, 0.22)';
        ctx.lineWidth = 0.52;
        ctx.strokeRect(panelX + 2.5, y + 2.5, cardW - 5, cardH - 5);
      }
      this._drawMiniMedallion(ctx, pat, panelX + 19.5, y + cardH * 0.5, 11.8);
      ctx.textAlign = 'left';
      ctx.font = `600 12.2px ${SERIF_STACK}`;
      ctx.fillStyle = PALETTE.inkSepia;
      ctx.fillText(pat.commonName, panelX + 38, y + 16.5);
      if (!compact) {
        ctx.font = `italic 10.6px ${SERIF_STACK}`;
        ctx.fillStyle = activeSong ? '#9E3820' : PALETTE.inkSepiaMid;
        ctx.fillText(pat.isBeatPad ? pat.subtitle : `${pat.subtitle} · ${pat.bpm} BPM`, panelX + 38, y + 30.5);
      }
      this.speciesHitNodes.push({ index: idx, partId: `species_${idx}`, x: panelX, y, w: cardW, h: cardH });
    }
    ctx.restore();
    void height;
  }

  _drawPortraitTopSelector(ctx, width) {
    const { uiScale: u = 1, selectorY = 56, selectorH = 34 } = this.model.layout;
    const playing = this.model.driverPlaying;
    const activeIdx = this.model.activePatternIndex;
    const pat = PATTERN_PRESETS[activeIdx];
    const activeSong = playing || Boolean(pat.isBeatPad);
    this.autoSingButtonHit = null;

    const midX = width * 0.5;
    const midY = selectorY + selectorH * 0.5;
    const arrowOffset = Math.round(124 * u);
    const leftCx = midX - arrowOffset;
    const rightCx = midX + arrowOffset;

    ctx.save();
    const nameFont = `600 ${(12.2 * u).toFixed(1)}px ${SERIF_STACK}`;
    const subFont = `italic ${(10.0 * u).toFixed(1)}px ${SERIF_STACK}`;
    const sub = playing ? `${pat.subtitle} · playing` : pat.isBeatPad ? pat.subtitle : `${pat.subtitle} · tap to play`;
    ctx.font = nameFont;
    const nameW = ctx.measureText(pat.commonName).width;
    ctx.font = subFont;
    const subW = ctx.measureText(sub).width;
    const medR = 11.2 * u;
    const gap = 8.5 * u;
    const maxTextW = Math.max(70 * u, (arrowOffset - 18 * u) * 2 - medR * 2 - gap);
    const textBlockW = Math.min(maxTextW, Math.max(nameW, subW));
    const lockupW = medR * 2 + gap + textBlockW;
    const lockupLeft = midX - lockupW * 0.5;
    this._drawMiniMedallion(ctx, pat, lockupLeft + medR, midY, medR);
    const textX = lockupLeft + medR * 2 + gap;

    ctx.save();
    ctx.shadowColor = 'rgba(247, 241, 229, 0.94)';
    ctx.shadowBlur = 4 * u;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = nameFont;
    ctx.fillStyle = playing ? '#922E18' : PALETTE.inkSepia;
    ctx.fillText(pat.commonName, textX, midY - 5.6 * u, maxTextW);
    ctx.font = subFont;
    ctx.fillStyle = activeSong ? '#9E3820' : PALETTE.inkSepiaMid;
    ctx.fillText(sub, textX, midY + 7.0 * u, maxTextW);
    ctx.restore();

    const chevH = 4.3 * u;
    const chevW = 2.6 * u;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.38 * u;
    ctx.strokeStyle = this.model.hoveredPart === 'species_prev' ? '#8C2C16' : 'rgba(62, 48, 34, 0.78)';
    ctx.beginPath();
    ctx.moveTo(leftCx + chevW * 0.6, midY - chevH);
    ctx.lineTo(leftCx - chevW * 0.8, midY);
    ctx.lineTo(leftCx + chevW * 0.6, midY + chevH);
    ctx.stroke();
    ctx.strokeStyle = this.model.hoveredPart === 'species_next' ? '#8C2C16' : 'rgba(62, 48, 34, 0.78)';
    ctx.beginPath();
    ctx.moveTo(rightCx - chevW * 0.6, midY - chevH);
    ctx.lineTo(rightCx + chevW * 0.8, midY);
    ctx.lineTo(rightCx - chevW * 0.6, midY + chevH);
    ctx.stroke();

    const hitPadY = Math.round(6 * u);
    const arrowHitW = Math.round(40 * u);
    const centerLeft = leftCx + arrowHitW * 0.5;
    const centerRight = rightCx - arrowHitW * 0.5;
    this.speciesHitNodes = [
      { partId: 'species_prev', x: leftCx - arrowHitW * 0.5, y: selectorY - hitPadY, w: arrowHitW, h: selectorH + hitPadY * 2 },
      { partId: 'species_next', x: rightCx - arrowHitW * 0.5, y: selectorY - hitPadY, w: arrowHitW, h: selectorH + hitPadY * 2 },
      {
        index: activeIdx,
        partId: `species_${activeIdx}`,
        x: centerLeft,
        y: selectorY - hitPadY,
        w: Math.max(80 * u, centerRight - centerLeft),
        h: selectorH + hitPadY * 2,
      },
    ];
    ctx.restore();
  }

  _drawTactileOverlays(ctx) {
    ctx.save();
    for (const rip of this.model.tremor.ripples) {
      const pt = this.model.toScreen(rip.nx, rip.ny);
      const prog = rip.age / 0.72;
      ctx.strokeStyle = `rgba(184, 66, 40, ${((1 - prog) * 0.42).toFixed(3)})`;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6 + prog * 36 * rip.strength, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const grab of this.model.activeGrabs.values()) {
      if (grab.armed) continue;
      const a = this.model.getPartAnchorNorm(grab.partId);
      const aPt = this.model.toScreen(a.nx, a.ny);
      ctx.strokeStyle = 'rgba(168, 58, 34, 0.58)';
      ctx.lineWidth = 1.15;
      ctx.setLineDash([3, 2.5]);
      ctx.beginPath();
      ctx.moveTo(aPt.x, aPt.y);
      ctx.lineTo(grab.screenX, grab.screenY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = PALETTE.accentVermilion;
      ctx.beginPath();
      ctx.arc(aPt.x, aPt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(168, 58, 34, 0.72)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(grab.screenX, grab.screenY, 8.0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
