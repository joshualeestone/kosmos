---
pre_challenge: true
method: challenge-loop
branch: startrestored-10783
diff_hash: 2302e4bc9ab0709c1a0e3d437b13b3c30de12f9119506e389d77f69de5faca41
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T14:16:13Z
iterations: 4
converged: true
---

# Challenge loop proof: startrestored-10783
diff_base: f23211e97f565a401bd35ca7e765796cf83614c0
reviewed_head: 3268a56924696bdd6775d5da029f9f2581cfe825

Four blind rounds (Opus 5.5 and Sonnet 5.5 in turn), each over the whole branch, the last with no blocker.

#### Iteration 1
- [BLOCKER] A file name with a second @ in it was looked up cut short, so a real import was not shown. FIXED, with a test.
- [BLOCKER] A start that failed took the agent off the list. FIXED (again in iteration 3).
- [WARNING] What runs was compared before the sign-in check and not after it. FIXED: both.
- [WARNING] "No agents yet" while the list was being made; a Start button replaced by every poll; no words for a second job, a start that did not happen, or a sign-in that cannot be checked. FIXED.

#### Iteration 2
- [WARNING] The folders were looked through on every page load for good. FIXED: not once a list came back empty for certain.
- [WARNING] The lookup had no budget for the whole list. FIXED.
- [WARNING] Loose files buried the lines that matter. FIXED: one line, instruction files named on their own.

#### Iteration 3
- [BLOCKER] One long unbroken line in an instructions file held the board for seconds. FIXED, with a timed test.
- [BLOCKER] A failed start still left a note that took the agent off the list. FIXED, tested through the real connect.
- [WARNING] A non-breaking space, an outside name with no letter, and a look-alike letter hid an import. FIXED.
- [WARNING] An agent started in another window read "Stopped"; one unreadable record hid agents until a restart. FIXED.

#### Iteration 4
- [WARNING] Agents whose record could not be read were left out without a word. FIXED: said, with Try again.
- [WARNING] A name through a link was followed. FIXED. A late list could replace a newer one. FIXED.
- [WARNING] A folder that cannot be started keeps the list being made on page loads. KEPT: its reason is shown there, and a provider may be added later.

The fixes of iteration 4 were not read by a fifth reviewer; their tests fail without them.

## Runs, on the final code
- every test file that reads server.js or the page as text, and the restore and browser-check suites (839 files): tests 11971,pass 11894,fail 0, the rest skipped.
- render-restored-agents-10783.js: 152 pass, Chromium and WebKit, light and dark, 1280 and 320.
- the ten browser checks this page change names, and six more: pass before the last rebase (onto the 0.8.58 pin), not run again after it; CI runs them.
- After the first CI run: one line added to the new test file (the shared temp folder, kosmos#9104), then that file and the 142 root guard files: pass, 0 fail.
- Real agents on a throwaway board in a Kosmos made by a real restore: see the card.

## Mutations, each put back
- the old record rule, the non-breaking space, the unreadable record, the second comparison: each red.
