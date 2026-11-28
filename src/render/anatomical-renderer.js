/**
 * @fileoverview BootsNCats live anatomy renderer — realistic light "clinical glass" plate.
 *
 * A medical-illustration midsagittal section of a beatboxer (skull with diploë, brain, sinuses,
 * nasal conchae, palate, tongue musculature, teeth, lips, pharynx, larynx, thyroid, trachea,
 * esophagus, cervical/thoracic spine with cord, sternum and bronchial tree) drawn in the plate's
 * own design coordinates. Static tissue is cached as Path2D; every articulator (jaw, lips, tongue,
 * soft palate, larynx piston, vocal folds, lungs) and every airway lumen is rebuilt each frame from
 * the physical model. Lumens are tinted by real cavity pressure, airflow particles follow the
 * measured flows, and bursts, spit, hiss and sound wavefronts come from the audio telemetry.
 */

import { SOUND_INFO, SOUNDS } from '../driver/beatbox-patterns.js';
import { clamp, lerp, DESIGN } from '../physics/vocal-tract-model.js';

const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

const C = {
  ink: '#18202B',
  muted: '#5B6675',
  air: '#E4F5FA',
  airStroke: '#9FD3E4',
  bone: '#F1E8D2',
  boneStroke: '#C9B58A',
  cart: '#D3E5EC',
  cartStroke: '#7FA9BB',
  mucosa: '#EBA79D',
  mucosaStroke: '#C98479',
  muscleStroke: '#B9564A',
  lip: '#E98473',
  enamel: '#FFFDF7',
  teal: '#0E7C99',
  red: '#E0533D',
  amber: '#E3A010',
};

function pressureTint(kPa, maxAlpha = 0.5) {
  const a = clamp(Math.abs(kPa) / 2.0, 0, 1) * maxAlpha;
  return kPa >= 0 ? `rgba(224, 83, 61, ${a.toFixed(3)})` : `rgba(37, 120, 214, ${a.toFixed(3)})`;
}

function makePattern(ctx, size, draw) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d'), size);
  return ctx.createPattern(c, 'repeat');
}

// ---------------------------------------------------------------------------------------------
// Static tissue (design coordinates). Each entry: [pathData, fill, stroke, lineWidth, opts]
// ---------------------------------------------------------------------------------------------
const STATIC_BACK = [
  ['M 120 290 C 118 170 205 64 330 58 C 414 54 468 100 478 160', null, '#F8E7B6', 5, { alpha: 0.7 }],
  ['M 158 372 C 150 404 180 440 178 472 C 174 520 182 560 168 604 C 186 630 206 640 214 646 C 206 600 204 556 206 516 C 208 470 206 434 222 402 C 204 384 182 376 158 372 Z', 'fiberV', null, 0, { alpha: 0.9 }],
  // skull: diploë band, spongy dots, outer & inner tables
  ['M 168 346 C 138 315 133 272 135 251 C 140 153 215 73 330 69 C 414 67 459 110 466 161 C 468 176 467 186 461 195', null, '#EFE4CB', 17, { cap: 'round' }],
  ['M 168 346 C 138 315 133 272 135 251 C 140 153 215 73 330 69 C 414 67 459 110 466 161 C 468 176 467 186 461 195', null, '#D6C397', 3, { dash: [1, 5], cap: 'round' }],
  ['M 160 352 C 128 320 124 272 126 250 C 130 146 210 64 330 60 C 418 58 466 104 474 160 C 477 176 476 186 470 196', null, C.boneStroke, 1.2],
  ['M 176 340 C 148 310 142 272 144 252 C 150 160 220 82 330 78 C 410 76 452 116 458 162 C 460 176 458 186 452 194', null, C.boneStroke, 1.2],
  ['M 473 180 A 8 13 0 1 1 457 180 A 8 13 0 1 1 473 180 Z', C.air, '#B9D9E3', 1],
  ['M 486 204 C 498 220 512 236 526 250', null, '#EFE4CB', 6, { cap: 'round' }],
  ['M 526 250 C 538 262 546 272 544 282', null, '#C6DDE5', 5, { cap: 'round' }],
  // brain
  ['M 452 196 C 456 160 430 100 350 88 C 260 76 170 130 152 230 C 148 262 160 290 186 300 C 210 292 238 284 262 276 C 300 266 340 262 372 256 C 410 248 440 232 452 196 Z', 'brain', '#CFB3B7', 1.2],
  ['M 424 204 C 404 150 322 128 252 148 C 220 158 200 188 196 222 M 206 172 C 196 198 192 220 196 242 M 196 242 C 180 252 168 262 160 270 M 330 92 C 332 108 326 122 330 136 M 380 98 C 378 116 392 128 388 146 M 286 96 C 292 112 282 124 288 140 M 240 112 C 250 126 244 140 252 150 M 200 140 C 212 150 210 164 220 172 M 420 120 C 412 136 424 150 416 166 M 440 160 C 428 170 436 184 426 196 M 172 200 C 184 210 178 224 186 234 M 168 250 C 180 256 182 268 192 274 M 350 120 C 340 130 352 140 344 150 M 260 130 C 266 140 258 150 266 160', null, '#C9A9AE', 1.3, { cap: 'round' }],
  ['M 400 214 C 390 180 330 166 270 176 C 240 182 224 198 226 214 C 234 206 250 196 272 192 C 330 182 380 192 388 222 Z', '#FBF5F5', '#D5BCC0', 1],
  ['M 380 214 C 360 198 300 194 262 206 C 272 212 300 208 330 208 C 352 208 368 212 380 216 Z', '#DDF1F7', '#B9DCE6', 0.8],
  ['M 334 230 A 34 17 0 1 1 266 230 A 34 17 0 1 1 334 230 Z', '#E6CDD0', '#CDB0B4', 1],
  ['M 316 244 C 324 266 336 292 326 322 C 318 346 302 360 288 370 L 264 368 C 268 340 272 312 280 284 C 286 262 296 248 316 244 Z', '#EBD6D8', '#CDB0B4', 1],
  ['M 300 262 C 302 290 294 320 282 350', null, '#D9BEC2', 1],
  ['M 268 292 C 244 286 198 296 178 320 C 166 340 184 364 214 366 C 240 368 262 354 274 336 C 282 318 280 300 268 292 Z', '#E1BFC5', '#C9A2A9', 1],
  ['M 264 324 L 236 324 M 236 324 C 224 312 210 306 196 310 M 236 324 C 224 334 210 342 196 348 M 236 324 L 192 328 M 222 314 L 214 300 M 222 334 L 214 350 M 208 326 L 200 318 M 208 326 L 200 336', null, '#F7ECEE', 2, { cap: 'round' }],
  ['M 276 290 C 240 284 200 290 170 302', null, '#C6A8AD', 1.6],
  // skull base, sphenoid sinus, pituitary, clivus
  ['M 352 256 L 412 248 C 424 262 426 288 418 302 L 352 304 Z', 'trab', '#CDBA8E', 1],
  ['M 373 268 H 397 Q 406 268 406 277 V 287 Q 406 296 397 296 H 373 Q 364 296 364 287 V 277 Q 364 268 373 268 Z', C.air, '#B9D9E3', 1],
  ['M 377 258 A 7 5 0 1 1 363 258 A 7 5 0 1 1 377 258 Z', '#E7B4A3', '#C98E7D', 1],
  ['M 356 304 L 304 354', null, '#EFE4CB', 13, { cap: 'round' }],
  ['M 412 248 C 440 236 460 222 470 200', null, '#EFE4CB', 7, { cap: 'round' }],
  // spinal cord
  ['M 278 366 C 270 395 254 420 248 452 L 246 880', null, '#EEDFB9', 13],
  ['M 278 366 C 270 395 254 420 248 452 L 246 880', null, '#F8EECF', 8],
  ['M 276 368 C 268 396 252 422 247 452 L 246 880', null, '#D8C49A', 0.8, { dash: [6, 4] }],
];

