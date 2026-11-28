/**
 * @fileoverview Beatbox Articulatory Score — Sound Gestures, Performer Anatomy & Auto-Beat Patterns
 *
 * Every beatbox sound is written as a real articulatory gesture (what the lips, tongue, velum,
 * larynx, vocal folds and lungs do), never as a sample. The physical model in beatbox-worklet.js
 * turns those gestures into sound:
 *  - Kick "B"        : bilabial ejective — glottis sealed, larynx plunged upward like a piston,
 *                      lips burst open; lips flap a few cycles afterwards (the low "boom").
 *  - Spit snare "Pf" : bilabial ejective release into a tense labial slit with pulmonic friction.
 *  - Hi-hat "t"      : alveolar ejective release into a sibilant tongue-tip slit.
 *  - Open hat "tss"  : alveolar release + sustained pulmonic sibilant.
 *  - Inward K snare  : pulmonic ingressive rasp through a narrowed tongue-back (velar) channel.
 *  - Rimshot "Kch"   : velar ejective burst followed by a "ch" sibilant.
 *  - Click "tk"      : velaric ingressive click — tongue back + tip seal a pocket, tongue body drops,
 *                      the tip snaps open into the vacuum.
 *  - Lip roll "brr"  : Bernoulli self-oscillation of loosely sealed lips (Hopf limit cycle).
 *  - 808 hum "Bm"    : kick, then lips re-seal and the voice hums out of the nose.
 *  - Throat bass     : voiced growl with ventricular (false-fold) period doubling.
 *  - Inward hat, nasal snort, vocal "uh" blip.
 *
 * When the performer is humming (velum open, folds voicing), egressive percussion switches to the
 * velaric (tongue-pump) mechanism exactly like real "humming beatbox".
 */

export const SOUND_SPEED_MPS = 350.0; // Warm humid expired air (~35 °C)
export const AIR_DENSITY = 1.14; // kg/m^3

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * clamp(t, 0, 1);
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Order of the dynamic articulatory parameter vector shared with beatbox-worklet.js (keep in sync!) */
export const DOF_KEYS = [
  'pLung', // Lung (subglottal) pressure, kPa (negative = inhale / inward sounds)
  'foldGap', // Vocal-fold abduction (-0.3 pressed shut .. 0 voicing .. 1 wide open breathing)
  'foldTension', // Cricothyroid stretch -> pitch
  'falseFold', // Ventricular-fold constriction (growl / grit)
  'larynxY', // Larynx height (-1 lowered .. +1 raised; fast raise = ejective piston)
  'velum', // Soft palate (0 sealed against throat wall .. 1 lowered / nasal)
  'jaw', // Jaw opening 0..1
  'lipAp', // Lip aperture, mm (negative = pressed together)
  'lipTension', // Orbicularis tension (lip-roll / lip-buzz pitch)
  'lipProtrude', // Lip rounding / protrusion (-0.6 spread .. 1 pout)
  'tongueTip', // Tongue-tip to alveolar-ridge aperture, mm
  'tongueBody', // Tongue-body height (-1 dropped/dipped .. +1 raised to palate)
  'tongueFront', // Tongue fronting (-1 back .. +1 front)
  'tongueBack', // Tongue-back (dorsum) to soft-palate aperture, mm
  'pharynxWidth', // Throat width multiplier
  'tractLenCm', // Vocal tract length (glottis -> lips), cm
];

// Pitch laws mirrored 1:1 inside beatbox-worklet.js
export const GAMMA_FOLD = 1.2;
export const GAMMA_LIP = 1.6;

export function foldF0(perf, tension, transglottalKPa = 0.8) {
  const pFactor = 1.0 + 0.05 * clamp(Math.abs(transglottalKPa) - 0.8, -0.8, 2.5);
  return perf.f0Base * Math.exp(GAMMA_FOLD * tension) * pFactor;
}

export function solveFoldTension(perf, fHz, pEstKPa = 0.8) {
  const pFactor = 1.0 + 0.05 * clamp(Math.abs(pEstKPa) - 0.8, -0.8, 2.5);
  return clamp(Math.log(Math.max(20, fHz) / (perf.f0Base * pFactor)) / GAMMA_FOLD, -1.1, 1.9);
}

export function lipOscF0(perf, tension) {
  return perf.lipF0 * Math.exp(GAMMA_LIP * tension);
}

export function solveLipTension(perf, fHz) {
  return clamp(Math.log(Math.max(10, fHz) / perf.lipF0) / GAMMA_LIP, 0.0, 1.2);
}

