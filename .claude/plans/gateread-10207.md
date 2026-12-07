# kosmos#10207: the agent-online gate read the accounts once and called "not known yet" "not signed in"

## Finished looks like

- On a board whose ChatGPT sign-in is cold (nobody read the accounts in the last 30 s), the gate reads the
  accounts again until the board has its answer, and then runs as before.
- When a provider cannot be used, the gate says which of six things it is, with what it read:
  the accounts answer could not be read; no account of that provider; an account the board says is not
  signed in; an account the board still answers as "unknown" after the re-reads; a signed-in account with no
  folder named; the board stopped answering on a later read.
- All six stay exit 2 (cannot tell). No verdict changes for a board that answered on the first read with a
  well-formed list. (One malformed shape reads differently, on purpose: a null row in the list ended main's
  parse where it stood, and is now passed over, so the rows after it are read. A real board never sends one.)

## The cause (on the card in full)

`GET /api/accounts` never waits for a ChatGPT sign-in's live check: a cold read starts it and answers the
row as `state: "unknown"`, `liveCheckPending: true`; the answer is kept 30 s (`engine/codexsigninlive.js`).
The gate read once and kept only `connected`. Run 1 of the 0.8.49 control was the cold read; run 2 started
17 s after run 1 ended, inside the 30 s. Measured: the log times, the parse (run 1 printed its Claude
line), and the same board's cold answer today. Reasoned: that run 1's body was this state; nobody kept it.

## The change

`tools/staging-agent-online-check.sh`
- The accounts read sits in a bounded loop: `KOSMOS_AOC_ACCT_READS` reads (default 7), `KOSMOS_AOC_ACCT_GAP`
  seconds apart (default 5), so 30 s, past the board's own 20 s limit on its check.
- It reads again ONLY while a provider has no usable account and has a row that reads `unknown`. No row, or
  `none`, is decided on the first read. Each re-read prints a line with what was read.
- The node step prints `read <provider> <rows> <each row's state and badge>`, `unsure <provider>`, and
  `unparsed` when the answer is not JSON or holds no account list (it used to exit silently, which read as
  "no accounts").
- The one sentence "no signed-in account for: X" is six (above).

`tools/test-staging-agent-online-check.sh`
- Fake board: accounts answers that change between reads, and three that are not an account list.
- 30 cases (17, then 8 from review 1 and 5 from review 2), with controls: one read allowed reproduces the old outcome; a signed-out account and a missing
  account are never read again; both signed in reads once.

## Calls

- Rejected: reading again whenever a provider is missing. A signed-out machine would wait 30 s to be told
  the same thing, and a retry that can turn "none" into a pass hides a real sign-out flap.
- Rejected: pressing the board's own Check now from the gate. It changes the board under test.
- Rejected: changing the board to wait for the check on this route (#1921 forbids a render awaiting it).
- Weakest premise: that the 03:46 body was the "unknown, being checked" row. Not captured.
- Would change my mind: a kept body from a failing run showing `none` or no row. The gate now prints what
  it read, so the next one is kept by the log itself.

## Not covered

- A Claude row is retried on `unknown` too (same rule); on a real board a Claude row waits for its check,
  so this is rarely met.
- `tools/win-staging-verified.sh` and `promote-channel.sh` only read the exit code; unchanged.

## Review round 1 (fixed)

- A null row in the list ended the node step, and the new wording then said "no account" for both providers:
  such a row is passed over.
- A signed-in OpenAI row with no folder was said as "not signed in (state connected)": it has its own sentence.
- A reject string that could never match the old sentence; "5s apart" said after one read; a 20-digit count
  overflowing: all three fixed, each with a case.
- Added cases: a signed-out account beside an unknown one; one provider unknown while the other is signed out.

## Review round 2 (fixed; no verdict regression found)

- A row that reads "unknown" but that the board has seen refused (badge rejected or signed_out, or a login that
  ended) was re-read and then said as "not a sign-out": it is now decided on the first read and said as not signed in.
- The no-folder sentence covered OpenAI only, under a comment that was false: it covers both.
- A board that stops answering on a later read says which read.
- What was read now carries the board's own reason for an unknown row.
- The reviewer read the board's code for whether "unknown" can become "connected" inside 7 reads 5 s apart: yes
  (one check per folder, shared by later reads, at most 20 s, then kept). Read, not measured.

## Review round 3: clean (nits only)

- The plan said "four" where the code says six, and did not name the null-row difference: both corrected above.
- Left as they are, by choice: the board's reason is shown with punctuation removed; no case for the clamps on
  the two settings (read by the reviewer; the 20-digit case covers the guard).
