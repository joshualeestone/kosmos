# donewhen-9803: three items from the 12-03 feedback report

Card: kosmos#9803 (filed by Splinter from feedback triage). Owner: Ice Cream Kitty (night shift).

## Item 1: a replaced file left its done-when checks reading as met
Reproduced by test (engine.donewhen-replaced-9803.test.js fails 3 of 4 on main's engine): checks reported met, then
the delivered file replaced by a different fingerprint, and the reports still read and count as met.

Fix: setBuilt stamps `replaced: { name, at }` on every check report the task holds when a mark replaces one of its
files (the first replacement each report saw is kept). checkResultsOf passes it on; checkCounts does not count such a
check met; a fresh `kosmos task check`, even in the same words, is written without it. task show, both CLIs' task list
count and the task page say "reported before <file> was replaced".

Decided:
- Stored at write time, not worked out from the files on read: the page has no copy of filesOf, and one stored fact
  keeps the page, the CLIs and the engine in agreement. Rejected: comparing each report's time with each file's sent time
  on read (three copies of the rule).
- The report is kept, marked, not deleted: what the agent said stays on the record, and a person can see it.
- checkCounts excludes marked reports, so a later built mark needs a fresh report or a note (the existing gate wording).
- A withdrawal marks nothing: most are a re-mark that forgot --file, and the same file sent back keeps its checks (#8307).
- Reports replaced before this change are not marked (no record of when; nothing is guessed).
Weakest premise: that every replacement invalidates every check. A check unrelated to the file (for example "the tests
pass") is marked too; a fresh report clears it in one command.

## Item 2: kosmos post --stdin <project> --in-reply-to <id> was refused
Reproduced by test (fails on main, both CLIs): "Give the message on stdin OR as arguments, not both".
Fix: with the message on stdin, the words after the project id are taken as the leading flags when every one of them is
--no-reply, --in-reply-to <id>, --new or --stdin. Anything else reads as before (message text, or the refusal).
Not changed: kosmos msg refuses a late flag with a sentence that says where it goes (#7893 round 3); left as it is.

## Item 3: feedback triage --cards - on an empty pipe said nothing
Reproduced by test (fails on main, both CLIs): an empty pipe that ended was used as an empty list and triage went on.
Fix: refused with one line, "the card list piped in was empty, so every item would show as new", as a partial list
already is (#8905). Leave out --cards to triage without a list.
