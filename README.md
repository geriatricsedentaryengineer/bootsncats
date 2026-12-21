# BootsNCats

An interactive, real-time physical anatomy model of a beatboxer's vocal tract: tap or drag the realistic side-on anatomy (lips, tongue, soft palate, larynx, vocal folds, lungs) to make kicks, snares, hi-hats, inward K, clicks, lip rolls and hummed bass. Nothing is sampled.
See it from the inside with airflow, pressure and muscle X-ray layers, a live sonogram, slow motion down to ×0.1 and frame-by-frame step-through.
Learn with coach cards, 12 lessons and type-to-beat; and practice with mic mirror, copy-me scoring and calibration; turn audio or MIDI files into anatomy.
Create with a pad kit and hum keyboard, a sequencer and looper, and a sound designer.

Note: the mic recognizes which sound you made and when. It can't measure the real shape of your mouth, so the anatomy shows the best-matching gesture. Mic features need HTTPS or localhost.

Inspired by [kaloyaan](https://x.com/kaloyaan/status/2122035106600874442)

https://github.com/user-attachments/assets/da2201bc-db70-48f3-a9b2-99e45556dc08


## Run locally

**Prerequisites:** Node.js 20.19+ or 22.12+

1. Install dependencies: `npm install`
2. Run the app: `npm run dev`, then open http://localhost:3000/

To test a production build locally: `npm run build && npm run preview` (http://localhost:4173/).

## Deploy to GitHub Pages

The site is served at `https://<username>.github.io/bootsncats/`.

1. Push this project to a GitHub repository named `bootsncats` (branch `main`).
2. On GitHub, open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml`, which builds the app and publishes it.
   You can also run it by hand from the **Actions** tab ("Deploy to GitHub Pages" → *Run workflow*).

The workflow uses the repository name as the base path, so a repo with another name is served at
`/<repo-name>/` without any code change.

To check the Pages build locally before pushing:

```bash
npm run build:pages
npm run preview:pages   # open http://localhost:4173/bootsncats/
```

GitHub Pages is served over HTTPS, so the microphone features work there too.

## License

MIT