export function midiToFreq(midi) {
  return 440.0 * Math.pow(2.0, (midi - 69.0) / 12.0);
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function midiToName(midi) {
  if (!Number.isFinite(midi) || midi <= 0) return '—';
  const r = Math.round(midi);
  return `${NOTE_NAMES[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1}`;
}

// ---------------------------------------------------------------------------------------------
// Performer anatomy (the "species" of this instrument)
// ---------------------------------------------------------------------------------------------
export const PERFORMERS = {
  tenor: {
    id: 'tenor',
    label: 'Tenor · 17.0 cm tract',
    tractLenCm: 17.0,
    f0Base: 118.0,
    lipF0: 24.0,
    glotAmp: 0.2,
    voiceGain: 1.0,
    noiseGain: 1.0,
    nasalGain: 0.85,
    lipWidthMm: 26.0,
    tremorHz: 6.4,
    speedScale: 1.0,
  },
  baritone: {
    id: 'baritone',
    label: 'Baritone · 17.8 cm tract',
    tractLenCm: 17.8,
    f0Base: 98.0,
    lipF0: 22.0,
    glotAmp: 0.23,
    voiceGain: 1.05,
    noiseGain: 0.95,
    nasalGain: 0.9,
    lipWidthMm: 28.0,
    tremorHz: 6.0,
    speedScale: 0.95,
  },
  alto: {
    id: 'alto',
    label: 'Alto · 15.4 cm tract',
    tractLenCm: 15.4,
    f0Base: 176.0,
    lipF0: 27.0,
    glotAmp: 0.16,
    voiceGain: 0.95,
    noiseGain: 1.05,
    nasalGain: 0.8,
    lipWidthMm: 24.0,
    tremorHz: 6.8,
    speedScale: 1.1,
  },
  soprano: {
    id: 'soprano',
    label: 'Soprano · 14.8 cm tract',
    tractLenCm: 14.8,
    f0Base: 225.0,
    lipF0: 29.0,
    glotAmp: 0.14,
    voiceGain: 0.92,
    noiseGain: 1.08,
    nasalGain: 0.78,
    lipWidthMm: 23.0,
    tremorHz: 7.0,
    speedScale: 1.15,
  },
  bass: {
    id: 'bass',
    label: 'Bass · 19.0 cm tract',
    tractLenCm: 19.0,
    f0Base: 82.0,
    lipF0: 20.0,
    glotAmp: 0.25,
    voiceGain: 1.1,
    noiseGain: 0.92,
    nasalGain: 0.95,
    lipWidthMm: 29.0,
    tremorHz: 5.6,
    speedScale: 0.9,
  },
};

export const PERFORMER_IDS = Object.keys(PERFORMERS);

/** Relaxed "ready to beatbox" posture: jaw ajar, lips just parted, tongue low, velum half open */
export function readyPosture(perf) {
  return {
    pLung: 0.14,
    foldGap: 0.48,
    foldTension: 0.0,
    falseFold: 0.0,
    larynxY: 0.0,
    velum: 0.6,
    jaw: 0.1,
    lipAp: 1.0,
    lipTension: 0.35,
    lipProtrude: 0.0,
    tongueTip: 5.0,
    tongueBody: 0.15,
    tongueFront: 0.0,
    tongueBack: 7.0,
    pharynxWidth: 1.0,
    tractLenCm: perf.tractLenCm,
  };
}

// ---------------------------------------------------------------------------------------------
// Airstream mechanisms
// ---------------------------------------------------------------------------------------------

/**
 * Egressive "piston" used by ejective percussion. Glottalic: seal folds + velum and drive the larynx
 * upward. Velaric (while humming): seal the tongue back and pump the tongue body upward instead.
 * Active from lt=tStart until the glottis/tongue seal is released at tRelease.
 */
function piston(tg, lt, c, tStart, tPeak, tRelease, peak) {
  // c.mechanism forces an airstream (Airflow Lab); otherwise humming -> velaric, else glottalic
  const mech = c.mechanism || (c.hum ? 'velaric' : 'glottalic');
  if (lt >= tRelease) {
    if (mech === 'glottalic') tg.larynxY = lerp(peak, 0.0, smoothstep(tRelease, tRelease + 0.06, lt));
    return;
  }
  const u = smoothstep(tStart, tPeak, lt);
  if (mech === 'velaric') {
    tg.tongueBack = -1.8;
    tg.tongueBody = lerp(-0.6, 1.0, u);
  } else if (mech === 'pulmonic') {
    tg.foldGap = 0.5;
    tg.velum = 0.0;
    tg.pLung = lerp(0.3, 1.3, u) * (c.breathScale ?? 1.0);
  } else {
    tg.foldGap = -0.28;
    tg.velum = 0.0;
    tg.larynxY = lerp(-0.85, peak, u);
    tg.pLung = Math.min(tg.pLung, 0.3);
  }
}

function pulmonicOut(tg, c, kPa) {
  if (c.hum) return; // Lungs are busy feeding the nasal hum
  tg.foldGap = 0.55;
  tg.velum = 0.0;
  tg.pLung = kPa * (c.breathScale ?? 1.0);
}

function pulmonicIn(tg, c, kPa) {
  tg.foldGap = 0.65;
  tg.velum = 0.0;
  tg.pLung = -Math.abs(kPa) * (c.breathScale ?? 1.0);
}

function openMouth(tg, lipMin, jawMin) {
  tg.lipAp = Math.max(tg.lipAp, lipMin);
  tg.jaw = Math.max(tg.jaw, jawMin);
}

// ---------------------------------------------------------------------------------------------
// Sound gesture library. lt = seconds relative to the release instant (negative = closure phase).
// ---------------------------------------------------------------------------------------------
export const SOUNDS = {
  kick: {
    id: 'kick',
    glyph: 'B',
    name: 'Kick',
    place: 'lips',
    pre: 0.034,
    len: (c) => 0.075 + 0.09 * c.decay,
    apply(lt, tg, c) {
      const peak = 0.75 + 0.3 * c.punch;
      piston(tg, lt, c, -0.034, -0.004, 0.028, peak);
      tg.lipTension = 0.48 + 0.32 * c.punch;
      tg.tongueTip = Math.max(tg.tongueTip, 5.5);
      if (lt < 0) {
        tg.lipAp = -2.2;
        tg.lipProtrude = 0.15;
      } else {
        tg.lipAp = lt < 0.014 ? 4.8 : lerp(4.8, 1.0, (lt - 0.014) / 0.06);
        tg.lipProtrude = 0.05;
      }
    },
  },

  snare: {
    id: 'snare',
    glyph: 'Pf',
    name: 'Spit Snare',
    place: 'lips',
    pre: 0.03,
    len: (c) => 0.07 + 0.13 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.snare.len(c);
      piston(tg, lt, c, -0.03, -0.003, 0.012, 0.95);
      tg.tongueTip = Math.max(tg.tongueTip, 5.5);
      if (lt < 0) {
        tg.lipAp = -2.6;
        tg.lipTension = 1.4;
      } else if (lt < L) {
        tg.lipAp = 0.42;
        tg.lipTension = 1.45;
        tg.lipProtrude = -0.25;
        if (lt >= 0.012) {
          pulmonicOut(tg, c, 1.05 + 0.7 * c.punch);
          if (c.hum) tg.tongueBack = 7.0;
        }
      } else {
        tg.lipAp = lerp(0.42, 1.2, smoothstep(L, L + 0.03, lt));
        tg.lipTension = 0.5;
      }
    },
  },

  hat: {
    id: 'hat',
    glyph: 't',
    name: 'Hi-Hat',
    place: 'tip',
    pre: 0.022,
    len: (c) => 0.026 + 0.035 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.hat.len(c);
      piston(tg, lt, c, -0.022, L * 0.9, L, 0.72 + 0.2 * c.punch);
      openMouth(tg, 3.2, 0.14);
      if (lt < 0) tg.tongueTip = -2.0;
      else if (lt < L) tg.tongueTip = 0.5;
      else tg.tongueTip = lerp(0.5, 5.0, smoothstep(L, L + 0.03, lt));
    },
  },

  openHat: {
    id: 'openHat',
    glyph: 'tss',
    name: 'Open Hat',
    place: 'tip',
    pre: 0.022,
    len: (c) => 0.16 + 0.26 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.openHat.len(c);
      piston(tg, lt, c, -0.022, 0.0, 0.016, 0.85);
      openMouth(tg, 3.4, 0.14);
      if (lt < 0) {
        tg.tongueTip = -2.0;
      } else if (lt < L) {
        tg.tongueTip = 0.6;
        if (lt >= 0.016) {
          pulmonicOut(tg, c, 0.8 + 0.5 * c.punch);
          if (c.hum) tg.tongueBack = 7.0;
        }
      } else {
        tg.tongueTip = lerp(0.6, 5.0, smoothstep(L, L + 0.04, lt));
      }
    },
  },

  inK: {
    id: 'inK',
    glyph: 'K<',
    name: 'Inward K',
    place: 'back',
    pre: 0.018,
    len: (c) => 0.07 + 0.12 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.inK.len(c);
      openMouth(tg, 4.2, 0.16);
      if (lt < 0) {
        tg.tongueBack = -1.6;
        pulmonicIn(tg, c, 0.6);
      } else if (lt < L) {
        tg.tongueBack = 0.5 + 0.3 * (lt / L);
        pulmonicIn(tg, c, 1.25 + 0.45 * c.punch);
      } else {
        tg.tongueBack = lerp(0.8, 7.0, smoothstep(L, L + 0.05, lt));
      }
    },
  },

  rim: {
    id: 'rim',
    glyph: 'Kch',
    name: 'Rimshot',
    place: 'back',
    pre: 0.024,
    len: (c) => 0.045 + 0.06 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.rim.len(c);
      openMouth(tg, 3.2, 0.15);
      if (c.hum) {
        // Velaric variant: tip seal over a tongue-pump pocket, released into "ch"
        piston(tg, lt, c, -0.024, L * 0.8, L, 1.0);
        if (lt < 0) tg.tongueTip = -2.0;
        else tg.tongueTip = lt < L ? 0.55 : lerp(0.55, 5.0, smoothstep(L, L + 0.03, lt));
        tg.lipProtrude = 0.5;
        return;
      }
      piston(tg, lt, c, -0.024, L * 0.85, L, 0.95);
      if (lt < 0) {
        tg.tongueBack = -2.0;
        tg.tongueTip = 4.5;
      } else if (lt < 0.012) {
        tg.tongueBack = 1.5;
        tg.tongueTip = 1.2;
      } else if (lt < L) {
        tg.tongueBack = 6.0;
        tg.tongueTip = 0.55;
        tg.lipProtrude = 0.5;
      } else {
        tg.tongueTip = lerp(0.55, 5.0, smoothstep(L, L + 0.03, lt));
      }
    },
  },

  click: {
    id: 'click',
    glyph: 'tk',
    name: 'Tongue Click',
    place: 'tip',
    pre: 0.05,
    len: () => 0.03,
    apply(lt, tg) {
      openMouth(tg, 3.0, 0.12);
      if (lt < 0) {
        tg.tongueBack = -1.8;
        tg.tongueTip = -1.8;
        tg.tongueBody = lerp(0.9, -0.75, smoothstep(-0.038, -0.004, lt));
      } else if (lt < 0.02) {
        tg.tongueTip = 6.0;
        tg.tongueBack = -1.8;
        tg.tongueBody = -0.6;
      } else {
        tg.tongueBack = lerp(-1.8, 7.0, smoothstep(0.02, 0.05, lt));
        tg.tongueBody = lerp(-0.6, 0.15, smoothstep(0.02, 0.06, lt));
      }
    },
  },

  lipRoll: {
    id: 'lipRoll',
    glyph: 'brr',
    name: 'Lip Roll',
    place: 'lips',
    pre: 0.0,
    len: (c) => 0.12 + 0.3 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.lipRoll.len(c);
      if (lt < 0 || lt > L + 0.03) return;
      tg.lipAp = lt < L ? -0.3 : lerp(-0.3, 1.0, (lt - L) / 0.03);
      tg.lipTension = c.midi ? solveLipTension(c.perf, midiToFreq(c.midi)) : 0.3;
      tg.jaw = Math.min(tg.jaw, 0.06);
      tg.tongueTip = Math.max(tg.tongueTip, 6.0);
      tg.tongueBack = Math.max(tg.tongueBack, 7.0);
      if (lt < L) pulmonicOut(tg, c, 0.95 + 0.5 * c.punch);
    },
  },

  kick808: {
    id: 'kick808',
    glyph: 'Bm',
    name: '808 Kick',
    place: 'lips',
    pre: 0.034,
    len: (c) => 0.22 + 0.45 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.kick808.len(c);
      SOUNDS.kick.apply(Math.min(lt, 0.03), tg, c);
      if (lt >= 0.03 && lt < L) {
        const midi = c.midi ?? 33;
        applyVoiceLayer('hum', lt - 0.03, L - 0.03, tg, { ...c, midi, wah: 0.0 });
      }
    },
  },

  throat: {
    id: 'throat',
    glyph: 'Grr',
    name: 'Throat Bass',
    place: 'glottis',
    pre: 0.0,
    len: (c) => 0.25 + 0.35 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.throat.len(c);
      if (lt < 0) return;
      applyVoiceLayer('throat', lt, L, tg, { ...c, midi: c.midi ?? 38, grit: Math.max(0.55, c.grit) });
    },
  },

  inHat: {
    id: 'inHat',
    glyph: 's<',
    name: 'Inward Hat',
    place: 'tip',
    pre: 0.012,
    len: (c) => 0.06 + 0.1 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.inHat.len(c);
      openMouth(tg, 3.0, 0.14);
      if (lt < 0) {
        tg.tongueTip = 0.4;
      } else if (lt < L) {
        tg.tongueTip = 0.55;
        pulmonicIn(tg, c, 1.1 + 0.4 * c.punch);
      } else {
        tg.tongueTip = lerp(0.55, 5.0, smoothstep(L, L + 0.04, lt));
      }
    },
  },

  snort: {
    id: 'snort',
    glyph: 'n<',
    name: 'Nasal Snort',
    place: 'nose',
    pre: 0.012,
    len: (c) => 0.08 + 0.12 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.snort.len(c);
      if (lt > L + 0.04) return;
      tg.lipAp = -1.2;
      tg.tongueBack = -1.0;
      if (lt >= 0 && lt < L) {
        tg.velum = 1.0;
        tg.foldGap = 0.65;
        tg.pLung = -(1.5 + 0.4 * c.punch) * (c.breathScale ?? 1.0);
      } else {
        tg.velum = 0.7;
      }
    },
  },

  vox: {
    id: 'vox',
    glyph: 'Uh',
    name: 'Vocal Blip',
    place: 'glottis',
    pre: 0.0,
    len: (c) => 0.14 + 0.2 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.vox.len(c);
      if (lt < 0) return;
      applyVoiceLayer('vowel', lt, L, tg, { ...c, midi: c.midi ?? 50, wah: 0.55 });
    },
  },

  breath: {
    id: 'breath',
    glyph: 'hh',
    name: 'Breath Puff',
    place: 'glottis',
    pre: 0.0,
    len: () => 0.12,
    apply(lt, tg, c) {
      if (lt < 0 || lt > 0.14) return;
      openMouth(tg, 6.0, 0.2);
      tg.foldGap = 0.4;
      tg.velum = 0.0;
      tg.pLung = 1.15 * (1.0 - smoothstep(0.08, 0.14, lt)) * (c.breathScale ?? 1.0);
    },
  },

  throatKick: {
    id: 'throatKick',
    glyph: 'ʔB',
    name: 'Throat Kick',
    place: 'glottis',
    pre: 0.03,
    len: (c) => 0.07 + 0.08 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.throatKick.len(c);
      openMouth(tg, 3.0, 0.16);
      tg.velum = 0.0;
      if (lt < 0) {
        tg.foldGap = -0.3;
        tg.pLung = (1.3 + 0.5 * c.punch) * (c.breathScale ?? 1.0);
      } else if (lt < L) {
        tg.foldGap = 0.04;
        tg.falseFold = 0.4;
        tg.foldTension = solveFoldTension(c.perf, 62, 1.0);
        tg.pLung = lerp(1.3 + 0.5 * c.punch, 0.3, lt / L);
        tg.lipAp = 5.0;
        tg.tongueBody = -0.4;
      }
    },
  },

  zipper: {
    id: 'zipper',
    glyph: 'zz<',
    name: 'Zipper',
    place: 'lips',
    pre: 0.0,
    len: (c) => 0.2 + 0.2 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.zipper.len(c);
      if (lt < 0 || lt > L + 0.03) return;
      tg.lipAp = lt < L ? -0.2 : 1.0;
      tg.lipTension = lerp(0.35, 1.05, lt / L);
      tg.jaw = Math.min(tg.jaw, 0.06);
      tg.tongueBack = Math.max(tg.tongueBack, 7.0);
      if (lt < L) pulmonicIn(tg, c, 1.2 + 0.4 * c.punch);
    },
  },

  waterDrop: {
    id: 'waterDrop',
    glyph: 'blp',
    name: 'Water Drop',
    place: 'tip',
    pre: 0.05,
    len: () => 0.12,
    apply(lt, tg, c) {
      if (lt < 0.02) {
        SOUNDS.click.apply(lt, tg, c);
        tg.lipProtrude = 0.9;
        tg.lipAp = Math.max(tg.lipAp, 3.0);
        return;
      }
      if (lt > 0.14) return;
      const u = smoothstep(0.02, 0.1, lt);
      tg.tongueTip = 6.0;
      tg.tongueBack = lerp(-1.0, 7.0, u);
      tg.tongueBody = lerp(-0.6, 0.85, u);
      tg.lipProtrude = 0.9;
      tg.lipAp = lerp(3.0, 7.0, u);
      tg.jaw = 0.2;
    },
  },

  tongueRoll: {
    id: 'tongueRoll',
    glyph: 'rrr',
    name: 'Tongue Roll',
    place: 'tip',
    pre: 0.0,
    len: (c) => 0.2 + 0.4 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.tongueRoll.len(c);
      if (lt < 0 || lt > L) return;
      tg.tongueTip = 0.15 + 1.4 * (0.5 + 0.5 * Math.sin(lt * 2.0 * Math.PI * 26.0));
      openMouth(tg, 4.0, 0.15);
      tg.velum = 0.0;
      tg.foldGap = 0.06;
      tg.foldTension = solveFoldTension(c.perf, midiToFreq(c.midi ?? 45), 1.0);
      tg.pLung = 1.0 * (c.breathScale ?? 1.0);
    },
  },

  scratch: {
    id: 'scratch',
    glyph: 'wka',
    name: 'Vocal Scratch',
    place: 'glottis',
    pre: 0.0,
    len: (c) => 0.16 + 0.14 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.scratch.len(c);
      if (lt < 0 || lt > L) return;
      const s = Math.sin((Math.PI * lt) / L);
      applyVoiceLayer('vowel', lt, L, tg, { ...c, midi: (c.midi ?? 52) + 14 * s, wah: 0.15 + 0.7 * s, grit: 0.3 });
    },
  },

  siren: {
    id: 'siren',
    glyph: 'oOo',
    name: 'Siren',
    place: 'glottis',
    pre: 0.0,
    len: (c) => 0.6 + 0.6 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.siren.len(c);
      if (lt < 0 || lt > L) return;
      const tri = 1.0 - Math.abs((2.0 * lt) / L - 1.0);
      applyVoiceLayer('vowel', lt, L, tg, { ...c, midi: (c.midi ?? 50) + 22 * tri, wah: 0.1 + 0.3 * tri });
      tg.lipProtrude = 0.8;
    },
  },

  inBass: {
    id: 'inBass',
    glyph: 'Grr<',
    name: 'Inward Bass',
    place: 'glottis',
    pre: 0.0,
    len: (c) => 0.3 + 0.4 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.inBass.len(c);
      if (lt < 0 || lt > L) return;
      openMouth(tg, 3.0, 0.15);
      tg.velum = 0.0;
      tg.foldGap = 0.04;
      tg.falseFold = 0.7;
      tg.foldTension = solveFoldTension(c.perf, midiToFreq(c.midi ?? 34), 1.2);
      tg.tongueBody = -0.3;
      tg.pLung = -(1.2 + 0.3 * c.punch) * (c.breathScale ?? 1.0) * (1.0 - smoothstep(L - 0.04, L, lt));
    },
  },

  lipBuzz: {
    id: 'lipBuzz',
    glyph: 'bzz',
    name: 'Lip Buzz',
    place: 'lips',
    pre: 0.0,
    len: (c) => 0.15 + 0.3 * c.decay,
    apply(lt, tg, c) {
      const L = SOUNDS.lipBuzz.len(c);
      if (lt < 0 || lt > L) return;
      applyVoiceLayer('lip', lt, L, tg, { ...c, midi: c.midi ?? 43 });
    },
  },
};

