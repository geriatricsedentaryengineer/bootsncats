/**
 * @fileoverview BootsNCats live anatomy renderer — realistic midsagittal section.
 *
 * Painted like a medical-atlas plate of a median section through the head, neck and upper
 * thorax: scalp layers, calvaria with diploë, the medial surface of the brain (gyri, corpus
 * callosum, thalamus, brainstem, cerebellum with arbor vitae), skull base with sphenoid sinus,
 * the lateral nasal wall with its conchae, hard and soft palate, incisors in their alveoli, a
 * muscular tongue, lips, the pharynx, larynx, trachea, oesophagus, cervical/thoracic spine with
 * cord and meninges, sternum, mediastinum and translucent lungs.
 *
 * Tissue is drawn with procedural textures (cancellous bone, red marrow, fat lobules, muscle
 * fibre, lung parenchyma, mucosa) built once at device resolution. Everything that never moves
 * is painted into an offscreen cache whenever the layout changes; every articulator (jaw, lips,
 * tongue, soft palate, larynx, vocal folds, lungs) and every airway lumen is rebuilt each frame
 * from the physical model. Lumens are tinted by real cavity pressure, airflow particles follow
 * the measured flows, and bursts, spit, hiss and sound wavefronts come from the audio telemetry.
 */

import { SOUND_INFO, SOUNDS } from '../driver/beatbox-patterns.js';
import { clamp, lerp, DESIGN } from '../physics/vocal-tract-model.js';

const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const TAU = Math.PI * 2;

const C = {
  ink: '#18202B',
  muted: '#5B6675',
  teal: '#0E7C99',
  red: '#E0533D',
  amber: '#E3A010',
};

/** Atlas palette */
const P = {
  epidermis: '#B97A63',
  dermis: '#E3AE95',
  tissue: '#ECCFBE',
  tissueDeep: '#E2BBA6',
  muscle: '#A9443A',
  muscleLight: '#C9614F',
  muscleDark: '#7A2620',
  mucosa: '#E5A094',
  mucosaDark: '#C1736A',
  mucosaLight: '#F6C9BE',
  cavity: '#9A4C46',
  cavityDeep: '#56211F',
  cortex: '#F4ECD9',
  boneEdge: '#A58A5E',
  cart: '#DCE8EA',
  cartEdge: '#8BA9B4',
  elastic: '#EEDDA6',
  elasticEdge: '#B99E5A',
  grey: '#D7BBB0',
  greyDark: '#B6928A',
  white: '#F4EBDD',
  sulcus: '#7C5A53',
  dura: '#E7DED3',
  csf: '#D3E1E4',
  artery: '#B5372F',
  vein: '#4D5F99',
  enamel: '#F8F6EF',
  dentin: '#F0DFB9',
  pulp: '#E2A497',
  gingiva: '#E08A82',
  vermilion: '#C9615C',
  disc: '#D4E1E3',
  nucleus: '#EDF2F1',
  cord: '#F3ECDF',
  fat: '#EDCD7C',
};

function pressureTint(kPa, maxAlpha = 0.5) {
  const a = clamp(Math.abs(kPa) / 2.0, 0, 1) * maxAlpha;
  return kPa >= 0 ? `rgba(255, 92, 60, ${a.toFixed(3)})` : `rgba(60, 140, 255, ${a.toFixed(3)})`;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Procedural tissue tiles (device pixels, seamless)
// ---------------------------------------------------------------------------------------------
function makeTile(size, draw) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d'), size);
  return c;
}

/** Draw a shape at every wrapped position that touches the tile, so tiles repeat seamlessly */
function wrap9(S, x, y, r, fn) {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const X = x + dx * S;
      const Y = y + dy * S;
      if (X + r < 0 || X - r > S || Y + r < 0 || Y - r > S) continue;
      fn(X, Y);
    }
  }
}

function buildTiles() {
  const T = {};
  // Cancellous bone: pale trabeculae around yellow-marrow pores
  T.cancellous = makeTile(120, (g, S) => {
    const r = mulberry32(11);
    g.fillStyle = '#EADBB8';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 78; i++) {
      const x = r() * S;
      const y = r() * S;
      const rx = 1.8 + r() * 4.6;
      const ry = rx * (0.45 + r() * 0.6);
      const a = r() * Math.PI;
      const red = r() < 0.28;
      wrap9(S, x, y, rx + 2, (X, Y) => {
        g.beginPath();
        g.ellipse(X, Y, rx, ry, a, 0, TAU);
        g.fillStyle = red ? 'rgba(201, 138, 108, 0.85)' : 'rgba(208, 176, 124, 0.9)';
        g.fill();
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(251, 244, 226, 0.95)';
        g.stroke();
      });
    }
  });
  // Red marrow (vertebral bodies, diploë)
  T.marrow = makeTile(120, (g, S) => {
    const r = mulberry32(23);
    g.fillStyle = '#E6CDA9';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 92; i++) {
      const x = r() * S;
      const y = r() * S;
      const rx = 1.5 + r() * 4.0;
      const ry = rx * (0.5 + r() * 0.5);
      const a = r() * Math.PI;
      const tone = r();
      wrap9(S, x, y, rx + 2, (X, Y) => {
        g.beginPath();
        g.ellipse(X, Y, rx, ry, a, 0, TAU);
        g.fillStyle = tone < 0.55 ? 'rgba(190, 112, 88, 0.8)' : tone < 0.85 ? 'rgba(207, 150, 112, 0.85)' : 'rgba(168, 92, 76, 0.8)';
        g.fill();
        g.lineWidth = 0.9;
        g.strokeStyle = 'rgba(246, 234, 210, 0.9)';
        g.stroke();
      });
    }
  });
  // Subcutaneous / mediastinal fat lobules
  T.fat = makeTile(150, (g, S) => {
    const r = mulberry32(5);
    g.fillStyle = '#E4BF68';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 46; i++) {
      const x = r() * S;
      const y = r() * S;
      const rr = 7 + r() * 11;
      wrap9(S, x, y, rr + 2, (X, Y) => {
        const gr = g.createRadialGradient(X - rr * 0.3, Y - rr * 0.35, rr * 0.1, X, Y, rr);
        gr.addColorStop(0, '#FCEBB8');
        gr.addColorStop(0.7, '#F1D387');
        gr.addColorStop(1, '#E2BB66');
        g.beginPath();
        g.arc(X, Y, rr, 0, TAU);
        g.fillStyle = gr;
        g.fill();
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(196, 146, 70, 0.75)';
        g.stroke();
      });
    }
  });
  // Soft mottling for living tissue
  T.mottle = makeTile(200, (g, S) => {
    const r = mulberry32(31);
    for (let i = 0; i < 90; i++) {
      const x = r() * S;
      const y = r() * S;
      const rr = 8 + r() * 26;
      const light = r() < 0.5;
      const a = 0.04 + r() * 0.06;
      wrap9(S, x, y, rr, (X, Y) => {
        const gr = g.createRadialGradient(X, Y, 0, X, Y, rr);
        gr.addColorStop(0, light ? `rgba(255, 246, 240, ${a})` : `rgba(110, 44, 32, ${a})`);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(X - rr, Y - rr, rr * 2, rr * 2);
      });
    }
  });
  // Longitudinal muscle fibre (horizontal in tile space; rotate per muscle)
  T.fibre = makeTile(64, (g, S) => {
    const r = mulberry32(41);
    for (let y = 0.6; y < S; y += 2.3) {
      const dark = r() < 0.62;
      const amp = 0.3 + r() * 0.6;
      const ph = r() * TAU;
      g.beginPath();
      for (let x = 0; x <= S; x += 4) {
        const yy = y + Math.sin((x / S) * TAU * 2 + ph) * amp;
        if (x === 0) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.lineWidth = dark ? 0.8 : 0.7;
      g.strokeStyle = dark ? `rgba(86, 18, 12, ${(0.14 + r() * 0.22).toFixed(3)})` : `rgba(255, 196, 180, ${(0.12 + r() * 0.2).toFixed(3)})`;
      g.stroke();
    }
  });
  // Muscle cut across its fibres (fascicles)
  T.fascicle = makeTile(72, (g, S) => {
    const r = mulberry32(43);
    for (let i = 0; i < 150; i++) {
      const x = r() * S;
      const y = r() * S;
      const rr = 0.9 + r() * 2.2;
      wrap9(S, x, y, rr + 1, (X, Y) => {
        g.beginPath();
        g.ellipse(X, Y, rr, rr * (0.7 + r() * 0.3), r() * Math.PI, 0, TAU);
        g.fillStyle = 'rgba(96, 22, 16, 0.28)';
        g.fill();
        g.lineWidth = 0.6;
        g.strokeStyle = 'rgba(255, 210, 196, 0.25)';
        g.stroke();
      });
    }
  });
  // Lung parenchyma (alveoli, lobular septa, anthracotic specks)
  T.lung = makeTile(128, (g, S) => {
    const r = mulberry32(53);
    g.fillStyle = '#D3A19D';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 300; i++) {
      const x = r() * S;
      const y = r() * S;
      const rr = 1.3 + r() * 3.2;
      wrap9(S, x, y, rr + 1, (X, Y) => {
        g.beginPath();
        g.arc(X, Y, rr, 0, TAU);
        g.fillStyle = 'rgba(240, 206, 200, 0.92)';
        g.fill();
        g.lineWidth = 0.6;
        g.strokeStyle = 'rgba(166, 112, 108, 0.8)';
        g.stroke();
      });
    }
    g.strokeStyle = 'rgba(150, 104, 104, 0.55)';
    g.lineWidth = 0.9;
    for (let i = 0; i < 9; i++) {
      let x = r() * S;
      let y = r() * S;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += (r() - 0.5) * 40;
        y += (r() - 0.5) * 40;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < 46; i++) {
      const x = r() * S;
      const y = r() * S;
      g.beginPath();
      g.arc(x, y, 0.5 + r() * 1.2, 0, TAU);
      g.fillStyle = 'rgba(78, 70, 82, 0.5)';
      g.fill();
    }
  });
  // Grey-matter grain
  T.grain = makeTile(110, (g, S) => {
    const r = mulberry32(61);
    for (let i = 0; i < 420; i++) {
      const x = r() * S;
      const y = r() * S;
      g.beginPath();
      g.arc(x, y, 0.4 + r() * 0.9, 0, TAU);
      g.fillStyle = r() < 0.5 ? 'rgba(120, 78, 70, 0.13)' : 'rgba(255, 248, 244, 0.18)';
      g.fill();
    }
  });
  // Lingual papillae
  T.papillae = makeTile(36, (g, S) => {
    const r = mulberry32(71);
    for (let i = 0; i < 30; i++) {
      const x = r() * S;
      const y = r() * S;
      const rr = 0.9 + r() * 0.9;
      wrap9(S, x, y, rr + 1.5, (X, Y) => {
        g.beginPath();
        g.arc(X, Y + 0.7, rr, 0, TAU);
        g.fillStyle = 'rgba(120, 38, 30, 0.25)';
        g.fill();
        g.beginPath();
        g.arc(X, Y, rr, 0, TAU);
        g.fillStyle = 'rgba(252, 206, 196, 0.6)';
        g.fill();
      });
    }
  });
  // Hyaline-cartilage lacunae
  T.lacunae = makeTile(56, (g, S) => {
    const r = mulberry32(83);
    for (let i = 0; i < 26; i++) {
      const x = r() * S;
      const y = r() * S;
      const a = r() * Math.PI;
      wrap9(S, x, y, 4, (X, Y) => {
        g.fillStyle = 'rgba(104, 146, 160, 0.35)';
        g.beginPath();
        g.ellipse(X, Y, 1.4, 0.9, a, 0, TAU);
        g.fill();
        if (r() < 0.5) {
          g.beginPath();
          g.ellipse(X + 2.6 * Math.cos(a), Y + 2.6 * Math.sin(a), 1.2, 0.8, a, 0, TAU);
          g.fill();
        }
      });
    }
  });
  return T;
}

// ---------------------------------------------------------------------------------------------
// Static geometry (design coordinates; head faces right)
// ---------------------------------------------------------------------------------------------
const SKULL_OUTER = 'M 232 372 C 200 372 176 366 160 352 C 128 320 124 272 126 250 C 130 146 210 64 330 60 C 418 58 466 104 474 160 C 477 176 477 188 474 198';
const SKULL_INNER = 'M 226 356 C 204 356 190 352 176 340 C 148 310 142 272 144 252 C 150 160 220 82 330 78 C 410 76 452 116 458 162 C 460 176 458 186 452 194';
const CALVARIA = `${SKULL_OUTER} L 452 194 C 458 186 460 176 458 162 C 452 116 410 76 330 78 C 220 82 150 160 144 252 C 142 272 148 310 176 340 C 190 352 204 356 226 356 Z`;
const CRANIAL_CAVITY = 'M 452 194 C 458 186 460 176 458 162 C 452 116 410 76 330 78 C 220 82 150 160 144 252 C 142 272 148 310 176 340 C 190 352 204 356 226 356 L 262 360 L 290 350 C 316 308 340 262 350 232 L 356 236 C 362 254 382 254 386 240 L 400 236 L 424 228 C 436 222 446 210 452 194 Z';
const FRONTAL_SINUS = 'M 462 146 C 470 156 473 176 471 192 C 467 198 460 198 457 192 C 455 176 456 158 462 146 Z';
const SKULL_BASE = 'M 452 194 C 446 210 436 222 424 228 L 400 236 L 386 240 C 382 254 362 254 356 236 L 350 232 C 340 262 316 310 290 350 L 296 358 C 304 334 310 312 318 296 C 330 284 352 280 378 278 L 386 278 C 392 270 398 260 402 251 C 410 244 418 241 428 239 C 446 235 460 228 470 214 L 474 200 Z';
const SPHENOID_SINUS = 'M 360 258 C 368 255 384 255 393 259 C 396 264 394 270 388 273 C 378 275 366 275 358 272 C 354 268 355 262 360 258 Z';

const CEREBRUM = 'M 448 196 C 458 160 446 112 396 92 C 340 72 262 80 206 116 C 168 140 150 190 150 236 C 149 250 150 262 153 270 C 186 256 226 240 262 228 C 288 222 312 222 334 226 C 352 230 370 234 388 232 C 410 230 432 220 448 196 Z';
const CORPUS_CALLOSUM = 'M 376 198 C 392 192 402 176 400 160 C 396 138 372 128 338 126 C 298 124 266 134 250 154 C 240 168 244 186 258 192 C 268 196 276 188 274 176 C 284 160 306 150 336 148 C 362 148 380 156 382 170 C 384 182 376 190 368 194 Z';
const SEPTUM = 'M 274 178 C 290 160 320 152 346 152 C 368 154 380 164 380 176 C 378 186 372 192 366 196 C 360 186 350 176 336 174 C 312 170 290 174 274 178 Z';
const THALAMUS = 'M 286 200 C 290 186 310 180 330 182 C 348 184 356 194 352 206 C 346 216 326 220 306 218 C 292 216 284 210 286 200 Z';
const HYPOTHALAMUS = 'M 352 206 C 362 208 372 216 378 226 C 372 232 362 234 354 232 C 346 228 344 218 352 206 Z';
const BRAINSTEM = 'M 334 226 C 330 240 320 248 316 260 C 312 272 314 286 310 298 C 306 312 298 326 292 338 C 286 350 280 362 274 376 L 254 400 L 244 396 C 250 384 256 370 262 356 C 268 342 272 330 276 318 C 280 304 284 290 284 274 C 284 262 282 250 286 240 C 292 230 310 224 334 226 Z';
const CEREBELLUM = 'M 270 244 C 250 240 222 246 200 258 C 178 270 162 288 160 308 C 158 328 172 344 192 352 C 214 360 244 358 264 348 C 274 344 279 338 279 330 C 273 322 270 310 272 298 C 274 280 276 256 270 244 Z';
const FOURTH_VENTRICLE = 'M 284 258 C 280 272 274 286 268 296 C 274 306 280 316 282 326 C 286 302 288 280 284 258 Z';

