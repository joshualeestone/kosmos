# kosrefused-10454: say once when a permission rule refuses an agent's kosmos command

Card: kosmos#10454 (split from #10451 item 2). Owner: Ice Cream Kitty.

## Decided (on the card, comment 7507550140)
- **Source: the agent's Claude Code transcript.** No hook fires for a deny-rule refusal (PermissionDenied is the
  auto-mode classifier's, PermissionRequest is an ask, PostToolUseFailure excludes permission denials). Claude Code
  writes the refusal as an error tool_result, "Permission to use Bash with command <cmd> has been denied." (measured
  for kosmos#5683; seen again 2026-12-07 on this Mac).
- **Which calls:** a Bash call whose OWN command (its tool_use input) is one simple command whose program is `kosmos`
  or a path ending in /kosmos. A heredoc body is data. A chained, piped or substituted command is not attributed
  (the refusal does not say which piece was refused): a recorded miss, never a wrong notice.
- **Surface: the existing own-bounds record** (engine/ownbounds.js), new class `kosrefused`: one phone push per
  episode (tellOwnBound), a card sentence (stateReason) and a project reason. Never moot by state; ended by a kosmos
  call that goes through, or STALE_MS (2 h) with no further refusal.
- Kosmos never edits the person's rules; the sentence says so.

## Rejected
- Parsing the person's permission settings: many layers and rule shapes; a rule parsed wrong gives a wrong notice.
- A hook: none fires.

## Not seen, stated
Chained calls; Codex, Gemini, Grok agents; Windows. A person's "no" to an ask and a PreToolUse hook's block are not
permission rules and are not counted.

## Files
- engine/kosmosrefused.js (new): isKosmosCall, scanText, sweep.
- engine/ownbounds.js: class kosrefused, NEVER_MOOT.
- server.js: the 60 s tick runs the sweep before ownbounds.sweepRoster, over the same roster read.
- web/index.html: card sentence and project reason (kos_refused).
- engine/kosmosrefused-10454.test.js (new).

## Weakest premise
That refused kosmos calls are mostly single commands. Being measured over this Mac's real transcripts.
