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