const NASAL_CAVITY = 'M 520 294 C 518 284 514 272 508 262 C 500 250 486 236 470 222 C 458 230 444 234 428 238 C 416 242 406 246 402 252 C 398 262 392 270 386 278 L 384 306 C 420 305 470 303 506 300 C 512 299 518 297 520 294 Z';
const CONCHAE = [
  // [path, meatus shadow path]
  ['M 488 288 C 488 279 474 277 460 278 C 440 279 412 281 394 285 C 389 289 391 296 398 297 C 420 296 450 296 476 295 C 486 295 490 292 488 288 Z', 'M 396 298 C 430 300 460 300 486 296'],
  ['M 468 268 C 468 259 452 257 440 258 C 424 259 408 261 398 265 C 393 269 397 276 404 276 C 420 275 440 274 458 274 C 466 274 470 272 468 268 Z', 'M 402 278 C 424 279 446 278 466 274'],
  ['M 438 248 C 436 243 426 243 418 245 C 411 247 405 249 403 253 C 405 258 411 258 419 256 C 427 255 438 253 438 248 Z', 'M 405 259 C 418 259 430 258 438 254'],
];
const NASAL_BONE = 'M 474 198 C 484 210 492 222 501 236 L 497 241 C 488 228 479 216 470 207 Z';
const NASAL_CARTILAGE = 'M 501 237 C 518 249 535 260 549 270 L 547 274 C 532 264 515 253 498 241 Z';
const ALAR_CARTILAGE = 'M 548 271 C 559 276 559 288 548 291 C 541 292 535 291 531 290 L 532 287.5 C 539 288.5 549 287 553 281 C 553 277 549 274.5 545 274 Z';

const NECK_MUSCLE = 'M 146 912 C 144 830 145 762 151 716 C 157 682 163 658 165 642 C 171 608 175 562 175 512 C 175 466 169 430 159 406 C 151 388 141 368 135 346 C 140 342 150 348 160 352 C 176 366 200 372 228 372 L 238 388 L 238 640 L 232 912 Z';
const NUCHAL_LIGAMENT = 'M 136 336 C 150 380 166 430 176 480 C 182 530 182 590 172 646';

const PALATE_BONE = 'M 384 304 C 420 303 470 301 508 297 C 512 296 515 296 517 297 C 515 304 511 312 508 321 C 504 323 500 323 497 322 C 492 320 488 318 484 317 C 466 316 440 315 412 315 C 398 315 388 314 381 312 C 378 309 379 306 384 304 Z';
const PALATE_MUCOSA = 'M 381 312 C 388 314 398 315 412 315 C 440 315 466 316 484 317 C 488 318 492 320 497 322 L 494 319 C 480 321 470 320 455 319 C 440 318 420 318 410 318 C 400 318 390 319 382 319 Z';

const MANUBRIUM = 'M 450 668 C 458 662 478 662 486 668 C 490 700 490 740 490 768 L 452 768 C 450 740 449 700 450 668 Z';
const STERNUM_BODY = 'M 452 776 L 490 776 C 492 820 494 870 496 914 L 456 914 C 454 870 453 820 452 776 Z';

const LUNG = 'M 320 652 C 342 646 364 662 382 684 C 410 718 438 760 450 812 C 458 848 460 884 460 914 L 204 914 C 198 862 196 802 204 752 C 214 706 262 660 320 652 Z';

