# voidlog-local3d

A small helper that builds 3D input from the player's own game files, on the player's PC.

- Reads the game archive with ordinary file reads (no memory mapping). It never writes to the game folder.
- Writes only into the output folder it is given.
- Has no network code.
- Does nothing while the game runs, and stops if it starts or if the archive changes.
- Runs at the lowest priority, with a thread limit and a memory limit.

Built on [StarBreaker](https://github.com/diogotr7/StarBreaker) (MIT, `LICENSE-StarBreaker`; the text ships with the
program). `patches/starbreaker.patch` holds our changes.

```
node fetch-starbreaker.mjs
cargo build --release --locked
voidlog-local3d --archive <archive> --out <folder> --list <jobs.tsv> [--threads 4] [--max-memory-mb 2500] [--also-stop-for name.exe]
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

Progress is one JSON object per line on standard output. Exit codes: 0 done, 1 error, 2 some jobs failed,
10 stopped (game running or archive changed).

## Gear

`bake/builder.mjs` builds armour and guns one piece at a time: the helper stays open, exports a piece, `bake/gear.mjs`
turns them into the small files the figure draws. `bake/build-gear.mjs <set.tsv> <workDir>` builds a whole set this way. The set file has one item per line: class, `worn` or `rigid`,
`m`, `f` or `s`. Set `VOIDLOG_LOCAL3D` to the helper and `VOIDLOG_ARCHIVE` to the game archive. A development build
of the app shows the result with `VOIDLOG_GEAR_DIR=<workDir>/models`.

With the base undersuit in the set, `bake/head.mjs` also makes the real head of that body (`heads` in the manifest).
A set with both bodies (the undersuit once as `m` and once as `f`) gives both.

### In the app (development only)

`VOIDLOG_GEAR_BUILD=1` makes a development run of the app take its gear models from this builder instead of the server.
It is off by default, and a packaged app ignores it (the builder is not packed either). `VOIDLOG_GEAR_WORK` sets
where the models go (default: `gear-local` in the app's data folder). Names and pictures of items still come from the
server.

On foot, Org, Party and Body cams draw what is built and ask for the rest; the newest request is built first, and the
page redraws when a piece arrives. The helper is closed after 30 s without work.

**Nothing is built while the game runs.** Somebody met in gear that was never built shows, until the game is closed,
what the app shows today for a missing model: the figure without that piece (a bare head for a missing helmet), a
plain outline for a gun. With no body built yet there is no figure at all. Meeting unknown gear mid-game is the normal
case, so this needs an answer before it can ship. The app takes a recently written game log for a running game, so
building starts about two to three minutes after the game is closed.

**Memory** while building: the helper peaks at 1.56 GB and the baker at 0.55 to 0.74 GB, about 2.3 GB together on top
of the app; an idle helper holds about 0.9 GB. On a PC with 8 GB this happens only with the game closed, but other
programs can leave less than that free. The helper has a limit of 2500 MB and stops rather than grows past it (the app
tries three times); the baker has no limit. Not tried on an 8 GB PC, and nothing is tuned yet.

`check/app-build-shot.mjs` runs the built app with the switch on against a made-up server and writes down every request.

Built models are not thrown away when the game gets an update; that is still to do.

## A station (`bake/station.mjs`)

`node bake/station.mjs <station id> <work folder>` builds one orbital station with the website's painter:
the helper's `station` job reads where everything stands, `mesh`, `entry`, `xml` and `tex` lay out the cache the
painter reads, and the painter writes the map's body files. `VOIDLOG_PAINT` names a folder holding the website's
`scripts/paint` and `data/paint` (with `meshoptimizer` installed); `VOIDLOG_LOCAL3D` and `VOIDLOG_ARCHIVE` as above.

Which of a station's containers count as its outside is a rule of ours, by name (`OUTSIDE` in the script).

An unpackaged app run with `VOIDLOG_STATION_DIR=<work folder>/out` shows these files in its map in place of the
server's. `check/app-map-shot.mjs` takes a picture of that.
