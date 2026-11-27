/**
 * @fileoverview Mic-verified practice engines shared by Coach cards, Lessons and Copy-Me.
 *  - listenForSound: "make this sound N times"
 *  - listenHumBeat / listenAny: hum + percussion, freestyle
 *  - CopyMe: count-in -> BootsNCats plays the target -> count-in -> you play it back -> score + tips
 */

import { SOUND_INFO, SOUNDS, makePattern } from '../driver/beatbox-patterns.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function listenForSound(mic, sound, { count = 3, seconds = 10, onProgress } = {}) {
  const ok = await mic.acquire('check');
  if (!ok) return { ok: false, error: mic.error?.message || 'Microphone unavailable' };
  const target = SOUND_INFO[sound]?.detect || null;
  const heard = [];
  let matched = 0;
  return new Promise((resolve) => {
    const done = (extra = {}) => {
      unsub();
      clearTimeout(timer);
      mic.release('check');
      resolve({ ok: matched >= count, matched, count, heard, target, ...extra });
    };
    const unsub = mic.subscribe((type, data) => {
      if (type !== 'hit') return;
      heard.push(data.sound);
      if (!target || data.sound === target) matched++;
      if (onProgress) onProgress({ matched, count, last: data });
      if (matched >= count) done();
    });
    const timer = setTimeout(() => done({ timedOut: true }), seconds * 1000);
  });
}

export async function listenHumBeat(mic, { hits = 4, seconds = 8, onProgress } = {}) {
  const ok = await mic.acquire('check');
  if (!ok) return { ok: false, error: mic.error?.message || 'Microphone unavailable' };
  let n = 0;
  let voicedMs = 0;
  let lastVoice = null;
  return new Promise((resolve) => {
    const unsub = mic.subscribe((type, d) => {
      if (type === 'hit') n++;
      if (type === 'voice') {
        if (d.on && lastVoice !== null) voicedMs += Math.max(0, Math.min(0.05, d.time - lastVoice)) * 1000;
        lastVoice = d.on ? d.time : null;
      }
      if (onProgress) onProgress({ hits: n, voicedMs });
    });
    setTimeout(() => {
      unsub();
      mic.release('check');
      resolve({ ok: n >= hits && voicedMs > 1500, hits: n, voicedMs });
    }, seconds * 1000);
  });
}

export async function listenAny(mic, { hits = 12, seconds = 8, onProgress } = {}) {
  const ok = await mic.acquire('check');
  if (!ok) return { ok: false, error: mic.error?.message || 'Microphone unavailable' };
  let n = 0;
  const kinds = new Set();
  return new Promise((resolve) => {
    const unsub = mic.subscribe((type, d) => {
      if (type !== 'hit') return;
      n++;
      kinds.add(d.sound);
      if (onProgress) onProgress({ hits: n, last: d });
    });
    setTimeout(() => {
      unsub();
      mic.release('check');
      resolve({ ok: n >= hits, hits: n, kinds: [...kinds] });
    }, seconds * 1000);
  });
}

/**
 * Copy-Me practice round. `pattern` must be a makePattern score (one cycle is played).
 * Callbacks: onPhase(name, info), onFrame(phase, u) for spectrogram drawing.
 */
export class CopyMe {
  constructor({ model, audio, mic }) {
    this.model = model;
    this.audio = audio;
    this.mic = mic;
    this.running = false;
    this.abort = false;
  }

  stop() {
    this.abort = true;
  }

  async run(source, { onPhase, onFrame, countIn = 4 } = {}) {
    if (this.running) return null;
    this.running = true;
    this.abort = false;
    const { model, audio, mic } = this;
    try {
      await audio.unlock();
      const beat = 60 / source.bpm;
      const target = makePattern({
        commonName: 'Copy-Me target',
        performer: source.performer,
        bpm: source.bpm,
        timedEvents: source.events.map((e) => ({ time: e.time, sound: e.sound, opts: e.opts })),
        timedNotes: source.notes.map((n) => ({ start: n.start, len: n.len, midi: n.midi, mode: n.mode, glide: n.glide, wob: n.wob })),
        cycleSeconds: source.cycleDuration,
        noWrap: true,
        punch: source.punch,
        decay: source.decay,
      });
      const dur = source.cycleDuration;

      // --- Listen phase
      if (onPhase) onPhase('listen', { dur });
      const t0 = audio.now() + 0.15;
      for (let i = 0; i < countIn; i++) audio.click(t0 + i * beat, i === 0);
      const lead = countIn * beat;
      model.playScore(target, { loop: false });
      model.scoreTime = -(lead + 0.15 - audio.outputLatency);
      const listenEnd = t0 + lead + dur;
      while (audio.now() < listenEnd + 0.1) {
        if (this.abort) throw new Error('stopped');
        const u = (audio.now() - (t0 + lead)) / dur;
        if (u >= 0 && onFrame) onFrame('listen', u);
        await sleep(16);
      }
      model.stopScore();

      // --- Your turn
      const ok = await mic.acquire('copyme');
      if (!ok) throw new Error(mic.error?.message || 'Microphone unavailable');
      audio.setModelMuted(true);
      const hits = [];
      const unsub = mic.subscribe((type, d) => {
        if (type === 'hit') hits.push(d);
      });
      if (onPhase) onPhase('countin', { beat });
      const t1 = audio.now() + 0.2;
      for (let i = 0; i < countIn; i++) audio.click(t1 + i * beat, i === 0);
      const start = t1 + lead;
      if (onPhase) onPhase('perform', { dur, start });
      while (audio.now() < start + dur + 0.35) {
        if (this.abort) {
          unsub();
          throw new Error('stopped');
        }
        const u = (audio.now() - start) / dur;
        if (u >= 0 && u <= 1 && onFrame) onFrame('perform', u);
        await sleep(16);
      }
      unsub();
      mic.release('copyme');
      audio.setModelMuted(false);

      const mine = hits
        .map((hh) => ({ time: hh.time - start, sound: hh.sound, conf: hh.conf }))
        .filter((hh) => hh.time > -0.25 && hh.time < dur + 0.3);
      const result = scoreAttempt(target.events.map((e) => ({ time: e.time, sound: e.sound })), mine, dur);
      if (onPhase) onPhase('result', result);
      return result;
    } catch (err) {
      if (onPhase) onPhase('error', { message: err.message });
      return null;
    } finally {
      mic.release('copyme');
      audio.setModelMuted(false);
      if (this.model.scorePattern && this.model.scorePattern.commonName === 'Copy-Me target') this.model.stopScore();
      this.running = false;
    }
  }
}

