# newagentwait-11577: the blank first step holds the keyboard focus while New Agent waits

Card kosmos#11577, asked for by Splinter 2026-12-19 23:21. Stacked on createfocus-11471 (PR #11579).

Finished means: on a board that answers the marketplace setting slowly, opening New Agent puts the focus on something that
says what opened; when the answer is in, the focus moves to the first choice or the marketplace's title; a person who moved
the focus meanwhile keeps it when the choice shows (not when the marketplace does, below). In Chromium and WebKit.

Decision: the blank step (#cstep-kind) takes the focus itself, as a group named "New agent", only while it waits. The three
attributes go when the answer is in. Nothing on the screen changes.

Rejected: showing the step's title while it waits (it would flash "What would you like to create?" before the marketplace,
the screen Josh asked to be rid of, 12-18); focusing "All agents" above it (it names the way out, not what opened).

Left as it was: when the marketplace opens, its title takes the focus, as on every opening, even if the person had moved it.
A page loaded on /?tab=create starts at the top of the page, and the first choice takes the focus when it shows.
The rail's + in the one-page view stays on screen and keeps the focus.

Weakest premise: that a screen reader announces a focused group with a name and no visible content. Not tried with one.
