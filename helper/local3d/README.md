# voidlog-local3d

A small helper that builds 3D input from the player's own game files, on the player's PC.

- Reads the game archive with ordinary file reads (no memory mapping). It never writes to the game folder.
- Writes only into the output folder it is given.
- Has no network code.
- Does nothing while the game runs, and stops if it starts or if the archive changes. A painter (`paint`) watches for the game itself in the same way.
- Runs at the lowest priority, with a thread limit and a memory limit.

Built on [StarBreaker](https://github.com/diogotr7/StarBreaker) (MIT, `LICENSE-StarBreaker`; the text ships with the
program). `patches/starbreaker.patch` holds our changes.

```
node fetch-starbreaker.mjs
cargo build --release --locked
voidlog-local3d --archive <archive> --out <folder> --list <jobs.tsv> [--threads 4|auto] [--max-memory-mb 2500] [--also-stop-for name.exe]
```

With `--list -` the archive is opened once and the jobs are read from standard input, one per line, until it is
closed; each `job` line of progress names the textures that job made. This is how `bake/builder.mjs` uses it.

The job list has one job per line, fields separated by a tab:

| Job | Fields | Output |
|---|---|---|
| `entry` | archive path | `entry/<path>` |
| `mesh` | archive path of a mesh (`.cgfm` or `.cgf`) | `mesh/<path>.glb` |
| `tex` | texture path | `tex/<n>.rgba`, listed in `tex/index.json` |
| `worn` | item class, `m` or `f`, optionally `undersuit` | `gear/<class>.<body>.glb`, and its textures in `tex/` |
| `rigid` | item class, `s`, -, optionally a geometry tag | `gear/<class>.s.glb`, and its textures in `tex/` |
| `pose` | name, `m` or `f`, animation path, clip name | `pose/<name>.<body>.glb` |
| `values` | item class, `worn`, `rigid` or `base`, body | nothing written; the job's `data` is what the piece takes from the game database |
| `reads` | none | `data`: `[entry, sum]` of every entry read since the last `reads` |
| `sums` | entry names | `data`: the sum of each now, `null` for one that is gone |
| `memory` | none | `data`: what the helper holds in memory now, in MB |
| `station` | file name of a container (`.socpak`) | `station/<name>.json`: `rows` of `[container, mesh, 3x4 matrix, class guid, mesh taken from the class]`, `failed` (containers below it that could not be read, left out), `no_geometry` (rows that have no mesh anywhere) |

Progress is one JSON object per line on standard output. Exit codes: 0 done, 1 error, 2 some jobs failed,
10 stopped (game running or archive changed).

## Painting a station or a city (`paint`)

```
voidlog-local3d paint <paint folder> <id> <placements.json> <cache> <out> [threads]
voidlog-local3d light <in> <out> [threads]
voidlog-local3d plan
```

`paint` is the website's painter (`scripts/paint/build.mjs` with `light.mjs` and `city.mjs`) in Rust: same inputs
(our paint files, the cache of meshes, materials and pictures), same output files, several times sooner and in about a
third of the memory. It does not open the game archive. The scripts stay the reference: a change there is made here
too, and `check/speed` compares the two. `light` does only the shade, for the script (`bake/light-native.mjs`).
It is not yet called by the app.

`auto` for the threads is worked out from this PC (`src/plan.rs`): three quarters of the cores (half of that on
battery), and memory planned within a quarter of what is free, never over 4 GB; under 8 GB free one painter within
2 GB and four threads. `plan` prints it. It also says how many painters may run at once; the app runs that many for the buildings of a planet.

## A planet's far view (`planet-far`)

Job `planet-far <system> <body> <recipe>` (tab separated, the recipe as JSON on one line) reads the planet's global maps and
writes `planet/<body>/height.bin`, `climate.bin`, `depth.bin`, `terrain.png` and `weather.png` (with a `radius` in the recipe also `coverage.bin`, `ecology.json` and `sites.json`, where the forests and the settlements are; with `settlements` in the recipe, our name of a place to what the game calls it, also `sites/<number>.json` for each, the buildings the painter puts there; with `closeUp` also the soil, the leaf and crown pictures and the tree: `soil.png`, `birch.png`, `crown.png`, `birch0.json`, `birch1.json`), the names the map's planet engine
loads. The recipe holds our own colours and the planet's height range (`check/planet-recipe.json` is an example); no
planet is named in the code. With a `river` colour the rivers are drawn too, from the planet's rules file in its own
container (at this map size they are a few pixels each). The job answers with the share of land and of cloud, to check a build by.

## In the installer

`node stage.mjs` after a release build puts the program, StarBreaker's licence and the licence texts of every Rust
package in it into `dist/`. electron-builder copies that folder to `resources/local3d/` beside app.asar (Windows and
Linux; there is no game on a Mac). The builder's scripts are part of the app's own bundle. CI builds the helper only when its sources changed (`package-smoke.yml`), and the
packaged smoke test starts the helper.

