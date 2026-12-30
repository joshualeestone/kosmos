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
- Android has no list with a selected agent row, so it is unchanged.
- The focus outline on a web row (keyboard) stays: it is focus, not selection.

## Not run here
- No iOS build or UI test on this Mac while Josh uses Kosmos; CI builds it.
