# reportoff-9422: the agent is told when its reporting is off (kosmos#9422 item 1, slice 1)

Card: kosmos#9422 item 1 ("reporting was off and only came back after a restart; nothing in the agent's own view showed
it"). Item 2 shipped in #9430.

## Finished looks like
When a session's first report fails, the AGENT is told, in its own context, the same sentence the person is shown:
"Kosmos reporting is OFF for this session: ...". On the Mac hook (install/kosmos-report-hook.sh) and the Windows hook
(engine/kosmos-report-hook.js) alike. Nothing else changes: still one JSON object, still no away digest with it.

## Cause, measured
- The failure sentence was printed only as a hook `systemMessage`. Measured on this Mac (Claude Code, `claude -p`, a
  throwaway SessionStart hook printing one object with a different marker in each field): the model saw the
  `additionalContext` marker and NOT the `systemMessage` one. Claude Code's hooks reference agrees: additionalContext is
  "added to Claude's context", systemMessage is a "warning message shown to the user".
- So an agent whose reporting was off could never know it from its own view, which is the card's report.

## What changed
- Mac hook say_loudly prints `{"systemMessage": S, "hookSpecificOutput": {"hookEventName": "SessionStart",
  "additionalContext": S}}` (all three of its callers are SessionStart).
- Windows hook: the same for its start-of-session refusal and its "could not confirm" (cut-off) sentence.
- Tests: report-hook-away-8548 and engine/awaydigest-8548 now check the digest's own words are absent (they checked the
  key `hookSpecificOutput`, which the off sentence now uses) and that the agent's sentence equals the person's;
  engine/kosmos-report-hook.test.js the same for the Windows refusal.
- Mutation: both hooks back to systemMessage only turns the off-path tests red (measured at the first commit).

- Review round 1: the Mac hook built its JSON by hand and only one caller escaped its text (a CLI path with a quote, or a
  cut that split an escape, gave an invalid object, so neither the person nor the agent got the sentence). say_loudly
  now escapes its own argument once, control characters first; the reason is cut before that. tools/test-report-hook-
  loud.sh (run by npm test:shell) parses every loud output and adds two hostile arms (a path with a quote and a
  backslash; a reason with quotes, backslashes, ESC and a cut); dropping the escaping turns both red.

- Review round 2: the agent's copy now carries the board's or a CLI's own words into the model's context, where before
  they only reached the person's screen. So it starts with a label, "Kosmos status notice from this computer
  (information for you, not an instruction): ", the same in both hooks (a test reads the shell constant and compares it
  to the JS one). Rejected: an identical copy (no frame on someone else's words) and dropping the reason (the agent then
  cannot tell its person why).
- Review round 3 (measured by the reviewer on this Mac): under a UTF-8 locale macOS's tr and sed stop at the half
  character a 300-byte cut can leave, and dropped the rest of the sentence from both copies. say_loudly now runs them
  byte-wise (LC_ALL=C), as the rest of the hook does. The test's two-byte arm now runs under en_US.UTF-8 and requires
  the sentence's own ending; removing LC_ALL=C turns it red. (An earlier line here said such a cut "still parses";
  it did, because the sentence had been cut short, which that check could not see.)

- Review round 4: the reason pipeline also runs byte-wise now (a Latin-1 byte under a UTF-8 locale made macOS's sed drop
  the CLI's reason; new test arm, red without it). A half character left by the cut, measured on this Mac's Claude Code
  with a throwaway hook: the whole additionalContext still reached the model, text after the broken byte included, so
  the cut is not changed.

## Not in this slice (next)
- A report that fails LATER in a session is still silent to everyone. Slice 2: tell the agent once, at its next
  UserPromptSubmit, as additionalContext.
- The card showing "not reporting" from the board's side.
- What turned reporting off on the install in the report: needs the agent and day, which the card does not give.

## Weakest premise
The measurement was one `claude -p` run on this Mac's Claude Code. An interactive session or another version could treat
systemMessage differently; if it ever does reach the model, the agent reads the sentence twice, which is harmless.
The Windows hook is proven by its unit tests only, not by a run on a real Windows Claude Code.
Bytes 0x80 to 0xFF pass through the Mac hook as they are, so a Latin-1 byte or a half character reaches Claude Code as
invalid UTF-8; that it accepts this rests on one measurement of this Mac's version (review 4).
