# magnetic pedalboard · web

The showcase website for the magnetic pedalboard: a one-page, landscape-first 3D board on a black stage with a
lit dot-grid floor. Visitors lift the pedals off the floor, arrange them between the input and output modules,
drop them back to snap the chain together, and hear it.

- **Pedals:** EF-1 envelope filter, OD-1 overdrive, FP-1/73 fuzz, DL-1 delay (the v2 design), plus the I/O modules.
- **Signal flows right → left**, like the hardware: input module on the right, output module on the left.
- **Edit chain:** everything floats up and the dot floor dissolves outward; on confirm the pedals drop, bounce, snap
  and the dots ripple back from where they land (`src/scene/DotFloor.tsx`, `src/scene/float.ts`).
- Every knob, slider, button and switch is live. The DSP follows each circuit's topology and component values
  (TS808 720 Hz hump + 51 pF feedback filter, Ram's Head tone stack, Dr. Quack envelope sweep, PT2399-style repeats).

## Run it

```bash
npm install
npm run dev        # local dev server
npm run build      # static site in dist/ (relative paths, host it anywhere)
npm run build:artifact   # same, but models as embedded .json glTF (for hosts that refuse .glb, e.g. the claude.ai preview)
node tools/dsp-test.mjs   # offline check of every pedal's DSP against the loops
```

## Hosting (Vercel)

Import the GitHub repo in Vercel; `vercel.json` already sets the Vite build (`npm run build` → `dist`) and cache
headers for the models, loops and worklet. Every push to `main` redeploys. Any static host works too: upload `dist/`.

## How it's put together

| Path | What |
|---|---|
| `src/pedals.ts` | Pedal definitions: params, which 3D control drives which parameter, LEDs |
| `src/store.ts` | App state (chain, editing, focus, values) – zustand |
| `src/audio/engine.ts` | Web Audio graph: loop player → pedals in chain order → amp → limiter |
| `public/worklets/pedals.js` | All pedal DSP (one AudioWorklet module) |
| `src/layout.ts` | Where every box sits (chain, edit gaps, dock) |
| `src/scene/` | three.js scene: models, interactions, camera, dot floor, float/drop motion, fuzz screen |
| `src/ui/Overlay.tsx` | Start screen, rotate prompt, clip picker, edit bar, fine-control slider |
| `tools/blender_export.py` | Exports the pedal scenes from Blender as GLBs with named control nodes + manifest |
| `tools/make_clips.py` | Placeholder dry-guitar loops (Karplus-Strong). Replace with real DI recordings |

### Updating the models

1. In Blender, run `tools/blender_export.py` (`run()` or `run(['od1'])`) → `blender-export/*.glb` + `manifest.json`.
2. Compress: `npx gltf-transform optimize blender-export/X.glb public/models/X.glb --compress meshopt --texture-compress webp --texture-size 512 --simplify false --join false --flatten false --instance false`
3. Strip metadata Blender copies onto materials (asset-library info can carry signed links, and GitHub's push
   protection blocks it): `node tools/strip-extras.mjs public/models`
4. Copy `blender-export/manifest.json` to `src/models-manifest.json`.

Control nodes are named `knob_<param>`, `slider_<param>`, `button_<param>`, `toggle_<param>`, `led_<name>`, `screen_<name>`.

### Replacing the guitar loops

Drop dry DI recordings into `public/audio/` with the same names (`chords`, `riff`, `arpeggio`, `power-chords`, `funk`):
mono WAV, 48 kHz, no amp sim, trimmed to exact bars so they loop. WAV on purpose: compressed formats pad the start
and end, which breaks seamless loops.

## Phones

Landscape only (portrait shows a rotate prompt; Android goes fullscreen + locks landscape on the first tap).
Audio starts on the first tap and sets `navigator.audioSession.type = 'playback'` so iPhones on silent still play.
Tap a pedal to focus it, then drag around a knob or along a slider; the side slider gives ±10% fine control and
re-centres when you let go. Buttons and switches toggle on tap.

## Still to do

- Real DI loops.
- Test on an iPhone and a mid-range Android over mobile data.
- 2D fallback for phones without WebGL.
