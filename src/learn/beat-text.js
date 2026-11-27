/**
 * @fileoverview Type-to-beat: turns "boots and cats and" (or beatbox notation "B t Pf t") into a
 * playable score.
 *
 * Syntax
 *  - Words / symbols: boots, and, cats, B, t, Pf, K, tss, tk, brr, Bm, ... (see SOUND_INFO words)
 *  - Rests: . or _ or -
 *  - Two sounds in one slot: t:t (split evenly)
 *  - Hum note: C2, D#2, Bb1 ... (alone or joined: B+C2); ~ holds the previous hum note
 *  - Repeats: (B t Pf t)x2  or  [boots and cats and]*4
 *  - | bar lines are ignored (just for reading)
 */

import { WORD_TO_SOUND, TOKEN_TO_SOUND, SOUNDS, makePattern } from '../driver/beatbox-patterns.js';

const NOTE_RE = /^([A-Ga-g])([#b]?)(-?\d)$/;
const NOTE_BASE = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

function noteToMidi(tok) {
  const m = NOTE_RE.exec(tok);
  if (!m) return null;
  let v = NOTE_BASE[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  v += (parseInt(m[3], 10) + 1) * 12;
  return v;
}

export function lookupSound(raw) {
  if (!raw) return null;
  if (TOKEN_TO_SOUND[raw]) return TOKEN_TO_SOUND[raw];
  const lower = raw.toLowerCase();
  const clean = lower.replace(/[!?,;"'`]+/g, '');
  if (WORD_TO_SOUND.has(clean)) return WORD_TO_SOUND.get(clean);
  if (SOUNDS[raw]) return raw;
  if (clean.endsWith('s') && WORD_TO_SOUND.has(clean.slice(0, -1))) return WORD_TO_SOUND.get(clean.slice(0, -1));
  return null;
}

function expandRepeats(text) {
  let out = text;
  for (let guard = 0; guard < 8; guard++) {
    const next = out.replace(/[([]([^()[\]]*)[)\]]\s*[x×*](\d+)/gi, (_, body, n) => ` ${Array(Math.min(32, parseInt(n, 10))).fill(body).join(' ')} `);
    if (next === out) break;
    out = next;
  }
  return out.replace(/[()[\]]/g, ' ');
}

/**
 * @returns {{pattern, tokens:[{text, sounds:[], midi, rest, unknown, step}], unknown:string[], totalSteps}}
 */
export function parseBeatText(text, { bpm = 90, grid = 8, swing = 0.0, performer = 'tenor', voiceMode = 'hum' } = {}) {
  const stepsPerToken = grid === 16 ? 1 : 2;
  const expanded = expandRepeats(text || '');
  const raw = expanded
    .split(/\s+/)
    .flatMap((t) => (/^[a-z]+(-[a-z]+)+$/i.test(t) ? t.split('-') : [t]))
    .filter((t) => t && t !== '|');

  const tokens = [];
  const stepEvents = [];
  const voice = [];
  const unknown = [];
  let step = 0;
  let lastNote = null;

  for (const tok of raw) {
    const entry = { text: tok, sounds: [], midi: null, rest: false, unknown: false, step };
    if (tok === '.' || tok === '_' || tok === '-') {
      entry.rest = true;
      lastNote = null;
    } else if (tok === '~') {
      if (lastNote) lastNote[1] += stepsPerToken;
      entry.rest = !lastNote;
    } else {
      const parts = tok.split('+');
      for (const part of parts) {
        const midi = noteToMidi(part);
        if (midi !== null) {
          entry.midi = midi;
          lastNote = [step, stepsPerToken * 0.92, midi, { mode: voiceMode }];
          voice.push(lastNote);
          continue;
        }
        const subs = part.split(':');
        subs.forEach((sub, j) => {
          const s = lookupSound(sub);
          if (s) {
            entry.sounds.push(s);
            stepEvents.push({ step: step + (j * stepsPerToken) / subs.length, sound: s });
          } else if (sub) {
            entry.unknown = true;
            unknown.push(sub);
          }
        });
      }
      if (entry.midi === null && parts.every((pp) => noteToMidi(pp) === null)) lastNote = null;
    }
    tokens.push(entry);
    step += stepsPerToken;
  }
  // Holds (~) extend notes to the full slot
  for (const v of voice) v[1] = Math.max(v[1], stepsPerToken * 0.92);

  const totalSteps = Math.max(stepsPerToken, step);
  const pattern = makePattern({
    commonName: 'Typed Beat',
    performer,
    bpm,
    swing,
    stepEvents,
    voice,
    voiceMode,
    totalSteps,
    punch: 0.7,
    decay: 0.35,
  });
  return { pattern, tokens, unknown, totalSteps, stepsPerToken };
}