## Gear

`bake/builder.mjs` builds armour and guns one piece at a time: the helper stays open, and for each piece exports it and shapes
it into the small files the figure draws (`src/bake/gear/`). Nothing is thinned to a fixed number of triangles: the
surface moves no further than a set number of millimetres, so fine trim stays. `bake/build-gear.mjs <set.tsv> <workDir>` builds a whole set this way. The set file has one item per line: class, `worn` or `rigid`,
`m`, `f` or `s`. Set `VOIDLOG_LOCAL3D` to the helper and `VOIDLOG_ARCHIVE` to the game archive. A development build
of the app shows the result with `VOIDLOG_GEAR_DIR=<workDir>/models`.

With the base undersuit in the set, the helper also makes the real head of that body (`heads` in the manifest).
A set with both bodies (the undersuit once as `m` and once as `f`) gives both.

### In the app

A packaged app builds its gear models this way only after the player's stored yes (`local3dYes` in the settings file,
false until the popup to come asks). `VOIDLOG_GEAR_BUILD=1` does the same in a development run; `VOIDLOG_GEAR_WORK`
sets where the models go (default: `gear-local` in the app's data folder). Names and pictures of items still come from
the server. The game archive is found without asking: `Data.p4k` of LIVE under the game folder the app follows, else
beside the Game.log it reads (`electron/modules/local3d-paths.ts`); with neither, the builder says `nogame`.

The builder ends before the app quits and before an update is installed. Only gear is built in the app so far; the
station builder below needs the website's painter and is not packed.

On foot, Org, Party and Body cams draw what is built and ask for the rest; the newest request is built first, and the
page redraws when a piece arrives. The helper is closed after 30 s without work.

**Nothing is built while the game runs.** A piece that is worn but not built yet never reads as not worn: a missing
helmet shows the plain head instead of the face, and the gear lists say "not built yet" (a gun gets an outline). With
no body built yet a grey figure of our own drawing holds the place. Right after a start of the app a recently written
game log alone does not keep the builder waiting when no game process is there.

**Memory** while building: the helper peaks at 1.56 GB and the baker at 0.55 to 0.74 GB, about 2.3 GB together on top
of the app; an idle helper holds about 0.9 GB. The builder is not started with less than 4 GB free; it waits. The
helper has a limit of 2500 MB and stops rather than grows past it. The baker's limit (1 GB) covers the script's own
memory, not the buffers of the files it reads, so it is not a hard one. Not tried on an 8 GB PC.

**Game updates:** `built-from.json` beside the models says which game files (and which builder) each piece was built
from, and `built-from/<piece>.json.gz` what it took from them: every archive entry read, with its checksum and sizes from
the archive's index, and a sum of the values from the game database (meshes, materials, tints, ports). After an update the
builder opens the archive once and compares: a piece of which nothing differs is marked as built from the new files,
the others are built again. A piece from older files is shown as it is until then. While a launcher patches, the
builder waits until the game files have been still for two minutes, and ends before the next piece when they change.

`BUILDER` in `bake/kinds.mjs` goes up by one whenever the helper or the baker would make something else of the same
game files: then every piece is built again, and what could not be built is tried once more.

A piece that could not be built no longer says "not built yet": it is drawn like any piece without a model. Why the
builder waits (`game`, `update`, `memory`, `disk` below 3 GB free, `nogame`, or `helper` when it gave up) reaches the page, for the popup and the
settings to come. `VOIDLOG_GEAR_FREE_BYTES=1` in a development run shows the waiting state.

`check/app-build-shot.mjs` runs the built app with the switch on against a made-up server and writes down every request.

### Everything in the background

`VOIDLOG_GEAR_ALL=1` (beside `VOIDLOG_GEAR_BUILD=1`) stands in for the player's yes until the popup asks. While
nothing on screen waits, the builder then works through every armour piece, backpack and handheld gun, one at a time:
the player's own, then what a view asked for in the last 60 days, then the rest; armour for the body the player's own
gear was last shown on. It waits for the same things as on demand, can be paused (`pause` in `gear-build.ts`; no
button yet), and goes on after a restart: `queue.json` beside the models keeps the pause, the own and seen classes and
what could not be built from these game files. A friend's gear counts as seen only when a view showed it.

Still to check: Windows as the app's side of this, a film of the swap, Org and Body cams in the built app.

`check/app-3d-shot.mjs` runs the built app as a player gets it (2D first) and takes pictures of the button, the question, building, pause, the settings card, off, delete, Party and Body cams.

## The website inside the app (`window.voidlogLocal3d`)

Only the app's website view has it: no object means a browser or an older app, and the page stays as it is. The website
never builds, never says yes and never names a path; the app answers its own top page only.

| Call | Answer |
|---|---|
| `state()` | `State`, or null |
| `onState(cb)` | `cb(State)` on every change (gathered to 250 ms); returns the function that stops it |
| `ask()` | opens the app's one question over the page. The answer arrives through `onState`; "Not now" changes nothing |
| `setOn(on)` | the one on/off of the whole app; ignored before the yes |
| `pause(paused)` | stops or goes on with all building |
| `gear(classes, body)` | what is built of up to 64 item classes for `'m'` or `'f'`: `{ items, bodies, heads }` as in `GearSet` (`shared/telemetry/gear-set.ts`), **not** the server's `GET /api/gear-models` shape: `items[class] = { slot, paint, files: { m \| f \| s: { file } } }`, `bodies` and `heads` are `{ m \| f: { file } }`; `file` names go to `file(name)`. A piece that is missing is being built and comes by `onBuilt`; `none: string[]` names the asked classes that can never be built from these game files (not in the game data, no mesh for this body, or nothing to draw). A passing fault (game started, helper gone, disk full) is never named there. Asking moves it to the front. Empty while 3D is off |
| `file(name)` | the bytes of one file named in that answer, or null |
| `onBuilt(cb)` | `cb(classes)`: ask `gear` again for these |
| `station(id)` | `{ id, state }` with `state` `'unavailable'`, `'waiting'`, `'building'` (with `done`, `total`) or `'ready'` (with `files`: `far`, `mid`, `near`, `nearTex`, `top`, `topSmall`, `topNight?`, each `{ file, bytes, sha256 }`; bytes through `file(name)`). Asking moves the station to the front |
| `onStation(cb)` | `cb({ id, state, done?, total? })` |

```ts
type State = {
  offered: boolean; // false: show no 3D button at all (Mac)
  yes: boolean; // false: the button calls ask(), with aria-haspopup="dialog"
  on: boolean; // false: everything is 2D and nothing 3D is loaded
  found: boolean; // the game was found
  why: null | 'paused' | 'nogame' | 'game' | 'update' | 'memory' | 'disk' | 'helper'; // why the builder waits
  progress: null | { done: number; total: number }; // the whole list; for one figure or ship count what gear() returns
  current: string; // the name of the piece at hand
};
```

The words for each state are `figureStatus` and `waitStatus` in `shared/local3d.ts`; the website uses the same ones.
Nothing under `gear` or `file` may be uploaded.

## Stations in the app (`electron/modules/station-*.ts`)

A station is built from the player's archive and our paint files: `bake/station-export.mjs` reads it out, the helper's
`paint` command makes the map's files, both kept in `<work>/stations/<id>`. The paint files come from
`<site>/paint.json` (`{ "v": 1, "off": false, "files": { "<name>.json": … } }`; `off` `true` or a list of station ids stops building
them without an app update; the last good bundle is kept for a start offline). A
station is built when the map asks for it, and after the yes all of them, one at a time, after own gear and only while
the game is closed. It is built again when its paint, the builder (`STATION_BUILDER`) or a game file it was made from
changes. Orbital stations only: a city needs a reader of its own.

A planet's far view is one more unit of the same list (`planet-run.ts`): the paint bundle's `planets`
(`{ "<id>": { "system", "body", "recipe", "expect": { "land", "cloud" } } }`) names it, `station(<id>)` answers with
`files` `height`, `climate`, `depth`, `cover`, `ecology`, `terrain` and `weather`, the files the map's planet engine loads as `height.bin`,
`climate.bin`, `depth.bin`, `terrain.png` and `weather.png` (with a `radius` in the recipe also `coverage.bin`, `ecology.json` and `sites.json`, where the forests and the settlements are; with `closeUp` also the soil, the leaf and crown pictures and the tree: `soil.png`, `birch.png`, `crown.png`, `birch0.json`, `birch1.json`). In development `VOIDLOG_STATION_PAINT` names a
folder of paint files instead of the site's; a `paint.json` in it is taken as the whole bundle, planets included (the website's `scripts/paint/local-bundle.mjs` writes one).

## A station (`bake/station.mjs`)

`node bake/station.mjs <station id> <work folder>` builds one orbital station with the website's painter:
the helper's `station` job reads where everything stands, `mesh`, `entry`, `xml` and `tex` lay out the cache the
painter reads, and the painter writes the map's body files. `VOIDLOG_PAINT` names a folder holding the website's
`scripts/paint` and `data/paint` (with `meshoptimizer` installed); `VOIDLOG_LOCAL3D` and `VOIDLOG_ARCHIVE` as above.

Which of a station's containers count as its outside is a rule of ours, by name (`OUTSIDE` in
`bake/station-export.mjs`, or the paint file's `source.outside`).

An unpackaged app run with `VOIDLOG_STATION_DIR=<work folder>/out` shows these files in its map in place of the
server's. `check/app-map-shot.mjs` takes a picture of that.