/** Align attempt hits to target events and grade timing + sound choice */
export function scoreAttempt(targetEvents, mine, dur) {
  const used = new Set();
  const pairs = [];
  for (const te of targetEvents) {
    let best = -1;
    let bestD = 0.16;
    mine.forEach((m, i) => {
      if (used.has(i)) return;
      const d = Math.abs(m.time - te.time);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best >= 0) {
      used.add(best);
      pairs.push({ target: te, mine: mine[best], err: mine[best].time - te.time });
    } else {
      pairs.push({ target: te, mine: null, err: null });
    }
  }
  const extras = mine.filter((_, i) => !used.has(i));
  const matched = pairs.filter((p) => p.mine);
  const hitRate = targetEvents.length ? matched.length / targetEvents.length : 0;
  const soundOk = matched.filter((p) => (SOUND_INFO[p.target.sound]?.detect || p.target.sound) === p.mine.sound);
  const classAcc = matched.length ? soundOk.length / matched.length : 0;
  const meanAbs = matched.length ? matched.reduce((a, p) => a + Math.abs(p.err), 0) / matched.length : 0.16;
  const meanSigned = matched.length ? matched.reduce((a, p) => a + p.err, 0) / matched.length : 0;
  const timing = Math.max(0, 1 - meanAbs / 0.12);
  const extraPenalty = Math.min(0.2, extras.length * 0.04);
  const score = Math.round(100 * Math.max(0, 0.45 * hitRate + 0.3 * classAcc + 0.25 * timing - extraPenalty));

  const tips = [];
  if (hitRate < 0.7) tips.push(`You played ${matched.length} of ${targetEvents.length} hits — keep going through the whole bar.`);
  if (matched.length >= 2 && meanSigned > 0.04) tips.push(`You are about ${Math.round(meanSigned * 1000)} ms late — anticipate the click.`);
  if (matched.length >= 2 && meanSigned < -0.04) tips.push(`You are rushing by about ${Math.round(-meanSigned * 1000)} ms — relax into the beat.`);
  const confusions = {};
  for (const p of matched) {
    const want = SOUND_INFO[p.target.sound]?.detect || p.target.sound;
    if (want !== p.mine.sound) {
      const k = `${want}→${p.mine.sound}`;
      confusions[k] = (confusions[k] || 0) + 1;
    }
  }
  const advice = {
    'snare→kick': 'Your snares sound like kicks: open the lips to a slit and add the "f" hiss.',
    'kick→snare': 'Your kicks are too hissy: release the lips fully and keep it dry.',
    'hat→snare': 'Hats are too heavy: use only the tongue tip, not the lips.',
    'inK→snare': 'Your K should be inward — breathe in on it.',
    'inK→hat': 'Your K is too bright: move the gap further back on the tongue.',
    'hat→openHat': 'Hats ring too long: cut the hiss off quickly.',
    'openHat→hat': 'Let the open hat ring longer: keep blowing "tsss".',
    'click→hat': 'For the click, drop the middle of the tongue to make a hollow "tock".',
  };
  for (const [k, n] of Object.entries(confusions).sort((a, b) => b[1] - a[1]).slice(0, 2)) {
    const [want, got] = k.split('→');
    tips.push(advice[k] || `${n}× heard ${SOUNDS[got]?.name || got} where ${SOUNDS[want]?.name || want} was expected.`);
  }
  if (extras.length > 1) tips.push(`${extras.length} extra sounds — keep the gaps silent.`);
  if (tips.length === 0) tips.push('Clean! Try a faster tempo or a harder beat.');
  return { score, hitRate, classAcc, timing, meanSigned, pairs, extras, tips, dur };
}