function vertebraPaths() {
  const list = [];
  list.push(['M 320 368 A 8 10 0 1 1 304 368 A 8 10 0 1 1 320 368 Z', 'trab', C.boneStroke, 1]);
  list.push(['M 224 374 A 10 8 0 1 1 204 374 A 10 8 0 1 1 224 374 Z', 'trab', C.boneStroke, 1]);
  list.push(['M 276 372 C 278 362 288 360 294 368 C 300 380 306 400 306 424 L 270 424 Z', 'trab', C.boneStroke, 1]);
  const bodies = [[270, 432, 38, 26], [271, 466, 38, 26], [271, 500, 38, 26], [270, 534, 38, 26], [268, 568, 38, 26], [265, 602, 40, 28], [262, 638, 40, 28], [259, 674, 40, 28], [256, 710, 40, 28], [254, 746, 40, 28], [253, 782, 40, 28], [253, 818, 40, 28], [253, 854, 40, 26]];
  for (const [x, y, w, h] of bodies) {
    list.push([`M ${x + 5} ${y} H ${x + w - 5} Q ${x + w} ${y} ${x + w} ${y + 5} V ${y + h - 5} Q ${x + w} ${y + h} ${x + w - 5} ${y + h} H ${x + 5} Q ${x} ${y + h} ${x} ${y + h - 5} V ${y + 5} Q ${x} ${y} ${x + 5} ${y} Z`, 'trab', C.boneStroke, 1]);
  }
  const discs = [[271, 459, 36], [272, 493, 36], [271, 527, 36], [269, 561, 36], [266, 595, 38], [263, 631, 38], [260, 667, 38], [257, 703, 38], [255, 739, 38], [254, 775, 38], [253, 811, 38], [253, 847, 38]];
  for (const [x, y, w] of discs) list.push([`M ${x} ${y} H ${x + w} V ${y + 6} H ${x} Z`, '#C7DDE6', '#9DBFCC', 0.8]);
  const spines = [
    'M 236 396 L 230 410 L 192 418 L 196 406 Z', 'M 236 444 L 232 456 L 202 466 L 204 456 Z', 'M 236 478 L 232 490 L 200 502 L 202 492 Z',
    'M 236 512 L 232 524 L 198 538 L 200 528 Z', 'M 236 546 L 232 558 L 194 574 L 196 562 Z', 'M 236 580 L 232 594 L 184 614 L 186 600 Z',
    'M 234 616 L 230 630 L 182 652 L 184 638 Z', 'M 232 654 L 228 668 L 186 692 L 188 678 Z', 'M 230 692 L 226 706 L 188 730 L 190 716 Z',
  ];
  for (const s of spines) list.push([s, 'trab', C.boneStroke, 1]);
  list.push(['M 172 362 C 186 380 192 400 194 412 C 200 440 202 470 200 500 C 198 540 192 580 184 610', null, '#E3D0A6', 2, { alpha: 0.8 }]);
  return list;
}

const STATIC_MID = [
  // prevertebral tissue / posterior pharyngeal wall
  ['M 322 296 C 316 340 314 400 316 450 C 318 490 322 520 318 560 L 312 880 L 300 880 L 306 560 C 310 520 310 480 310 440 C 308 400 310 340 316 300 Z', 'fiberV', null, 0, { alpha: 0.85 }],
  // esophagus
  ['M 318 520 C 322 600 322 700 320 880 L 346 880 C 346 700 346 600 344 520 Z', '#E7A79C', '#C97C70', 1],
  ['M 331 524 C 334 560 328 600 332 640 C 336 680 328 720 332 760 C 336 800 330 840 332 880', null, '#C97C70', 1.2],
  // great vessels (ghosted) & sternum
  ['M 340 880 C 350 780 420 740 450 790 C 462 812 460 850 456 880', null, '#D96A6A', 20, { alpha: 0.28 }],
  ['M 402 700 C 420 680 450 672 476 680', null, '#6B8FD1', 12, { alpha: 0.3, cap: 'round' }],
  ['M 440 622 C 452 616 468 618 478 626 L 474 880 L 446 880 Z', 'trab', '#BFA878', 1.6],
  ['M 446 726 L 476 722', null, '#C7DDE6', 4],
  // thyroid gland, strap muscle
  ['M 410 568 A 12 20 0 1 1 386 568 A 12 20 0 1 1 410 568 Z', '#C8796C', '#A65D50', 1],
  ['M 396 446 C 410 470 416 520 416 560 C 418 590 430 610 446 618 L 452 612 C 436 600 426 580 424 552 C 422 512 418 470 404 444 Z', 'fiberV', C.muscleStroke, 0.8],
];

const NASAL = [
  ['M 514 292 C 520 280 516 270 506 262 C 480 236 450 224 420 228 C 400 232 388 246 382 262 L 372 304 L 384 306 C 420 308 470 306 506 300 Z', C.air, C.airStroke, 1.2],
  ['M 336 276 C 344 268 356 266 364 270', null, '#E7A79C', 6, { cap: 'round' }],
  ['M 404 254 C 418 246 438 246 446 252 C 432 258 416 260 404 254 Z', C.mucosa, C.mucosaStroke, 0.8],
  ['M 396 274 C 420 262 456 262 470 272 C 450 280 420 282 396 274 Z', C.mucosa, C.mucosaStroke, 0.8],
  ['M 392 296 C 420 284 470 284 492 294 C 468 302 420 304 392 296 Z', C.mucosa, C.mucosaStroke, 0.8],
];

const PALATE = [
  ['M 380 304 C 420 306 470 306 506 302 L 508 314 C 498 318 470 321 440 319 C 420 319 400 319 380 320 Z', 'trab', '#CDBA8E', 1],
  ['M 492 300 C 500 300 506 304 506 312 L 500 322 L 490 318 Z', 'trab', '#CDBA8E', 1],
];

const BRONCHI = [
  ['M 368 752 C 346 772 316 790 288 808 M 368 752 C 392 770 420 784 448 796', null, '#E3A010', 7, { cap: 'round' }],
  ['M 288 808 C 268 818 246 836 230 862 M 288 808 C 292 830 286 852 276 878 M 320 790 C 318 812 312 840 314 876 M 448 796 C 470 810 490 828 500 860 M 448 796 C 444 822 450 850 462 876 M 414 780 C 410 806 404 840 408 876', null, '#ECAF2C', 3.6, { cap: 'round' }],
  ['M 230 862 L 206 870 M 236 852 L 214 846 M 276 878 L 262 874 M 282 846 L 296 862 M 314 850 L 326 864 M 500 860 L 522 868 M 494 840 L 516 834 M 462 876 L 476 872 M 456 846 L 444 862 M 408 852 L 396 866 M 246 836 L 228 828 M 488 828 L 506 818', null, '#F3C55F', 1.8, { cap: 'round' }],
];

