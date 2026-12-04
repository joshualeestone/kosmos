# stucktold-7446: a board restart must not re-push a still-stuck agent

Card: kosmos#7446.

## Problem (measured)
Coordinator records for computer 40aa54e6 (Josh's Mac app board) show nine bursts in one week. Each burst is the same eight rate_limited agents, pushed as `stuckterminal:<agent>:<sinceAt>`, all sharing one sinceAt 30 minutes (STUCK_MS.rate_limited) before the push. At boot, `stuckterminal.clearAll()` wipes the anchors on purpose, and the told set is memory only. So every board start re-anchors a still-stuck agent and pushes it again under a new event id, which the coordinator's `(mac_id, event_id)` dedup cannot drop. Across all computers: 278 stuck-terminal pushes for 48 agent-computer pairs.

## Change
- `engine/stuckterminal.js`: an on-disk told record per agent (`stuck-told/<key>.json`, `{state, toldAt}`) that clearAll does not touch. clearAll records the boot time.
- A push is skipped only when the record came from an EARLIER board process (toldAt before boot), names the same terminal state, and is under 24 h old (TOLD_HOLD_MS). Inside one process the in-memory told set governs, as on main.
- The record clears when the state changes to anything but 'unknown', when the agent leaves the roster, on forget, and when this process saw the bridged episode end.
- A refused push (tell returns false) writes no record. In server.js, the stuck-terminal tell returns phonenotify.happened's answer.

## Not changed
- clearAll's re-anchor at boot (the old-clock false alarm it prevents).
- ownbounds has the same boot-wipe shape but has never pushed (0 rows on the coordinator); left alone.
- Demo agents being rate_limited for a week on a real board: a separate question.

## Then
After this reaches Josh's Mac, lift KOSMOS_NOTIFY_MUTED_MACS for 40aa54e6 (a coordinator env change; ask Splinter first).
