# Contributing to Ion

Thank you for helping. Small, clear changes are the easiest to take in. For anything large, open an issue first. To talk something over, join the [Discord](https://discord.gg/TuVSS92BzJ).

## Set up

You need Node 22 or later, on macOS or Linux. Ion is developed on macOS; Linux is less tested.

    npm install
    npm start

To leave your own projects and apps alone, give Ion another data folder:

    ION_DATA=/tmp/ion-dev npm start

## Where things are

[docs/architecture.md](docs/architecture.md) explains the parts and how they talk to each other.

| To change | Look in |
|---|---|
| How something looks or behaves on screen | `src/ui/` |
| Shells, files, the network, approvals | `src/main/main.js` and the files beside it |
| What an agent is told, and its tools | `src/agent/` |
| How it is packaged, signed and released | [docs/releasing.md](docs/releasing.md) |
| Which agents Ion knows, or adding one | [docs/agents.md](docs/agents.md) |

## Before you send a change

    npm test           # quick, no window
    npm run lint       # mistakes, not taste
    npm run health     # long files, tangled functions and copied code
    npm run coverage   # the quick tests, and that they reach as much as before
    npm run test:app   # drives real windows, about a minute, needs a display

- Add a test for what you change.
- Every agent must do the same things in Ion. Where one cannot, [docs/agents.md](docs/agents.md) says so.
- An app's code, and anything a tile sends, is untrusted. Read "What is trusted" in the architecture guide before
  changing approvals, the sandbox, requests or keys.
- Ion has no framework and few dependencies. Please ask before adding one.

If a window test fails, run its file alone (`node --test test/window/board.test.mjs`). They can run out of time on a busy computer.

## The checks

GitHub runs all but the last of these for every pull request, and they must pass. The window tests run there too, but
cannot stop a merge until they have proved steady. Every night it also runs mutation tests, longer fuzzing, and a
measure of startup time and memory.

- **Health.** A function may have 15 ways through it and a file 450 lines, and no 50 tokens in a row (names, signs and
  words) may be a copy of code elsewhere in `src`, even with its variables renamed. What was over that when each check began is
  listed in `health.json`, and may shrink but not grow. After making something simpler, or testing more, run
  `npm run health -- --update` or `npm run coverage -- --update` to keep the gain.
- **Coverage** counts only files the quick tests load. It lists the rest, which only the window tests reach.
- **Invariants** (`test/invariants.test.mjs`) try made-up input against what must always hold, such as that a key never
  reaches another site. A failure prints the smallest case. `FUZZ_RUNS=5000` tries longer.
- **Scaling** (`test/scaling.test.mjs`) counts steps rather than time, so a slow computer changes nothing.
- **Mutation** (`npm run test:mutation`) breaks the code on purpose and lists what no test noticed. It is slow.

## Reporting a problem

Say what you did, what you expected and what happened, with your system and the versions of Ion and the agent.
Help > Show Log finds the log, which holds no prompts, terminal contents or keys. Read it before you attach it.
For a security problem, do not open a public issue; write to the owner privately.

## Variables

For development and tests. Nobody needs them to use Ion.

| Variable | |
|---|---|
| `ION_DATA` | The data folder |
| `ION_DIR` | The folder to open when there is no project yet |
| `ION_PROJECTS` | Where projects made by name go, instead of `~/ion/projects` |
| `ION_FIRST_TILE` | `shell` opens that folder with a plain terminal instead of an agent |
| `ION_AGENTS` | A file of pretend agents, so nothing real is installed or updated |
| `ION_BACKGROUND` | Windows never take the keyboard, and Ion looks for no update of its own |
| `ION_UPDATES` | An address to get Ion's own updates from instead of GitHub |
| `ION_APP` | Run the window tests on a packaged build: the path of its program |
| `FUZZ_RUNS` | How many cases each invariant is tried on; 100 if not set |
| `SHOTS` | A folder where the window tests save pictures |
