# taskstdin-11294: kosmos task message takes --stdin (part 1 of kosmos#11294)

Owner: Renet Tilley. Part 2 (Windows exit code after a refusal) is Homer's, measured: no bug.

## Problem
`kosmos post`, `kosmos msg` and `kosmos reply` take their words on stdin (`--stdin`); `kosmos task message` refused `--stdin` as an unknown option, so an agent writing a long or quoted task message had no shell-safe way in (backticks and $ run in a double-quoted argument).

## Change, in both CLIs (install/kosmos, tools/windows/kosmos-cli.js)
- `--stdin` before `--`, anywhere among the options (beside `--to`), reads the words from stdin. Past `--` it is a word.
- Words beside `--stdin` are refused: "Give the message on stdin OR as arguments, not both", as msg and reply say.
- No words and no `--stdin`: the usage line, then the line msg, post and reply give ("Text on stdin ... is read only with --stdin: ...").
- The read is the shared one (`_read_piped_message` / `readPipedMessage`): blank refused, terminal refused, the 2-minute empty-pipe limit, PowerShell's pipe refused with the here-string advice.
- Any failure after the read keeps the piped words in a private file (`_keep_piped` / `keepPipedCopy`), "maybe" where they may have been recorded.
- Mac: the escape pipeline gets LC_ALL=C and a checked result, as reply's (#4582), so bytes that are not UTF-8 do not make BSD sed abort.
- Unchanged: `--to` handling, the 2000-character limit (the board's), the send id.

## Tests
`cli.task-message-stdin-11294.test.js`, both CLIs against a real board: verbatim words; `--stdin` before and after `--to`; words beside it refused; `-- --stdin` is a word; blank stdin refused and the no-flag line; a refused piped message kept; 2001 characters refused piped as typed (premise asserted), and kept.
Mutation: `--stdin` unrecognised in either CLI makes 6 of 7 red (the `-- --stdin` test rightly stays green).
Related files: 434 tests pass.

## Windows check
Homer runs it on his box after the 0.8.63 Windows build, from Git Bash, PowerShell (kosmos.ps1) and cmd (kosmos.exe).