const LARYNX = [
  ['M 368 470 C 352 460 342 444 340 424 C 339 414 342 408 346 404 C 350 414 350 430 356 446 C 362 458 370 464 378 468 Z', '#F1E6BE', '#C6B37C', 1],
  ['M 392 452 C 404 456 410 470 410 486 L 406 512 L 394 514 C 398 496 398 476 390 462 Z', 'cart', C.cartStroke, 1],
  ['M 342 466 L 380 474 L 392 486 L 392 496 L 382 502 L 386 520 L 350 524 L 344 500 L 336 494 L 336 482 Z', C.air, C.airStroke, 1],
  ['M 334 470 L 344 478 L 336 490 Z', 'cart', C.cartStroke, 1],
  ['M 328 494 L 342 492 L 344 534 L 330 536 Z', 'cart', C.cartStroke, 1],
  ['M 404 525 A 7 6 0 1 1 390 525 A 7 6 0 1 1 404 525 Z', 'cart', C.cartStroke, 1],
];

export class BeatboxAnatomicalRenderer {
  constructor(model) {
    this.model = model;
    this.speciesHitNodes = [];
    this.autoSingButtonHit = null;
    this.particles = [];
    for (let i = 0; i < 90; i++) {
      this.particles.push({ route: i % 4 === 0 ? 'nasal' : 'oral', side: i % 2 === 0 ? 'L' : 'R', s: Math.random(), lane: Math.random() - 0.5, size: 0.8 + Math.random() * 0.8, speed: 0 });
    }
    this.puffs = [];
    this.soundWaves = [];
    this._waveCooldown = 0;
    this._strobe = 0;
    this._lipStrobe = 0;
    this._time = 0;
    this._built = false;
  }

  _build(ctx) {
    const P = (list) => list.map(([d, fill, stroke, lw, opts]) => ({ path: new Path2D(d), fill, stroke, lw, opts: opts || {} }));
    this.layers = {
      back: P(STATIC_BACK),
      vert: P(vertebraPaths()),
      mid: P(STATIC_MID),
      nasal: P(NASAL),
      palate: P(PALATE),
      bronchi: P(BRONCHI),
      larynx: P(LARYNX),
    };
    this.fills = {
      trab: makePattern(ctx, 7, (g) => {
        g.fillStyle = '#F6EEDB';
        g.fillRect(0, 0, 7, 7);
        g.fillStyle = 'rgba(217, 200, 158, 0.75)';
        g.beginPath();
        g.arc(2, 2, 1.1, 0, Math.PI * 2);
        g.arc(5.5, 5, 0.8, 0, Math.PI * 2);
        g.fill();
      }),
      fiber: makePattern(ctx, 6, (g) => {
        g.fillStyle = '#D9705F';
        g.fillRect(0, 0, 6, 6);
        g.strokeStyle = 'rgba(170, 70, 58, 0.6)';
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(0, 6);
        g.lineTo(6, 0);
        g.stroke();
      }),
      fiberV: makePattern(ctx, 6, (g) => {
        g.fillStyle = '#D47566';
        g.fillRect(0, 0, 6, 6);
        g.strokeStyle = 'rgba(174, 74, 60, 0.5)';
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(3, 0);
        g.lineTo(3.6, 6);
        g.stroke();
      }),
      cart: (() => {
        const g = ctx.createLinearGradient(330, 450, 410, 540);
        g.addColorStop(0, '#E4F0F4');
        g.addColorStop(1, '#BCD6E0');
        return g;
      })(),
      brain: (() => {
        const g = ctx.createRadialGradient(330, 170, 20, 300, 190, 190);
        g.addColorStop(0, '#F4E7E8');
        g.addColorStop(1, '#E2CCCF');
        return g;
      })(),
      skin: (() => {
        const g = ctx.createRadialGradient(400, 330, 40, 360, 460, 520);
        g.addColorStop(0, '#FBE6DA');
        g.addColorStop(0.7, '#F3D3C2');
        g.addColorStop(1, '#E9BFAA');
        return g;
      })(),
    };
    this._built = true;
  }

  _fill(f) {
    if (!f) return null;
    return this.fills[f] || f;
  }

  _drawLayer(ctx, list) {
    for (const it of list) {
      ctx.save();
      if (it.opts.alpha != null) ctx.globalAlpha = it.opts.alpha;
      if (it.fill) {
        ctx.fillStyle = this._fill(it.fill);
        ctx.fill(it.path);
      }
      if (it.stroke && it.lw > 0) {
        ctx.strokeStyle = it.stroke;
        ctx.lineWidth = it.lw;
        ctx.lineCap = it.opts.cap || 'butt';
        ctx.lineJoin = 'round';
        if (it.opts.dash) ctx.setLineDash(it.opts.dash);
        ctx.stroke(it.path);
      }
      ctx.restore();
    }
  }

