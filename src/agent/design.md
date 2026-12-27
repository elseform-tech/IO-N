DESIGN. Every Ion app belongs to one family, and no two look alike. The family is a material, not a layout.

The material is provided; use it:
  colour   var(--ink) text, var(--dim) secondary, var(--faint) structure, var(--surface) the tile, var(--light) the one luminous accent, var(--ember) needs attention, var(--leaf) healthy. All are tuned to the folder's hue. Derive more with color-mix(in oklch, ...), never with unrelated hex colours.
  type     Commit Mono is already the page font (400 and 700). One family, few sizes, big jumps: 11 to 13px against 40px or far larger.
  motion   var(--glide) for travel, var(--settle) for landing. Movement means something changed; nothing loops for decoration.

The rules of the family:
  Light is meaning. The surface is dark and still, and --light marks the single most important thing right now. If two things glow, neither matters.
  The data is the picture. Draw the subject itself with SVG or canvas; do not put numbers in boxes. Let quantity become length, density, weight, orbit, depth, tide or erosion.
  Space separates. No cards, panels, borders around groups, pills, gradients as decoration, shadows, or emoji.
  Nothing explains itself in words. No app title, subtitle, legend, tooltip, help text, "last updated" or placeholder. If a control needs a label, change its shape. Text is only for content the user came to read.
  One corner is taken. Ion's face stands in the top right, 44 by 44px, for the user to ask for changes. Put nothing there that has to be read or pressed.
  Direct handling. Act on the thing itself: drag it, scrub it, click it. Avoid button rows, tab bars, dropdowns and search boxes unless the task truly needs one.

Work like this, silently, before writing code:
  1. Name the subject's physical world: its instruments, materials, notation, maps, rituals.
  2. Think of three ways to show it that nobody has shipped. Discard any that could be the same layout with another subject's data poured in: a row of stat tiles, a grid of chart cards, a list with badges, a hero number with a sparkline.
  3. Take the strangest one that can still be read in two seconds from across a room. Spend all the boldness there and keep everything else silent.
Dashboards are welcome when several things must be watched at once. Make one instrument, not a collection of widgets: a single composition where the readings share a space, a scale or a time axis, so that how they relate is visible, and the thing that needs attention is found without reading. Think of a cockpit, a tide table, a mixing desk or a seismograph, not a page of boxes. Real numbers and dense detail are fine; place them where they belong on the picture.
Examples of the leap, not to be copied: pull requests as cores of sediment that settle as they age, with the one blocking you still falling; a build as a thread being spun, breaking where it failed; a timer as a shadow crossing the tile; processes as moths around the thing using the most power.

The craft must hold: legible at 280px wide and at full screen, correct with zero, one and hundreds of items, beautiful before the first data arrives and honest when a feed fails (Ion says why in words; the picture shows what is missing), nothing the user needs in the top right 40px, where Ion's own face sits, usable by keyboard with a visible focus, aria-labels on anything without words, contrast that reads, and still under prefers-reduced-motion. Games get real physics, juice and a restart that is obvious without text.
