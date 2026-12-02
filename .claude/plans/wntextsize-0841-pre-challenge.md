---
pre_challenge: true
method: challenge-loop
branch: wntextsize-0841
diff_hash: 56a4bfafdf6835cea24511188ace7032bd03dc14c5bad3b4214faee785447378
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T13:37:51Z
iterations: 1
converged: true
---

# Pre-challenge: wntextsize-0841 (What's New for 0.8.41)

#### Iteration 1 (blind review, general-purpose, read-only, ran tools.whats-new-pool-5711.test.js)

No bugs. Checked:
- each line true to its feature: Text Size repeats the section's own hint ("everywhere in Kosmos" is html font-size times --text-scale), the sample and Save are there; the PDF line (4096 instead of 1024, only on zoom, through PDFKit, so Mac only is right).
- words: no em dash in any spelling, no tilde, neither untagged line names a platform; mac appears only as the tag.
- pool fields: since is right (Text Size #9501 and pictures #9533 are in 0.8.40's commit f121d04aec; the PDF change aeb1286489 is not, so 0.8.41); icons from the file's set; ranks 10.3, 10.4, 10.5 tie with no other pending highlight.
- build output: the same three titles and lines in rank order, the platform tag carried; the Windows window gets 2.
- nothing else touched: lastProd and lastProdWin to 0.8.40, and the four items 0.8.40 showed marked shown in 0.8.40, matching the old whats-new.json exactly.

[WARNING] the pictures line named no kind of picture, so it read as every picture; the fix covers agents' and the person's own. TAKEN: "An agent's picture, or yours, ...".
[NIT] "once it is ready" was unclear. TAKEN: "a moment later".
[NIT] "drawn again at a higher size" read awkwardly. TAKEN: "drawn again in more detail".

Validation: tools/pre-pr.sh PASSED at 07:37 CST with QUEUED_HEAVY_ANNOUNCE=0 (522 test files and the gates, 4242 passed, 0 failed); the browser-check gate takes the data-only trailer Baron's 0.8.40 What's New used. The seven What's New test files 74 of 74; whats-new-check accepts it for mac (3) and windows (2).
Converged at iteration 1.
