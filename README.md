# Ion

A quiet tiling workspace for coding agents. Press **New app**, or type `/ion` to your agent, and say what you want to see; it is built as a small live app beside the terminal.

## Install

On macOS or Linux, in a terminal:

    curl -fsSL https://raw.githubusercontent.com/elseform-tech/IO-N/main/scripts/install.sh | sh

Or take it from [the latest release](https://github.com/elseform-tech/IO-N/releases/latest): a `.dmg` for macOS, a `.deb` for Ubuntu and Debian, an `.AppImage` for other Linux systems. On Ubuntu prefer the `.deb`: there an AppImage has to run without Chromium's own sandbox, and the package brings `git` and `curl` along.

Ion is not yet known to Apple. After opening the `.dmg`, macOS says it could not check the app: open **System Settings > Privacy & Security** and press **Open Anyway**, once. Installing from the terminal avoids this.

You need neither Claude Code nor Codex beforehand; Ion helps to install one.

**Updates** come by themselves. Ion fetches a new version while you work and shows how much of it is here, then an icon glows at the top right: press it to relaunch into the new version. Your projects and conversations return. Nothing is installed until you press it. The `.deb` then asks for your password. The pulse icon shows Ion's version.

**Nightly** builds are the newest of `main`, tried on both systems but on nobody's real work. They update to later nightly ones. Put `-s nightly` after `sh` above, or pick one from [all releases](https://github.com/elseform-tech/IO-N/releases). To go back, install the latest release again.

## From source

    npm install
    npm start        # run from source
    npm run pack     # Ion.app (or an unpacked Linux build) in release/
    npm run dist     # dmg, or AppImage and deb
    npm test         # tiling, and when to make room for an app
    npm run test:app # drives real windows, side by side

To open a folder from any terminal, as in `ion .`, link the command that comes with Ion:

    mkdir -p ~/.local/bin && ln -s /Applications/Ion.app/Contents/Resources/app/src/shell/ion ~/.local/bin/ion

With the `.deb` it is in `/opt/Ion/resources/app/src/shell/ion`; an AppImage has no lasting place to link to.

`~/.local/bin` has to be on your `PATH`. From source, link `src/shell/ion` instead.

## How it behaves

- The first screen asks for a coding agent (Claude Code or Codex) and a project name, beside a small Ion that shows how it works. The project is a folder in `~/ion/projects`, a git repository from the start; the first is called `default` unless you say otherwise. Any other folder works too, and Ion adds nothing to it. With no agent on the computer, the screen only helps to install one: one button runs the agent's official installer, signs you in and adds Ion's plugin where the agent takes one. **Details** shows what those say, and opens by itself if one fails.
- A project is a folder with its own board of tiles. Hold `Ctrl` and tap `Tab` to look through projects, latest first, and let go to land. `Cmd+1` to `Cmd+9` go straight to a project, in the order they were opened. `Cmd+P` or the icon at the right opens the same row and keeps it open. Projects out of sight keep running.
- Ion's face at the top left is an n with an I and an O for eyes. It works when an agent works and turns amber when one is asking, in any project; press it, or `Cmd+J`, for the inbox: every agent with a question or a finished job, in any project. Open one there to see its screen and answer it without leaving the project you are in. When Ion is not in front, they also arrive as notifications, which the bell in the inbox turns off. Beside it is the project, a folder in its own colour; press that to switch.
- The picture at the top centre is the board. Hover to enlarge it, click a piece to focus it, drag a piece to rearrange, drag it out or press its cross to close it.
- Every app is under the apps icon (`Cmd+E`), with its name. Type to narrow the list. Pressing one opens it in the project you are in, and it works on that project's folder; it can be open in several. An app that is about one project has that project's name under it, and pressing it goes there. The clock shows an app's earlier versions, up to ten; press one to go back, which can itself be undone. The bin deletes an app permanently, everywhere, after a second press.
- Claude, Codex and a plain terminal each have an icon at the top right. `Cmd+N` starts the agent you used last.
- The pulse icon (`Cmd+I`) shows Ion's own version and each agent's version and what it is doing. It lights up when a newer version is out, or when the Ion plugin can be installed or updated in an agent you use here (once for each version of it); Ion only looks, and the update runs when you press Update.
- To get an app, press **New app** under the apps icon, or `Cmd+Shift+E`. Ion stands in the middle of a new tile and asks what to make; say it, or press one of its ideas. The app is made there in a thread of its own, so no agent has to be open, and Ion moves to the corner once it is there. A tile closed before that leaves nothing behind.
- To get one from an agent you are talking to, which then knows what you talked about, type `/ion` and what you want, as in `/ion a tide clock`, in Claude Code, or `@Ion a tide clock` in Codex. Installing Codex through Ion installs its plugin, which `@Ion` needs; if you had Codex already, press **Install Ion plugin** once in Getting Started or the Agents panel. When Ion comes with a newer one, the button there says **Update Ion plugin**. Asking for an Ion app in plain words works too.
- Every app has a small Ion in its top right corner, wearing something of its own, such as a hat or a sprout. Press it, or `Cmd+L`, and write what you need: a change, a repair or a question.
  - The app's own thread gets it: a conversation with Claude or Codex about that app only, which takes no tile and leaves your other agents alone. It can read the project but not change it. The small Ion works while it does and turns amber when it asks. Press it to see the thread, answer and write on; press it again to put it away.
  - The icons under the text choose the agent. Another can take over an app once the first has finished: it is told what you asked for before, and each keeps its own conversation. After the line come the agents already open in the project, for what needs their conversation or changes the project's own files. Ion hands it over once they are free.
  - A thread starts when you first write, is ended after ten minutes of rest, and is taken up again when you next need it, also after a restart.
- When the agent starts on a new app, Ion makes room for it, with what you asked for and a running clock, until the app lands there. Stopping the agent pauses it, and your next message wakes it. Changing an app, listing apps or asking about them makes no room.
- Codex asks once whether to trust Ion's hooks, which it passes for the session only. Without them Codex and its Ion tools still work, but Ion cannot tell when it is working or asking.
- A folder's colour is its identity. `cd` changes it.
- The bright line marks the tile that is listening. A line sweeping along a tile means an agent is working there, amber means it is asking, and a steady line means it has finished.
- Projects, tiles, apps and conversations with Claude and Codex return after a restart. A project's terminals start when you first visit it.
- Keyboard shortcuts are in the menu bar.

## How it works

[docs/architecture.md](docs/architecture.md) shows the parts and how they talk to each other. In short: the window in `src/ui/` draws, the main process has the power, and agents reach Ion through a private socket.

An app cannot fail in silence. Ion knows when a command fails, a site does not answer or a script breaks, and says why in plain words, whatever the app does. With nothing to show, the app's own icon cracks in two with the reason under it, and closes again once things work. When only a part is missing, one line under the app says so. An app can add what only it knows, with `ion.trouble`. The wording is in `src/main/trouble.js` and the drawing in `src/ui/tiles/notice.mjs`.

To add another coding agent, see [docs/agents.md](docs/agents.md). To change Ion itself, see [CONTRIBUTING.md](CONTRIBUTING.md).

Apps run in a sandbox with no network or file access of their own. What they can have:

- **Sites.** `ion.fetch` reaches only the sites an app lists, through Ion (`src/main/net.js`), once you have allowed them. Each says whether it only reads or also sends.
- **API keys.** You type a key into Ion, not into the app or the chat. It is kept encrypted (`src/main/keys.js`) and added to requests for its site as they leave, so the app and the agent never have it.
- **Commands.** Feeds run a command on a timer and hand its output to the app.
- **Their own notes.** `ion.save` and `ion.load`, so an app can open with what it last knew when there is no connection. They are the same in every project, except that an app with commands keeps separate notes in each. An app that gives up all its sites and commands starts with empty notes; the old ones come back when you allow it again.

Sites and commands wait until you press run, and any change to them asks again, going back a version included. Commands are allowed for one project at a time, since the same command reads other files in another folder; sites are allowed once for all. So does any change to the code of an app that has a key, may send, or has both a command and a site.

Data lives in `~/Library/Application Support/ion-workspace` or `~/.config/ion-workspace`.

## License

[MIT](LICENSE)
