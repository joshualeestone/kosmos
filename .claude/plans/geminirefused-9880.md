# kosmos#9880, the Gemini half: a turn the provider refused reads as blocked, not idle

## The problem, measured

A provider refusing every turn of a conversation showed no reason on the card. For Claude, Grok and Meta Muse a
failed turn is already reported (PR 10014 and before). For Gemini nothing was.

Measured 2026-12-06 on gemini-cli 0.72.0 in a pane and 0.61.0 headless (the tool updated itself at 15:27 that
afternoon, between my two readings; I first wrote 0.61.0 for both, a reviewer read the screen capture), a made-up API key so the API answers 400, throwaway home, a recording
hook on seven events (evidence on the fleet's computer: `~/work/workers/renettilley/gemini-9880/`):

- In a PANE: SessionStart, BeforeAgent, BeforeModel, then AfterAgent with the response "[no response text]". The
  bridge mapped that to idle, so the card read like an agent that had answered.
- The session file the hook is handed (`transcript_path`) held a record of type "error" with the API's words,
  written 36 ms before AfterAgent fired, then one of type "info".
- HEADLESS (one run per message): no AfterAgent at all; the run exits (SessionEnd).

## The call

When a turn ends (AfterAgent), the bridge reads the END of the session file (256 KB at most, 40 records at most,
newest first). Bookkeeping lines and "info" lines are stepped over. If the newest message is an error record, the
report is `blocked` on `provider api (api_error)`, owner `provider`, with the words "Its last turn failed, so it is
not answering" and a short code. Anything else, or a file that cannot be read, is idle as before.

The short code is the HTTP status number and Google's upper-case status only ("400 INVALID_ARGUMENT"), never the
API's sentence: the Grok bridge's rule, because a provider's sentence can carry an account id, a URL or part of a key.

## Rejected

- Reading the pane's screen: the words scroll away and the board's reader is not built for Gemini's screen.
- Treating "[no response text]" alone as a failure: a turn can end without text for other reasons.
- A new kind of block: `api_error` is already one a later completed turn clears, so a recovered agent clears itself.

## Not covered, said plainly

- A headless run (the Windows per-turn agents): a refused turn fires no AfterAgent, so this code never runs there.
- Other failures (a refused conversation, a rate limit, a 5xx) are NOT driven against the API. What the tool writes
  for them was read in its code in rounds 2 to 4 (below); those records now block the card.
- One version of the tool. A later one may change the record's shape; then the card reads idle again and nothing
  says so. The tests pin the shape measured, not the tool.
- Codex: its bridge still has no failed-turn path. That is the other half of the card.

## Weakest premise

That the error record is always written before the hook fires. Measured once, 36 ms ahead. If the order flips on a
slow disk, the turn reads idle (the old behaviour), never a wrong block.

## Tested

- `gemini-report-bridge.test.js`: 21 of 21 at round 3 (7 new). Sibling bridge tests and the reachability guard: 81 of 81.
- Seven mutations, each refused unless its target is found once, each red: never blocked; "info" decides; any
  error in the tail; the whole file read; the sentence printed; no on/owner in the body; no record cap. An eighth
  (a control-character check on the path) was green, so that check was a belt and is removed.
- The real file from the measurement, read by the built code: `{"code":"400 INVALID_ARGUMENT"}`.
- Under a REAL Gemini pane (0.72.0, the same refused turn, the hook calling this branch's `reportFor` with the
  real event): started, working, then at AfterAgent `blocked`, "Its last turn failed, so it is not answering: 400
  INVALID_ARGUMENT", on `provider api (api_error)`, owner `provider`. The send to a board is proved by the test's
  stub board, not in that pane.
- NOT run yet: the full suite and a blind review.

## Review round 1 (blind, read only): 0 BLOCKER, 0 MAJOR, 6 MINOR, 4 NIT. "Ship: yes"

The reviewer read the installed 0.72.0 bundle: error records are appended before the turn returns and AfterAgent
fires after, so the order is structural; AfterAgent does not fire while tool calls are pending; a retry that then
answers writes a later answer record, so the newest message decides.

- MINOR, fixed: the tool writes EVERY screen error as an "error" record (an unknown slash command, a failed
  extension). Only a record whose text starts "[API Error:" is taken as the provider's now. Pinned.
- MINOR, fixed: opening a FIFO never returned (measured by the reviewer). Only a regular file is opened. Pinned.
- MINOR, fixed: the version (above). The headless reading is from 0.61.0 and is NOT confirmed on 0.72.0.
- MINOR, fixed: the test read a pasted copy of the engine's list of self-clearing kinds; it reads the engine's line.
- MINOR, decided and left: every failure is filed as `api_error`, a kind a later completed turn clears, though a bad
  key or a billing stop needs a person. Rejected: mapping 401, 403 and 429 to the kinds that never clear by
  themselves. Whether a Gemini turn that ends on those fires AfterAgent is not measured, and a block that never
  clears on an agent that has recovered is the worse error; a self-clearing one comes straight back at the next
  failed turn. The Grok bridge made the same call. Would change my mind: those failures measured on Gemini.
- MINOR, left and now said in the code: this automatic block can replace a wait the agent filed on purpose in the
  same turn, and then stands until the agent reports again. The Claude and Grok bridges carry the same residual.
- NIT, fixed: the code key must be whole ("zipcode" is not a code); bounds for the number, the word and the 4000
  characters are pinned; an unneeded line removed.
- NIT, left: a half-written newest line is stepped over and an older record decides; rewinds are ignored.

## Review round 2 (blind, read only): 0 BLOCKER, 1 MAJOR, 3 MINOR, 4 NIT. "Ship: no" until the MAJOR is settled

- MAJOR, fixed: round 1's narrowing (only "[API Error:" records) turned the provider's own refusals back into idle.
  Read in the 0.72.0 bundle: when an answer is blocked (safety, recitation, other policy), empty, thoughts only or
  cut at the token limit, the tool writes an "error" record holding one of its own fixed sentences, and the turn
  still ends. Those eight sentences now block the card, each with a short code of ours (`blocked_safety`,
  `blocked_recitation`, `blocked_policy`, `empty_response`, `no_final_text`, `token_limit`, `invalid_stream`); the
  sentence is never printed. READ from the bundle, NOT driven against the API. This also corrects "Not covered"
  above: a refused answer does write a record.
- MINOR, fixed: a "warning" record after the error hid it. Warnings are stepped over like "info".
- MINOR, fixed: the status word had to be upper case only, so a "status" key quoted inside the API's sentence could
  print a word of the person's. It must now be one of Google's sixteen status names.
- MINOR, fixed: the test's comment said the wrong version.
- NIT, fixed: the file is opened without waiting and checked after the open (no moment between a check and the
  open); a FIFO that cannot be made fails the test where FIFOs exist.
- Said plainly: with the non-waiting open, the "regular file only" check after it is pinned by nothing (a mutation
  that removes it stays green, because a FIFO or a device then reads as empty). It is kept as a belt.
- Not covered, named now (the reviewer read it in the bundle): a turn that THROWS (some provider errors, and a
  sign-in that is refused) fires no AfterAgent at all, so nothing here runs and the card stays on "working".
- Mutations for this round, each red but the belt above: no tool sentences; a sentence matched anywhere in the text;
  a warning decides; any status word; a waiting open; one code renamed.

## Review round 3 (blind, read only): 0 BLOCKER, 1 MAJOR, 3 MINOR, 4 NIT. "Ship: no" until the MAJOR is settled

- MAJOR, fixed: round 2's table covered six of the tool's nine stream endings. The three it missed ("Model stream
  ended without a finish reason.", "... with malformed function call.", "... with unexpected tool call.") record the
  stream error's own sentence and read idle. Added, with codes `no_finish_reason`, `malformed_tool_call`,
  `unexpected_tool_call`. READ from the bundle (all nine places a stream error is made), NOT driven.
- MINOR, said in the code: two table rows are written by nothing in 0.72.0 (one sentence is defined and unused, one
  is a fallback that cannot happen). Kept, and the comment now says they cover nothing today. So: nine live, two not.
- MINOR, fixed: the tool's other API error shape ("... (Status: RESOURCE_EXHAUSTED)]", no JSON) now gives its status
  name, when it is one of Google's and sits at the very end.
- MINOR, DECIDED AND LEFT: a turn that did real work (ran a tool, said something) and whose LAST step then came back
  thoughts only, blocked or cut reads "blocked on the provider", and the words it said earlier are not shown. Call:
  leave it. The turn did end without a final answer, the agent is not going on by itself, and the card clears at the
  next completed turn. Rejected: reading back for earlier text and calling the turn fine, which would hide a real
  stop. What would change my mind: a person reporting a red card for work that had in fact finished.
- NIT, left and said: the number and status name shown are the FIRST in the text, so an API sentence that quotes the
  person's request could show a number or one of the sixteen names from that request. Nothing outside those can print.
- NIT, left: the trim before matching a tool sentence, the leading-space allowance on "[API Error:" and the close of
  the file are pinned by no test (each mutation stays green). The reviewer measured no leak in 51 calls per path.
- NIT, fixed: the stale test count here and the two version words in the test's comment.
- The reviewer's two checks that came out clean, both read in the bundle: a token-limit cut AFTER real text writes no
  error record (idle, right), and a thoughts-only answer that a retry then answers writes none either (idle, right).
- Mutations for this round: the three new rows removed; the status tail matched anywhere; any word in the tail.

## Review round 4 (blind, read only): 0 BLOCKER, 0 MAJOR, 4 MINOR, 3 NIT. "Ship: yes"

The reviewer listed every place 0.72.0 writes an "error" record and confirmed: the API error path and all nine
stream endings read blocked; local errors (slash commands, shell, memory, folders) read idle; no other text in the
loaded files starts with a matched prefix.

- MINOR, fixed and said: round 3's "(Status: NAME)]" reading was called fixed and covers NO turn that reaches this
  code in 0.72.0 (that shape is built only where a turn throws, and a throw fires no AfterAgent). It also missed a
  429, where a hint follows the "]". Now the "]" may end the text or its line. Kept for a later version; it is said
  in the code that it covers nothing today.
- MINOR, fixed: the "only at the very end" assertion did not pin the anchor. A new input does (mutation red).
- MINOR, named, not covered: the tool's experimental agent-session screen (off by default) records an API error
  without the "[API Error:" prefix and six of the nine stream endings in other words. Those read idle, as before.
- MINOR, DECIDED AND LEFT: the three endings added in round 3 (no finish reason, malformed or unexpected tool call)
  can follow a complete answer the person saw on screen. The card then reads blocked and that answer is not shown.
  Call: leave it blocked. Read in the bundle: the tool throws that answer out of its own history, so the agent does
  not have it either, and the card clears at the next completed turn. Weakest premise: I have not seen how often a
  full answer ends without a finish reason. What would change my mind: red cards on turns people saw answered.
- NIT, fixed: the comment that named the wrong two rows as unused; the stale "not measured" lines here and in the
  bridge's header. NIT, left: "a JSON status wins over the tail" is pinned by nothing (I removed that preference;
  both go through the same list of names).

## After review: the first full suite was RED on one guard, and what changed

The full suite (16:25 to 16:43 CST 12-06, on 5309318489) ended red on one test: the Windows source-coupling audit
(#1732) refuses a platform-specific open flag, and round 2's "open without waiting" used one. Fixed by going back to
round 1's shape: check that the path is a regular file, then open it. That brings back the small race round 2 named
(a path swapped for a FIFO between the check and the open, by someone who can already write in the agent's session
folder); it is left, and said in the code. The regular-file check is pinned again by the FIFO test (mutation: no
check, red at the test's 10 s limit). Round 2's "said plainly" line about that check being a belt no longer applies.
The whole suite was run again on the new head.

## Rebased onto main after kosmos#9496 (2026-12-06, evening)

Main gained the turn marks (kosmos#9496) in the same two files. The eight commits were made one and rebased once. How the two fit:
- One signature: `reportFor(event, env, seams)`. The test seam for this change is `seams.turnError`.
- A refused turn returns blocked BEFORE the turn marks are considered, so it carries no end mark. A new line in the test pins that.
- `buildBody(state, text, env, turn, on, owner)`.
- Two expectations of an answered turn now carry `turn: 'end'`, as main sends it.
Run after the rebase: the bridge test and the five tests beside it that name the bridge or the marks, 116 of 116. The review rounds above read the code before this rebase; the diff hash in the proof file is the one from before it.
