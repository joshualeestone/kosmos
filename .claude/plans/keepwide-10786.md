# kosmos#10786: an agent's window stays narrow after a narrow terminal looked at it

## Measured (tmux 3.6a, private test servers, 2026-12-11)
- A window starts at 80x24 (tmux's default; Kosmos passes no size). A 40-column terminal attaches: 40. It closes: still 40.
- `resize-window` to 80, then unsetting `window-size`: the width holds with nobody attached, and the next terminal that
  attaches sizes it as before.
- On this Mac, 22 of 22 agents' windows were 80 wide, so this is rare. In a narrow window Claude Code wraps its questions and
  permission prompts, which is where Kosmos misread them (#10770, #10772, fixed for the readers in PR #10777).

## What is built
`widenOnce` in `engine/permgrow.js`, called from that sweep's timer, looks once a minute. A Claude agent's window nobody
views, under the width agents start at, goes back to it. The rules for leaving one alone are in the function's comment.

## Decided
- The width agents start at is tmux's own `default-size`, at most 80: a person who set a smaller one keeps it.
- A window with a `window-size` of its own (a resize by hand sets one) is left alone.
- It awaits the minute sweeps' shared reading of the agents. The first version asked the way the prompt sweep does, and review 1
  measured that a person's own narrow window then kept a full reading of every agent running for as long as it stood.
- The windows are listed again after that reading, so one somebody began to look at meanwhile is left alone.
- The height is kept, or brought up to the start height: a phone's terminal is often low too.
- One tmux call for both steps, so a board that stops cannot leave the size fixed.
- Its own look each minute, because the prompt sweep asks tmux nothing on an idle board, and by the time a question is up
  the window should already be wide.
- The same brake as the prompt sweep (AGENT_WORKFORCE_PERMGROW_OFF=1).

## Not covered
- While somebody looks through a narrow terminal, the window stays narrow. The readers must read it (#10777).
- Agents on another provider: their screens were not measured narrow.
- For up to a minute after the terminal closes.

## Weakest premise
That nobody wants a narrow agent window without saying so to tmux. If somebody does, `default-size` or a hand-set size keeps it.
