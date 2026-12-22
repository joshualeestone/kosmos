# sessionwhole-8738: a hand-over keeps a Claude session whole (kosmos#8738)

One item from #8738's list of what the #8710 slice 3 and 4 review loops left open: "`trimSessions` trims file by
file, so a session's subagent files can be kept without the session's own `.jsonl`, or the other way round."

Un-parked under Splinter's parked-card pass (12-22): the card waited on Josh's choice of AWS account for the
hand-over store, which gates switching hand-over on, not this code. Hand-over stays off behind KOSMOS_ORG_HANDOVER.

## Built

- `engine/handoversend.js` `trimSessions`: within one root, a file under `<session>/` goes in one group with
  `<session>.jsonl` when that transcript is in the root's `only` list (the Claude layout, backupsessions
  `claudeOwned`), and the files of one `<folder>/<session id>/` in a Grok root (backupsessions `grokRoot`, review
  2) are one group too. A group is kept whole when it fits; else its conversation file alone (the Claude
  transcript, or Grok's `chat_history.jsonl`) when that fits (review 3: a readable conversation beats losing the
  newest one); else it is skipped. Its other files never travel without the conversation. Ordered by newest file. Memory notes still come first.
  Anything else (memory, a Gemini `session-*.jsonl`, a Codex rollout under `<yyyy>/<mm>/<dd>/`, a Muse
  `session.jsonl`, a folder with no readable transcript) stands alone, as before. The module header says the same. A session is anchored only by a transcript that is still readable.
  A unit over the room left is skipped while a smaller one fits; when nothing fits, ONE file is kept, as before:
  the first unit's own transcript if it is a session, else its newest file (review 1: a whole session kept over
  the cap could have pushed a hand-over to its final "too large").
- Test `kosmos#8738: a Claude session is kept or dropped whole` in `engine/handoversend-8710.test.js`: a session
  whose subagent file is big and new is skipped whole at a tight cap and kept whole with room; Codex date folders
  are not grouped; a folder whose transcript is not listed or is gone stands alone; an over-cap session is
  skipped for a smaller one, and when nothing fits ONE file (the transcript) is kept; Gemini files stand
  alone; Codex is checked at a cap where grouping would differ and another root keeps something first (review 4);
  a Grok folder whose `chat_history.jsonl` is unreadable is no session; a Grok session is kept whole, and the same layout
  in another root is not. Perturbations each turn their own assertion red: anchoring on listed names instead of
  readable files, no Grok grouping, Grok grouping in every root, no conversation-alone fallback, Codex grouped by year, Grok
  anchored without its conversation. main's
  trimSessions keeps `t/subagents/a.jsonl` without `t.jsonl` on the fragment fixture; the branch keeps only `u.jsonl`.
  A memory note over the whole cap is skipped when anything else fits (tested). Control: fails against main's trimSessions (file by file kept `s1.jsonl` without its subagent file).

## Decided, not built

- "The final-versus-retry decision reads the refusal code out of the uploader's sentence": the uploader already
  puts `code` on its result (askSigned `out.code`, from the tunnel's typed suffix), and the sender reads `r.code`
  first. Recorded on the card.

## Weakest premise

That a session's subagent files are only useful beside their parent transcript, while the transcript alone
is still worth carrying. Would change it: someone
opening a subagent transcript on its own after a hand-over.

## Checks

`node --test engine/handoversend-8710.test.js engine/handoverrecv-8710.test.js engine/handoverseal-8764.test.js
server.orgenroll-5531.test.js web.joined-handover-8710.test.js`: 115 of 115.
