# Working on Ion

- `README.md`: what Ion does and where things are.
- `docs/architecture.md`: the parts, how they talk, and what is trusted.
- `docs/agents.md`: how coding agents connect. Read it before changing anything about Claude Code, Codex or a new agent. Every agent must do the same things in Ion.
- `src/agent/design.md`: how Ion apps look.
- Work on a branch. Merge to `main` when `npm test` and `npm run test:app` pass.
