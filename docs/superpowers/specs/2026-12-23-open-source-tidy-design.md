# Making Ion easy to contribute to

Status: approved on 23 December 2026.

## Why

Ion is going to be open source. Someone new should be able to find their way around, run it, change it safely and
report a problem usefully. Clear and simple comes before clever.

## Goals

- The folders match how Ion runs: what has power, what is seen, what agents get, what shells get.
- No file mixes unrelated jobs.
- A crash or a damaged file does not lose the user's projects.
- A bug report can come with a log.
- The basics of an open source project are there.

## Not goals

- No change to what Ion does or how it looks, other than the log's menu item and safer saving.
- No framework, TypeScript, bundler, database, logging library or settings file.
- No change to the format of saved data. Existing projects and apps open as before.

It has failed if a contributor has to learn new machinery, or if a user loses anything by updating.

## Approaches

| | Trade-off |
|---|---|
| **Tidy in steps (chosen)** | Moves files, then splits the two that do too much. Each step is small and tested |
| Only add docs and a license | No risk, but `main.js` and `ui/main.mjs` stay hard to enter |
| Restructure around packages, with SQLite | Room to grow, but more to learn and maintain, for data that is about 100 KB today |

SQLite is worth another look if Ion gains searchable history, feed results over time, unlimited versions, or several
processes writing the same data.

## Structure

```
ion/
├── README.md  LICENSE  CONTRIBUTING.md  AGENTS.md  CLAUDE.md
├── .github/workflows/test.yml
├── docs/
│   ├── architecture.md     how the parts connect
│   └── agents.md           adding a coding agent
├── src/
│   ├── main/               files, shells, network
│   │   ├── main.js         start and wiring only
│   │   ├── window.js       the window, and serving the UI       (from main.js)
│   │   ├── menu.js         menu and shortcuts                   (from main.js)
│   │   ├── calls.js        what the UI may ask for              (from main.js)
│   │   ├── state.js        projects and layout                  (from main.js)
│   │   ├── files.js        safe writes and backups              (new)
│   │   ├── log.js          one log file                         (new)
│   │   └── agents.js  apps.js  bridge.js  keys.js  net.js  preload.js  terminals.js  trouble.js
│   ├── ui/                 what is seen; no direct system access
│   │   ├── index.html  style.css
│   │   ├── main.mjs        start and events only
│   │   ├── board.mjs       projects and their tiles             (from main.mjs)
│   │   ├── previews.mjs    pictures of apps                     (from main.mjs)
│   │   ├── layout.mjs  look.mjs  brand.mjs  mini.mjs  arm.mjs
│   │   ├── tiles/          terminal, app-tile, forming, notice
│   │   ├── panels/         drawer, inbox, peek, status, map, switcher
│   │   └── welcome/        welcome, tour, likeness
│   ├── agent/              given to Claude and Codex (stays)
│   └── shell/              attaches Ion to zsh and bash (stays)
└── test/                   as now, with new paths
```

`apps.js` stays whole. It is long but about one subject, and it holds the approval rules, which are easier to check in
one place.

## Steps

`npm test` and `npm run test:app` pass before each step is merged.

### 1. Open source basics

- `LICENSE`, and `license` in `package.json`.
- `CONTRIBUTING.md`: set up, run, test, where things are, and the rule that every agent does the same things.
- `docs/architecture.md`: the parts, how an agent talks to Ion, what happens when an app is asked for, and the security
  rules. "How it works" in the README becomes a short link to it.
- One table of the `ION_*` variables a person may set. It moves from `docs/agents.md` to `CONTRIBUTING.md`.
- GitHub runs `npm test` on macOS for every pull request. The window tests stay local at first: they need a display,
  and `board` failed now and then. (Found since: the pointer of whoever was using the computer reached the test windows.)

### 2. Move files

Moves and path fixes only, so that history follows the files. What needs changing:

- `main` in `package.json`.
- The paths to `agent/`, `shell/`, `ui/` and `preload.js` in `main.js`, `bridge.js`, `agents.js` and `terminals.js`.
- `serveUI`, which accepts only plain file names. It will accept one folder level, from a fixed list
  (`tiles`, `panels`, `welcome`), so a request still cannot leave `src/ui`.
- Imports in the UI and the tests, and the paths named in the README, `docs/agents.md` and `AGENTS.md`.

### 3. Split `main.js`

Into `window.js`, `menu.js`, `calls.js` and `state.js`, as above. `main.js` creates the parts and passes each what it
needs. The check that calls come only from Ion's own window stays in one place, in `calls.js`.

### 4. Safe saving and the log

**`files.js`** has two functions:

- `write(file, text, options)` writes a temporary file beside the real one, then renames it over it. It keeps the file
  mode, which matters for `keys.json` (0600).
- `read(file)` returns the JSON, or null if there is no file. If the file is damaged, it is renamed to
  `<name>.damaged`, the log says so, and null is returned.

Used for `state.json`, `approvals.json`, `keys.json`, and each app's files, notes and versions. Today a damaged
`state.json` looks like a first run and is later overwritten.

An app's `manifest.json` and `index.html` remain two files, so a crash between them can still leave them mismatched.
This is accepted: it is rare, and the version before is saved first.

**`log.js`** appends lines of time, level and message to `ion.log` in Ion's data folder. Past 1 MB, the file becomes
`ion.old.log` and a new one starts. It records starts and stops, damaged files, apps skipped, failures in agent installs
and updates, and unexpected errors in the main process and the window.

It never records prompts, terminal contents, what apps receive, keys, or the arguments of commands. Nothing is sent
anywhere. A menu item, Help > Show Log, shows the file in Finder.

### 5. Split `ui/main.mjs`

The riskiest step, so it is last and on its own. `board.mjs` owns the shared variables (the projects, the one on show,
the tiles and the apps) and is the only file that changes them. Others use its functions. `previews.mjs` takes the
pictures. `main.mjs` keeps the toolbar, the panels, events and start.

## Tests

- The existing tests cover steps 2, 3 and 5. They change only in their paths.
- New for step 2: the UI server refuses paths outside its folders.
- New for step 4: a damaged file is kept and Ion still starts; a write that fails leaves the old file; `keys.json` stays
  0600; the log starts afresh past 1 MB.
- After steps 2 and 4: build with `npm run pack`, then run the window tests on that build with `ION_APP`.

## Before the first push

- **License.** The owner's choice. MIT is suggested: short, well known, and few conditions.
- **Author email.** Every commit carried a name made from the owner's computer. The history was rewritten on
  23 December 2026 to use `cutedandelion@ion-dev`, before anything was pushed.

## Afterwards, each on its own

1. **App health and undo for agents.** `get_ion_app` lists earlier versions and can return one. A new
   `revert_ion_app` goes back to one, under the same approval rules as an update. Results also say whether the app is
   blank after an error, its `ion.trouble` message, Ion's plain reason for a failed command, and the current version. Nothing is sent
   anywhere. `docs/agents.md` and the list of approved tools change with it, for Claude and Codex alike.
2. **`ion <folder>`**, to open a project from a terminal.

## Left to the builder

The exact functions each new file offers, the wording of log lines and docs, and the order of moves within a step.
