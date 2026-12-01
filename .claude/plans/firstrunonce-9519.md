# firstrunonce-9519: a browser check waits for the first-run answer instead of looking once (kosmos#9519)

**Done means:** the card's 33 files (57 looks), and the two #9533 brought (34 checks in all after the rebase on 2026-11-30 23:20) use `pastFirstRun`, which waits until the page says it has asked and acted on first run (`FIRST_RUN_ASKED`, one line in firstRunBoot), dismisses the screen and waits until it closes; a repo test refuses the once-only look in a new check; the two named checks pass with that request made two seconds late.

**Found:** the same race is in 151 more checks, spelled `$('#firstrun:not([hidden])')`. Listed in the test as LEGACY, which only shrinks: converting them all at once would make the PR job run nearly every check (it timed out at 291 on #8947).

**Rejected:** marking first run seen before every load (each check starts its board its own way); patching Playwright from lib-sandbox-home (hidden, and it selects every check).

**Review 1 (opus, 2 CRITICAL):** the first version read resource timings, which a stubbed fetch (nine of these checks) and a file:// page never make. The page's own mark works for all three.

**Weakest premise:** that no load of a converted check meets the per-computer choice screen (frChoose), where the page waits for a person and the mark is not set; none does today, and the helper would say so in 30 s.

**Review 2 (sonnet, 3 NITs): converged.** Polls by time, not frames; the comments name the choice screen; the test is anchored.

**Run 2026-11-30:** all 31 changed checks that run alone pass (render-update-toast, not in gated.txt, was missed then; see below). Control, the
page made to ask two seconds late: main fails both named checks with the card's error, this branch passes both. A first control
held the ANSWER instead, and main passed: a request in flight keeps the page from networkidle, so it cannot make the race.

**Order:** opens after #9533 (#9498), whose two checks carry the old look; this branch converts them, or main goes red on the test.

**render-update-toast, run later that night:** it went red on this race in CI (#9533, twice on one machine). 3 of 3 plain on main, #9533 and here; with a
late ask main and #9533 fail it as CI did. This branch failed it late too, where #5140's arm measures New agent under the boot cover at
each width: it waits there now, and passes 3 of 3 late and 1 of 1 plain.

**After the rebase on main (2026-11-30 23:20 CST, with #9533 and #9501 in):** render-chart-picture-9498 converted (the test red before, green after; the check 45 passed, controls included). Final review (the four late commits and the whole branch): no bugs; render-update-toast run again on this head, plain and late (result in the PR).
