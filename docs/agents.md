# Agents in Ion

How Ion connects to a coding agent (a harness), and what to do to add one. The rule: **every agent does the same
things in Ion**. Where an agent cannot do something itself, Ion makes up the difference, or the table below says so.

`npm test` checks each agent against this list and names the file that is missing something.

## What every agent has

| What the user gets | How it works |
|---|---|
| A button, setup, install, sign-in, version, update | The catalog, `src/main/agents.js` |
| Ion's own tools, with no permission question | The wrapper, `src/shell/agents.sh`, passes the MCP server (`src/agent/mcp.mjs`) and pre-approves those tools only |
| Apps that work in any project, a warning when one looks tied to where it was made, and its own version for a project that needs one | The tool descriptions and results, `src/agent/mcp.mjs` and `ties` in `src/main/apps.js`. A tool acts on the project its tile is in |
| Undoing a change to an app, and knowing how it is doing | `revert_ion_app` and `get_ion_app`, under the same approval as an update. Results give the reason a command failed, whether the app is blank, and trouble it reports. It all stays on this computer |
| `/ion a tide clock` | A command where the agent allows one; otherwise `slash` in the catalog |
| Working, asking and finished: the face, the tile's edge, the inbox, notifications | Hooks, `src/main/bridge.js`, read in `src/main/terminals.js`. The inbox shows the agent's own screen and passes on what is typed (`src/ui/panels/peek.mjs`), so any kind of question can be answered there |
| Room for a new app from the moment the agent starts on it, which rests when the agent is stopped. None for a change, a list or a question | The agent calls `prepare_ion_app`, as only it can tell what a prompt wants; the hooks pause the room and take it back. If it forgets, the app still opens when it is ready |
| A thread for each app, on its own tile | The wrapper limits the agent when `ION_THREAD` is set: it can read the project and change nothing in it, whatever the user's own settings allow. What is asked is given as it starts, in `$ION_ASK`. `mcp.mjs` tells it what it is there for, and Ion refuses its changes to other apps |
| Asking an agent in the project about an app | Ion types into the agent's message box (`src/ui/courier.mjs`), only when the hooks say it is free and the box is seen to be empty (`clear` in `terminal.mjs`: `›`, `❯` or `>`, the cursor right after it, then at most dim text). If the hooks say nothing, as in Codex before its first prompt or untrusted, Ion leaves Enter to the user |
| The conversation back after a restart | `resume` in the catalog, with the session id from the hooks |
| Its likeness in Getting Started | `src/ui/welcome/likeness.mjs` |

## How the agents differ

| Agent | `/ion` | Being stopped | Hooks | Tools approved by |
|---|---|---|---|---|
| Claude Code | A plugin for the session (`src/agent/plugin`) | Worked out from its transcript and a still screen (`doubt` in `terminals.js`) | A settings file for the session | `--allowedTools` |
| Codex | `@Ion`, from a plugin (`src/agent/codex`) that the user adds with a button. Codex reads plugins only from its own settings, so this one thing cannot be done per session. `/ion` works too: Codex refuses unknown commands, so Ion puts a space before it as it is sent (`asksIon` in `terminal.mjs`) | Reported by its `Interrupt` hook | `-c hooks=…`; Codex asks the user once to trust them | `default_tools_approval_mode` |

How the thread of an app is limited:

| Agent | By | Worth knowing |
|---|---|---|
| Claude Code | No editing tools, no MCP servers but Ion's, and its sandbox for commands, which it may not leave and which can write in no open project nor in the home folder (`limited` in `bridge.js`) | On Linux the sandbox needs `bubblewrap` and `socat`. Without them the thread does not start, and Ion shows why |
| Codex | `sandbox_mode="read-only"` and `approval_policy="never"` | Its commands have no network, so it cannot try one such as `gh`. The app can still use it |

## Rules

