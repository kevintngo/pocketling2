# Pocketling 2

![Pocketling 2](public/og.jpg)

**[Play it here](https://kevintngo.github.io/pocketling2/)**

Pocketling 2 is a pocket toy that lives in your browser. It looks like a real plastic toy on a sheet of peach paper, with a wide screen, twelve rubber keys and charms on a ball chain. A small monster lives on the screen. You feed it, wash it, play with it and put it to bed, and you make it your own with colors, scenes and charms. It works on a phone, upright or sideways, and with a mouse and keyboard.

## The keys

The keys sit in three groups of four: coral for care, mustard for play, grape for your choices.

| Key | Name | What it does |
| --- | --- | --- |
| <img src="docs/keys/feed.jpg" width="56" alt=""> | Feed | A berry drops in. It walks over and eats it, or shakes its head if it is full. |
| <img src="docs/keys/treat.jpg" width="56" alt=""> | Treat | A lollipop to catch, lick and crunch. Not when it is full. |
| <img src="docs/keys/wash.jpg" width="56" alt=""> | Wash | Foam and a brush make it clean again. |
| <img src="docs/keys/sleep.jpg" width="56" alt=""> | Sleep | The lights go off and it sleeps, which brings its energy back. Press again to wake it. |
| <img src="docs/keys/play.jpg" width="56" alt=""> | Play | A ball to chase and headbutt. Not when it is tired. |
| <img src="docs/keys/bubbles.jpg" width="56" alt=""> | Bubbles | Soap bubbles to pop. Not when it is tired. |
| <img src="docs/keys/dance.jpg" width="56" alt=""> | Dance | One of three dances, in turn. Not when it is tired. |
| <img src="docs/keys/trick.jpg" width="56" alt=""> | Trick | One of three tricks, in turn. Not when it is tired. |
| <img src="docs/keys/monster.jpg" width="56" alt=""> | Monster | Choose the monster, its body and accent colors, its pattern and its eyes. |
| <img src="docs/keys/scene.jpg" width="56" alt=""> | Scene | Choose the scene behind it. |
| <img src="docs/keys/charms.jpg" width="56" alt=""> | Charms | Choose up to three charms for the ring. |
| <img src="docs/keys/photo.jpg" width="56" alt=""> | Photo | It poses when it can, and you get an instant print of the screen to save, or to share where your browser can. |

It starts as an egg. The egg hatches by itself after a short while, or sooner if you tap it or press keys.

Its needs are food, joy, energy and clean. Awake, food runs out in about five hours, joy in about six, energy in about six and a half and clean in about thirteen. Asleep, they fall more slowly and energy comes back. Its mood shows in how it stands.

## Monsters, scenes and charms

- **Monsters:** Tumblenub, Puddlop, Sprig, Fuzzle, Shroomp, Nimbo, Cragling and Unibean. Each can wear any of 12 body colors and 10 accent colors, a plain, belly, spots or stripes pattern, and round, sparkle, sleepy or dot eyes.
- **Scenes:** Hilltop meadow, Sandy cove, Toadstool wood, Crystal cavern, Desert canyon and Playroom. Each has a day picture and a night one for when the lights are off.
- **Charms:** Strawberry, Heart, Mushroom, Donut, Rubber duck, Gem, Rainbow, Clover, Dice, Shell, Key and a little Tumblenub. Up to three hang on the chain at once.

## Friendship

Looking after the monster earns friendship points, and points raise its level, from 1 to 20.

- The eight care and play keys earn points, and so do photos and rubbing it. Doing the same thing again earns less, and that comes back over some minutes.
- The first time you do each thing earns a bonus, and so does hatching.
- Coming back on a new day earns a bonus that grows with each day in a row, up to seven.
- Waking it earns points by how long it slept, up to half an hour.

The level badge at the top opens the friendship card: the next level and what it brings, the needs, days together, counts and stamps. Each new level shows a card with what it unlocked.

| Level | Unlocks |
| --- | --- |
| 1 | Tumblenub, Puddlop and Sprig; Hilltop meadow and Sandy cove; Strawberry, Heart and Mushroom |
| 2 | Donut |
| 3 | Toadstool wood |
| 4 | Fuzzle |
| 5 | Rubber duck |
| 6 | Crystal cavern |
| 7 | Shroomp |
| 8 | Gem |
| 9 | Rainbow |
| 10 | Nimbo |
| 11 | Desert canyon |
| 12 | Clover |
| 13 | Cragling |
| 14 | Dice |
| 15 | Playroom |
| 16 | Shell |
| 17 | Unibean |
| 18 | Key |
| 19 | Tumblenub charm |
| 20 | The top level |

There are 16 stamps to earn:

| Stamp | How |
| --- | --- |
| First meal | Feed it a meal it eats. |
| First bath | Give it a wash. |
| Sweet dreams | Let it sleep for half an hour. |
| Good sport | Play ten ball games. |
| Happy feet | Dance ten times. |
| Show-off | Do ten tricks. |
| Busy day | Use all eight care and play keys in one day. |
| Photo album | Take five photos. |
| Best friends | Give it a hundred rubs. |
| Three in a row | Visit three days in a row. |
| A week together | Reach day seven. |
| Collector | Hang six different charms. |
| Explorer | Visit every scene. |
| Whole family | Try every monster. |
| Level 10 | Reach level 10. |
| Level 20 | Reach level 20. |

## Languages

English, Español, Français, Deutsch, Português, 日本語, 한국어 and 中文. The first visit picks your browser's language if it is one of these, and English if not. The language menu at the top changes it.

## Controls

| | Keys | Screen | Turning the toy |
| --- | --- | --- | --- |
| Touch | Tap a key | Tap the monster to boop it, rub it to pet it, tap the ground to send it there | Drag anywhere else |
| Mouse | Click a key; hover to see its name | The same, with clicks and drags | Drag anywhere else; the toy also leans toward the pointer |
| Keyboard | Q W E R T Y for the top row, A S D F G H for the bottom row | | |

Z, X, C and V also open Monster, Scene, Charms and Photo. Escape closes a panel or the photo. Tab reaches each key as a button, and Enter presses it. Spin the toy fast and the monster gets dizzy.

## Saving

Everything is saved in your browser's local storage: the monster's needs and whether it has hatched, your friendship points and stamps, and your language, monster, scene and charms. When you come back, its needs have moved on by the time you were away, counting up to two days. After about twenty minutes away, it greets you.

## Running it

You need Node 22.12 or newer, or Node 20.19.

| Command | What it does |
| --- | --- |
| `npm install` | Installs the dependencies. |
| `npm run dev` | Starts a local server with live reload. |
| `npm run build` | Type-checks and writes the site to `dist/`. Paths are relative, so it can be served from any folder. |
| `npm run preview` | Serves the built `dist/`. |
| `npm run build:device` | Rebuilds the toy's model, `public/assets/pocketling.glb`. |
| `npm run build:charms` | Rebuilds the charms, `public/assets/charms.glb`. |

Every push to `main` is built and published to GitHub Pages.

## How the pieces are made

- **The toy and the charms** are described as signed-distance shapes in centimeters, in `tools/device/`. `npm run build:device` and `npm run build:charms` mesh them offline into glTF files. three.js draws them in the browser.
- **The monster** is drawn live by a ray-marching shader into the screen's 320 by 200 cells.
- **The scenes** are pictures packed by `tools/art` into a day and a night version for the screen.
- **The loading screen** lives in `index.html`, so it shows before any script arrives, and its progress bar counts real bytes against file sizes the build writes into the page.

Made with [three.js](https://threejs.org/) (MIT), [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) and the [Fredoka](https://fonts.google.com/specimen/Fredoka) font (SIL Open Font License).

## Pocketling 1

The first toy is [Pocketling](https://kevintngo.github.io/pocketling/).

## How it started

Pocketling 2 started from concept pictures, like this one of the toy:

![A concept of the toy: teal, with a wide screen, twelve keys and charms on a chain](concept/web/device-c-arc.jpg)

And this one of the monsters:

![Concepts of the monsters](concept/web/creatures-a.jpg)

The other concept pictures are in [concept/web](concept/web).

## License

MIT. See [LICENSE](LICENSE).
