---
name: ion
description: Make or change an Ion app, a small disposable app shown beside this terminal. Use only when the user types /ion or asks for Ion by name.
argument-hint: what to make
---
The user asks Ion: $ARGUMENTS

If this describes a change to an Ion app that already exists, or undoing one, find it with list_ion_apps and pass the request on with update_ion_app. If it asks only for a list, an answer, ideas, a design or a plan, give that and pass nothing on. Otherwise a new app is wanted: pass the request on with create_ion_app at once. If the request is empty, ask what they want to see.

The app has an agent of its own, which writes it on its tile. Do not write it, look anything up for it or wait for it. Finish with one short sentence, and go on with whatever you were doing before.
