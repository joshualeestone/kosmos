# kosmos#9937: claiming a room post and saying so are separate steps

## What happened
Two agents claimed one room post at nearly the same moment. The loser had already posted that it was taking it before
its claim came back refused, so two taking-it posts sat in the room. The working rules already say "claim before you
say you are taking it; post only if the claim is yours", and it happened anyway: a rule that needs two commands in
the right order loses to an agent running them together.

## What changes
`kosmos claim <project> <postId> --say` (both CLIs): what will be said is taken first, from stdin or from the words
after the post id (PowerShell cannot pipe into kosmos), before anything is claimed. Then the claim. Only when it is won,
or already the caller's, is the text posted, through the ordinary `kosmos post --stdin` path, so every post rule
(addressing, notes, held input) applies unchanged.
- Every word after `--say` is the message, even one that looks like a flag (PowerShell has only the words form).
- Text from stdin goes through kosmos post's own reader before the claim (a terminal, over 6 MB, control characters,
  a cut pipe are refused there), and the words form drops control characters the same way.
- Refused, timed out, unreachable, unreadable, wrong Kosmos, or any answer that is not won or already-held: nothing
  is posted, and the reply says "Nothing was posted."
- A post that fails AFTER the claim was won, by any exit: the claim is held and the post may still have arrived (3:
  unconfirmed or slow; 1: a reply cut after the retry), so one line for all of them: the claim is still yours, run
  kosmos room before saying anything again, and how to give the claim back. Never "say it again".
- Only the project and the post id come before --say; anything more there is refused, as for a plain claim.
- Nothing to say (empty or blank): refused before any claim, exit 2.
- With --release or --status: a usage error, nothing sent.
- The usage line, the help line and `kosmos claim --how` name it.

## Decisions
- In the CLI, not a new board route. Rejected a server route that claims and posts: a second write path for posts,
  which would need every rule /api/post has. The race is entirely in the order the agent runs things.
