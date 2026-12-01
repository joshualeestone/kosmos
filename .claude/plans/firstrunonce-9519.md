# firstrunonce-9519: a browser check waits for the first-run answer instead of looking once (kosmos#9519)

**Done means:** the card's 33 files (57 looks) use `pastFirstRun`, which waits for the page's own /api/first-run answer, dismisses the screen and waits until it closes; a repo test refuses the once-only look in a new check; the two named checks pass with that answer two seconds late.

**Found:** the same race is in 151 more checks, spelled `$('#firstrun:not([hidden])')`. Listed in the test as LEGACY, which only shrinks: converting them all at once would make the PR job run nearly every check (it timed out at 291 on #8947).

**Rejected:** marking first run seen before every load (each check starts its board its own way); patching Playwright from lib-sandbox-home (hidden, and it selects every check).

**Weakest premise:** that every engine keeps a resource timing for that fetch (Chromium and WebKit run here; Firefox is not used by these checks).
