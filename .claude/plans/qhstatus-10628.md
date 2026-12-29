# qhstatus-10628: a one-command check of the heavy-run queue, with the hold's end time

Card: kosmos#10628 (the 12-21 feedback folded into it: "frozen until HH:MM", and one command to check just before
acting, instead of reading room posts).

## What changes
1. `tools/queued-heavy.sh --status`: three lines, read-only.
   - `announced:` the live announcement's label, its end as HH:MM with the zone, minutes left; or "nothing".
   - `box:` the lib's `kosmos_machine_claim_status` (what `tools/who-has-the-box.sh` prints).
   - `queue:` how many runs this wrapper started are running and waiting.
   Exit 0 when nothing read holds an ordinary run queued now (no announcement, the free box line, no queued run waiting
   or running), 1 when something does, 3 when the box cannot be read and nothing else holds it, 2 usage.
2. The lib's hold message (`kosmos_refuse_if_release_announced`) says the clock time it expires at, not only the
   minutes, and names `--status`.

## Decided
- Not in `who-has-the-box.sh`: heavy-gate.sh compares that script's whole answer with its free line, so an announcement
  line there would make every heavy-gate read the box busy during a promote, including the promote's own gates. A new
  verb changes no existing reader.
- The announcement is read from the file directly (as `--announce` does), so `--status` names it even with no lib.

## Tests
`tools/test-relhold-10628.sh`: announced (rc 1, end time with zone, waiter counted, box free line), from inside the
announced run, CONTROL nothing announced (rc 0), usage, no lib (rc 3), an ordinary turn holding the box (rc 1), and the
lib message's clock time. Mutants: announced read as clear (2 BAD), box held read as clear (1 BAD).

## Review rounds
- r1 (sonnet): narrowed the clear claim (a bare suite, a harness and a relay pre-push are not read; heavy-gate.sh is
  the check for those), waiters exit 1, own lib first, empty start time never matches, expiry/dead-label/claim arms.
- r2 (opus): the announcement's own exit 1 tested alone (and with no lib: 1, not 3), a running run with no live claim
  exits 1, a raw-epoch fallback for the clock, deadlines on every wrapper run, "from a current checkout of main" in the
  hold message. Left, decided: `--where` keeps its lib order (not this card's change; it reads one run's place, and a
  difference shows only between two checkouts' libs).
