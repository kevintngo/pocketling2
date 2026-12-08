# Scene art

Six painted backgrounds (meadow, toadstools, cove, cavern, canyon, playroom), each with a day
and a night picture, graded and packed into `public/assets/scenes/`, plus `scenes.json`, which
tells the creature renderer where the ground is and how the light falls.

## Rebuild

```sh
node tools/art/pack.mjs             # grade all six (day and night) from art/src, then pack everything
node tools/art/pack.mjs --no-grade  # pack from the existing art/src/graded/*.png
node tools/art/mock.mjs             # stand-in creature on every scene: review sheets in art/review
node tools/art/mock.mjs --patch     # the same at 640 x 400 with the patch, eye level and horizon drawn
node tools/art/grade.mjs [id]       # grade only (one scene or all), with before/after sheets and numbers
node tools/art/nightcheck.mjs       # alignment check of model-made night edits against the day
node tools/art/gen.mjs art/prompts/scenes.json art/src [names...]   # only for new sources (needs FAL_KEY; skips existing files)
```

`art/src/` (sources and 16-bit graded intermediates) is git-ignored. Everything else is
small text or review sheets. Every image generation is logged in `art/prompts/ledger.jsonl`.

## Files

| Path | What |
| --- | --- |
| `art/prompts/scenes.json` | prompts for the generated sources and the night edits |
| `art/grade.json` | per-scene grade parameters (day and night) |
| `art/layout.json` | hand-measured horizon, eye level, patch, probes and light per scene |
| `art/review/` | before/after grade sheets, stats, night-alignment sheets, creature mocks |
| `tools/art/grade.mjs` | the grade (OKLab, float, 16-bit in and out) |
| `tools/art/pack.mjs` | resize, sharpen, dither to 8 bits, WebP, and write `scenes.json` |
| `tools/art/mock.mjs` | creature mocks at 640 x 400, 320 x 200 and the digital screen preview |
| `tools/art/inspect.mjs`, `probe.mjs`, `stats.mjs` | crop with a fractional grid, sample colours, measure pictures |

## Output

- `<id>.webp`, `<id>-night.webp`: 640 x 400 (twice the 320 x 200 screen), Lanczos from 1920 x 1200,
  a light unsharp mask, 16-to-8-bit with a fine random dither (no banding), WebP q88, under 150 KB.
  No pixelation, posterising or ordered dither is baked in: the screen treatment belongs to the game.
- `<id>-thumb.webp`: 320 x 200 from the day picture.

## scenes.json

All positions and sizes are **fractions of the picture** (x of its width, y of its height,
0,0 top-left, 1,1 bottom-right). They do not depend on pixel size: the same numbers hold for the
640 x 400 files, the 320 x 200 screen and the 1920 x 1200 sources.

Colours are sRGB hex strings. `key`, `ambient`, `ambientTint` and `shadow.multiply` are
**multipliers in linear light** (decode the hex to linear, multiply the albedo in linear, encode
back). `shadow.colour`, `shadow.blendColour` and `groundColour` are plain colours.

