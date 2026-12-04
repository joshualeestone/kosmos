---
pre_challenge: true
method: challenge-loop
branch: stepuphold-9852
diff_hash: 5dffd06fbe9e86476f19a2b5f1f67c18a5107b12ccee223965a683013fa8efe6
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T04:05:13Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes: round 1 found nothing above MINOR.
**Fixed:** the minors and nits named below, except one left and said.

Final validation, through queued-heavy, on c9f0cd74c1 (this proof restamped on top): the validation helper, 67 test
files, 519 passed, 0 failed.

After the loop: Splinter's ruling (2026-12-03 21:57) moved the one MINOR left in iteration 1 from LEFT to FIXED:
the two personal-backup routes that answer the recovery code ask for a code from the last ten minutes, like letting
in a device. Every other held route was read against that rule (the list is in the plan). No review round read
that commit; its test has a control on each side.

**Not measured:** no real window from another computer and no real gate. The claims about the gate are Ice Cream
Kitty's reading of kosmos-relay at fe5f45d6d9; the board's tests prove the board's half only.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** nothing above MINOR
- MINOR: the comment at the device-allow check claimed more than the code does (ten minutes slows a held window, it
  does not stop one that makes an agent first) --> FIXED: the comment says so
- MINOR: turning personal backup on answers its recovery code once to the window, and that route is now open for
  the held day --> LEFT: it is what the ruling says for every gated route; said to Splinter directly
- NIT: a second code in one session kept its old place and would be the first entry pruned --> FIXED
- NIT: the allow test proved only that some third argument is passed --> FIXED: it pins ten minutes by value
- NIT: a test message named the wrong mechanism; a stale word in the file header --> FIXED
- Checked and fine: every value of the new argument (only a number or nothing passes; a missing time refuses); a
  clock set back ends the entry; the hold opens none of the time-bounded routes; a code eleven minutes old at Allow
  gets the ask on the page and a new right code works, no loop; no other test pins the old ten minutes.
