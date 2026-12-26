---
name: ion
description: Make or change an Ion app, a small disposable app shown beside this terminal. Use only when the user types /ion or asks for Ion by name.
argument-hint: what to make
---
The user asks Ion: $ARGUMENTS

If this describes a change to an Ion app that already exists, find it with list_ion_apps and use update_ion_app, or revert_ion_app to undo a change. If it asks only for a list, an answer, ideas, a design or a plan, give that and create nothing. Otherwise a new app is wanted: call prepare_ion_app at once, before anything else, then build it now with create_ion_app. Do not write project files or ask design questions first. Follow the design rules in the create_ion_app description closely, for changes too: the obvious layout is the wrong one. If the request is empty, ask what they want to see.

After it opens, check list_ion_apps for script errors and fix any. Then finish with one short sentence.
