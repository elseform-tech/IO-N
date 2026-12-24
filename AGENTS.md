# Working on Ion

- `README.md`: what Ion does and where things are.
- `docs/architecture.md`: the parts, how they talk, and what is trusted.
- `docs/agents.md`: how coding agents connect. Read it before changing anything about Claude Code, Codex or a new agent. Every agent must do the same things in Ion.
- `src/agent/design.md`: how Ion apps look.
- Work on a branch and open a pull request: GitHub takes changes to `main` in no other way, and only once `check` passes. Before that, see that `npm run lint`, `npm run health`, `npm run coverage` (which runs the quick tests) and `npm run test:app` pass. `CONTRIBUTING.md` explains them. Do not raise a limit in `health.json` to get past one.
