# Ion

A quiet tiling workspace for Claude Code. Type `/ion` and what you want to see; Claude builds it as a small live app beside the terminal.

    npm install
    npm start        # run from source
    npm run pack     # Ion.app (or an unpacked Linux build) in release/
    npm run dist     # dmg or AppImage
    npm test         # tiling
    npm run test:app # drives the real window

## How it behaves

- The picture at the top centre is the window. Hover to enlarge it, click a piece to focus it, drag a piece to rearrange, drag it out or press its cross to close it.
- Closed apps wait beside the picture as their own icons. Right-click one to delete it; deleted apps go to `trash/` in the data folder.
- A folder's colour is its identity. `cd` changes it. The folder icon opens Claude somewhere else.
- The bright line marks the tile that is listening. A line sweeping along a tile means Claude is working there, amber means it is asking, and a steady line means it has finished.
- Tiles, apps and Claude conversations return after a restart.
- Keyboard shortcuts are in the menu bar.

## How it works

- `src/main.js` window, menu, wiring
- `src/terminals.js` shells, and Claude's state from its hooks
- `src/apps.js` app storage, sandbox, and approved commands on a timer
- `src/bridge.js` the private socket, and the per-session MCP and hook settings
- `src/shell/` runs your own zsh or bash files, then attaches Ion to `claude`; global config is never changed
- `src/agent/` the MCP server, the `/ion` command, and `design.md`, the design language apps follow
- `src/ui/` the interface, with its own tiling in `layout.mjs`

Apps have no network or file access. The commands that feed them run only after the user presses run, and any change to them asks again.

Data lives in `~/Library/Application Support/ion-workspace` or `~/.config/ion-workspace`. `prototype/` is the earlier throwaway version.
