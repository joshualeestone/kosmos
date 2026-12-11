# heavyholder-9978: `kosmos heavy` shows what holds the machine and until when, a release cut included

Card: kosmos#9978 (claimed:scorpion). Its first ask (a waiting run says what it waits behind) is met on main: a run
waiting in tools/queued-heavy.sh prints the claim's holder and until when. What is left (the card's 12-05 comment):
`kosmos heavy` itself should show the same reservation and its end time, so an agent can plan before starting.

## What is true today (measured on main 5ad15e3e82)

- tools/queued-heavy.sh announces its run to the board once, at its turn (`kosmos heavy start "<what>" --pid $$`,
  #9217/#9246, quiet under private run markers), so `kosmos heavy` lists it with "since". It never says until when.
- tools/release.sh takes the machine claim (kosmos_claim_machine) directly and renews it each step, and never tells the
  board. So during a cut, `kosmos heavy` lists nothing, while a waiting run says "reserved for a release until X".
- engine/heavyjobs.js: a second `start` from the same agent and pid carries the record over (same "since", new label).

## Finished looks like

(The cut's own line waits on Baron, below.)

1. A queued run's line in `kosmos heavy` carries the claim's current until time, kept current as the claim renews.
2. Nothing here ever writes to a real board from a test (the same rule queued-heavy uses: private run markers stay quiet).
3. Nothing new in the product: the until time rides in the label; the shipped CLI and board are unchanged.

Waiting on Baron (Liu Kang m8552: release.sh is Baron's cut tool, asked on the card 12-07): the cut showing in
`kosmos heavy` is one line in release.sh (set the board words to "release <version>" after its first claim). It is NOT
in this branch unless Baron says yes on the card; the helper below already does the rest for it.

## Design

- tools/lib/cut-guard.sh `_kosmos_claim_board`, called by kosmos_claim_machine after every claim and renewal: tells the
  board, detached and best-effort, `kosmos heavy start "<words> (held at least until HH:MM TZ)" --pid <holder>`. The
  board keeps the first "since" for the same pid. The label is at most 80 characters with its until kept whole (so about 48 characters of words with a three-letter zone): leading
  spaces are dropped first, the words are cut, a letter split by a byte cut under a C locale is dropped (iconv -c; an
  missing iconv keeps the cut words), and words that are only spaces, or start with -, ask nothing.
- Opt-in only, enforced in the helper: KOSMOS_CLAIM_BOARD_LABEL must be set and NOT exported (an exported value, with
  any other attribute, asks nothing), so a renewer in a subshell sees it and no child, suite or test that claims the machine does. Also needs an
  agent token or a tmux pane, and kosmos on PATH. queued-heavy.sh unsets any inherited value (and the helper's own note of the words) at its start.
- queued-heavy.sh: where it already announces a main turn (real run markers only, #9217/#9246), it sets the words and
  calls the helper with its own claim's expiry; its renewer then re-announces at each renewal. When the renewer stops
  (QUEUED_HEAVY_MAX_RENEWALS, about 2 h) it waits while a claim under the run's cookie is live, looking every 30 s at
  most (until then the machine is held, as the label says; a cut run through the turn keeps renewing that claim past
  the cap, and each time it looks, a claim pushed further on is said again with its new time), then says it once more with the same words and no time: the run is still shown, the hold is not. The last
  timed call normally went out a claim length earlier; a 3 s pause before this word covers a claim gone sooner, so this
  word lands last. A run with no claim of its own (a
  beside run) is announced as before, with no time.

Rejected: a product `--until` field (CLI, API, board, Windows CLI) for a value that is a rolling claim expiry, not an
end time; the label says "holds the machine until", which is what the claim means. Rejected: making the shipped
`kosmos heavy` read the fleet's claim file (a repo tooling format inside the product).

Weakest part: "until" is the claim's expiry, which moves forward every renewal (10 minutes) for as long as the run
lasts, so it is when the machine is held to at least, never when the run will end. A cut's real end (about 2 h 20 min)
is not known to the script. Also accepted: the renewer's wait reads the claim through the shared _kosmos_machine_claim_active, which deletes an
expired claim as it reads it, as every waiter's read already does; a renewal landing in that same instant can be
deleted and is put back at the holder's next renewal. What would change my mind: the PM wanting the cut's expected end instead, which needs an
estimate release.sh does not have today.

For the release.sh line, if Baron agrees: the cut usually runs with no agent token and maybe no tmux pane (launchd). Then the board cannot name an
agent and the cut is not shown (silently: the helper writes nothing to the cut's log). Measured: the 0.8.51 cut ran as
`bash tools/release.sh 0.8.51`, started directly (its cut marker), not through queued-heavy, so from a person's or
the PM's shell; a cut started from an agent's pane is named by its pane.

## Tests

- test-machine-claim-1962.sh (35 arms, 13 for this card): no words, no call; words set, one call with the words, the
  until and the holder's pid; the until is the claim's expiry; a child does not inherit the words (CONTROL: a child
  setting its own does call); exported words ask nothing, also with another attribute (-tx); words starting with - ask nothing; no agent named, no call; a long name cut to 80 with the until
  whole; spaces-only words ask nothing; leading spaces dropped before the cut; a cut inside a letter under a C locale
  (TZ=UTC) leaves valid UTF-8 (checked to fail without the iconv line). Passes under /bin/bash 3.2 too.
- test-queued-heavy-4977.sh (276 arms on main of 12-10, two of them this card's): the #9217/#9246 announce arms now expect the until on a main turn (a beside run
  stays plain); renewals every second re-announce, same pid, each with the until; when the renewer stops, the last
  line has no until and comes no earlier than the run's claim lapsing, a renewal by the command itself included (a
  one-minute claim the command renews at 30 s, so the arm takes about 2 minutes).
- Run through the queue at each round's head with test-cut-guard, test-light-side-4911 and test-cut-claim-renew-5134.
