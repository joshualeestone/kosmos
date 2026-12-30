# kosmos#12015: the selected agent row takes the agent bubble colour, no edge stroke (Josh 12-30 15:59)

## Done when
On iPad (and iPhone, the same list), the Mac app and the web board, the open agent's row is one fill, the agent
message bubble's colour, with no edge stroke or ring, in light and dark, seen on screen.

## Done
- iOS ios/Kosmos/AgentsView.swift OpenRowMark: Palette.card, then Palette.agentBubble when open. The 4 pt plusBlue
  stroke and the openRow blue constant are removed (nothing else used openRow).
- Web web/index.html: .myagents-list .lrow.current is background var(--agent-msg) only; the --attn-bg fill and the
  1px inset ring are removed. The Mac app shows the web board (native-app has no list of its own).
- docs/browser-checks/render-my-agents-8303.js: asserts the current row's computed fill equals a probe of
  var(--agent-msg), box-shadow none, no solid left border, with a CONTROL that a row that is not open differs.
  Runs in light and dark, tabs and consolidated layouts: 278 pass.

## Decided
- Dark mode takes the bubble's own dark colour (#252529 on iOS and the web; navy world #1b2a4b on the web). The card
  asks for the colour of the agent's bubbles, and in dark that is the grey. Weakest premise: if Josh wants gold in
  dark too, it is one token on each platform.
- Review 1 WARNING, kept as a design question: in dark mode the selected row is close to the others (web about 1.1:1
  luminance against an unselected row, iOS #252529 on #17191c), now the old ring and bar are gone. The card asks for
  exactly this fill, so it is built as asked. The design shots decide it: if the mark is unreadable on screen, it
  goes back to Josh with the shots, not into a second colour of my choosing.
- Review 2 NIT, the same question in light: an unselected row is about #f6f6f6 and the open row #fbf4e4, so they
  differ mostly in hue (about 1.02:1). Also built as asked; the shots in both themes decide it, and Josh sees them.
- The working pulse (a green layer up to 10% opacity) still runs over an open row that is working. It is state, not
  selection, so it stays; the myagents-open-12015 screens show the open row idle so the fill reads on its own.
- Review 2 NIT left as a PR follow-up: the iOS presence-dot halo is stroked in Palette.card, so on the open row it
  draws a ring of the card colour round the dot. The old blue tint had the same mismatch.
- Android has no list with a selected agent row, so it is unchanged.
- The focus outline on a web row (keyboard) stays: it is focus, not selection.

## Not run here
- No iOS build or UI test on this Mac while Josh uses Kosmos; CI builds it.
