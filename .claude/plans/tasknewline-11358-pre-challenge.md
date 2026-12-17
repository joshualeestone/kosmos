---
pre_challenge: true
method: challenge-loop
branch: tasknewline-11358
diff_hash: dfdadc32aa3d436f5b7ce1cbeda7c403a76bffe929bf2975d702a91ac7495c29
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T11:30:26Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes. Rounds 3 to 6 raised no BLOCKER and no WARNING. Round 6's five NITs are accepted below, unfixed, so the loop stops moving its own target.
**Fixed:** round 1's WARNING (scope decision recorded on the card) and its NITs; round 2's WARNING and NITs; the NITs of rounds 3, 4 and 5 | **Accepted:** round 6's NITs | **Asked:** 0

### Validation

- Full suite through queued-heavy on 4f933317a6: 39379 tests, 38682 pass, 0 fail, END rc=0, browser-check surface gates green.
  - The first full run (on e329cb7ff5) had 1 red, web.task-activity-wrap-8731: test-support/cascade cannot read a rule followed by a comment on the same line. The comment moved to its own line (4f933317a6), then green.
- server.task-message-lines-11358.test.js: 6 of 6; with taskchat.992, taskchat.progress-4786 and taskchat.remade-7185: 55 of 55.
- docs/browser-checks/render-taskmsgfile-11297.js G6, light 1400 and dark 390: pass.
- Mutations, each red and then restored:
  - the store flattens line breaks again: 3 red
  - every field keeps line breaks: 1 red
  - no CR to LF: 2 red
  - no pre-line: 1 red, and G6 red in both themes
  - no blank-line cap: 1 red
  - acknowledgementOnly always false, and true for any "thanks": 1 red each
  - a line of only spaces not trimmed (ASCII only): 1 red
  - no Unicode line breaks: 1 red
  - no end trim: 1 red
  - no trailing-space trim: 1 red

### Iteration 1

- [WARNING] The card asks for the CLIs' task activity to show a line break, and both CLIs still print one line per event. Decided to keep the CLI one line: a printed continuation line could pass for a line of Kosmos's own. Recorded on #11358 with what would change it; plan step 3 corrected.
- [NIT] Stale comment in engine/tasklist.js said the transcript keeps a message on one line. Fixed.
- [NIT] Two ack assertions compared false with false and could never fail. Fixed: true asserted, with a no-case control.
- [NIT] The edge assertions used literal strings, never a stored row. Fixed: a row recorded and read back.
- [NIT] The test used a `who` field that real said rows never carry. Fixed: the real `by` shape.
- [NIT] A run of thousands of empty lines would draw a very tall row. Fixed: at most one blank line in a row.

### Iteration 2

- [WARNING] A line of only spaces or tabs slipped past the blank-line cap. Fixed: spaces before a break go first; tested.
- [NIT] The total number of lines is not capped. Accepted and stated in the comment: the 2000-character limit bounds it.
- [NIT] G6 assumed a line height. Fixed: measured against the one-line control in the same page.
- [NIT] The CSS unit test cannot see a later overriding rule. Accepted: G6 measures the drawn height.

### Iteration 3

- [NIT] U+0085, U+2028 and U+2029 and lines of only no-break spaces passed through. Fixed; tested.
- [NIT] The test comment claimed to cover delivery into a session. Fixed: it says it pins the edge function.
- [NIT] The physical-line test can only fail if record stops using JSON.stringify. Accepted, as noted.

### Iteration 4

- [NIT] A bulk close's note is recorded as a said row. Fixed: line breaks trimmed at both ends in the store, and the comment names that caller.
- [NIT] G6 is the only check that draws the break. Accepted.

### Iteration 5

- [NIT] Round 4's premise was false: the bulk close does trim its note (server.js, checked). The comments corrected; the end trim kept because a control character survives trim().
- [NIT] A last line of only spaces was kept. Fixed; tested.
- [NIT] A message of only control characters now stores an empty string. Accepted: saidOf skips blank text, and the page shows an empty row as before.
- [NIT] CSS unit test, as in round 2. Accepted.

### Iteration 6

- [NIT] The space-trim regexes are quadratic on a long run of spaces. Accepted: say() and the bulk close refuse more than 2000 characters before record.
- [NIT] The slice to FIELD_MAX runs after the regexes. Accepted: unreachable at 2000 characters.
- [NIT] A test pins a leading space on the first line. Accepted: harmless.
- [NIT] CSS unit test, as before. Accepted.
- [NIT] A comment names review rounds. Accepted.