| Field | Meaning |
| --- | --- |
| `id`, `files.day`, `files.night`, `files.thumb`, `alt` | name, file names in this folder, a one-sentence description |
| `horizon` | y where the open ground ends at the back (the far edge of the floor, beach or clearing) |
| `eyeLevel` | y of the painting's vanishing line (sea horizon, floorboard convergence, far plain). Sizes scale from it |
| `ground` | the walkable patch: four points, **near-left, near-right, far-right, far-left**. It is a rectangle on the ground drawn in perspective (its sides run toward `eyeLevel`) |
| `scale` | creature size at the far edge relative to the near edge = (far y − eyeLevel) / (near y − eyeLevel) |
| `creatureHeight.near`, `.far` | suggested creature height as a fraction of picture height with its feet on the near and far edges |
| `groundSquash` | vertical squash of a circle lying on the ground at the patch's middle depth (for a shadow ellipse), assuming a focal length of 1.5 picture heights |
| `light.day`, `light.night` | `dir`: unit 2D direction in which shadows fall on the ground, in picture space (x right, y down toward the viewer); `elevation`: `high` or `low` (`elevationDeg` 60 or 30); `shadowLength`: shadow length per unit of object height on the ground (1 / tan elevation); `from`: a note |
| `shadow.day`, `shadow.night` | the scene's painted cast shadow: `multiply` (lit ground times this = shadow), `strength` (1 − shadow luminance / lit luminance), `colour` (the painted shadow itself), and `blendColour` + `blendOpacity` (normal-blend alternative to the multiply) |
| `key` | colour and level of the main light (day is normalised to white; night is the moonlight relative to it) |
| `ambient` | light reaching the creature's shaded side: key times the painted shadow depth, in the grade's shadow hue |
| `ambientTint` | the hue of the shaded side at full level (key times the grade's shadow tint), for a cel "shade" tone |
| `groundColour` | median colour of the open ground in front, day and night |

Using it: put the creature's feet at a point inside `ground`; its height is
`creatureHeight.near × (y − eyeLevel) / (ground[0][1] − eyeLevel)` of the picture height. Draw its
shadow as an ellipse squashed by `sin(atan((y − eyeLevel) / 1.5))`, stretched along `light.dir`
by up to `shadowLength`, and multiply the background by `shadow.multiply` under it. Light the
creature's lit side by `key` and its shaded side by `ambientTint` (or `ambient` for a darker,
physically scaled shade). `tools/art/mock.mjs` does exactly this and is the reference.

Night pictures are the same drawing as the day, so `light.night.dir` keeps the day's painted
shadow directions. The night shadow and key are the day's measured shadow, lit ground and a grey
card pushed through the night grade's broad tone and tint (what a soft shape gets), not sampled
from the night picture, where thin painted shadows are deepened by the detail-keeping step.

## How the pictures are made

**Grade** (`grade.mjs`, `grade.json`), day, in OKLab with float precision:

1. Remove the model's amber cast by tonal range: estimate each band's cast (shadows, mids,
   highlights) from its least chromatic 30 % of pixels, keep only the part along the amber axis
   (so green hills or violet rock are not "corrected"), and remove a set fraction of it, sparing
   saturated accents.
2. Hue rules: soft windows on hue, chroma, lightness and position that rotate yellow-greens to
   green, orange sands and soils toward their local colour, and protect and deepen accents.
3. Tone: real blacks and whites from the picture's own percentiles, an S-curve and a mid gamma, on
   lightness only.
4. Split toning (cool shadows), chroma gain with vibrance and an accent boost, clarity, gamut mapping.

Each scene has a colour script: meadow cool blue and green, toadstools deep emerald, cove
turquoise and white, cavern violet and mint, canyon rust and cobalt, playroom warm wood and
primary colours. `art/review/grade-stats.txt` holds CIELAB numbers before and after (highlight and
shadow b*, L* percentiles, mean and p90 chroma, colourfulness, hue histogram).

**Night**, from the graded day: the broad tones compressed under a lift, gain and shoulder while
most of the local detail is kept (so it goes dark without going flat); sky and clouds dimmed;
part of the local colour kept and the rest tinted toward moonlight blue; crystals and surf keep
their light; a plain moon and stars painted into the open sky where the scene has one. The model's
edit endpoint was tried for meadow and cavern and rejected: it redrew clouds, rocks and the cave
mouth (edge agreement 0.81 and 0.78 against 0.98 and 0.94 for this grade; see
`art/review/night-align-*.jpg`).

## Screen preview

`art/review/mock-digital-<id>.png` shows each scene, day | night, with the creature, reduced to
320 x 200, 16 levels per channel with a 4 x 4 Bayer ordered dither, enlarged 3x nearest-neighbour.
That treatment is for review only; it is not in the shipped files.
