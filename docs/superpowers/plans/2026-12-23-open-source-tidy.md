# Open Source Tidy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Ion easy for a new contributor to find their way around, run, change safely and report problems with.

**Architecture:** Files move into folders that match how Ion runs. `main.js` and `ui/main.mjs` are then split by job, with every shared variable owned by one file. Saving and logging each get one small module.

**Tech Stack:** Electron 45, plain JavaScript (CommonJS in the main process, ES modules in the UI), `node --test`, playwright-core.

**Spec:** `docs/superpowers/specs/2026-12-23-open-source-tidy-design.md`

## Global Constraints

- No new dependencies, framework, TypeScript, bundler, database or settings file.
- The format of saved data does not change.
- What Ion does and how it looks does not change, other than Help > Show Log and safer saving.
- The log never holds prompts, terminal contents, what apps receive, keys, or arguments of commands.
- Each task is a branch from `main`, merged when `npm test` and `npm run test:app` pass. A window test that fails is run
  again alone three times before it is put down to load.

## Review Focus

- `state.json` is damaged: Ion starts at the welcome screen, and the damaged file is still there. (Task 4)
- The disk is full or the folder is read-only while saving: the old file is intact, and Ion does not crash. (Task 4)
- A second damaged file of the same name: it replaces the earlier `.damaged`, and Ion still starts. (Task 4)
- A UI address with `..`, encoded slashes or an unknown folder: 404. (Task 2)
- A feed command fails with a secret in its arguments: the secret is not in the log. (Task 4)

### Task 1: Open source basics (branch `contributor-basics`)

**Files:** Create `CONTRIBUTING.md`, `docs/architecture.md`, `.github/workflows/test.yml`. Modify `README.md`,
`docs/agents.md`, `AGENTS.md`. `LICENSE` and `license` in `package.json` wait for the owner's choice.

- [x] Write `docs/architecture.md` from "How it works" in the README; leave a short summary and a link there.
- [x] Write `CONTRIBUTING.md`; move the table of `ION_*` variables into it from `docs/agents.md`.
- [x] Workflow: on pull requests and pushes to `main`, `macos-latest`, Node 26, `npm ci`, `npm test`.
- [x] Every path named in the docs exists. Both test suites pass. Commit, merge.

### Task 2: Move files (branch `move-files`)

**Files:** `src/*.js` to `src/main/`; `src/ui/` files into `tiles/`, `panels/` and `welcome/` as in the spec. Create
`src/main/ui-files.js`, `test/ui-files.test.mjs`.

**Interfaces:** Produces `uiFile(pathname: string) -> string | null` in `src/main/ui-files.js`: the absolute path of a
UI or vendor file, or null. It does not need Electron, so it can be tested on its own.

- [x] Failing test, `the window is given only its own files`: `/`, `/style.css`, `/tiles/terminal.mjs` and
  `/vendor/xterm.mjs` give files that exist; `/../main/main.js`, `/%2e%2e/main/main.js`, `/tiles/../../main/main.js`,
  `/other/x.mjs`, `/tiles/x/y.mjs` and `/vendor/other.mjs` give null.
- [x] `git mv` the files; fix `package.json`, `__dirname` paths, imports, tests and docs. Write `uiFile`.
- [x] Both suites pass. `npm run pack`, then the window tests with `ION_APP`. Commit, merge.

### Task 3: Split `main.js` (branch `split-main`)

**Interfaces:** Produces, in `src/main/`:

- `state.js`: `openState({ dir, snapshot }) -> { state, save(), stop(), remember(dir), projectOf(tile), numbered(), seatApps(isApp) }`.
  `stop()` writes a last time, after which `save()` does nothing.
- `window.js`: `openWindow({ bounds, background, send }) -> BrowserWindow`, and `serveUI(req) -> Response`.
- `menu.js`: `buildMenu({ names, send, openFolder }) -> Menu`.
- `calls.js`: `answerCalls({ win, send, store, agents, apps, terminals, background, refreshMenu, pickFolder })`. The check that a call
  comes from the window's main frame is here, once.

- [x] Move the code as it is. `main.js` keeps start, wiring, the bridge's answers and quitting.
- [x] Both suites pass. Commit, merge.

### Task 4: Safe saving and the log (branch `safe-saving`)

**Files:** Create `src/main/files.js`, `src/main/log.js`, `test/files.test.mjs`, `test/log.test.mjs`,
`test/window/damaged.test.mjs`. Modify `state.js`, `apps.js`, `keys.js`, `agents.js`, `main.js`, `menu.js`.

**Interfaces:** Produces `write(file, text, { mode } = {})` and `read(file) -> any | null` in `files.js`; in `log.js`,
`openLog(dir)`, `log(level: 'info' | 'warn' | 'error', message: string)` and `logFile() -> string`. Before `openLog`,
`log` does nothing. Neither `log` nor a failed save ever throws into the caller's timer or window event.

- [x] Failing tests for `files.js`: `a damaged file is kept, and read as nothing`; `a second damaged file replaces the
  first`; `a write that fails leaves the old file`; `a private file stays private` (mode 0600); `no temporary file is left`.
- [x] Failing tests for `log.js`: `a line has its time, level and message`; `past 1 MB the log starts afresh` (the old one is
  `ion.old.log`); `a log that cannot be written stops nothing`.
- [x] Failing test, in `test/apps.test.mjs`: `a failed command leaves no arguments in the log`.
- [x] Failing window test: `a damaged layout is kept, and Ion starts at the beginning`.
- [x] Implement, use both in the files above, and add Help > Show Log (`shell.showItemInFolder`).
- [x] Both suites pass. `npm run pack`, then the window tests with `ION_APP`. Commit, merge.

### Task 5: Split `ui/main.mjs` (branch `split-ui`)

**Interfaces:** Produces `src/ui/board.mjs`, the only file that changes the projects, the one on show, the tiles and the
apps, and `src/ui/previews.mjs` with `createPreviews({ ... }) -> { ready(cover, patience), photograph(after), refresh() }`.
Other files read through what `board.mjs` exports. `main.mjs` keeps the toolbar, panels, events and start.

- [x] Move the code as it is, then remove what is no longer used.
- [x] Both suites pass. `npm run pack`, then the window tests with `ION_APP`. Look at the real window. Commit, merge.
