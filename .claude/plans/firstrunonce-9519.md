# firstrunonce-9519: a browser check waits for the first-run answer instead of looking once (kosmos#9519)

**Done means:** the card's 33 files (57 looks) use `pastFirstRun`, which waits until the page says it has asked and acted on first run (`FIRST_RUN_ASKED`, one line in firstRunBoot), dismisses the screen and waits until it closes; a repo test refuses the once-only look in a new check; the two named checks pass with that answer two seconds late.

**Found:** the same race is in 151 more checks, spelled `$('#firstrun:not([hidden])')`. Listed in the test as LEGACY, which only shrinks: converting them all at once would make the PR job run nearly every check (it timed out at 291 on #8947).

**Rejected:** marking first run seen before every load (each check starts its board its own way); patching Playwright from lib-sandbox-home (hidden, and it selects every check).

**Review 1 (opus, 2 CRITICAL):** the first version read resource timings, which a stubbed fetch (nine of these checks) and a file:// page never make. The page's own mark works for all three.

**Weakest premise:** that no load of a converted check meets the per-computer choice screen (frChoose), where the page waits for a person and the mark is not set; none does today, and the helper would say so in 30 s.

**Review 2 (sonnet, 3 NITs): converged.** Polls by time, not frames; the comments name the choice screen; the test is anchored.
