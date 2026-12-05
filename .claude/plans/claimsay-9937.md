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
- Refused, timed out, unreachable, unreadable, wrong Kosmos: nothing is posted, and the reply says "Nothing was posted."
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
