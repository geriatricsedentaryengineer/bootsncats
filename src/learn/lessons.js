/**
 * @fileoverview BootsNCats beginner curriculum. Each lesson has a demo and a mic check.
 *  check.type: 'sound'   -> make `sound` `count` times (classifier verified)
 *              'pattern' -> copy the typed beat (Copy-Me scoring >= minScore)
 *              'humbeat' -> keep a hum going while making >= `hits` percussion sounds
 *              'any'     -> make >= `hits` sounds in the time limit
 */

export const LESSONS = [
  {
    id: 'kick',
    title: '1 · The Kick — "B"',
    body: 'Say "B" without any voice — just the pop of the lips. Seal the lips, hold your breath at the throat and push the air out with a short burst. Watch the voice box jump up in the plate: that is the piston.',
    demo: { sound: 'kick' },
    check: { type: 'sound', sound: 'kick', count: 3 },
  },
  {
    id: 'hat',
    title: '2 · The Hi-Hat — "t"',
    body: 'Tongue tip on the ridge behind the top teeth, then a tiny dry "ts". Keep it short and crisp — no "tuh".',
    demo: { sound: 'hat' },
    check: { type: 'sound', sound: 'hat', count: 3 },
  },
  {
    id: 'snare',
    title: '3 · The Spit Snare — "Pf"',
    body: 'Start like the kick, but let the lips open only to a narrow slit and add a quick "f". Pop + hiss.',
    demo: { sound: 'snare' },
    check: { type: 'sound', sound: 'snare', count: 3 },
  },
  {
    id: 'boots',
    title: '4 · Boots and Cats',
    body: 'Say "boots and cats and" slowly. Now replace the words: boots = B, and = t, cats = Pf. Copy the beat after the count-in.',
    demo: { text: 'boots and cats and boots and cats and', bpm: 78 },
    check: { type: 'pattern', text: 'boots and cats and boots and cats and', bpm: 78, minScore: 55 },
  },
  {
    id: 'basic16',
    title: '5 · Your First Groove',
    body: 'Same sounds, a real groove: B t Pf t B B Pf t. Keep the hats light and the kick punchy.',
    demo: { text: 'B t Pf t B B Pf t', bpm: 88 },
    check: { type: 'pattern', text: 'B t Pf t B B Pf t', bpm: 88, minScore: 55 },
  },
  {
    id: 'inK',
    title: '6 · The Inward K Snare',
    body: 'Raise the back of the tongue and breathe IN sharply through the narrow gap: a "k" sucked inward. Inward sounds let you breathe while you beatbox.',
    demo: { sound: 'inK' },
    check: { type: 'sound', sound: 'inK', count: 3 },
  },
  {
    id: 'inGroove',
    title: '7 · Inward Groove',
    body: 'B t K t B B K t — the K is inward, so you breathe in on every snare. Notice the blue (suction) in the throat on each K.',
    demo: { text: 'B t K t B B K t', bpm: 92 },
    check: { type: 'pattern', text: 'B t K t B B K t', bpm: 92, minScore: 55 },
  },
  {
    id: 'click',
    title: '8 · The Tongue Click',
    body: 'Seal both the tongue tip and the back of the tongue, drop the middle of the tongue, then snap the tip down: "tock". The plate shows the vacuum pocket in blue.',
    demo: { sound: 'click' },
    check: { type: 'sound', sound: 'click', count: 3 },
  },
  {
    id: 'lipRoll',
    title: '9 · The Lip Roll',
    body: 'Relax your lips and blow so they flap like a horse: "brrr". Tighter lips make it faster and higher.',
    demo: { sound: 'lipRoll' },
    check: { type: 'sound', sound: 'lipRoll', count: 2 },
  },
  {
    id: 'hum',
    title: '10 · Humming While Beatboxing',
    body: 'Hum "mmm" through your nose (soft palate down) and keep it going while you add kicks and hats with your tongue and lips. In the plate the kick switches to a tongue pump so the hum never stops.',
    demo: { text: 'B+C2 ~ t+C2 ~ Pf+D#2 ~ t+C2 ~', bpm: 84 },
    check: { type: 'humbeat', hits: 4, seconds: 8 },
  },
  {
    id: 'throat',
    title: '11 · Throat Bass',
    body: 'Hum low with an open mouth and add a gentle rattle in the throat. Never force it — it should not hurt.',
    demo: { sound: 'throat' },
    check: { type: 'sound', sound: 'throat', count: 2 },
  },
  {
    id: 'free',
    title: '12 · Freestyle',
    body: 'Mix everything you learned. Make at least 12 sounds in 8 seconds — the anatomy will mirror you as you go.',
    demo: { text: 'B t Pf t B tk K t B B Pf tk brr . K tss', bpm: 96 },
    check: { type: 'any', hits: 12, seconds: 8 },
  },
];

const PROGRESS_KEY = 'bootsncats.lessons.v1';

export function loadProgress() {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
  } catch (_) {
    return {};
  }
}

export function saveProgress(p) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch (_) {
    // session only
  }
}