/** Vertebral bodies C3..T7 [x, y, w, h]; C2 (with dens) is drawn separately */
const BODIES = [
  [271, 466, 38, 26],
  [271, 500, 38, 26],
  [270, 534, 38, 26],
  [268, 568, 38, 26],
  [265, 602, 40, 28],
  [262, 638, 40, 28],
  [259, 674, 40, 28],
  [256, 710, 40, 28],
  [254, 746, 40, 28],
  [253, 782, 40, 28],
  [253, 818, 40, 28],
  [253, 854, 40, 28],
  [253, 890, 40, 28],
];
/** Spinous process [length, angle(deg, downward)] for C2..T7 */
const SPINES = [
  [44, 10],
  [32, 14],
  [32, 16],
  [34, 18],
  [38, 22],
  [54, 24],
  [58, 32],
  [60, 42],
  [62, 50],
  [62, 54],
  [62, 56],
  [62, 56],
  [62, 56],
  [62, 56],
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
    this._tiles = null;
    this._pats = new Map();
    this.ppu = 1;
    this._cacheKey = '';
    this._cache = null;
    this._paths = null;
  }

  // ------------------------------------------------------------------------------------------
  // Texture & path plumbing
  // ------------------------------------------------------------------------------------------
  _pat(ctx, name, angle = 0, scale = 1) {
    const key = `${name}|${angle}|${scale}`;
    let e = this._pats.get(key);
    if (!e) {
      e = { p: ctx.createPattern(this._tiles[name], 'repeat'), ppu: 0 };
      this._pats.set(key, e);
    }
    if (!e.ppu) {
      // Tile pixels map to a fixed anatomical size (1/3 design unit), crisp on any screen density
      e.p.setTransform(new DOMMatrix().rotateSelf(angle).scaleSelf(scale / 3));
      e.ppu = 1;
    }
    return e.p;
  }

  _P(d) {
    if (!this._paths) this._paths = new Map();
    let p = this._paths.get(d);
    if (!p) {
      p = new Path2D(d);
      this._paths.set(d, p);
    }
    return p;
  }

  /** Soft shadow cast inward from a shape's edges (depth / curvature) */
  _inner(g, path, color, blur, ox = 0, oy = 0, box = [0, 0, 720, 940]) {
    if (g !== this._cacheCtx) {
      // per-frame shapes: layered strokes instead of a Gaussian blur (much cheaper to raster)
      const m = /rgba?\(([^,]+),([^,]+),([^,]+)(?:,([^)]+))?\)/.exec(color);
      const rgb = m ? `${m[1].trim()}, ${m[2].trim()}, ${m[3].trim()}` : '0, 0, 0';
      const a0 = m && m[4] ? parseFloat(m[4]) : 1;
      g.save();
      g.clip(path);
      g.translate(ox, oy);
      g.lineJoin = 'round';
      for (const [w, a] of [[2.4, 0.16], [1.6, 0.2], [1.0, 0.26], [0.5, 0.34]]) {
        g.strokeStyle = `rgba(${rgb}, ${(a0 * a).toFixed(3)})`;
        g.lineWidth = blur * w;
        g.stroke(path);
      }
      g.restore();
      return;
    }
    g.save();
    g.clip(path);
    g.shadowColor = color;
    g.shadowBlur = blur * this.ppu;
    g.shadowOffsetX = ox * this.ppu;
    g.shadowOffsetY = oy * this.ppu;
    const outer = new Path2D();
    outer.rect(box[0] - 60, box[1] - 60, box[2] + 120, box[3] + 120);
    outer.addPath(path);
    g.fillStyle = '#000';
    g.fill(outer, 'evenodd');
    g.restore();
  }

  _lin(g, x0, y0, x1, y1, stops) {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    for (const [o, c] of stops) gr.addColorStop(o, c);
    return gr;
  }

  _rad(g, x0, y0, r0, x1, y1, r1, stops) {
    const gr = g.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (const [o, c] of stops) gr.addColorStop(o, c);
    return gr;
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

  /** Sample a Catmull-Rom spline into points */
  _splinePts(pts, per = 8) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
      const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
      for (let k = 0; k < per; k++) {
        const t = k / per;
        const u = 1 - t;
        out.push({
          x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x,
          y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y,
        });
      }
    }
    out.push({ ...pts[pts.length - 1] });
    return out;
  }

  /** Offset a sampled polyline along its left normal */
  _offset(pts, d) {
    return pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: p.x - ((b.y - a.y) / n) * d, y: p.y + ((b.x - a.x) / n) * d };
    });
  }

  _poly(path, pts, move = true) {
    pts.forEach((p, i) => (i === 0 && move ? path.moveTo(p.x, p.y) : path.lineTo(p.x, p.y)));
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

  /** Paint a bone: cancellous core, cortical shell */
  _bone(g, path, { tex = 'cancellous', cortex = 2.4, edge = P.boneEdge, shadow = true, box } = {}) {
    g.save();
    g.fillStyle = this._pat(g, tex);
    g.fill(path);
    if (shadow) this._inner(g, path, 'rgba(110, 76, 40, 0.45)', 4, 0, 1, box);
    g.save();
    g.clip(path);
    g.lineJoin = 'round';
    g.strokeStyle = P.cortex;
    g.lineWidth = cortex * 2;
    g.stroke(path);
    g.strokeStyle = 'rgba(214, 196, 158, 0.8)';
    g.lineWidth = 0.6;
    g.stroke(path);
    g.restore();
    g.strokeStyle = edge;
    g.lineWidth = 0.9;
    g.stroke(path);
    g.restore();
  }

  /** Hyaline cartilage: pearly, translucent, with perichondrium */
  _cartilage(g, path) {
    g.save();
    g.fillStyle = '#E3ECEC';
    g.fill(path);
    g.fillStyle = this._pat(g, 'lacunae');
    g.fill(path);
    this._inner(g, path, 'rgba(96, 132, 146, 0.55)', 3, 0.5, 1, [320, 440, 100, 110]);
    g.strokeStyle = 'rgba(236, 226, 214, 0.95)';
    g.lineWidth = 1.6;
    g.stroke(path);
    g.strokeStyle = 'rgba(120, 140, 146, 0.75)';
    g.lineWidth = 0.6;
    g.stroke(path);
    g.restore();
  }

  /** Paint a muscle with fibre direction */
  _muscle(g, path, angle, { base, light = P.muscleLight, dark = P.muscleDark, box, x0, y0, x1, y1, shade = true, outline = true } = {}) {
    g.save();
    g.fillStyle = base || this._lin(g, x0 ?? 0, y0 ?? 0, x1 ?? 0, y1 ?? 900, [[0, light], [1, dark]]);
    g.fill(path);
    g.fillStyle = this._pat(g, 'fibre', angle);
    g.fill(path);
    if (shade) this._inner(g, path, 'rgba(60, 10, 6, 0.55)', 5, 0, 1.5, box);
    if (outline) {
      g.strokeStyle = 'rgba(96, 28, 22, 0.75)';
      g.lineWidth = 0.8;
      g.stroke(path);
    }
    g.restore();
  }

  /** Paint a cavity seen in section: dark depths, mucosa-lit rim */
  _cavity(g, path, cx, cy, rad, { deep = P.cavityDeep, mid = P.cavity, rim = 'rgba(232, 150, 136, 0.9)', glow = 7, box } = {}) {
    g.save();
    g.fillStyle = this._rad(g, cx, cy, rad * 0.05, cx, cy, rad, [[0, deep], [1, mid]]);
    g.fill(path);
    // lateral wall lit near the cut edge, fading into the depths
    this._inner(g, path, rim, glow, 0, 0, box || [cx - rad * 1.6, cy - rad * 1.6, rad * 3.2, rad * 3.2]);
    g.clip(path);
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(240, 168, 154, 0.85)';
    g.lineWidth = 2.6;
    g.stroke(path);
    g.strokeStyle = 'rgba(255, 228, 220, 0.35)';
    g.lineWidth = 0.8;
    g.stroke(path);
    g.restore();
  }

  // ------------------------------------------------------------------------------------------
  render(ctx, dt, telem) {
    const { width, height } = this.model.layout;
    const t = telem || {};
    const safeDt = clamp(dt, 0.001, 0.05);
    this._time += safeDt;
    if (!this._tiles) this._tiles = buildTiles();
    const D = this.model.landmarks.d;
    if (!D) return;

    ctx.clearRect(0, 0, width, height);
    this._stepEffects(safeDt, D, t);

    const { cx, cy, scale } = this.model.layout;
    const k = scale / DESIGN.S;
    const tr = ctx.getTransform();
    const dpr = tr.a || 1;
    this.ppu = k * dpr;
    this._ensureCache(ctx, dpr, k);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    ctx.translate(-DESIGN.OX, -DESIGN.OY);

    this._drawBodyCached(ctx, D, dpr);
    if (this._cache) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this._cache.canvas, this._cache.ox, this._cache.oy);
      ctx.restore();
    }
    this._drawPharynxWall(ctx, D);
    this._drawEsophagus(ctx, D);
    this._drawNasopharynx(ctx, D, t);
    this._drawOralLumen(ctx, D, t);
    this._drawTrachea(ctx, D, t);
    this._drawLarynx(ctx, D, t);
    this._drawLungs(ctx, D);
    if (this.model.overlays.airflow) this._drawParticles(ctx, D, t, safeDt);
    this._drawFloorMuscles(ctx, D);
    this._drawTongue(ctx, D);
    this._drawHyoid(ctx, D);
    this._drawPalate(ctx);
    this._drawVelum(ctx, D);
    this._drawMandible(ctx, D);
    this._drawTeeth(ctx, D);
    this._drawLips(ctx, D, t);
    this._drawEffects(ctx);
    this._fadeBottom(ctx);
    this._drawGlottisInset(ctx, D, t, safeDt);
    ctx.restore();

    if (this.model.overlays.muscles) this._drawMuscleActivation(ctx);
    this._drawHighlights(ctx);
    if (this.model.overlays.phonetics) this._drawPhoneticTag(ctx, safeDt);
    this._drawTimeBanner(ctx);
    this._drawLoopBadges(ctx);
    this._drawTactileOverlays(ctx);
  }

  _fadeBottom(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = this._lin(ctx, 0, 836, 0, 906, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,1)']]);
    ctx.fillRect(40, 836, 560, 140);
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Static cache
  // ------------------------------------------------------------------------------------------
  _ensureCache(ctx, dpr, k) {
    const { cx, cy, scale } = this.model.layout;
    const key = `${dpr.toFixed(3)}|${cx.toFixed(2)}|${cy.toFixed(2)}|${scale.toFixed(3)}`;
    if (key === this._cacheKey && this._cache) return;
    this._cacheKey = key;
    const bx0 = 96;
    const by0 = 26;
    const bx1 = 600;
    const by1 = 916;
    const sx = (x) => (cx + (x - DESIGN.OX) * k) * dpr;
    const sy = (y) => (cy + (y - DESIGN.OY) * k) * dpr;
    const ox = Math.floor(sx(bx0));
    const oy = Math.floor(sy(by0));
    const W = Math.max(1, Math.ceil(sx(bx1)) - ox);
    const H = Math.max(1, Math.ceil(sy(by1)) - oy);
    const canvas = this._cache?.canvas || document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    this._cacheCtx = g;
    this._cacheBase = { ox0: (cx - DESIGN.OX * k) * dpr, oy0: (cy - DESIGN.OY * k) * dpr };
    g.setTransform(this.ppu, 0, 0, this.ppu, (cx - DESIGN.OX * k) * dpr - ox, (cy - DESIGN.OY * k) * dpr - oy);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    this._drawNeckBack(g);
    this._drawSkull(g);
    this._drawSkullBase(g);
    this._drawBrain(g);
    this._drawNose(g);
    this._drawNasalCavity(g);
    this._drawSpine(g);
    this._drawMediastinum(g);
    this._drawSternum(g);
    this._cache = { canvas, ox, oy };

    // body layer (skin, fat, cut tissue) — everything except the moving mouth/chin window
    const bodyCanvas = this._bodyCache?.canvas || document.createElement('canvas');
    bodyCanvas.width = W;
    bodyCanvas.height = H;
    const bg = bodyCanvas.getContext('2d');
    bg.setTransform(g.getTransform());
    this._drawBody(bg, this.model.landmarks.d);
    // mouth/chin window in device pixels (pixel-aligned so the repaint is seamless)
    const wx0 = Math.floor(sx(396));
    const wy0 = Math.floor(sy(286));
    const wx1 = Math.ceil(sx(596));
    const wy1 = Math.ceil(sy(494));
    this._bodyCache = { canvas: bodyCanvas, ox, oy, win: [wx0, wy0, wx1 - wx0, wy1 - wy0] };

    // lungs at rest inflation (scaled about the hilum each frame)
    const lungCanvas = this._lungCache?.canvas || document.createElement('canvas');
    const lx0 = 180;
    const ly0 = 630;
    const lx1 = 480;
    const ly1 = 916;
    const lox = Math.floor(sx(lx0));
    const loy = Math.floor(sy(ly0));
    lungCanvas.width = Math.max(1, Math.ceil(sx(lx1)) - lox);
    lungCanvas.height = Math.max(1, Math.ceil(sy(ly1)) - loy);
    const lg = lungCanvas.getContext('2d');
    lg.setTransform(this.ppu, 0, 0, this.ppu, (cx - DESIGN.OX * k) * dpr - lox, (cy - DESIGN.OY * k) * dpr - loy);
    this._paintLung(lg);
    this._lungCache = { canvas: lungCanvas, ox: lox, oy: loy };
  }

  _drawBodyCached(ctx, D, dpr) {
    const bc = this._bodyCache;
    if (!bc) {
      this._drawBody(ctx, D);
      return;
    }
    const [x, y, w, h] = bc.win;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bc.canvas, bc.ox, bc.oy);
    ctx.clearRect(x, y, w, h);
    ctx.restore();
    // repaint only the window with the live silhouette
    ctx.save();
    const tr = ctx.getTransform();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.setTransform(tr);
    ctx.clip();
    this._drawBody(ctx, D);
    ctx.restore();
  }

  _drawNeckBack(g) {
    const m = this._P(NECK_MUSCLE);
    this._muscle(g, m, 86, { x0: 140, y0: 0, x1: 240, y1: 0, light: '#B9574A', dark: '#97382F', box: [130, 330, 120, 600] });
    // fascial planes between trapezius / splenius / semispinalis
    g.save();
    g.clip(m);
    g.strokeStyle = 'rgba(244, 226, 214, 0.75)';
    g.lineWidth = 1.4;
    for (const off of [10, 26]) {
      g.beginPath();
      g.moveTo(140 + off, 350 + off * 0.4);
      g.bezierCurveTo(162 + off, 420, 176 + off, 500, 176 + off, 560);
      g.bezierCurveTo(176 + off, 620, 160 + off, 700, 154 + off, 920);
      g.stroke();
    }
    // nuchal ligament
    g.strokeStyle = 'rgba(246, 236, 224, 0.95)';
    g.lineWidth = 7;
    g.stroke(this._P(NUCHAL_LIGAMENT));
    g.strokeStyle = 'rgba(200, 176, 160, 0.6)';
    g.lineWidth = 0.6;
    for (const o of [-2, 0, 2]) {
      g.save();
      g.translate(o, 0);
      g.stroke(this._P(NUCHAL_LIGAMENT));
      g.restore();
    }
    g.restore();
  }

  _drawSkull(g) {
    const outer = this._P(SKULL_OUTER);
    const inner = this._P(SKULL_INNER);
    const band = this._P(CALVARIA);
    // galea aponeurotica / pericranium
    g.save();
    g.strokeStyle = '#F5EEE6';
    g.lineWidth = 12;
    g.stroke(outer);
    g.strokeStyle = 'rgba(190, 160, 140, 0.5)';
    g.lineWidth = 0.6;
    g.stroke(outer);
    g.restore();
    // diploë
    g.save();
    g.fillStyle = this._pat(g, 'marrow');
    g.fill(band);
    this._inner(g, band, 'rgba(120, 70, 40, 0.35)', 3, 0, 0, [120, 50, 360, 330]);
    for (const p of [outer, inner]) {
      g.strokeStyle = P.boneEdge;
      g.lineWidth = 6.4;
      g.stroke(p);
      g.strokeStyle = P.cortex;
      g.lineWidth = 4.8;
      g.stroke(p);
      g.strokeStyle = 'rgba(255, 255, 250, 0.7)';
      g.lineWidth = 1;
      g.stroke(p);
    }
    // frontal sinus
    const fs = this._P(FRONTAL_SINUS);
    this._cavity(g, fs, 464, 176, 24);
    g.strokeStyle = P.boneEdge;
    g.lineWidth = 0.8;
    g.stroke(fs);
    g.restore();
  }

  _drawSkullBase(g) {
    // cranial cavity floor (dura & CSF behind the brain)
    const cav = this._P(CRANIAL_CAVITY);
    g.save();
    g.fillStyle = this._rad(g, 300, 200, 20, 300, 210, 200, [[0, '#EFE6DC'], [1, '#E0D3C6']]);
    g.fill(cav);
    g.strokeStyle = P.dura;
    g.lineWidth = 3;
    g.stroke(cav);
    g.restore();
    const base = this._P(SKULL_BASE);
    this._bone(g, base, { box: [280, 190, 200, 170] });
    const ss = this._P(SPHENOID_SINUS);
    this._cavity(g, ss, 376, 266, 22);
    g.save();
    g.strokeStyle = P.boneEdge;
    g.lineWidth = 0.8;
    g.stroke(ss);
    // crista galli
    g.beginPath();
    g.moveTo(440, 216);
    g.quadraticCurveTo(438, 204, 446, 200);
    g.lineWidth = 4;
    g.strokeStyle = P.cortex;
    g.stroke();
    g.restore();
  }

  _drawBrain(g) {
    const cer = this._P(CEREBRUM);
    g.save();
    // hemisphere (medial surface)
    g.shadowColor = 'rgba(70, 36, 26, 0.25)';
    g.shadowBlur = 4 * this.ppu;
    g.fillStyle = this._rad(g, 330, 140, 20, 300, 170, 200, [[0, '#E8D2C8'], [0.65, '#DCC0B5'], [1, '#C9A79D']]);
    g.fill(cer);
    g.shadowColor = 'transparent';
    g.fillStyle = this._pat(g, 'grain');
    g.fill(cer);
    g.fillStyle = this._pat(g, 'mottle');
    g.fill(cer);
    g.restore();

    // sulci on the medial surface
    const sulci = [
      // cingulate sulcus with its marginal ramus
      'M 402 216 C 412 200 416 176 408 156 C 398 132 376 116 346 110 C 318 104 290 106 266 114 C 252 118 242 126 236 134 C 238 120 242 104 250 90',
      // callosal sulcus
      'M 388 204 C 404 192 410 168 400 148 C 386 128 356 120 322 120 C 290 120 264 128 250 144 C 240 156 240 176 252 190',
      // parieto-occipital & calcarine
      'M 210 112 C 214 126 211 140 219 156 C 225 170 230 184 240 196',
      'M 154 236 C 166 232 178 224 192 222 C 206 219 222 208 240 198',
      // paracentral lobule
      'M 320 106 C 316 98 322 92 318 84',
      'M 278 110 C 282 100 276 92 282 84',
      // superior frontal gyrus (tertiary sulci)
      'M 426 124 C 418 130 424 138 418 146 C 412 154 420 160 414 168',
      'M 442 150 C 434 158 442 168 434 176 C 428 182 434 188 428 194',
      'M 374 98 C 368 106 378 112 370 120',
      'M 400 106 C 394 114 404 120 396 128 C 392 132 396 136 392 140',
      'M 348 92 C 344 98 350 102 346 108',
      // precuneus, cuneus, lingual gyrus
      'M 232 150 C 226 156 232 164 224 170 C 220 174 224 178 220 182',
      'M 198 158 C 190 166 198 176 188 184',
      'M 176 206 C 184 212 180 220 190 226',
      'M 172 250 C 184 246 196 250 208 242 C 216 238 224 238 230 234',
      'M 222 128 C 216 136 222 142 216 148',
      // superior rostral sulcus & gyrus rectus
      'M 416 216 C 424 212 432 204 438 192',
      'M 396 226 C 410 224 424 218 434 210',
    ];
    g.save();
    g.clip(cer);
    g.lineCap = 'round';
    for (const d of sulci) {
      const p = this._P(d);
      // gyral crown highlight on the lit side
      g.save();
      g.translate(-1.1, -1.3);
      g.strokeStyle = 'rgba(255, 246, 240, 0.5)';
      g.lineWidth = 2.6;
      g.stroke(p);
      g.restore();
      // soft fall-off into the sulcus
      g.strokeStyle = 'rgba(120, 78, 68, 0.22)';
      g.lineWidth = 5.5;
      g.stroke(p);
      g.strokeStyle = 'rgba(112, 72, 64, 0.45)';
      g.lineWidth = 2.6;
      g.stroke(p);
      g.strokeStyle = 'rgba(78, 44, 38, 0.8)';
      g.lineWidth = 0.9;
      g.stroke(p);
    }
    g.restore();
    this._inner(g, cer, 'rgba(90, 50, 40, 0.5)', 6, 0, 2, [150, 70, 310, 230]);
    g.save();
    g.strokeStyle = 'rgba(140, 100, 92, 0.8)';
    g.lineWidth = 0.9;
    g.stroke(cer);
    g.restore();

    // septum pellucidum, corpus callosum, fornix
    g.save();
    const sep = this._P(SEPTUM);
    g.fillStyle = 'rgba(226, 222, 216, 0.95)';
    g.fill(sep);
    this._inner(g, sep, 'rgba(110, 96, 90, 0.4)', 3, 0, 1, [270, 150, 112, 50]);
    const cc = this._P(CORPUS_CALLOSUM);
    g.fillStyle = this._lin(g, 0, 124, 0, 196, [[0, '#FBF5EB'], [1, '#E8DCCB']]);
    g.fill(cc);
    g.save();
    g.clip(cc);
    g.strokeStyle = 'rgba(190, 172, 150, 0.45)';
    g.lineWidth = 0.6;
    for (let i = 0; i < 11; i++) {
      const x = 262 + i * 12;
      g.beginPath();
      g.moveTo(x, 122);
      g.quadraticCurveTo(x + 3, 140, x - 2, 160);
      g.stroke();
    }
    g.restore();
    g.strokeStyle = 'rgba(176, 150, 128, 0.9)';
    g.lineWidth = 0.9;
    g.stroke(cc);
    g.beginPath();
    g.moveTo(262, 190);
    g.bezierCurveTo(282, 178, 314, 168, 340, 172);
    g.bezierCurveTo(356, 176, 364, 190, 360, 206);
    g.strokeStyle = '#E9DECD';
    g.lineWidth = 5.5;
    g.stroke();
    g.strokeStyle = 'rgba(170, 146, 124, 0.7)';
    g.lineWidth = 0.7;
    g.stroke();
    // anterior commissure
    g.beginPath();
    g.ellipse(362, 208, 3.2, 2.6, 0, 0, TAU);
    g.fillStyle = '#F1E8DA';
    g.fill();
    g.strokeStyle = 'rgba(170, 146, 124, 0.8)';
    g.stroke();
    g.restore();

    // diencephalon
    g.save();
    const th = this._P(THALAMUS);
    g.fillStyle = this._rad(g, 314, 194, 4, 318, 200, 36, [[0, '#E4CBC1'], [1, '#C8A69D']]);
    g.fill(th);
    g.strokeStyle = 'rgba(140, 100, 92, 0.8)';
    g.lineWidth = 0.8;
    g.stroke(th);
    g.beginPath();
    g.ellipse(322, 200, 5, 3.5, 0, 0, TAU);
    g.fillStyle = 'rgba(176, 140, 132, 0.6)';
    g.fill();
    const hy = this._P(HYPOTHALAMUS);
    g.fillStyle = '#D8B8AE';
    g.fill(hy);
    g.stroke(hy);
    // optic chiasm, mammillary body, pineal, infundibulum + pituitary
    g.beginPath();
    g.ellipse(382, 232, 6, 3.4, -0.2, 0, TAU);
    g.fillStyle = '#F3EADC';
    g.fill();
    g.strokeStyle = 'rgba(160, 136, 116, 0.9)';
    g.stroke();
    g.beginPath();
    g.arc(346, 230, 3.4, 0, TAU);
    g.fillStyle = '#D5B3A8';
    g.fill();
    g.stroke();
    g.beginPath();
    g.ellipse(282, 212, 5, 3.6, 0.4, 0, TAU);
    g.fillStyle = '#C9A69E';
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(368, 232);
    g.lineTo(370, 244);
    g.strokeStyle = '#CC9C8C';
    g.lineWidth = 2.6;
    g.stroke();
    g.beginPath();
    g.ellipse(371, 247, 8.5, 5, 0, 0, TAU);
    g.fillStyle = this._rad(g, 369, 245, 1, 371, 247, 9, [[0, '#E7B2A2'], [1, '#C98474']]);
    g.fill();
    g.strokeStyle = '#A9675A';
    g.lineWidth = 0.8;
    g.stroke();
    g.restore();

    // cerebellum with arbor vitae
    const cb = this._P(CEREBELLUM);
    g.save();
    g.fillStyle = this._rad(g, 226, 296, 6, 222, 302, 72, [[0, '#CDAAA0'], [1, '#AE877E']]);
    g.fill(cb);
    g.clip(cb);
    // vermis: lobules split by deep fissures, each with a white-matter branch and folia
    const rim = this._splinePts([{ x: 270, y: 245 }, { x: 246, y: 242 }, { x: 214, y: 251 }, { x: 186, y: 266 }, { x: 166, y: 288 }, { x: 160, y: 312 }, { x: 170, y: 336 }, { x: 194, y: 351 }, { x: 226, y: 358 }, { x: 256, y: 352 }, { x: 276, y: 338 }], 12);
    const core = { x: 258, y: 302 };
    const r = mulberry32(97);
    const toward = (q, from, back) => {
      const dx = from.x - q.x;
      const dy = from.y - q.y;
      const n = Math.hypot(dx, dy) || 1;
      return { x: q.x + (dx / n) * back, y: q.y + (dy / n) * back };
    };
    const taper = (x0, y0, x1, y1, w0, w1, bend) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const n = Math.hypot(dx, dy) || 1;
      const nx = -dy / n;
      const ny = dx / n;
      const mx = (x0 + x1) / 2 + nx * bend;
      const my = (y0 + y1) / 2 + ny * bend;
      g.beginPath();
      g.moveTo(x0 + nx * w0, y0 + ny * w0);
      g.quadraticCurveTo(mx + nx * (w0 + w1) * 0.5, my + ny * (w0 + w1) * 0.5, x1 + nx * w1, y1 + ny * w1);
      g.lineTo(x1 - nx * w1, y1 - ny * w1);
      g.quadraticCurveTo(mx - nx * (w0 + w1) * 0.5, my - ny * (w0 + w1) * 0.5, x0 - nx * w0, y0 - ny * w0);
      g.closePath();
      g.fill();
    };
    const lobN = 9;
    const per = Math.floor((rim.length - 2) / lobN);
    // folia: shallow sulci all round the surface
    g.lineCap = 'round';
    for (let i = 2; i < rim.length - 2; i++) {
      if (i % 3) continue;
      const q = rim[i];
      const e = toward(q, core, 5 + r() * 3);
      g.beginPath();
      g.moveTo(q.x, q.y);
      g.lineTo(e.x, e.y);
      g.strokeStyle = 'rgba(104, 66, 58, 0.55)';
      g.lineWidth = 0.6;
      g.stroke();
    }
    // deep fissures between lobules
    for (let k = 1; k < lobN; k++) {
      const q = rim[k * per];
      const e = toward(q, core, Math.hypot(core.x - q.x, core.y - q.y) * 0.66);
      g.beginPath();
      g.moveTo(q.x, q.y);
      g.quadraticCurveTo((q.x + e.x) / 2 + (r() - 0.5) * 4, (q.y + e.y) / 2 + (r() - 0.5) * 4, e.x, e.y);
      g.strokeStyle = 'rgba(80, 46, 40, 0.85)';
      g.lineWidth = 1.1;
      g.stroke();
    }
    // arbor vitae
    g.fillStyle = '#F3EADD';
    for (let k = 0; k < lobN; k++) {
      const qi = Math.round((k + 0.5) * per);
      const q = rim[qi];
      const end = toward(q, core, 7);
      const st = toward(core, q, -7);
      const bend = (r() - 0.5) * 5;
      taper(st.x, st.y, end.x, end.y, 2.6, 0.9, bend);
      for (const f of [0.5, 0.72]) {
        const bx = lerp(st.x, end.x, f);
        const by = lerp(st.y, end.y, f);
        for (const sgn of [-1, 1]) {
          const tq = rim[clamp(qi + sgn * Math.round(per * (0.28 + 0.12 * (f > 0.6))), 0, rim.length - 1)];
          const te = toward(tq, core, 6);
          taper(bx, by, lerp(bx, te.x, 0.92), lerp(by, te.y, 0.92), 1.1, 0.45, 0);
        }
      }
    }
    g.beginPath();
    g.ellipse(core.x + 2, core.y, 12, 8, -0.1, 0, TAU);
    g.fill();
    g.restore();
    this._inner(g, cb, 'rgba(80, 40, 34, 0.55)', 5, 0, 2, [156, 236, 126, 126]);
    g.save();
    g.strokeStyle = 'rgba(120, 82, 74, 0.9)';
    g.lineWidth = 0.9;
    g.stroke(cb);
    // fourth ventricle
    const v4 = this._P(FOURTH_VENTRICLE);
    g.fillStyle = '#C8D6DA';
    g.fill(v4);
    g.strokeStyle = 'rgba(120, 140, 146, 0.8)';
    g.stroke(v4);
    g.restore();

    // brainstem
    const bs = this._P(BRAINSTEM);
    g.save();
    g.fillStyle = this._lin(g, 284, 0, 330, 0, [[0, '#E6D6C8'], [1, '#D3B9AC']]);
    g.fill(bs);
    g.save();
    g.clip(bs);
    // pontine fibres
    g.strokeStyle = 'rgba(160, 120, 110, 0.35)';
    g.lineWidth = 0.7;
    for (let y = 252; y < 300; y += 3.2) {
      g.beginPath();
      g.moveTo(300, y);
      g.quadraticCurveTo(310, y + 2, 322, y + 1);
      g.stroke();
    }
    // aqueduct
    g.beginPath();
    g.moveTo(294, 214);
    g.quadraticCurveTo(290, 236, 286, 256);
    g.strokeStyle = '#B9CBD0';
    g.lineWidth = 1.6;
    g.stroke();
    g.restore();
    this._inner(g, bs, 'rgba(90, 56, 46, 0.45)', 4, 0, 1, [240, 220, 100, 190]);
    g.strokeStyle = 'rgba(140, 104, 94, 0.9)';
    g.lineWidth = 0.9;
    g.stroke(bs);
    // tectum (colliculi)
    for (const y of [228, 240]) {
      g.beginPath();
      g.ellipse(287, y, 5, 5, 0, 0, TAU);
      g.fillStyle = '#DCC6BA';
      g.fill();
      g.stroke();
    }
    g.restore();

    // tentorium / straight sinus
    g.save();
    g.beginPath();
    g.moveTo(153, 271);
    g.bezierCurveTo(186, 257, 226, 241, 262, 229);
    g.strokeStyle = '#E9E2DA';
    g.lineWidth = 3;
    g.stroke();
    g.strokeStyle = 'rgba(77, 95, 153, 0.6)';
    g.lineWidth = 1.4;
    g.stroke();
    // anterior cerebral (pericallosal & callosomarginal) arteries
    g.beginPath();
    g.moveTo(386, 230);
    g.bezierCurveTo(404, 212, 412, 176, 394, 146);
    g.bezierCurveTo(376, 124, 330, 116, 296, 120);
    g.bezierCurveTo(274, 124, 258, 134, 250, 146);
    g.strokeStyle = 'rgba(140, 44, 38, 0.7)';
    g.lineWidth = 1.5;
    g.stroke();
    g.strokeStyle = 'rgba(255, 200, 190, 0.45)';
    g.lineWidth = 0.4;
    g.stroke();
    g.beginPath();
    g.moveTo(402, 182);
    g.bezierCurveTo(420, 150, 404, 112, 360, 104);
    g.strokeStyle = 'rgba(140, 44, 38, 0.5)';
    g.lineWidth = 1;
    g.stroke();
    // basilar artery on the pons
    g.beginPath();
    g.moveTo(320, 238);
    g.bezierCurveTo(318, 262, 316, 290, 306, 320);
    g.strokeStyle = 'rgba(150, 36, 30, 0.85)';
    g.lineWidth = 2.2;
    g.stroke();
    g.restore();
  }

  _drawNose(g) {
    this._bone(g, this._P(NASAL_BONE), { cortex: 1.4, shadow: false });
    for (const d of [NASAL_CARTILAGE, ALAR_CARTILAGE]) {
      const p = this._P(d);
      g.save();
      g.globalAlpha = 0.6;
      g.fillStyle = '#EEEFEA';
      g.fill(p);
      g.fillStyle = this._pat(g, 'lacunae');
      g.fill(p);
      g.globalAlpha = 1;
      g.strokeStyle = 'rgba(150, 160, 160, 0.7)';
      g.lineWidth = 0.5;
      g.stroke(p);
      g.restore();
    }
  }

  _drawNasalCavity(g) {
    const cav = this._P(NASAL_CAVITY);
    this._cavity(g, cav, 444, 276, 70);
    g.save();
    g.clip(cav);
    // lateral wall conchae (turbinates) with meatus shadows
    for (const [d, meatus] of CONCHAE) {
      const p = this._P(d);
      g.save();
      g.strokeStyle = 'rgba(40, 10, 10, 0.45)';
      g.lineWidth = 5;
      g.filter = 'none';
      g.stroke(this._P(meatus));
      g.shadowColor = 'rgba(40, 10, 8, 0.6)';
      g.shadowBlur = 5 * this.ppu;
      g.shadowOffsetY = 2.5 * this.ppu;
      g.fillStyle = this._lin(g, 0, 244, 0, 298, [[0, '#F2B6AA'], [1, '#C97A70']]);
      g.fill(p);
      g.restore();
      g.save();
      g.clip(p);
      g.fillStyle = this._pat(g, 'mottle');
      g.fill(p);
      this._inner(g, p, 'rgba(110, 30, 26, 0.55)', 3, 0, -1.2, [390, 240, 100, 60]);
      g.restore();
    }
    // mucosal glints
    g.strokeStyle = 'rgba(255, 240, 236, 0.55)';
    g.lineWidth = 0.9;
    for (const [x0, y0, x1, y1] of [[408, 284, 470, 281], [408, 264, 452, 262], [410, 250, 428, 248]]) {
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo((x0 + x1) / 2, y0 - 2, x1, y1);
      g.stroke();
    }
    // vibrissae in the vestibule
    const r = mulberry32(101);
    g.strokeStyle = 'rgba(80, 56, 44, 0.45)';
    g.lineWidth = 0.4;
    for (let i = 0; i < 9; i++) {
      const x = 508 + r() * 12;
      const y = 280 + r() * 14;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x - 2 - r() * 3, y - 3, x - 5 - r() * 4, y - 2 - r() * 6);
      g.stroke();
    }
    g.restore();
    g.save();
    g.strokeStyle = 'rgba(150, 72, 64, 0.9)';
    g.lineWidth = 0.9;
    g.stroke(cav);
    g.restore();
  }

  _vertebraBody(g, x, y, w, h) {
    const p = new Path2D();
    const c = 2.2;
    p.moveTo(x + 3, y);
    p.lineTo(x + w - 3, y);
    p.quadraticCurveTo(x + w, y, x + w, y + 3);
    p.quadraticCurveTo(x + w - c, y + h / 2, x + w, y + h - 3);
    p.quadraticCurveTo(x + w, y + h, x + w - 3, y + h);
    p.lineTo(x + 3, y + h);
    p.quadraticCurveTo(x, y + h, x, y + h - 3);
    p.lineTo(x, y + h / 2 + 3);
    p.lineTo(x + 2.4, y + h / 2);
    p.lineTo(x, y + h / 2 - 3);
    p.lineTo(x, y + 3);
    p.quadraticCurveTo(x, y, x + 3, y);
    p.closePath();
    this._bone(g, p, { tex: 'marrow', cortex: 1.3, box: [x, y, w, h] });
    g.save();
    g.strokeStyle = '#F7F0DE';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(x + 2, y + 1);
    g.lineTo(x + w - 2, y + 1);
    g.moveTo(x + 2, y + h - 1);
    g.lineTo(x + w - 2, y + h - 1);
    g.stroke();
    g.restore();
  }

  _drawSpine(g) {
    // body front/back as a function of y (for ligaments, canal, longus)
    const levels = [[270, 430, 38, 28], ...BODIES];
    const frontX = (y) => {
      if (y < 430) return lerp(300, 308, clamp((y - 350) / 80, 0, 1));
      for (let i = 0; i < levels.length; i++) {
        const [x, yy, w, h] = levels[i];
        if (y <= yy + h + 8) return x + w;
      }
      return 293;
    };
    const backX = (y) => {
      if (y < 430) return lerp(284, 270, clamp((y - 360) / 70, 0, 1));
      for (let i = 0; i < levels.length; i++) {
        const [x, yy, , h] = levels[i];
        if (y <= yy + h + 8) return x;
      }
      return 253;
    };

    // prevertebral muscles (longus capitis / colli)
    const lp = new Path2D();
    const fr = [];
    for (let y = 318; y <= 760; y += 8) fr.push({ x: frontX(y) + (y < 360 ? 4 : 0), y });
    this._poly(lp, fr);
    for (let i = fr.length - 1; i >= 0; i--) lp.lineTo(fr[i].x + 7, fr[i].y);
    lp.closePath();
    this._muscle(g, lp, 90, { base: '#B5574A', box: [290, 310, 40, 460], shade: false });

    // vertebral canal: epidural fat, dura, CSF, cord
    const canal = new Path2D();
    const bk = [];
    for (let y = 356; y <= 916; y += 6) bk.push({ x: backX(y), y });
    this._poly(canal, bk);
    for (let i = bk.length - 1; i >= 0; i--) {
      const y = bk[i].y;
      canal.lineTo(bk[i].x - (y < 400 ? lerp(50, 36, (y - 356) / 44) : y < 640 ? 36 : 33), y);
    }
    canal.closePath();
    g.save();
    g.fillStyle = this._pat(g, 'fat');
    g.fill(canal);
    g.restore();
    const sac = new Path2D();
    const sf = bk.map((p) => ({ x: p.x - 2, y: p.y }));
    this._poly(sac, sf);
    for (let i = sf.length - 1; i >= 0; i--) sac.lineTo(sf[i].x - (sf[i].y < 640 ? 26 : 24), sf[i].y);
    sac.closePath();
    g.save();
    g.fillStyle = P.csf;
    g.fill(sac);
    g.strokeStyle = '#EEE8E0';
    g.lineWidth = 1.6;
    g.stroke(sac);
    g.restore();
    const cord = new Path2D();
    const cl = [];
    for (let y = 392; y <= 916; y += 6) {
      const xb = backX(y) - 2;
      const wd = y < 640 ? lerp(19, 16, clamp((y - 520) / 120, 0, 1)) : 13;
      cl.push({ x: xb - 13 + (y < 640 ? 0 : 1), y, w: wd });
    }
    this._poly(cord, cl.map((p) => ({ x: p.x + p.w / 2, y: p.y })));
    for (let i = cl.length - 1; i >= 0; i--) cord.lineTo(cl[i].x - cl[i].w / 2, cl[i].y);
    cord.closePath();
    g.save();
    g.fillStyle = this._lin(g, 236, 0, 262, 0, [[0, '#E7DCCB'], [0.5, P.cord], [1, '#E3D7C6']]);
    g.fill(cord);
    g.beginPath();
    this._poly(g, cl.map((p) => ({ x: p.x, y: p.y })));
    g.strokeStyle = 'rgba(190, 170, 150, 0.7)';
    g.lineWidth = 0.8;
    g.stroke();
    g.strokeStyle = 'rgba(170, 150, 132, 0.8)';
    g.lineWidth = 0.6;
    g.stroke(cord);
    g.restore();

    // C1 anterior arch, C1 posterior arch, transverse ligament
    const c1a = new Path2D();
    c1a.ellipse(307, 368, 7, 9, 0, 0, TAU);
    this._bone(g, c1a, { cortex: 1.4, box: [298, 358, 18, 20] });
    const c1p = new Path2D();
    c1p.ellipse(212, 374, 12, 7, -0.15, 0, TAU);
    this._bone(g, c1p, { cortex: 1.4, box: [198, 366, 28, 16] });
    g.save();
    g.beginPath();
    g.ellipse(272, 384, 4, 7, 0, 0, TAU);
    g.fillStyle = '#EFE6DA';
    g.fill();
    g.strokeStyle = 'rgba(170, 150, 130, 0.8)';
    g.lineWidth = 0.7;
    g.stroke();
    g.restore();

    // C2 with dens
    const c2 = new Path2D('M 271 458 L 271 432 C 272 408 276 384 280 370 C 283 359 295 358 298 368 C 302 386 306 408 308 432 L 308 456 Q 308 460 304 460 L 275 460 Q 271 460 271 456 Z');
    this._bone(g, c2, { tex: 'marrow', cortex: 1.3, box: [270, 356, 40, 106] });
    g.save();
    g.strokeStyle = 'rgba(165, 138, 94, 0.6)';
    g.lineWidth = 0.7;
    g.beginPath();
    g.moveTo(274, 428);
    g.quadraticCurveTo(290, 424, 306, 428);
    g.stroke();
    g.restore();

    // discs and bodies
    const all = [[271, 432, 37, 28], ...BODIES];
    for (let i = 0; i < all.length - 1; i++) {
      const [x, y, w, h] = all[i];
      const [x2, y2, w2] = all[i + 1];
      const top = y + h;
      const disc = new Path2D();
      disc.moveTo(x, top);
      disc.lineTo(x + w + 1, top);
      disc.quadraticCurveTo(x + w + 3, (top + y2) / 2, x2 + w2 + 1, y2);
      disc.lineTo(x2, y2);
      disc.closePath();
      g.save();
      g.fillStyle = P.disc;
      g.fill(disc);
      g.clip(disc);
      g.strokeStyle = 'rgba(132, 160, 170, 0.5)';
      g.lineWidth = 0.6;
      for (let k = 1; k < 4; k++) {
        g.beginPath();
        g.moveTo(x, top + ((y2 - top) * k) / 4);
        g.lineTo(x + w + 2, top + ((y2 - top) * k) / 4);
        g.stroke();
      }
      g.beginPath();
      g.ellipse(x + w * 0.42, (top + y2) / 2, w * 0.2, (y2 - top) * 0.36, 0, 0, TAU);
      g.fillStyle = P.nucleus;
      g.fill();
      g.restore();
      g.save();
      g.strokeStyle = 'rgba(120, 150, 160, 0.8)';
      g.lineWidth = 0.6;
      g.stroke(disc);
      g.restore();
    }
    for (const [x, y, w, h] of BODIES) this._vertebraBody(g, x, y, w, h);

    // spinous processes, laminae, ligamenta flava
    const levelsSp = [[271, 432, 37, 28], ...BODIES];
    const tips = [];
    for (let i = 0; i < levelsSp.length && i < SPINES.length; i++) {
      const [x, y, , h] = levelsSp[i];
      const [L, deg] = SPINES[i];
      const a = (deg * Math.PI) / 180;
      const yc = y + h / 2 + (i === 0 ? -6 : 0);
      const bx = x - 34;
      const dir = { x: -Math.cos(a), y: Math.sin(a) };
      const nrm = { x: Math.sin(a), y: Math.cos(a) };
      const tip = { x: bx + dir.x * L, y: yc + 2 + dir.y * L };
      tips.push(tip);
      const ht = i === 0 ? 7 : i < 5 ? 4.6 : 5.2;
      const sp = new Path2D();
      const capA = { x: tip.x - nrm.x * ht, y: tip.y - nrm.y * ht };
      const capB = { x: tip.x + nrm.x * ht, y: tip.y + nrm.y * ht };
      sp.moveTo(bx + 2, yc - 10);
      sp.quadraticCurveTo(bx - 10, yc - 9 + dir.y * 6, capA.x, capA.y);
      sp.bezierCurveTo(capA.x + dir.x * ht * 1.4, capA.y + dir.y * ht * 1.4, capB.x + dir.x * ht * 1.4, capB.y + dir.y * ht * 1.4, capB.x, capB.y);
      sp.quadraticCurveTo(bx - 8, yc + 14 + dir.y * 4, bx + 2, yc + 13);
      sp.closePath();
      this._bone(g, sp, { cortex: 1.4, box: [tip.x - 10, yc - 14, bx - tip.x + 16, tip.y - yc + 30] });
      if (i < levelsSp.length - 1) {
        const ny = levelsSp[i + 1][1] + levelsSp[i + 1][3] / 2 - 10;
        g.save();
        g.fillStyle = '#E2BE57';
        g.strokeStyle = 'rgba(168, 128, 40, 0.8)';
        g.lineWidth = 0.6;
        g.beginPath();
        g.rect(bx - 1, yc + 13, 5, Math.max(1, ny - (yc + 13)));
        g.fill();
        g.stroke();
        g.restore();
      }
    }
    // anterior & posterior longitudinal ligaments
    g.save();
    g.beginPath();
    for (let y = 362; y <= 916; y += 6) {
      const x = frontX(y) + 1.2;
      if (y === 362) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = 'rgba(248, 244, 236, 0.95)';
    g.lineWidth = 1.6;
    g.stroke();
    g.beginPath();
    for (let y = 300; y <= 916; y += 6) {
      const x = y < 356 ? lerp(296, 286, (y - 300) / 56) : backX(y) - 0.8;
      if (y === 300) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.restore();
  }

  _drawMediastinum(g) {
    g.save();
    // retrosternal (thymic) fat
    const fat = new Path2D('M 448 672 C 430 676 418 690 414 712 C 410 740 412 780 420 830 L 452 830 L 450 672 Z');
    g.fillStyle = this._pat(g, 'fat');
    g.fill(fat);
    // aortic arch & great vessels
    const arch = new Path2D('M 424 914 C 424 860 420 800 410 770 C 398 744 368 734 344 744 C 322 754 306 780 302 820 L 300 914');
    g.lineCap = 'butt';
    g.strokeStyle = '#8E2A24';
    g.lineWidth = 34;
    g.stroke(arch);
    g.strokeStyle = this._lin(g, 300, 0, 430, 0, [[0, '#A83A32'], [0.5, '#CF6457'], [1, '#A83A32']]);
    g.lineWidth = 30;
    g.stroke(arch);
    g.strokeStyle = 'rgba(255, 210, 200, 0.35)';
    g.lineWidth = 4;
    g.save();
    g.translate(-6, -6);
    g.stroke(arch);
    g.restore();
    const bct = new Path2D('M 392 752 C 396 730 402 712 404 690');
    g.lineCap = 'butt';
    g.strokeStyle = '#94443C';
    g.lineWidth = 14;
    g.stroke(bct);
    g.strokeStyle = '#BE6A5E';
    g.lineWidth = 11;
    g.stroke(bct);
    g.beginPath();
    g.ellipse(404, 690, 6.5, 2.6, -0.1, 0, TAU);
    g.fillStyle = '#6E2420';
    g.fill();
    g.strokeStyle = '#E3B7AE';
    g.lineWidth = 1.2;
    g.stroke();
    // left brachiocephalic vein crossing behind the manubrium (cut obliquely)
    const bcv = new Path2D('M 444 698 C 430 708 414 720 400 736');
    g.strokeStyle = '#47507A';
    g.lineWidth = 15;
    g.stroke(bcv);
    g.strokeStyle = '#6E78A6';
    g.lineWidth = 12;
    g.stroke(bcv);
    g.beginPath();
    g.ellipse(444, 698, 3.2, 7, 0.9, 0, TAU);
    g.fillStyle = '#2E3456';
    g.fill();
    // heart (top) in its pericardium with epicardial fat
    const heart = new Path2D('M 318 914 C 316 878 334 846 366 832 C 400 818 444 826 462 852 C 472 870 474 892 472 914 Z');
    g.fillStyle = this._lin(g, 0, 830, 0, 914, [[0, '#B8574C'], [1, '#8F3A33']]);
    g.fill(heart);
    g.fillStyle = this._pat(g, 'fibre', 20);
    g.fill(heart);
    g.save();
    g.clip(heart);
    g.strokeStyle = this._pat(g, 'fat');
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(330, 900);
    g.bezierCurveTo(360, 866, 400, 852, 446, 856);
    g.stroke();
    g.restore();
    g.strokeStyle = 'rgba(246, 236, 228, 0.9)';
    g.lineWidth = 2.4;
    g.stroke(heart);
    g.restore();
  }

  _drawSternum(g) {
    this._bone(g, this._P(MANUBRIUM), { tex: 'marrow', cortex: 1.8, box: [448, 660, 44, 112] });
    g.save();
    g.fillStyle = P.disc;
    g.fillRect(451, 768, 39, 8);
    g.strokeStyle = 'rgba(120, 150, 160, 0.8)';
    g.lineWidth = 0.6;
    g.strokeRect(451, 768, 39, 8);
    g.restore();
    this._bone(g, this._P(STERNUM_BODY), { tex: 'marrow', cortex: 1.8, box: [450, 774, 48, 142] });
  }

  // ------------------------------------------------------------------------------------------
  // Body silhouette (skin, subcutaneous fat, cut connective tissue)
  // ------------------------------------------------------------------------------------------
  _silhouette(D) {
    const p = new Path2D();
    const R = D.R;
    const pr = D.pr;
    const dy = D.lowerLipDy;
    const Rs = (x, y, f = 1) => {
      const q = R(x + 8 * pr * f, y);
      return { x: q.x, y: q.y + dy * f };
    };
    const bz = (a, b, c) => p.bezierCurveTo(a.x, a.y, b.x, b.y, c.x, c.y);
    p.moveTo(130, 916);
    p.bezierCurveTo(128, 830, 130, 760, 138, 712);
    p.bezierCurveTo(144, 676, 150, 652, 152, 636);
    p.bezierCurveTo(158, 604, 162, 560, 162, 512);
    p.bezierCurveTo(162, 462, 156, 420, 144, 394);
    p.bezierCurveTo(134, 372, 120, 344, 116, 316);
    p.bezierCurveTo(112, 300, 111, 284, 112, 268);
    p.bezierCurveTo(112, 150, 200, 52, 330, 46);
    p.bezierCurveTo(420, 42, 478, 92, 488, 160);
    p.bezierCurveTo(491, 176, 491, 192, 484, 204);
    p.bezierCurveTo(492, 214, 500, 226, 510, 238);
    p.bezierCurveTo(526, 254, 548, 264, 556, 272);
    p.bezierCurveTo(563, 279, 562, 290, 553, 294);
    p.bezierCurveTo(545, 297, 533, 296, 525, 295);
    p.bezierCurveTo(521, 295, 518, 296, 517, 298);
    const ux = 534 + 8 * pr;
    const uy = D.upperLipInner.y;
    p.bezierCurveTo(518, 304, ux - 3, 309, ux, 318);
    p.bezierCurveTo(ux + 1, 326, ux - 10, uy, D.stomX + 2, uy);
    p.lineTo(D.lowerLipInner.x + 2, D.lowerLipInner.y);
    bz(Rs(528, 334), Rs(538, 340), Rs(536, 348));
    bz(Rs(534, 358), Rs(524, 366, 0.6), Rs(518, 368, 0.5));
    bz(Rs(520, 376, 0.2), R(532, 382), R(532, 394));
    bz(R(532, 408), R(520, 424), R(502, 430));
    bz(R(480, 436), R(452, 438, 0.6), R(434, 442, 0.3));
    p.bezierCurveTo(428, 446, 423, 450, 424, 458);
    p.bezierCurveTo(426, 464, 429, 472, 427, 482);
    p.bezierCurveTo(425, 496, 421, 508, 422, 518);
    p.bezierCurveTo(423, 536, 430, 560, 432, 590);
    p.bezierCurveTo(434, 620, 440, 646, 446, 660);
    p.bezierCurveTo(458, 666, 484, 668, 496, 680);
    p.bezierCurveTo(506, 700, 508, 760, 510, 820);
    p.lineTo(514, 916);
    p.closePath();
    return p;
  }

  _drawBody(ctx, D) {
    const sil = this._silhouette(D);
    ctx.save();
    ctx.fillStyle = this._rad(ctx, 360, 420, 40, 340, 480, 480, [[0, P.tissue], [1, P.tissueDeep]]);
    ctx.fill(sil);
    ctx.fillStyle = this._pat(ctx, 'mottle');
    ctx.fill(sil);
    ctx.clip(sil);
    ctx.lineJoin = 'round';
    ctx.save();
    const noFat = new Path2D();
    noFat.rect(0, 0, 720, 960);
    noFat.moveTo(480, 196);
    noFat.lineTo(574, 250);
    noFat.lineTo(574, 336);
    noFat.lineTo(504, 336);
    noFat.lineTo(486, 260);
    noFat.closePath();
    ctx.clip(noFat, 'evenodd');
    ctx.strokeStyle = this._pat(ctx, 'fat');
    ctx.lineWidth = 22;
    ctx.stroke(sil);
    ctx.restore();
    ctx.lineWidth = 7.4;
    ctx.strokeStyle = 'rgba(248, 232, 214, 0.9)';
    ctx.stroke(sil);
    ctx.lineWidth = 6.6;
    ctx.strokeStyle = P.dermis;
    ctx.stroke(sil);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(176, 104, 82, 0.85)';
    ctx.stroke(sil);
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = P.epidermis;
    ctx.lineWidth = 0.9;
    ctx.stroke(sil);
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Pharynx, nasopharynx, oral cavity
  // ------------------------------------------------------------------------------------------
  _drawPharynxWall(ctx, D) {
    const lar = D.lar;
    const pts = [];
    for (let y = 292; y <= 474 + lar; y += 6) pts.push({ x: D.wallX(y), y });
    const p = new Path2D();
    this._poly(p, pts.map((q) => ({ x: q.x + 2, y: q.y })));
    for (let i = pts.length - 1; i >= 0; i--) p.lineTo(pts[i].x - 8, pts[i].y);
    p.closePath();
    this._muscle(ctx, p, 92, { base: '#B4544A', shade: false, outline: false });
  }

  _drawEsophagus(ctx, D) {
    const lar = D.lar;
    const top = 470 + lar;
    const pts = [];
    for (let y = top; y <= 916; y += 3) {
      const back = y < 540 ? D.wallX(Math.min(y, 530)) - 2 : 316;
      const k = clamp((y - (530 + lar)) / 24, 0, 1);
      const front = lerp(328, 348, k * k * (3 - 2 * k));
      pts.push({ y, back, front });
    }
    const p = new Path2D();
    this._poly(p, pts.map((q) => ({ x: q.back, y: q.y })));
    for (let i = pts.length - 1; i >= 0; i--) p.lineTo(pts[i].front, pts[i].y);
    p.closePath();
    ctx.save();
    ctx.fillStyle = '#B9574B';
    ctx.fill(p);
    ctx.fillStyle = this._pat(ctx, 'fibre', 90);
    ctx.fill(p);
    ctx.clip(p);
    // submucosa + mucosal folds + collapsed lumen
    ctx.beginPath();
    pts.forEach((q, i) => {
      const x = (q.back + q.front) / 2 + Math.sin(q.y * 0.12) * 1.1;
      if (i === 0) ctx.moveTo(x, q.y);
      else ctx.lineTo(x, q.y);
    });
    ctx.strokeStyle = '#EBC4B6';
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = P.mucosa;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(86, 33, 31, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 34, 28, 0.7)';
    ctx.lineWidth = 0.7;
    ctx.stroke(p);
    ctx.restore();
  }

  _nasopharynxPath(D) {
    const p = new Path2D();
    p.moveTo(386, 278);
    p.bezierCurveTo(364, 282, 340, 288, D.wallX(300), 300);
    p.lineTo(D.wallX(D.velTip.y), D.velTip.y);
    p.lineTo(D.velTip.x, D.velTip.y - 4);
    this._spline(p, [{ x: D.velTip.x, y: D.velTip.y - 4 }, { x: D.velMid.x - 2, y: D.velMid.y - 8 }, { x: 382, y: 304 }]);
    p.lineTo(384, 306);
    p.closePath();
    return p;
  }

  _drawNasopharynx(ctx, D, t) {
    const p = this._nasopharynxPath(D);
    this._cavity(ctx, p, 352, 300, 44);
    ctx.save();
    ctx.clip(p);
    if (this.model.overlays.pressure) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = pressureTint(t.p0 || 0, 0.55 * D.velOpen);
      ctx.fill(p);
      ctx.globalCompositeOperation = 'source-over';
    }
    // torus tubarius & pharyngeal opening of the auditory tube on the lateral wall
    ctx.beginPath();
    ctx.ellipse(360, 292, 9, 7, -0.3, 0, TAU);
    ctx.fillStyle = this._rad(ctx, 356, 288, 1, 360, 292, 10, [[0, '#F0B5A8'], [1, '#C5786E']]);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(363, 295, 4, 3, -0.3, 0, TAU);
    ctx.fillStyle = P.cavityDeep;
    ctx.fill();
    // salpingopharyngeal fold
    ctx.beginPath();
    ctx.moveTo(354, 298);
    ctx.quadraticCurveTo(344, 320, 340, 350);
    ctx.strokeStyle = 'rgba(232, 160, 146, 0.55)';
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.restore();
    // adenoid (pharyngeal tonsil) on the posterosuperior wall
    ctx.save();
    const r = mulberry32(131);
    for (let i = 0; i < 6; i++) {
      const s = i / 5;
      const x = lerp(374, D.wallX(300) + 1, s) + (r() - 0.5);
      const y = lerp(281, 299, s * s);
      ctx.beginPath();
      ctx.ellipse(x, y - 1.5, 4.2, 3, 0.4 - s * 0.6, 0, TAU);
      ctx.fillStyle = this._rad(ctx, x - 1, y - 2, 0.5, x, y - 1.5, 4.5, [[0, '#F4C2B6'], [1, '#D08479']]);
      ctx.fill();
    }
    ctx.restore();
  }

  _oralLumenPath(D) {
    const lar = D.lar;
    const p = new Path2D();
    p.moveTo(D.upperLipInner.x - 2, D.upperLipInner.y);
    p.lineTo(504, 323);
    p.lineTo(D.upperTooth.tip.x - 1, D.upperTooth.tip.y - 2);
    p.lineTo(497, 324);
    this._spline(p, D.palate);
    this._spline(p, [{ x: 382, y: 320 }, { x: D.velMid.x, y: D.velMid.y + 8 }, { x: D.velTip.x + 4, y: D.velTip.y + 6 }]);
    p.lineTo(D.wallX(D.velTip.y), D.velTip.y + 4);
    const wall = [];
    for (let i = 0; i <= 8; i++) {
      const y = lerp(D.velTip.y + 4, 470 + lar, i / 8);
      wall.push({ x: D.wallX(y), y });
    }
    this._spline(p, wall);
    p.lineTo(336, 470 + lar);
    p.lineTo(344, 462 + lar);
    p.quadraticCurveTo(342, 440 + lar, D.epiglottisTip.x, D.epiglottisTip.y);
    // vallecula between the epiglottis and the tongue base
    p.quadraticCurveTo(D.epiglottisTip.x + 10, 438 + lar * 0.8, 360, 446 + lar * 0.75);
    p.quadraticCurveTo(352, 436 + lar * 0.7, D.rootLow.x + 2, D.rootLow.y - 6);
    this._spline(p, [D.rootPt, D.backPt, D.bodyPt, D.bladePt, D.tipPt]);
    p.lineTo(D.lowerTooth.tip.x - 2, D.lowerTooth.tip.y);
    p.lineTo(D.lowerLipInner.x - 2, D.lowerLipInner.y);
    p.closePath();
    return p;
  }

  _drawOralLumen(ctx, D, t) {
    const p = this._oralLumenPath(D);
    this._cavity(ctx, p, 360, 380, 90);
    ctx.save();
    ctx.clip(p);
    if (this.model.overlays.pressure) {
      const g = ctx.createLinearGradient(320, 0, 515, 0);
      g.addColorStop(0, pressureTint(t.p0 || 0, 0.6));
      g.addColorStop(0.3, pressureTint(t.p0 || 0, 0.6));
      g.addColorStop(0.55, pressureTint(t.p1 || 0, 0.65));
      g.addColorStop(0.8, pressureTint(t.p2 || 0, 0.65));
      g.addColorStop(1, pressureTint(t.p2 || 0, 0.65));
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = g;
      ctx.fill(p);
      ctx.globalCompositeOperation = 'source-over';
    }
    // lateral wall of the oropharynx: palatoglossal & palatopharyngeal arches with the tonsil
    const vt = D.velTip;
    const vm = D.velMid;
    const pgA = { x: vm.x + 4, y: vm.y + 8 };
    const pgB = { x: D.backPt.x - 4, y: D.backPt.y + 30 };
    const ppA = { x: vt.x + 2, y: vt.y + 10 };
    const ppB = { x: D.wallX(430) + 6, y: 440 + D.lar * 0.5 };
    const tc = { x: (pgA.x + pgB.x + ppA.x + ppB.x) / 4 - 2, y: (pgA.y + pgB.y + ppA.y + ppB.y) / 4 };
    ctx.beginPath();
    ctx.ellipse(tc.x, tc.y, 10, 15, 0.25, 0, TAU);
    ctx.fillStyle = this._rad(ctx, tc.x - 3, tc.y - 5, 1, tc.x, tc.y, 15, [[0, '#EBA597'], [1, '#B56258']]);
    ctx.fill();
    ctx.fillStyle = 'rgba(90, 30, 26, 0.5)';
    const r = mulberry32(141);
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.ellipse(tc.x + (r() - 0.5) * 12, tc.y + (r() - 0.5) * 20, 1.2, 0.8, r(), 0, TAU);
      ctx.fill();
    }
    ctx.lineCap = 'round';
    for (const [a, b, bend] of [[pgA, pgB, 8], [ppA, ppB, -6]]) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo((a.x + b.x) / 2 + bend, (a.y + b.y) / 2, b.x, b.y);
      ctx.strokeStyle = 'rgba(110, 40, 34, 0.45)';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(238, 168, 154, 0.85)';
      ctx.lineWidth = 3.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 236, 230, 0.5)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    // aryepiglottic fold & piriform recess shadow
    const lar = D.lar;
    ctx.beginPath();
    ctx.moveTo(D.epiglottisTip.x + 2, D.epiglottisTip.y + 6);
    ctx.quadraticCurveTo(334, 440 + lar, 340, 466 + lar);
    ctx.strokeStyle = 'rgba(238, 168, 154, 0.8)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Larynx, trachea, lungs
  // ------------------------------------------------------------------------------------------
  _drawTrachea(ctx, D, t) {
    const lar = D.lar;
    const top = 526 + lar;
    const lumen = new Path2D();
    lumen.moveTo(350, top);
    lumen.bezierCurveTo(352, 600, 354, 680, 352, 752);
    lumen.bezierCurveTo(350, 770, 346, 786, 340, 800);
    lumen.lineTo(362, 806);
    lumen.lineTo(370, 760);
    lumen.bezierCurveTo(376, 772, 380, 786, 384, 800);
    lumen.lineTo(392, 796);
    lumen.bezierCurveTo(388, 780, 386, 766, 384, 752);
    lumen.bezierCurveTo(384, 680, 384, 600, 386, top);
    lumen.closePath();
    ctx.save();
    this._cavity(ctx, lumen, 368, 640, 140, { deep: '#7C3532', mid: '#B4645B' });
    ctx.clip(lumen);
    if (this.model.overlays.pressure) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = pressureTint(this.model.dofs.pLung.value, 0.45);
      ctx.fill(lumen);
      ctx.globalCompositeOperation = 'source-over';
    }
    // cartilage rings seen through the mucosa on the far wall
    for (let y = top + 10; y < 752; y += 13) {
      ctx.beginPath();
      ctx.moveTo(350, y + 3);
      ctx.quadraticCurveTo(368, y - 3, 388, y + 2);
      ctx.strokeStyle = 'rgba(70, 18, 16, 0.28)';
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(350, y);
      ctx.quadraticCurveTo(368, y - 6, 388, y - 1);
      ctx.strokeStyle = 'rgba(244, 196, 184, 0.4)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
    // posterior membranous wall (trachealis) & anterior ring sections
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(349, top + 2);
    ctx.bezierCurveTo(351, 600, 353, 680, 351, 752);
    ctx.strokeStyle = '#A9493E';
    ctx.lineWidth = 3.4;
    ctx.stroke();
    for (let y = top + 10; y <= 744; y += 13) {
      const ring = new Path2D();
      ring.ellipse(389.5, y, 3.6, 4.6, 0, 0, TAU);
      ctx.fillStyle = P.cart;
      ctx.fill(ring);
      ctx.strokeStyle = P.cartEdge;
      ctx.lineWidth = 0.7;
      ctx.stroke(ring);
    }
    ctx.restore();
  }

  _drawLarynx(ctx, D, t) {
    const lar = D.lar;
    const hy = D.hyoid;
    ctx.save();
    // infrahyoid strap muscle (sternohyoid / sternothyroid)
    const strap = new Path2D();
    strap.moveTo(hy.x + 8, hy.y + 2);
    strap.bezierCurveTo(414, 470 + lar, 416, 520 + lar * 0.6, 416, 560);
    strap.bezierCurveTo(418, 610, 436, 650, 452, 672);
    strap.lineTo(446, 678);
    strap.bezierCurveTo(428, 652, 410, 612, 408, 560);
    strap.bezierCurveTo(408, 520 + lar * 0.6, 406, 474 + lar, hy.x + 2, hy.y + 8);
    strap.closePath();
    this._muscle(ctx, strap, 80, { base: '#B5564A', shade: false });
    // thyroid gland isthmus
    const tg = new Path2D();
    tg.ellipse(399, 562 + lar * 0.5, 9, 17, 0.08, 0, TAU);
    ctx.fillStyle = this._rad(ctx, 396, 556 + lar * 0.5, 2, 399, 562 + lar * 0.5, 18, [[0, '#D98676'], [1, '#A6503F']]);
    ctx.fill(tg);
    ctx.fillStyle = this._pat(ctx, 'mottle');
    ctx.fill(tg);
    ctx.strokeStyle = 'rgba(120, 40, 30, 0.7)';
    ctx.lineWidth = 0.7;
    ctx.stroke(tg);
    ctx.restore();

    ctx.save();
    ctx.translate(0, lar);
    // pre-epiglottic fat & thyrohyoid membrane
    const pef = new Path2D('M 362 446 C 372 440 382 444 390 450 L 400 456 C 398 462 392 468 384 471 C 374 463 366 455 362 446 Z');
    ctx.fillStyle = this._pat(ctx, 'fat');
    ctx.fill(pef);
    ctx.beginPath();
    ctx.moveTo(hy.x + 6, hy.y + 6 - lar - 0.2 * lar);
    ctx.quadraticCurveTo(398, 452, 402, 456);
    ctx.strokeStyle = '#F2EAE0';
    ctx.lineWidth = 2;
    ctx.stroke();

    // thyroid cartilage (median section through the laryngeal prominence)
    const thy = new Path2D('M 398 454 C 405 451 411 456 413 466 C 415 482 413 500 409 514 L 398 514 C 402 500 404 484 402 470 C 401 464 398 460 394 458 Z');
    // cricothyroid ligament, cricoid arch & lamina
    ctx.beginPath();
    ctx.moveTo(402, 514);
    ctx.lineTo(399, 520);
    ctx.strokeStyle = '#EFE8E0';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    const cra = new Path2D();
    cra.ellipse(397, 525, 6.5, 5.5, 0, 0, TAU);
    const crl = new Path2D('M 327 494 C 333 488 342 489 345 496 L 347 534 C 341 541 331 539 326 532 Z');
    const ary = new Path2D('M 336 494 C 333 484 335 474 340 468 C 344 464 349 466 349 472 L 351 492 Z');
    for (const pth of [thy, cra, crl, ary]) this._cartilage(ctx, pth);
    // corniculate tubercle & interarytenoid muscle
    ctx.beginPath();
    ctx.arc(342, 465, 3, 0, TAU);
    ctx.fillStyle = P.elastic;
    ctx.fill();
    const ia = new Path2D('M 326 474 C 330 470 336 472 336 478 L 336 494 L 327 494 Z');
    this._muscle(ctx, ia, 0, { base: '#AE4B40', shade: false });

    // laryngeal lumen: vestibule, glottis, subglottis (lateral wall view)
    const lum = new Path2D('M 350 462 C 360 468 372 474 382 478 L 392 488 L 392 496 C 390 506 388 516 386 526 L 350 526 C 348 516 347 504 348 496 L 350 482 C 350 472 350 466 350 462 Z');
    this._cavity(ctx, lum, 370, 492, 36);
    ctx.save();
    ctx.clip(lum);
    if (this.model.overlays.pressure) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = pressureTint(this.model.dofs.pLung.value, 0.4);
      ctx.fill(lum);
      ctx.globalCompositeOperation = 'source-over';
    }
    // vestibular (false) fold bulges with grit
    const ff = D.falseFold;
    ctx.beginPath();
    ctx.moveTo(394, 478);
    ctx.quadraticCurveTo(372, 474 - 2 * ff, 348, 478 + 1 * ff);
    ctx.lineTo(348, 484 + 2 * ff);
    ctx.quadraticCurveTo(372, 485 + 2 * ff, 394, 484);
    ctx.closePath();
    ctx.shadowColor = 'rgba(40, 8, 6, 0.55)';
    ctx.shadowBlur = 3 * this.ppu;
    ctx.shadowOffsetY = 1.2 * this.ppu;
    ctx.fillStyle = this._lin(ctx, 0, 474, 0, 486, [[0, '#EFA699'], [1, '#C0675D']]);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    // ventricle (laryngeal sinus) recess
    ctx.beginPath();
    ctx.moveTo(392, 486.5);
    ctx.quadraticCurveTo(370, 486.5 + 2 * ff, 350, 486.5 + 2 * ff);
    ctx.strokeStyle = 'rgba(60, 14, 12, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // true vocal fold — pearly ligament edge, trembling with voicing
    const vib = (t.ampV || 0) > 0.05 ? 1.4 * Math.sin(this._strobe) * clamp(t.ampV, 0, 1) : 0;
    const pe = 348 + 6 * clamp(D.foldGap, 0, 1);
    ctx.beginPath();
    ctx.moveTo(393, 489 + vib);
    ctx.quadraticCurveTo(370, 488 + vib, pe, 490 + vib);
    ctx.lineTo(pe, 495 + vib);
    ctx.quadraticCurveTo(370, 496 + vib, 393, 495 + vib);
    ctx.closePath();
    ctx.shadowColor = 'rgba(40, 8, 6, 0.6)';
    ctx.shadowBlur = 3 * this.ppu;
    ctx.shadowOffsetY = 1.5 * this.ppu;
    ctx.fillStyle = this._lin(ctx, 0, 488 + vib, 0, 496 + vib, [[0, '#F6E3DA'], [0.45, '#E9C3B8'], [1, '#BF7F75']]);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(160, 100, 92, 0.6)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.restore();

    // epiglottis: elastic cartilage leaf clothed in mucosa
    const tip = { x: D.epiglottisTip.x, y: D.epiglottisTip.y - lar };
    const epi = new Path2D();
    epi.moveTo(382, 476);
    epi.bezierCurveTo(364, 468, 348, 452, tip.x + 1, tip.y + 16);
    epi.quadraticCurveTo(tip.x - 2, tip.y + 2, tip.x + 5, tip.y);
    epi.bezierCurveTo(352, tip.y + 16, 360, 448, 388, 470);
    epi.closePath();
    ctx.fillStyle = this._lin(ctx, 340, 0, 388, 0, [[0, '#E9A094'], [1, '#D88A7F']]);
    ctx.fill(epi);
    const core = new Path2D();
    core.moveTo(381, 473);
    core.bezierCurveTo(366, 465, 352, 452, tip.x + 4, tip.y + 14);
    core.quadraticCurveTo(tip.x + 3, tip.y + 6, tip.x + 6, tip.y + 4);
    core.bezierCurveTo(352, tip.y + 18, 362, 452, 385, 471);
    core.closePath();
    ctx.fillStyle = P.elastic;
    ctx.fill(core);
    ctx.strokeStyle = P.elasticEdge;
    ctx.lineWidth = 0.6;
    ctx.stroke(core);
    ctx.strokeStyle = 'rgba(150, 70, 62, 0.8)';
    ctx.lineWidth = 0.8;
    ctx.stroke(epi);
    ctx.restore();
  }

  _paintLung(ctx) {
    const lung = this._P(LUNG);
    ctx.save();
    ctx.globalAlpha = 0.62;
    ctx.fillStyle = this._pat(ctx, 'lung');
    ctx.fill(lung);
    ctx.fillStyle = this._rad(ctx, 300, 720, 10, 320, 790, 170, [[0, 'rgba(255, 236, 232, 0.25)'], [1, 'rgba(120, 70, 70, 0.25)']]);
    ctx.fill(lung);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.clip(lung);
    // oblique fissure
    ctx.beginPath();
    ctx.moveTo(212, 726);
    ctx.bezierCurveTo(280, 770, 360, 840, 418, 914);
    ctx.strokeStyle = 'rgba(120, 72, 70, 0.55)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // bronchial tree branching from the hilum
    const r = mulberry32(151);
    const br = (x, y, a, len, w, depth) => {
      const x2 = x + Math.cos(a) * len;
      const y2 = y + Math.sin(a) * len;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(236, 222, 214, 0.75)';
      ctx.lineWidth = w;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(150, 110, 104, 0.5)';
      ctx.lineWidth = w * 0.35;
      ctx.stroke();
      if (depth > 0) {
        br(x2, y2, a - 0.45 - r() * 0.25, len * 0.7, w * 0.7, depth - 1);
        br(x2, y2, a + 0.45 + r() * 0.25, len * 0.7, w * 0.7, depth - 1);
      }
    };
    br(352, 800, Math.PI * 0.62, 34, 7, 3);
    br(356, 800, Math.PI * 0.95, 40, 6, 3);
    br(360, 806, Math.PI * 0.32, 36, 6, 3);
    br(346, 790, Math.PI * 1.25, 34, 5, 2);
    ctx.restore();
    // visceral pleura
    ctx.strokeStyle = 'rgba(255, 246, 242, 0.85)';
    ctx.lineWidth = 2.2;
    ctx.stroke(lung);
    ctx.strokeStyle = 'rgba(150, 96, 92, 0.6)';
    ctx.lineWidth = 0.8;
    ctx.stroke(lung);
    ctx.restore();
  }

  _drawLungs(ctx, D) {
    const s = D.infl;
    const pL = this.model.dofs.pLung.value;
    const hil = { x: 330, y: 800 };
    const lc = this._lungCache;
    ctx.save();
    ctx.translate(hil.x, hil.y);
    ctx.scale(s, s);
    ctx.translate(-hil.x, -hil.y);
    if (lc) {
      // cached bitmap, scaled about the hilum by the live inflation
      const tr = ctx.getTransform();
      const base = this._cacheBase;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const k = s;
      const hx = base.ox0 + hil.x * this.ppu;
      const hy = base.oy0 + hil.y * this.ppu;
      ctx.translate(hx, hy);
      ctx.scale(k, k);
      ctx.translate(-hx, -hy);
      ctx.drawImage(lc.canvas, lc.ox, lc.oy);
      ctx.setTransform(tr);
    } else {
      this._paintLung(ctx);
    }
    if (this.model.overlays.pressure && Math.abs(pL) > 0.02) {
      ctx.fillStyle = pressureTint(pL, 0.2);
      ctx.fill(this._P(LUNG));
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Tongue, floor of mouth, palate, velum
  // ------------------------------------------------------------------------------------------
  _drawFloorMuscles(ctx, D) {
    const R = D.R;
    const hy = D.hyoid;
    // geniohyoid (mandible -> hyoid), mylohyoid below it
    const gh0 = R(474, 400, 0.9);
    const gh1 = R(470, 410, 0.9);
    const gh = new Path2D();
    gh.moveTo(gh0.x, gh0.y);
    gh.quadraticCurveTo(lerp(gh0.x, hy.x, 0.5), lerp(gh0.y, hy.y, 0.5) + 4, hy.x + 6, hy.y - 6);
    gh.lineTo(hy.x + 8, hy.y + 2);
    gh.quadraticCurveTo(lerp(gh1.x, hy.x, 0.5), lerp(gh1.y, hy.y, 0.5) + 10, gh1.x, gh1.y);
    gh.closePath();
    const ang = (Math.atan2(hy.y - gh0.y, hy.x - gh0.x) * 180) / Math.PI;
    this._muscle(ctx, gh, ang, { base: '#B5544A', shade: false });
    const mh0 = R(476, 414, 0.9);
    const mh1 = R(484, 422, 0.9);
    const mh = new Path2D();
    mh.moveTo(mh0.x, mh0.y);
    mh.quadraticCurveTo(lerp(mh0.x, hy.x, 0.5), lerp(mh0.y, hy.y, 0.5) + 10, hy.x + 8, hy.y + 4);
    mh.lineTo(hy.x + 8, hy.y + 9);
    mh.quadraticCurveTo(lerp(mh1.x, hy.x, 0.5), lerp(mh1.y, hy.y, 0.5) + 16, mh1.x, mh1.y);
    mh.closePath();
    this._muscle(ctx, mh, ang + 6, { base: '#C0645A', shade: false });
    // platysma just under the submental / neck skin
    const pl0 = R(500, 432, 0.8);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pl0.x, pl0.y);
    ctx.bezierCurveTo(470, 436, 436, 440, 422, 462);
    ctx.bezierCurveTo(414, 500, 418, 580, 428, 640);
    ctx.strokeStyle = 'rgba(170, 70, 58, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();
  }

  _drawTongue(ctx, D) {
    const dorsumCtl = [D.rootLow, D.rootPt, D.backPt, D.bodyPt, D.bladePt, D.tipPt];
    const tongue = new Path2D();
    this._spline(tongue, dorsumCtl, true);
    this._spline(tongue, [D.tipPt, D.underTip, D.floorFront, D.floorMid, D.hyoid, D.rootLow]);
    tongue.closePath();
    const top = Math.min(D.bodyPt.y, D.backPt.y) - 10;
    ctx.save();
    ctx.fillStyle = this._lin(ctx, 0, top, 0, D.floorMid.y + 8, [[0, '#CF6A5A'], [0.45, '#B24C3F'], [1, '#86302A']]);
    ctx.fill(tongue);
    ctx.save();
    ctx.clip(tongue);
    // transverse / vertical intrinsic muscle (cut fascicles)
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = this._pat(ctx, 'fascicle');
    ctx.fill(tongue);
    ctx.globalAlpha = 1;
    // genioglossus fan
    const dorsum = this._splinePts(dorsumCtl, 6);
    const o = D.floorFront;
    for (let i = 1; i < dorsum.length - 1; i++) {
      const q = dorsum[i];
      const m = { x: lerp(o.x, q.x, 0.55) + (q.y - o.y) * 0.05, y: lerp(o.y, q.y, 0.55) };
      ctx.beginPath();
      ctx.moveTo(o.x, o.y);
      ctx.quadraticCurveTo(m.x, m.y, q.x, q.y);
      ctx.strokeStyle = i % 2 ? 'rgba(255, 196, 182, 0.32)' : 'rgba(88, 20, 14, 0.3)';
      ctx.lineWidth = i % 2 ? 1.1 : 0.8;
      ctx.stroke();
    }
    // superior longitudinal muscle under the dorsum
    for (const off of [7, 11]) {
      const pts = this._offset(dorsum, -off);
      ctx.beginPath();
      this._poly(ctx, pts.slice(2, -2));
      ctx.strokeStyle = 'rgba(255, 200, 186, 0.3)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // dorsal mucosa with papillae
    ctx.beginPath();
    this._poly(ctx, dorsum);
    ctx.strokeStyle = '#D98A7D';
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = this._pat(ctx, 'papillae');
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.beginPath();
    this._poly(ctx, this._offset(dorsum, 1.2).slice(3, -1));
    ctx.strokeStyle = 'rgba(255, 238, 232, 0.55)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    // lingual tonsil on the base of the tongue
    const base = this._splinePts([D.rootLow, D.rootPt, D.backPt], 4).slice(0, 6);
    for (const q of base) {
      ctx.beginPath();
      ctx.arc(q.x + 1.5, q.y, 3.2, 0, TAU);
      ctx.fillStyle = this._rad(ctx, q.x + 0.5, q.y - 1, 0.4, q.x + 1.5, q.y, 3.4, [[0, '#F2B9AC'], [1, '#C77266']]);
      ctx.fill();
    }
    ctx.restore();
    this._inner(ctx, tongue, 'rgba(60, 10, 6, 0.6)', 6, 0, -2, [330, 300, 200, 160]);
    ctx.strokeStyle = 'rgba(110, 32, 24, 0.85)';
    ctx.lineWidth = 0.9;
    ctx.stroke(tongue);
    ctx.restore();
  }

  _drawHyoid(ctx, D) {
    const hy = D.hyoid;
    // hyoid body (cut through its midline body)
    const hyo = new Path2D();
    hyo.moveTo(hy.x - 10, hy.y - 2);
    hyo.bezierCurveTo(hy.x - 6, hy.y - 9, hy.x + 8, hy.y - 9, hy.x + 11, hy.y - 1);
    hyo.bezierCurveTo(hy.x + 13, hy.y + 5, hy.x + 6, hy.y + 9, hy.x - 2, hy.y + 7);
    hyo.bezierCurveTo(hy.x - 8, hy.y + 6, hy.x - 12, hy.y + 3, hy.x - 10, hy.y - 2);
    hyo.closePath();
    this._bone(ctx, hyo, { cortex: 1.6, shadow: false });

  }

  _drawPalate(ctx) {
    const bone = this._P(PALATE_BONE);
    this._bone(ctx, bone, { cortex: 1.5, shadow: false });
    ctx.save();
    // nasal floor mucosa
    ctx.beginPath();
    ctx.moveTo(384, 304);
    ctx.bezierCurveTo(420, 303, 470, 301, 508, 297);
    ctx.strokeStyle = P.mucosa;
    ctx.lineWidth = 2;
    ctx.stroke();
    // incisive canal
    ctx.beginPath();
    ctx.moveTo(488, 318);
    ctx.lineTo(481, 303);
    ctx.strokeStyle = 'rgba(140, 104, 74, 0.8)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // oral mucosa with rugae
    const muc = this._P(PALATE_MUCOSA);
    ctx.fillStyle = this._lin(ctx, 0, 312, 0, 320, [[0, '#E9A59A'], [1, '#D88378']]);
    ctx.fill(muc);
    ctx.strokeStyle = 'rgba(160, 80, 70, 0.6)';
    ctx.lineWidth = 0.6;
    ctx.stroke(muc);
    for (const x of [462, 472, 482]) {
      ctx.beginPath();
      ctx.arc(x, 320.5, 2.4, Math.PI, 0);
      ctx.fillStyle = '#E79A8E';
      ctx.fill();
    }
    ctx.restore();
  }

  _drawVelum(ctx, D) {
    const v = new Path2D();
    v.moveTo(382, 304);
    this._spline(v, [{ x: 382, y: 304 }, { x: D.velMid.x - 2, y: D.velMid.y - 8 }, { x: D.velTip.x, y: D.velTip.y - 4 }]);
    v.arc(D.velTip.x + 2, D.velTip.y + 2, 6, -Math.PI * 0.9, Math.PI * 0.45);
    this._spline(v, [{ x: D.velTip.x + 4, y: D.velTip.y + 6 }, { x: D.velMid.x, y: D.velMid.y + 8 }, { x: 382, y: 320 }]);
    v.closePath();
    ctx.save();
    // mucosa (glandular oral side)
    ctx.fillStyle = this._lin(ctx, 0, D.velMid.y - 8, 0, D.velMid.y + 10, [[0, '#E39C90'], [1, '#EDB3A6']]);
    ctx.fill(v);
    ctx.fillStyle = this._pat(ctx, 'mottle');
    ctx.fill(v);
    // muscular core (levator / palatopharyngeus)
    const core = new Path2D();
    const c0 = { x: 384, y: 309 };
    const c1 = { x: D.velMid.x, y: D.velMid.y - 2 };
    const c2 = { x: D.velTip.x + 3, y: D.velTip.y };
    core.moveTo(c0.x, c0.y - 2.5);
    core.quadraticCurveTo(c1.x, c1.y - 3.5, c2.x, c2.y - 1.5);
    core.lineTo(c2.x + 1, c2.y + 2);
    core.quadraticCurveTo(c1.x + 1, c1.y + 3.5, c0.x, c0.y + 3);
    core.closePath();
    const ang = (Math.atan2(c2.y - c0.y, c2.x - c0.x) * 180) / Math.PI;
    this._muscle(ctx, core, ang, { base: '#A9463B', shade: false, outline: false });
    ctx.fillStyle = `rgba(110, 40, 34, ${(0.05 + 0.12 * (1 - D.velOpen)).toFixed(3)})`;
    ctx.fill(v);
    this._inner(ctx, v, 'rgba(90, 24, 20, 0.45)', 3, 0, 1, [320, 300, 70, 70]);
    ctx.strokeStyle = 'rgba(150, 66, 56, 0.85)';
    ctx.lineWidth = 0.8;
    ctx.stroke(v);
    // uvula
    const u = new Path2D();
    u.ellipse(D.velTip.x + 4, D.velTip.y + 8, 4.5, 7.5, -0.3, 0, TAU);
    ctx.fillStyle = this._rad(ctx, D.velTip.x + 3, D.velTip.y + 5, 0.5, D.velTip.x + 4, D.velTip.y + 8, 8, [[0, '#F1B6A9'], [1, '#CC7C70']]);
    ctx.fill(u);
    ctx.strokeStyle = 'rgba(150, 66, 56, 0.85)';
    ctx.stroke(u);
    ctx.beginPath();
    ctx.ellipse(D.velTip.x + 3, D.velTip.y + 5, 1.4, 2.2, -0.3, 0, TAU);
    ctx.fillStyle = 'rgba(255, 240, 236, 0.6)';
    ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Mandible, teeth, lips
  // ------------------------------------------------------------------------------------------
  _drawMandible(ctx, D) {
    const R = D.R;
    // mentalis & chin soft tissue
    const ment = new Path2D();
    this._spline(ment, [R(508, 362), R(514, 376), R(518, 392), R(514, 408)], true);
    this._spline(ment, [R(514, 408), R(522, 400), R(524, 384), R(516, 366)]);
    ment.closePath();
    this._muscle(ctx, ment, 70, { base: '#B95A4D', shade: false });
    // symphysis: thick cortex, cancellous core
    const sym = new Path2D();
    this._spline(sym, [R(507, 349), R(511, 366), R(514, 390), R(510, 408), R(496, 420), R(478, 418), R(468, 402), R(472, 382), R(482, 364), R(489, 351), R(498, 347), R(507, 349)], true);
    sym.closePath();
    this._bone(ctx, sym, { cortex: 2.6, box: [460, 344, 64, 84] });
    // genial tubercle
    const gt = R(469, 398);
    ctx.save();
    ctx.beginPath();
    ctx.arc(gt.x, gt.y, 3, 0, TAU);
    ctx.fillStyle = P.cortex;
    ctx.fill();
    ctx.strokeStyle = P.boneEdge;
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.restore();
  }

  _incisor(ctx, root, tip, w, cej) {
    const dx = tip.x - root.x;
    const dy = tip.y - root.y;
    const L = Math.hypot(dx, dy) || 1;
    const ax = { x: dx / L, y: dy / L };
    let n = { x: -ax.y, y: ax.x };
    if (n.x < 0) n = { x: -n.x, y: -n.y }; // +n is always labial (towards the lips)
    const at = (t, side) => ({ x: root.x + dx * t + n.x * side, y: root.y + dy * t + n.y * side });
    // labial (+n) and lingual (-n) width profiles from apex (0) to incisal edge (1)
    const lab = [[0, 0.07], [0.2, 0.25], [0.45, 0.38], [cej, 0.44], [0.72, 0.46], [0.9, 0.28], [1, 0.07]];
    const lin = [[0, 0.07], [0.2, 0.24], [0.45, 0.36], [cej, 0.44], [0.66, 0.5], [0.8, 0.28], [0.94, 0.12], [1, 0.05]];
    const labPts = lab.map(([tt, s]) => at(tt, s * w));
    const linPts = lin.map(([tt, s]) => at(tt, -s * w)).reverse();
    const tooth = new Path2D();
    this._spline(tooth, labPts, true);
    this._spline(tooth, linPts);
    tooth.closePath();
    ctx.save();
    ctx.fillStyle = this._lin(ctx, root.x, root.y, tip.x, tip.y, [[0, '#E9D3A6'], [1, P.dentin]]);
    ctx.fill(tooth);
    ctx.clip(tooth);
    // enamel cap
    const cut = new Path2D();
    const c1 = at(cej - 0.02, w);
    const c2 = at(cej + 0.04, -w);
    cut.moveTo(c1.x, c1.y);
    cut.lineTo(c2.x, c2.y);
    cut.lineTo(tip.x + ax.x * 20 - n.x * w, tip.y + ax.y * 20 - n.y * w);
    cut.lineTo(tip.x + ax.x * 20 + n.x * w, tip.y + ax.y * 20 + n.y * w);
    cut.closePath();
    ctx.save();
    ctx.clip(cut);
    ctx.fillStyle = this._lin(ctx, c1.x, c1.y, tip.x, tip.y, [[0, '#F6F2E6'], [0.75, P.enamel], [1, '#DDE7EE']]);
    ctx.fill(tooth);
    ctx.restore();
    // dentino-enamel junction
    ctx.beginPath();
    const dej = [at(cej - 0.02, w * 0.3), at(0.8, w * 0.22), at(0.93, 0), at(0.8, -w * 0.26), at(cej + 0.04, -w * 0.3)];
    this._spline(ctx, dej, true);
    ctx.strokeStyle = 'rgba(206, 182, 140, 0.7)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    // pulp
    const pulp = new Path2D();
    this._spline(pulp, [at(0.06, 0.015 * w), at(0.4, 0.05 * w), at(0.62, 0.08 * w), at(0.74, 0.01 * w)], true);
    this._spline(pulp, [at(0.74, 0.01 * w), at(0.62, -0.08 * w), at(0.4, -0.05 * w), at(0.06, -0.015 * w)]);
    pulp.closePath();
    ctx.fillStyle = P.pulp;
    ctx.fill(pulp);
    // enamel glint
    ctx.beginPath();
    const g0 = at(cej + 0.06, w * 0.3);
    const g1 = at(0.92, w * 0.14);
    ctx.moveTo(g0.x, g0.y);
    ctx.lineTo(g1.x, g1.y);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = 'rgba(126, 110, 90, 0.85)';
    ctx.lineWidth = 0.7;
    ctx.stroke(tooth);
    ctx.restore();
    return { at, n };
  }

  _drawTeeth(ctx, D) {
    this._incisor(ctx, D.upperTooth.root, D.upperTooth.tip, 15, 0.52);
    this._incisor(ctx, D.lowerTooth.root, D.lowerTooth.tip, 12, 0.5);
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
    const ux = 534 + 8 * pr;
    const uy = D.upperLipInner.y - vib;
    const li = { x: D.lowerLipInner.x, y: D.lowerLipInner.y + vib };

    // Outer (skin -> vermilion) contours, sampled so the muscle and vermilion can follow them
    const upOuter = this._splinePts([{ x: 517, y: 298 }, { x: 521, y: 306 }, { x: ux - 1, y: 316 }, { x: ux + 0.5, y: 323 }, { x: ux - 6, y: uy - 1.5 }, { x: D.stomX + 2, y: uy }], 6);
    const loOuter = this._splinePts([{ x: li.x + 2, y: li.y }, Rs(530, 336), Rs(537.5, 342), Rs(535, 352), Rs(532, 359), Rs(522, 365, 0.7), Rs(510, 365, 0.6)], 6);
    const upper = new Path2D();
    this._poly(upper, upOuter);
    const upInner = new Path2D();
    upInner.moveTo(D.stomX + 2, uy);
    upInner.lineTo(D.stomX - 4, uy - 1);
    upInner.bezierCurveTo(508, uy - 4, 508, 314, 509, 305);
    upInner.quadraticCurveTo(510, 301, 512, 299);
    upper.lineTo(D.stomX - 4, uy - 1);
    upper.bezierCurveTo(508, uy - 4, 508, 314, 509, 305);
    upper.quadraticCurveTo(510, 299, 517, 298);
    upper.closePath();
    const fold = Rs(521, 368, 0.5);
    const fornix = Rs(509, 372, 0.6);
    const loOuterFull = [...loOuter.slice(0, loOuter.length - 12), fold];
    const lower = new Path2D();
    this._poly(lower, loOuterFull);
    lower.lineTo(fornix.x, fornix.y);
    lower.bezierCurveTo(fornix.x - 2, fornix.y - 10, li.x - 3, li.y + 12, li.x - 3, li.y + 2);
    lower.closePath();
    const loInner = new Path2D();
    loInner.moveTo(li.x + 2, li.y);
    loInner.lineTo(li.x - 3, li.y + 2);
    loInner.bezierCurveTo(li.x - 3, li.y + 12, fornix.x - 2, fornix.y - 10, fornix.x, fornix.y);

    const band = (pts, d0, d1) => {
      const A = this._offset(pts, d0);
      const B = this._offset(pts, d1).reverse();
      const p = new Path2D();
      this._spline(p, A, true);
      const e0 = A[A.length - 1];
      const e1 = B[0];
      p.quadraticCurveTo(e0.x + (e1.x - e0.x) * 0.5 + (e0.y - e1.y) * 0.4, e0.y + (e1.y - e0.y) * 0.5 - (e0.x - e1.x) * 0.4, e1.x, e1.y);
      this._spline(p, B);
      const s0 = B[B.length - 1];
      p.quadraticCurveTo(s0.x + (A[0].x - s0.x) * 0.5 - (A[0].y - s0.y) * 0.4, s0.y + (A[0].y - s0.y) * 0.5 + (A[0].x - s0.x) * 0.4, A[0].x, A[0].y);
      p.closePath();
      return p;
    };
    ctx.save();
    for (const [lip, outer, isUpper, inner] of [[upper, upOuter, true, upInner], [lower, loOuter, false, loInner]]) {
      ctx.save();
      // connective tissue & submucosa, continuous with the face above / chin below
      // the cut lip is mostly muscle-red, fading into the face above / chin below
      ctx.fillStyle = this._lin(ctx, 506, 0, 536, 0, [[0, '#E6A595'], [0.45, '#DA9182'], [1, '#C9776A']]);
      ctx.fill(lip);
      ctx.fillStyle = isUpper
        ? this._lin(ctx, 0, 298, 0, 310, [[0, P.tissue], [1, 'rgba(236, 207, 190, 0)']])
        : this._lin(ctx, 0, fornix.y - 12, 0, fornix.y + 1, [[0, 'rgba(236, 207, 190, 0)'], [1, P.tissue]]);
      ctx.fill(lip);
      ctx.clip(lip);
      // orbicularis oris — cut across its circumferential fibres, filling most of the lip
      const yU = (f) => lerp(298, uy, f);
      const xU = (x, f) => x + 8 * pr * f;
      const ctl = isUpper
        ? [[514, 0.16], [521.5, 0.32], [528.5, 0.55], [530, 0.74], [526.5, 0.9], [521.5, 0.9], [520.5, 0.74], [519.5, 0.55], [516.5, 0.36]].map(([x, f]) => ({ x: xU(x, f), y: yU(f) }))
        : [Rs(523, 338), Rs(530.5, 341.5), Rs(531.5, 348), Rs(528.5, 356), Rs(521, 362, 0.7), Rs(518, 358, 0.7), Rs(521, 351), Rs(521, 344)];
      const mus = new Path2D();
      this._spline(mus, [...ctl, ctl[0], ctl[1]].slice(0, ctl.length + 1), true);
      mus.closePath();
      ctx.fillStyle = this._lin(ctx, 514, 0, 532, 0, [[0, '#A9473D'], [1, '#B75A4E']]);
      ctx.fill(mus);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = this._pat(ctx, 'fascicle');
      ctx.fill(mus);
      ctx.globalAlpha = 1;
      // labial glands between muscle and mucosa
      const gl = [];
      for (let k = 0; k < 4; k++) {
        const f = (k + 0.5) / 4;
        gl.push(isUpper ? { x: lerp(510.5, 512, f), y: lerp(309, uy - 5, f) } : { x: lerp(li.x + 1, fornix.x + 3, f), y: lerp(li.y + 5, fornix.y - 5, f) });
      }
      for (let i = 0; i < gl.length; i++) {
        ctx.beginPath();
        ctx.ellipse(gl[i].x, gl[i].y, 1.5, 2, 0, 0, TAU);
        ctx.fillStyle = 'rgba(240, 196, 180, 0.4)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(190, 120, 104, 0.3)';
        ctx.lineWidth = 0.4;
        ctx.stroke();
      }
      // skin (dermis) on the cutaneous part, vermilion on the red part
      const vSplit = isUpper ? 12 : 21;
      const skinPart = isUpper ? outer.slice(0, vSplit + 1) : outer.slice(vSplit);
      const vermPart = isUpper ? outer.slice(vSplit) : outer.slice(0, vSplit + 1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      this._poly(ctx, skinPart);
      ctx.strokeStyle = P.dermis;
      ctx.lineWidth = 4.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(176, 104, 82, 0.8)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      this._poly(ctx, vermPart);
      ctx.strokeStyle = '#C8615A';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 226, 216, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      this._poly(ctx, this._offset(vermPart, 0.6).slice(2, -2));
      ctx.stroke();
      // wet mucosa lining the oral vestibule
      ctx.strokeStyle = '#E39A8D';
      ctx.lineWidth = 3.6;
      ctx.stroke(inner);
      ctx.restore();
      if (D.lipPress > 0.05) {
        ctx.fillStyle = `rgba(252, 232, 224, ${(0.14 * D.lipPress).toFixed(3)})`;
        ctx.fill(lip);
      }
      ctx.strokeStyle = 'rgba(130, 56, 46, 0.55)';
      ctx.lineWidth = 0.6;
      ctx.stroke(inner);
    }
    // white roll of the upper vermilion border
    ctx.beginPath();
    ctx.arc(ux - 1, 316, 1.2, 0, TAU);
    ctx.fillStyle = 'rgba(255, 236, 226, 0.8)';
    ctx.fill();
    ctx.restore();
  }

  // ------------------------------------------------------------------------------------------
  // Airflow particles
  // ------------------------------------------------------------------------------------------
  _routes(D) {
    const lar = D.lar;
    const lower = (side) => [
      side === 'L' ? { x: 250, y: 870 } : { x: 420, y: 870 },
      side === 'L' ? { x: 300, y: 820 } : { x: 400, y: 820 },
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
      { x: 340, y: 296 },
      { x: 400, y: 286 },
      { x: 470, y: 288 },
      { x: 510, y: 290 },
      { x: 536, y: 296 },
      { x: 600, y: 302 },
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
      ctx.strokeStyle = p.speed < 0 ? `rgba(120, 170, 255, ${clamp(mag, 0.25, 0.85).toFixed(3)})` : `rgba(150, 228, 255, ${clamp(mag, 0.3, 0.95).toFixed(3)})`;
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
    const lips = { x: D.stomX + 20, y: 0.5 * (D.upperLipInner.y + D.lowerLipInner.y) };
    const spawn = (kind, x, y, amp, dir) => {
      this.puffs.push({ kind, x, y, amp: clamp(amp, 0, 1.4), dir, age: 0 });
      if (this.puffs.length > 40) this.puffs.shift();
    };
    const thr = 0.16;
    if (Math.abs(t.burstLips || 0) > thr) spawn('lips', lips.x, lips.y, Math.abs(t.burstLips), Math.sign(t.burstLips));
    if (Math.abs(t.burstTip || 0) > thr) spawn('tip', D.tipPt.x + 8, D.tipPt.y - 6, Math.abs(t.burstTip), Math.sign(t.burstTip));
    if (Math.abs(t.burstBack || 0) > thr) spawn('back', D.backPt.x + 10, D.backPt.y - 8, Math.abs(t.burstBack), Math.sign(t.burstBack));
    if (Math.abs(t.burstNose || 0) > thr) spawn('nose', 548, 298, Math.abs(t.burstNose), Math.sign(t.burstNose));
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      this.puffs[i].age += dt;
      if (this.puffs[i].age > 0.45) this.puffs.splice(i, 1);
    }
    this._waveCooldown -= dt;
    const out = t.rmsOut || 0;
    if (out > 0.02 && this._waveCooldown <= 0) {
      const nasal = Math.abs(t.un || 0) > Math.abs(t.ul || 0) * 1.2;
      this.soundWaves.push({ age: 0, amp: clamp(out * 4, 0.2, 1), x: nasal ? 556 : lips.x + 6, y: nasal ? 296 : lips.y });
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
      const alpha = (1 - prog) * 0.75 * Math.min(1, p.amp);
      const col = out ? '255, 110, 80' : '90, 160, 255';
      if (p.kind === 'lips' || p.kind === 'nose') {
        ctx.strokeStyle = `rgba(${col}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x + (out ? 1 : -1) * prog * 18, p.y, 4 + prog * 26 * p.amp, -Math.PI * 0.45, Math.PI * 0.45);
        ctx.stroke();
        if (out && p.kind === 'lips' && p.amp > 0.45) {
          ctx.fillStyle = `rgba(150, 196, 220, ${alpha.toFixed(3)})`;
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
        ctx.lineWidth = 1.3;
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

  // ------------------------------------------------------------------------------------------
  // Glottis inset: laryngoscopic view from above (anterior commissure at the top)
  // ------------------------------------------------------------------------------------------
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
    // endoscope bezel
    ctx.shadowColor = 'rgba(20, 24, 30, 0.3)';
    ctx.shadowBlur = 12 * this.ppu;
    ctx.shadowOffsetY = 3 * this.ppu;
    ctx.fillStyle = this._lin(ctx, cx - r, cy - r, cx + r, cy + r, [[0, '#4A5058'], [0.5, '#22272D'], [1, '#3A4047']]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const rv = r - 5;
    ctx.beginPath();
    ctx.arc(cx, cy, rv, 0, TAU);
    ctx.clip();
    // hypopharyngeal walls
    ctx.fillStyle = this._rad(ctx, cx, cy - 4, 4, cx, cy, rv, [[0, '#B4574C'], [0.7, '#7E2E28'], [1, '#3C1210']]);
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    const amp = clamp(t.ampV || 0, 0, 1.2);
    const vib = amp * Math.abs(Math.sin(this._strobe));
    const open = clamp(Math.max(0, D.foldGap) * 0.55 + vib * 0.16, 0, 0.6);
    const ff = D.falseFold;
    const ant = { x: cx, y: cy - 24 };
    const postY = cy + 24;
    const halfW = r * (0.02 + open * 0.62);

    // piriform sinuses
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx + s * 36, cy + 10, 9, 22, s * 0.25, 0, TAU);
      ctx.fillStyle = 'rgba(40, 10, 8, 0.75)';
      ctx.fill();
    }
    // aryepiglottic folds
    ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 26, cy - 30);
      ctx.bezierCurveTo(cx + s * 34, cy - 10, cx + s * 30, cy + 18, cx + s * 16, cy + 32);
      ctx.strokeStyle = '#C66D61';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(250, 196, 184, 0.6)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    // vestibular (false) folds
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + s * 6, ant.y + 2);
      ctx.quadraticCurveTo(cx + s * (26 - 9 * ff), cy, cx + s * (20 - 6 * ff), postY + 2);
      ctx.lineTo(cx + s * 28, postY);
      ctx.quadraticCurveTo(cx + s * 32, cy, cx + s * 14, ant.y - 2);
      ctx.closePath();
      ctx.fillStyle = this._lin(ctx, cx + s * 30, 0, cx + s * 10, 0, [[0, '#B85C51'], [1, '#E0897C']]);
      ctx.fill();
    }
    // glottic chink with a glimpse of tracheal rings
    ctx.beginPath();
    ctx.moveTo(ant.x, ant.y);
    ctx.quadraticCurveTo(cx - halfW * 1.1, cy, cx - halfW, postY);
    ctx.lineTo(cx + halfW, postY);
    ctx.quadraticCurveTo(cx + halfW * 1.1, cy, ant.x, ant.y);
    ctx.closePath();
    ctx.fillStyle = (t.ug || 0) < -0.05 ? '#14284A' : '#1C0806';
    ctx.fill();
    if (halfW > 3) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = 'rgba(200, 120, 108, 0.35)';
      ctx.lineWidth = 1.4;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        ctx.ellipse(cx, cy + 6 + k * 5, halfW * (0.9 - k * 0.15), 2.5, 0, 0, Math.PI);
        ctx.stroke();
      }
      ctx.restore();
    }
    // true vocal folds — pearly white
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(ant.x, ant.y);
      ctx.quadraticCurveTo(cx + s * halfW * 1.1, cy, cx + s * halfW, postY);
      ctx.lineTo(cx + s * (halfW + 8), postY);
      ctx.quadraticCurveTo(cx + s * (halfW + 10), cy, ant.x + s * 3, ant.y);
      ctx.closePath();
      ctx.fillStyle = this._lin(ctx, cx + s * halfW, 0, cx + s * (halfW + 9), 0, [[0, '#FFFDF8'], [0.6, '#F2E4DC'], [1, '#D9B0A6']]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190, 130, 120, 0.6)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
      // fine vessels on the fold
      ctx.beginPath();
      ctx.moveTo(cx + s * (halfW + 6), cy - 8);
      ctx.quadraticCurveTo(cx + s * (halfW + 7), cy + 4, cx + s * (halfW + 7), cy + 14);
      ctx.strokeStyle = 'rgba(200, 90, 80, 0.35)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }
    // arytenoids with corniculate & cuneiform tubercles
    for (const s of [-1, 1]) {
      const ax = cx + s * (halfW + 9);
      ctx.beginPath();
      ctx.ellipse(ax, postY + 7, 9, 7, s * 0.3, 0, TAU);
      ctx.fillStyle = this._rad(ctx, ax - s * 2, postY + 4, 1, ax, postY + 7, 10, [[0, '#F0B2A4'], [1, '#B4584D']]);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ax - s * 1, postY + 4, 2.4, 0, TAU);
      ctx.fillStyle = '#F6CFC4';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + s * 22, cy + 18, 2.2, 0, TAU);
      ctx.fillStyle = '#EDBDB1';
      ctx.fill();
    }
    // interarytenoid notch
    ctx.beginPath();
    ctx.moveTo(cx - 6, postY + 10);
    ctx.quadraticCurveTo(cx, postY + 4, cx + 6, postY + 10);
    ctx.strokeStyle = 'rgba(60, 14, 12, 0.6)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // epiglottis rim (omega) at the top
    ctx.beginPath();
    ctx.moveTo(cx - 30, cy - 30);
    ctx.bezierCurveTo(cx - 22, cy - 50, cx + 22, cy - 50, cx + 30, cy - 30);
    ctx.bezierCurveTo(cx + 18, cy - 38, cx - 18, cy - 38, cx - 30, cy - 30);
    ctx.closePath();
    ctx.fillStyle = this._lin(ctx, 0, cy - 46, 0, cy - 30, [[0, '#F3CFB9'], [1, '#D99C88']]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150, 80, 66, 0.7)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    // specular glints & vignette
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    for (const [gx, gy, gr] of [[-10, -40, 1.6], [12, -39, 1.2], [-halfW - 4, -4, 1.1], [halfW + 4, 6, 1.1], [-20, 30, 1.2]]) {
      ctx.beginPath();
      ctx.ellipse(cx + gx, cy + gy, gr * 1.6, gr, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = this._rad(ctx, cx, cy, rv * 0.55, cx, cy, rv, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(10, 4, 4, 0.7)']]);
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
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
      g.addColorStop(0, `rgba(255, 70, 40, ${(0.45 * act).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255, 70, 40, 0)');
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
      g.addColorStop(0, 'rgba(120, 220, 245, 0.32)');
      g.addColorStop(1, 'rgba(120, 220, 245, 0)');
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
    const u = this.model.layout.uiScale || 1;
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
    const by0 = c.y - 0.16 * this.model.layout.scale - h * u;
    ctx.strokeStyle = '#9AA6B2';
    ctx.beginPath();
    ctx.moveTo(c.x, by0 + h * u);
    ctx.lineTo(c.x, c.y - 4);
    ctx.stroke();
    // the pill itself is laid out at 1x and scaled to the UI density
    ctx.translate(c.x, by0);
    ctx.scale(u, u);
    const bx = -w / 2;
    const by = 0;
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
    ctx.fillText(line1, 0, by + (compact ? 17 : 18));
    if (!compact) {
      ctx.fillStyle = '#BFC8D3';
      ctx.font = `400 11px ${FONT}`;
      ctx.fillText(line2, 0, by + 33);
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
    const u = m.layout.uiScale || 1;
    ctx.save();
    ctx.translate(st.x + st.w / 2, st.y + 6 * u);
    ctx.scale(u, u);
    ctx.font = `600 12px ${FONT}`;
    const w = ctx.measureText(text).width + 28;
    ctx.fillStyle = C.ink;
    this._roundRect(ctx, -w / 2, 0, w, 28, 14);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.fillText(text, 0, 18.5);
    ctx.restore();
  }

  _drawLoopBadges(ctx) {
    if (this.model.partLoops.size === 0) return;
    const u = this.model.layout.uiScale || 1;
    ctx.save();
    ctx.font = `600 ${11 * u}px ${FONT}`;
    for (const [partId, loop] of this.model.partLoops) {
      const a = this.model.getPartAnchorNorm(partId);
      const c = this.model.toScreen(a.nx, a.ny);
      const bx = c.x + 12 * u;
      const by = c.y - 14 * u;
      const prog = loop.active ? loop.cursor / Math.max(0.01, loop.duration) : 0;
      const col = loop.recording ? C.red : C.teal;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, by, 7 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (loop.recording ? 1 : prog || 0.01));
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillText(loop.recording ? 'rec' : 'loop', bx + 11 * u, by + 4 * u);
    }
    ctx.restore();
  }

  _drawTactileOverlays(ctx) {
    ctx.save();
    for (const rip of this.model.tremor.ripples) {
      const pt = this.model.toScreen(rip.nx, rip.ny);
      const prog = rip.age / 0.72;
      ctx.strokeStyle = `rgba(120, 220, 245, ${((1 - prog) * 0.6).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6 + prog * 36 * rip.strength, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const grab of this.model.activeGrabs.values()) {
      if (grab.armed) continue;
      const a = this.model.getPartAnchorNorm(grab.partId);
      const p = this.model.toScreen(a.nx, a.ny);
      ctx.strokeStyle = 'rgba(14, 124, 153, 0.8)';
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
