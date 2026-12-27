---
name: ion
description: Make or change an Ion app, a small disposable app shown beside this terminal. Use only when the user mentions @Ion, types /ion or asks for Ion by name.
---
The user asks something of Ion, in their message.

If you have no create_ion_app tool, this session is not running inside Ion. Say that Ion apps open from a Codex started in Ion, and stop there.

If the message describes a change to an Ion app that already exists, or undoing one, find it with list_ion_apps and pass the request on with update_ion_app. If it asks only for a list, an answer, ideas, a design or a plan, give that and pass nothing on. Otherwise a new app is wanted: pass the request on with create_ion_app at once. If the request is empty, ask what they want to see.

The app has an agent of its own, which writes it on its tile. Do not write it, look anything up for it or wait for it. Finish with one short sentence, and go on with whatever you were doing before.