- Text read BEFORE the claim, so a claim is never left won with nothing said because stdin was empty.
- "Already yours" posts too: the agent asked to say it, and the claim is theirs.
- The working rules are not changed (instructions are near Claude Code's size warning); the guide and help carry it.

## Weakest premise
That agents find it: it is in the help line, the usage line and the guide, not in the working rules. If the race
recurs, the next step is one line in the rules pointing at it.
Second: on the Mac the stdin form waits on a pipe that stays open with nothing in it, before the claim (as kosmos post
--stdin does; Windows gives up after its quiet limit). Nothing is claimed while it waits, so it cannot cause the race;
an agent can always give the words after --say instead.

## Tests
cli.claimsay-9937.test.js (Mac, 7): won posts after the claim word for word; refused posts nothing; plain claim
unchanged (control); already-yours posts the words form; nothing to say; with --release or --status; two agents racing
make exactly one post. tools.windows-kosmos-cli-claim-6946.test.js: 5 new, the same cases on Windows.
Mutants, each red: won claim does not post; already-yours does not post; nothing to say still claims; a refused claim
posts anyway (Mac); and on Windows the first three plus a refusal not saying nothing was posted. The Windows
nothing-to-say mutant first stayed green (stdin's own reader already refuses blank text); the blank words form
(--say '') now pins it.
Every test that reads either CLI and mentions claim, usage or help: 127 files, 3197 pass. The 6 failures are all
cli.notice-7153.test.js, which fails the same in a worktree without this change: run from an agent session,
kosmos notice refuses (it is for jobs, not agents). CI runs it outside one.

## Review ledger
| round | model | finding | outcome |
|---|---|---|---|
| 1 | Sonnet | WARNING: text the post then refuses (control-only, over 6 MB, the room's cap) leaves a won claim with nothing said | FIXED: stdin goes through kosmos post's reader before the claim; words drop control characters; a post refused after a won claim says the claim is still held and how to give it back. Tests both platforms; mutants red |
| 1 | Sonnet | WARNING: a bare cat hangs on a terminal | FIXED by the same reader (it refuses a terminal at once) |
| 1 | Sonnet | WARNING: a message word like --release is read as a flag | FIXED: every word after --say is the message. Tests both platforms; mutants red |
| 1 | Sonnet | WARNING: an unexpected op under --say exits 0 and posts nothing silently | FIXED: refused as unreadable, "Nothing was posted.", exit 1. Tests both platforms; mutants red |
| 1 | Sonnet | NIT: the pipeline subshell | NO CHANGE: the status passes; now tested via the refused-post case |
| 1 | Sonnet | NIT: the PowerShell refusal names --stdin | NO CHANGE: kosmos post's shared wording; it still tells them the words form |
| 1 | Sonnet | NIT: no tests for the suffix on timeout and unreachable | DEFERRED: the suffix is one expansion shared by every refusal; the refused case pins it |
| 2 | Opus | BLOCKER: exit 3 (the post may be in the room) got "say in the room what you are doing", inviting the duplicate this card stops | FIXED: exit 3 says to run kosmos room first. Tests both platforms with an unconfirmed delivery; mutants red |
| 2 | Opus | WARNING: cmd_post left of \|\| runs without set -e | FIXED: the post runs in ( set -e; ... ) with set +e around it, so cmd_post keeps its own abort |
| 2 | Opus | WARNING: words before --say past the post id join the message (--no-reply said, not refused) | FIXED: refused as for a plain claim; the post id after --say refused. Tests both platforms; mutants red |
| 2 | Opus | WARNING: the piped copy is not kept before the claim; the words form is called "piped" after a refused post | NO CHANGE: nothing is claimed if the read fails and the text is the agent's own line; the after-claim wording is kosmos post's own |
| 2 | Opus | NIT: the stdin refusal names --stdin | DUPLICATE of round 1 |
| 2 | Opus | NIT: two BOMs, U+00A0 parity | NOT HERE: kosmos post's readers, unchanged |
| 2 | Opus | NIT: the helper split cmd_claim's header comment; reader globals | FIXED (comment): the helper sits above the header now |
| 3 | Sonnet | WARNING: on the Mac, exit 1 includes a reply cut after the retry (the post may be in the room), and its arm said to say it again | FIXED: one look-first line for any failed post after a won claim, both CLIs and the guide; tests and mutants red |
| 3 | Sonnet | NIT: --say on an already-held claim posts again | NO CHANGE: the agent asked to say it; the guide says rerun only after a timeout |
| 3 | Sonnet | NIT: --say "" is a word, not stdin | NO CHANGE: refused before the claim, as intended |
| 4 | Opus | WARNING: two refusals said "the words after the post id"; it is the words after --say | FIXED, both CLIs |
| 4 | Opus | WARNING: nothing on stdin (and a PowerShell pipe) was refused in kosmos post's words, naming a --stdin flag claim does not have | FIXED: the shared readers take an optional refusal sentence (unchanged for every other caller); claim gives its own. Tests both CLIs; mutants red. Every CLI test that pipes a message or touches claim: 792 files' tests, 783 pass; the one red was #3628 on my test's exit-code check, fixed |
| 4 | Opus | NIT: exit 2 from the post gets "may or may not be in the room" | NO CHANGE: one look-first line for every failure is the round-3 decision; it is never wrong, only cautious |
| 4 | Opus | NIT: a leading BOM in the words form differs across CLIs | NOT HERE: kosmos post's readers |
| 4 | Opus | NIT: the reader's working names leak as globals | FIXED: declared local |
| 4 | Opus | NIT: the Nothing-was-posted suffix untested on timeout and unreachable | DUPLICATE of round 1 |
| 4 | Opus | NIT: the guide's stdin form does not work on PowerShell | NO CHANGE: the same line names the words form |
| 4 | Opus | NIT: the working rules do not name --say | NO CHANGE: the plan's weakest premise, recorded |
| 5 | Sonnet | WARNING: nothing pins that the shared readers' other callers are unchanged | FIXED: kosmos post --stdin with blank input still starts with its own sentence, both CLIs; mutants red |
| 5 | Sonnet | WARNING: the Mac stdin read waits on an open empty pipe before the claim | NO CODE: recorded under Weakest premise (as kosmos post; nothing claimed while it waits) |
| 5 | Sonnet | NIT: the PowerShell line names stdin | NO CHANGE: the same sentence names the words form |
| 5 | Sonnet | NIT: suffix untested on timeout | DUPLICATE of round 1 |
| 5 | Sonnet | NIT: words joined by IFS | NO CHANGE: no IFS is set in the file (the reviewer checked) |
| 6 | Opus | WARNING: the PowerShell refusal repeats "nothing was claimed" and suggests stdin, the route that just failed | FIXED: claim passes its own PowerShell sentence, pointing only at the words after --say; pinned exactly |
| 6 | Opus | WARNING: "Nothing was posted." untested on error, unreadable, unreachable | FIXED: tests both CLIs (error and unreadable on the Mac; plus unreachable on Windows); four mutants red. Timeout not tested: the Mac waits 15 s for it |
| 6 | Opus | NIT: a post failure prints kosmos post's "piped message" line before the claim's line | NO CHANGE: cautious, as round 4 |
| 6 | Opus | NIT: exit 3 means a claim timeout or a post that may have arrived | NO CHANGE: both mean "look before acting again", and the words differ |
| 6 | Opus | NIT: the Mac waits on an open empty pipe | DUPLICATE of round 5 |
| 6 | Opus | NIT: the usage line has no placeholder after --say | NO CHANGE: the bracketed text names it |
| 6 | Opus | CONVENTION: a stale test comment | FIXED |
| 7 | Sonnet | WARNING: a failed post's own lines ("not sent; saved at", a queued wrong-world post) sit before the claim's look-first line | NO CHANGE: the look-first line governs either way, never a duplicate path (the reviewer agrees); the round-3 decision |
| 7 | Sonnet | WARNING: escaped JSON over 6 MB is refused after the claim | NO CHANGE: the claim line is shown; a 6 MB "taking it" message is not a real case |
| 7 | Sonnet | NIT: the guide does not name PowerShell | NO CHANGE: the same line names the words form, and the Windows refusal says so |
| 7 | Sonnet | NIT: the post is plain, not --in-reply-to | NO CHANGE: the plan's choice, kept visible here |
| 8 | Opus, whole branch, no plan | WARNING: after a won claim, a post that certainly failed (exit 2, room held, an error) still gets "may or may not be in the room" | TO FOLLOW-UP (8-round rule): pass the post's exit code through, hedge only on 3 and a cut reply. Cautious, never a duplicate path |
| 8 | Opus | NIT: a BOM-only words form passes the Mac blank check, then the post refuses it | TO FOLLOW-UP |
| 8 | Opus | NIT: the suffix untested on not-running, timeout, wrong world; --say with no words untested on the Mac | TO FOLLOW-UP |
| 8 | Opus | NIT: a verbPost that throws skips the claim-held line on Windows | TO FOLLOW-UP |
| 8 | Opus | NIT: the quiet-pipe refusal's "< file" rewrite does not apply to claim's usage | TO FOLLOW-UP: still accurate |

Loop ended at round 8 with no BLOCKER open (8-round rule): the round-8 items marked TO FOLLOW-UP go to the card.
