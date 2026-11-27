# BootsNCats — Inside a Beatboxer's Voice

An interactive anatomy plate of a human beatboxer (head, neck and chest in midsagittal section) wired to a real-time physical model of the voice. Every kick, snare, hi-hat, click, lip roll and hum is made by moving the lips, tongue, soft palate, larynx, vocal folds and lungs. Nothing is sampled.

## Run locally

**Prerequisites:** Node.js

1. Install dependencies: `npm install`
2. Run the app: `npm run dev`

## Playing it

| Action | What happens |
| --- | --- |
| **Pattern cards** (left) | Six auto-beat patterns plus the playable **BeatPad**. Click a card to play; click again to pause. **Space** toggles Auto-Beat. |
| **Tap an organ** | Plays its signature sound: lips = kick, tongue tip = hi-hat, tongue body = click, tongue back = inward K, soft palate = nasal snort, jaw = rimshot, throat = throat bass, voice box = 808, glottis inset = vocal blip, lungs = breath. |
| **Drag an organ** | Sculpts it continuously, e.g. seal and part the lips, raise the tongue tip into a hiss, lower the soft palate to hum, stretch the vocal folds for pitch, squeeze the lungs to blow or pull them down to inhale. |
| **Shift + drag** | Records that gesture as a loop on the organ. **Esc** clears loops. |

### BeatPad keys

* **Q W E R / A S D F / Z X C V**: 12 percussion pads (hat, open hat, click, rimshot, kick, spit snare, inward K, 808 kick, lip roll, throat bass, inward hat, snort). Any pad can be reassigned to a sound you designed.
* **G Y H U J K O L P ; [ '**: chromatic hum-bass keyboard
* **HUM / LIP / GROWL**: bass voice type (nasal hum, lip-buzz bass, false-fold growl)
* **Space** hold · **− / =** octave · **, / .** breath · **1–6** kits · **Esc** release all
* Sliders: Breath, Glide, Punch, Grit, Decay, Throat Length, Mouth Wah, plus an LFO targeting Wah, Pitch, Throat or Grit

## Studio (☰ Studio button)

**Learn**
* **Type a Beat**: type `boots and cats and`, `B t Pf t`, `(B t K t)x2` or `B+C2 ~ t+C2 ~` (with hum notes) and the anatomy performs it while the current word is highlighted.
* **Sound Coach**: a card for every sound covering where it's made, its phonetic symbol (IPA), which airstream it uses, step-by-step how-to and common mistakes. Each card has Play, Slow, Step-through and Try it (checked with your mic).
* **Lessons**: 12 mic-checked steps from your first kick to humming while beatboxing. Progress is saved in the browser.

**Practice**
* **Mic Mirror**: beatbox into the mic and the anatomy shows the closest matching gesture. Hum pitch is tracked live.
* **Copy Me**: count-in, BootsNCats plays a beat, you copy it. You get a score, a timing chart, both sonograms and tips such as "you're 40 ms late" or "your snare sounds like a kick".
* **Teach It Your Sounds**: record 3 examples each of 3+ sounds and recognition switches to your own sound profile.
* **Audio File → Anatomy**: load a recording; hits and hum notes are found and performed in sync with the file.
* **MIDI**: live pads or keyboard (channel 10 = drums, otherwise hum bass), and .mid import with playback or send-to-sequencer.

**Create**
* **Step Sequencer & Looper**: 1–2 bars, any sound as a row, a hum lane, swing and performer choice. ● Rec records pads, hum keys, anatomy taps or mic-mirror hits into the grid.
* **Sound Designer**: build a new sound as keyframed poses. "Capture pose" grabs whatever pose you've dragged the anatomy into. Save it, then assign it to a BeatPad pad or use it as a sequencer row.
* **Export & Share**: WAV audio, video of the plate (WebM/MP4), MIDI export, and a share link that rebuilds the beat, kit and custom sounds.

**Lab**
* **Slow motion** (×0.5 down to pause) and **step-through**: freeze any sound and scrub it millisecond by millisecond, with phase and pressure read-outs.
* **Pressure graph**: lungs, throat, mid-mouth and front-of-mouth pressure.
* **X-ray layers**: airflow, pressure tint, muscle-activity glow, phonetic tags.
* **Compare anatomy**: five performers (soprano to bass), plus A/B alternation on every loop.
* **Airflow Lab**: the same kick, snare or hat made with lung, larynx-piston and tongue-pump air.

Note: the mic recognizes which sound you made and when. It can't measure the real shape of your mouth, so the anatomy shows the best-matching gesture. Mic features need HTTPS or localhost.

## How the sound is made

* **Vocal tract:** a 40-section Kelly–Lochbaum waveguide (96 kHz internal) with a nasal branch at the soft palate. A fractional-delay extension follows tract length, larynx height and lip protrusion.
* **Airflow:** three compliant cavities (throat, mid-mouth pocket and front of the mouth) linked by glottal, velar, alveolar and labial openings. They are solved implicitly every step, so pressure really builds behind a closure and bursts on release.
* **Airstream mechanisms:** pulmonic (lungs), glottalic ejective (sealed glottis and a rising larynx used as a piston: kicks, hats, snares) and velaric (tongue pump: clicks, and percussion while humming).
* **Oscillators:** the vocal folds and the lips are pressure-driven limit-cycle oscillators. This gives phonation thresholds, lip rolls, lip-buzz bass, false-fold period doubling (growl) and the post-release lip flap that gives a kick its boom.
* **Turbulence:** noise is gated by Reynolds number at each constriction and filtered by place (labial, sibilant, velar rasp, aspiration, nasal). It is injected upstream for inward sounds.
* **Timing:** articulation runs in ~4 ms control chunks that are streamed to the AudioWorklet through a jitter buffer, so the beat timing doesn't depend on display frame rate.
* **Output:** a close-miked beatbox chain (proximity bass, presence, saturation, compression and a small room). The sonogram taps the dry signal on a log-frequency axis.


# References

- https://x.com/kaloyaan/status/2122035106600874442 (make demo like this)
- https://aistudio.google.com/apps/d65b7cc3-b6d6-4724-b241-6f3fa22a2d9e?showAssistant=true&showPreview=true
- chnage ui: https://x.com/nicu_tsx/status/2122370942009524620?s=20
