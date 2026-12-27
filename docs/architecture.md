# How Ion is built

Ion is an Electron app. It tiles real terminals running coding agents, beside small apps those agents make.
Ion has no AI of its own.

```
┌─ Window (src/ui) ────────────────────────────────┐
│  tiling, projects, inbox, terminals (xterm.js)   │
│  ┌─ An Ion app ────────────┐                     │
│  │ a sandboxed frame       │                     │
│  └──────────┬──────────────┘                     │
└─────────────┼────────────────────────────────────┘
              │ messages, then calls through preload.js
┌─ Main process ───────────────────────────────────┐
│  shells, files, network, keys, approvals         │
└──────┬──────────────────────────▲────────────────┘
       │ a terminal (pty)         │ hooks and tools, over a private socket
┌──────▼──────────────────────────┴────────────────┐
│  zsh or bash → claude or codex → agent/mcp.mjs   │
└──────────────────────────────────────────────────┘
```

## The parts

- `src/main/main.js` starts everything and connects it
- `src/main/window.js` the window and its limits
- `src/main/menu.js` the menu, and with it every shortcut
- `src/main/calls.js` everything the window may ask for
- `src/main/state.js` projects, tiles and preferences, kept between runs
- `src/main/terminals.js` shells, and what the agents report through their hooks
- `src/main/files.js` saving that a crash cannot spoil, and what to do with a damaged file
- `src/main/log.js` the log, and what must never be in it
- `src/main/ui-files.js` the only files the window can load
- `src/main/agents.js` the agents Ion knows, their versions, and how to install or update them
- `src/main/updates.js` Ion's own updates: found and fetched in the background, put in place when the user relaunches
- `src/main/apps.js` app storage, versions, approval, and approved commands on a timer; `app-page.js` the sandboxed page an app runs in
- `src/main/picture.js` a picture of an app for the agent that writes it, taken of a copy with made-up data that can reach nothing
- `src/main/net.js` requests made for apps, to the sites the user allowed
- `src/main/keys.js` the user's API keys, encrypted
- `src/main/trouble.js` why a command failed, in plain words
- `src/main/bridge.js` the private socket, and the per-session MCP and hook settings
- `src/main/conversation.js` what the user and an agent lately said, from that agent's own record, for an app's thread that asks
- `src/main/threads.js` the conversation each app has with an agent, and what another agent is told when it takes over
- `src/main/projects.js` projects by name, in `~/ion/projects`, each with git
- `src/main/preload.js` the only calls the window can make to the main process
- `src/shell/` runs the user's own zsh or bash files, then attaches Ion to `claude` and `codex`; global config is never changed. `ion` there opens a folder from any terminal
- `src/agent/` the MCP server, the plugins that hold the `/ion` command, and `design.md`, the design language apps follow
- `src/ui/` the interface. `main.mjs` is the top edge and what arrives from the main process; `board.mjs` holds the projects
  and their tiles, and is the only file that changes them; `threads.mjs` runs the agent of an app's own thread, out of sight; `says.mjs` shows what agents report; `previews.mjs` takes pictures of apps. Then there is tiling in `layout.mjs`, colours and icons in `look.mjs`, what panels and tiles are put together from in `parts.mjs`, small live drawings in `mini.mjs`, the
  face in `brand.mjs`, what fills a tile in `tiles/`, what opens over the board in `panels/`, and Getting Started in `welcome/`

## How an agent and Ion talk

Both ways use the same socket, which only the user can reach.

- **Hooks** tell Ion what the agent is doing: a prompt was sent, permission is needed, it has finished. `terminals.js`
  turns them into the states seen on tiles, the face and the inbox.
- **Tools** let the agent act. One in the project can open, close, read and list Ion apps, and pass on what the user wants of one. An app's own thread writes that app.

[agents.md](agents.md) has the details.

## When an app is asked for

1. The user presses New app, or tells an agent, which passes it on (`handOver` in `main.js`). Either way Ion opens an empty app on a tile of its own.
2. The app's own thread starts there, writes the app and calls `update_ion_app`.
3. `mcp.mjs` sends that through the socket, and `apps.js` saves it.
4. The window shows it in a sandboxed frame.
5. If it needs commands or sites, it waits until the user presses run.
6. Its commands then run on a timer in the project's folder, and what they print is sent to the app.

## What is trusted

- **An app's code is not.** It has no network and no files. It can only ask Ion, which checks every request.
- **Whatever comes from a tile is not.** Any program there can write to the socket.
- **An approval covers exactly what was shown:** the commands, how often, the folder and the sites. Any change asks
  again. Where an app has a key, may send, or has both commands and a site, its code is covered too.
- **An app cannot speak to an agent.** The small Ion on its tile is drawn outside the sandbox, and only what the user writes there, or tells an agent to pass on, is sent.
- **An app's own thread is kept to that app.** Ion refuses its changes to any other (`keepTo` in `bridge.js`), and the agent's own sandbox keeps the project as it is. It can use the internet, but not reach other programs on this computer, through which it could get around that.
- **An app's own thread ends with its limits.** What still arrives from one that was closed is refused.
- **Nobody's change to an app is lost.** An agent says which version its change is based on, and Ion refuses it if the app has changed since.
- **An agent cannot approve.** When an agent opens an app that needs leave, it waits for the user.
- **Keys are added as a request leaves.** Neither the app nor the agent sees them.
- **Terminals are not sandboxed.** An agent there can do what the user can, within its own permission questions.

## What is kept

In `~/Library/Application Support/ion-workspace`, or `~/.config/ion-workspace` on Linux:

| | |
|---|---|
| `state.json` | Projects, tiles, sessions, the few preferences, and for each app's thread the last twelve things you asked in it |
| `apps/<id>/` | An app's code, what it needs, its notes, and up to ten earlier versions |
| `approvals.json` | What the user has allowed |
| `keys.json` | API keys, encrypted by the system |
| `ion.log` | What went wrong, for bug reports. It is never sent anywhere |
| `*.damaged` | A file Ion could not read, moved aside so that nothing is lost |