- **Never change the user's own configuration.** Everything is passed for one session, by flag or variable. An agent started outside Ion must behave as if Ion were not there. The one exception is a plugin, added when the user presses Install, Sign in or Install Ion plugin.
- **Look native.** Use the agent's own lists and commands. Draw nothing over its screen.
- **Never switch off an agent's safety checks.** For example, `--dangerously-bypass-hook-trust` would also trust the hooks of any project that is opened. Let the agent ask, and explain it in `note`.
- **Approve only Ion's own tools.** They open sandboxed apps. The commands an app wants to run and the sites it wants to reach are approved in Ion, by the user, and again when an agent rather than the user reopens the app. API keys are typed into Ion, never into the agent.
- **Keep text the user is asked to trust the same every time.** Put what varies in variables such as `$ION_SOCKET`, or they are asked again at each start.
- **Whatever comes from a tile is untrusted.** Any program in it can post to the socket. A session id becomes part of a command, so it goes through `opening` in `terminals.js`.
- **The wrapper adds nothing to the output** and passes on the exit code. Subcommands such as `update` go straight to the agent.
- **Installing, signing in and updating** run the agent's official command, and only when the user presses the button.

## Adding one

1. **`src/main/agents.js`**: add an entry. The id is the name of its command.

   | Field | |
   |---|---|
   | `name`, `short` | Full name, and the one for buttons and notifications |
   | `account` | Whose account you sign in with, as in "your ChatGPT account" |
   | `install`, `signin` | Official commands. They run in a terminal behind Details, which opens if they fail |
   | `login` | Arguments that print whether it is signed in. `signedOut` in `check()` must recognise the answer |
   | `update` | Arguments that update it |
   | `feed`, `channel` | JSON with the newest version (`latest` or `version`), and which release channel this user follows. Optional: `channel` |
   | `resume` | The command that goes back to a session |
   | `ask` | How it is asked for an app in Getting Started, if not `/ion` |
   | `plugin` | How to put Ion in the agent's own list, if that needs an install. Installing the agent through Ion, or signing in to it there, does this too: `id`, `version`, `files` (a folder in `src/agent`), `list` and `add`. Raise `version` here and in the plugin when it changes, and users are offered it again |
   | `slash` | `'space'` if it refuses unknown commands but accepts them after a space. |
   | `ctrlEnter` | `true` if Ctrl+Enter means something other than Enter, as Claude's "send now". It is then passed on as such; Shift+Enter always is |
   | `interrupts` | `true` if a hook reports being stopped |
   | `note` | One line for setup, if its first start asks the user something |

2. **`src/shell/agents.sh`**: add a wrapper function with its name. Call `_ion_ran <id>` before and `_ion_ran ''` after, and call the real program as `_ion_<id>`. With `ION_THREAD` set, add what keeps it from changing anything in the folder. The zsh and bash files pick up new ids by themselves.
3. **`src/main/bridge.js`**: make its hooks run `tell('<id>')`, which posts the event's JSON to Ion. Ion expects `hook_event_name`, `session_id`, and:

   | Event | Fields used |
   |---|---|
   | `SessionStart` | `source` |
   | `UserPromptSubmit` | `prompt` |
   | `PermissionRequest` | `tool_name`, `tool_input` |
   | `PostToolUse` | |
   | `Interrupt` | (if it has one) |
   | `Stop` | `last_assistant_message` |
   | `SessionEnd` | |

   If the agent uses other names, translate them in its own hook or plugin, not in `terminals.js`.
4. **`src/ui/look.mjs`** and **`src/ui/welcome/likeness.mjs`**: its icon (one path, 24 by 24) and how it looks. Colours of its own go under "Likenesses" in `style.css`.
5. **This file**: a row under "How the agents differ".
6. **Tests**: run `npm test`, add the id to the loop in `test/window/inbox.test.mjs`, then run `npm run test:app`.
7. **Try the real program**, which no test here does. In a tile: ask for an app with `/ion`; make it ask permission while you are in another project; press Esc while an app is being made; quit Ion and open it again; start it from its button and by typing its name; ask for a change on an app's tile, with its box empty and with a draft in it; make a new app with **New app**; ask for a change in the app's own thread, then ask it there to write a file in the project, which has to fail. Use a separate settings folder for the agent, such as `CODEX_HOME`, so that your own is not touched.

The buttons, setup, the status panel, the inbox, notifications and the menu need no changes.

## Settings

| Setting | Where it is kept |
|---|---|
| Notifications on or off, the last agent used, projects, tiles, sessions | `state.json` in Ion's data folder |
| Model, permissions, account | The agent's own settings. Ion does not copy them |

The variables used for development and tests are in [CONTRIBUTING.md](../CONTRIBUTING.md).