  /** Catmull-Rom spline through design points (continues current path) */
  _spline(ctx, pts, moveFirst = false) {
    if (pts.length < 2) return;
    if (moveFirst) ctx.moveTo(pts[0].x, pts[0].y);
    else ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      ctx.bezierCurveTo(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6, p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6, p2.x, p2.y);
    }
  }

  _samplePolyline(pts, s) {
    if (!pts._len) {
      let total = 0;
      pts._seg = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const dd = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        pts._seg.push(dd);
        total += dd;
      }
      pts._len = total;
    }
    let target = clamp(s, 0, 1) * pts._len;
    for (let i = 0; i < pts._seg.length; i++) {
      const dd = pts._seg[i];
      if (target <= dd || i === pts._seg.length - 1) {
        const t = dd > 1e-9 ? clamp(target / dd, 0, 1) : 0;
        const a = pts[i];
        const b = pts[i + 1];
        const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx: -(b.y - a.y) / n, ny: (b.x - a.x) / n };
      }
      target -= dd;
    }
    return { x: pts[0].x, y: pts[0].y, nx: 0, ny: 0 };
  }

  _toScreenD(x, y) {
    return this.model.toScreen((x - DESIGN.OX) / DESIGN.S, (y - DESIGN.OY) / DESIGN.S);
  }

  // ------------------------------------------------------------------------------------------
  render(ctx, dt, telem) {
    const { width, height } = this.model.layout;
    const t = telem || {};
    const safeDt = clamp(dt, 0.001, 0.05);
    this._time += safeDt;
    if (!this._built) this._build(ctx);
    const D = this.model.landmarks.d;
    if (!D) return;

    ctx.clearRect(0, 0, width, height);
    this._stepEffects(safeDt, D, t);

    const { cx, cy, scale } = this.model.layout;
    const k = scale / DESIGN.S;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.translate(-DESIGN.OX, -DESIGN.OY);

    // soft floor shadow
    ctx.save();
    const sh = ctx.createRadialGradient(356, 890, 10, 356, 890, 330);
    sh.addColorStop(0, 'rgba(30, 41, 59, 0.10)');
    sh.addColorStop(1, 'rgba(30, 41, 59, 0)');
    ctx.fillStyle = sh;
    ctx.fillRect(20, 820, 680, 120);
    ctx.restore();

    this._drawSkin(ctx, D);
    this._drawLayer(ctx, this.layers.back);
    this._drawLayer(ctx, this.layers.vert);
    this._drawLayer(ctx, this.layers.mid);
    this._drawLungs(ctx, D);
    this._drawLayer(ctx, this.layers.bronchi);
    this._drawMandibleBody(ctx, D);
    this._drawNasal(ctx, D, t);
    this._drawOralLumen(ctx, D, t);
    this._drawTrachea(ctx, D, t);
    this._drawLarynx(ctx, D, t);
    if (this.model.overlays.airflow) this._drawParticles(ctx, D, t, safeDt);
    this._drawTongue(ctx, D);
    this._drawLayer(ctx, this.layers.palate);
    this._drawVelum(ctx, D);
    this._drawMandible(ctx, D);
    this._drawTeeth(ctx, D);
    this._drawLips(ctx, D, t);
    this._drawEffects(ctx);
    this._drawGlottisInset(ctx, D, t, safeDt);
    ctx.restore();

    if (this.model.overlays.muscles) this._drawMuscleActivation(ctx);
    this._drawHighlights(ctx);
    if (this.model.overlays.phonetics) this._drawPhoneticTag(ctx, safeDt);
    this._drawTimeBanner(ctx);
    this._drawLoopBadges(ctx);
    this._drawTactileOverlays(ctx);
  }

  // ------------------------------------------------------------------------------------------
  _drawSkin(ctx, D) {
    const R = D.R;
    const pr = D.pr;
    const dy = D.lowerLipDy;
    const Rs = (x, y, f = 1, kk = 1) => {
      const q = R(x + 8 * pr * f, y, kk);
      return { x: q.x, y: q.y + dy * f };
    };
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(100, 880);
    ctx.bezierCurveTo(100, 760, 112, 650, 160, 606);
    ctx.bezierCurveTo(178, 592, 182, 570, 180, 540);
    ctx.bezierCurveTo(178, 505, 172, 470, 176, 440);
    ctx.bezierCurveTo(180, 420, 168, 404, 150, 390);
    ctx.bezierCurveTo(126, 366, 112, 320, 112, 268);
    ctx.bezierCurveTo(112, 150, 200, 52, 330, 46);
    ctx.bezierCurveTo(420, 42, 478, 92, 488, 160);
    ctx.bezierCurveTo(492, 180, 492, 192, 486, 202);
    ctx.bezierCurveTo(500, 222, 528, 250, 548, 272);
    ctx.bezierCurveTo(556, 282, 548, 292, 536, 292);
    ctx.lineTo(514, 292);
    const ux = 526 + 8 * pr;
    const uy = D.upperLipInner.y;
    ctx.bezierCurveTo(518, 300, ux, 310, ux, 318);
    ctx.bezierCurveTo(ux, 326, ux - 8, uy, D.stomX + 2, uy);
    ctx.lineTo(D.lowerLipInner.x + 2, D.lowerLipInner.y);
    let a = Rs(520, 334);
    let b = Rs(528, 340);
    let c = Rs(526, 348);
    ctx.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
    a = Rs(524, 356);
    b = Rs(512, 360, 0.6);
    c = Rs(504, 362, 0.5);
    ctx.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
    a = Rs(510, 372, 0.2);
    b = R(518, 386);
    c = R(514, 396);
    ctx.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
    a = R(510, 410);
    b = R(496, 420);
    c = R(478, 424);
    ctx.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
    a = R(450, 430, 0.6);
    b = R(428, 436, 0.3);
    ctx.bezierCurveTo(a.x, a.y, b.x, b.y, 418, 452);
    ctx.bezierCurveTo(412, 480, 414, 540, 422, 580);
    ctx.bezierCurveTo(428, 600, 440, 610, 470, 616);
    ctx.bezierCurveTo(540, 628, 596, 660, 606, 740);
    ctx.lineTo(612, 880);
    ctx.closePath();
    ctx.shadowColor = 'rgba(30, 41, 59, 0.10)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = this.fills.skin;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#D9A994';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  _drawLungs(ctx, D) {
    const pL = this.model.dofs.pLung.value;
    ctx.save();
    for (const l of [D.lungL, D.lungR]) {
      ctx.beginPath();
      ctx.ellipse(l.x, l.y, l.rx, l.ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(244, 207, 200, 0.32)';
      ctx.fill();
      if (this.model.overlays.pressure) {
        ctx.fillStyle = pressureTint(pL, 0.28);
        ctx.fill();
      }
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#E2A9A0';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  _drawMandibleBody(ctx, D) {
    const R = D.R;
    const pts = [R(476, 420), R(440, 424), R(404, 420), R(390, 404), R(384, 360), R(378, 320), { x: 374, y: 304 }];
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    this._spline(ctx, pts, true);
    ctx.strokeStyle = '#EADFC4';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  _drawNasal(ctx, D, t) {
    this._drawLayer(ctx, this.layers.nasal);
    // nasopharynx down to the soft palate (opens when the velum lowers)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(382, 262);
    ctx.bezierCurveTo(360, 262, 336, 272, D.wallX(296), 296);
    ctx.lineTo(D.wallX(D.velTip.y), D.velTip.y);
    ctx.lineTo(D.velTip.x, D.velTip.y - 4);
    this._spline(ctx, [{ x: D.velTip.x, y: D.velTip.y - 4 }, { x: D.velMid.x - 2, y: D.velMid.y - 8 }, { x: 382, y: 304 }]);
    ctx.closePath();
    ctx.fillStyle = C.air;
    ctx.fill();
    if (this.model.overlays.pressure) {
      ctx.fillStyle = pressureTint(t.p0 || 0, 0.4 * D.velOpen);
      ctx.fill();
    }
    ctx.strokeStyle = C.airStroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  _oralLumenPath(ctx, D) {
    const lar = D.lar;
    ctx.beginPath();
    ctx.moveTo(D.upperLipInner.x - 2, D.upperLipInner.y);
    ctx.lineTo(504, 322);
    ctx.lineTo(D.upperTooth.tip.x - 1, D.upperTooth.tip.y - 2);
    ctx.lineTo(497, 324);
    this._spline(ctx, D.palate);
    this._spline(ctx, [{ x: 382, y: 320 }, { x: D.velMid.x, y: D.velMid.y + 8 }, { x: D.velTip.x + 4, y: D.velTip.y + 6 }]);
    ctx.lineTo(D.wallX(D.velTip.y), D.velTip.y + 4);
    const wall = [];
    for (let i = 0; i <= 8; i++) {
      const y = lerp(D.velTip.y + 4, 470 + lar, i / 8);
      wall.push({ x: D.wallX(y), y });
    }
    this._spline(ctx, wall);
    ctx.lineTo(336, 470 + lar);
    ctx.lineTo(344, 462 + lar);
    ctx.quadraticCurveTo(342, 440 + lar, D.epiglottisTip.x, D.epiglottisTip.y);
    ctx.quadraticCurveTo(D.rootLow.x - 4, D.rootLow.y, D.rootLow.x + 2, D.rootLow.y - 10);
    this._spline(ctx, [D.rootPt, D.backPt, D.bodyPt, D.bladePt, D.tipPt]);
    ctx.lineTo(D.lowerTooth.tip.x - 2, D.lowerTooth.tip.y);
    ctx.lineTo(D.lowerLipInner.x - 2, D.lowerLipInner.y);
    ctx.closePath();
  }

  _drawOralLumen(ctx, D, t) {
    ctx.save();
    this._oralLumenPath(ctx, D);
    ctx.fillStyle = C.air;
    ctx.fill();
    if (this.model.overlays.pressure) {
      const g = ctx.createLinearGradient(320, 0, 515, 0);
      g.addColorStop(0, pressureTint(t.p0 || 0, 0.55));
      g.addColorStop(0.3, pressureTint(t.p0 || 0, 0.55));
      g.addColorStop(0.55, pressureTint(t.p1 || 0, 0.6));
      g.addColorStop(0.8, pressureTint(t.p2 || 0, 0.6));
      g.addColorStop(1, pressureTint(t.p2 || 0, 0.6));
      ctx.fillStyle = g;
      ctx.fill();
    }
    ctx.strokeStyle = C.airStroke;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
  }

  _drawTrachea(ctx, D, t) {
    const lar = D.lar;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(350, 526 + lar);
    ctx.bezierCurveTo(352, 600, 354, 680, 352, 752);
    ctx.lineTo(384, 752);
    ctx.bezierCurveTo(384, 680, 384, 600, 386, 526 + lar);
    ctx.closePath();
    ctx.fillStyle = C.air;
    ctx.fill();
    if (this.model.overlays.pressure) {
      ctx.fillStyle = pressureTint(this.model.dofs.pLung.value, 0.3);
      ctx.fill();
    }
    ctx.strokeStyle = C.airStroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(350, 528 + lar);
    ctx.bezierCurveTo(352, 600, 354, 680, 352, 752);
    ctx.strokeStyle = '#C97C70';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = this.fills.cart;
    ctx.strokeStyle = C.cartStroke;
    ctx.lineWidth = 0.8;
    for (let y = 542 + Math.max(0, lar); y <= 740; y += 14) {
      ctx.beginPath();
      ctx.ellipse(388, y, 5, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawLarynx(ctx, D, t) {
    const lar = D.lar;
    ctx.save();
    // hyoid
    ctx.beginPath();
    ctx.ellipse(D.hyoid.x, D.hyoid.y, 10, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = this.fills.trab;
    ctx.fill();
    ctx.strokeStyle = '#BFA878';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.translate(0, lar);
    this._drawLayer(ctx, this.layers.larynx);
    // vestibular (false) folds bulge with grit; true folds tremble with voicing
    const ff = D.falseFold;
    ctx.beginPath();
    ctx.moveTo(390, 476);
    ctx.lineTo(350 + 8 * ff, 480);
    ctx.lineTo(390, 483 + 2 * ff);
    ctx.closePath();
    ctx.fillStyle = '#E59A8F';
    ctx.fill();
    ctx.strokeStyle = '#C07A70';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    const vib = (t.ampV || 0) > 0.05 ? 1.4 * Math.sin(this._strobe) * clamp(t.ampV, 0, 1) : 0;
    ctx.beginPath();
    ctx.moveTo(392, 489 + vib);
    ctx.lineTo(346 + 6 * clamp(D.foldGap, 0, 1), 491 + vib);
    ctx.lineTo(392, 494 + vib);
    ctx.closePath();
    ctx.fillStyle = '#FFF6F2';
    ctx.fill();
    ctx.strokeStyle = '#D2A29A';
    ctx.stroke();
    ctx.restore();
  }

  _drawTongue(ctx, D) {
    ctx.save();
    // floor muscles
    const R = D.R;
    const gh0 = R(488, 392, 0.9);
    ctx.lineCap = 'round';
    ctx.strokeStyle = this.fills.fiber;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(gh0.x, gh0.y);
    ctx.quadraticCurveTo(lerp(gh0.x, D.hyoid.x, 0.5), lerp(gh0.y, D.hyoid.y, 0.5) + 10, D.hyoid.x + 2, D.hyoid.y);
    ctx.stroke();
    const mh0 = R(494, 410, 0.9);
    ctx.strokeStyle = '#D9806F';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(mh0.x, mh0.y);
    ctx.quadraticCurveTo(lerp(mh0.x, D.hyoid.x, 0.5), lerp(mh0.y, D.hyoid.y, 0.5) + 14, D.hyoid.x + 4, D.hyoid.y + 14);
    ctx.stroke();

    ctx.beginPath();
    this._spline(ctx, [D.rootLow, D.rootPt, D.backPt, D.bodyPt, D.bladePt, D.tipPt], true);
    this._spline(ctx, [D.tipPt, D.underTip, D.floorFront, D.floorMid, D.hyoid, D.rootLow]);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, D.bodyPt.y - 20, 0, D.floorMid.y + 10);
    g.addColorStop(0, '#EE9A8B');
    g.addColorStop(0.5, '#DA6F5E');
    g.addColorStop(1, '#B9503F');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#A9483A';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.clip();
    // genioglossus fan + intrinsic longitudinal fibres
    ctx.strokeStyle = 'rgba(247, 194, 184, 0.7)';
    ctx.lineWidth = 1;
    const o = D.floorFront;
    const dorsum = [D.tipPt, D.bladePt, D.bodyPt, D.backPt, D.rootPt, D.rootLow];
    for (let i = 0; i < dorsum.length; i++) {
      ctx.beginPath();
      ctx.moveTo(o.x, o.y);
      ctx.lineTo(dorsum[i].x, dorsum[i].y);
      ctx.stroke();
      if (i < dorsum.length - 1) {
        const m = { x: (dorsum[i].x + dorsum[i + 1].x) / 2, y: (dorsum[i].y + dorsum[i + 1].y) / 2 };
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.lineTo(m.x, m.y);
        ctx.stroke();
      }
    }
    for (const f of [0.2, 0.38, 0.56]) {
      const pts = [D.tipPt, D.bladePt, D.bodyPt, D.backPt].map((q) => ({ x: lerp(q.x, o.x, f * 0.5), y: lerp(q.y, o.y, f) }));
      ctx.beginPath();
      this._spline(ctx, pts, true);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawVelum(ctx, D) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(382, 304);
    this._spline(ctx, [{ x: 382, y: 304 }, { x: D.velMid.x - 2, y: D.velMid.y - 8 }, { x: D.velTip.x, y: D.velTip.y - 4 }]);
    ctx.arc(D.velTip.x + 2, D.velTip.y + 2, 6, -Math.PI * 0.9, Math.PI * 0.45);
    this._spline(ctx, [{ x: D.velTip.x + 4, y: D.velTip.y + 6 }, { x: D.velMid.x, y: D.velMid.y + 8 }, { x: 382, y: 320 }]);
    ctx.closePath();
    ctx.fillStyle = this.fills.fiber;
    ctx.fill();
    ctx.fillStyle = `rgba(156, 63, 51, ${(0.1 + 0.2 * (1 - D.velOpen)).toFixed(3)})`;
    ctx.fill();
    ctx.strokeStyle = C.muscleStroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    // uvula
    ctx.beginPath();
    ctx.ellipse(D.velTip.x + 4, D.velTip.y + 8, 4.5, 7, -0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#E0857A';
    ctx.fill();
    ctx.strokeStyle = C.muscleStroke;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }

  _drawMandible(ctx, D) {
    const R = D.R;
    ctx.save();
    ctx.beginPath();
    this._spline(ctx, [R(500, 344), R(514, 360), R(519, 384), R(512, 404), R(490, 422), R(474, 418), R(468, 392), R(476, 362), R(500, 344)], true);
    ctx.closePath();
    ctx.fillStyle = this.fills.trab;
    ctx.fill();
    ctx.strokeStyle = '#BFA878';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _drawTooth(ctx, root, tip, w) {
    const dx = tip.x - root.x;
    const dy = tip.y - root.y;
    const n = Math.hypot(dx, dy) || 1;
    const nx = -dy / n;
    const ny = dx / n;
    ctx.beginPath();
    ctx.moveTo(root.x + nx * w * 0.35, root.y + ny * w * 0.35);
    ctx.quadraticCurveTo(lerp(root.x, tip.x, 0.6) + nx * w * 0.6, lerp(root.y, tip.y, 0.6) + ny * w * 0.6, tip.x + nx * w * 0.12, tip.y + ny * w * 0.12);
    ctx.lineTo(tip.x - nx * w * 0.12, tip.y - ny * w * 0.12);
    ctx.quadraticCurveTo(lerp(root.x, tip.x, 0.55) - nx * w * 0.55, lerp(root.y, tip.y, 0.55) - ny * w * 0.55, root.x - nx * w * 0.35, root.y - ny * w * 0.35);
    ctx.closePath();
    ctx.fillStyle = C.enamel;
    ctx.fill();
    ctx.strokeStyle = '#B9C3CC';
    ctx.lineWidth = 1;
    ctx.stroke();
    // pulp
    ctx.beginPath();
    ctx.moveTo(lerp(root.x, tip.x, 0.1), lerp(root.y, tip.y, 0.1));
    ctx.lineTo(lerp(root.x, tip.x, 0.75), lerp(root.y, tip.y, 0.75));
    ctx.strokeStyle = '#F2B8B0';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  _drawTeeth(ctx, D) {
    ctx.save();
    this._drawTooth(ctx, D.upperTooth.root, D.upperTooth.tip, 14);
    this._drawTooth(ctx, D.lowerTooth.root, D.lowerTooth.tip, 11);
    ctx.restore();
  }

  _drawLips(ctx, D, t) {
    const R = D.R;
    const pr = D.pr;
    const dy = D.lowerLipDy;
    const vib = (t.ampLip || 0) > 0.05 ? D.vibLips * Math.sin(this._lipStrobe) : 0;
    const Rs = (x, y, f = 1) => {
      const q = R(x + 8 * pr * f, y);
      return { x: q.x, y: q.y + dy * f + vib * f };
    };
    ctx.save();
    // upper lip
    const ux = 526 + 8 * pr;
    const uy = D.upperLipInner.y - vib;
    ctx.beginPath();
    ctx.moveTo(514, 292);
    ctx.bezierCurveTo(518, 300, ux, 310, ux, 318);
    ctx.bezierCurveTo(ux, 326, ux - 8, uy, D.stomX + 2, uy);
    ctx.lineTo(D.stomX - 10, uy - 1);
    ctx.bezierCurveTo(502, uy - 6, 503, 304, 514, 292);
    ctx.closePath();
    ctx.fillStyle = C.lip;
    ctx.fill();
    if (D.lipPress > 0.05) {
      ctx.fillStyle = `rgba(252, 232, 224, ${(0.35 * D.lipPress).toFixed(3)})`;
      ctx.fill();
    }
    ctx.strokeStyle = C.muscleStroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(514 + 4 * pr, (uy + 300) / 2 + 4, 6, Math.max(5, (uy - 300) / 2 - 2), 0, 0, Math.PI * 2);
    ctx.fillStyle = this.fills.fiber;
    ctx.fill();
    // lower lip
    const a = Rs(520, 334);
    const b = Rs(528, 340);
    const c = Rs(526, 348);
    const d2 = Rs(524, 356);
    const e = Rs(512, 360, 0.7);
    const f = Rs(504, 361, 0.6);
    ctx.beginPath();
    ctx.moveTo(D.lowerLipInner.x + 2, D.lowerLipInner.y + vib);
    ctx.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
    ctx.bezierCurveTo(d2.x, d2.y, e.x, e.y, f.x, f.y);
    ctx.bezierCurveTo(f.x - 4, f.y - 10, D.lowerLipInner.x - 8, D.lowerLipInner.y + 6 + vib, D.lowerLipInner.x - 8, D.lowerLipInner.y + 1 + vib);
    ctx.closePath();
    ctx.fillStyle = C.lip;
    ctx.fill();
    if (D.lipPress > 0.05) {
      ctx.fillStyle = `rgba(252, 232, 224, ${(0.35 * D.lipPress).toFixed(3)})`;
      ctx.fill();
    }
    ctx.strokeStyle = C.muscleStroke;
    ctx.stroke();
    const oc = Rs(514, 346);
    ctx.beginPath();
    ctx.ellipse(oc.x, oc.y, 6, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = this.fills.fiber;
    ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Airflow particles
  // ------------------------------------------------------------------------------------------
  _routes(D) {
    const lar = D.lar;
    const lower = (side) => [
      side === 'L' ? { x: 260, y: 860 } : { x: 470, y: 860 },
      side === 'L' ? { x: 300, y: 800 } : { x: 430, y: 790 },
      { x: 368, y: 752 },
      { x: 368, y: 600 },
      { x: 366, y: D.glottisY },
      { x: 340, y: 460 + lar },
      { x: 332, y: 420 },
      { x: 334, y: 372 },
    ];
    const lipsY = 0.5 * (D.upperLipInner.y + D.lowerLipInner.y);
    const oral = [
      { x: 350, y: 346 },
      { x: D.backPt.x, y: D.backPt.y - 8 },
      { x: D.bodyPt.x, y: 0.5 * (D.bodyPt.y + D.palY(D.bodyPt.x)) },
      { x: D.tipPt.x - 2, y: D.tipPt.y - 5 },
      { x: 504, y: 0.5 * (D.upperTooth.tip.y + lipsY) },
      { x: D.stomX + 6, y: lipsY },
      { x: 640, y: lipsY },
    ];
    const nasal = [
      { x: 334, y: 330 },
      { x: 340, y: 284 },
      { x: 400, y: 270 },
      { x: 470, y: 284 },
      { x: 510, y: 288 },
      { x: 536, y: 294 },
      { x: 600, y: 300 },
    ];
    return { oralL: [...lower('L'), ...oral], oralR: [...lower('R'), ...oral], nasalL: [...lower('L'), ...nasal], nasalR: [...lower('R'), ...nasal], branchS: 0.6 };
  }

  _drawParticles(ctx, D, t, dt) {
    const routes = this._routes(D);
    const ug = t.ug || 0;
    const ul = t.ul || 0;
    const un = t.un || 0;
    const spd = (u) => Math.sign(u) * Math.min(1.6, Math.sqrt(Math.abs(u)) * 0.22);
    ctx.save();
    ctx.lineCap = 'round';
    for (const p of this.particles) {
      const target = p.s < routes.branchS ? spd(ug) : spd(p.route === 'oral' ? ul : un);
      p.speed = lerp(p.speed, target, 1.0 - Math.exp(-dt * 10));
      p.s += dt * p.speed * 0.5;
      if (p.s > 1 || p.s < 0) {
        p.s = p.s > 1 ? p.s - 1 : p.s + 1;
        p.route = Math.abs(un) > Math.abs(ul) * (0.6 + Math.random()) ? 'nasal' : 'oral';
        p.lane = Math.random() - 0.5;
      }
      const mag = Math.abs(p.speed);
      if (mag < 0.02) continue;
      const pts = routes[`${p.route}${p.side}`];
      const a = this._samplePolyline(pts, p.s);
      const b = this._samplePolyline(pts, clamp(p.s - Math.sign(p.speed) * 0.014, 0, 1));
      const off = p.lane * 5;
      ctx.strokeStyle = p.speed < 0 ? `rgba(37, 120, 214, ${clamp(mag, 0.15, 0.75).toFixed(3)})` : `rgba(56, 189, 248, ${clamp(mag, 0.2, 0.85).toFixed(3)})`;
      ctx.lineWidth = 1.6 * p.size;
      ctx.beginPath();
      ctx.moveTo(b.x + b.nx * off, b.y + b.ny * off);
      ctx.lineTo(a.x + a.nx * off, a.y + a.ny * off);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Effects
  // ------------------------------------------------------------------------------------------
  _stepEffects(dt, D, t) {
    const lips = { x: D.stomX + 12, y: 0.5 * (D.upperLipInner.y + D.lowerLipInner.y) };
    const spawn = (kind, x, y, amp, dir) => {
      this.puffs.push({ kind, x, y, amp: clamp(amp, 0, 1.4), dir, age: 0 });
      if (this.puffs.length > 40) this.puffs.shift();
    };
    const thr = 0.16;
    if (Math.abs(t.burstLips || 0) > thr) spawn('lips', lips.x, lips.y, Math.abs(t.burstLips), Math.sign(t.burstLips));
    if (Math.abs(t.burstTip || 0) > thr) spawn('tip', D.tipPt.x + 8, D.tipPt.y - 6, Math.abs(t.burstTip), Math.sign(t.burstTip));
    if (Math.abs(t.burstBack || 0) > thr) spawn('back', D.backPt.x + 10, D.backPt.y - 8, Math.abs(t.burstBack), Math.sign(t.burstBack));
    if (Math.abs(t.burstNose || 0) > thr) spawn('nose', 540, 294, Math.abs(t.burstNose), Math.sign(t.burstNose));
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      this.puffs[i].age += dt;
      if (this.puffs[i].age > 0.45) this.puffs.splice(i, 1);
    }
    this._waveCooldown -= dt;
    const out = t.rmsOut || 0;
    if (out > 0.02 && this._waveCooldown <= 0) {
      const nasal = Math.abs(t.un || 0) > Math.abs(t.ul || 0) * 1.2;
      this.soundWaves.push({ age: 0, amp: clamp(out * 4, 0.2, 1), x: nasal ? 548 : lips.x + 6, y: nasal ? 290 : lips.y });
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
      const out = p.dir >= 0;
      const alpha = (1 - prog) * 0.7 * Math.min(1, p.amp);
      const col = out ? '224, 83, 61' : '37, 120, 214';
      if (p.kind === 'lips' || p.kind === 'nose') {
        ctx.strokeStyle = `rgba(${col}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x + (out ? 1 : -1) * prog * 18, p.y, 4 + prog * 26 * p.amp, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
        if (out && p.kind === 'lips' && p.amp > 0.45) {
          ctx.fillStyle = `rgba(120, 170, 200, ${alpha.toFixed(3)})`;
          for (let k = 0; k < 6; k++) {
            const ang = ((k * 37) % 9) / 9 - 0.45;
            const dist = (10 + ((k * 13) % 7) * 6) * prog * 1.6;
            ctx.beginPath();
            ctx.arc(p.x + Math.cos(ang) * dist, p.y + Math.sin(ang) * dist + prog * prog * 8, 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.strokeStyle = `rgba(${col}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.2;
        for (let k = 0; k < 4; k++) {
          const off = (k - 1.5) * 3;
          const len = 6 + 10 * p.amp;
          const sx = p.x + (out ? 1 : -1) * prog * 14;
          ctx.beginPath();
          ctx.moveTo(sx, p.y + off);
          ctx.lineTo(sx + (out ? len : -len), p.y + off - len * 0.15);
          ctx.stroke();
        }
      }
    }
    for (const w of this.soundWaves) {
      const prog = w.age / 1.1;
      ctx.strokeStyle = `rgba(14, 124, 153, ${((1 - prog) * 0.55 * w.amp).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(w.x, w.y, 12 + prog * 110, -Math.PI * 0.3, Math.PI * 0.3);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawGlottisInset(ctx, D, t, dt) {
    const f0 = t.f0V || 120;
    this._strobe += dt * 2 * Math.PI * clamp(2.5 + f0 * 0.025, 2.5, 14);
    this._lipStrobe += dt * 2 * Math.PI * clamp((t.fLip || 30) * 0.35, 3, 16);
    const I = D.inset;
    const cx = I.x;
    const cy = I.y;
    const r = I.r;
    ctx.save();
    ctx.strokeStyle = '#9AA6B2';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(394, D.glottisY);
    ctx.lineTo(cx - r * 0.96, cy - r * 0.15);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowColor = 'rgba(30, 41, 59, 0.12)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#D5DCE4';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 8, 0, Math.PI * 2);
    ctx.clip();
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, '#F0B2A6');
    g.addColorStop(1, '#D98273');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    // epiglottis rim
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy - 36);
    ctx.quadraticCurveTo(cx, cy - 52, cx + 26, cy - 36);
    ctx.quadraticCurveTo(cx, cy - 28, cx - 26, cy - 36);
    ctx.fillStyle = '#F1E6BE';
    ctx.fill();
    const amp = clamp(t.ampV || 0, 0, 1.2);
    const vib = amp * Math.abs(Math.sin(this._strobe));
    const open = clamp(Math.max(0, D.foldGap) * 0.55 + vib * 0.16, 0, 0.6);
    const ant = { x: cx, y: cy - 28 };
    const postY = cy + 30;
    const halfW = r * (0.02 + open * 0.75);
    ctx.fillStyle = (t.ug || 0) < -0.05 ? 'rgba(24, 60, 110, 0.9)' : 'rgba(74, 22, 16, 0.92)';
    ctx.beginPath();
    ctx.moveTo(ant.x, ant.y);
    ctx.quadraticCurveTo(cx - halfW * 1.1, cy, cx - halfW, postY);
    ctx.lineTo(cx + halfW, postY);
    ctx.quadraticCurveTo(cx + halfW * 1.1, cy, ant.x, ant.y);
    ctx.fill();
    // false folds
    const ff = D.falseFold;
    ctx.strokeStyle = '#D07567';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 22, cy - 22);
      ctx.quadraticCurveTo(cx + s * (26 - 10 * ff), cy, cx + s * (24 - 8 * ff), cy + 34);
      ctx.stroke();
    }
    // true folds
    ctx.fillStyle = '#FFF8F4';
    ctx.strokeStyle = '#D8B4AC';
    ctx.lineWidth = 1;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(ant.x, ant.y);
      ctx.quadraticCurveTo(cx + s * halfW * 1.1, cy, cx + s * halfW, postY);
      ctx.lineTo(cx + s * (halfW + 9), postY);
      ctx.quadraticCurveTo(cx + s * (halfW + 11), cy, ant.x + s * 2, ant.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#D98273';
    ctx.strokeStyle = C.muscleStroke;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * (halfW + 8), postY + 6, 8, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.font = `500 11px ${FONT}`;
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'center';
    ctx.fillText('glottis, from above', cx, cy + r + 16);
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Screen-space overlays
  // ------------------------------------------------------------------------------------------
  _drawMuscleActivation(ctx) {
    const d = this.model.dofs;
    const dev = (k, s) => Math.abs(d[k].value - d[k].rest) / s + Math.abs(d[k].vel) / (s * 25);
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
    const s = this.model.layout.scale;
    ctx.save();
    for (const [id, raw] of groups) {
      const act = clamp(raw, 0, 1);
      if (act < 0.08) continue;
      const a = this.model.getPartAnchorNorm(id);
      const c = this.model.toScreen(a.nx, a.ny);
      const r = s * (id === 'lungs' ? 0.2 : 0.05 + 0.03 * act);
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
      g.addColorStop(0, `rgba(224, 60, 40, ${(0.42 * act).toFixed(3)})`);
      g.addColorStop(1, 'rgba(224, 60, 40, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawHighlights(ctx) {
    const ids = new Set();
    if (this.model.hoveredPart) ids.add(this.model.hoveredPart);
    for (const g of this.model.activeGrabs.values()) ids.add(g.partId);
    const s = this.model.layout.scale;
    ctx.save();
    for (const id of ids) {
      if (!id || id === 'plexus' || id.startsWith('species_')) continue;
      const a = this.model.getPartAnchorNorm(id);
      const c = this.model.toScreen(a.nx, a.ny);
      const r = s * (id === 'lungs' ? 0.16 : id === 'folds' ? 0.12 : 0.07);
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
      g.addColorStop(0, 'rgba(14, 124, 153, 0.28)');
      g.addColorStop(1, 'rgba(14, 124, 153, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  _drawPhoneticTag(ctx, dt) {
    const act = this.model.activeSound;
    if (act && SOUNDS[act.id]) this._tag = { id: act.id, hold: 0.45 };
    else if (this._tag) {
      this._tag.hold -= dt;
      if (this._tag.hold <= 0) this._tag = null;
    }
    if (!this._tag) return;
    const def = SOUNDS[this._tag.id];
    const info = SOUND_INFO[this._tag.id] || {};
    const anchorId = { lips: 'lips', tip: 'tongueTip', back: 'tongueBack', glottis: 'larynx', nose: 'velum' }[def.place] || 'lips';
    const a = this.model.getPartAnchorNorm(anchorId);
    const c = this.model.toScreen(a.nx, a.ny);
    const alpha = clamp(this._tag.hold / 0.2, 0, 1);
    const compact = this.model.layout.isPortrait;
    const line1 = `${info.ipa || ''}  ${def.name}`;
    const line2 = info.mechanism || '';
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `600 12px ${FONT}`;
    const w1 = ctx.measureText(line1).width;
    ctx.font = `400 11px ${FONT}`;
    const w2 = compact ? 0 : ctx.measureText(line2).width;
    const w = Math.max(w1, w2) + 24;
    const h = compact ? 26 : 42;
    const bx = c.x - w / 2;
    const by = c.y - 0.16 * this.model.layout.scale - h;
    ctx.strokeStyle = '#9AA6B2';
    ctx.beginPath();
    ctx.moveTo(c.x, by + h);
    ctx.lineTo(c.x, c.y - 4);
    ctx.stroke();
    ctx.shadowColor = 'rgba(30, 41, 59, 0.16)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = C.ink;
    this._roundRect(ctx, bx, by, w, h, 13);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 12px ${FONT}`;
    ctx.fillText(line1, c.x, by + (compact ? 17 : 18));
    if (!compact) {
      ctx.fillStyle = '#BFC8D3';
      ctx.font = `400 11px ${FONT}`;
      ctx.fillText(line2, c.x, by + 33);
    }
    ctx.restore();
  }

  _drawTimeBanner(ctx) {
    const m = this.model;
    let text = null;
    if (m.inspect) {
      const ms = Math.round(m.inspect.lt * 1000);
      text = `Step-through · ${SOUNDS[m.inspect.sound]?.name || ''} · ${ms >= 0 ? '+' : ''}${ms} ms ${ms < 0 ? '(closure)' : '(release)'}`;
    } else if (m.timeScale < 0.999) {
      text = m.timeScale <= 0 ? 'Paused' : `Slow motion ×${m.timeScale.toFixed(2)}`;
    }
    if (m.abCompare) text = `${text ? `${text} · ` : ''}A/B anatomy: ${m.currentPerformer.label}`;
    else if (m.performerOverrideId) text = `${text ? `${text} · ` : ''}${m.currentPerformer.label}`;
    if (!text) return;
    const st = m.layout.stage || { x: 0, y: 0, w: m.layout.width };
    ctx.save();
    ctx.font = `600 12px ${FONT}`;
    const w = ctx.measureText(text).width + 28;
    const x = st.x + st.w / 2 - w / 2;
    const y = st.y + 6;
    ctx.fillStyle = C.ink;
    this._roundRect(ctx, x, y, w, 28, 14);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(text, st.x + st.w / 2, y + 18.5);
    ctx.restore();
  }

  _drawLoopBadges(ctx) {
    if (this.model.partLoops.size === 0) return;
    ctx.save();
    ctx.font = `600 11px ${FONT}`;
    for (const [partId, loop] of this.model.partLoops) {
      const a = this.model.getPartAnchorNorm(partId);
      const c = this.model.toScreen(a.nx, a.ny);
      const bx = c.x + 12;
      const by = c.y - 14;
      const prog = loop.active ? loop.cursor / Math.max(0.01, loop.duration) : 0;
      const col = loop.recording ? C.red : C.teal;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (loop.recording ? 1 : prog || 0.01));
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillText(loop.recording ? 'rec' : 'loop', bx + 11, by + 4);
    }
    ctx.restore();
  }

  _drawTactileOverlays(ctx) {
    ctx.save();
    for (const rip of this.model.tremor.ripples) {
      const pt = this.model.toScreen(rip.nx, rip.ny);
      const prog = rip.age / 0.72;
      ctx.strokeStyle = `rgba(14, 124, 153, ${((1 - prog) * 0.5).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6 + prog * 36 * rip.strength, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const grab of this.model.activeGrabs.values()) {
      if (grab.armed) continue;
      const a = this.model.getPartAnchorNorm(grab.partId);
      const p = this.model.toScreen(a.nx, a.ny);
      ctx.strokeStyle = 'rgba(14, 124, 153, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(grab.screenX, grab.screenY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.teal;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(grab.screenX, grab.screenY, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