export const SOUND_IDS = Object.keys(SOUNDS);

/**
 * Coaching metadata: phonetics, airstream mechanism, how-to steps, common mistakes, the words
 * beginners use for each sound, General-MIDI drum note and whether the mic classifier knows it.
 */
export const SOUND_INFO = {
  kick: {
    ipa: '[pʼ]', mechanism: 'Glottalic egressive (ejective)', place: 'Both lips',
    how: ['Close your lips firmly, like saying "B" silently.', 'Hold your breath at the throat so no lung air moves.', 'Push the voice box up quickly to squeeze the trapped air.', 'Let the lips pop open with a short, dry burst — no "uh" after it.'],
    mistakes: ['Saying "buh" with a vowel — keep it dry.', 'Using lung air: it sounds breathy, not punchy.', 'Lips too loose: the burst is weak. Press them, then release fast.'],
    words: ['b', 'boots', 'boot', 'boom', 'bu', 'kick'], gm: 36, detect: 'kick',
  },
  snare: {
    ipa: '[pʼf]', mechanism: 'Ejective burst + pulmonic friction', place: 'Lips (then lip–lip hiss)',
    how: ['Start exactly like the kick: lips sealed, air trapped.', 'Release the lips into a tight slit, not wide open.', 'Keep pushing air through the slit for a short "fff".', 'It should sound like "Pf" — a pop followed by a spit-hiss.'],
    mistakes: ['Opening the lips too wide — you lose the "f".', 'Hiss too long — keep it under a quarter of a second.', 'Forgetting the pop — the P gives it attack.'],
    words: ['pf', 'cats', 'cat', 'pff', 'snare', 'psh'], gm: 38, detect: 'snare',
  },
  hat: {
    ipa: '[tʼs]', mechanism: 'Glottalic egressive (ejective)', place: 'Tongue tip on the gum ridge',
    how: ['Put the tongue tip on the ridge behind your top teeth.', 'Seal the throat and squeeze the air with your voice box.', 'Flick the tip down just a little — leave a narrow slit.', 'You should hear a very short, crisp "ts".'],
    mistakes: ['Saying "tuh" — no vowel.', 'Hiss too long: that is an open hat.', 'Tip too far back: it sounds like "k".'],
    words: ['t', 'and', 'n', 'ts', 'tt', 'hat', 'tih'], gm: 42, detect: 'hat',
  },
  openHat: {
    ipa: '[tsː]', mechanism: 'Ejective release + pulmonic hiss', place: 'Tongue tip on the gum ridge',
    how: ['Start like a hi-hat with the tongue tip sealed.', 'Release into a narrow groove behind the teeth.', 'Keep blowing for a longer "tsss".'],
    mistakes: ['Too much lip opening — keep the teeth close.', 'Whistling — flatten the tongue groove a bit.'],
    words: ['tss', 'tsss', 'open', 'tsh'], gm: 46, detect: 'openHat',
  },
  inK: {
    ipa: '[k↓]', mechanism: 'Pulmonic ingressive (inward)', place: 'Back of the tongue near the soft palate',
    how: ['Open the mouth slightly and raise the back of the tongue.', 'Breathe IN sharply through a narrow gap at the back.', 'The rasp happens on the inhale — like a sharp "k" sucked in.'],
    mistakes: ['Breathing out instead of in.', 'Gap too wide: you only hear a gasp.', 'Making it with the throat (a cough) instead of the tongue.'],
    words: ['k', 'kah', 'ka', 'kk', 'cat<'], gm: 40, detect: 'inK',
  },
  rim: {
    ipa: '[kʼʧ]', mechanism: 'Glottalic egressive (ejective)', place: 'Tongue back, then tongue blade',
    how: ['Seal the back of the tongue like for "k".', 'Squeeze air with the voice box.', 'Release into a quick "ch" with rounded lips.'],
    mistakes: ['Voicing it like "gch".', 'Too slow — it should be one quick "kch".'],
    words: ['kch', 'rim', 'kh'], gm: 37, detect: 'rim',
  },
  click: {
    ipa: '[ǃ]', mechanism: 'Velaric ingressive (click)', place: 'Tongue tip and tongue back sealed together',
    how: ['Seal the tongue tip on the gum ridge AND the back of the tongue at the soft palate.', 'Drop the middle of the tongue to make a vacuum pocket.', 'Snap the tip off the ridge — a hollow "tock".'],
    mistakes: ['Only using the tip ("tsk") — drop the middle of the tongue.', 'Opening the back first: the vacuum leaks away.'],
    words: ['tk', 'click', 'tock', 'cluck'], gm: 76, detect: 'click',
  },
  lipRoll: {
    ipa: '[ʙ̥]', mechanism: 'Pulmonic egressive, lip vibration', place: 'Both lips, loosely together',
    how: ['Relax the lips and let them touch lightly.', 'Blow steadily so they flap — like a horse "brrr".', 'Tighter lips = higher, faster roll.'],
    mistakes: ['Lips pressed too hard — they cannot vibrate.', 'Not enough air: the roll stalls.'],
    words: ['brr', 'brrr', 'bbb', 'roll'], gm: 41, detect: 'lipRoll',
  },
  kick808: {
    ipa: '[pʼm̩]', mechanism: 'Ejective kick + nasal hum', place: 'Lips, then voice through the nose',
    how: ['Do a normal kick.', 'Immediately close the lips again and hum "mmm" through the nose.', 'Let the hum fall slightly in pitch for a classic 808 tail.'],
    mistakes: ['Leaving the lips open: you get "buh" not "Bmm".', 'Humming too high — keep it low and chesty.'],
    words: ['bm', 'bmm', '808', 'boom808'], gm: 35, detect: 'kick',
  },
  throat: {
    ipa: '[ʁ̞ ̰]', mechanism: 'Pulmonic voicing + false-fold rattle', place: 'Vocal folds and false folds',
    how: ['Hum low with an open mouth.', 'Squeeze the throat slightly so it rattles — like a growl.', 'Open and close the jaw for a "wub".'],
    mistakes: ['Pushing hard — it should not hurt. Stop if it does.', 'Growling from the mouth instead of the throat.'],
    words: ['grr', 'growl', 'wub', 'throat'], gm: 43, detect: 'throat',
  },
  inHat: {
    ipa: '[s↓]', mechanism: 'Pulmonic ingressive', place: 'Tongue tip behind the teeth',
    how: ['Make an "s" shape with the tongue.', 'Breathe IN sharply through the teeth.'],
    mistakes: ['Whistling — relax the tongue groove.'],
    words: ['s<', 'sss<', 'inhat'], gm: 44, detect: 'hat',
  },
  snort: {
    ipa: '[n̥↓]', mechanism: 'Pulmonic ingressive, nasal', place: 'Nose (soft palate lowered)',
    how: ['Close the lips and block the mouth with the back of the tongue.', 'Lower the soft palate and sniff sharply in through the nose.'],
    mistakes: ['Sniffing through the mouth.', 'Too long — keep it a short snort.'],
    words: ['n<', 'snort', 'sniff'], gm: 39, detect: 'inK',
  },
  vox: {
    ipa: '[ʌ]', mechanism: 'Pulmonic voicing', place: 'Vocal folds, open mouth',
    how: ['Say a short "uh" with a relaxed open mouth.'], mistakes: ['Too breathy — bring the folds together.'],
    words: ['uh', 'ah', 'vox'], gm: 56, detect: 'vox',
  },
  breath: {
    ipa: '[h]', mechanism: 'Pulmonic egressive', place: 'Open throat',
    how: ['Breathe out a quick "hh" with an open mouth.'], mistakes: ['Voicing it — keep it whispered.'],
    words: ['hh', 'h', 'huff'], gm: 54, detect: 'openHat',
  },
  throatKick: {
    ipa: '[ʔ]', mechanism: 'Pulmonic, glottal-stop release', place: 'Vocal folds',
    how: ['Close the throat like the stop in "uh-oh".', 'Build lung pressure under it.', 'Release suddenly into a very short low "uh".'],
    mistakes: ['Coughing — it should be a clean, short pop.'],
    words: ['throatkick', 'gk', 'ʔ'], gm: 47, detect: 'kick',
  },
  zipper: {
    ipa: '[ʙ↓]', mechanism: 'Pulmonic ingressive lip vibration', place: 'Both lips',
    how: ['Lightly close the lips.', 'Breathe IN through them so they buzz.', 'Tighten the lips as you go for a rising "zip".'],
    mistakes: ['Pressing the lips — they must vibrate.'],
    words: ['zip', 'zipper', 'zz<'], gm: 75, detect: 'lipRoll',
  },
  waterDrop: {
    ipa: '[ǃ͡w]', mechanism: 'Velaric click + cavity sweep', place: 'Tongue, rounded lips',
    how: ['Round the lips like "oo".', 'Do a tongue click.', 'Quickly lift the tongue body after the click — "bloop".'],
    mistakes: ['Lips too spread — keep them rounded.'],
    words: ['blp', 'bloop', 'drop', 'water'], gm: 77, detect: 'click',
  },
  tongueRoll: {
    ipa: '[r]', mechanism: 'Pulmonic voiced trill', place: 'Tongue tip on the gum ridge',
    how: ['Relax the tongue tip against the ridge.', 'Blow voiced air so the tip flutters — a rolled "rrr".'],
    mistakes: ['Tip too stiff: it cannot flutter.'],
    words: ['rrr', 'rr', 'roll-r'], gm: 45, detect: 'throat',
  },
  scratch: {
    ipa: '[wɪkə]', mechanism: 'Pulmonic voicing with fast pitch & mouth sweeps', place: 'Vocal folds + lips',
    how: ['Say "wicka" with a quick up–down pitch slide.', 'Round then spread the lips fast.'],
    mistakes: ['Too slow — it should be a flick.'],
    words: ['wka', 'wicka', 'scratch'], gm: 69, detect: 'vox',
  },
  siren: {
    ipa: '[uː↗↘]', mechanism: 'Pulmonic voicing', place: 'Vocal folds, rounded lips',
    how: ['Hum "ooo" with rounded lips.', 'Slide the pitch up and back down smoothly.'],
    mistakes: ['Strain at the top — keep it light.'],
    words: ['ooo', 'siren', 'woo'], gm: 71, detect: 'vox',
  },
  inBass: {
    ipa: '[ʁ̞↓]', mechanism: 'Pulmonic ingressive voicing + false folds', place: 'Vocal & false folds',
    how: ['Breathe IN while growling low.', 'Keep it short and gentle.'],
    mistakes: ['Long inward growls can dry the throat — keep them short.'],
    words: ['grr<', 'inbass'], gm: 48, detect: 'throat',
  },
  lipBuzz: {
    ipa: '[ʙ̥ (pitched)]', mechanism: 'Pulmonic lip vibration', place: 'Both lips, tense',
    how: ['Purse the lips with medium tension.', 'Blow so they buzz at a steady pitch — like a trumpet without the trumpet.'],
    mistakes: ['Too loose: it rolls instead of buzzing.'],
    words: ['bzz', 'buzz'], gm: 50, detect: 'lipRoll',
  },
};

