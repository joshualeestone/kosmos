# semipaste-10395: a pasted line loses a semicolon at a 256-byte chunk end (card #10395, first piece)

## Why
The board types a line into an agent's input box in 256-byte chunks: `tmux set-buffer -b <buf> -- <chunk>`, then `paste-buffer`. tmux drops a semicolon that ENDS an argument (its command separator), from an argv and after `--` too. So a line whose 256th, 512th ... byte is a semicolon arrives one character short. The board then does not recognise its own line ("box read as other"), does not press Enter, and the line is never delivered; ten minutes later the stuck-input sweep saves it as a draft for the person.

## Measured
- Private tmux 3.6a server: `set-buffer -- 'abc;'` stores `abc`; `'abc\;'` stores `abc;`; `'a\;'` stores `a\;`; `'a;;'` stores `a;`; `'a;\;'` stores `a;;`; `'a;b'`, `'abc; '` and `'a\'` are stored whole; `';'` alone is refused ("no data specified").
- The lost note: the stored message has a semicolon where the saved draft has none, and that semicolon is byte 256 of the pasted line (296 bytes in all).
- One board's log: 13 "not pressed, box read as other" lines; 5 are short by exactly one character with the board's own text matching for 210 to 216 characters from the start (12-06, and 12-07 at 01:34, 04:02 and 13:09 CST, plus one more).

## The call
`bufferArg(chunk)`: a chunk that ends in `;` is handed to tmux with that final semicolon written `\;`. Nothing else changes. One call site (`pasteWireSteps`), which both the synchronous and the asynchronous paste drive.

## Rejected
- Moving the chunk boundary off a semicolon: the LAST chunk can still end in one ("done;").
- `load-buffer` from stdin (what claude-msg does): right, but it changes how every paste is made (a child with a stdin pipe, in both the sync and async runners and the scripted test runner); too wide for a fix wanted in the next cut. Worth its own card.
- Escaping every semicolon: tmux keeps the backslash on any but the final one (measured by the `a;\;` case).

## Not in this branch
The second piece of #10395: a line the board cannot match exactly is offered to the person as a draft instead of being delivered again. With this fix the known cause of such a mismatch is gone; the handling stays on the card.

## Weakest premise
That the final-semicolon rule is all of tmux's argument parsing that touches data after `--`. Measured for the cases above on 3.6a only. The real-tmux test's control (`abc;` stores `abc`) goes red if a later tmux changes the rule, which is the signal to look again.

## Tests
engine/chat.semipaste-10395.test.js: the escape rule; a line with a semicolon at byte 256 through the real paste steps (with a control line and the one-character-short control); a real private tmux server (`tmux -S <own socket>`, TMUX removed from the environment, ended by test-support/tmux-kill.js killServerAt) storing twelve chunks whole. Mutants, each alone and restored, all red: no escape (the old code; also seen for real when my first edit wrote the escape with one backslash, a no-op, and all three tests failed); escape every semicolon; escape a leading one too; double the backslash; not wired into the paste.

## Review 1 (Opus, blind): no blocker or warning
Measured by the reviewer on its own private tmux 3.6a server: the claim holds for ten shapes of final semicolon; through the fix 62 inputs were stored byte for byte; nothing else is special after `--` ({ } # #{pane_id} #(date) ~ $ ${HOME} %1, quotes, escapes). Chunk boundaries are safe: a chunk is never empty, and a cut between a backslash and a semicolon loses nothing.
NITs taken: the older comment "literal data of any bytes" now says "but one"; ten more chunks in the real-tmux test (four semicolon shapes and six of the other bytes); the test no longer swallows a failed server end before removing its folder; the model helper is marked as a model.
NIT recorded, not built here: `send-keys -l -- <text>` has the same loss (engine/connect.js:1526, engine/agysignin.js:750). Neither can end in a semicolon today because each is gated by a character set that has none; widening either would bring the loss back. For the card.

## Review 2 (Sonnet, blind, whole branch): one warning, taken
Two older comments in chat.js still said a paste delivers a trailing semicolon literally and needs no escaping (above pasteWire and at the delivery's paste step). Both now say the opposite and why. They also record the history: the old send-keys path had this escape, and #5582 removed it on that belief.
No other finding: the escape is applied on the only path to set-buffer, nothing downstream compares the argument's length, the export breaks no test, the real-tmux test never reaches the machine's server and removes its folder only after its server is ended.
NIT not taken: the fixture writes 256 instead of reading the constant; it fails loudly either way.

## Review 3 (Opus, blind, whole branch): one BLOCKER, mine, taken
Two existing tests in engine/chat.test.js asserted that a trailing semicolon reaches tmux unescaped, and failed on this branch. I had run the new file and two neighbours but had not searched the tests for the behaviour I changed. Those two tests are the reason the bug lived: written with the paste in #3419, they asserted the belief on the ARGV (where the bare semicolon was present) and never on what tmux stores. Now the file's helper `pastedText()` reads each argument the way tmux does (measured rule), both tests assert the escaped argument and the stored text, and their comments say what happened. With the old paste restored, both go red (measured).
Wider than the card said: a message that simply ENDS in a semicolon ("const total = 0;") lost it too, on every delivery, since the last chunk ends there; and a message of exactly ";" was refused by tmux.
Also taken: the #5582 dating (the loss dates from #3419, the code was deleted in #5582, confirmed by the reviewer from commit 9a17c4251e); a pointer in the file header.
Then run: every engine test file that mentions set-buffer, pastedText or setBuffers, one at a time: 33 files, 1067 pass, 0 fail.

## Review 4 (Sonnet, blind, whole branch): no blocker or warning. Converged.
Checked there: of the seven uses of the changed helper in chat.test.js only the two rewritten tests are affected; no stray backslash reaches a person or an agent (the dry run records nothing, the unsent-line records keep the unescaped line); the code line and its one call site are right for both the synchronous and the asynchronous paste.
NITs deferred to the card, not taken: about 40 other scripted-tmux helpers across the tests still join the raw argument (no fixture ends a chunk in a semicolon today, so none fails); the rewritten test's in-file control tests the helper against itself (the real-tmux test is the real control); three backslashes before a final semicolon are not in my real-tmux test (round 1's reviewer measured that shape as stored whole).
