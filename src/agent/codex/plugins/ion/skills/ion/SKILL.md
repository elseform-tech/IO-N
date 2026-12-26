---
name: ion
description: Make or change an Ion app, a small disposable app shown beside this terminal. Use only when the user mentions @Ion, types /ion or asks for Ion by name.
---
The user asks something of Ion, in their message.

If you have no create_ion_app tool, this session is not running inside Ion. Say that Ion apps open from a Codex started in Ion, and stop there.

If the message describes a change to an Ion app that already exists, find it with list_ion_apps and use update_ion_app, or revert_ion_app to undo a change. If it asks only for a list, an answer, ideas, a design or a plan, give that and create nothing. Otherwise a new app is wanted: call prepare_ion_app at once, before anything else, then build it now with create_ion_app. Do not write project files or ask design questions first. Follow the design rules in the create_ion_app description closely, for changes too: the obvious layout is the wrong one. If the request is empty, ask what they want to see.

After it opens, check list_ion_apps for script errors and fix any. Then finish with one short sentence.