/** General-MIDI drum note -> sound (falls back to nearest family) */
export function gmToSound(note) {
  for (const [id, info] of Object.entries(SOUND_INFO)) if (info.gm === note) return id;
  if (note <= 36) return 'kick';
  if (note === 37) return 'rim';
  if (note <= 40) return 'snare';
  if ([42, 44, 51, 53, 54, 59, 70, 82].includes(note)) return 'hat';
  if ([46, 49, 52, 55, 57].includes(note)) return 'openHat';
  if (note >= 41 && note <= 50) return 'kick808';
  if (note >= 60 && note <= 68) return 'click';
  if (note >= 73 && note <= 81) return 'click';
  return 'hat';
}

/** Word / symbol -> sound for text-to-beat */
export const WORD_TO_SOUND = (() => {
  const m = new Map();
  for (const [id, info] of Object.entries(SOUND_INFO)) for (const w of info.words) m.set(w.toLowerCase(), id);
  m.set('boots', 'kick');
  m.set('and', 'hat');
  m.set('cats', 'snare');
  return m;
})();

/**
 * Sustained voiced layers (hum / lip-buzz bass / throat growl / open vowel). lt = seconds since
 * note-on, len = note length (Infinity while a key is held). c.midi may be fractional (glides).
 */
export function applyVoiceLayer(mode, lt, len, tg, c) {
  if (lt < 0) return false;
  const att = smoothstep(0.0, 0.02, lt);
  const rel = Number.isFinite(len) ? 1.0 - smoothstep(len - 0.035, len, lt) : 1.0;
  const env = att * rel;
  if (env <= 0.0) return false;
  const perf = c.perf;
  const f = midiToFreq(c.midi ?? 36);
  const wah = clamp(c.wah ?? 0.0, 0, 1);
  const grit = clamp(c.grit ?? 0.0, 0, 1);
  const breath = c.breath ?? 0.9;

  switch (mode) {
    case 'lip': {
      tg.lipAp = -0.25;
      tg.lipTension = solveLipTension(perf, f);
      tg.lipProtrude = lerp(-0.2, 0.8, wah);
      tg.jaw = 0.05;
      tg.tongueTip = Math.max(tg.tongueTip, 6.0);
      tg.tongueBack = Math.max(tg.tongueBack, 7.0);
      tg.tongueBody = lerp(0.5, -0.5, wah);
      tg.velum = 0.0;
      tg.foldGap = grit > 0.5 ? 0.06 : 0.5;
      if (grit > 0.5) tg.foldTension = solveFoldTension(perf, f * 2.0, breath);
      tg.pLung = lerp(0.15, breath + 0.15 + 0.4 * (c.punch ?? 0.5), env);
      break;
    }
    case 'throat': {
      tg.foldGap = 0.035;
      tg.foldTension = solveFoldTension(perf, f, breath);
      tg.falseFold = clamp(0.45 + 0.5 * grit, 0, 1);
      tg.velum = 0.0;
      tg.lipAp = lerp(3.0, 13.0, wah);
      tg.lipProtrude = lerp(0.7, -0.2, wah);
      tg.jaw = lerp(0.12, 0.55, wah);
      tg.tongueBody = lerp(0.2, -0.7, wah);
      tg.tongueFront = lerp(-0.7, 0.1, wah);
      tg.tongueTip = Math.max(tg.tongueTip, 7.0);
      tg.tongueBack = Math.max(tg.tongueBack, 9.0);
      tg.larynxY = lerp(-0.6, -0.2, wah);
      tg.pLung = lerp(0.15, breath + 0.25, env);
      break;
    }
    case 'vowel': {
      tg.foldGap = 0.05;
      tg.foldTension = solveFoldTension(perf, f, breath);
      tg.falseFold = 0.35 * grit;
      tg.velum = 0.05;
      tg.lipAp = lerp(4.0, 14.0, wah);
      tg.lipProtrude = lerp(0.6, -0.3, wah);
      tg.jaw = lerp(0.15, 0.6, wah);
      tg.tongueBody = lerp(0.4, -0.6, wah);
      tg.tongueFront = lerp(-0.4, 0.5, wah);
      tg.tongueTip = Math.max(tg.tongueTip, 7.0);
      tg.tongueBack = Math.max(tg.tongueBack, 9.0);
      tg.pLung = lerp(0.15, breath + 0.1, env);
      break;
    }
    case 'hum':
    default: {
      tg.foldGap = 0.05;
      tg.foldTension = solveFoldTension(perf, f, breath);
      tg.falseFold = 0.5 * grit;
      tg.velum = 1.0;
      if (wah < 0.06) {
        tg.lipAp = -1.0;
        tg.jaw = Math.min(tg.jaw, 0.06);
      } else {
        tg.lipAp = lerp(0.6, 10.0, wah);
        tg.jaw = lerp(0.06, 0.4, wah);
        tg.tongueBody = lerp(0.5, -0.6, wah);
      }
      tg.pLung = lerp(0.15, breath, env);
      break;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Score helpers & patterns
// ---------------------------------------------------------------------------------------------
export const TOKEN_TO_SOUND = {
  B: 'kick',
  Pf: 'snare',
  t: 'hat',
  ts: 'openHat',
  K: 'inK',
  Kch: 'rim',
  tk: 'click',
  brr: 'lipRoll',
  Bm: 'kick808',
  G: 'throat',
  's<': 'inHat',
  'n<': 'snort',
  uh: 'vox',
  hh: 'breath',
  'ʔB': 'throatKick',
  'zz<': 'zipper',
  blp: 'waterDrop',
  rrr: 'tongueRoll',
  wka: 'scratch',
  oOo: 'siren',
  'Grr<': 'inBass',
  bzz: 'lipBuzz',
};

/** Parses 'B . t . Pf . t:t .' into [{step, sound}] (':' splits one 16th into equal sub-hits) */
function parseBar(str, barIndex) {
  const tokens = str.trim().split(/\s+/);
  const events = [];
  tokens.forEach((tok, i) => {
    if (tok === '.' || tok === '-') return;
    const parts = tok.split(':');
    parts.forEach((p, j) => {
      const sound = TOKEN_TO_SOUND[p];
      if (!sound) return;
      events.push({ step: barIndex * 16 + i + j / parts.length, sound });
    });
  });
  return events;
}

/**
 * Builds a playable score. Accepts any mix of:
 *  - bars: ['B . t . Pf ...'] (16 steps each)
 *  - stepEvents: [{step, sound, opts}]          (16th-note grid)
 *  - timedEvents: [{time, sound, opts}]          (seconds)
 *  - voice: [[step, lenSteps, midi, {mode, glide, wob}]]
 *  - timedNotes: [{start, len, midi, mode, glide, wob}] (seconds)
 * plus bpm, swing, totalSteps or cycleSeconds, performer, punch, decay, grit, breath, voiceMode.
 */
export function makePattern(def) {
  const bpm = def.bpm || 100;
  const stepDur = 60.0 / bpm / 4.0;
  const swing = def.swing || 0.0;
  const stepTime = (st) => {
    const whole = Math.floor(st);
    const frac = st - whole;
    const sw = whole % 2 === 1 ? swing : 0.0;
    return (whole + sw + frac) * stepDur;
  };

  const events = [];
  (def.bars || []).forEach((bar, bi) => events.push(...parseBar(bar, bi)));
  for (const e of def.stepEvents || []) events.push({ ...e });
  for (const ev of events) ev.time = stepTime(ev.step);
  for (const e of def.timedEvents || []) events.push({ ...e });
  events.sort((a, b) => a.time - b.time);

  const totalSteps = def.totalSteps ?? (def.bars ? def.bars.length * 16 : 16);
  const cycle = Math.max(0.05, def.cycleSeconds ?? totalSteps * stepDur);

  const notes = (def.voice || []).map(([step, lenSteps, midi, opts = {}]) => ({
    start: stepTime(step),
    len: lenSteps * stepDur,
    midi,
    mode: opts.mode || def.voiceMode || 'hum',
    glide: opts.glide || 0.0,
    wob: opts.wob || 0.0,
  }));
  for (const n of def.timedNotes || []) {
    notes.push({ glide: 0, wob: 0, mode: def.voiceMode || 'hum', ...n });
  }
  notes.sort((a, b) => a.start - b.start);
  for (let i = 0; i < notes.length; i++) notes[i].prevMidi = i > 0 ? notes[i - 1].midi : notes[i].midi;

  return {
    ...def,
    bpm,
    cycleDuration: cycle,
    stepDur,
    totalSteps,
    stepTime,
    events,
    notes,
    evaluate(timeSec, ctx = {}) {
      const perf = ctx.perf || PERFORMERS[def.performer] || PERFORMERS.tenor;
      const t = def.noWrap ? timeSec : ((timeSec % cycle) + cycle) % cycle;
      const tg = readyPosture(perf);
      const c = {
        perf,
        punch: ctx.punch ?? def.punch ?? 0.6,
        decay: ctx.decay ?? def.decay ?? 0.4,
        grit: ctx.grit ?? def.grit ?? 0.0,
        wah: ctx.wah ?? 0.0,
        breath: ctx.breath ?? def.breath ?? 0.9,
        breathScale: ctx.breathScale ?? 1.0,
        mechanism: ctx.mechanism,
        hum: false,
      };
      const octShift = (ctx.octaveShift || 0) * 12;

      let voiceMidi = null;
      let voiceMode = null;
      for (const n of notes) {
        let lt = t - n.start;
        if (!def.noWrap && lt < -cycle * 0.5) lt += cycle;
        if (lt < 0 || lt > n.len) continue;
        const mode = ctx.voiceModeOverride || n.mode;
        let midi = n.midi + octShift;
        if (n.glide > 0) midi = n.midi + octShift + (n.prevMidi - n.midi) * Math.exp(-lt / n.glide);
        let wah = c.wah;
        if (n.wob > 0) wah = clamp(0.5 - 0.5 * Math.cos(lt * n.wob * 2.0 * Math.PI), 0, 1);
        else if (mode === 'throat' || mode === 'vowel') wah = Math.max(wah, 0.45);
        applyVoiceLayer(mode, lt, n.len, tg, { ...c, midi, wah });
        voiceMidi = n.midi + octShift;
        voiceMode = mode;
      }
      c.hum = voiceMode === 'hum';

      let lastSound = null;
      let activeSound = null;
      for (const ev of events) {
        const def2 = SOUNDS[ev.sound];
        if (!def2) continue;
        const cEv = { ...c, ...(ev.opts || {}) };
        if (ev.sound === 'kick808' && cEv.midi == null) cEv.midi = voiceMidi ?? 33;
        const L = def2.len(cEv);
        let lt = t - ev.time;
        if (!def.noWrap) {
          if (lt > cycle * 0.5) lt -= cycle;
          else if (lt < -cycle * 0.5) lt += cycle;
        }
        if (lt < -def2.pre - 0.002 || lt > L + 0.07) continue;
        def2.apply(lt, tg, cEv);
        activeSound = { id: ev.sound, lt };
        if (lt >= 0 && lt < L) lastSound = ev.sound;
      }

      return { targets: tg, voiceMidi, voiceMode, humActive: c.hum, lastSound, activeSound, loopTime: t };
    },
  };
}

/** Registers a user-designed keyframed gesture as a playable sound */
export function registerCustomSound(spec) {
  const keys = [...spec.keys].sort((a, b) => a.t - b.t);
  if (keys.length === 0) return null;
  const t0 = keys[0].t / 1000;
  const t1 = keys[keys.length - 1].t / 1000;
  const id = spec.id;
  SOUNDS[id] = {
    id,
    glyph: spec.glyph || '★',
    name: spec.name || 'Custom',
    place: spec.place || 'lips',
    custom: true,
    spec,
    pre: Math.max(0, -t0),
    len: () => Math.max(0.01, t1),
    apply(lt, tg) {
      if (lt < t0 - 0.002 || lt > t1 + 0.002) return;
      const ms = lt * 1000;
      let i = 0;
      while (i < keys.length - 2 && ms > keys[i + 1].t) i++;
      const a = keys[i];
      const b = keys[Math.min(i + 1, keys.length - 1)];
      const u = b.t > a.t ? smoothstep(a.t, b.t, ms) : 1;
      for (const k of DOF_KEYS) {
        const va = a.values[k];
        const vb = b.values[k];
        if (va == null && vb == null) continue;
        tg[k] = va == null ? vb : vb == null ? va : va + (vb - va) * u;
      }
    },
  };
  if (!SOUND_INFO[id]) {
    SOUND_INFO[id] = {
      ipa: '—', mechanism: 'Custom gesture', place: 'Designed in BootsNCats',
      how: ['Designed with the Sound Designer.'], mistakes: [], words: [spec.glyph || id], gm: spec.gm ?? 60, detect: null,
    };
  }
  return SOUNDS[id];
}

export const PATTERN_PRESETS = [
  makePattern({
    id: 'boom_bap',
    commonName: 'Boom-Bap Basics',
    subtitle: 'Kick · Hi-hat · Spit snare',
    plateNumber: 'PLATE I',
    badgeColor: '#9E5431',
    glyph: 'B t',
    performer: 'tenor',
    bpm: 90,
    swing: 0.14,
    punch: 0.7,
    decay: 0.35,
    bars: [
      'B . t . Pf . t . B . B t Pf . t t',
      'B . t . Pf . t B . B t . Pf . ts .',
    ],
  }),
  makePattern({
    id: 'inward_k',
    commonName: 'Inward K Groove',
    subtitle: 'Breathe in on the snare',
    plateNumber: 'PLATE II',
    badgeColor: '#2E6B7E',
    glyph: 'K<',
    performer: 'baritone',
    bpm: 102,
    swing: 0.06,
    punch: 0.65,
    decay: 0.45,
    bars: [
      'B . t . K . t . B . B . K . t .',
      'B . t . K . t B . t B . K . tk tk',
    ],
  }),
  makePattern({
    id: 'trap_808',
    commonName: 'Trap Hats & 808',
    subtitle: 'Humming bass under rolls',
    plateNumber: 'PLATE III',
    badgeColor: '#7A3E8E',
    glyph: '808',
    performer: 'baritone',
    bpm: 140,
    punch: 0.75,
    decay: 0.25,
    breath: 0.95,
    voiceMode: 'hum',
    bars: [
      'B . t . t . t B Pf . t . t:t:t t t .',
      'B . t . t B t . Pf . t:t t:t:t:t t . t t',
    ],
    voice: [
      [0, 6.6, 33],
      [7, 8.6, 36, { glide: 0.06 }],
      [16, 4.6, 31],
      [21, 5.6, 33, { glide: 0.05 }],
      [27, 4.6, 38, { glide: 0.08 }],
    ],
  }),
  makePattern({
    id: 'lip_roll',
    commonName: 'Lip-Roll Bass',
    subtitle: 'Pitched lip flutter riff',
    plateNumber: 'PLATE IV',
    badgeColor: '#B8462E',
    glyph: 'brr',
    performer: 'tenor',
    bpm: 96,
    punch: 0.6,
    decay: 0.4,
    breath: 1.0,
    voiceMode: 'lip',
    bars: [
      'B . . . K . . . B . . . K . . tk',
      'B . . . K . . . B . B . K . tk tk',
    ],
    voice: [
      [1, 2.6, 34],
      [5, 2.6, 36],
      [9, 2.6, 31],
      [13, 1.8, 33],
      [17, 2.6, 34],
      [21, 2.6, 38],
      [25, 0.8, 36],
    ],
  }),
  makePattern({
    id: 'dnb_clicks',
    commonName: 'Liquid DnB Clicks',
    subtitle: 'Fast breaks & tongue clicks',
    plateNumber: 'PLATE V',
    badgeColor: '#3F7F4A',
    glyph: 'tk',
    performer: 'alto',
    bpm: 172,
    punch: 0.6,
    decay: 0.3,
    bars: [
      'B . t B . t Pf . t B . t Pf . tk tk',
      'B . tk B . tk Pf . t B . B Pf . ts .',
    ],
  }),
  makePattern({
    id: 'throat_wobble',
    commonName: 'Throat Wobble',
    subtitle: 'Growling wub-wub bass',
    plateNumber: 'PLATE VI',
    badgeColor: '#5C4A2E',
    glyph: 'wub',
    performer: 'baritone',
    bpm: 140,
    punch: 0.7,
    decay: 0.3,
    grit: 0.75,
    breath: 1.05,
    voiceMode: 'throat',
    bars: [
      'B . . . . . . . Pf . . . . . . .',
      'B . . B . . . . Pf . . . . . t t',
    ],
    voice: [
      [1, 6.8, 31, { wob: 4.67 }],
      [9, 6.8, 31, { wob: 9.33 }],
      [17, 1.8, 34, { wob: 4.67 }],
      [20, 3.8, 34, { wob: 2.33 }],
      [25, 5.0, 29, { wob: 4.67 }],
    ],
  }),
  makePattern({
    id: 'beatpad',
    commonName: 'BeatPad',
    subtitle: 'Playable beatbox simulation',
    plateNumber: 'PLATE VII',
    badgeColor: '#1C6886',
    glyph: '▦',
    performer: 'tenor',
    isBeatPad: true,
    autoPlayOnSelect: false,
    bpm: 98,
    swing: 0.1,
    punch: 0.7,
    decay: 0.35,
    voiceMode: 'hum',
    bars: [
      'B . t . Pf . t . B . B t Pf . t t',
      'B . t . Pf . t B . B t . Pf . ts .',
    ],
    voice: [
      [0, 5.6, 36],
      [8, 3.6, 36],
      [12, 3.6, 39, { glide: 0.05 }],
      [16, 5.6, 34],
      [24, 7.6, 31, { glide: 0.07 }],
    ],
  }),
];
