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
| `/ion a tide clock` | A command where the agent allows one; otherwise `slash` in the catalog. The agent does not write the app: it passes on what the user wants (`create_ion_app` and `update_ion_app`, both `ask_ion` on the socket), Ion opens the tile and starts the app's own thread there, and the agent carries on. The same as pressing **New app**, or Ion on the app |
| Working, asking and finished: the face, the tile's edge, the inbox, notifications | Hooks, `src/main/bridge.js`, read in `src/main/terminals.js`. The inbox shows the agent's own screen and passes on what is typed (`src/ui/panels/peek.mjs`), so any kind of question can be answered there |
| A thread for each app, on its own tile, the only place where apps are written | The wrapper limits the agent when `ION_THREAD` is set: it can read the project but not the rest of the home folder or `.env` files, use the internet and write in a scratch folder of its own (`$ION_SCRATCH`), and change nothing in the project, whatever the user's own settings allow. What is asked is given as it starts, in `$ION_ASK`. `mcp.mjs` tells it what it is there for: the app goes on its tile first and is checked there. It does not get `/ion`, which tells an agent to pass the request on. Ion refuses its changes to other apps |
| The thread knows what the user means by "the numbers we talked about" | `read_conversation` gives the thread the latest of what was said with the agent last written to in the project, read from that agent's own record (`transcript_path` in the hooks, `src/main/conversation.js`). Their words only, up to 16,000 characters, and only when the thread asks for it. A new agent's record needs a line in `lineOf` |
| The thread sees the app it writes | `look_at_ion_app` gives it a picture (an MCP image) and the errors of a copy, opened out of sight in any size, with data the agent makes up. The user's tile, and what their commands and sites gave, are never in it: `picture.js` |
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
| Claude Code | No editing tools, no MCP servers but Ion's, and its sandbox for commands, which it may not leave and which can write in no open project nor in the home folder (`limited` in `bridge.js`). Its tools for files do not go through the sandbox, so rules close `.env` files and the hidden files of the home folder to those | A new site is asked about, or judged by Claude's own auto mode. On Linux the sandbox needs `bubblewrap` and `socat`. Without them the thread does not start, and Ion shows why |
| Codex | A permission profile given for the session, `approval_policy="never"`, and none of the user's plugins, apps or other MCP servers, which run outside those limits. If Codex cannot list them the thread does not start | The internet goes through Codex's own filter (`features.network_proxy`). Never leave that out: without it commands reach every socket on the computer, Docker's and Ion's own among them, and could change the project through those. No site is asked about. Codex runs itself again within the limits, so its own program stays readable and is started by its real path. A Codex too old for profiles, or that cannot run within them, gets `sandbox_mode="read-only"`, with no internet |

What an agent in the project passed on (`$ION_PASSED`) gets no internet from any agent, by command or by its own web tools: the one that passed it on may have none itself, and could be tricked into sending things out this way. The thread has it once the user writes on the tile and it starts anew. What was passed on is still in that conversation then.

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
   | `plugin` | How to put Ion in the agent's own list, if that needs an install. Installing the agent through Ion, or signing in to it there, does this too: `id`, `version`, `files` (a folder in `src/agent`), `list` and `add`. Raise `version` here and in the plugin when it changes, and users are offered it again |
   | `slash` | `'space'` if it refuses unknown commands but accepts them after a space. |
   | `ctrlEnter` | `true` if Ctrl+Enter means something other than Enter, as Claude's "send now". It is then passed on as such; Shift+Enter always is |
   | `interrupts` | `true` if a hook reports being stopped |
   | `note` | One line for setup, if its first start asks the user something |

2. **`src/shell/agents.sh`**: add a wrapper function with its name. Call `_ion_ran <id>` before and `_ion_ran ''` after, and call the real program as `_ion_<id>`. With `ION_THREAD` set, add what keeps it from changing anything in the folder or reaching other programs on the computer, and lets it use the internet and write in `$ION_SCRATCH`. The zsh and bash files pick up new ids by themselves.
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
7. **Try the real program**, which no test here does. In a tile: ask for an app with `/ion`; see that it is free again while the app is made; make it ask permission while you are in another project; quit Ion and open it again; start it from its button and by typing its name; make a new app with **New app**; ask for a change in the app's own thread, then ask it there to write a file in the project and to reach `$ION_SOCKET`, which have to fail, and to fetch a page, which has to work. Use a separate settings folder for the agent, such as `CODEX_HOME`, so that your own is not touched.

The buttons, setup, the status panel, the inbox, notifications and the menu need no changes.

## Settings

| Setting | Where it is kept |
|---|---|
| Notifications on or off, the last agent used, projects, tiles, sessions | `state.json` in Ion's data folder |
| Model, permissions, account | The agent's own settings. Ion does not copy them |

The variables used for development and tests are in [CONTRIBUTING.md](../CONTRIBUTING.md).
